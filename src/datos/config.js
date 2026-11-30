// La clave publishable está hecha para ir dentro de la app: lo que cada uno puede ver lo deciden
// las reglas de acceso de la base. La clave secreta nunca va acá.
export const CONFIG = {
  url: import.meta.env.VITE_SUPABASE_URL || 'https://wvsjgypbevllztefdpab.supabase.co',
  clave: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_tJUAZ1k-_3HrzkW2QkKuOw_OSqBv9xb',
  // 'real' usa la base; 'demo' corre con datos inventados (la versión que se comparte para mostrar)
  modo: import.meta.env.VITE_MODO || 'real',
};
