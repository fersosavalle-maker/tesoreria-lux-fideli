// La planilla .xlsx se arma con las mismas cuentas que la app y se puede volver a leer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { armarPlanilla, nombreArchivo } from '../src/datos/planilla.js';
import { crearDemo, estadoCuenta, posicion } from '../src/datos/demo.js';

async function idaYVuelta(db) {
  const buffer = await armarPlanilla(db, ExcelJS).xlsx.writeBuffer();
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  return libro;
}

test('planilla: hojas, totales y saldos iguales a los de la app', async () => {
  const db = crearDemo();
  const libro = await idaYVuelta(db);
  assert.deepEqual(libro.worksheets.map((h) => h.name),
    ['Resumen', 'Estado de cuenta', 'Cobranza 2026', 'Pagos', 'Gran Tesorería', 'Fondo del taller', 'Otros ingresos', 'Valores de la cápita']);
  assert.equal(nombreArchivo(db), 'Tesoreria-Lux-Fideli-598_2026-11-30.xlsx');

  const pos = posicion(db);
  const resumen = Object.fromEntries(libro.getWorksheet('Resumen').getSheetValues().filter(Boolean).map((f) => [f[1], f[2]]));
  assert.equal(resumen['En poder del tesorero'], pos.enPoder);
  assert.equal(resumen['Saldo en la Gran Tesorería'], pos.saldoGT);
  const deuda = db.personas.reduce((s, p) => s + estadoCuenta(db, p.id).deudaHoy, 0);
  assert.equal(resumen['Deuda total al valor de hoy'], deuda);

  const ec = libro.getWorksheet('Estado de cuenta');
  assert.equal(ec.getRow(1).getCell(7).value, 'Deuda al valor de hoy');
  const ultima = ec.getRow(ec.rowCount);
  assert.equal(ultima.getCell(2).value, 'Total');
  assert.equal(ultima.getCell(7).value.result, deuda);
  assert.match(ultima.getCell(7).value.formula, /^SUM\(G2:G\d+\)$/);
  const ledesma = ec.getSheetValues().find((f) => f && String(f[2]).startsWith('LEDESMA'));
  assert.equal(ledesma[5], 3);

  const gt = libro.getWorksheet('Gran Tesorería');
  assert.equal(gt.getRow(gt.rowCount).getCell(6).value, pos.saldoGT);

  const pagos = libro.getWorksheet('Pagos');
  assert.equal(pagos.rowCount, db.pagos.length + 2);
  const f = pagos.getRow(2).getCell(1);
  assert.ok(f.value instanceof Date);
  assert.equal(f.value.toISOString().slice(0, 10), [...db.pagos].sort((a, b) => a.fecha.localeCompare(b.fecha))[0].fecha);
  assert.equal(f.numFmt, 'dd/mm/yyyy');

  const cob = libro.getWorksheet('Cobranza 2026');
  const fila = cob.getSheetValues().find((x) => x && String(x[1]).startsWith('NAVARRO'));
  assert.deepEqual(fila.slice(11, 13), ['Debe', 'Debe']);
});
