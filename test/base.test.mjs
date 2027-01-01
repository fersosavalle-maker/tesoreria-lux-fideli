// Pruebas de las reglas de acceso y de cobro, contra un Postgres local (PGlite).
// Correr con: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const U = {
  tes: '00000000-0000-0000-0000-0000000000a1',
  rev: '00000000-0000-0000-0000-0000000000a2',
  a: '00000000-0000-0000-0000-0000000000a3',
  b: '00000000-0000-0000-0000-0000000000a4',
};
const P = {
  tes: '10000000-0000-0000-0000-0000000000b1',
  rev: '10000000-0000-0000-0000-0000000000b2',
  a: '10000000-0000-0000-0000-0000000000b3',
  b: '10000000-0000-0000-0000-0000000000b4',
  cand: '10000000-0000-0000-0000-0000000000b5',
  exento: '10000000-0000-0000-0000-0000000000b6',
};

const SEED = `
insert into public.personas (id, legajo, apellido, nombres, grado, email, estado, condicion) values
  ('${P.tes}', 1, 'TESORERO', 'Ejemplo', 3, 'tesorero@ejemplo.com', 'activo', 'plena'),
  ('${P.rev}', 2, 'REVISOR', 'Ejemplo', 3, 'revisor@ejemplo.com', 'activo', 'plena'),
  ('${P.a}', 3, 'HERMANO', 'A', 1, 'a@ejemplo.com', 'activo', 'plena'),
  ('${P.b}', 4, 'HERMANO', 'B', 2, 'B@Ejemplo.com', 'activo', 'plena'),
  ('${P.cand}', null, 'CANDIDATO', 'C', 0, null, 'candidato', 'plena'),
  ('${P.exento}', 5, 'HONOR', 'D', 3, null, 'activo', 'exenta');
-- al crearse cada usuario, el alta lo vincula con su ficha por el mail
insert into auth.users (id, email) values
  ('${U.tes}', 'tesorero@ejemplo.com'), ('${U.rev}', 'revisor@ejemplo.com'),
  ('${U.a}', 'a@ejemplo.com'), ('${U.b}', 'b@ejemplo.com');
insert into public.roles (user_id, rol, desde) values
  ('${U.tes}', 'tesorero', '2026-01-01'), ('${U.rev}', 'revisor', '2026-01-01');
insert into public.valores_capita (vigente_desde, monto) values ('2026-08-01', 40000), ('2026-11-01', 45000);
insert into public.cargos (persona_id, periodo, concepto, capitas) values
  ('${P.a}', '2026-11-01', 'capita', 1),
  ('${P.b}', '2026-10-01', 'capita', 1),
  ('${P.b}', '2026-11-01', 'capita', 1),
  ('${P.tes}', '2026-11-01', 'capita', 1);
insert into public.cargos (persona_id, concepto, capitas, valor_congelado, detalle) values
  ('${P.cand}', 'iniciacion', 10, 40000, 'Iniciación: 10 cápitas congeladas a $40.000');
insert into public.apertura (fecha, en_poder_tesorero, saldo_gt) values ('2026-11-30', 165800, 1081692);
`;

async function nuevaBase() {
  const db = new PGlite();
  await db.exec(readFileSync('test/auth_stub.sql', 'utf8'));
  const migraciones = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql') && !f.includes('storage'))
    .sort();
  for (const f of migraciones) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.exec(SEED);
  await db.exec('delete from public.avisos'); // los valores de prueba disparan avisos de valor nuevo
  return db;
}

