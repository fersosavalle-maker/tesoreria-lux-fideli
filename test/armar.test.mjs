// Las filas que devuelve Supabase se convierten al formato de la demo y dan las mismas cuentas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarBase } from '../src/datos/armar.js';
import { estadoCuenta, mesesDelAnio, posicion, generarCapitas, crearDemo } from '../src/datos/demo.js';

const U = 'u-1';
const filas = {
  personas: [{ id: 'p1', legajo: 17529, apellido: 'SOSA VALLE', nombres: 'Fernando', grado: 3, email: 'f@x.com',
    estado: 'activo', condicion: 'plena', motivo_estado: null, estado_desde: null, user_id: U }],
  roles: [{ user_id: U, rol: 'tesorero', desde: '2026-01-01', hasta: null }, { user_id: U, rol: 'admin', desde: '2026-01-01', hasta: null }],
  valores: [{ vigente_desde: '2026-11-01', monto: '45000.00' }, { vigente_desde: '2026-08-01', monto: '40000.00' }],
  cargos: [{ id: 'c1', persona_id: 'p1', periodo: '2026-11-01', concepto: 'capita', capitas: '1.000000', valor_congelado: null, anulado: false, creado_en: '2026-11-01T00:00:00Z' },
           { id: 'c2', persona_id: 'p1', periodo: '2026-12-01', concepto: 'capita', capitas: '1.000000', valor_congelado: null, anulado: false, creado_en: '2026-12-01T00:00:00Z' }],
  pagos: [{ id: 'g1', persona_id: 'p1', fecha: '2026-11-10', monto: '45000.00', medio: 'transferencia', nro_operacion: null,
    titular_tercero: null, comprobante: 'p1/a.jpg', estado: 'aprobado', motivo: null, creado_en: '2026-11-10T12:00:00Z' }],
  imputaciones: [{ pago_id: 'g1', cargo_id: 'c1', monto: '45000.00', valor_capita: '45000.00', capitas: '1.000000' }],
  recibos: [{ numero: 7, pago_id: 'g1' }],
  movimientos: [{ id: 'm1', tipo: 'deposito', concepto: 'Depósito', monto: '45000.00', fecha: '2026-12-02', anulado: false }],
  gastos: [],
  apertura: [{ fecha: '2026-12-01', en_poder_tesorero: '165800.00', saldo_gt: '1081692.00' }],
};

test('arma la base desde las filas de Supabase', () => {
  const db = armarBase(filas, U, '2026-12-05');
  assert.equal(db.rol, 'tesorero');
  assert.equal(db.yo, 'p1');
  assert.equal(db.esAdmin, true);
  assert.equal(db.personas[0].userId, U);
  assert.equal(db.roles.length, 2);
  assert.deepEqual(db.valores.map((v) => v[0]), ['2026-08', '2026-11']);
  assert.equal(db.pagos[0].recibo, 7);
  const e = estadoCuenta(db, 'p1');
  assert.equal(e.capitasAdeudadas, 1); // diciembre
  assert.equal(e.deudaHoy, 45000);
  const meses = mesesDelAnio(db, 'p1').map((m) => m.estado);
  assert.equal(meses[10], 'pagada');
  assert.equal(meses[11], 'debe');
  assert.equal(posicion(db).saldoGT, 1081692 + 45000);
  assert.equal(posicion(db).enPoder, 165800 - 45000); // el pago de noviembre es anterior a la apertura
});

test('sin roles es hermano; sin apertura no se rompe', () => {
  const db = armarBase({ ...filas, roles: [], apertura: [] }, U, '2026-12-05');
  assert.equal(db.rol, 'hermano');
  assert.equal(db.sinApertura, true); // el panel no ofrece generar cápitas sin saldos iniciales
  assert.equal(posicion(db).saldoGT, 45000);
});

