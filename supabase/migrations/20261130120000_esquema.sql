-- Tesorería Lux Fideli N.º 598 — esquema base
-- Reglas fijas: nada se borra (se anula con motivo), cada hermano ve solo lo suyo,
-- la deuda se mide en cápitas y se pasa a pesos al cobrar.

------------------------------------------------------------------------------
-- Personas y roles
------------------------------------------------------------------------------
create table public.personas (
  id                uuid primary key default gen_random_uuid(),
  legajo            integer unique,
  apellido          text not null,
  nombres           text not null,
  grado             smallint not null default 0 check (grado between 0 and 3), -- 0 = candidato
  email             text unique,
  celular           text,
  estado            text not null default 'activo'
                      check (estado in ('candidato', 'activo', 'suspendido', 'baja')),
  condicion         text not null default 'plena'
                      check (condicion in ('plena', 'exenta', 'diferencial')),
  factor_capita     numeric(4, 2) not null default 1 check (factor_capita > 0 and factor_capita <= 1),
  categoria_gl      text not null default 'comun'
                      check (categoria_gl in ('comun', 'social', 'estudios_superiores', 'menor_25', 'locacion')),
  inicio_obligacion date,
  user_id           uuid unique references auth.users (id),
  creado_en         timestamptz not null default now()
);

create table public.roles (
  user_id uuid not null references auth.users (id),
  rol     text not null check (rol in ('tesorero', 'revisor', 'admin')),
  desde   date not null default current_date,
  hasta   date,
  primary key (user_id, rol, desde)
);

create function public.tiene_rol(p_rol text, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.roles
    where user_id = p_user and rol = p_rol
      and desde <= current_date and (hasta is null or hasta >= current_date)
  );
$$;

create function public.es_tesorero() returns boolean language sql stable set search_path = public as $$
  select public.tiene_rol('tesorero');
$$;

create function public.es_revisor() returns boolean language sql stable set search_path = public as $$
  select public.tiene_rol('revisor');
$$;

create function public.es_staff() returns boolean language sql stable set search_path = public as $$
  select public.tiene_rol('tesorero') or public.tiene_rol('revisor');
$$;

create function public.mi_persona() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.personas where user_id = auth.uid();
$$;

------------------------------------------------------------------------------
-- Valores
------------------------------------------------------------------------------
create table public.valores_capita (
  vigente_desde date primary key check (vigente_desde = date_trunc('month', vigente_desde)::date),
  monto         numeric(12, 2) not null check (monto > 0)
);

create function public.valor_capita(p_fecha date default current_date)
returns numeric language sql stable set search_path = public as $$
  select monto from public.valores_capita
  where vigente_desde <= p_fecha order by vigente_desde desc limit 1;
$$;

create table public.aranceles_gl (
  id            uuid primary key default gen_random_uuid(),
  concepto      text not null,
  jurisdiccion  text not null default 'Capital Federal',
  vigente_desde date not null,
  vigente_hasta date,
  monto         numeric(12, 2) not null check (monto > 0),
  unique (concepto, jurisdiccion, vigente_desde)
);

------------------------------------------------------------------------------
-- Cargos, pagos, imputaciones y recibos
------------------------------------------------------------------------------
create table public.cargos (
  id               uuid primary key default gen_random_uuid(),
  persona_id       uuid not null references public.personas (id),
  periodo          date check (periodo = date_trunc('month', periodo)::date),
  concepto         text not null
                     check (concepto in ('capita', 'iniciacion', 'aumento_salario', 'exaltacion', 'saldo_inicial', 'otro')),
  detalle          text,
  capitas          numeric(14, 6) not null check (capitas > 0),
  valor_congelado  numeric(12, 2) check (valor_congelado > 0), -- solo si el precio quedó congelado
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now(),
  unique (persona_id, periodo, concepto)
);

