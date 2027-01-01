-- Capitación diferencial: hermanos que durante un período pagan la cápita de otra categoría
-- (Menores de 25 años, Estudios Superiores), cada una con sus propios valores.
-- La deuda se sigue midiendo en cápitas: cada cápita vale lo que vale la de su categoría el día que se paga.
-- La categoría de cada mes sale de los períodos cargados para el hermano; fuera de ellos, cápita normal.
-- No se edita ningún cargo: si se carga, corrige o anula un período, las cuentas se recalculan solas.

------------------------------------------------------------------------------
-- 1) Valores por categoría
------------------------------------------------------------------------------
alter table public.valores_capita
  add column categoria text not null default 'normal'
  check (categoria in ('normal', 'menor_25', 'estudios_superiores'));
alter table public.valores_capita drop constraint valores_capita_pkey;
alter table public.valores_capita add primary key (vigente_desde, categoria);

-- Valor de una cápita de una categoría en una fecha (si esa categoría todavía no tiene valor, el normal)
create function public.valor_capita_cat(p_fecha date, p_categoria text)
returns numeric language sql stable set search_path = public as $$
  select coalesce(
    (select monto from public.valores_capita
      where categoria = p_categoria and vigente_desde <= p_fecha order by vigente_desde desc limit 1),
    (select monto from public.valores_capita
      where categoria = 'normal' and vigente_desde <= p_fecha order by vigente_desde desc limit 1));
$$;

create or replace function public.valor_capita(p_fecha date default current_date)
returns numeric language sql stable set search_path = public as $$
  select public.valor_capita_cat(p_fecha, 'normal');
$$;

------------------------------------------------------------------------------
-- 2) Períodos de capitación diferencial de cada hermano
------------------------------------------------------------------------------
create table public.capitacion_especial (
  id               uuid primary key default gen_random_uuid(),
  persona_id       uuid not null references public.personas (id),
  categoria        text not null check (categoria in ('menor_25', 'estudios_superiores')),
  desde            date not null check (desde = date_trunc('month', desde)::date),
  hasta            date check (hasta = date_trunc('month', hasta)::date and hasta >= desde),
  nota             text,
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now()
);

create trigger capitacion_especial_solo_anular before update on public.capitacion_especial
  for each row execute function public.solo_anular();
create trigger capitacion_especial_auditoria after insert or update or delete on public.capitacion_especial
  for each row execute function public.registrar_auditoria();

alter table public.capitacion_especial enable row level security;
create policy capitacion_ver on public.capitacion_especial for select to authenticated
  using (persona_id = public.mi_persona() or public.es_staff());
create policy capitacion_alta on public.capitacion_especial for insert to authenticated with check (public.es_tesorero());
create policy capitacion_cambio on public.capitacion_especial for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());
revoke all on public.capitacion_especial from anon, authenticated;
grant select, insert, update on public.capitacion_especial to authenticated;

-- Categoría de un hermano en un mes (la del período vigente más reciente; si no hay, normal)
create function public.categoria_de(p_persona uuid, p_periodo date)
returns text language sql stable set search_path = public as $$
  select coalesce((
    select categoria from public.capitacion_especial
    where persona_id = p_persona and not anulado and desde <= p_periodo and (hasta is null or hasta >= p_periodo)
    order by desde desc, creado_en desc limit 1), 'normal');
$$;

------------------------------------------------------------------------------
-- 3) Cada cargo con su categoría, y la deuda valuada con la cápita de su categoría
------------------------------------------------------------------------------
create or replace view public.cargos_saldo with (security_invoker = true) as
select c.id, c.persona_id, c.periodo, c.concepto, c.detalle, c.capitas, c.valor_congelado, c.anulado,
       c.motivo_anulacion, c.creado_por, c.creado_en,
       c.capitas - coalesce((
         select sum(i.capitas)
         from public.imputaciones i
         join public.pagos p on p.id = i.pago_id
         where i.cargo_id = c.id and p.estado = 'aprobado'
       ), 0) as capitas_pendientes,
       public.categoria_de(c.persona_id, c.periodo) as categoria
from public.cargos c
where not c.anulado
  and not exists (
    select 1 from public.personas pe
    where pe.id = c.persona_id and pe.estado = 'baja' and c.periodo is not null and c.periodo > pe.estado_desde);

create or replace view public.estado_cuenta with (security_invoker = true) as
select pe.id as persona_id,
       pe.apellido,
       pe.nombres,
       coalesce(sum(cs.capitas_pendientes) filter (where cs.valor_congelado is null), 0)
         as capitas_adeudadas,
       coalesce(sum(round(cs.capitas_pendientes * cs.valor_congelado, 0))
                  filter (where cs.valor_congelado is not null), 0)
         as derechos_congelados_pesos,
       round(coalesce(sum(cs.capitas_pendientes * coalesce(public.valor_capita_cat(current_date, cs.categoria), 0))
                        filter (where cs.valor_congelado is null), 0), 0)
         + coalesce(sum(round(cs.capitas_pendientes * cs.valor_congelado, 0))
                      filter (where cs.valor_congelado is not null), 0)
         as deuda_hoy_pesos,
       coalesce((
         select sum(p.monto - coalesce(ip.total, 0))
         from public.pagos p
         left join lateral (
           select sum(i.monto) as total from public.imputaciones i where i.pago_id = p.id
         ) ip on true
         where p.persona_id = pe.id and p.estado = 'aprobado'
       ), 0) as saldo_a_favor
