-- Jerarquía de Categorías -> Ítems en Supabase, columnas en businesses/offers, RPCs de Superadmin y semilla inicial.

alter table public.businesses
  add column if not exists category_item_ids uuid[] not null default '{}'::uuid[];

alter table public.offers
  add column if not exists category_id uuid references public.categories(id) on delete set null,
  add column if not exists category_item_id uuid references public.categories(id) on delete set null;

create index if not exists idx_categories_parent_offer_sort
  on public.categories (parent_id, offer_type, sort_order, name);

create index if not exists idx_businesses_category_item_ids
  on public.businesses using gin (category_item_ids);

create index if not exists idx_offers_category_id
  on public.offers (category_id)
  where category_id is not null;

create index if not exists idx_offers_category_item_id
  on public.offers (category_item_id)
  where category_item_id is not null;

create or replace function public.admin_list_categories()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'parentId', c.parent_id,
      'name', c.name,
      'slug', c.slug,
      'offerType', c.offer_type,
      'isActive', c.is_active,
      'sortOrder', c.sort_order,
      'usageCount', (
        (select count(*) from public.businesses b
         where b.category_id = c.id
            or c.id = any(coalesce(b.category_ids, '{}'::uuid[]))
            or c.id = any(coalesce(b.category_item_ids, '{}'::uuid[])))
        +
        (select count(*) from public.offers o
         where o.category_id = c.id
            or o.category_item_id = c.id)
      )
    ) order by c.parent_id nulls first, c.offer_type, c.sort_order, c.name)
    from public.categories c
  ), '[]'::jsonb);
end;
$function$;