test('generar las cápitas del mes en la demo aplica los saldos a favor', () => {
  const db = crearDemo();
  db.hoy = '2026-12-02';
  const torres = db.personas.find((p) => p.apellido === 'TORRES').id;
  assert.equal(estadoCuenta(db, torres).saldoAFavor, 45000);
  const n = generarCapitas(db, '2026-12');
  assert.ok(n >= 20);
  assert.equal(generarCapitas(db, '2026-12'), 0);
  assert.equal(estadoCuenta(db, torres).saldoAFavor, 0);
  assert.equal(estadoCuenta(db, torres).capitasAdeudadas, 0);
});

test('dar y quitar accesos en la demo', async () => {
  const { darRol, quitarRol, rolActivo } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const p = db.personas.find((x) => x.userId);
  darRol(db, p.userId, 'revisor');
  assert.ok(rolActivo(db, p.userId, 'revisor'));
  quitarRol(db, p.userId, 'revisor');
  assert.equal(rolActivo(db, p.userId, 'revisor'), undefined);
  assert.equal(db.roles.length, 1); // queda en el historial
});

test('demo: avisos de muestra y aviso al aprobar', async () => {
  const { aprobar } = await import('../src/datos/demo.js');
  const db = crearDemo();
  assert.equal(db.avisos.filter((a) => a.personaId === db.yo).length, 2);
  const pend = db.pagos.find((p) => p.estado === 'pendiente');
  aprobar(db, pend.id);
  assert.equal(db.avisos.filter((a) => a.personaId === pend.personaId && a.tipo === 'pago_aprobado').length, 1);
});

test('demo: libre deuda, una pendiente a la vez, y el tesorero la atiende', async () => {
  const { solicitarLibreDeuda, atenderSolicitud } = await import('../src/datos/demo.js');
  const db = crearDemo();
  assert.equal(db.solicitudes.filter((s) => s.estado === 'pendiente').length, 1);
  const s = solicitarLibreDeuda(db, { personaId: db.yo, nota: '  Para la Gran Logia ' });
  assert.equal(s.nota, 'Para la Gran Logia');
  assert.throws(() => solicitarLibreDeuda(db, { personaId: db.yo }), /Ya pediste el libre deuda/);
  atenderSolicitud(db, s.id);
  assert.throws(() => atenderSolicitud(db, s.id), /ya estaba atendida/);
  solicitarLibreDeuda(db, { personaId: db.yo });
});

test('armar: solicitudes y casilla de la tesorería', () => {
  const base = armarBase({ ajustes: [{ dia_desde: 1, dia_hasta: 5, mail_tesoreria: 'luxfideli@gmail.com' }],
    solicitudes: [{ id: 's1', persona_id: 'p1', tipo: 'libre_deuda', nota: null, creado_en: '2026-11-30T17:00:00Z',
      estado: 'pendiente', atendida_en: null, mail_estado: 'enviado' }] }, 'u1', '2026-11-30');
  assert.equal(base.ajustes.mailTesoreria, 'luxfideli@gmail.com');
  assert.equal(base.ajustes.tieneSolicitudes, true);
  assert.deepEqual(base.solicitudes[0], { id: 's1', personaId: 'p1', nota: '', creado: '2026-11-30T17:00:00Z',
    estado: 'pendiente', atendida: null, mailEstado: 'enviado' });
  // base todavía sin la migración: el botón no aparece
  assert.equal(armarBase({ ajustes: [{ dia_desde: 1 }] }, 'u1').ajustes.tieneSolicitudes, false);
});

test('demo: anular un cobro repetido devuelve la cuenta y avisa', async () => {
  const { anularPago, cobrarEfectivo, estadoCuenta } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const navarro = db.personas.find((p) => p.apellido === 'NAVARRO');
  const antes = estadoCuenta(db, navarro.id);
  const uno = cobrarEfectivo(db, navarro.id, 45000);
  const dos = cobrarEfectivo(db, navarro.id, 45000);
  assert.equal(estadoCuenta(db, navarro.id).capitasAdeudadas, antes.capitasAdeudadas - 2);
  assert.throws(() => anularPago(db, dos.id, '  '), /requiere un motivo/);
  anularPago(db, dos.id, 'Aprobado dos veces');
  assert.equal(estadoCuenta(db, navarro.id).capitasAdeudadas, antes.capitasAdeudadas - 1);
  assert.throws(() => anularPago(db, dos.id, 'otra vez'), /Solo se anula un pago aprobado/);
  assert.ok(db.avisos.some((a) => a.personaId === navarro.id && a.tipo === 'pago_anulado'
    && a.texto.includes(`0001-${String(dos.recibo).padStart(8, '0')}`)));
  assert.equal(uno.estado, 'aprobado');
});

