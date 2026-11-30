-- Comprobantes en un bucket privado (solo existe en Supabase; las pruebas locales lo saltean).
-- Ruta: <id de la persona>/<archivo>. Cada hermano sube y ve los suyos; tesorero y revisor ven todos.
-- No hay reglas de modificar ni borrar: un comprobante subido queda.

insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;

create policy comprobantes_subir on storage.objects for insert to authenticated
  with check (
    bucket_id = 'comprobantes'
    and ((storage.foldername(name))[1] = public.mi_persona()::text or public.es_tesorero())
  );

create policy comprobantes_ver on storage.objects for select to authenticated
  using (
    bucket_id = 'comprobantes'
    and ((storage.foldername(name))[1] = public.mi_persona()::text or public.es_staff())
  );
