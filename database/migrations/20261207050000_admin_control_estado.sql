-- Control de Estado para Superadmin: listar y suspender/habilitar usuarios, negocios, productos y servicios.

create or replace function public.admin_list_businesses_control(
  p_search text default '',
  p_status text default ''
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_status text := lower(btrim(coalesce(p_status, '')));
begin
  perform public.assert_admin();

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'ownerId', b.owner_id,
      'ownerName', coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), p.email, 'Usuario'),
      'ownerEmail', coalesce(p.email, ''),
      'displayName', b.display_name,
      'offerType', b.offer_type,
      'city', coalesce(b.city, ''),
      'publicationStatus', b.publication_status,
      'verificationStatus', b.verification_status,
      'isPublic', b.is_public,
      'isAvailable', b.is_available,
      'suspendedAt', b.suspended_at,
      'suspensionReason', b.suspension_reason,
      'offersCount', (select count(*) from public.offers o where o.business_id = b.id and o.archived_at is null),
      'updatedAt', b.updated_at
    ) order by b.updated_at desc)
    from public.businesses b
    left join public.profiles p on p.id = b.owner_id
    where b.archived_at is null
      and (
        v_search = ''
        or lower(coalesce(b.display_name, '')) like '%' || v_search || '%'
        or lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) like '%' || v_search || '%'
        or lower(coalesce(p.email, '')) like '%' || v_search || '%'
        or lower(coalesce(b.city, '')) like '%' || v_search || '%'
      )
      and (
        v_status = ''
        or (v_status = 'suspended' and b.publication_status = 'suspended')
        or (v_status = 'enabled' and b.publication_status = 'published')
        or (v_status not in ('suspended', 'enabled') and b.publication_status = v_status)
      )
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_list_offers_control(
  p_kind text default '',
  p_search text default '',
  p_status text default ''
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_status text := lower(btrim(coalesce(p_status, '')));
begin
  perform public.assert_admin();

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'businessId', o.business_id,
      'businessName', coalesce(b.display_name, 'Negocio'),
      'ownerName', coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), p.email, 'Usuario'),
      'ownerEmail', coalesce(p.email, ''),
      'offerKind', o.offer_kind,
      'title', o.title,
      'basePriceAmount', o.base_price_amount,
      'currencyCode', coalesce(o.currency_code, 'COP'),
      'status', o.status,
      'isAvailable', o.is_available,
      'suspensionReason', (
        select nullif(btrim(coalesce(l.payload->>'reason', '')), '')
        from public.activity_log l
        where l.entity = 'offers'
          and l.entity_id = o.id
          and l.action = 'visibility'
          and l.payload->>'status' = 'suspended'
        order by l.created_at desc
        limit 1
      ),
      'updatedAt', o.updated_at
    ) order by o.updated_at desc)
    from public.offers o
    join public.businesses b on b.id = o.business_id
    left join public.profiles p on p.id = b.owner_id
    where o.archived_at is null
      and (v_kind = '' or o.offer_kind = v_kind)
      and (
        v_search = ''
        or lower(coalesce(o.title, '')) like '%' || v_search || '%'
        or lower(coalesce(b.display_name, '')) like '%' || v_search || '%'
        or lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) like '%' || v_search || '%'
        or lower(coalesce(p.email, '')) like '%' || v_search || '%'
      )
      and (
        v_status = ''
        or (v_status = 'suspended' and o.status = 'suspended')
        or (v_status = 'enabled' and o.status = 'published')
        or (v_status not in ('suspended', 'enabled') and o.status = v_status)
      )
  ), '[]'::jsonb);
end;
$function$;