// Ejecuta una consulta como un usuario logueado
async function como(db, uid, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

const informar = (db, uid, persona, monto, fecha = '2026-11-30') =>
  como(db, uid,
    `insert into public.pagos (persona_id, fecha, monto, medio) values ($1, $2, $3, 'billetera') returning id`,
    [persona, fecha, monto]).then((r) => r.rows[0].id);

const resolver = (db, uid, pago, estado, motivo = null) =>
  como(db, uid, `update public.pagos set estado = $2, motivo = $3 where id = $1`, [pago, estado, motivo]);

const estado = (db, uid, persona) =>
  como(db, uid, `select * from public.estado_cuenta where persona_id = $1`, [persona]).then((r) => r.rows[0]);

test('solo entra quien está en el padrón, y queda vinculado a su ficha', async () => {
  const db = await nuevaBase();
  await assert.rejects(
    db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'curioso@ejemplo.com')`),
    /no está en el padrón/);
  const b = await db.query('select user_id from public.personas where id = $1', [P.b]);
  assert.equal(b.rows[0].user_id, U.b); // el mail se compara sin importar mayúsculas
});

test('un hermano ve solo sus propios datos', async () => {
  const db = await nuevaBase();
  assert.equal((await como(db, U.a, 'select * from public.personas')).rows.length, 1);
  const cargos = (await como(db, U.a, 'select persona_id from public.cargos')).rows;
  assert.equal(cargos.length, 1);
  assert.equal(cargos[0].persona_id, P.a);
  assert.equal((await como(db, U.a, 'select * from public.estado_cuenta')).rows.length, 1);
  // los pagos, recibos e imputaciones de otro hermano tampoco
  const deB = await informar(db, U.b, P.b, 90000);
  await resolver(db, U.tes, deB, 'aprobado');
  for (const t of ['pagos', 'recibos', 'imputaciones']) {
    assert.equal((await como(db, U.a, `select * from public.${t}`)).rows.length, 0, t);
  }
  assert.equal((await como(db, U.b, 'select * from public.pagos')).rows.length, 1);
});

test('un hermano no ve la tesorería, los préstamos ni la auditoría', async () => {
  const db = await nuevaBase();
  await como(db, U.tes, `insert into public.movimientos_gt (fecha, tipo, concepto, monto) values ('2026-12-01', 'deposito', 'Depósito', 100000)`);
  await como(db, U.tes, `insert into public.gastos (fecha, concepto, monto) values ('2026-12-01', 'Flores', 5000)`);
  await como(db, U.tes, `insert into public.prestamos (beneficiario_persona_id, tipo, monto, fecha) values ('${P.b}', 'ayuda', 50000, '2026-12-01')`);
  for (const t of ['movimientos_gt', 'gastos', 'prestamos', 'auditoria', 'apertura', 'posicion_tesoreria']) {
    assert.equal((await como(db, U.a, `select * from public.${t}`)).rows.length, 0, t);
  }
  // el beneficiario de una ayuda tampoco la ve
  assert.equal((await como(db, U.b, 'select * from public.prestamos')).rows.length, 0);
  assert.equal((await como(db, U.rev, 'select * from public.prestamos')).rows.length, 1);
});

test('un hermano informa su pago, pero no el de otro ni uno ya aprobado', async () => {
  const db = await nuevaBase();
  await informar(db, U.a, P.a, 45000);
  await assert.rejects(informar(db, U.a, P.b, 45000), /row-level security/);
  await assert.rejects(
    como(db, U.a, `insert into public.pagos (persona_id, fecha, monto, medio, estado) values ($1, '2026-11-30', 45000, 'efectivo', 'aprobado')`, [P.a]),
    /tesorero/);
});

test('un hermano no puede aprobar su propio pago', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  const r = await resolver(db, U.a, pago, 'aprobado');
  assert.equal(r.affectedRows, 0);
  const p = await como(db, U.tes, 'select estado from public.pagos where id = $1', [pago]);
  assert.equal(p.rows[0].estado, 'pendiente');
});

test('al aprobar se emite el recibo y se cancela la cápita', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  assert.equal(Number((await estado(db, U.a, P.a)).capitas_adeudadas), 1);
  await resolver(db, U.tes, pago, 'aprobado');
  assert.equal((await como(db, U.a, 'select * from public.recibos')).rows.length, 1);
  const e = await estado(db, U.a, P.a);
  assert.equal(Number(e.capitas_adeudadas), 0);
  assert.equal(Number(e.saldo_a_favor), 0);
});

test('la cápita atrasada se cobra al valor vigente al momento de pagar', async () => {
  const db = await nuevaBase();
  // debe octubre (cuando valía $40.000) y noviembre; paga en noviembre a $45.000 cada una
  const pago = await informar(db, U.b, P.b, 90000, '2026-11-29');
  await resolver(db, U.tes, pago, 'aprobado');
  const e = await estado(db, U.b, P.b);
  assert.equal(Number(e.capitas_adeudadas), 0);
  assert.equal(Number(e.saldo_a_favor), 0);
  const valores = (await como(db, U.tes, 'select distinct valor_capita from public.imputaciones')).rows;
  assert.deepEqual(valores.map((v) => Number(v.valor_capita)), [45000]);
});

test('la iniciación queda congelada al valor con que se empezó a pagar', async () => {
  const db = await nuevaBase();
  await como(db, U.tes,
    `insert into public.pagos (persona_id, fecha, monto, medio, estado) values ($1, '2026-10-19', 200000, 'efectivo', 'aprobado')`,
    [P.cand]);
  const e = await estado(db, U.tes, P.cand);
  // quedan 5 cápitas a $40.000, aunque hoy la cápita valga $45.000
  assert.equal(Number(e.derechos_congelados_pesos), 200000);
});

test('nadie aprueba sus propios pagos; los del tesorero los aprueba el revisor', async () => {
  const db = await nuevaBase();
  const propio = await informar(db, U.tes, P.tes, 45000);
  await assert.rejects(resolver(db, U.tes, propio, 'aprobado'), /propios/);
  await resolver(db, U.rev, propio, 'aprobado');
  assert.equal(Number((await estado(db, U.tes, P.tes)).capitas_adeudadas), 0);
  // el revisor no resuelve pagos de otros hermanos
  const deA = await informar(db, U.a, P.a, 45000);
  await assert.rejects(resolver(db, U.rev, deA, 'aprobado'), /Sin permiso/);
});

test('rechazar o anular exige un motivo', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  await assert.rejects(resolver(db, U.tes, pago, 'rechazado'), /motivo/);
  await resolver(db, U.tes, pago, 'rechazado', 'El comprobante no se lee');
});

test('nada se borra y un pago no se edita', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  await assert.rejects(como(db, U.tes, 'delete from public.pagos where id = $1', [pago]), /permission denied/);
  await assert.rejects(como(db, U.tes, 'delete from public.auditoria'), /permission denied/);
  await assert.rejects(como(db, U.tes, 'update public.pagos set monto = 1 where id = $1', [pago]), /no se edita/);
});

test('anular un pago aprobado devuelve la deuda', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  await resolver(db, U.tes, pago, 'aprobado');
  await resolver(db, U.tes, pago, 'anulado', 'Transferencia rebotada');
  assert.equal(Number((await estado(db, U.a, P.a)).capitas_adeudadas), 1);
});

test('la auditoría registra cada paso y solo la ven tesorero y revisor', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000);
  await resolver(db, U.tes, pago, 'aprobado');
  const filas = (await como(db, U.rev, `select accion, usuario from public.auditoria where tabla = 'pagos' and registro = $1 order by id`, [pago])).rows;
  assert.deepEqual(filas.map((f) => f.accion), ['INSERT', 'UPDATE']);
  assert.equal(filas[1].usuario, U.tes);
  assert.equal((await como(db, U.a, 'select * from public.auditoria')).rows.length, 0);
});

test('la app sabe cuánto tiene el tesorero en su poder', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 45000, '2026-12-01');
  await resolver(db, U.tes, pago, 'aprobado');
  await como(db, U.tes, `insert into public.movimientos_gt (fecha, tipo, concepto, monto) values ('2026-12-02', 'deposito', 'Depósito', 100000)`);
  await como(db, U.tes, `insert into public.gastos (fecha, concepto, monto) values ('2026-12-03', 'Flores', 5000)`);
  const p = (await como(db, U.tes, 'select * from public.posicion_tesoreria')).rows[0];
  assert.equal(Number(p.en_poder_tesorero), 165800 + 45000 - 100000 - 5000);
  assert.equal(Number(p.saldo_gt), 1081692 + 100000);
});

test('generar las cápitas del mes: solo activos que pagan, una vez, y solo el tesorero', async () => {
  const db = await nuevaBase();
  const n = (await como(db, U.tes, `select public.generar_capitas('2026-12-01') as n`)).rows[0].n;
  assert.equal(n, 4); // tesorero, revisor, A y B; ni el candidato ni el exento
  assert.equal((await como(db, U.tes, `select public.generar_capitas('2026-12-01') as n`)).rows[0].n, 0);
  await assert.rejects(como(db, U.a, `select public.generar_capitas('2026-12-01')`), /tesorero/);
});

test('un pago adelantado queda a favor y se aplica cuando se genera el mes', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.a, P.a, 90000);
  await resolver(db, U.tes, pago, 'aprobado');
  assert.equal(Number((await estado(db, U.a, P.a)).saldo_a_favor), 45000);
  await como(db, U.tes, `select public.generar_capitas('2026-12-01')`); // aplica el saldo a favor solo
  const e = await estado(db, U.a, P.a);
  assert.equal(Number(e.capitas_adeudadas), 0);
  assert.equal(Number(e.saldo_a_favor), 0);
});

test('el tesorero da de alta hermanos y candidatos; un hermano no', async () => {
  const db = await nuevaBase();
  const id = (await como(db, U.tes,
    `insert into public.personas (apellido, nombres, grado, estado) values ('NUEVO', 'Candidato', 0, 'candidato') returning id`)).rows[0].id;
  await como(db, U.tes, `update public.personas set estado = 'activo', grado = 1, legajo = 999999 where id = $1`, [id]);
  await assert.rejects(
    como(db, U.a, `insert into public.personas (apellido, nombres) values ('INTRUSO', 'X')`),
    /row-level security/);
});

test('la baja exige motivo, corta las cápitas y el acceso, y no borra nada', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.b, P.b, 45000);
  await resolver(db, U.tes, pago, 'aprobado');
  await assert.rejects(
    como(db, U.tes, `update public.personas set estado = 'baja' where id = $1`, [P.b]), /motivo/);
  await como(db, U.tes, `update public.personas set estado = 'baja', motivo_estado = 'Renuncia' where id = $1`, [P.b]);
  // no genera cápitas
  assert.equal((await como(db, U.tes, `select public.generar_capitas('2026-12-01') as n`)).rows[0].n, 3);
  // pierde el acceso a todo lo suyo
  for (const t of ['personas', 'cargos', 'pagos', 'recibos', 'estado_cuenta']) {
    assert.equal((await como(db, U.b, `select * from public.${t}`)).rows.length, 0, t);
  }
  await assert.rejects(informar(db, U.b, P.b, 45000), /row-level security/);
  // pero su historial queda para tesorero y revisor
  assert.equal((await como(db, U.rev, `select * from public.pagos where persona_id = $1`, [P.b])).rows.length, 1);
  const f = (await como(db, U.tes, `select estado_desde, motivo_estado from public.personas where id = $1`, [P.b])).rows[0];
  assert.equal(f.motivo_estado, 'Renuncia');
  assert.ok(f.estado_desde);
  await assert.rejects(como(db, U.tes, `delete from public.personas where id = $1`, [P.b]), /permission denied/);
});

test('el suspendido no genera cápitas pero sigue viendo su cuenta', async () => {
  const db = await nuevaBase();
  await como(db, U.tes, `update public.personas set estado = 'suspendido', motivo_estado = 'Inasistencia' where id = $1`, [P.a]);
  assert.equal((await como(db, U.tes, `select public.generar_capitas('2026-12-01') as n`)).rows[0].n, 3);
  assert.equal((await como(db, U.a, 'select * from public.personas')).rows.length, 1);
  assert.equal(Number((await estado(db, U.a, P.a)).capitas_adeudadas), 1); // la deuda anterior sigue
  await informar(db, U.a, P.a, 45000); // y puede pagarla
});

test('el traspaso se carga solo desde la consola: entra aprobado, se imputa y no emite recibo', async () => {
  const db = await nuevaBase();
  // desde la consola (sin usuario de la app): B debía octubre y noviembre
  await db.query(`insert into public.pagos (persona_id, fecha, monto, medio) values ($1, '2026-10-10', 40000, 'traspaso')`, [P.b]);
  const e = await estado(db, U.b, P.b);
  assert.equal(Number(e.capitas_adeudadas), 1); // octubre a $40.000; queda noviembre
  assert.equal((await como(db, U.tes, 'select * from public.recibos')).rows.length, 0);
  // desde la app, nadie puede cargar un pago del traspaso, ni el tesorero
  await assert.rejects(
    como(db, U.tes, `insert into public.pagos (persona_id, fecha, monto, medio) values ($1, '2026-10-10', 40000, 'traspaso')`, [P.a]),
    /consola/);
});

test('solo el administrador da accesos, y al quitarlos se cortan sin borrar el historial', async () => {
  const db = await nuevaBase();
  // el tesorero sin rol de administrador no puede dar accesos
  await assert.rejects(
    como(db, U.tes, `insert into public.roles (user_id, rol) values ($1, 'revisor')`, [U.a]), /row-level security/);
  await db.query(`insert into public.roles (user_id, rol, desde) values ($1, 'admin', '2026-01-01')`, [U.tes]);
  await como(db, U.tes, `insert into public.roles (user_id, rol) values ($1, 'revisor')`, [U.a]);
  assert.equal((await como(db, U.a, 'select * from public.personas')).rows.length, 6); // ahora ve a todos
  // quitar = cerrar el rol con fecha de ayer
  await como(db, U.tes, `update public.roles set hasta = current_date - 1 where user_id = $1 and rol = 'revisor'`, [U.a]);
  assert.equal((await como(db, U.a, 'select * from public.personas')).rows.length, 1); // vuelve a ver solo lo suyo
  assert.equal((await como(db, U.tes, `select * from public.roles where user_id = $1`, [U.a])).rows.length, 1); // el historial queda
  await assert.rejects(como(db, U.tes, `delete from public.roles where user_id = $1`, [U.a]), /permission denied/);
});

test('los datos para pagar los ve cualquier hermano y solo los cambia el tesorero', async () => {
  const db = await nuevaBase();
  await como(db, U.tes, `update public.ajustes set alias = 'tesoreria.lux', dia_hasta = 15`);
  const a = (await como(db, U.a, 'select alias, dia_desde, dia_hasta from public.ajustes')).rows[0];
  assert.deepEqual([a.alias, a.dia_desde, a.dia_hasta], ['tesoreria.lux', 1, 15]);
  const r = await como(db, U.a, `update public.ajustes set alias = 'otro'`);
  assert.equal(r.affectedRows, 0);
  await assert.rejects(como(db, U.tes, `update public.ajustes set dia_desde = 20, dia_hasta = 5`), /check/);
});

test('avisos: pago aprobado o rechazado, solo para su dueño; el traspaso no avisa', async () => {
  const db = await nuevaBase();
  const p1 = await informar(db, U.a, P.a, 45000, '2026-11-28');
  await resolver(db, U.tes, p1, 'aprobado');
  const p2 = await informar(db, U.b, P.b, 45000);
  await resolver(db, U.tes, p2, 'rechazado', 'No se lee el comprobante');
  await db.query(`insert into public.pagos (persona_id, fecha, monto, medio) values ($1, '2026-10-10', 40000, 'traspaso')`, [P.b]);
  const deA = (await como(db, U.a, 'select tipo, texto from public.avisos')).rows;
  assert.equal(deA.length, 1);
  assert.match(deA[0].texto, /Tu pago de \$45\.000 del 28\/11\/2026 fue aprobado\. Recibo N\.º 0001-00000001/);
  const deB = (await como(db, U.b, 'select tipo, texto from public.avisos')).rows;
  assert.deepEqual(deB.map((x) => x.tipo), ['pago_rechazado']);
  assert.match(deB[0].texto, /No se lee el comprobante/);
  assert.equal((await como(db, U.tes, 'select * from public.avisos')).rows.length, 2);
});

test('avisos del calendario y del valor nuevo, sin repetirse', async () => {
  const db = await nuevaBase();
  await db.query(`update public.ajustes set dia_hasta = 5`);
  // un valor futuro (la prueba no depende del día en que se corre)
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, monto) values ('2099-01-01', 50000)`);
  const valor = (await db.query(`select texto from public.avisos where tipo = 'valor_nuevo'`)).rows;
  assert.equal(valor.length, 4); // los cuatro que pagan
  assert.equal(valor[0].texto, 'Desde enero de 2099 la cápita pasa a $50.000.');
  assert.equal((await db.query(`select public.avisos_del_dia('2026-12-01') as n`)).rows[0].n, 4);
  assert.equal((await db.query(`select public.avisos_del_dia('2026-12-01') as n`)).rows[0].n, 0); // no se repite
  assert.match((await db.query(`select texto from public.avisos where tipo = 'capita_mes' limit 1`)).rows[0].texto,
    /Ya corre la cápita de diciembre: \$45\.000\. Se paga del 1 al 5 de diciembre/);
  assert.equal((await db.query(`select public.avisos_del_dia('2026-12-03') as n`)).rows[0].n, 0);
  // el 6 recuerda a quien debe: A (1), B (2), el tesorero (1), el candidato tiene derechos pero no es activo
  const n = (await db.query(`select public.avisos_del_dia('2026-12-06') as n`)).rows[0].n;
  assert.equal(n, 3);
  assert.match((await db.query(`select texto from public.avisos a join public.personas p on p.id = a.persona_id where tipo = 'recordatorio' and p.legajo = 4`)).rows[0].texto,
    /Tenés 2 cápitas pendientes: \$90\.000 al valor de hoy/);
  await assert.rejects(como(db, U.tes, `select public.avisos_del_dia('2026-12-01')`), /permission denied/);
});

