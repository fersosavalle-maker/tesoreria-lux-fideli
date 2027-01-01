// Modo demostración: la misma lógica de cobro que la base de Supabase, en memoria y con datos inventados.
// Cápita atrasada al valor vigente al pagar; derechos congelados a su valor; imputación a lo más antiguo.

export const HOY = '2026-11-30';

// Aranceles de la Gran Logia (Capital Federal), valores vigentes hasta el 31/10/2026
const ARANCELES = [['Plancha de Pase y Quite', 94413], ['Pasaporte masónico', 86518], ['Regularización', 209705],
  ['Dispensas', 59613], ['Afiliación', 46752], ['Ritual', 18000], ['Mandil de Aprendiz', 64000],
  ['Mandil de Maestro', 74000], ['Túnica', 76000], ['Cuota Gran Logia', 34951]]
  .map(([concepto, monto]) => ({ concepto, monto, vigenteDesde: '2026-08-01', vigenteHasta: '2026-10-31' }));
const VALORES = [['2026-01', 33000], ['2026-02', 36000], ['2026-05', 38000], ['2026-08', 40000], ['2026-11', 45000]];

const VALORES_CATEGORIA = { menor_25: [['2026-08', 24000], ['2026-11', 27000]],
  estudios_superiores: [['2026-08', 18000], ['2026-11', 20000]], social: [['2026-11', 20450]] };

// db.valores: [['2026-11', 45000], ...] (cápita normal); db.valoresCategoria: { menor_25: [...], ... }.
// Si una categoría todavía no tiene valor, vale la normal. Igual que valor_capita_cat en la base.
export function valorCapita(db, fechaIso = db.hoy, categoria = 'normal') {
  const p = fechaIso.slice(0, 7);
  const buscar = (lista) => {
    let v = null;
    for (const [desde, monto] of lista || []) if (desde <= p) v = monto;
    return v;
  };
  return (categoria !== 'normal' && buscar(db.valoresCategoria?.[categoria])) || buscar(db.valores);
}

// Categoría de un hermano en un mes: la del período de capitación diferencial vigente más reciente; si no, normal
export function categoriaDe(db, personaId, periodo) {
  if (!periodo) return 'normal';
  const per = periodo.slice(0, 7);
  const vigente = (db.capitacionEspecial || [])
    .filter((c) => c.personaId === personaId && c.desde <= per && (!c.hasta || c.hasta >= per))
    .sort((a, b) => b.desde.localeCompare(a.desde))[0];
  return vigente?.categoria || 'normal';
}

// Lo que vale hoy (o en una fecha) una cápita de ese cargo: congelada, o la de su categoría
export const valorDeCargo = (db, cargo, fechaIso = db.hoy) =>
  cargo.valorCongelado || valorCapita(db, fechaIso, categoriaDe(db, cargo.personaId, cargo.periodo));

let secuencia = 0;
const nuevoId = (pref) => `${pref}${++secuencia}`;
const per = (m) => `2026-${String(m).padStart(2, '0')}`;

// ---------- Reglas ----------

const pagoDe = (db, id) => db.pagos.find((p) => p.id === id);

// Un cargo cuenta si no está anulado y no es de un mes posterior a la baja del hermano
// (la cápita del mes de la baja sigue contando: vence el día 1). Igual que la vista cargos_saldo de la base.
export function cargoVigente(db, cargo) {
  if (cargo.anulado) return false;
  if (!cargo.periodo) return true;
  const p = db.personas.find((x) => x.id === cargo.personaId);
  return !(p?.estado === 'baja' && p.estadoDesde && `${cargo.periodo}-01` > p.estadoDesde);
}

export function pendienteDeCargo(db, cargo) {
  const usadas = db.imputaciones
    .filter((i) => i.cargoId === cargo.id && pagoDe(db, i.pagoId)?.estado === 'aprobado')
    .reduce((s, i) => s + i.capitas, 0);
  return Math.max(0, Math.round((cargo.capitas - usadas) * 1e6) / 1e6);
}

function restoDePago(db, pago) {
  return pago.monto - db.imputaciones.filter((i) => i.pagoId === pago.id).reduce((s, i) => s + i.monto, 0);
}