drop function if exists public.admin_set_business_publication(uuid, text);
create or replace function public.admin_set_business_publication(
  p_business_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_admin();
  if p_status not in ('published', 'paused', 'archived', 'draft', 'suspended') then
    raise exception 'Estado de publicación no válido.';
  end if;

  update public.businesses
  set publication_status = p_status,
      is_public = case
        when p_status = 'published' then true
        when p_status in ('suspended', 'archived', 'draft', 'paused') then false
        else is_public
      end,
      is_available = case
        when p_status = 'published' then true
        when p_status in ('suspended', 'archived', 'draft', 'paused') then false
        else is_available
      end,
      suspended_at = case
        when p_status = 'suspended' then now()
        when p_status = 'published' then null
        else suspended_at
      end,
      suspension_reason = case
        when p_status = 'suspended' then v_reason
        when p_status = 'published' then null
        else suspension_reason
      end,
      updated_at = now()
  where id = p_business_id;

  if not found then
    raise exception 'No encontramos el negocio.';
  end if;

  insert into public.activity_log (actor_id, entity, entity_id, action, payload)
  values (
    auth.uid(),
    'businesses',
    p_business_id,
    'publication',
    jsonb_build_object('status', p_status, 'reason', v_reason)
  );

  return jsonb_build_object(
    'id', p_business_id,
    'publicationStatus', p_status,
    'suspensionReason', v_reason
  );
end;
$function$;

drop function if exists public.admin_set_offer_visibility(uuid, text);
create or replace function public.admin_set_offer_visibility(
  p_offer_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_admin();
  if p_status not in ('published', 'paused', 'archived', 'suspended') then
    raise exception 'Estado de oferta no válido.';
  end if;

  update public.offers
  set status = p_status,
      is_available = (p_status = 'published'),
      updated_at = now()
  where id = p_offer_id;

  if not found then
    raise exception 'No encontramos la oferta.';
  end if;

  insert into public.activity_log (actor_id, entity, entity_id, action, payload)
  values (
    auth.uid(),
    'offers',
    p_offer_id,
    'visibility',
    jsonb_build_object('status', p_status, 'reason', v_reason)
  );

  return jsonb_build_object(
    'id', p_offer_id,
    'status', p_status,
    'reason', v_reason
  );
end;
$function$;

drop function if exists public.admin_set_user_status(uuid, text, text, text);
create or replace function public.admin_set_user_status(
  p_user_id uuid,
  p_status text default null,
  p_visibility text default null,
  p_verification text default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  next_status text;
  next_visibility text;
  next_verification text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_admin();

  next_status := case p_status
    when 'activo' then 'activo'
    when 'active' then 'activo'
    when 'inactivo' then 'inactivo'
    when 'inactive' then 'inactivo'
    when 'suspendido' then 'suspendido'
    when 'suspended' then 'suspendido'
    when 'bloqueado' then 'bloqueado'
    when 'blocked' then 'bloqueado'
    when 'pendiente' then 'pendiente'
    when 'pending' then 'pendiente'
    else nullif(btrim(coalesce(p_status, '')), '')
  end;

  next_visibility := case p_visibility
    when 'publico' then 'publico'
    when 'public' then 'publico'
    when 'privado' then 'privado'
    when 'private' then 'privado'
    when 'solo_equipo' then 'solo_equipo'
    when 'team' then 'solo_equipo'
    else nullif(btrim(coalesce(p_visibility, '')), '')
  end;

  next_verification := case p_verification
    when 'verificado' then 'verificado'
    when 'verified' then 'verificado'
    when 'rechazado' then 'rechazado'
    when 'rejected' then 'rechazado'
    when 'en_revision' then 'en_revision'
    when 'pendiente' then 'en_revision'
    when 'pending' then 'en_revision'
    when 'no_solicitado' then 'no_solicitado'
    when 'unverified' then 'no_solicitado'
    else nullif(btrim(coalesce(p_verification, '')), '')
  end;

  update public.profiles
  set
    account_status = coalesce(next_status, account_status),
    network_visibility = coalesce(next_visibility, network_visibility),
    verification_status = coalesce(next_verification, verification_status),
    settings = case
      when next_verification is null then settings
      else jsonb_set(
        coalesce(settings, '{}'::jsonb),
        '{verification_request}',
        coalesce(settings->'verification_request', '{}'::jsonb) || jsonb_build_object(
          'status', next_verification,
          'reviewed_at', now()
        ),
        true
      )
    end,
    updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception 'No encontramos al usuario.';
  end if;

  if next_status in ('inactivo', 'suspendido', 'bloqueado') then
    update auth.users set banned_until = 'infinity' where id = p_user_id;
  elsif next_status = 'activo' then
    update auth.users set banned_until = null where id = p_user_id;
  end if;

  if next_status is not null then
    insert into public.activity_log (actor_id, entity, entity_id, action, payload)
    values (
      auth.uid(),
      'profiles',
      p_user_id,
      'account_status',
      jsonb_build_object('status', next_status, 'reason', v_reason)
    );
  end if;

  if next_verification = 'verificado' then
    insert into public.notifications (user_id, title, body, kind, data)
    values (
      p_user_id,
      'Buddy Verify aprobado',
      'Tu cuenta quedó verificada.',
      'profile_verification',
      jsonb_build_object('status', 'verificado')
    );
  elsif next_verification = 'rechazado' then
    insert into public.notifications (user_id, title, body, kind, data)
    values (
      p_user_id,
      'Buddy Verify no aprobado',
      'La verificación de tu cuenta no fue aprobada.',
      'profile_verification',
      jsonb_build_object('status', 'rechazado')
    );
  end if;

  return public.admin_user_json(p_user_id);
end;
$function$;