test('envío por mail: lote, solo a quienes usan la app, y reintentos', async () => {
  const db = await nuevaBase();
  await db.query(`select public.avisos_del_dia('2026-12-01')`);
  // los cuatro tienen usuario; el exento no recibe cápita. Todos con mail.
  let lote = (await db.query(`select * from public.avisos_tomar_lote(10)`)).rows;
  assert.equal(lote.length, 4);
  assert.equal((await db.query(`select count(*)::int as n from public.avisos_tomar_lote(10)`)).rows[0].n, 0); // ya están tomados
  await db.query(`select public.avisos_marcar($1, true)`, [lote[0].r_id]);
  await db.query(`select public.avisos_marcar($1, false, 'timeout')`, [lote[1].r_id]);
  const estados = (await db.query(`select mail_estado, count(*)::int as n from public.avisos group by 1 order by 1`)).rows;
  assert.deepEqual(estados, [{ mail_estado: 'enviado', n: 1 }, { mail_estado: 'enviando', n: 2 }, { mail_estado: 'pendiente', n: 1 }]);
  // sin usuario de la app: queda omitido mientras el ajuste sea "usuarios"
  await db.query(`update public.personas set user_id = null where id = $1`, [P.b]);
  await db.query(`insert into public.avisos (persona_id, tipo, titulo, texto) values ($1, 'prueba', 'x', 'y')`, [P.b]);
  lote = (await db.query(`select * from public.avisos_tomar_lote(10)`)).rows;
  assert.equal(lote.length, 1); // el reintento del que falló
  assert.equal((await db.query(`select mail_estado from public.avisos where tipo = 'prueba'`)).rows[0].mail_estado, 'omitido');
  await assert.rejects(como(db, U.tes, `select * from public.avisos_tomar_lote(10)`), /permission denied/);
});