export function imputar(db, personaId, fechaIso) {
  const pagos = db.pagos
    .filter((p) => p.personaId === personaId && p.estado === 'aprobado')
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden);
  for (const pago of pagos) {
    let resto = restoDePago(db, pago);
    if (resto <= 0) continue;
    // primero el cargo al que va dirigido el pago; después, lo más viejo primero
    const cargos = db.cargos
      .filter((c) => c.personaId === personaId && cargoVigente(db, c) && pendienteDeCargo(db, c) > 1e-6)
      .sort((a, b) => (b.id === pago.cargoId) - (a.id === pago.cargoId)
        || (a.periodo || a.creado).localeCompare(b.periodo || b.creado));
    for (const cargo of cargos) {
      if (resto <= 0) break;
      const valor = valorDeCargo(db, cargo, fechaIso);
      const pendientePesos = Math.round(pendienteDeCargo(db, cargo) * valor);
      if (pendientePesos <= 0) continue;
      const monto = Math.min(resto, pendientePesos);
      db.imputaciones.push({ pagoId: pago.id, cargoId: cargo.id, monto, valor,
        capitas: Math.round((monto / valor) * 1e6) / 1e6 });
      resto -= monto;
    }
  }
}

export function estadoCuenta(db, personaId) {
  const cargos = db.cargos.filter((c) => c.personaId === personaId && cargoVigente(db, c));
  let capitasAdeudadas = 0;
  let capitasPesos = 0;
  let congelados = 0;
  for (const c of cargos) {
    const p = pendienteDeCargo(db, c);
    if (c.valorCongelado) congelados += Math.round(p * c.valorCongelado);
    else {
      capitasAdeudadas += p;
      capitasPesos += p * (valorDeCargo(db, c) || 0);
    }
  }
  const saldoAFavor = db.pagos
    .filter((p) => p.personaId === personaId && p.estado === 'aprobado')
    .reduce((s, p) => s + restoDePago(db, p), 0);
  const enRevision = db.pagos.filter((p) => p.personaId === personaId && p.estado === 'pendiente');
  return {
    capitasAdeudadas: Math.round(capitasAdeudadas * 100) / 100,
    derechosPesos: congelados,
    deudaHoy: Math.round(capitasPesos) + congelados,
    saldoAFavor,
    enRevision,
  };
}

// Estado de cada mes del año para la grilla: pagada, revision, debe, futura o nocorre
export function mesesDelAnio(db, personaId, anio = db.hoy.slice(0, 4)) {
  const persona = db.personas.find((p) => p.id === personaId);
  const ec = estadoCuenta(db, personaId);
  let enRevisionPesos = ec.enRevision.reduce((s, p) => s + p.monto, 0);
  const vc = valorCapita(db, db.hoy, categoriaDe(db, personaId, db.hoy)) || 1;
  let adelantadas = Math.floor(ec.saldoAFavor / vc);
  const hoy = db.hoy.slice(0, 7);
  return Array.from({ length: 12 }, (_, i) => {
    const periodo = `${anio}-${String(i + 1).padStart(2, '0')}`;
    const cargo = db.cargos.find((c) => c.personaId === personaId && c.periodo === periodo && cargoVigente(db, c));
    if (cargo) {
      const p = pendienteDeCargo(db, cargo);
      if (p <= 1e-6) return { periodo, estado: 'pagada' };
      const v = valorDeCargo(db, cargo) || vc;
      if (enRevisionPesos >= p * v - 1) {
        enRevisionPesos -= p * v;
        return { periodo, estado: 'revision' };
      }
      return { periodo, estado: 'debe' };
    }
    if (periodo > hoy && persona?.estado === 'activo' && persona.condicion !== 'exenta') {
      if (adelantadas > 0) { adelantadas -= 1; return { periodo, estado: 'pagada' }; }
      return { periodo, estado: 'futura' };
    }
    return { periodo, estado: 'nocorre' };
  });
}

// ---------- Acciones ----------

export function informarPago(db, { personaId, monto, fecha, medio, nroOperacion, titular, comprobante, cargadoPor, cargoId }) {
  const pago = { id: nuevoId('pg'), orden: secuencia, personaId, monto: Math.round(monto), fecha, medio,
    nroOperacion: nroOperacion || '', titular: titular || '', comprobante: comprobante || null,
    estado: 'pendiente', motivo: '', recibo: null, cargadoPor: cargadoPor || personaId, cargoId: cargoId || null };
  db.pagos.push(pago);
  return pago;
}