create table public.pagos (
  id              uuid primary key default gen_random_uuid(),
  persona_id      uuid not null references public.personas (id),
  fecha           date not null,
  monto           numeric(12, 2) not null check (monto > 0),
  medio           text not null check (medio in ('billetera', 'transferencia', 'efectivo')),
  nro_operacion   text,
  titular_tercero text,
  comprobante     text, -- ruta en el bucket privado "comprobantes"
  nota            text,
  estado          text not null default 'pendiente'
                    check (estado in ('pendiente', 'aprobado', 'rechazado', 'anulado')),
  motivo          text,
  cargado_por     uuid default auth.uid(),
  resuelto_por    uuid,
  resuelto_en     timestamptz,
  creado_en       timestamptz not null default now()
);

create table public.imputaciones (
  id           uuid primary key default gen_random_uuid(),
  pago_id      uuid not null references public.pagos (id),
  cargo_id     uuid not null references public.cargos (id),
  monto        numeric(12, 2) not null check (monto > 0),
  valor_capita numeric(12, 2) not null check (valor_capita > 0),
  capitas      numeric(14, 6) generated always as (round(monto / valor_capita, 6)) stored,
  creado_en    timestamptz not null default now()
);

create table public.recibos (
  numero     bigint generated always as identity primary key,
  pago_id    uuid not null unique references public.pagos (id),
  emitido_en timestamptz not null default now()
);

------------------------------------------------------------------------------
-- Tesorería: Gran Tesorería, gastos del taller, préstamos y ayudas
------------------------------------------------------------------------------
create table public.movimientos_gt (
  id               uuid primary key default gen_random_uuid(),
  fecha            date not null,
  numero           text unique,
  tipo             text not null check (tipo in ('deposito', 'debito')),
  concepto         text not null,
  monto            numeric(12, 2) not null check (monto > 0),
  saldo            numeric(12, 2),
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now()
);

create table public.gastos (
  id               uuid primary key default gen_random_uuid(),
  fecha            date not null,
  concepto         text not null,
  monto            numeric(12, 2) not null check (monto > 0),
  comprobante      text,
  rendido          boolean not null default false,
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now()
);

create table public.prestamos (
  id                     uuid primary key default gen_random_uuid(),
  beneficiario_persona_id uuid references public.personas (id),
  beneficiario_texto     text,
  tipo                   text not null check (tipo in ('prestamo', 'ayuda')),
  monto                  numeric(12, 2) not null check (monto > 0),
  fecha                  date not null,
  acta                   text,
  anulado                boolean not null default false,
  motivo_anulacion       text,
  creado_por             uuid default auth.uid(),
  creado_en              timestamptz not null default now(),
  check (beneficiario_persona_id is not null or beneficiario_texto is not null)
);

create table public.devoluciones (
  id               uuid primary key default gen_random_uuid(),
  prestamo_id      uuid not null references public.prestamos (id),
  fecha            date not null,
  monto            numeric(12, 2) not null check (monto > 0),
  anulado          boolean not null default false,
  motivo_anulacion text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now()
);

-- Saldos con los que arranca la app (una sola fila)
create table public.apertura (
  id                smallint primary key default 1 check (id = 1),
  fecha             date not null,
  en_poder_tesorero numeric(12, 2) not null default 0,
  saldo_gt          numeric(12, 2) not null default 0
);

create table public.auditoria (
  id       bigint generated always as identity primary key,
  en       timestamptz not null default now(),
  usuario  uuid,
  tabla    text not null,
  registro text,
  accion   text not null,
  antes    jsonb,
  despues  jsonb
);

------------------------------------------------------------------------------
-- Vistas (security_invoker: respetan las reglas de acceso de quien consulta)
------------------------------------------------------------------------------
create view public.cargos_saldo with (security_invoker = true) as
select c.*,
       c.capitas - coalesce((
         select sum(i.capitas)
         from public.imputaciones i
         join public.pagos p on p.id = i.pago_id
         where i.cargo_id = c.id and p.estado = 'aprobado'
       ), 0) as capitas_pendientes
from public.cargos c
where not c.anulado;