test('los movimientos de tesorería no se editan: se anulan con motivo', async () => {
  const db = await nuevaBase();
  const id = (await como(db, U.tes, `insert into public.gastos (fecha, concepto, monto) values ('2026-12-03', 'Flores', 5000) returning id`)).rows[0].id;
  await assert.rejects(como(db, U.tes, `update public.gastos set monto = 1 where id = $1`, [id]), /no se edita/);
  await assert.rejects(como(db, U.tes, `update public.gastos set anulado = true where id = $1`, [id]), /motivo/);
  await como(db, U.tes, `update public.gastos set rendido = true where id = $1`, [id]);
  await como(db, U.tes, `update public.gastos set anulado = true, motivo_anulacion = 'Cargado dos veces' where id = $1`, [id]);
});

test('libre deuda: cada hermano pide y ve las suyas, una pendiente a la vez, la atiende el tesorero', async () => {
  const db = await nuevaBase();
  const r = await como(db, U.b, `insert into public.solicitudes (persona_id, nota) values ($1, $2) returning titulo, texto, estado`,
    [P.b, '  Para afiliarme a otra logia ']);
  assert.equal(r.rows[0].titulo, 'Libre deuda: HERMANO, B');
  assert.match(r.rows[0].texto,
    /^El Q:\. H:\. B HERMANO \(legajo 4\) pidió el libre deuda desde la app el \d\d\/\d\d\/\d{4} a las \d\d:\d\d\. Para qué lo necesita: «Para afiliarme a otra logia»\. Estado de su cuenta en ese momento: debe 2 cápitas, \$90\.000 al valor de hoy\.$/);
  // otro hermano no la ve ni puede pedir a nombre de otro
  assert.equal((await como(db, U.a, `select * from public.solicitudes`)).rows.length, 0);
  await assert.rejects(como(db, U.a, `insert into public.solicitudes (persona_id) values ($1)`, [P.b]), /Solo podés pedir tu propio/);
  // no se repite mientras está pendiente
  await assert.rejects(como(db, U.b, `insert into public.solicitudes (persona_id) values ($1)`, [P.b]), /Ya pediste el libre deuda/);
  // el hermano no elige el estado ni puede atenderla
  await assert.rejects(como(db, U.a, `insert into public.solicitudes (persona_id, estado) values ($1, 'atendida')`, [P.a]), /permission denied/);
  assert.equal((await como(db, U.b, `update public.solicitudes set estado = 'atendida' returning id`)).rows.length, 0);
  // el tesorero solo cambia el estado, y no hay vuelta atrás ni borrado
  await assert.rejects(como(db, U.tes, `update public.solicitudes set texto = 'otro'`), /permission denied/);
  const t = await como(db, U.tes, `update public.solicitudes set estado = 'atendida' returning atendida_por, atendida_en`);
  assert.equal(t.rows[0].atendida_por, U.tes);
  assert.ok(t.rows[0].atendida_en);
  await assert.rejects(como(db, U.tes, `update public.solicitudes set estado = 'pendiente'`), /no vuelve atrás/);
  await assert.rejects(como(db, U.tes, `delete from public.solicitudes`), /permission denied/);
  // atendida la anterior, puede volver a pedir; el revisor ve todas
  const a = await como(db, U.a, `insert into public.solicitudes (persona_id) values ($1) returning texto`, [P.a]);
  assert.match(a.rows[0].texto, /\(legajo 3\) pidió el libre deuda .*\d\d:\d\d\. Estado de su cuenta en ese momento: debe 1 cápita, \$45\.000 al valor de hoy\.$/);
  await como(db, U.b, `insert into public.solicitudes (persona_id) values ($1)`, [P.b]);
  assert.equal((await como(db, U.rev, `select * from public.solicitudes`)).rows.length, 3);
  assert.equal((await como(db, U.b, `select * from public.solicitudes`)).rows.length, 2);
});