export function aprobar(db, pagoId) {
  const pago = pagoDe(db, pagoId);
  if (!pago || pago.estado !== 'pendiente') throw new Error('El pago ya fue resuelto');
  pago.estado = 'aprobado';
  pago.recibo = ++db.ultimoRecibo;
  imputar(db, pago.personaId, pago.fecha);
  if (db.avisos && db.yo) {
    const [a, m, d] = pago.fecha.split('-');
    avisar(db, pago.personaId, 'pago_aprobado', 'Pago aprobado',
      `Tu pago de $${pago.monto.toLocaleString('es-AR')} del ${d}/${m}/${a} fue aprobado. Recibo N.º 0001-${String(pago.recibo).padStart(8, '0')}: lo ves en «Mis pagos».`);
  }
  return pago;
}

export function rechazar(db, pagoId, motivo) {
  if (!motivo?.trim()) throw new Error('Rechazar un pago requiere un motivo');
  const pago = pagoDe(db, pagoId);
  pago.estado = 'rechazado';
  pago.motivo = motivo.trim();
  const [a, m, d] = pago.fecha.split('-');
  avisar(db, pago.personaId, 'pago_rechazado', 'Pago rechazado',
    `Tu pago de $${pago.monto.toLocaleString('es-AR')} del ${d}/${m}/${a} fue rechazado: ${pago.motivo}. Podés volver a informarlo desde la app.`);
}

// Anular un pago aprobado por error: no se borra; lo que cubría vuelve a la cuenta y los otros pagos se reacomodan
export function anularPago(db, pagoId, motivo) {
  if (!motivo?.trim()) throw new Error('Anular un pago requiere un motivo');
  const pago = pagoDe(db, pagoId);
  if (!pago || pago.estado !== 'aprobado') throw new Error('Solo se anula un pago aprobado');
  pago.estado = 'anulado';
  pago.motivo = motivo.trim();
  imputar(db, pago.personaId, pago.fecha);
  const [a, m, d] = pago.fecha.split('-');
  const recibo = pago.recibo ? ` (recibo N.º 0001-${String(pago.recibo).padStart(8, '0')}, que queda sin efecto)` : '';
  avisar(db, pago.personaId, 'pago_anulado', 'Pago anulado',
    `La tesorería anuló el registro de tu pago de $${pago.monto.toLocaleString('es-AR')} del ${d}/${m}/${a}${recibo}: ${pago.motivo}. Tu cuenta ya está corregida en la app.`);
  return pago;
}

// Derecho (aumento de salario, exaltación: en cápitas congeladas) o arancel en pesos; cobrado ahora o como deuda
export function registrarCargo(db, { personaId, concepto, detalle, capitas, valor, cobrado = null, medio = 'efectivo',
  fecha = db.hoy, nroOperacion = '' }) {
  if (!['aumento_salario', 'exaltacion', 'arancel', 'otro'].includes(concepto)) throw new Error('Concepto no válido');
  if (!detalle?.trim()) throw new Error('Falta el concepto');
  if (!(capitas > 0) || !(valor > 0)) throw new Error('Falta el importe');
  if (cobrado != null && cobrado > Math.round(capitas * valor)) throw new Error('Lo cobrado supera el importe del concepto');
  const cargo = { id: nuevoId('cg'), personaId, periodo: null, concepto, detalle: detalle.trim(), capitas,
    valorCongelado: valor, anulado: false, creado: `${db.hoy}T15:00:00Z` };
  db.cargos.push(cargo);
  let pago = null;
  if (cobrado != null) {
    pago = informarPago(db, { personaId, monto: cobrado, fecha, medio, nroOperacion, cargadoPor: 'tesorero', cargoId: cargo.id });
    aprobar(db, pago.id);
  } else {
    imputar(db, personaId, db.hoy); // si tenía saldo a favor, se aplica
  }
  return { cargo: cargo.id, pago: pago?.id || null, recibo: pago?.recibo || null };
}

export function cobrarEfectivo(db, personaId, monto, fechaIso = db.hoy) {
  const pago = informarPago(db, { personaId, monto, fecha: fechaIso, medio: 'efectivo', cargadoPor: 'tesorero' });
  return aprobar(db, pago.id);
}

export function cambiarEstado(db, personaId, estado, motivo, desde = null) {
  if (estado !== 'activo' && !motivo?.trim()) throw new Error('Suspender o dar de baja requiere un motivo');
  const p = db.personas.find((x) => x.id === personaId);
  p.estado = estado;
  p.motivoEstado = estado === 'activo' ? '' : motivo.trim();
  p.estadoDesde = (estado !== 'activo' && desde) || db.hoy;
  imputar(db, personaId, db.hoy); // si tenía algo a favor, va a lo que queda por deber
}

