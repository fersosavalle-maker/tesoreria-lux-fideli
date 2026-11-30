-- Avisos: cápita del mes (día 1), recordatorio de deuda (día siguiente al vencimiento), valor nuevo de la cápita,
-- pago aprobado o rechazado. Se ven en la app y, según el ajuste avisos_mail, salen por mail desde la cuenta
-- de la tesorería (función enviar-avisos). Ningún aviso frena una operación: si el envío falla, queda registrado.

alter table public.ajustes
  add column avisos_mail text not null default 'usuarios' check (avisos_mail in ('no', 'usuarios', 'todos'));

-- El recibo no llega por mail: queda en «Mis pagos» (y ahora llega el aviso de pago aprobado).
-- Solo se corrige el texto si el tesorero no lo cambió.
alter table public.ajustes
  alter column efectivo set default 'En tenida, directamente al tesorero. Cuando lo registra, el recibo queda en «Mis pagos».';
update public.ajustes
  set efectivo = 'En tenida, directamente al tesorero. Cuando lo registra, el recibo queda en «Mis pagos».'
  where efectivo = 'En tenida, directamente al tesorero. Te llega el recibo igual.';

create table public.avisos (
  id              uuid primary key default gen_random_uuid(),
  persona_id      uuid not null references public.personas (id),
  tipo            text not null check (tipo in ('capita_mes', 'recordatorio', 'valor_nuevo', 'pago_aprobado',
                                                'pago_rechazado', 'prueba')),
  titulo          text not null,
  texto           text not null,
  creado_en       timestamptz not null default now(),
  mail_estado     text not null default 'pendiente'
                    check (mail_estado in ('pendiente', 'enviando', 'enviado', 'error', 'omitido', 'sin_mail')),
  mail_intentos   smallint not null default 0,
  mail_intento_en timestamptz,
  mail_enviado_en timestamptz,
  mail_error      text,
  clave           text -- evita repetir un aviso del calendario (por ejemplo, capita_mes:2026-12)
);
create index avisos_pendientes on public.avisos (mail_estado, creado_en);
create unique index avisos_una_vez on public.avisos (persona_id, clave) where clave is not null;

alter table public.avisos enable row level security;
create policy avisos_ver on public.avisos for select to authenticated
  using (persona_id = public.mi_persona() or public.es_staff());
revoke all on public.avisos from anon, authenticated;
grant select on public.avisos to authenticated;

------------------------------------------------------------------------------
-- Formatos
------------------------------------------------------------------------------
create function public.pesos(n numeric) returns text language sql immutable set search_path = public as $$
  select '$' || replace(to_char(round(n), 'FM999,999,999,990'), ',', '.');
$$;

create function public.nombre_mes(f date) returns text language sql immutable set search_path = public as $$
  select (array['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
                'octubre', 'noviembre', 'diciembre'])[extract(month from f)::int];
$$;

------------------------------------------------------------------------------
-- Avisos que nacen de lo que pasa en la base
------------------------------------------------------------------------------
create function public.pagos_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
declare nro bigint;
begin
  if new.medio = 'traspaso' then return null; end if;
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado <> 'aprobado') then
    select numero into nro from recibos where pago_id = new.id;
    insert into avisos (persona_id, tipo, titulo, texto)
    values (new.persona_id, 'pago_aprobado', 'Pago aprobado',
      format('Tu pago de %s del %s fue aprobado. Recibo N.º 0001-%s: lo ves en «Mis pagos».',
        pesos(new.monto), to_char(new.fecha, 'DD/MM/YYYY'), lpad(coalesce(nro, 0)::text, 8, '0')));
  elsif tg_op = 'UPDATE' and new.estado = 'rechazado' and old.estado <> 'rechazado' then
    insert into avisos (persona_id, tipo, titulo, texto)
    values (new.persona_id, 'pago_rechazado', 'Pago rechazado',
      format('Tu pago de %s del %s fue rechazado: %s. Podés volver a informarlo desde la app.',
        pesos(new.monto), to_char(new.fecha, 'DD/MM/YYYY'), new.motivo));
  end if;
  return null;
end;
$$;

