import { useSyncExternalStore } from 'react';
import { crearAlmacen } from './demo.js';

// Hoy la app corre en modo demostración. Con la clave de Supabase, este archivo elige la fuente real.
export const almacen = crearAlmacen();

export function useBase() {
  useSyncExternalStore(almacen.suscribir, almacen.version);
  return almacen.db;
}