export function generarCapitas(db, periodo) {
  let n = 0;
  for (const p of db.personas) {
    if (p.estado !== 'activo' || p.condicion === 'exenta') continue;
    if (db.cargos.some((c) => c.personaId === p.id && c.periodo === periodo && c.concepto === 'capita')) continue;
    db.cargos.push({ id: nuevoId('cg'), personaId: p.id, periodo, concepto: 'capita', capitas: 1, creado: periodo });
    n++;
  }
  for (const p of db.personas) imputar(db, p.id, db.hoy);
  return n;
}

export function rolActivo(db, userId, rol) {
  return (db.roles || []).find((r) => r.userId === userId && r.rol === rol && r.desde <= db.hoy && (!r.hasta || r.hasta >= db.hoy));
}

export function darRol(db, userId, rol) {
  if (!rolActivo(db, userId, rol)) db.roles.push({ userId, rol, desde: db.hoy, hasta: null });
}

export function quitarRol(db, userId, rol) {
  for (const r of db.roles) if (r.userId === userId && r.rol === rol && (!r.hasta || r.hasta >= db.hoy)) r.hasta = '2000-01-01';
}

function avisar(db, personaId, tipo, titulo, texto) {
  if (db.personas.find((p) => p.id === personaId)?.condicion === 'exenta') return; // los exentos no reciben avisos
  db.avisos.push({ id: nuevoId('av'), personaId, tipo, titulo, texto, creado: `${db.hoy}T12:00:00Z`, mailEstado: 'enviado' });
}

// Libre deuda: el hermano lo pide (una solicitud pendiente a la vez) y a la tesorería le llega un mail
export function solicitarLibreDeuda(db, { personaId, nota = '' }) {
  if (db.solicitudes.some((s) => s.personaId === personaId && s.estado === 'pendiente')) {
    throw new Error('Ya pediste el libre deuda y la tesorería todavía no lo resolvió. No hace falta pedirlo de nuevo.');
  }
  const s = { id: nuevoId('sl'), personaId, nota: nota.trim(), creado: `${db.hoy}T15:00:00Z`, estado: 'pendiente',
    atendida: null, mailEstado: 'enviado' };
  db.solicitudes.push(s);
  return s;
}

export function atenderSolicitud(db, id) {
  const s = db.solicitudes.find((x) => x.id === id);
  if (!s || s.estado !== 'pendiente') throw new Error('Esa solicitud ya estaba atendida');
  s.estado = 'atendida';
  s.atendida = `${db.hoy}T15:00:00Z`;
  return s;
}

// Capitación diferencial: un período en el que el hermano paga la cápita de otra categoría (no se editan cargos)
export function registrarCategoria(db, { personaId, categoria, desde, hasta = null, nota = '' }) {
  if (!['menor_25', 'estudios_superiores', 'social'].includes(categoria)) throw new Error('Categoría no válida');
  if (!/^\d{4}-\d{2}$/.test(desde || '')) throw new Error('Indicá desde qué mes');
  if (hasta && hasta < desde) throw new Error('El «hasta» no puede ser anterior al «desde»');
  const c = { id: nuevoId('ce'), personaId, categoria, desde, hasta: hasta || null, nota: nota.trim() };
  db.capitacionEspecial = [...(db.capitacionEspecial || []), c];
  imputar(db, personaId, db.hoy);
  return c;
}

export function anularCategoria(db, id, motivo) {
  if (!motivo?.trim()) throw new Error('Anular requiere un motivo');
  const c = (db.capitacionEspecial || []).find((x) => x.id === id);
  if (!c) throw new Error('Ese período ya estaba anulado');
  db.capitacionEspecial = db.capitacionEspecial.filter((x) => x.id !== id);
  imputar(db, c.personaId, db.hoy);
}

export function guardarValor(db, { periodo, monto, categoria = 'normal' }) {
  const poner = (lista) => [...(lista || []).filter(([d]) => d !== periodo), [periodo, Math.round(monto)]]
    .sort((a, b) => a[0].localeCompare(b[0]));
  if (categoria === 'normal') db.valores = poner(db.valores);
  else db.valoresCategoria = { ...db.valoresCategoria, [categoria]: poner(db.valoresCategoria?.[categoria]) };
  const [a, m] = periodo.split('-');
  const mes = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(m) - 1];
  const de = { menor_25: ' de menores de 25 años', estudios_superiores: ' por estudios superiores', social: ' social' }[categoria] || '';
  for (const p of db.personas) {
    if (p.estado === 'activo' && p.condicion !== 'exenta' && categoriaDe(db, p.id, periodo) === categoria) {
      avisar(db, p.id, 'valor_nuevo', categoria === 'normal' ? 'Nuevo valor de la cápita' : 'Nuevo valor de tu cápita',
        `Desde ${mes} de ${a} la cápita${de} pasa a $${Math.round(monto).toLocaleString('es-AR')}.`);
    }
  }
}

