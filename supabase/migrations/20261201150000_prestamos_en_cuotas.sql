-- Préstamos y ayudas a hermanos. Un préstamo se devuelve en cuotas mensuales; una ayuda no se devuelve.
-- Los ven solo tesorero y revisor (como ya estaba). La plata sale de lo que tiene el tesorero y las devoluciones vuelven.

alter table public.prestamos
  add column medio         text not null default 'efectivo' check (medio in ('efectivo', 'transferencia', 'billetera')),
  add column cuotas        smallint check (cuotas between 1 and 60),
  add column primera_cuota date check (primera_cuota = date_trunc('month', primera_cuota)::date),
  add column detalle       text;

-- Un préstamo nuevo dice en cuántas cuotas y desde qué mes; una ayuda, no
alter table public.prestamos add constraint prestamos_cuotas
  check (tipo = 'ayuda' or (cuotas is not null and primera_cuota is not null)) not valid;

alter table public.devoluciones add column medio text not null default 'efectivo'
  check (medio in ('efectivo', 'transferencia', 'billetera'));

-- Devoluciones: solo de préstamos vigentes y sin pasarse de lo que falta
create function public.devoluciones_control()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  pr prestamos%rowtype;
  devuelto numeric;
begin
  select * into pr from prestamos where id = new.prestamo_id;
  if pr.tipo <> 'prestamo' then
    raise exception 'Una ayuda no se devuelve';
  end if;
  if pr.anulado then
    raise exception 'Ese préstamo está anulado';
  end if;
  select coalesce(sum(monto), 0) into devuelto from devoluciones where prestamo_id = new.prestamo_id and not anulado;
  if devuelto + new.monto > pr.monto then
    raise exception 'La devolución supera lo que falta del préstamo (faltan %)', pesos(pr.monto - devuelto);
  end if;
  return new;
end;
$$;

create trigger devoluciones_control before insert on public.devoluciones
  for each row execute function public.devoluciones_control();

revoke all on function public.devoluciones_control() from public, anon, authenticated;
