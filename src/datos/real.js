// Fuente real: Supabase. Lo que cada uno ve y puede hacer lo deciden las reglas de la base;
// acá solo se leen las tablas, se arma la base local y se mandan las acciones.
import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config.js';
import { armarBase, hoyArgentina } from './armar.js';

export const cliente = createClient(CONFIG.url, CONFIG.clave, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
});

// La base ya tiene capitación diferencial (archivo 19): se sabe al cargar los datos
let tieneCategorias = false;

// Mensajes de la base y de Supabase en castellano
export function traducir(error) {
  const m = error?.message || String(error);
  if (/row-level security|permission denied/i.test(m)) return 'No tenés permiso para hacer eso.';
  if (/Database error saving new user|no está en el padrón/i.test(m))
    return 'Ese mail no figura en el padrón de la logia. Si es un error, hablá con el tesorero.';
  if (/not authorized|Email address .* not authorized/i.test(m))
    return 'Todavía no se pueden mandar mails a esa dirección: falta configurar el correo de la app.';
  if (/expired|invalid.*(token|otp)|token.*invalid/i.test(m)) return 'El código no es válido o ya venció. Pedí uno nuevo.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Se pidieron demasiados links. Esperá unos minutos y probá de nuevo.';
  if (/prestamos_cuotas/i.test(m)) return 'Un préstamo necesita la cantidad de cuotas y el mes de la primera.';
  if (/registrar_cargo/i.test(m) && /find|exist/i.test(m)) return 'Falta actualizar la base: corré el archivo 14 en Supabase.';
  if (/mail_tesoreria_check/i.test(m)) return 'El mail de la tesorería no parece válido.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión con la base. Revisá internet y probá de nuevo.';
  return m;
}

const leer = async (consulta) => {
  const { data, error } = await consulta;
  if (error) throw new Error(traducir(error));
  return data;
};

export async function cargar() {
  const { data: { session } } = await cliente.auth.getSession();
  if (!session) return null;
  const t = (tabla) => leer(cliente.from(tabla).select('*'));
  const [personas, roles, valores, cargos, pagos, imputaciones, recibos, movimientos, gastos, apertura] =
    await Promise.all(['personas', 'roles', 'valores_capita', 'cargos', 'pagos', 'imputaciones', 'recibos',
      'movimientos_gt', 'gastos', 'apertura'].map(t));

  // Comprobantes de pagos pendientes: enlaces privados que vencen en 10 minutos
  const conArchivo = pagos.filter((p) => p.estado === 'pendiente' && p.comprobante);
  if (conArchivo.length) {
    const { data } = await cliente.storage.from('comprobantes').createSignedUrls(conArchivo.map((p) => p.comprobante), 600);
    const urls = new Map((data || []).map((d) => [d.path, d.signedUrl]));
    for (const p of conArchivo) p.comprobante_url = urls.get(p.comprobante) || null;
  }
  // los datos para pagar no frenan la carga si la tabla todavía no existe
  const ajustes = await cliente.from('ajustes').select('*').then((r) => (r.error ? [] : r.data));
  const desde = new Date(Date.now() - 60 * 864e5).toISOString();
  const avisos = await cliente.from('avisos').select('*').gte('creado_en', desde).order('creado_en', { ascending: false })
    .limit(500).then((r) => (r.error ? [] : r.data));
  // Préstamos: solo los ven tesorero y revisor (a un hermano le llegan vacíos). Sin la columna «cuotas», falta el archivo 15.
  const prueba = await cliente.from('prestamos').select('cuotas').limit(1);
  const tienePrestamos = !prueba.error;
  const prestamos = await cliente.from('prestamos').select('*').then((r) => (r.error ? [] : r.data));
  const devoluciones = await cliente.from('devoluciones').select('*').then((r) => (r.error ? [] : r.data));
  // Capitación diferencial (menores de 25, estudios superiores): sin la tabla, falta el archivo 19
  const cap = await cliente.from('capitacion_especial').select('*');
  const capitacion = cap.error ? [] : cap.data;
  tieneCategorias = !cap.error;
  // Otros ingresos (y la corrección de asientos): sin la tabla, falta el archivo 17
  const ing = await cliente.from('ingresos').select('*');
  const ingresos = ing.error ? [] : ing.data;
  const tieneIngresos = !ing.error;
  const aranceles = await cliente.from('aranceles_gl').select('concepto, monto, vigente_desde, vigente_hasta')
    .then((r) => (r.error ? [] : r.data));
  const solicitudes = await cliente.from('solicitudes')
    .select('id, persona_id, tipo, nota, creado_en, estado, atendida_en, mail_estado')
    .order('creado_en', { ascending: false }).limit(300).then((r) => (r.error ? [] : r.data));
  const db = armarBase({ personas, roles, valores, cargos, pagos, imputaciones, recibos, movimientos, gastos, apertura, ajustes,
    avisos, solicitudes, aranceles, prestamos, devoluciones, tienePrestamos, ingresos, tieneIngresos, capitacion, tieneCategorias },
    session.user.id, hoyArgentina());
  db.email = session.user.email;
  return db;
}