drop function if exists public.admin_save_category(uuid, text, text, integer, boolean);
create or replace function public.admin_save_category(
  p_id uuid,
  p_name text,
  p_offer_type text,
  p_sort_order integer,
  p_active boolean,
  p_parent_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  clean_type text := coalesce(nullif(btrim(coalesce(p_offer_type, '')), ''), 'products');
  parent_row record;
  base_slug text;
  final_slug text;
  saved_id uuid;
begin
  perform public.assert_admin();

  if clean_name is null then
    raise exception 'Escribe el nombre.';
  end if;

  if p_parent_id is not null then
    select id, parent_id, offer_type
    into parent_row
    from public.categories
    where id = p_parent_id;

    if parent_row.id is null then
      raise exception 'No encontramos la categoría padre.';
    end if;
    if parent_row.parent_id is not null then
      raise exception 'Solo se permiten dos niveles (Categoría e Ítem).';
    end if;
    if p_id is not null and p_id = p_parent_id then
      raise exception 'Una categoría no puede ser padre de sí misma.';
    end if;
    clean_type := parent_row.offer_type;
  end if;

  if clean_type not in ('products', 'services', 'mixed') then
    raise exception 'El tipo de categoría no es válido.';
  end if;

  base_slug := trim(both '-' from regexp_replace(lower(clean_name), '[^a-z0-9]+', '-', 'g'));
  if base_slug = '' then
    base_slug := 'cat';
  end if;
  final_slug := base_slug || '-' || substr(gen_random_uuid()::text, 1, 8);

  if p_id is null then
    insert into public.categories (parent_id, name, slug, normalized_name, offer_type, sort_order, is_active)
    values (p_parent_id, clean_name, final_slug, lower(clean_name), clean_type, coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into saved_id;
  else
    update public.categories
    set parent_id = p_parent_id,
        name = clean_name,
        normalized_name = lower(clean_name),
        offer_type = clean_type,
        sort_order = coalesce(p_sort_order, sort_order),
        is_active = coalesce(p_active, is_active),
        updated_at = now()
    where id = p_id
    returning id into saved_id;

    if saved_id is not null and p_parent_id is null then
      update public.categories
      set offer_type = clean_type,
          updated_at = now()
      where parent_id = saved_id;
    end if;
  end if;

  if saved_id is null then
    raise exception 'No encontramos la categoría.';
  end if;

  insert into public.activity_log (actor_id, entity, entity_id, action, payload)
  values (
    auth.uid(),
    'categories',
    saved_id,
    'save',
    jsonb_build_object('name', clean_name, 'parentId', p_parent_id, 'offerType', clean_type)
  );

  return jsonb_build_object('id', saved_id);
end;
$function$;

create or replace function public.admin_delete_category(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_target record;
  v_ids uuid[];
  v_usage int := 0;
begin
  perform public.assert_admin();

  select id, name, parent_id into v_target
  from public.categories
  where id = p_id;

  if v_target.id is null then
    raise exception 'No encontramos la categoría o ítem.';
  end if;

  select array_agg(id) into v_ids
  from public.categories
  where id = p_id or parent_id = p_id;

  select
    (select count(*) from public.businesses b
     where b.category_id = any(v_ids)
        or coalesce(b.category_ids, '{}'::uuid[]) && v_ids
        or coalesce(b.category_item_ids, '{}'::uuid[]) && v_ids)
    +
    (select count(*) from public.offers o
     where o.category_id = any(v_ids)
        or o.category_item_id = any(v_ids))
  into v_usage;

  if v_usage > 0 then
    raise exception 'No se puede eliminar porque está asignada a % negocio(s) u oferta(s). Puedes archivarla para ocultarla sin afectar registros existentes.', v_usage;
  end if;

  delete from public.categories where parent_id = p_id;
  delete from public.categories where id = p_id;

  insert into public.activity_log (actor_id, entity, entity_id, action, payload)
  values (auth.uid(), 'categories', p_id, 'delete', jsonb_build_object('name', v_target.name));

  return jsonb_build_object('deleted', true, 'id', p_id);
end;
$function$;

grant execute on function public.admin_list_categories() to authenticated, service_role;
grant execute on function public.admin_save_category(uuid, text, text, integer, boolean, uuid) to authenticated, service_role;
grant execute on function public.admin_delete_category(uuid) to authenticated, service_role;

-- Semilla limpia de Categorías e Ítems (preservando las categorías actualmente en uso por negocios u ofertas)
do $$
declare
  v_used_ids uuid[];
  v_cat_id uuid;
  v_spec record;
  v_item text;
  v_item_order int;
  v_item_slug text;
begin
  select coalesce(array_agg(distinct cid), '{}'::uuid[]) into v_used_ids
  from (
    select category_id as cid from public.businesses where category_id is not null
    union
    select unnest(coalesce(category_ids, '{}'::uuid[])) as cid from public.businesses
    union
    select unnest(coalesce(category_item_ids, '{}'::uuid[])) as cid from public.businesses
    union
    select category_id as cid from public.offers where category_id is not null
    union
    select category_item_id as cid from public.offers where category_item_id is not null
  ) used;

  delete from public.categories
  where not (id = any(v_used_ids));

  for v_spec in
    select * from (values
      -- PRODUCTOS
      ('productos-tecnologia', 'Tecnología', 'products', 10, array['Celulares', 'Televisores', 'Audífonos', 'Portátiles y computadores', 'Tablets', 'Videojuegos y consolas', 'Cámaras y fotografía', 'Accesorios tecnológicos']),
      ('productos-alimentos-bebidas', 'Alimentos y bebidas', 'products', 20, array['Comida rápida', 'Panadería y pastelería', 'Cafetería', 'Frutas y verduras', 'Carnes y pescados', 'Abarrotes y mercado', 'Bebidas y jugos']),
      ('productos-moda-accesorios', 'Moda y accesorios', 'products', 30, array['Ropa para mujer', 'Ropa para hombre', 'Ropa infantil', 'Calzado', 'Bolsos y carteras', 'Relojes y joyería', 'Accesorios de moda']),
      ('productos-hogar-muebles', 'Hogar y muebles', 'products', 40, array['Muebles', 'Electrodomésticos', 'Decoración', 'Cocina y comedor', 'Ferretería y herramientas', 'Iluminación', 'Jardinería']),
      ('productos-salud-belleza', 'Salud y belleza', 'products', 50, array['Maquillaje', 'Cuidado de la piel', 'Perfumería', 'Cuidado capilar', 'Farmacia y bienestar', 'Suplementos y vitaminas']),
      ('productos-deportes', 'Deportes y entretenimiento', 'products', 60, array['Ropa deportiva', 'Equipamiento fitness', 'Bicicletas y movilidad', 'Camping y aire libre', 'Juguetes y juegos']),
      ('productos-mascotas', 'Mascotas', 'products', 70, array['Alimento para mascotas', 'Accesorios para mascotas', 'Higiene y cuidado animal', 'Juguetes para mascotas']),
      ('productos-vehiculos', 'Vehículos y repuestos', 'products', 80, array['Repuestos para carros', 'Repuestos para motos', 'Llantas y baterías', 'Accesorios para vehículos']),
      -- SERVICIOS
      ('servicios-soporte-tecnico', 'Reparación y soporte técnico', 'services', 10, array['Reparación de celulares', 'Reparación de computadores', 'Reparación de televisores', 'Reparación de electrodomésticos', 'Instalación de redes y cámaras']),
      ('servicios-hogar', 'Hogar y mantenimiento', 'services', 20, array['Plomería', 'Electricidad', 'Carpintería', 'Pintura', 'Limpieza y aseo', 'Mudanzas y acarreos', 'Jardinería y poda']),
      ('servicios-belleza', 'Belleza y cuidado personal', 'services', 30, array['Barbería', 'Peluquería y estilismo', 'Manicure y pedicure', 'Spa y masajes', 'Estética facial']),
      ('servicios-salud', 'Salud y bienestar', 'services', 40, array['Medicina general', 'Odontología', 'Psicología', 'Fisioterapia', 'Nutrición', 'Entrenamiento personal']),
      ('servicios-profesionales', 'Servicios profesionales', 'services', 50, array['Abogados y asesoría legal', 'Contabilidad y finanzas', 'Diseño gráfico y web', 'Marketing digital', 'Fotografía y video', 'Traducción']),
      ('servicios-educacion', 'Educación y clases', 'services', 60, array['Clases de idiomas', 'Tutorías escolares', 'Clases de música', 'Cursos de programación', 'Preparación de exámenes']),
      ('servicios-eventos', 'Eventos y gastronomía', 'services', 70, array['Catering y banquetes', 'Organización de eventos', 'Sonido y DJ', 'Decoración de eventos', 'Meseros y logística']),
      ('servicios-vehiculos', 'Vehículos y transporte', 'services', 80, array['Mecánica automotriz', 'Mecánica de motos', 'Lavadero y detailing', 'Grúa y asistencia vial', 'Transporte privado'])
    ) as t(cat_slug, cat_name, cat_type, cat_order, cat_items)
  loop
    insert into public.categories (parent_id, name, slug, normalized_name, offer_type, sort_order, is_active)
    values (null, v_spec.cat_name, v_spec.cat_slug, lower(v_spec.cat_name), v_spec.cat_type, v_spec.cat_order, true)
    on conflict (slug) do update
      set parent_id = null,
          name = excluded.name,
          normalized_name = excluded.normalized_name,
          offer_type = excluded.offer_type,
          sort_order = excluded.sort_order,
          is_active = true,
          updated_at = now()
    returning id into v_cat_id;

    v_item_order := 10;
    foreach v_item in array v_spec.cat_items loop
      v_item_slug := v_spec.cat_slug || '--' || trim(both '-' from regexp_replace(
        translate(lower(v_item), 'áéíóúüñ', 'aeiouun'),
        '[^a-z0-9]+', '-', 'g'
      ));
      insert into public.categories (parent_id, name, slug, normalized_name, offer_type, sort_order, is_active)
      values (v_cat_id, v_item, v_item_slug, lower(v_item), v_spec.cat_type, v_item_order, true)
      on conflict (slug) do update
        set parent_id = excluded.parent_id,
            name = excluded.name,
            normalized_name = excluded.normalized_name,
            offer_type = excluded.offer_type,
            sort_order = excluded.sort_order,
            is_active = true,
            updated_at = now();
      v_item_order := v_item_order + 10;
    end loop;
  end loop;
end $$;
