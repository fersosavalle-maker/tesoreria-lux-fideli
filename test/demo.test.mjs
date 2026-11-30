// La lógica del modo demostración tiene que dar lo mismo que la base real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearDemo, estadoCuenta, mesesDelAnio, aprobar, rechazar, informarPago, cobrarEfectivo,
  cambiarEstado, posicion } from '../src/datos/demo.js';
import { enLetras, pesos } from '../src/datos/formato.js';

const buscar = (db, apellido) => db.personas.find((p) => p.apellido === apellido).id;

test('los datos de ejemplo arrancan como se describen', () => {
  const db = crearDemo();
  assert.equal(estadoCuenta(db, db.yo).capitasAdeudadas, 1);
  assert.equal(estadoCuenta(db, buscar(db, 'LEDESMA')).capitasAdeudadas, 3);
  assert.equal(estadoCuenta(db, buscar(db, 'TORRES')).saldoAFavor, 45000);
  assert.equal(estadoCuenta(db, buscar(db, 'CORREA')).derechosPesos, 200000);
  assert.equal(estadoCuenta(db, buscar(db, 'ZALAZAR')).capitasAdeudadas, 0);
  assert.equal(db.pagos.filter((p) => p.estado === 'pendiente').length, 2);
  const meses = mesesDelAnio(db, buscar(db, 'TORRES')).map((m) => m.estado);
  assert.equal(meses[11], 'pagada'); // diciembre adelantado
});

test('la deuda atrasada se cobra al valor vigente y el pago se imputa a lo más antiguo', () => {
  const db = crearDemo();
  const id = buscar(db, 'LEDESMA');
  const pago = informarPago(db, { personaId: id, monto: 135000, fecha: '2026-11-30', medio: 'transferencia' });
  aprobar(db, pago.id);
  const e = estadoCuenta(db, id);
  assert.equal(e.capitasAdeudadas, 0);
  assert.equal(e.saldoAFavor, 0);
});

test('aprobar emite recibo correlativo; rechazar exige motivo', () => {
  const db = crearDemo();
  const [p1, p2] = db.pagos.filter((p) => p.estado === 'pendiente');
  const antes = db.ultimoRecibo;
  aprobar(db, p1.id);
  assert.equal(p1.recibo, antes + 1);
  assert.throws(() => rechazar(db, p2.id, ' '), /motivo/);
  rechazar(db, p2.id, 'No se lee el comprobante');
  assert.equal(p2.estado, 'rechazado');
});

test('efectivo, baja con motivo y posición del tesorero', () => {
  const db = crearDemo();
  const antes = posicion(db).enPoder;
  cobrarEfectivo(db, db.yo, 45000);
  assert.equal(posicion(db).enPoder, antes + 45000);
  assert.equal(estadoCuenta(db, db.yo).capitasAdeudadas, 0);
  assert.throws(() => cambiarEstado(db, buscar(db, 'NAVARRO'), 'baja', ''), /motivo/);
  cambiarEstado(db, buscar(db, 'NAVARRO'), 'baja', 'Renuncia');
});

test('montos en letras para el recibo', () => {
  assert.equal(enLetras(45000), 'cuarenta y cinco mil');
  assert.equal(enLetras(21000), 'veintiún mil');
  assert.equal(enLetras(131000), 'ciento treinta y un mil');
  assert.equal(enLetras(1081692), 'un millón ochenta y un mil seiscientos noventa y dos');
  assert.equal(enLetras(100000), 'cien mil');
  assert.equal(pesos(1081692), '$1.081.692');
});