export function guardarAjustes(db, a) {
  db.ajustes = { ...db.ajustes, ...a };
}

// Candidato iniciado: pasa a Aprendiz y paga cápita desde el mes siguiente
export function iniciar(db, personaId) {
  const p = db.personas.find((x) => x.id === personaId);
  if (p.estado !== 'candidato') throw new Error('Solo se inicia a un candidato');
  p.estado = 'activo';
  p.grado = 1;
  p.estadoDesde = db.hoy;
}

export function registrarMovimiento(db, { tipo, concepto, monto, fecha }) {
  db.movimientos.push({ id: nuevoId('mv'), tipo, concepto, monto: Math.round(monto), fecha });
}

// Otro ingreso: un donativo, una colecta… (no es de un hermano en particular ni cancela deuda)
export function registrarIngreso(db, { concepto, monto, fecha, medio = 'efectivo', deParte = '' }) {
  if (!concepto?.trim()) throw new Error('Escribí en concepto de qué');
  if (!(monto > 0)) throw new Error('Indicá el monto');
  const i = { id: nuevoId('in'), concepto: concepto.trim(), monto: Math.round(monto), fecha, medio, deParte: deParte.trim() };
  db.ingresos.push(i);
  return i;
}

// Corregir un asiento del tesoro: se anula el original con motivo y, si hay destino, se carga el correcto
const TABLAS = { movimientos_gt: 'movimientos', gastos: 'gastos', ingresos: 'ingresos' };
export function corregirAsiento(db, { tabla, id, motivo, destino = null, fecha, concepto, monto, medio, deParte }) {
  if (!motivo?.trim()) throw new Error('Anular requiere un motivo');
  const lista = db[TABLAS[tabla]];
  const i = lista ? lista.findIndex((x) => x.id === id) : -1;
  if (i < 0) throw new Error('Ese asiento no existe o ya estaba anulado');
  if (destino) {
    if (!(monto > 0)) throw new Error('Indicá el monto');
    if (destino !== 'deposito' && !concepto?.trim()) throw new Error('Escribí el concepto');
  }
  lista.splice(i, 1); // en la base queda anulado; la app no muestra los anulados
  if (destino === 'deposito' || destino === 'debito') registrarMovimiento(db, { tipo: destino, concepto: concepto?.trim() || 'Depósito del tesorero', monto, fecha });
  else if (destino === 'gasto') registrarGasto(db, { concepto: concepto.trim(), monto, fecha });
  else if (destino === 'ingreso') registrarIngreso(db, { concepto, monto, fecha, medio, deParte });
}

export function registrarGasto(db, { concepto, monto, fecha }) {
  db.gastos.push({ id: nuevoId('gs'), concepto, monto: Math.round(monto), fecha });
}

// Préstamo: cuota, cuánto devolvió, cuánto falta y si está atrasado (las cuotas vencen mes a mes desde la primera)
export function estadoPrestamo(db, pr) {
  const devuelto = (db.devoluciones || []).filter((d) => d.prestamoId === pr.id).reduce((s, d) => s + d.monto, 0);
  if (pr.tipo !== 'prestamo' || !pr.cuotas || !pr.primeraCuota) {
    return { devuelto, saldo: 0, cuota: 0, vencidas: 0, pagadas: 0, atrasado: 0 };
  }
  const cuota = Math.round(pr.monto / pr.cuotas);
  const [a0, m0] = pr.primeraCuota.split('-').map(Number);
  const [a1, m1] = db.hoy.split('-').map(Number);
  const vencidas = Math.max(0, Math.min(pr.cuotas, (a1 - a0) * 12 + (m1 - m0) + 1));
  const esperado = vencidas >= pr.cuotas ? pr.monto : vencidas * cuota;
  return { devuelto, saldo: pr.monto - devuelto, cuota, vencidas,
    pagadas: devuelto >= pr.monto ? pr.cuotas : Math.floor(devuelto / cuota), atrasado: Math.max(0, esperado - devuelto) };
}