test('demo: baja con fecha, las cápitas posteriores dejan de contar y la fecha se corrige', async () => {
  const { cambiarEstado, estadoCuenta, mesesDelAnio } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const ledesma = db.personas.find((p) => p.apellido === 'LEDESMA'); // debe septiembre, octubre y noviembre
  assert.equal(estadoCuenta(db, ledesma.id).capitasAdeudadas, 3);
  cambiarEstado(db, ledesma.id, 'baja', 'Renuncia', '2026-09-20');
  assert.equal(estadoCuenta(db, ledesma.id).capitasAdeudadas, 1);
  assert.deepEqual(mesesDelAnio(db, ledesma.id).slice(8, 11).map((m) => m.estado), ['debe', 'nocorre', 'nocorre']);
  cambiarEstado(db, ledesma.id, 'baja', 'Renuncia', '2026-10-05');
  assert.equal(estadoCuenta(db, ledesma.id).capitasAdeudadas, 2);
  cambiarEstado(db, ledesma.id, 'activo');
  assert.equal(estadoCuenta(db, ledesma.id).capitasAdeudadas, 3);
  assert.equal(ledesma.estadoDesde, db.hoy);
});

test('demo: los exentos no reciben avisos', async () => {
  const { cobrarEfectivo } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const exento = db.personas.find((p) => p.condicion === 'exenta');
  cobrarEfectivo(db, exento.id, 10000);
  assert.equal(db.avisos.filter((a) => a.personaId === exento.id).length, 0);
});

test('demo: derechos y aranceles, cobrados ahora o como deuda, y el concepto del recibo', async () => {
  const { registrarCargo, estadoCuenta } = await import('../src/datos/demo.js');
  const { conceptoDePago, etiquetaCargo } = await import('../src/datos/formato.js');
  const db = crearDemo();
  const navarro = db.personas.find((p) => p.apellido === 'NAVARRO'); // debe 2 cápitas
  const r = registrarCargo(db, { personaId: navarro.id, concepto: 'arancel', detalle: 'Plancha de Pase y Quite',
    capitas: 1, valor: 94413, cobrado: 94413, medio: 'transferencia' });
  const pago = db.pagos.find((p) => p.id === r.pago);
  assert.equal(conceptoDePago(db, pago), 'Plancha de Pase y Quite');
  assert.equal(estadoCuenta(db, navarro.id).capitasAdeudadas, 2);
  assert.equal(estadoCuenta(db, navarro.id).derechosPesos, 0);
  const d = registrarCargo(db, { personaId: navarro.id, concepto: 'exaltacion', detalle: 'Exaltación', capitas: 7, valor: 45000 });
  assert.equal(d.pago, null);
  assert.equal(estadoCuenta(db, navarro.id).derechosPesos, 315000);
  assert.equal(etiquetaCargo(db.cargos.find((c) => c.id === d.cargo)), 'Derecho de exaltación');
  const parcial = registrarCargo(db, { personaId: navarro.id, concepto: 'otro', detalle: 'Diploma', capitas: 1, valor: 30000,
    cobrado: 10000 });
  assert.equal(conceptoDePago(db, db.pagos.find((p) => p.id === parcial.pago)), 'Diploma ($10.000 de $30.000)');
  assert.throws(() => registrarCargo(db, { personaId: navarro.id, concepto: 'otro', detalle: ' ', capitas: 1, valor: 1 }), /Falta el concepto/);
});

