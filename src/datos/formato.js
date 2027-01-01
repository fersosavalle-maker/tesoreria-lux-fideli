// Formatos en castellano rioplatense: pesos sin centavos, fechas dd/mm/aaaa, montos en letras.

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function pesos(n) {
  const v = Math.round(Number(n) || 0);
  const s = '$' + Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 0 });
  return v < 0 ? '−' + s : s;
}

export function fecha(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function periodoLargo(periodo) {
  const [a, m] = periodo.split('-');
  return `${MESES[Number(m) - 1]} de ${a}`;
}

export function capitas(n) {
  const r = Math.round(n * 100) / 100;
  const txt = Number.isInteger(r) ? String(r) : r.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  return `${txt} ${r === 1 ? 'cápita' : 'cápitas'}`;
}

const UNIDADES = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez',
  'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos',
  'setecientos', 'ochocientos', 'novecientos'];

function hastaMil(n) {
  if (n === 0) return '';
  if (n === 100) return 'cien';
  const resto = n % 100;
  let dec;
  if (resto < 30) dec = UNIDADES[resto];
  else dec = DECENAS[Math.floor(resto / 10)] + (resto % 10 ? ' y ' + UNIDADES[resto % 10] : '');
  return [CENTENAS[Math.floor(n / 100)], dec].filter(Boolean).join(' ');
}

const apocope = (s) => s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

// 45000 → "cuarenta y cinco mil"; 1250000 → "un millón doscientos cincuenta mil"
export function enLetras(numero) {
  const n = Math.round(Math.abs(numero));
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1e6);
  const miles = Math.floor((n % 1e6) / 1000);
  const resto = n % 1000;
  const partes = [];
  if (millones) partes.push(millones === 1 ? 'un millón' : apocope(hastaMil(millones)) + ' millones');
  if (miles) partes.push(miles === 1 ? 'mil' : apocope(hastaMil(miles)) + ' mil');
  if (resto) partes.push(hastaMil(resto));
  return partes.join(' ');
}

export const GRADOS = ['Candidato', 'Aprendiz', 'Compañero', 'Maestro'];
export const MEDIOS = { billetera: 'Billetera', transferencia: 'Transferencia', efectivo: 'Efectivo', traspaso: 'Tesorero anterior' };

export const unir = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs.at(-1));

// Nombre de un cargo que no es cápita mensual
export function etiquetaCargo(c) {
  return { iniciacion: 'Derecho de iniciación', aumento_salario: 'Derecho de aumento de salario',
    exaltacion: 'Derecho de exaltación', saldo_inicial: 'Saldo inicial' }[c.concepto] || c.detalle || 'Otro concepto';
}

// Concepto del recibo: qué cubrió el pago, según sus imputaciones
export function conceptoDePago(db, pago) {
  const imps = db.imputaciones.filter((i) => i.pagoId === pago.id);
  const partes = [];
  const periodos = imps.map((i) => db.cargos.find((c) => c.id === i.cargoId)).filter((c) => c?.periodo);
  if (periodos.length) {
    const anios = [...new Set(periodos.map((c) => c.periodo.slice(0, 4)))];
    const nombres = periodos.map((c) => MESES[Number(c.periodo.slice(5)) - 1]);
    partes.push(`${periodos.length === 1 ? 'cápita' : 'cápitas'} de ${unir(nombres)} de ${anios.join(' y ')}`);
  }
  for (const i of imps) {
    const c = db.cargos.find((x) => x.id === i.cargoId);
    if (!c || c.periodo) continue;
    const nombre = etiquetaCargo(c);
    const minuscula = nombre.charAt(0).toLowerCase() + nombre.slice(1);
    if (['iniciacion', 'aumento_salario', 'exaltacion'].includes(c.concepto) && c.capitas > 1) {
      partes.push(`${minuscula} (${Math.round(i.capitas * 100) / 100} de ${c.capitas} cápitas a ${pesos(c.valorCongelado)})`);
    } else {
      const total = Math.round(c.capitas * (c.valorCongelado || 0));
      partes.push(i.monto < total ? `${nombre} (${pesos(i.monto)} de ${pesos(total)})` : nombre);
    }
  }
  const aplicado = imps.reduce((s, i) => s + i.monto, 0);
  if (pago.monto - aplicado > 0) partes.push(`${pesos(pago.monto - aplicado)} a cuenta de cápitas futuras`);
  return unir(partes) || 'pago a cuenta';
}

// Categorías de capitación (la normal y las diferenciales de la Gran Logia)
export const CATEGORIAS = { normal: 'Cápita normal', menor_25: 'Menor de 25 años', estudios_superiores: 'Estudios superiores',
  social: 'Cápita social' };
