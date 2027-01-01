// Planilla .xlsx de la tesorería. Se arma en el navegador con lo mismo que el usuario ya ve en la app
// (las reglas de la base deciden qué datos le llegan), así que no pasa por ningún servicio externo.
import { categoriaDe, estadoCuenta, mesesDelAnio, posicion, valorCapita } from './demo.js';
import { CATEGORIAS, GRADOS, MEDIOS, MESES_CORTOS, conceptoDePago } from './formato.js';

const AZUL = 'FF1D3F8F';
const PESOS = '"$"#,##0';
const FECHA = 'dd/mm/yyyy';
const ESTADO_PERSONA = { activo: 'Activo', suspendido: 'Suspendido', baja: 'Baja', candidato: 'Candidato' };
const ESTADO_PAGO = { pendiente: 'En revisión', aprobado: 'Aprobado', rechazado: 'Rechazado', anulado: 'Anulado' };
const ESTADO_MES = { pagada: 'Pagó', revision: 'En revisión', debe: 'Debe', futura: '', nocorre: '' };
// Al imprimir: apaisada y todas las columnas en el ancho de la hoja
const IMPRESION = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
const COLOR_MES = { pagada: 'FFDCF2E3', revision: 'FFFFF1CC', debe: 'FFFBDCDA' };

// Fechas como fecha de Excel, sin corrimientos por zona horaria
const aFecha = (iso) => {
  if (!iso) return null;
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};
const nombre = (p) => (p ? `${p.apellido}, ${p.nombres}` : '');
const porApellido = (a, b) => nombre(a).localeCompare(nombre(b), 'es');
const suma = (xs) => xs.reduce((s, x) => s + x, 0);
const nroRecibo = (n) => (n ? `0001-${String(n).padStart(8, '0')}` : '');

export const nombreArchivo = (db) => `Tesoreria-Lux-Fideli-598_${db.hoy}.xlsx`;

// Hoja con encabezado azul, fila fija, filtros y, si se pide, una fila de totales en negrita
function hoja(libro, titulo, columnas, filas, totales) {
  const h = libro.addWorksheet(titulo, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: IMPRESION });
  h.columns = columnas.map((c) => ({ header: c.titulo, key: c.clave, width: c.ancho || 14,
    style: c.formato ? { numFmt: c.formato } : {} }));
  h.addRows(filas);
  const cab = h.getRow(1);
  cab.height = 46;
  cab.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  if (filas.length) h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  if (totales && filas.length) {
    const r = h.addRow(totales);
    r.font = { bold: true };
    r.eachCell((c) => { c.border = { top: { style: 'thin' } }; });
  }
  return h;
}

// Total con fórmula (se recalcula si editan la planilla) y su resultado ya calculado
const total = (letra, filas, valor) => ({ formula: `SUM(${letra}2:${letra}${filas + 1})`, result: valor });