test('libre deuda: el mail va a la casilla de la tesorería, sin importar el modo de los avisos', async () => {
  const db = await nuevaBase();
  await assert.rejects(db.query(`update public.ajustes set mail_tesoreria = 'no es un mail'`), /check/);
  await assert.rejects(como(db, U.a, `update public.ajustes set mail_tesoreria = 'yo@ejemplo.com' returning id`)
    .then((r) => { if (!r.rows.length) throw new Error('row-level security'); }), /row-level security|permission denied/);
  // sin casilla cargada: queda registrada como sin mail
  await como(db, U.a, `insert into public.solicitudes (persona_id) values ($1)`, [P.a]);
  assert.equal((await db.query(`select * from public.avisos_tomar_lote(20)`)).rows.length, 0);
  assert.equal((await db.query(`select mail_estado from public.solicitudes`)).rows[0].mail_estado, 'sin_mail');
  // con casilla, sale aunque los avisos a hermanos estén apagados
  await db.query(`update public.ajustes set mail_tesoreria = 'luxfideli@gmail.com', avisos_mail = 'no'`);
  await como(db, U.b, `insert into public.solicitudes (persona_id) values ($1)`, [P.b]);
  const lote = (await db.query(`select * from public.avisos_tomar_lote(20)`)).rows;
  assert.equal(lote.length, 1);
  assert.equal(lote[0].r_email, 'luxfideli@gmail.com');
  assert.equal(lote[0].r_nombres, 'Tesorero');
  assert.equal(lote[0].r_titulo, 'Libre deuda: HERMANO, B');
  await db.query(`select public.avisos_marcar($1, false, 'Gmail no respondió')`, [lote[0].r_id]);
  let s = (await db.query(`select mail_estado, mail_intentos, mail_error from public.solicitudes where id = $1`, [lote[0].r_id])).rows[0];
  assert.deepEqual(s, { mail_estado: 'pendiente', mail_intentos: 1, mail_error: 'Gmail no respondió' });
  const otra = (await db.query(`select * from public.avisos_tomar_lote(20)`)).rows;
  await db.query(`select public.avisos_marcar($1, true)`, [otra[0].r_id]);
  s = (await db.query(`select mail_estado, mail_intentos, mail_error from public.solicitudes where id = $1`, [lote[0].r_id])).rows[0];
  assert.deepEqual(s, { mail_estado: 'enviado', mail_intentos: 2, mail_error: null });
});

test('pago aprobado dos veces: se anula el repetido, vuelve la cuenta y el hermano recibe aviso', async () => {
  const db = await nuevaBase();
  const uno = await informar(db, U.a, P.a, 45000);
  const dos = await informar(db, U.a, P.a, 45000);
  await resolver(db, U.tes, uno, 'aprobado');
  await resolver(db, U.tes, dos, 'aprobado');
  assert.equal(Number((await estado(db, U.a, P.a)).saldo_a_favor), 45000);
  await como(db, U.tes, `select public.generar_capitas('2026-12-01')`); // el repetido ya pagó diciembre
  assert.equal(Number((await estado(db, U.a, P.a)).capitas_adeudadas), 0);
  const imputaciones = (await db.query('select count(*)::int n from public.imputaciones')).rows[0].n;
  // un hermano no puede anular; el tesorero sí, con motivo
  await resolver(db, U.a, dos, 'anulado', 'Quiero'); // las reglas no le dejan tocar el pago
  assert.equal((await db.query('select estado from public.pagos where id = $1', [dos])).rows[0].estado, 'aprobado');
  await resolver(db, U.tes, dos, 'anulado', 'Aprobado dos veces');
  const e = await estado(db, U.a, P.a);
  assert.equal(Number(e.capitas_adeudadas), 1); // diciembre vuelve a deberse
  assert.equal(Number(e.saldo_a_favor), 0);
  // nada se borra: las imputaciones siguen, solo dejan de contar
  assert.equal((await db.query('select count(*)::int n from public.imputaciones')).rows[0].n, imputaciones);
  const av = (await como(db, U.a, `select texto from public.avisos where tipo = 'pago_anulado'`)).rows;
  assert.equal(av.length, 1);
  assert.match(av[0].texto, /^La tesorería anuló el registro de tu pago de \$45\.000 del \d\d\/\d\d\/\d{4} \(recibo N\.º 0001-\d{8}, que queda sin efecto\): Aprobado dos veces\. Tu cuenta ya está corregida en la app\.$/);
  await assert.rejects(resolver(db, U.tes, dos, 'aprobado'), /Cambio de estado no permitido/);
});

test('si se anula el primero de dos pagos iguales, el otro pasa a cubrir la cápita', async () => {
  const db = await nuevaBase();
  const uno = await informar(db, U.a, P.a, 45000);
  const dos = await informar(db, U.a, P.a, 45000);
  await resolver(db, U.tes, uno, 'aprobado');
  await resolver(db, U.tes, dos, 'aprobado');
  await resolver(db, U.tes, uno, 'anulado', 'Aprobado dos veces');
  const e = await estado(db, U.a, P.a);
  assert.equal(Number(e.capitas_adeudadas), 0);
  assert.equal(Number(e.saldo_a_favor), 0);
});