from public.personas pe
left join public.cargos_saldo cs on cs.persona_id = pe.id and cs.capitas_pendientes > 0.000001
group by pe.id, pe.apellido, pe.nombres;

create or replace function public.imputar(p_persona uuid, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  pg record;
  cg record;
  resto numeric;
  valor numeric;
  pendiente numeric;
  usar numeric;
begin
  if not (public.es_staff() or public.es_consola()) then
    raise exception 'Solo el tesorero o el revisor imputan pagos';
  end if;
  for pg in
    select p.id, p.cargo_id,
           p.monto - coalesce((select sum(i.monto) from imputaciones i where i.pago_id = p.id), 0) as resto
    from pagos p
    where p.persona_id = p_persona and p.estado = 'aprobado'
    order by p.fecha, p.creado_en
  loop
    resto := pg.resto;
    continue when resto <= 0;
    for cg in
      select * from cargos_saldo
      where persona_id = p_persona and capitas_pendientes > 0.000001
      order by (id is not distinct from pg.cargo_id) desc, coalesce(periodo, creado_en::date), creado_en
    loop
      exit when resto <= 0;
      valor := coalesce(cg.valor_congelado, public.valor_capita_cat(p_fecha, cg.categoria));
      if valor is null then
        raise exception 'No hay valor de cápita cargado para %', p_fecha;
      end if;
      pendiente := round(cg.capitas_pendientes * valor, 0);
      continue when pendiente <= 0;
      usar := least(resto, pendiente);
      insert into imputaciones (pago_id, cargo_id, monto, valor_capita) values (pg.id, cg.id, usar, valor);
      resto := resto - usar;
    end loop;
  end loop;
end;
$$;

------------------------------------------------------------------------------
-- 4) Avisos: la cápita del mes con el valor de la categoría de cada uno; el valor nuevo, a quien le toca
------------------------------------------------------------------------------
create or replace function public.avisos_del_dia(p_hoy date default (now() at time zone 'America/Argentina/Buenos_Aires')::date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  a record;
  mes text := nombre_mes(p_hoy);
  n integer := 0;
  k integer;
begin
  select * into a from ajustes where id = 1;
  if extract(day from p_hoy) = 1 then
    insert into avisos (persona_id, tipo, clave, titulo, texto)
    select id, 'capita_mes', 'capita_mes:' || to_char(p_hoy, 'YYYY-MM'), 'Cápita de ' || mes,
      format('Ya corre la cápita de %s: %s. Se paga del %s al %s de %s. Tu deuda se cuenta en cápitas: si te atrasás, cada una se paga al valor del día en que la pagues.',
        mes, pesos(valor_capita_cat(p_hoy, categoria_de(id, date_trunc('month', p_hoy)::date))), a.dia_desde, a.dia_hasta, mes)
    from personas where estado = 'activo' and condicion <> 'exenta'
    on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  if extract(day from p_hoy) = a.dia_hasta + 1 then
    insert into avisos (persona_id, tipo, clave, titulo, texto)
    select e.persona_id, 'recordatorio', 'recordatorio:' || to_char(p_hoy, 'YYYY-MM'), 'Cápitas pendientes',
      format('Tenés %s: %s al valor de hoy. Si ya pagaste, informá el pago en la app con el comprobante.',
        case when e.capitas_adeudadas > 0.01
             then replace(trim_scale(round(e.capitas_adeudadas, 2))::text, '.', ',')
                  || case when round(e.capitas_adeudadas, 2) = 1 then ' cápita pendiente' else ' cápitas pendientes' end
             else 'derechos pendientes' end,
        pesos(e.deuda_hoy_pesos))
    from estado_cuenta e join personas p on p.id = e.persona_id
    where p.estado in ('activo', 'suspendido') and (e.capitas_adeudadas > 0.01 or e.derechos_congelados_pesos > 0)
    on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end;
$$;

create or replace function public.valores_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.monto = old.monto then return null; end if;
  if new.vigente_desde < date_trunc('month', current_date)::date then return null; end if;
  insert into avisos (persona_id, tipo, titulo, texto)
  select id, 'valor_nuevo', case when new.categoria = 'normal' then 'Nuevo valor de la cápita' else 'Nuevo valor de tu cápita' end,
    format('Desde %s de %s la cápita%s pasa a %s.', nombre_mes(new.vigente_desde),
      extract(year from new.vigente_desde)::int,
      case new.categoria when 'menor_25' then ' de menores de 25 años'
                         when 'estudios_superiores' then ' por estudios superiores' else '' end,
      pesos(new.monto))
  from personas
  where estado = 'activo' and condicion <> 'exenta' and categoria_de(id, new.vigente_desde) = new.categoria;
  return null;
end;
$$;
