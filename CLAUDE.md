# Tesorería Lux Fideli N.º 598

Web app instalable (PWA) para la tesorería de la logia: cápitas, derechos, pagos con comprobante,
cuenta corriente con la Gran Tesorería, fondo del taller, préstamos y ayudas.

Especificación completa: https://claude.ai/artifact/CxpZCZpKfVv4cTrmEwykS5

## Stack

- Base, usuarios y archivos: Supabase (Postgres con Row Level Security, Auth, Storage).
- Interfaz: React + Vite como PWA. Publicación en Vercel desde la rama `main`.
- Pruebas de la base: `npm test` (PGlite, Postgres local en WebAssembly; `test/auth_stub.sql` imita `auth` de Supabase).

## Reglas que no se negocian

- **Cada hermano ve solo lo suyo.** Se garantiza en la base (RLS), nunca solo en la pantalla.
  Toda tabla nueva lleva RLS y una prueba que demuestre que un hermano no ve datos de otro.
- **Nada se borra.** No hay permiso de DELETE. Los errores se corrigen anulando con motivo.
- **Un pago no se edita**: solo cambia de estado (pendiente → aprobado/rechazado; aprobado → anulado).
- **Nadie aprueba sus propios pagos.** Los del tesorero los aprueba el revisor.
- **La deuda se mide en cápitas.** La cápita atrasada se cobra al valor vigente al pagar;
  la iniciación queda congelada al valor del mes en que se empieza a pagar.
- **Préstamos y ayudas** los ven solo tesorero y revisor; en exportaciones para el taller van como total, sin nombres.
- La clave secreta de Supabase (`service_role` / `secret`) nunca va en el código ni en el chat.
  La app usa solo la clave pública (`publishable` / `anon`).

## Convenciones

- Interfaz, mensajes de error y nombres de tablas en español rioplatense.
- Montos en pesos sin centavos al mostrar; fechas dd/mm/aaaa.
- Cada cambio de esquema es una migración nueva en `supabase/migrations/`, nunca se edita una ya aplicada.
- Antes de subir: `npm test` en verde.
