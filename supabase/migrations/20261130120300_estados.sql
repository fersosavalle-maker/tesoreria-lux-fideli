-- Altas, suspensiones y bajas de hermanos.
-- Nada se borra: una baja (renuncia, expulsión, pase, fallecimiento) cambia el estado, con fecha y motivo.
-- Suspendido: deja de generar cápitas pero sigue viendo su cuenta (para poder regularizar).
-- Baja: deja de generar cápitas y pierde el acceso a la app; su historial queda para tesorero y revisor.

alter table public.personas
  add column estado_desde date,
  add column motivo_estado text;

create function public.personas_control()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.estado is distinct from old.estado then
    if new.estado in ('suspendido', 'baja') and coalesce(btrim(new.motivo_estado), '') = '' then
      raise exception 'Suspender o dar de baja requiere un motivo (renuncia, expulsión, inasistencia, etc.)';
    end if;
    new.estado_desde := coalesce(new.estado_desde, current_date);
  end if;
  return new;
end;
$$;

create trigger personas_control before insert or update on public.personas
  for each row execute function public.personas_control();

-- Quien está dado de baja deja de ser "su propia persona" para la app:
-- todas las reglas que usan mi_persona() le cierran el acceso a cargos, pagos, recibos y comprobantes.
create or replace function public.mi_persona() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.personas where user_id = auth.uid() and estado <> 'baja';
$$;

alter policy personas_ver on public.personas
  using ((user_id = auth.uid() and estado <> 'baja') or public.es_staff());