create view public.estado_cuenta with (security_invoker = true) as
select pe.id as persona_id,
       pe.apellido,
       pe.nombres,
       coalesce(sum(cs.capitas_pendientes) filter (where cs.valor_congelado is null), 0)
         as capitas_adeudadas,
       coalesce(sum(round(cs.capitas_pendientes * cs.valor_congelado, 0))
                  filter (where cs.valor_congelado is not null), 0)
         as derechos_congelados_pesos,
       round(coalesce(sum(cs.capitas_pendientes) filter (where cs.valor_congelado is null), 0)
               * coalesce(public.valor_capita(), 0), 0)
         + coalesce(sum(round(cs.capitas_pendientes * cs.valor_congelado, 0))
                      filter (where cs.valor_congelado is not null), 0)
         as deuda_hoy_pesos,
       coalesce((
         select sum(p.monto - coalesce(ip.total, 0))
         from public.pagos p
         left join lateral (
           select sum(i.monto) as total from public.imputaciones i where i.pago_id = p.id
         ) ip on true
         where p.persona_id = pe.id and p.estado = 'aprobado'
       ), 0) as saldo_a_favor
from public.personas pe
left join public.cargos_saldo cs on cs.persona_id = pe.id and cs.capitas_pendientes > 0.000001
group by pe.id, pe.apellido, pe.nombres;

create view public.posicion_tesoreria with (security_invoker = true) as
select a.fecha as desde,
       a.en_poder_tesorero
         + coalesce((select sum(monto) from public.pagos where estado = 'aprobado' and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.movimientos_gt where tipo = 'deposito' and not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.gastos where not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.prestamos where not anulado and fecha >= a.fecha), 0)
         + coalesce((select sum(monto) from public.devoluciones where not anulado and fecha >= a.fecha), 0)
         as en_poder_tesorero,
       a.saldo_gt
         + coalesce((select sum(monto) from public.movimientos_gt where tipo = 'deposito' and not anulado and fecha >= a.fecha), 0)
         - coalesce((select sum(monto) from public.movimientos_gt where tipo = 'debito' and not anulado and fecha >= a.fecha), 0)
         as saldo_gt,
       coalesce((select sum(p.monto) from public.prestamos p where p.tipo = 'prestamo' and not p.anulado), 0)
         - coalesce((select sum(d.monto) from public.devoluciones d
                     join public.prestamos p on p.id = d.prestamo_id
                     where p.tipo = 'prestamo' and not d.anulado and not p.anulado), 0)
         as prestamos_a_cobrar
from public.apertura a;

------------------------------------------------------------------------------
-- Imputación: aplica los pagos aprobados a las cápitas más antiguas primero.
-- Cápita atrasada: al valor vigente a la fecha del pago. Derecho congelado: a su valor.
------------------------------------------------------------------------------
create function public.imputar(p_persona uuid, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  pg record;
  cg record;
  resto numeric;
  valor numeric;
  pendiente numeric;
  usar numeric;
begin
  if not public.es_staff() then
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

-- Para aplicar un saldo a favor a cargos nuevos (por ejemplo, un mes pagado por adelantado)
create function public.imputar_saldo(p_persona uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_tesorero() then
    raise exception 'Solo el tesorero aplica saldos a favor';
  end if;
  perform public.imputar(p_persona, current_date);
end;
$$;

-- Cápitas del mes para hermanos activos que pagan (las exentas no generan cargo)
create function public.generar_capitas(p_periodo date)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer;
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
  return n;
end;
$$;

------------------------------------------------------------------------------
-- Controles
------------------------------------------------------------------------------
create function public.pagos_control()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  yo uuid := auth.uid();
  pagador uuid;
begin
  select user_id into pagador from personas where id = new.persona_id;

  if tg_op = 'INSERT' then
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

  -- UPDATE: solo cambia el estado; lo demás no se edita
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

create trigger pagos_control before insert or update on public.pagos
  for each row execute function public.pagos_control();

-- Al aprobar: recibo e imputación
create function public.pagos_al_aprobar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado <> 'aprobado') then
    insert into recibos (pago_id) values (new.id);
    perform public.imputar(new.persona_id, new.fecha);
  end if;
  return null;
end;
$$;

create trigger pagos_al_aprobar after insert or update on public.pagos
  for each row execute function public.pagos_al_aprobar();

-- Imputaciones: solo sobre pagos aprobados y sin pasarse
create function public.imputaciones_control()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select estado from pagos where id = new.pago_id) <> 'aprobado' then
    raise exception 'Solo se imputan pagos aprobados';
  end if;
  if (select coalesce(sum(monto), 0) from imputaciones where pago_id = new.pago_id) + new.monto
     > (select monto from pagos where id = new.pago_id) then
    raise exception 'La imputación supera el monto del pago';
  end if;
  if (select capitas_pendientes from cargos_saldo where id = new.cargo_id)
     < round(new.monto / new.valor_capita, 6) - 0.00001 then
    raise exception 'La imputación supera lo que queda del cargo';
  end if;
  return new;
