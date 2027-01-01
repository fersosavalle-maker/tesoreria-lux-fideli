-- Cápita social: otra categoría de capitación diferencial (la logia la aprueba a pedido del hermano).
-- Como las demás, tiene sus propios valores, que carga el tesorero cuando la Gran Logia cambia los de la logia.

alter table public.valores_capita drop constraint valores_capita_categoria_check;
alter table public.valores_capita add constraint valores_capita_categoria_check
  check (categoria in ('normal', 'menor_25', 'estudios_superiores', 'social'));

alter table public.capitacion_especial drop constraint capitacion_especial_categoria_check;
alter table public.capitacion_especial add constraint capitacion_especial_categoria_check
  check (categoria in ('menor_25', 'estudios_superiores', 'social'));

create or replace function public.valores_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.monto = old.monto then return null; end if;
  if new.vigente_desde < date_trunc('month', current_date)::date then return null; end if;
  insert into avisos (persona_id, tipo, titulo, texto)
  select id, 'valor_nuevo', case when new.categoria = 'normal' then 'Nuevo valor de la cápita' else 'Nuevo valor de tu cápita' end,
    format('Desde %s de %s la cápita%s pasa a %s.', nombre_mes(new.vigente_desde),
      extract(year from new.vigente_desde)::int,
      case new.categoria when 'menor_25' then ' de menores de 25 años'
                         when 'estudios_superiores' then ' por estudios superiores'
                         when 'social' then ' social' else '' end,
      pesos(new.monto))
  from personas
  where estado = 'activo' and condicion <> 'exenta' and categoria_de(id, new.vigente_desde) = new.categoria;
  return null;
end;
$$;
