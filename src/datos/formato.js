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