test('baja con fecha: las cápitas posteriores dejan de contar, sin borrar nada, y la fecha se puede corregir', async () => {
  const db = await nuevaBase(); // B debe octubre y noviembre
  const deuda = async () => Number((await estado(db, U.tes, P.b)).capitas_adeudadas);
  assert.equal(await deuda(), 2);
  await como(db, U.tes, `update public.personas set estado = 'baja', motivo_estado = 'Renuncia', estado_desde = '2026-10-15' where id = $1`, [P.b]);
  assert.equal(await deuda(), 1); // octubre (mes de la baja) sigue; noviembre no
  await como(db, U.tes, `update public.personas set estado_desde = '2026-09-30' where id = $1`, [P.b]);
  assert.equal(await deuda(), 0);
  await como(db, U.tes, `update public.personas set estado_desde = '2026-11-02' where id = $1`, [P.b]);
  assert.equal(await deuda(), 2); // corregida la fecha, vuelven a contar
  assert.equal((await db.query(`select count(*)::int n from public.cargos where persona_id = $1 and not anulado`, [P.b])).rows[0].n, 2);
  // reincorporado: cuenta todo y la fecha es la de hoy
  await como(db, U.tes, `update public.personas set estado = 'activo', motivo_estado = null where id = $1`, [P.b]);
  const f = (await db.query(`select estado_desde::text d, current_date::text hoy from public.personas where id = $1`, [P.b])).rows[0];
  assert.equal(f.d, f.hoy);
});

test('baja con fecha: un saldo a favor se aplica a lo que queda por deber', async () => {
  const db = await nuevaBase();
  const pago = await informar(db, U.b, P.b, 45000);
  await resolver(db, U.tes, pago, 'aprobado'); // cubre octubre; debe noviembre
  await como(db, U.tes, `update public.personas set estado = 'baja', motivo_estado = 'Pase', estado_desde = '2026-10-20' where id = $1`, [P.b]);
  const e = await estado(db, U.tes, P.b);
  assert.equal(Number(e.capitas_adeudadas), 0);
  assert.equal(Number(e.saldo_a_favor), 0);
});

test('exentos: no reciben avisos ni en la app ni por mail', async () => {
  const db = await nuevaBase();
  await db.query(`update public.personas set condicion = 'exenta' where id = $1`, [P.a]);
  const pago = await informar(db, U.a, P.a, 45000);
  await resolver(db, U.tes, pago, 'aprobado');
  await db.query(`select public.avisos_del_dia('2026-12-01')`);
  await db.query(`select public.avisos_del_dia('2026-12-06')`);
  await db.query(`insert into public.valores_capita (vigente_desde, monto) values ('2099-01-01', 50000)`);
  assert.equal((await db.query(`select count(*)::int n from public.avisos where persona_id = $1`, [P.a])).rows[0].n, 0);
  assert.ok((await db.query(`select count(*)::int n from public.avisos where persona_id = $1`, [P.b])).rows[0].n > 0);
  // el de prueba del sistema sí entra
  await db.query(`insert into public.avisos (persona_id, tipo, titulo, texto) values ($1, 'prueba', 'Prueba', 'x')`, [P.a]);
  assert.equal((await db.query(`select count(*)::int n from public.avisos where persona_id = $1`, [P.a])).rows[0].n, 1);
});

const registrarCargo = (db, uid, persona, concepto, detalle, capitas, valor, cobrado = null, medio = null) =>
  como(db, uid, `select * from public.registrar_cargo($1, $2, $3, $4, $5, $6, $7, '2026-12-01')`,
    [persona, concepto, detalle, capitas, valor, cobrado, medio]).then((r) => r.rows[0]);

test('derechos y aranceles: cobrado en el momento va a ese concepto, con recibo, aunque deba cápitas', async () => {
  const db = await nuevaBase(); // B debe octubre y noviembre
  const r = await registrarCargo(db, U.tes, P.b, 'arancel', 'Plancha de pase y quite', 1, 94413, 94413, 'transferencia');
  assert.ok(r.cargo && r.pago);
  const e = await estado(db, U.tes, P.b);
  assert.equal(Number(e.capitas_adeudadas), 2); // las cápitas siguen igual
  assert.equal(Number(e.derechos_congelados_pesos), 0); // el arancel quedó pago
  assert.equal(Number(e.saldo_a_favor), 0);
  const imp = (await db.query(`select cargo_id from public.imputaciones where pago_id = $1`, [r.pago])).rows;
  assert.deepEqual(imp.map((i) => i.cargo_id), [r.cargo]);
  assert.equal((await como(db, U.b, `select * from public.recibos where pago_id = $1`, [r.pago])).rows.length, 1);
  // el hermano lo ve como suyo
  assert.equal((await como(db, U.b, `select detalle from public.cargos where id = $1`, [r.cargo])).rows[0].detalle, 'Plancha de pase y quite');
});

test('derechos y aranceles: como deuda, en cápitas congeladas, y un pago general paga primero lo más viejo', async () => {
  const db = await nuevaBase();
  const r = await registrarCargo(db, U.tes, P.b, 'aumento_salario', 'Aumento de salario', 5, 45000);
  assert.equal(r.pago, null);
  let e = await estado(db, U.tes, P.b);
  assert.equal(Number(e.capitas_adeudadas), 2);
  assert.equal(Number(e.derechos_congelados_pesos), 225000);
  assert.equal(Number(e.deuda_hoy_pesos), 90000 + 225000);
  const pago = await informar(db, U.b, P.b, 100000);
  await resolver(db, U.tes, pago, 'aprobado');
  e = await estado(db, U.tes, P.b);
  assert.equal(Number(e.capitas_adeudadas), 0); // primero las cápitas atrasadas
  assert.equal(Number(e.derechos_congelados_pesos), 215000); // y lo que sobra, al derecho
});

