# Tesorería Lux Fideli N.º 598

## Puesta en marcha de la base (una sola vez)

1. En Supabase, abrir **SQL Editor** y ejecutar, en este orden, el contenido de cada archivo de
   `supabase/migrations/`:
   1. `20261130120000_esquema.sql`
   2. `20261130120100_alta_usuarios.sql`
   3. `20261130120200_storage.sql`
2. Cargar el padrón (se genera desde la planilla de traspaso; script en preparación).
3. Entrar una vez a la app con tu mail para que se cree tu usuario.
4. En **SQL Editor**, darte los roles de tesorero y administrador:

   ```sql
   insert into public.roles (user_id, rol)
   select user_id, r from public.personas, unnest(array['tesorero', 'admin']) as r
   where legajo = 17529;
   ```

5. Hacer lo mismo con el rol `revisor` para quien la logia designe: es quien aprueba los pagos del tesorero.

## Pruebas

```bash
npm install
npm test
```

Verifican, contra un Postgres local, que cada hermano ve solo lo suyo, que nada se borra, que nadie
aprueba sus propios pagos y que las reglas de cobro (cápitas atrasadas, iniciación congelada,
saldo a favor) dan lo que tienen que dar.