const unaFila = async (consulta) => {
  const filas = await leer(consulta);
  if (!filas || filas.length === 0) throw new Error('No tenés permiso para hacer eso.');
  return filas[0];
};

export const acciones = {
  async informarPago({ personaId, monto, fecha, medio, nroOperacion, titular, archivo }) {
    let ruta = null;
    if (archivo) {
      const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      ruta = `${personaId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await cliente.storage.from('comprobantes').upload(ruta, archivo, { contentType: archivo.type, upsert: false });
      if (error) throw new Error(traducir(error));
    }
    return unaFila(cliente.from('pagos').insert({ persona_id: personaId, fecha, monto, medio,
      nro_operacion: nroOperacion || null, titular_tercero: titular || null, comprobante: ruta }).select('id, monto, fecha'));
  },
  async aprobar(pagoId) {
    return unaFila(cliente.from('pagos').update({ estado: 'aprobado' }).eq('id', pagoId).select('id'));
  },
  async rechazar(pagoId, motivo) {
    if (!motivo?.trim()) throw new Error('Rechazar un pago requiere un motivo');
    return unaFila(cliente.from('pagos').update({ estado: 'rechazado', motivo: motivo.trim() }).eq('id', pagoId).select('id'));
  },
  async cobrarEfectivo(personaId, monto) {
    return unaFila(cliente.from('pagos').insert({ persona_id: personaId, fecha: hoyArgentina(), monto,
      medio: 'efectivo', estado: 'aprobado' }).select('id'));
  },
  async cambiarEstado(personaId, estado, motivo, desde = null) {
    return unaFila(cliente.from('personas').update({ estado, motivo_estado: estado === 'activo' ? null : motivo?.trim() || null,
      estado_desde: (estado !== 'activo' && desde) || null })
      .eq('id', personaId).select('id'));
  },
  async iniciar(personaId) {
    const [a, m] = hoyArgentina().split('-').map(Number);
    const siguiente = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`;
    return unaFila(cliente.from('personas').update({ estado: 'activo', grado: 1, inicio_obligacion: siguiente, estado_desde: null })
      .eq('id', personaId).eq('estado', 'candidato').select('id'));
  },
  async darRol(userId, rol) {
    const hoy = hoyArgentina();
    const hoyMismo = await leer(cliente.from('roles').select('user_id').eq('user_id', userId).eq('rol', rol).eq('desde', hoy));
    if (hoyMismo.length) {
      return unaFila(cliente.from('roles').update({ hasta: null }).eq('user_id', userId).eq('rol', rol).eq('desde', hoy).select('user_id'));
    }
    return unaFila(cliente.from('roles').insert({ user_id: userId, rol, desde: hoy }).select('user_id'));
  },
  async quitarRol(userId, rol) {
    const d = new Date(`${hoyArgentina()}T12:00:00`);
    d.setDate(d.getDate() - 1);
    const ayer = d.toISOString().slice(0, 10);
    const hoy = hoyArgentina();
    return unaFila(cliente.from('roles').update({ hasta: ayer }).eq('user_id', userId).eq('rol', rol)
      .or(`hasta.is.null,hasta.gte.${hoy}`).select('user_id'));
  },
  async guardarAjustes(a) {
    return unaFila(cliente.from('ajustes').update({
      dia_desde: a.diaDesde, dia_hasta: a.diaHasta, billetera: a.billetera || null, titular: a.titular || null,
      alias: a.alias || null, cvu: a.cvu || null, efectivo: a.efectivo || null, nota: a.nota || null,
      actualizado_en: new Date().toISOString(), ...(a.tieneAvisos ? { avisos_mail: a.avisosMail } : {}),
      ...(a.tieneSolicitudes ? { mail_tesoreria: a.mailTesoreria?.trim().toLowerCase() || null } : {}),
    }).eq('id', 1).select('id'));
  },
  async registrarCargo({ personaId, concepto, detalle, capitas, valor, cobrado = null, medio = null, fecha = null, nroOperacion = null }) {
    const { data, error } = await cliente.rpc('registrar_cargo', { p_persona: personaId, p_concepto: concepto, p_detalle: detalle,
      p_capitas: capitas, p_valor: valor, p_cobrado: cobrado, p_medio: medio, p_fecha: fecha || hoyArgentina(),
      p_nro_operacion: nroOperacion });
    if (error) throw new Error(traducir(error));
    return data?.[0] || null;
  },
  async registrarPrestamo({ personaId, tipo, monto, fecha, medio, cuotas, primeraCuota, detalle }) {
    return unaFila(cliente.from('prestamos').insert({ beneficiario_persona_id: personaId, tipo, monto, fecha, medio,
      cuotas: tipo === 'prestamo' ? cuotas : null, primera_cuota: tipo === 'prestamo' ? `${primeraCuota}-01` : null,
      detalle: detalle?.trim() || null }).select('id'));
  },
  async registrarDevolucion({ prestamoId, monto, fecha, medio }) {
    return unaFila(cliente.from('devoluciones').insert({ prestamo_id: prestamoId, monto, fecha, medio }).select('id'));
  },
  async registrarCategoria({ personaId, categoria, desde, hasta = null, nota = '' }) {
    return unaFila(cliente.from('capitacion_especial').insert({ persona_id: personaId, categoria, desde: `${desde}-01`,
      hasta: hasta ? `${hasta}-01` : null, nota: nota?.trim() || null }).select('id'));
  },
  async anularCategoria(id, motivo) {
    return unaFila(cliente.from('capitacion_especial').update({ anulado: true, motivo_anulacion: motivo.trim() }).eq('id', id).select('id'));
  },
  async anularPago(id, motivo) {
    return unaFila(cliente.from('pagos').update({ estado: 'anulado', motivo: motivo.trim() }).eq('id', id).select('id'));
  },
  async solicitarLibreDeuda({ personaId, nota }) {
    return unaFila(cliente.from('solicitudes').insert({ persona_id: personaId, nota: nota?.trim() || null }).select('id'));
  },
  async atenderSolicitud(id) {
    return unaFila(cliente.from('solicitudes').update({ estado: 'atendida' }).eq('id', id).select('id'));
  },
  async guardarValor({ periodo, monto, categoria = 'normal' }) {
    if (tieneCategorias) {
      return unaFila(cliente.from('valores_capita').upsert({ vigente_desde: `${periodo}-01`, monto, categoria },
        { onConflict: 'vigente_desde,categoria' }).select('vigente_desde'));
    }
    return unaFila(cliente.from('valores_capita').upsert({ vigente_desde: `${periodo}-01`, monto }, { onConflict: 'vigente_desde' })
      .select('vigente_desde'));
  },
  async generarCapitas(periodo) {
    return leer(cliente.rpc('generar_capitas', { p_periodo: `${periodo}-01` }));
  },
  async registrarMovimiento({ tipo, concepto, monto, fecha }) {
    return unaFila(cliente.from('movimientos_gt').insert({ tipo, concepto, monto, fecha }).select('id'));
  },
  async registrarIngreso({ concepto, monto, fecha, medio, deParte }) {
    return unaFila(cliente.from('ingresos').insert({ concepto: concepto.trim(), monto, fecha, medio,
      de_parte: deParte?.trim() || null }).select('id'));
  },
  async corregirAsiento({ tabla, id, motivo, destino = null, fecha = null, concepto = null, monto = null, medio = null, deParte = null }) {
    const { data, error } = await cliente.rpc('corregir_asiento', { p_tabla: tabla, p_id: id, p_motivo: motivo, p_destino: destino,
      p_fecha: fecha, p_concepto: destino === 'deposito' ? (concepto?.trim() || 'Depósito del tesorero') : concepto, p_monto: monto,
      p_medio: medio, p_de_parte: deParte });
    if (error) throw new Error(traducir(error));
    return data;
  },
  async registrarGasto({ concepto, monto, fecha }) {
    return unaFila(cliente.from('gastos').insert({ concepto, monto, fecha }).select('id'));
  },
};

export async function pedirLink(email) {
  const { error } = await cliente.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true },
  });
  if (error) throw new Error(traducir(error));
}

export async function verificarCodigo(email, codigo) {
  const { error } = await cliente.auth.verifyOtp({
    email: email.trim().toLowerCase(), token: codigo.replace(/\D/g, ''), type: 'email',
  });
  if (error) throw new Error(traducir(error));
}

export async function salir() {
  await cliente.auth.signOut();
}
