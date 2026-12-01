-- Anular un pago aprobado por error (por ejemplo, aprobado dos veces). No se borra: queda anulado con motivo.
-- Lo que cubría vuelve a figurar como deuda (las imputaciones de pagos anulados ya no cuentan), lo que les
-- sobre a los otros pagos del hermano se vuelve a aplicar, y al hermano le llega un aviso.

alter table public.avisos drop constraint avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('capita_mes', 'recordatorio', 'valor_nuevo', 'pago_aprobado', 'pago_rechazado', 'pago_anulado', 'prueba'));

-- Al aprobar: recibo e imputación. Al anular: se reacomodan los otros pagos del hermano.
create or replace function public.pagos_al_aprobar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado <> 'aprobado') then
    if new.medio <> 'traspaso' then
      insert into recibos (pago_id) values (new.id);
    end if;
    perform public.imputar(new.persona_id, new.fecha);
  elsif tg_op = 'UPDATE' and new.estado = 'anulado' and old.estado = 'aprobado' then
    perform public.imputar(new.persona_id, new.fecha);
  end if;
  return null;
end;
$$;

create or replace function public.pagos_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
declare nro bigint;
begin
  if new.medio = 'traspaso' then return null; end if;
  select numero into nro from recibos where pago_id = new.id;
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado <> 'aprobado') then
    insert into avisos (persona_id, tipo, titulo, texto)
    values (new.persona_id, 'pago_aprobado', 'Pago aprobado',
      format('Tu pago de %s del %s fue aprobado. Recibo N.º 0001-%s: lo ves en «Mis pagos».',
        pesos(new.monto), to_char(new.fecha, 'DD/MM/YYYY'), lpad(coalesce(nro, 0)::text, 8, '0')));
  elsif tg_op = 'UPDATE' and new.estado = 'rechazado' and old.estado <> 'rechazado' then
    insert into avisos (persona_id, tipo, titulo, texto)
    values (new.persona_id, 'pago_rechazado', 'Pago rechazado',
      format('Tu pago de %s del %s fue rechazado: %s. Podés volver a informarlo desde la app.',
        pesos(new.monto), to_char(new.fecha, 'DD/MM/YYYY'), new.motivo));
  elsif tg_op = 'UPDATE' and new.estado = 'anulado' and old.estado <> 'anulado' then
    insert into avisos (persona_id, tipo, titulo, texto)
    values (new.persona_id, 'pago_anulado', 'Pago anulado',
      format('La tesorería anuló el registro de tu pago de %s del %s%s: %s. Tu cuenta ya está corregida en la app.',
        pesos(new.monto), to_char(new.fecha, 'DD/MM/YYYY'),
        case when nro is not null then ' (recibo N.º 0001-' || lpad(nro::text, 8, '0') || ', que queda sin efecto)' else '' end,
        new.motivo));
  end if;
  return null;
end;
$$;
