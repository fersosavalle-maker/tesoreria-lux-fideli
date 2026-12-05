-- 1) Otros ingresos: dinero que entra a la tesorería fuera de cápitas, derechos y aranceles (un donativo, una colecta…),
--    con concepto libre y, si se quiere, de parte de quién. Suma a lo que tiene el tesorero.
-- 2) Corregir un asiento del tesoro (depósito o débito de la Gran Tesorería, gasto del taller, otro ingreso):
--    no se edita ni se borra; se anula con motivo y, si corresponde, se carga el correcto, todo en un solo paso.

create table public.ingresos (
  id               uuid primary key default gen_random_uuid(),
  fecha            date not null,
  concepto         text not null check (btrim(concepto) <> ''),
  monto            numeric(12, 2) not null check (monto > 0),
  medio            text not null default 'efectivo' check (medio in ('efectivo', 'transferencia', 'billetera')),
  de_parte         text,
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now()
);

create trigger ingresos_solo_anular before update on public.ingresos
  for each row execute function public.solo_anular();
create trigger ingresos_auditoria after insert or update or delete on public.ingresos
  for each row execute function public.registrar_auditoria();

alter table public.ingresos enable row level security;
create policy ingresos_ver on public.ingresos for select to authenticated using (public.es_staff());
create policy ingresos_alta on public.ingresos for insert to authenticated with check (public.es_tesorero());
create policy ingresos_cambio on public.ingresos for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());
revoke all on public.ingresos from anon, authenticated;
grant select, insert, update on public.ingresos to authenticated;

-- Lo que tiene el tesorero ahora suma los otros ingresos
create or replace view public.posicion_tesoreria with (security_invoker = true) as
select a.fecha as desde,
       a.en_poder_tesorero
         + coalesce((select sum(monto) from public.pagos where estado = 'aprobado' and fecha >= a.fecha), 0)
         + coalesce((select sum(monto) from public.ingresos where not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.movimientos_gt where tipo = 'deposito' and not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.gastos where not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.prestamos where not anulado and fecha >= a.fecha), 0)
         + coalesce((select sum(monto) from public.devoluciones where not anulado and fecha >= a.fecha), 0)
         as en_poder_tesorero,
       a.saldo_gt
         + coalesce((select sum(monto) from public.movimientos_gt where tipo = 'deposito' and not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.movimientos_gt where tipo = 'debito' and not anulado and fecha >= a.fecha), 0)
         as saldo_gt,
       coalesce((select sum(p.monto) from public.prestamos p where p.tipo = 'prestamo' and not p.anulado), 0)
         - coalesce((select sum(d.monto) from public.devoluciones d
                     join public.prestamos p on p.id = d.prestamo_id
                     where p.tipo = 'prestamo' and not d.anulado and not p.anulado), 0)
         as prestamos_a_cobrar
from public.apertura a;

-- Corregir un asiento: anula el original con motivo y, si se indica destino, carga el correcto. Todo o nada.
-- Corre con los permisos de quien la llama: solo el tesorero anula y carga asientos.
create function public.corregir_asiento(
  p_tabla text, p_id uuid, p_motivo text,
  p_destino text default null, p_fecha date default null, p_concepto text default null, p_monto numeric default null,
  p_medio text default null, p_de_parte text default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  nuevo uuid;
begin
  if not public.es_tesorero() then
    raise exception 'Solo el tesorero corrige asientos';
  end if;
  if coalesce(btrim(p_motivo), '') = '' then
    raise exception 'Anular requiere un motivo';
  end if;
  if p_tabla = 'movimientos_gt' then
    update movimientos_gt set anulado = true, motivo_anulacion = btrim(p_motivo) where id = p_id and not anulado;
  elsif p_tabla = 'gastos' then
    update gastos set anulado = true, motivo_anulacion = btrim(p_motivo) where id = p_id and not anulado;
  elsif p_tabla = 'ingresos' then
    update ingresos set anulado = true, motivo_anulacion = btrim(p_motivo) where id = p_id and not anulado;
  else
    raise exception 'Asiento no válido';
  end if;
  if not found then
    raise exception 'Ese asiento no existe o ya estaba anulado';
  end if;
  if p_destino is null then
    return null;
  end if;
  if p_destino in ('deposito', 'debito') then
    insert into movimientos_gt (fecha, tipo, concepto, monto) values (p_fecha, p_destino, btrim(p_concepto), p_monto)
    returning id into nuevo;
  elsif p_destino = 'gasto' then
    insert into gastos (fecha, concepto, monto) values (p_fecha, btrim(p_concepto), p_monto) returning id into nuevo;
  elsif p_destino = 'ingreso' then
    insert into ingresos (fecha, concepto, monto, medio, de_parte)
    values (p_fecha, btrim(p_concepto), p_monto, coalesce(p_medio, 'efectivo'), nullif(btrim(p_de_parte), ''))
    returning id into nuevo;
  else
    raise exception 'Destino no válido';
  end if;
  return nuevo;
end;
$$;

revoke all on function public.corregir_asiento(text, uuid, text, text, date, text, numeric, text, text) from public, anon;
grant execute on function public.corregir_asiento(text, uuid, text, text, date, text, numeric, text, text) to authenticated;