test('derechos y aranceles: solo el tesorero los carga, con concepto, y el destino del pago no se cambia', async () => {
  const db = await nuevaBase();
  await assert.rejects(registrarCargo(db, U.b, P.b, 'arancel', 'Ritual', 1, 18000), /row-level security/);
  await assert.rejects(registrarCargo(db, U.tes, P.b, 'capita', 'Cápita', 1, 45000), /Concepto no válido/);
  await assert.rejects(registrarCargo(db, U.tes, P.b, 'otro', '  ', 1, 30000), /Falta el concepto/);
  await assert.rejects(registrarCargo(db, U.tes, P.b, 'otro', 'Diploma', 1, 30000, 40000, 'efectivo'), /supera el importe/);
  await assert.rejects(registrarCargo(db, U.tes, P.tes, 'otro', 'Diploma', 1, 30000, 30000, 'efectivo'), /propios pagos/);
  const r = await registrarCargo(db, U.tes, P.b, 'otro', 'Diploma', 1, 30000);
  // un pago de otro hermano no puede ir a ese cargo
  await assert.rejects(como(db, U.a, `insert into public.pagos (persona_id, fecha, monto, medio, cargo_id) values ($1, '2026-12-01', 30000, 'efectivo', $2)`,
    [P.a, r.cargo]), /no corresponde a un cargo de este hermano/);
  const pago = (await como(db, U.b, `insert into public.pagos (persona_id, fecha, monto, medio, cargo_id) values ($1, '2026-12-01', 30000, 'efectivo', $2) returning id`,
    [P.b, r.cargo])).rows[0].id;
  await assert.rejects(como(db, U.tes, `update public.pagos set cargo_id = null where id = $1`, [pago]), /no se edita|no permitido/);
  await assert.rejects(como(db, U.tes, `update public.pagos set cargo_id = null, estado = 'aprobado' where id = $1`, [pago]), /no se edita/);
  await resolver(db, U.tes, pago, 'aprobado');
  assert.equal(Number((await estado(db, U.tes, P.b)).derechos_congelados_pesos), 0); // fue al diploma, no a las cápitas
  assert.equal(Number((await estado(db, U.tes, P.b)).capitas_adeudadas), 2);
});

test('préstamo en cuotas: sale de lo que tiene el tesorero, vuelve con las devoluciones y no se pasa', async () => {
  const db = await nuevaBase();
  const enPoder = async () => Number((await como(db, U.tes, 'select en_poder_tesorero from public.posicion_tesoreria')).rows[0].en_poder_tesorero);
  const antes = await enPoder();
  // sin cuotas no se carga un préstamo
  await assert.rejects(como(db, U.tes, `insert into public.prestamos (beneficiario_persona_id, tipo, monto, fecha) values ($1, 'prestamo', 300000, '2026-12-01')`, [P.b]), /prestamos_cuotas/);
  const id = (await como(db, U.tes, `insert into public.prestamos (beneficiario_persona_id, tipo, monto, fecha, medio, cuotas, primera_cuota, detalle)
    values ($1, 'prestamo', 300000, '2026-12-01', 'transferencia', 6, '2027-01-01', 'Acta del 30/11') returning id`, [P.b])).rows[0].id;
  assert.equal(await enPoder(), antes - 300000);
  await como(db, U.tes, `insert into public.devoluciones (prestamo_id, fecha, monto) values ($1, '2027-01-05', 50000)`, [id]);
  assert.equal(await enPoder(), antes - 250000);
  assert.equal(Number((await como(db, U.tes, 'select prestamos_a_cobrar from public.posicion_tesoreria')).rows[0].prestamos_a_cobrar), 250000);
  await assert.rejects(como(db, U.tes, `insert into public.devoluciones (prestamo_id, fecha, monto) values ($1, '2027-02-05', 260000)`, [id]), /supera lo que falta.*\$250\.000/);
  // el hermano no lo ve ni registra devoluciones; una ayuda no se devuelve
  assert.equal((await como(db, U.b, 'select * from public.prestamos')).rows.length, 0);
  await assert.rejects(como(db, U.b, `insert into public.devoluciones (prestamo_id, fecha, monto) values ($1, '2027-01-05', 1000)`, [id]), /row-level security/);
  const ayuda = (await como(db, U.tes, `insert into public.prestamos (beneficiario_persona_id, tipo, monto, fecha) values ($1, 'ayuda', 80000, '2026-12-01') returning id`, [P.a])).rows[0].id;
  await assert.rejects(como(db, U.tes, `insert into public.devoluciones (prestamo_id, fecha, monto) values ($1, '2027-01-05', 1000)`, [ayuda]), /no se devuelve/);
  // nada se borra
  await assert.rejects(como(db, U.tes, `delete from public.prestamos where id = $1`, [id]), /permission denied/);
});

test('otros ingresos: un donativo suma a lo que tiene el tesorero y solo lo ven tesorero y revisor', async () => {
  const db = await nuevaBase();
  const enPoder = async () => Number((await como(db, U.tes, 'select en_poder_tesorero from public.posicion_tesoreria')).rows[0].en_poder_tesorero);
  const antes = await enPoder();
  await como(db, U.tes, `insert into public.ingresos (fecha, concepto, monto, medio, de_parte) values ('2026-12-05', 'Donativo para el ágape', 30000, 'efectivo', 'Un hermano')`);
  assert.equal(await enPoder(), antes + 30000);
  await assert.rejects(como(db, U.tes, `insert into public.ingresos (fecha, concepto, monto) values ('2026-12-05', '  ', 1000)`), /check/);
  await assert.rejects(como(db, U.b, `insert into public.ingresos (fecha, concepto, monto) values ('2026-12-05', 'x', 1000)`), /row-level security/);
  assert.equal((await como(db, U.b, 'select * from public.ingresos')).rows.length, 0);
  assert.equal((await como(db, U.rev, 'select * from public.ingresos')).rows.length, 1);
  await assert.rejects(como(db, U.tes, `delete from public.ingresos`), /permission denied/);
  await assert.rejects(como(db, U.tes, `update public.ingresos set monto = 1`), /no se edita/);
});

test('corregir un asiento: se anula con motivo y se carga el correcto, todo junto', async () => {
  const db = await nuevaBase();
  const pos = async () => (await como(db, U.tes, 'select en_poder_tesorero, saldo_gt from public.posicion_tesoreria')).rows[0];
  const antes = await pos();
  // un depósito a la GT que en realidad fue un gasto del taller
  const mov = (await como(db, U.tes, `insert into public.movimientos_gt (fecha, tipo, concepto, monto) values ('2026-12-05', 'deposito', 'Depósito del tesorero', 20000) returning id`)).rows[0].id;
  const nuevo = (await como(db, U.tes, `select public.corregir_asiento('movimientos_gt', $1, 'Era un gasto, no un depósito', 'gasto', '2026-12-05', 'Flores', 20000) id`, [mov])).rows[0].id;
  assert.ok(nuevo);
  const d = await pos();
  assert.equal(Number(d.saldo_gt), Number(antes.saldo_gt)); // el depósito ya no cuenta
  assert.equal(Number(d.en_poder_tesorero), Number(antes.en_poder_tesorero) - 20000); // el gasto sí
  const original = (await db.query(`select anulado, motivo_anulacion from public.movimientos_gt where id = $1`, [mov])).rows[0];
  assert.deepEqual(original, { anulado: true, motivo_anulacion: 'Era un gasto, no un depósito' });
  // anular sin reemplazo; sin motivo no; dos veces no; el revisor no
  await assert.rejects(como(db, U.tes, `select public.corregir_asiento('gastos', $1, '  ')`, [nuevo]), /requiere un motivo/);
  await assert.rejects(como(db, U.rev, `select public.corregir_asiento('gastos', $1, 'x')`, [nuevo]), /Solo el tesorero/);
  await como(db, U.tes, `select public.corregir_asiento('gastos', $1, 'Cargado por error')`, [nuevo]);
  assert.equal(Number((await pos()).en_poder_tesorero), Number(antes.en_poder_tesorero));
  await assert.rejects(como(db, U.tes, `select public.corregir_asiento('gastos', $1, 'otra vez')`, [nuevo]), /ya estaba anulado/);
  // si el asiento nuevo falla, el original no queda anulado
  const g = (await como(db, U.tes, `insert into public.gastos (fecha, concepto, monto) values ('2026-12-05', 'Velas', 5000) returning id`)).rows[0].id;
  await assert.rejects(como(db, U.tes, `select public.corregir_asiento('gastos', $1, 'Monto mal', 'gasto', '2026-12-05', 'Velas', 0)`, [g]), /check/);
  assert.equal((await db.query(`select anulado from public.gastos where id = $1`, [g])).rows[0].anulado, false);
  // de gasto a otro ingreso
  await como(db, U.tes, `select public.corregir_asiento('gastos', $1, 'Era un donativo', 'ingreso', '2026-12-05', 'Donativo', 5000, 'efectivo', 'Visitante')`, [g]);
  assert.equal((await db.query(`select de_parte from public.ingresos`)).rows[0].de_parte, 'Visitante');
});

