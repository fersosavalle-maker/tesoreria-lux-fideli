-- Derechos y aranceles por hermano: aumento de salario y exaltación (en cápitas, congeladas al valor del día),
-- y lo que se compra o tramita en la Gran Logia (plancha de pase y quite, mandiles, ritual, diploma, etc., en pesos).
-- Se cargan como deuda del hermano o como cobrados en el momento. Un pago puede ir dirigido a un cargo:
-- primero cubre ese cargo y lo que sobre sigue la regla de siempre (lo más viejo primero).

alter table public.cargos drop constraint cargos_concepto_check;
alter table public.cargos add constraint cargos_concepto_check
  check (concepto in ('capita', 'iniciacion', 'aumento_salario', 'exaltacion', 'arancel', 'saldo_inicial', 'otro'));

alter table public.pagos add column cargo_id uuid references public.cargos (id);

-- El destino de un pago es del mismo hermano y no cambia después
create function public.pagos_destino()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.cargo_id is distinct from old.cargo_id then
      raise exception 'Un pago no se edita: se anula y se carga de nuevo';
    end if;
    return new;
  end if;
  if new.cargo_id is not null and not exists (
       select 1 from cargos where id = new.cargo_id and persona_id = new.persona_id and not anulado) then
    raise exception 'Ese pago no corresponde a un cargo de este hermano';
  end if;
  return new;
end;
$$;

create trigger pagos_destino before insert or update on public.pagos
  for each row execute function public.pagos_destino();

-- Imputar: cada pago cubre primero el cargo al que va dirigido; después, lo más viejo primero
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

-- Registrar un derecho o arancel (y, si se cobró en el momento, el pago con su recibo), todo junto.
-- Corre con los permisos de quien la llama: solo el tesorero puede crear cargos y cobros aprobados.
create function public.registrar_cargo(
  p_persona uuid, p_concepto text, p_detalle text, p_capitas numeric, p_valor numeric,
  p_cobrado numeric default null, p_medio text default null, p_fecha date default null, p_nro_operacion text default null)
returns table (cargo uuid, pago uuid)
language plpgsql security invoker set search_path = public as $$
declare
  c uuid;
  pg uuid;
begin
  if p_concepto not in ('aumento_salario', 'exaltacion', 'arancel', 'otro') then
    raise exception 'Concepto no válido';
  end if;
  if coalesce(btrim(p_detalle), '') = '' then
    raise exception 'Falta el concepto';
  end if;
  insert into cargos (persona_id, concepto, detalle, capitas, valor_congelado)
  values (p_persona, p_concepto, btrim(p_detalle), p_capitas, p_valor)
  returning id into c;
  if p_cobrado is not null then
    if p_cobrado > round(p_capitas * p_valor, 0) then
      raise exception 'Lo cobrado supera el importe del concepto';
    end if;
    insert into pagos (persona_id, fecha, monto, medio, nro_operacion, estado, cargo_id)
    values (p_persona, coalesce(p_fecha, (now() at time zone 'America/Argentina/Buenos_Aires')::date), p_cobrado,
            coalesce(p_medio, 'efectivo'), nullif(btrim(p_nro_operacion), ''), 'aprobado', c)
    returning id into pg;
  end if;
  return query select c, pg;
end;
$$;

revoke all on function public.pagos_destino() from public, anon, authenticated;
revoke all on function public.registrar_cargo(uuid, text, text, numeric, numeric, numeric, text, date, text) from public, anon;
grant execute on function public.registrar_cargo(uuid, text, text, numeric, numeric, numeric, text, date, text) to authenticated;