export function registrarPrestamo(db, { personaId, tipo, monto, fecha = db.hoy, medio = 'efectivo', cuotas = null,
  primeraCuota = null, detalle = '' }) {
  if (!['prestamo', 'ayuda'].includes(tipo)) throw new Error('Tipo no válido');
  if (!(monto > 0)) throw new Error('Indicá el monto');
  if (tipo === 'prestamo' && (!(cuotas >= 1 && cuotas <= 60) || !primeraCuota)) {
    throw new Error('Un préstamo necesita la cantidad de cuotas y el mes de la primera');
  }
  const pr = { id: nuevoId('pr'), personaId, tipo, monto: Math.round(monto), fecha, medio,
    cuotas: tipo === 'prestamo' ? cuotas : null, primeraCuota: tipo === 'prestamo' ? primeraCuota : null, detalle: detalle.trim() };
  db.prestamos.push(pr);
  return pr;
}

export function registrarDevolucion(db, { prestamoId, monto, fecha = db.hoy, medio = 'efectivo' }) {
  const pr = db.prestamos.find((x) => x.id === prestamoId);
  if (!pr || pr.tipo !== 'prestamo') throw new Error('Una ayuda no se devuelve');
  const { saldo } = estadoPrestamo(db, pr);
  if (Math.round(monto) > saldo) throw new Error(`La devolución supera lo que falta del préstamo (faltan $${saldo.toLocaleString('es-AR')})`);
  const d = { id: nuevoId('dv'), prestamoId, monto: Math.round(monto), fecha, medio };
  db.devoluciones.push(d);
  return d;
}

export function posicion(db) {
  const desde = db.apertura.fecha;
  const suma = (arr) => arr.reduce((s, x) => s + x.monto, 0);
  const cobrado = suma(db.pagos.filter((p) => p.estado === 'aprobado' && p.fecha >= desde));
  const depositado = suma(db.movimientos.filter((m) => m.tipo === 'deposito' && m.fecha >= desde));
  const debitado = suma(db.movimientos.filter((m) => m.tipo === 'debito' && m.fecha >= desde));
  const gastos = suma(db.gastos.filter((g) => g.fecha >= desde));
  const prestado = suma((db.prestamos || []).filter((p) => p.fecha >= desde));
  const devuelto = suma((db.devoluciones || []).filter((d) => d.fecha >= desde));
  const ingresos = suma((db.ingresos || []).filter((x) => x.fecha >= desde));
  const prestamosACobrar = (db.prestamos || []).filter((p) => p.tipo === 'prestamo')
    .reduce((s, p) => s + estadoPrestamo(db, p).saldo, 0);
  return {
    cobrado, depositado, gastos, prestado, devuelto, prestamosACobrar, ingresos,
    enPoder: db.apertura.enPoder + cobrado + ingresos - depositado - gastos - prestado + devuelto,
    saldoGT: db.apertura.saldoGT + depositado - debitado,
  };
}

// ---------- Datos de ejemplo (personas inventadas) ----------

const HERMANOS = [
  ['ACOSTA', 'Ramiro', 3], ['AGUIRRE', 'Raúl', 3, { condicion: 'exenta', nota: 'Miembro Libre' }],
  ['BENÍTEZ', 'Hernán', 3], ['CABRERA', 'Luciano', 1], ['DOMÍNGUEZ', 'Martín', 3],
  ['ESPÓSITO', 'Gabriel', 3], ['FARÍAS', 'Nicolás', 1], ['GIMÉNEZ', 'Pablo', 3], ['HERRERA', 'Diego', 2],
  ['IBARRA', 'Sergio', 3], ['JUÁREZ', 'Andrés', 1], ['LEDESMA', 'Marcos', 3, { debe: [9, 10, 11] }],
  ['MOLINA', 'Federico', 3], ['NAVARRO', 'Esteban', 2, { debe: [10, 11] }],
  ['ORTIZ', 'Gustavo', 3, { revision: { monto: 45000, fecha: '2026-11-27', medio: 'transferencia', op: '88412097' } }],
  ['PEREYRA', 'Julián', 1, { debe: [11], yo: true }],
  ['QUIROGA', 'Alejandro', 1, { revision: { monto: 45000, fecha: '2026-11-28', medio: 'billetera', op: '5530712', titular: 'Laura Quiroga' } }],
  ['ROMERO', 'Daniel', 3], ['SUÁREZ', 'Ignacio', 3], ['TORRES', 'Matías', 3, { adelanta: 1 }],
  ['VEGA', 'Leandro', 3], ['VILLALBA', 'Oscar', 3, { estado: 'suspendido', hasta: 8, debe: [7, 8], motivo: 'Inasistencia' }],
  ['ZALAZAR', 'Hugo', 3, { condicion: 'exenta', nota: 'Miembro de Honor' }],
];