-- el nombre ordena el disparo: después de pagos_al_aprobar, así el recibo ya existe
create trigger pagos_avisos after insert or update on public.pagos
  for each row execute function public.pagos_avisos();

create function public.valores_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.monto = old.monto then return null; end if;
  if new.vigente_desde < date_trunc('month', current_date)::date then return null; end if;
  insert into avisos (persona_id, tipo, titulo, texto)
  select id, 'valor_nuevo', 'Nuevo valor de la cápita',
    format('Desde %s de %s la cápita pasa a %s.', nombre_mes(new.vigente_desde),
      extract(year from new.vigente_desde)::int, pesos(new.monto))
  from personas where estado = 'activo' and condicion <> 'exenta';
  return null;
end;
$$;

create trigger valores_avisos after insert or update on public.valores_capita
  for each row execute function public.valores_avisos();

------------------------------------------------------------------------------
-- Avisos del calendario: los dispara una tarea diaria (Supabase Cron)
------------------------------------------------------------------------------
create function public.avisos_del_dia(p_hoy date default (now() at time zone 'America/Argentina/Buenos_Aires')::date)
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
        mes, pesos(valor_capita(p_hoy)), a.dia_desde, a.dia_hasta, mes)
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

------------------------------------------------------------------------------
-- Envío por mail: la función enviar-avisos toma un lote, manda y marca
------------------------------------------------------------------------------
create function public.avisos_tomar_lote(p_limite integer default 20)
returns table (r_id uuid, r_email text, r_nombres text, r_titulo text, r_texto text)
language plpgsql security definer set search_path = public as $$
declare modo text;
begin
  select avisos_mail into modo from ajustes where id = 1;
  update avisos set mail_estado = 'pendiente'
    where mail_estado = 'enviando' and mail_intento_en < now() - interval '30 minutes';
  update avisos av set mail_estado = 'sin_mail'
    from personas p where p.id = av.persona_id and av.mail_estado = 'pendiente' and (p.email is null or p.estado = 'baja');
  update avisos av set mail_estado = 'omitido'
    from personas p where p.id = av.persona_id and av.mail_estado = 'pendiente'
      and (coalesce(modo, 'usuarios') = 'no' or (coalesce(modo, 'usuarios') = 'usuarios' and p.user_id is null));
  return query
    with lote as (
      select x.id from avisos x where x.mail_estado = 'pendiente' order by x.creado_en limit p_limite for update skip locked
    )
    update avisos av set mail_estado = 'enviando', mail_intento_en = now()
    from lote, personas p
    where av.id = lote.id and p.id = av.persona_id
    returning av.id, p.email, p.nombres, av.titulo, av.texto;
end;
$$;

create function public.avisos_marcar(p_id uuid, p_ok boolean, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update avisos set
    mail_intentos = mail_intentos + 1,
    mail_estado = case when p_ok then 'enviado' when mail_intentos + 1 >= 3 then 'error' else 'pendiente' end,
    mail_enviado_en = case when p_ok then now() else null end,
    mail_error = case when p_ok then null else left(p_error, 300) end
  where id = p_id;
$$;

-- Al crearse avisos, se le pide a la función que los mande (si pg_net está activo). Nunca frena la operación.
create function public.avisos_despachar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    execute $q$select net.http_post(
      url := 'https://wvsjgypbevllztefdpab.supabase.co/functions/v1/enviar-avisos',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb)$q$;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

create trigger avisos_despachar after insert on public.avisos
  for each statement execute function public.avisos_despachar();

------------------------------------------------------------------------------
-- Permisos: nadie de la app ejecuta estas funciones; solo la base y la función de envío
------------------------------------------------------------------------------
revoke all on function public.avisos_del_dia(date), public.avisos_tomar_lote(integer),
  public.avisos_marcar(uuid, boolean, text), public.avisos_despachar() from public, anon, authenticated;
grant execute on function public.pesos(numeric), public.nombre_mes(date) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.avisos_tomar_lote(integer), public.avisos_marcar(uuid, boolean, text) to service_role';
    execute 'grant select on public.avisos to service_role';
  end if;
end;
$$;
