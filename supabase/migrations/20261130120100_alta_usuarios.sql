-- Solo pueden crear usuario los mails que están en el padrón (y no dados de baja).
-- Al crearse, el usuario queda vinculado a su ficha de hermano.

create function public.alta_usuario_controlar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or not exists (
    select 1 from public.personas
    where lower(email) = lower(new.email) and estado <> 'baja'
  ) then
    raise exception 'Ese mail no está en el padrón de la logia';
  end if;
  return new;
end;
$$;

create function public.alta_usuario_vincular()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.personas
  set user_id = new.id
  where lower(email) = lower(new.email) and user_id is null;
  return null;
end;
$$;

create trigger alta_usuario_controlar before insert on auth.users
  for each row execute function public.alta_usuario_controlar();
create trigger alta_usuario_vincular after insert on auth.users
  for each row execute function public.alta_usuario_vincular();