function comprobanteDeEjemplo(nombre) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">
<rect width="300" height="400" fill="#eef1f7"/><rect x="30" y="40" width="240" height="320" rx="10" fill="#fff" stroke="#c9d2e3"/>
<rect x="56" y="76" width="120" height="12" rx="6" fill="#c9d2e3"/><rect x="56" y="106" width="188" height="10" rx="5" fill="#e1e6ef"/>
<rect x="56" y="126" width="160" height="10" rx="5" fill="#e1e6ef"/><rect x="56" y="170" width="188" height="44" rx="8" fill="#e1e6ef"/>
<rect x="56" y="236" width="140" height="10" rx="5" fill="#e1e6ef"/><rect x="56" y="256" width="170" height="10" rx="5" fill="#e1e6ef"/>
<text x="150" y="330" font-family="sans-serif" font-size="15" text-anchor="middle" fill="#6b7489">${nombre}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function crearDemo() {
  secuencia = 0;
  const db = { personas: [], cargos: [], pagos: [], imputaciones: [], movimientos: [], gastos: [], prestamos: [], devoluciones: [], ingresos: [],
    ultimoRecibo: 0, apertura: { fecha: '2026-01-01', enPoder: 0, saldoGT: 2300000 }, yo: null,
    valores: VALORES, hoy: HOY, rol: 'tesorero', esAdmin: true, userId: 'demo-tesorero', roles: [], avisos: [], solicitudes: [],
    aranceles: ARANCELES, tieneDerechos: true, tienePrestamos: true, tieneIngresos: true,
    valoresCategoria: VALORES_CATEGORIA, capitacionEspecial: [], tieneCategorias: true,
    ajustes: { diaDesde: 1, diaHasta: 5, billetera: 'Billetera virtual', titular: 'Tesorero de ejemplo',
      alias: 'lux.fideli.demo', cvu: '0000003100099999999999',
      efectivo: 'En tenida, directamente al tesorero. El recibo te aparece igual en la app.', nota: '',
      avisosMail: 'usuarios', tieneAvisos: true, mailTesoreria: 'tesoreria@ejemplo.com', tieneSolicitudes: true } };

  HERMANOS.forEach(([apellido, nombres, grado, op = {}], i) => {
    const id = nuevoId('pe');
    db.personas.push({ id, userId: i % 4 === 1 ? null : `u-${id}`, apellido, nombres, grado, estado: op.estado || 'activo',
      condicion: op.condicion || 'plena', nota: op.nota || '', motivoEstado: op.motivo || '',
      estadoDesde: op.estado ? '2026-09-01' : '' });
    if (op.yo) db.yo = id;
    if (op.condicion === 'exenta') return;
    const ultimo = op.hasta || 11;
    for (let m = 1; m <= ultimo; m++) {
      db.cargos.push({ id: nuevoId('cg'), personaId: id, periodo: per(m), concepto: 'capita', capitas: 1, creado: per(m) });
      if ((op.debe || []).includes(m) || (op.revision && m === 11)) continue;
      const f = `${per(m)}-${String(3 + (i % 9)).padStart(2, '0')}`;
      const pago = informarPago(db, { personaId: id, monto: valorCapita(db, f), fecha: f,
        medio: i % 3 ? 'transferencia' : 'billetera', nroOperacion: String(4100000 + i * 97 + m) });
      aprobar(db, pago.id);
    }
    if (op.adelanta) {
      const pago = informarPago(db, { personaId: id, monto: 45000 * op.adelanta, fecha: '2026-11-20', medio: 'transferencia' });
      aprobar(db, pago.id);
    }
    if (op.revision) {
      const r = op.revision;
      informarPago(db, { personaId: id, monto: r.monto, fecha: r.fecha, medio: r.medio, nroOperacion: r.op,
        titular: r.titular, comprobante: comprobanteDeEjemplo(`comprobante-${apellido.toLowerCase()}.jpg`) });
    }
  });

  // Candidato con la iniciación a mitad de pago: 10 cápitas congeladas a $40.000
  const cand = nuevoId('pe');
  db.personas.push({ id: cand, apellido: 'CORREA', nombres: 'Bruno', grado: 0, estado: 'candidato',
    condicion: 'plena', nota: 'Iniciación', motivoEstado: '', estadoDesde: '' });
  db.cargos.push({ id: nuevoId('cg'), personaId: cand, periodo: null, concepto: 'iniciacion', capitas: 10,
    valorCongelado: 40000, creado: '2026-10-15' });
  aprobar(db, informarPago(db, { personaId: cand, monto: 200000, fecha: '2026-10-15', medio: 'efectivo' }).id);

  // Cuenta corriente en la Gran Tesorería: débitos del día 10 y depósitos del 20
  for (let m = 1; m <= 11; m++) {
    const cobrado = db.pagos.filter((p) => p.estado === 'aprobado' && p.fecha.startsWith(per(m)))
      .reduce((s, p) => s + p.monto, 0);
    registrarMovimiento(db, { tipo: 'debito', fecha: `${per(m)}-10`,
      concepto: `Cápita ${m}/2026, C.M.I. y Fondo Inmobiliario`,
      monto: Math.round(20 * valorCapita(db, `${per(m)}-01`) * 0.86) + 26780 });
    registrarMovimiento(db, { tipo: 'deposito', fecha: `${per(m)}-20`, concepto: 'Depósito del tesorero',
      monto: Math.floor(cobrado / 50000) * 50000 });
  }
  db.avisos = []; // los pagos de ejemplo no avisan; quedan dos avisos de muestra
  db.avisos.push({ id: nuevoId('av'), personaId: db.yo, tipo: 'capita_mes', titulo: 'Cápita de noviembre',
    texto: 'Ya corre la cápita de noviembre: $45.000. Se paga del 1 al 5 de noviembre. Tu deuda se cuenta en cápitas: si te atrasás, cada una se paga al valor del día en que la pagues.',
    creado: '2026-11-01T12:00:00Z', mailEstado: 'enviado' });
  db.avisos.push({ id: nuevoId('av'), personaId: db.yo, tipo: 'recordatorio', titulo: 'Cápitas pendientes',
    texto: 'Tenés 1 cápita pendiente: $45.000 al valor de hoy. Si ya pagaste, informá el pago en la app con el comprobante.',
    creado: '2026-11-06T12:00:00Z', mailEstado: 'enviado' });
  registrarGasto(db, { concepto: 'Flores para la tenida de aniversario', monto: 12000, fecha: '2026-06-22' });
  // una solicitud de libre deuda de ejemplo, de un hermano al día
  const alDia = db.personas.find((p) => p.id !== db.yo && p.estado === 'activo' && estadoCuenta(db, p.id).deudaHoy === 0);
  if (alDia) {
    db.solicitudes.push({ id: nuevoId('sl'), personaId: alDia.id, nota: 'Para presentar en la Gran Logia',
      creado: '2026-11-28T14:10:00Z', estado: 'pendiente', atendida: null, mailEstado: 'enviado' });
  }
  registrarGasto(db, { concepto: 'Ágape de fin de año', monto: 35000, fecha: '2026-11-24' });
  registrarIngreso(db, { concepto: 'Donativo para el ágape de fin de año', monto: 20000, fecha: '2026-11-20', deParte: 'Un visitante' });
  // un hermano menor de 25 años: desde diciembre paga la cápita de su categoría
  const juarez = db.personas.find((p) => p.apellido === 'JUÁREZ');
  db.capitacionEspecial.push({ id: nuevoId('ce'), personaId: juarez.id, categoria: 'menor_25', desde: '2026-12', hasta: '2028-03',
    nota: 'Menor de 25 años' });
  // un préstamo de ejemplo en 6 cuotas, con dos devueltas
  const gimenez = db.personas.find((p) => p.apellido === 'GIMÉNEZ');
  const pr = registrarPrestamo(db, { personaId: gimenez.id, tipo: 'prestamo', monto: 300000, fecha: '2026-09-10',
    medio: 'transferencia', cuotas: 6, primeraCuota: '2026-10', detalle: 'Aprobado en tenida del 08/09/2026' });
  registrarDevolucion(db, { prestamoId: pr.id, monto: 50000, fecha: '2026-10-06' });
  registrarDevolucion(db, { prestamoId: pr.id, monto: 50000, fecha: '2026-11-04' });
  registrarGasto(db, { concepto: 'Artículos de librería', monto: 8500, fecha: '2026-11-26' });
  return db;
}

// Contenedor para React: muta la base y avisa a quien la mira
export function crearAlmacen() {
  let db = crearDemo();
  let version = 0;
  const oyentes = new Set();
  const avisar = () => { version++; oyentes.forEach((f) => f()); };
  return {
    get db() { return db; },
    version: () => version,
    suscribir(f) { oyentes.add(f); return () => oyentes.delete(f); },
    hacer(accion, ...args) { const r = accion(db, ...args); avisar(); return r; },
    reiniciar() { db = crearDemo(); avisar(); },
  };
}
