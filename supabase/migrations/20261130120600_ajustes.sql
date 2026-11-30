-- Datos para pagar que ven todos los hermanos: plazo del mes, cuenta para transferir y pago en efectivo.
-- Los edita el tesorero desde la app; una sola fila.

create table public.ajustes (
  id             smallint primary key default 1 check (id = 1),
  dia_desde      smallint not null default 1 check (dia_desde between 1 and 31),
  dia_hasta      smallint not null default 10 check (dia_hasta between 1 and 31),
  billetera      text,
  titular        text,
  alias          text,
  cvu            text,
  efectivo       text default 'En tenida, directamente al tesorero. Te llega el recibo igual.',
  nota           text,
  actualizado_en timestamptz not null default now(),
  check (dia_hasta >= dia_desde)
);

insert into public.ajustes (id) values (1);

create trigger ajustes_auditoria after insert or update or delete on public.ajustes
  for each row execute function public.registrar_auditoria();

alter table public.ajustes enable row level security;

create policy ajustes_ver on public.ajustes for select to authenticated using (true);
create policy ajustes_cambio on public.ajustes for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

revoke all on public.ajustes from anon, authenticated;
grant select, update on public.ajustes to authenticated;