test('capitación diferencial: la cápita de un menor de 25 vale la de su categoría, sin editar cargos', async () => {
  const db = await nuevaBase(); // B debe octubre y noviembre de 2026
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, categoria, monto) values ('2026-08-01', 'menor_25', 27000), ('2026-08-01', 'estudios_superiores', 20000)`);
  const e = async () => (await estado(db, U.tes, P.b));
  assert.equal(Number((await e()).deuda_hoy_pesos), 90000);
  const id = (await como(db, U.tes, `insert into public.capitacion_especial (persona_id, categoria, desde, hasta, nota) values ($1, 'menor_25', '2026-11-01', '2028-03-01', 'Menor de 25 años') returning id`, [P.b])).rows[0].id;
  assert.equal(Number((await e()).capitas_adeudadas), 2); // la deuda se sigue contando en cápitas
  assert.equal(Number((await e()).deuda_hoy_pesos), 45000 + 27000); // octubre normal, noviembre de menor
  // un pago de $72.000 (octubre a $45.000 + noviembre a $27.000) deja la cuenta al día
  const pago = await informar(db, U.b, P.b, 72000);
  await resolver(db, U.tes, pago, 'aprobado');
  assert.equal(Number((await e()).capitas_adeudadas), 0);
  assert.equal(Number((await e()).saldo_a_favor), 0);
  // el hermano ve su período; otro hermano no
  assert.equal((await como(db, U.b, 'select * from public.capitacion_especial')).rows.length, 1);
  assert.equal((await como(db, U.a, 'select * from public.capitacion_especial')).rows.length, 0);
  await assert.rejects(como(db, U.b, `insert into public.capitacion_especial (persona_id, categoria, desde) values ($1, 'estudios_superiores', '2026-11-01')`, [P.b]), /row-level security/);
  // se corrige anulando, nada se borra
  await assert.rejects(como(db, U.tes, `update public.capitacion_especial set categoria = 'estudios_superiores' where id = $1`, [id]), /no se edita/);
  await assert.rejects(como(db, U.tes, `delete from public.capitacion_especial`), /permission denied/);
  await como(db, U.tes, `update public.capitacion_especial set anulado = true, motivo_anulacion = 'Cargado por error' where id = $1`, [id]);
  assert.equal((await db.query(`select public.categoria_de($1, '2026-11-01') c`, [P.b])).rows[0].c, 'normal');
});

test('capitación diferencial: avisos con el valor de cada uno y sin valor cargado vale la normal', async () => {
  const db = await nuevaBase();
  await db.query(`update public.ajustes set dia_hasta = 5`);
  await como(db, U.tes, `insert into public.capitacion_especial (persona_id, categoria, desde) values ($1, 'estudios_superiores', '2026-12-01')`, [P.a]);
  // sin valor propio de la categoría, vale la cápita normal
  assert.equal(Number((await db.query(`select public.valor_capita_cat('2026-12-01', 'estudios_superiores') v`)).rows[0].v), 45000);
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, categoria, monto) values ('2099-01-01', 'estudios_superiores', 20000)`);
  const valor = (await db.query(`select persona_id, titulo, texto from public.avisos where tipo = 'valor_nuevo'`)).rows;
  assert.equal(valor.length, 1); // solo a quien tiene esa categoría en ese mes
  assert.equal(valor[0].persona_id, P.a);
  assert.equal(valor[0].texto, 'Desde enero de 2099 la cápita por estudios superiores pasa a $20.000.');
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, categoria, monto) values ('2026-12-01', 'estudios_superiores', 20000)`);
  await db.query(`select public.avisos_del_dia('2026-12-01')`);
  const deA = (await db.query(`select texto from public.avisos where tipo = 'capita_mes' and persona_id = $1`, [P.a])).rows[0].texto;
  const deB = (await db.query(`select texto from public.avisos where tipo = 'capita_mes' and persona_id = $1`, [P.b])).rows[0].texto;
  assert.match(deA, /Ya corre la cápita de diciembre: \$20\.000\./);
  assert.match(deB, /Ya corre la cápita de diciembre: \$45\.000\./);
});

test('cápita social: se aprueba como capitación diferencial, con su valor y su aviso', async () => {
  const db = await nuevaBase(); // B debe octubre y noviembre
  await como(db, U.tes, `insert into public.capitacion_especial (persona_id, categoria, desde, nota) values ($1, 'social', '2026-10-01', 'Aprobada en tenida')`, [P.b]);
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, categoria, monto) values ('2099-01-01', 'social', 20450)`);
  assert.equal((await db.query(`select texto from public.avisos where tipo = 'valor_nuevo' and persona_id = $1`, [P.b])).rows[0].texto,
    'Desde enero de 2099 la cápita social pasa a $20.450.');
  await como(db, U.tes, `insert into public.valores_capita (vigente_desde, categoria, monto) values ('2026-10-01', 'social', 20450)`);
  assert.equal(Number((await estado(db, U.tes, P.b)).deuda_hoy_pesos), 2 * 20450);
  await assert.rejects(como(db, U.tes, `insert into public.capitacion_especial (persona_id, categoria, desde) values ($1, 'otra', '2026-10-01')`, [P.a]), /check/);
});
