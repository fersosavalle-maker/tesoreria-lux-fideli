-- Solicitud de libre deuda: el hermano la pide desde la app y a la tesorería le llega un mail con el estado de
-- su cuenta en ese momento. El tesorero la marca como atendida. Nada se borra; una sola pendiente por hermano.
-- Además: la base espera hasta 30 segundos a la función de envío (arrancando en frío tarda más de 5).

-- Casilla de la tesorería que recibe las solicitudes (la carga el tesorero en Tesoro → Datos para pagar)
alter table public.ajustes
  add column mail_tesoreria text check (mail_tesoreria is null or mail_tesoreria ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

create table public.solicitudes (
  id              uuid primary key default gen_random_uuid(),
  persona_id      uuid not null references public.personas (id),
  tipo            text not null default 'libre_deuda' check (tipo in ('libre_deuda')),
  nota            text check (char_length(nota) <= 300),
  creado_en       timestamptz not null default now(),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'atendida')),
  atendida_en     timestamptz,
  atendida_por    uuid,
  titulo          text,
  texto           text,
  mail_estado     text not null default 'pendiente'
                    check (mail_estado in ('pendiente', 'enviando', 'enviado', 'error', 'omitido', 'sin_mail')),
  mail_intentos   smallint not null default 0,
  mail_intento_en timestamptz,
  mail_enviado_en timestamptz,
  mail_error      text
);
create unique index solicitudes_una_pendiente on public.solicitudes (persona_id, tipo) where estado = 'pendiente';
create index solicitudes_mail on public.solicitudes (mail_estado, creado_en);

------------------------------------------------------------------------------
-- Al pedirla: se fija el texto del mail con la cuenta de ese momento
------------------------------------------------------------------------------
create function public.solicitudes_preparar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p personas%rowtype;
  e record;
  cuenta text;
begin
  -- primero quién pide (así nadie averigua si otro hermano ya pidió)
  if auth.uid() is not null and new.persona_id is distinct from mi_persona() then
    raise exception 'Solo podés pedir tu propio libre deuda' using errcode = '42501';
  end if;
  if exists (select 1 from solicitudes where persona_id = new.persona_id and tipo = new.tipo and estado = 'pendiente') then
    raise exception 'Ya pediste el libre deuda y la tesorería todavía no lo resolvió. No hace falta pedirlo de nuevo.';
  end if;
  select * into p from personas where id = new.persona_id;
  select * into e from estado_cuenta where persona_id = new.persona_id;
  new.nota := nullif(btrim(new.nota), '');
  new.estado := 'pendiente';
  new.creado_en := now();
  new.atendida_en := null;
  new.atendida_por := null;
  new.mail_estado := 'pendiente';
  new.mail_intentos := 0;
  new.mail_intento_en := null;
  new.mail_enviado_en := null;
  new.mail_error := null;
  cuenta := case
    when coalesce(e.capitas_adeudadas, 0) > 0.01 or coalesce(e.derechos_congelados_pesos, 0) > 0 then
      'debe ' || concat_ws(' y ',
        case when e.capitas_adeudadas > 0.01 then
          replace(trim_scale(round(e.capitas_adeudadas, 2))::text, '.', ',')
          || case when round(e.capitas_adeudadas, 2) = 1 then ' cápita' else ' cápitas' end end,
        case when e.derechos_congelados_pesos > 0 then 'derechos' end)
      || ', ' || pesos(e.deuda_hoy_pesos) || ' al valor de hoy'
    when coalesce(e.saldo_a_favor, 0) > 0 then 'al día, con ' || pesos(e.saldo_a_favor) || ' a favor'
    else 'al día'
  end;
  new.titulo := format('Libre deuda: %s, %s', p.apellido, p.nombres);
  new.texto := format('El Q:. H:. %s %s%s pidió el libre deuda desde la app el %s.%s Estado de su cuenta en ese momento: %s.',
    p.nombres, p.apellido,
    case when p.legajo is not null then ' (legajo ' || p.legajo || ')' else '' end,
    to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY "a las" HH24:MI'),
    case when new.nota is not null then ' Para qué lo necesita: «' || new.nota || '».' else '' end,
    cuenta);
  return new;