end;
$$;

create trigger imputaciones_control before insert on public.imputaciones
  for each row execute function public.imputaciones_control();

-- Movimientos que no se editan: solo se anulan con motivo (y un gasto se marca rendido)
create function public.solo_anular()
returns trigger language plpgsql set search_path = public as $$
declare
  libres text[] := array['anulado', 'motivo_anulacion', 'rendido'];
begin
  if (to_jsonb(new) - libres) is distinct from (to_jsonb(old) - libres) then
    raise exception 'Este registro no se edita: se anula con motivo y se carga de nuevo';
  end if;
  if old.anulado and not new.anulado then
    raise exception 'Una anulación no se revierte';
  end if;
  if new.anulado and not old.anulado and coalesce(btrim(new.motivo_anulacion), '') = '' then
    raise exception 'Anular requiere un motivo';
  end if;
  if coalesce((to_jsonb(old) ->> 'rendido')::boolean, false)
     and not coalesce((to_jsonb(new) ->> 'rendido')::boolean, false) then
    raise exception 'Un gasto rendido no vuelve atrás';
  end if;
  return new;
end;
$$;

create trigger cargos_solo_anular before update on public.cargos
  for each row execute function public.solo_anular();
create trigger movimientos_gt_solo_anular before update on public.movimientos_gt
  for each row execute function public.solo_anular();
create trigger gastos_solo_anular before update on public.gastos
  for each row execute function public.solo_anular();
create trigger prestamos_solo_anular before update on public.prestamos
  for each row execute function public.solo_anular();
create trigger devoluciones_solo_anular before update on public.devoluciones
  for each row execute function public.solo_anular();

-- Registro de auditoría
create function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into auditoria (usuario, tabla, registro, accion, antes, despues)
  values (
    auth.uid(),
    tg_table_name,
    coalesce(v ->> 'id', v ->> 'numero', v ->> 'user_id', v ->> 'vigente_desde'),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['personas', 'roles', 'valores_capita', 'aranceles_gl', 'cargos', 'pagos',
                           'imputaciones', 'recibos', 'movimientos_gt', 'gastos', 'prestamos',
                           'devoluciones', 'apertura']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.registrar_auditoria()',
      t || '_auditoria', t);
  end loop;
end;
$$;

------------------------------------------------------------------------------
-- Reglas de acceso (Row Level Security)
------------------------------------------------------------------------------
alter table public.personas       enable row level security;
alter table public.roles          enable row level security;
alter table public.valores_capita enable row level security;
alter table public.aranceles_gl   enable row level security;
alter table public.cargos         enable row level security;
alter table public.pagos          enable row level security;
alter table public.imputaciones   enable row level security;
alter table public.recibos        enable row level security;
alter table public.movimientos_gt enable row level security;
alter table public.gastos         enable row level security;
alter table public.prestamos      enable row level security;
alter table public.devoluciones   enable row level security;
alter table public.apertura       enable row level security;
alter table public.auditoria      enable row level security;

-- Personas: cada uno se ve a sí mismo; tesorero y revisor ven a todos
create policy personas_ver on public.personas for select to authenticated
  using (user_id = auth.uid() or public.es_staff());
create policy personas_alta on public.personas for insert to authenticated
  with check (public.es_tesorero());
create policy personas_cambio on public.personas for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

-- Roles: cada uno ve los suyos; los asigna el administrador
create policy roles_ver on public.roles for select to authenticated
  using (user_id = auth.uid() or public.es_staff() or public.tiene_rol('admin'));