export function armarPlanilla(db, ExcelJS) {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Tesorería Lux Fideli N.º 598';
  libro.created = aFecha(db.hoy);
  const anio = db.hoy.slice(0, 4);
  const pagan = (p) => p.estado === 'activo' && p.condicion !== 'exenta';
  const personas = db.personas.filter((p) => p.estado !== 'candidato' || estadoCuenta(db, p.id).deudaHoy > 0)
    .sort(porApellido);
  const cuentas = new Map(db.personas.map((p) => [p.id, estadoCuenta(db, p.id)]));
  const persona = (id) => db.personas.find((p) => p.id === id);

  // ---------- Resumen ----------
  const pos = posicion(db);
  const deudores = [...cuentas.values()];
  const enRevision = db.pagos.filter((p) => p.estado === 'pendiente');
  const r = libro.addWorksheet('Resumen', { pageSetup: { ...IMPRESION, orientation: 'portrait' } });
  r.columns = [{ width: 46 }, { width: 18 }];
  r.addRow(['Tesorería · R:. L:. Lux Fideli N.º 598']).font = { bold: true, size: 14, color: { argb: AZUL } };
  r.addRow([`Planilla al ${db.hoy.split('-').reverse().join('/')}`]).font = { color: { argb: 'FF667085' } };
  r.addRow([]);
  const fila = (et, valor, formato, negrita) => {
    const x = r.addRow([et, valor]);
    if (formato) x.getCell(2).numFmt = formato;
    if (negrita) x.font = { bold: true };
  };
  fila('Valor de la cápita vigente', valorCapita(db) || 0, PESOS);
  fila('Hermanos que pagan cápita', db.personas.filter(pagan).length);
  fila('Cápitas adeudadas (total)', Math.round(suma(deudores.map((e) => e.capitasAdeudadas)) * 100) / 100);
  fila('Deuda total al valor de hoy', suma(deudores.map((e) => e.deudaHoy)), PESOS);
  fila('Saldos a favor de los hermanos', suma(deudores.map((e) => e.saldoAFavor)), PESOS);
  fila(`Pagos informados en revisión (${enRevision.length})`, suma(enRevision.map((p) => p.monto)), PESOS);
  r.addRow([]);
  if (db.sinApertura) {
    r.addRow(['Todavía no se cargaron los saldos iniciales del traspaso.']);
  } else {
    r.addRow([`Desde el traspaso (${db.apertura.fecha.split('-').reverse().join('/')})`]).font = { bold: true };
    fila('Recibido del tesorero anterior', db.apertura.enPoder, PESOS);
    fila('Cobrado', pos.cobrado, PESOS);
    if (pos.ingresos) fila('Otros ingresos (donativos, colectas…)', pos.ingresos, PESOS);
    fila('Depositado en la Gran Tesorería', -pos.depositado, PESOS);
    fila('Gastos del taller', -pos.gastos, PESOS);
    if (pos.prestado) fila('Préstamos y ayudas entregados (total)', -pos.prestado, PESOS);
    if (pos.devuelto) fila('Devoluciones de préstamos (total)', pos.devuelto, PESOS);
    fila('En poder del tesorero', pos.enPoder, PESOS, true);
    fila('Saldo en la Gran Tesorería', pos.saldoGT, PESOS, true);
    if (pos.prestamosACobrar) fila('Préstamos a cobrar (total, sin nombres)', pos.prestamosACobrar, PESOS);
  }
  r.addRow([]);
  r.addRow(['Calculado con lo registrado en la app a la fecha de la planilla.']).font = { italic: true, color: { argb: 'FF667085' } };

  // ---------- Estado de cuenta ----------
  const filasEC = personas.map((p) => {
    const e = cuentas.get(p.id);
    return {
      legajo: p.legajo ?? '', nombre: nombre(p), grado: GRADOS[p.grado] ?? '',
      estado: `${ESTADO_PERSONA[p.estado] || p.estado}${p.condicion === 'exenta' ? ' (exento)' : ''}`,
      capitas: Math.round(e.capitasAdeudadas * 100) / 100, derechos: e.derechosPesos, deuda: e.deudaHoy,
      favor: e.saldoAFavor, revision: suma(e.enRevision.map((x) => x.monto)),
      capitacion: CATEGORIAS[categoriaDe(db, p.id, db.hoy)],
    };
  });
  hoja(libro, 'Estado de cuenta', [
    { titulo: 'Legajo', clave: 'legajo', ancho: 9 },
    { titulo: 'Hermano', clave: 'nombre', ancho: 30 },
    { titulo: 'Grado', clave: 'grado', ancho: 12 },
    { titulo: 'Estado', clave: 'estado', ancho: 16 },
    { titulo: 'Cápitas adeudadas', clave: 'capitas', ancho: 11 },
    { titulo: 'Derechos y aranceles', clave: 'derechos', ancho: 13, formato: PESOS },
    { titulo: 'Deuda al valor de hoy', clave: 'deuda', ancho: 13, formato: PESOS },
    { titulo: 'Saldo a favor', clave: 'favor', ancho: 12, formato: PESOS },
    { titulo: 'Pagos en revisión', clave: 'revision', ancho: 12, formato: PESOS },
    { titulo: 'Capitación', clave: 'capitacion', ancho: 18 },
  ], filasEC, { nombre: 'Total', capitas: total('E', filasEC.length, suma(filasEC.map((x) => x.capitas))),
    derechos: total('F', filasEC.length, suma(filasEC.map((x) => x.derechos))),
    deuda: total('G', filasEC.length, suma(filasEC.map((x) => x.deuda))),
    favor: total('H', filasEC.length, suma(filasEC.map((x) => x.favor))),
    revision: total('I', filasEC.length, suma(filasEC.map((x) => x.revision))) });

  // ---------- Cobranza del año ----------
  const grilla = personas.map((p) => ({ p, meses: mesesDelAnio(db, p.id, anio) }))
    .filter((x) => x.meses.some((m) => m.estado !== 'nocorre' && m.estado !== 'futura'));
  const hc = hoja(libro, `Cobranza ${anio}`, [
    { titulo: 'Hermano', clave: 'nombre', ancho: 30 },
    ...MESES_CORTOS.map((m, i) => ({ titulo: m, clave: `m${i}`, ancho: 10 })),
  ], grilla.map(({ p, meses }) => Object.fromEntries([['nombre', nombre(p)],
    ...meses.map((m, i) => [`m${i}`, ESTADO_MES[m.estado] ?? ''])])));
  grilla.forEach(({ meses }, i) => meses.forEach((m, j) => {
    const color = COLOR_MES[m.estado];
    const c = hc.getRow(i + 2).getCell(j + 2);
    c.alignment = { horizontal: 'center' };
    if (color) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
  }));

  // ---------- Pagos ----------
  const pagos = [...db.pagos].sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.orden).localeCompare(String(b.orden)));
  const aprobados = pagos.filter((p) => p.estado === 'aprobado');
  const hp = hoja(libro, 'Pagos', [
    { titulo: 'Fecha', clave: 'fecha', ancho: 12, formato: FECHA },
    { titulo: 'Legajo', clave: 'legajo', ancho: 9 },
    { titulo: 'Hermano', clave: 'nombre', ancho: 30 },
    { titulo: 'Monto', clave: 'monto', ancho: 13, formato: PESOS },
    { titulo: 'Concepto', clave: 'concepto', ancho: 40 },
    { titulo: 'Medio', clave: 'medio', ancho: 16 },
    { titulo: 'Estado', clave: 'estado', ancho: 13 },
    { titulo: 'Recibo N.º', clave: 'recibo', ancho: 16 },
    { titulo: 'N.º de operación', clave: 'op', ancho: 16 },
    { titulo: 'Pagó un tercero', clave: 'tercero', ancho: 20 },
    { titulo: 'Motivo (rechazo o anulación)', clave: 'motivo', ancho: 30 },
  ], pagos.map((p) => ({
    fecha: aFecha(p.fecha), legajo: persona(p.personaId)?.legajo ?? '', nombre: nombre(persona(p.personaId)),
    monto: p.monto, concepto: p.estado === 'aprobado' ? conceptoDePago(db, p) : '',
    medio: MEDIOS[p.medio] || p.medio, estado: ESTADO_PAGO[p.estado] || p.estado,
    recibo: nroRecibo(p.recibo), op: p.nroOperacion || '', tercero: p.titular || '', motivo: p.motivo || '',
  })));
  if (pagos.length) {
    const t = hp.addRow({ nombre: 'Total aprobado', estado: 'Aprobado',
      monto: { formula: `SUMIF(G2:G${pagos.length + 1},"Aprobado",D2:D${pagos.length + 1})`, result: suma(aprobados.map((p) => p.monto)) } });
    t.font = { bold: true };
  }

  // ---------- Gran Tesorería ----------
  const desde = db.sinApertura ? null : db.apertura.fecha;
  const movs = [...db.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
  let saldo = db.apertura.saldoGT;
  const filasGT = [];
  if (desde) filasGT.push({ fecha: aFecha(desde), tipo: 'Saldo inicial', concepto: 'Saldo al recibir la tesorería', saldo });
  for (const m of movs) {
    const cuenta = desde && m.fecha >= desde;
    if (cuenta) saldo += m.tipo === 'deposito' ? m.monto : -m.monto;
    filasGT.push({ fecha: aFecha(m.fecha), tipo: m.tipo === 'deposito' ? 'Depósito' : 'Débito', concepto: m.concepto,
      deposito: m.tipo === 'deposito' ? m.monto : null, debito: m.tipo === 'debito' ? m.monto : null,
      saldo: cuenta ? saldo : null });
  }
  hoja(libro, 'Gran Tesorería', [
    { titulo: 'Fecha', clave: 'fecha', ancho: 12, formato: FECHA },
    { titulo: 'Movimiento', clave: 'tipo', ancho: 14 },
    { titulo: 'Concepto', clave: 'concepto', ancho: 40 },
    { titulo: 'Depósito', clave: 'deposito', ancho: 13, formato: PESOS },
    { titulo: 'Débito', clave: 'debito', ancho: 13, formato: PESOS },
    { titulo: 'Saldo', clave: 'saldo', ancho: 14, formato: PESOS },
  ], filasGT);

  // ---------- Fondo del taller ----------
  const gastos = [...db.gastos].sort((a, b) => a.fecha.localeCompare(b.fecha));
  hoja(libro, 'Fondo del taller', [
    { titulo: 'Fecha', clave: 'fecha', ancho: 12, formato: FECHA },
    { titulo: 'Concepto', clave: 'concepto', ancho: 44 },
    { titulo: 'Monto', clave: 'monto', ancho: 13, formato: PESOS },
  ], gastos.map((g) => ({ fecha: aFecha(g.fecha), concepto: g.concepto, monto: g.monto })),
  { concepto: 'Total', monto: total('C', gastos.length, suma(gastos.map((g) => g.monto))) });

  // ---------- Otros ingresos ----------
  const ingresos = [...(db.ingresos || [])].sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (ingresos.length) {
    hoja(libro, 'Otros ingresos', [
      { titulo: 'Fecha', clave: 'fecha', ancho: 12, formato: FECHA },
      { titulo: 'Concepto', clave: 'concepto', ancho: 40 },
      { titulo: 'De parte de', clave: 'deParte', ancho: 22 },
      { titulo: 'Medio', clave: 'medio', ancho: 14 },
      { titulo: 'Monto', clave: 'monto', ancho: 13, formato: PESOS },
    ], ingresos.map((x) => ({ fecha: aFecha(x.fecha), concepto: x.concepto, deParte: x.deParte || '',
      medio: MEDIOS[x.medio] || x.medio, monto: x.monto })),
    { concepto: 'Total', monto: total('E', ingresos.length, suma(ingresos.map((x) => x.monto))) });
  }

  // ---------- Valores de la cápita ----------
  const valores = [['normal', db.valores], ...Object.entries(db.valoresCategoria || {})]
    .flatMap(([cat, lista]) => (lista || []).map(([d, monto]) => ({ cat, d, monto })))
    .sort((a, b) => b.d.localeCompare(a.d) || a.cat.localeCompare(b.cat));
  hoja(libro, 'Valores de la cápita', [
    { titulo: 'Vigente desde', clave: 'desde', ancho: 14, formato: 'mm/yyyy' },
    { titulo: 'Categoría', clave: 'categoria', ancho: 20 },
    { titulo: 'Valor', clave: 'monto', ancho: 13, formato: PESOS },
  ], valores.map((v) => ({ desde: aFecha(`${v.d}-01`), categoria: CATEGORIAS[v.cat] || v.cat, monto: v.monto })));

  return libro;
}