test('demo: préstamo en cuotas, devoluciones, atraso y lo que tiene el tesorero', async () => {
  const { estadoPrestamo, posicion, registrarPrestamo, registrarDevolucion } = await import('../src/datos/demo.js');
  const db = crearDemo(); // hoy: 30/11/2026; trae un préstamo de $300.000 en 6 cuotas desde octubre, con 2 devueltas
  const ej = db.prestamos[0];
  assert.deepEqual(estadoPrestamo(db, ej), { devuelto: 100000, saldo: 200000, cuota: 50000, vencidas: 2, pagadas: 2, atrasado: 0 });
  const antes = posicion(db);
  const navarro = db.personas.find((p) => p.apellido === 'NAVARRO');
  const pr = registrarPrestamo(db, { personaId: navarro.id, tipo: 'prestamo', monto: 100000, fecha: '2026-09-01',
    cuotas: 4, primeraCuota: '2026-10' });
  assert.equal(estadoPrestamo(db, pr).atrasado, 50000); // vencieron octubre y noviembre, no devolvió nada
  assert.equal(posicion(db).enPoder, antes.enPoder - 100000);
  assert.equal(posicion(db).prestamosACobrar, antes.prestamosACobrar + 100000);
  registrarDevolucion(db, { prestamoId: pr.id, monto: 50000 });
  assert.equal(estadoPrestamo(db, pr).atrasado, 0);
  assert.equal(posicion(db).enPoder, antes.enPoder - 50000);
  assert.throws(() => registrarDevolucion(db, { prestamoId: pr.id, monto: 60000 }), /supera lo que falta/);
  assert.throws(() => registrarPrestamo(db, { personaId: navarro.id, tipo: 'prestamo', monto: 1000 }), /cantidad de cuotas/);
  const ayuda = registrarPrestamo(db, { personaId: navarro.id, tipo: 'ayuda', monto: 20000 });
  assert.throws(() => registrarDevolucion(db, { prestamoId: ayuda.id, monto: 1000 }), /no se devuelve/);
});

test('armar: préstamos y devoluciones de la base', () => {
  const base = armarBase({ tienePrestamos: true,
    prestamos: [{ id: 'p1', beneficiario_persona_id: 'x', tipo: 'prestamo', monto: '300000.00', fecha: '2026-12-01', medio: 'transferencia',
      cuotas: 6, primera_cuota: '2027-01-01', detalle: null, acta: 'Acta 12', anulado: false }],
    devoluciones: [{ id: 'd1', prestamo_id: 'p1', monto: '50000', fecha: '2027-01-05', medio: 'efectivo', anulado: false },
      { id: 'd2', prestamo_id: 'p1', monto: '1', fecha: '2027-01-05', anulado: true }] }, 'u1', '2026-12-01');
  assert.deepEqual(base.prestamos[0], { id: 'p1', personaId: 'x', texto: '', tipo: 'prestamo', monto: 300000, fecha: '2026-12-01',
    medio: 'transferencia', cuotas: 6, primeraCuota: '2027-01', detalle: 'Acta 12' });
  assert.equal(base.devoluciones.length, 1);
  assert.equal(base.tienePrestamos, true);
});

test('demo: otros ingresos y corrección de asientos', async () => {
  const { corregirAsiento, posicion, registrarIngreso, registrarMovimiento } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const antes = posicion(db);
  registrarIngreso(db, { concepto: 'Colecta', monto: 15000, fecha: db.hoy });
  assert.equal(posicion(db).enPoder, antes.enPoder + 15000);
  assert.throws(() => registrarIngreso(db, { concepto: ' ', monto: 1, fecha: db.hoy }), /en concepto de qué/);
  registrarMovimiento(db, { tipo: 'deposito', concepto: 'Depósito del tesorero', monto: 20000, fecha: db.hoy });
  const mov = db.movimientos.at(-1);
  assert.throws(() => corregirAsiento(db, { tabla: 'movimientos_gt', id: mov.id, motivo: '' }), /requiere un motivo/);
  corregirAsiento(db, { tabla: 'movimientos_gt', id: mov.id, motivo: 'Era un gasto', destino: 'gasto', fecha: db.hoy, concepto: 'Flores', monto: 20000 });
  const d = posicion(db);
  assert.equal(d.saldoGT, antes.saldoGT);
  assert.equal(d.enPoder, antes.enPoder + 15000 - 20000);
  assert.throws(() => corregirAsiento(db, { tabla: 'movimientos_gt', id: mov.id, motivo: 'otra vez' }), /ya estaba anulado/);
  const g = db.gastos.at(-1);
  corregirAsiento(db, { tabla: 'gastos', id: g.id, motivo: 'Cargado por error' });
  assert.equal(posicion(db).enPoder, antes.enPoder + 15000);
});

