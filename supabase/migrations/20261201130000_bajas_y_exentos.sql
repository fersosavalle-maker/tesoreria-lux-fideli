-- 1) Baja con fecha: las cápitas de los meses posteriores a la fecha de la baja dejan de contar como deuda.
--    La del mes de la baja sigue contando (vence el día 1). No se anula ni se borra nada: si la fecha se corrige
--    o el hermano se reincorpora, esas cápitas vuelven a contar solas.
-- 2) Exentos: no reciben avisos (ni en la app ni por mail).
-- 3) Al cambiar de estado sin indicar fecha, la fecha es la de hoy (antes podía quedar la del estado anterior).

create or replace view public.cargos_saldo with (security_invoker = true) as
select c.*,
       c.capitas - coalesce((
         select sum(i.capitas)
         from public.imputaciones i
         join public.pagos p on p.id = i.pago_id
         where i.cargo_id = c.id and p.estado = 'aprobado'
       ), 0) as capitas_pendientes
from public.cargos c
where not c.anulado
  and not exists (
    select 1 from public.personas pe
    where pe.id = c.persona_id and pe.estado = 'baja' and c.periodo is not null and c.periodo > pe.estado_desde);

create or replace function public.personas_control()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.estado is distinct from old.estado then
    if new.estado in ('suspendido', 'baja') and coalesce(btrim(new.motivo_estado), '') = '' then
      raise exception 'Suspender o dar de baja requiere un motivo (renuncia, expulsión, inasistencia, etc.)';
    end if;
    if tg_op = 'UPDATE' and new.estado_desde is not distinct from old.estado_desde then
      new.estado_desde := null; -- no vino una fecha nueva: va la de hoy
    end if;
    new.estado_desde := coalesce(new.estado_desde, current_date);
  end if;
  if new.estado in ('suspendido', 'baja') and new.estado_desde is null then
    raise exception 'Falta la fecha de la suspensión o de la baja';
  end if;
  return new;
end;
$$;

-- Si cambia el estado o la fecha, lo que el hermano tenga a favor se vuelve a aplicar a lo que cuenta
create function public.personas_reimputar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.estado, new.estado_desde) is distinct from (old.estado, old.estado_desde)
     and (public.es_staff() or public.es_consola()) then
    perform public.imputar(new.id, current_date);
  end if;
  return null;
end;
$$;

create trigger personas_reimputar after update on public.personas
  for each row execute function public.personas_reimputar();

-- Exentos: ningún aviso (salvo el de prueba del sistema)
create function public.avisos_filtrar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo <> 'prueba'
     and exists (select 1 from personas where id = new.persona_id and condicion = 'exenta') then
    return null;
  end if;
  return new;
end;
$$;

create trigger avisos_filtrar before insert on public.avisos
  for each row execute function public.avisos_filtrar();

-- Los que ya estuvieran en cola para exentos no salen por mail
update public.avisos av set mail_estado = 'omitido'
from public.personas p
where p.id = av.persona_id and p.condicion = 'exenta' and av.mail_estado = 'pendiente' and av.tipo <> 'prueba';

revoke all on function public.personas_reimputar(), public.avisos_filtrar() from public, anon, authenticated;
