-- Carga del traspaso: los pagos de 2026 que cobró el tesorero saliente entran con medio "traspaso".
-- Solo se pueden cargar desde el SQL Editor de Supabase (nunca desde la app), entran aprobados,
-- se imputan como cualquier pago y no emiten recibo (los recibos de esos cobros los dio el tesorero saliente).

alter table public.pagos drop constraint pagos_medio_check;
alter table public.pagos add constraint pagos_medio_check
  check (medio in ('billetera', 'transferencia', 'efectivo', 'traspaso'));

create function public.es_consola() returns boolean language sql stable set search_path = public as $$
  select auth.uid() is null and session_user in ('postgres', 'supabase_admin');
$$;

create or replace function public.pagos_control()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  yo uuid := auth.uid();
  pagador uuid;
begin
  select user_id into pagador from personas where id = new.persona_id;

  if tg_op = 'INSERT' then
    if new.medio = 'traspaso' then
      if not public.es_consola() then
        raise exception 'Los pagos del traspaso se cargan solo desde la consola de la base';
      end if;
      new.estado := 'aprobado';
      new.cargado_por := null;
      new.resuelto_por := null;
      new.resuelto_en := now();
      return new;
    end if;
    new.cargado_por := yo;
    new.resuelto_por := null;
    new.resuelto_en := null;
    if new.estado = 'aprobado' then
      if not public.es_tesorero() then
        raise exception 'Solo el tesorero registra cobros como aprobados';
      end if;
      if pagador = yo then
        raise exception 'Nadie aprueba sus propios pagos';
      end if;
      new.resuelto_por := yo;
      new.resuelto_en := now();
    elsif new.estado <> 'pendiente' then
      raise exception 'Un pago nuevo entra pendiente';
    end if;
    return new;
  end if;

  if (new.persona_id, new.fecha, new.monto, new.medio, new.nro_operacion, new.titular_tercero,
      new.comprobante, new.nota, new.cargado_por, new.creado_en)
     is distinct from
     (old.persona_id, old.fecha, old.monto, old.medio, old.nro_operacion, old.titular_tercero,
      old.comprobante, old.nota, old.cargado_por, old.creado_en) then
    raise exception 'Un pago no se edita: se anula y se carga de nuevo';
  end if;
  if not ((old.estado = 'pendiente' and new.estado in ('aprobado', 'rechazado'))
          or (old.estado = 'aprobado' and new.estado = 'anulado')) then
    raise exception 'Cambio de estado no permitido: % a %', old.estado, new.estado;
  end if;
  if pagador = yo then
    raise exception 'Nadie resuelve sus propios pagos';
  end if;
  if not (public.es_tesorero() or (public.es_revisor() and public.tiene_rol('tesorero', pagador))) then
    raise exception 'Sin permiso para resolver este pago';
  end if;
  if new.estado in ('rechazado', 'anulado') and coalesce(btrim(new.motivo), '') = '' then
    raise exception 'Rechazar o anular un pago requiere un motivo';
  end if;
  new.resuelto_por := yo;
  new.resuelto_en := now();
  return new;
end;
$$;

create or replace function public.pagos_al_aprobar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado <> 'aprobado') then
    if new.medio <> 'traspaso' then
      insert into recibos (pago_id) values (new.id);
    end if;
    perform public.imputar(new.persona_id, new.fecha);
  end if;
  return null;
end;
$$;

-- imputar: además de tesorero y revisor, la consola de la base (para la carga del traspaso)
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
    select p.id, p.monto - coalesce((select sum(i.monto) from imputaciones i where i.pago_id = p.id), 0) as resto
    from pagos p
    where p.persona_id = p_persona and p.estado = 'aprobado'
    order by p.fecha, p.creado_en
  loop
    resto := pg.resto;
    continue when resto <= 0;
    for cg in
      select * from cargos_saldo
      where persona_id = p_persona and capitas_pendientes > 0.000001
      order by coalesce(periodo, creado_en::date), creado_en
    loop
      exit when resto <= 0;
      valor := coalesce(cg.valor_congelado, public.valor_capita(p_fecha));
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

revoke all on function public.es_consola() from public, anon, authenticated;