test('demo: capitación diferencial, la cápita vale la de su categoría y el aviso va a quien la paga', async () => {
  const { anularCategoria, categoriaDe, estadoCuenta, guardarValor, registrarCategoria, valorCapita } = await import('../src/datos/demo.js');
  const db = crearDemo();
  const navarro = db.personas.find((p) => p.apellido === 'NAVARRO'); // debe octubre y noviembre
  assert.equal(estadoCuenta(db, navarro.id).deudaHoy, 90000);
  assert.equal(valorCapita(db, db.hoy, 'menor_25'), 27000);
  assert.equal(valorCapita(db, db.hoy, 'otra'), 45000);
  const c = registrarCategoria(db, { personaId: navarro.id, categoria: 'menor_25', desde: '2026-11', hasta: '2028-03' });
  assert.equal(categoriaDe(db, navarro.id, '2026-11'), 'menor_25');
  assert.equal(categoriaDe(db, navarro.id, '2028-04'), 'normal');
  assert.equal(estadoCuenta(db, navarro.id).capitasAdeudadas, 2);
  assert.equal(estadoCuenta(db, navarro.id).deudaHoy, 45000 + 27000);
  const antes = db.avisos.length;
  guardarValor(db, { periodo: '2026-12', monto: 28000, categoria: 'menor_25' });
  const nuevos = db.avisos.slice(antes);
  assert.ok(nuevos.length >= 1 && nuevos.every((a) => categoriaDe(db, a.personaId, '2026-12') === 'menor_25'));
  assert.match(nuevos.find((a) => a.personaId === navarro.id).texto, /la cápita de menores de 25 años pasa a \$28\.000/);
  assert.throws(() => anularCategoria(db, c.id, ' '), /requiere un motivo/);
  anularCategoria(db, c.id, 'Cargado por error');
  assert.equal(estadoCuenta(db, navarro.id).deudaHoy, 90000);
});

test('armar: valores por categoría y períodos de capitación', () => {
  const base = armarBase({ tieneCategorias: true,
    valores: [{ vigente_desde: '2026-11-01', monto: '45000', categoria: 'normal' }, { vigente_desde: '2027-01-01', monto: '27000', categoria: 'menor_25' }],
    capitacion: [{ id: 'c1', persona_id: 'p1', categoria: 'menor_25', desde: '2027-01-01', hasta: '2028-03-01', nota: null, anulado: false },
      { id: 'c2', persona_id: 'p1', categoria: 'estudios_superiores', desde: '2027-01-01', hasta: null, anulado: true }] }, 'u1', '2027-01-01');
  assert.deepEqual(base.valores, [['2026-11', 45000]]);
  assert.deepEqual(base.valoresCategoria, { menor_25: [['2027-01', 27000]] });
  assert.deepEqual(base.capitacionEspecial, [{ id: 'c1', personaId: 'p1', categoria: 'menor_25', desde: '2027-01', hasta: '2028-03', nota: '' }]);
  // una base vieja, sin la columna categoria, sigue andando
  assert.deepEqual(armarBase({ valores: [{ vigente_desde: '2026-11-01', monto: '45000' }] }, 'u1').valores, [['2026-11', 45000]]);
});
