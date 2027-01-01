// Una sola puerta para las pantallas: en modo demo usa datos inventados en memoria;
// en modo real lee Supabase y, después de cada acción, vuelve a leer.
import { useSyncExternalStore } from 'react';
import { CONFIG } from './config.js';
import * as demo from './demo.js';

const estado = { modo: CONFIG.modo, fase: 'cargando', error: '', db: null, version: 0 };
const oyentes = new Set();
const avisar = () => { estado.version++; oyentes.forEach((f) => f()); };
let real = null;
let iniciado = false;

async function recargar() {
  try {
    const db = await real.cargar();
    estado.db = db;
    estado.fase = db ? 'listo' : 'sin-sesion';
    estado.error = '';
  } catch (e) {
    estado.fase = 'error';
    estado.error = e.message;
  }
  avisar();
}

export async function iniciar() {
  if (iniciado) return;
  iniciado = true;
  if (estado.modo === 'demo') {
    estado.db = demo.crearDemo();
    estado.fase = 'listo';
    avisar();
    return;
  }
  real = await import('./real.js');
  real.cliente.auth.onAuthStateChange((evento) => {
    if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT'].includes(evento)) setTimeout(recargar, 0);
  });
}

const DEMO = {
  informarPago: (a) => demo.informarPago(estado.db, a),
  aprobar: (id) => demo.aprobar(estado.db, id),
  rechazar: (id, motivo) => demo.rechazar(estado.db, id, motivo),
  cobrarEfectivo: (personaId, monto) => demo.cobrarEfectivo(estado.db, personaId, monto),
  cambiarEstado: (personaId, e, motivo, desde) => demo.cambiarEstado(estado.db, personaId, e, motivo, desde),
  generarCapitas: (periodo) => demo.generarCapitas(estado.db, periodo),
  iniciar: (personaId) => demo.iniciar(estado.db, personaId),
  darRol: (userId, rol) => demo.darRol(estado.db, userId, rol),
  guardarAjustes: (a) => demo.guardarAjustes(estado.db, a),
  guardarValor: (a) => demo.guardarValor(estado.db, a),
  solicitarLibreDeuda: (a) => demo.solicitarLibreDeuda(estado.db, a),
  anularPago: (id, motivo) => demo.anularPago(estado.db, id, motivo),
  registrarCargo: (a) => demo.registrarCargo(estado.db, a),
  registrarPrestamo: (a) => demo.registrarPrestamo(estado.db, a),
  registrarIngreso: (a) => demo.registrarIngreso(estado.db, a),
  registrarCategoria: (a) => demo.registrarCategoria(estado.db, a),
  anularCategoria: (id, motivo) => demo.anularCategoria(estado.db, id, motivo),
  corregirAsiento: (a) => demo.corregirAsiento(estado.db, a),
  registrarDevolucion: (a) => demo.registrarDevolucion(estado.db, a),
  atenderSolicitud: (id) => demo.atenderSolicitud(estado.db, id),
  quitarRol: (userId, rol) => demo.quitarRol(estado.db, userId, rol),
  registrarMovimiento: (a) => demo.registrarMovimiento(estado.db, a),
  registrarGasto: (a) => demo.registrarGasto(estado.db, a),
};

// Devuelve el pago ya actualizado (con su número de recibo) cuando la acción toca un pago
export async function hacer(nombre, ...args) {
  if (estado.modo === 'demo') {
    const r = DEMO[nombre](...args);
    avisar();
    return r;
  }
  const r = await real.acciones[nombre](...args);
  await recargar();
  return (r?.id && estado.db?.pagos.find((p) => p.id === r.id)) || r;
}

export function reiniciarDemo() {
  estado.db = demo.crearDemo();
  avisar();
}

export const pedirLink = (email) => real.pedirLink(email);
export const verificarCodigo = (email, codigo) => real.verificarCodigo(email, codigo);
export const salir = () => real.salir();
export const reintentar = () => recargar();

const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };

export function useApp() {
  useSyncExternalStore(suscribir, () => estado.version);
  return estado;
}

export function useBase() {
  return useApp().db;
}