end;
$$;

create trigger solicitudes_preparar before insert on public.solicitudes
  for each row execute function public.solicitudes_preparar();

-- Atender: solo de pendiente a atendida, con fecha y quién la atendió
create function public.solicitudes_control()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado is distinct from old.estado then
    if not (old.estado = 'pendiente' and new.estado = 'atendida') then
      raise exception 'Una solicitud atendida no vuelve atrás';
    end if;
    new.atendida_en := now();
    new.atendida_por := auth.uid();
  end if;
  return new;
end;
$$;

create trigger solicitudes_control before update on public.solicitudes
  for each row execute function public.solicitudes_control();

create trigger solicitudes_auditoria after insert or update or delete on public.solicitudes
  for each row execute function public.registrar_auditoria();

------------------------------------------------------------------------------
-- Quién ve y quién hace: cada hermano pide y ve las suyas; tesorero y revisor ven todas; atiende el tesorero
------------------------------------------------------------------------------
alter table public.solicitudes enable row level security;
create policy solicitudes_ver on public.solicitudes for select to authenticated
  using (persona_id = public.mi_persona() or public.es_staff());
create policy solicitudes_alta on public.solicitudes for insert to authenticated
  with check (persona_id = public.mi_persona());
create policy solicitudes_atender on public.solicitudes for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());
revoke all on public.solicitudes from anon, authenticated;
grant select on public.solicitudes to authenticated;
grant insert (persona_id, nota) on public.solicitudes to authenticated;
grant update (estado) on public.solicitudes to authenticated;

------------------------------------------------------------------------------
-- Envío: las solicitudes salen por la misma cola que los avisos, a la casilla de la tesorería
------------------------------------------------------------------------------
create or replace function public.avisos_tomar_lote(p_limite integer default 20)
returns table (r_id uuid, r_email text, r_nombres text, r_titulo text, r_texto text)
language plpgsql security definer set search_path = public as $$
declare
  modo text;
  destino text;
begin
  select avisos_mail, mail_tesoreria into modo, destino from ajustes where id = 1;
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

  -- Solicitudes: no dependen del modo piloto de los avisos; sin casilla cargada quedan como sin_mail
  update solicitudes set mail_estado = 'pendiente'
    where mail_estado = 'enviando' and mail_intento_en < now() - interval '30 minutes';
  if destino is null then
    update solicitudes set mail_estado = 'sin_mail' where mail_estado = 'pendiente';
    return;
  end if;
  return query
    with lote as (
      select x.id from solicitudes x where x.mail_estado = 'pendiente' order by x.creado_en limit p_limite for update skip locked
    )
    update solicitudes s set mail_estado = 'enviando', mail_intento_en = now()
    from lote
    where s.id = lote.id
    returning s.id, destino, 'Tesorero'::text, s.titulo, s.texto;
end;
$$;

create or replace function public.avisos_marcar(p_id uuid, p_ok boolean, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update avisos set
    mail_intentos = mail_intentos + 1,
    mail_estado = case when p_ok then 'enviado' when mail_intentos + 1 >= 3 then 'error' else 'pendiente' end,
    mail_enviado_en = case when p_ok then now() else null end,
    mail_error = case when p_ok then null else left(p_error, 300) end
  where id = p_id;
  if not found then
    update solicitudes set
      mail_intentos = mail_intentos + 1,
      mail_estado = case when p_ok then 'enviado' when mail_intentos + 1 >= 3 then 'error' else 'pendiente' end,
      mail_enviado_en = case when p_ok then now() else null end,
      mail_error = case when p_ok then null else left(p_error, 300) end
    where id = p_id;
  end if;
end;
$$;

-- La base espera hasta 30 segundos a la función de envío (la primera llamada del día tarda más de 5)
create or replace function public.avisos_despachar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    execute $q$select net.http_post(
      url := 'https://wvsjgypbevllztefdpab.supabase.co/functions/v1/enviar-avisos',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb,
      timeout_milliseconds := 30000)$q$;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

create trigger solicitudes_despachar after insert on public.solicitudes
  for each statement execute function public.avisos_despachar();

revoke all on function public.solicitudes_preparar(), public.solicitudes_control() from public, anon, authenticated;
