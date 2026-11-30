-- Al generar las cápitas del mes, los saldos a favor (meses pagados por adelantado) se aplican solos.
create or replace function public.generar_capitas(p_periodo date)
returns integer language plpgsql security invoker set search_path = public as $$
declare
  n integer;
  r record;
begin
  if not public.es_tesorero() then
    raise exception 'Solo el tesorero genera cargos';
  end if;
  insert into cargos (persona_id, periodo, concepto, capitas)
  select id, date_trunc('month', p_periodo)::date, 'capita', factor_capita
  from personas
  where estado = 'activo' and condicion <> 'exenta'
    and (inicio_obligacion is null or inicio_obligacion <= date_trunc('month', p_periodo)::date)
  on conflict (persona_id, periodo, concepto) do nothing;
  get diagnostics n = row_count;

  for r in select distinct persona_id from pagos where estado = 'aprobado' loop
    perform public.imputar_saldo(r.persona_id);
  end loop;
  return n;
end;
$$;