create policy roles_alta on public.roles for insert to authenticated
  with check (public.tiene_rol('admin'));
create policy roles_cambio on public.roles for update to authenticated
  using (public.tiene_rol('admin')) with check (public.tiene_rol('admin'));

-- Valores de cápita y aranceles: los ve cualquier hermano; los carga el tesorero
create policy valores_ver on public.valores_capita for select to authenticated using (true);
create policy valores_alta on public.valores_capita for insert to authenticated
  with check (public.es_tesorero());
create policy valores_cambio on public.valores_capita for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy aranceles_ver on public.aranceles_gl for select to authenticated using (true);
create policy aranceles_alta on public.aranceles_gl for insert to authenticated
  with check (public.es_tesorero());
create policy aranceles_cambio on public.aranceles_gl for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

-- Cargos: cada uno ve los suyos
create policy cargos_ver on public.cargos for select to authenticated
  using (persona_id = public.mi_persona() or public.es_staff());
create policy cargos_alta on public.cargos for insert to authenticated
  with check (public.es_tesorero());
create policy cargos_cambio on public.cargos for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

-- Pagos: cada uno ve e informa los suyos; los resuelven tesorero o revisor (con los controles de arriba)
create policy pagos_ver on public.pagos for select to authenticated
  using (persona_id = public.mi_persona() or public.es_staff());
create policy pagos_alta on public.pagos for insert to authenticated
  with check (persona_id = public.mi_persona() or public.es_tesorero());
create policy pagos_cambio on public.pagos for update to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- Imputaciones y recibos: solo lectura (los escribe la base)
create policy imputaciones_ver on public.imputaciones for select to authenticated
  using (public.es_staff() or exists (
    select 1 from public.pagos p where p.id = pago_id and p.persona_id = public.mi_persona()));
create policy recibos_ver on public.recibos for select to authenticated
  using (public.es_staff() or exists (
    select 1 from public.pagos p where p.id = pago_id and p.persona_id = public.mi_persona()));

-- Dinero de la tesorería, préstamos, ayudas y auditoría: solo tesorero y revisor
create policy movimientos_gt_ver on public.movimientos_gt for select to authenticated using (public.es_staff());
create policy movimientos_gt_alta on public.movimientos_gt for insert to authenticated with check (public.es_tesorero());
create policy movimientos_gt_cambio on public.movimientos_gt for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy gastos_ver on public.gastos for select to authenticated using (public.es_staff());
create policy gastos_alta on public.gastos for insert to authenticated with check (public.es_tesorero());
create policy gastos_cambio on public.gastos for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy prestamos_ver on public.prestamos for select to authenticated using (public.es_staff());
create policy prestamos_alta on public.prestamos for insert to authenticated with check (public.es_tesorero());
create policy prestamos_cambio on public.prestamos for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy devoluciones_ver on public.devoluciones for select to authenticated using (public.es_staff());
create policy devoluciones_alta on public.devoluciones for insert to authenticated with check (public.es_tesorero());
create policy devoluciones_cambio on public.devoluciones for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy apertura_ver on public.apertura for select to authenticated using (public.es_staff());
create policy apertura_alta on public.apertura for insert to authenticated with check (public.es_tesorero());
create policy apertura_cambio on public.apertura for update to authenticated
  using (public.es_tesorero()) with check (public.es_tesorero());

create policy auditoria_ver on public.auditoria for select to authenticated using (public.es_staff());

------------------------------------------------------------------------------
-- Permisos explícitos: nadie borra nada; anónimos no ven nada
------------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update on public.personas, public.roles, public.valores_capita, public.aranceles_gl,
  public.cargos, public.pagos, public.movimientos_gt, public.gastos, public.prestamos,
  public.devoluciones, public.apertura to authenticated;

grant execute on function public.tiene_rol(text, uuid), public.es_tesorero(), public.es_revisor(),
  public.es_staff(), public.mi_persona(), public.valor_capita(date), public.generar_capitas(date),
  public.imputar_saldo(uuid) to authenticated;
