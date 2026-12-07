-- Gestión de solicitudes de verificación de cuenta (Buddy Verify) desde el panel de Superadmin.

create or replace function public.admin_list_profile_verifications(
  p_status text default ''
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
begin
  perform public.assert_admin();

  return coalesce((
    select jsonb_agg(item.payload)
    from (
      select jsonb_build_object(
        'user_id', p.id,
        'full_name', coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'Usuario'),
        'email', coalesce(p.email, ''),
        'phone_number', p.phone_number,
        'occupation', p.occupation,
        'verification_status', coalesce(p.verification_status, 'no_solicitado'),
        'note', nullif(btrim(coalesce(p.settings -> 'verification_request' ->> 'note', '')), ''),
        'review_reason', nullif(btrim(coalesce(p.settings -> 'verification_request' ->> 'review_reason', '')), ''),
        'submitted_at', p.settings -> 'verification_request' ->> 'submitted_at',
        'reviewed_at', p.settings -> 'verification_request' ->> 'reviewed_at',
        'documents', coalesce((
          select jsonb_agg(jsonb_build_object(
            'file_id', doc.file_id,
            'name', coalesce(f.name, doc.doc_name, 'Documento'),
            'mime_type', coalesce(f.mime_type, doc.doc_mime),
            'doc_type', doc.doc_type,
            'bucket', f.bucket,
            'path', f.path
          ))
          from (
            select
              elem ->> 'file_id' as file_id,
              elem ->> 'name' as doc_name,
              elem ->> 'mime_type' as doc_mime,
              elem ->> 'doc_type' as doc_type
            from jsonb_array_elements(
              case
                when jsonb_typeof(p.settings -> 'verification_request' -> 'documents') = 'array'
                  then p.settings -> 'verification_request' -> 'documents'
                when nullif(btrim(coalesce(p.settings -> 'verification_request' ->> 'document_file_id', '')), '') is not null
                  then jsonb_build_array(jsonb_build_object(
                    'file_id', p.settings -> 'verification_request' ->> 'document_file_id',
                    'name', 'Documento adjunto',
                    'doc_type', 'Documento'
                  ))
                else '[]'::jsonb
              end
            ) elem
            where nullif(btrim(coalesce(elem ->> 'file_id', '')), '') is not null
          ) doc
          left join public.files f on f.id::text = doc.file_id
        ), '[]'::jsonb)
      ) as payload
      from public.profiles p
      where (
        coalesce(p.verification_status, 'no_solicitado') <> 'no_solicitado'
        or (p.settings -> 'verification_request' ->> 'submitted_at') is not null
      )
        and (v_status is null or coalesce(p.verification_status, 'no_solicitado') = v_status)
      order by coalesce(p.settings -> 'verification_request' ->> 'submitted_at', p.updated_at::text) desc
    ) item
  ), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_review_profile_verification(
  p_user_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_profile public.profiles%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_next_status text;
  v_next_request jsonb;
  v_notif_title text;
  v_notif_body text;
begin
  perform public.assert_admin();

  if p_decision not in ('approve', 'reject', 'revoke') then
    raise exception 'Decisión no válida.';
  end if;

  if p_decision = 'reject' and v_reason is null then
    raise exception 'Escribe un motivo de rechazo para el usuario.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id;

  if v_profile.id is null then
    raise exception 'No encontramos la cuenta del usuario.';
  end if;

  v_next_status := case p_decision
    when 'approve' then 'verificado'
    when 'reject' then 'rechazado'
    else 'no_solicitado'
  end;

  v_next_request := coalesce(v_profile.settings -> 'verification_request', '{}'::jsonb)
    || jsonb_build_object(
      'status', v_next_status,
      'reviewed_at', now(),
      'reviewed_by', auth.uid(),
      'review_reason', case when p_decision = 'approve' then null else v_reason end
    );

  update public.profiles
  set
    verification_status = v_next_status,
    settings = jsonb_set(
      coalesce(settings, '{}'::jsonb),
      '{verification_request}',
      v_next_request,
      true
    ),
    updated_at = now()
  where id = p_user_id;

  if p_decision = 'approve' then
    v_notif_title := 'Buddy Verify aprobado';
    v_notif_body := 'Tu cuenta fue verificada. Ya tienes la insignia azul en toda la app.';
  elsif p_decision = 'reject' then
    v_notif_title := 'Solicitud de Buddy Verify rechazada';
    v_notif_body := 'Tu solicitud no fue aprobada: ' || v_reason;
  else
    v_notif_title := 'Verificación de cuenta revocada';
    v_notif_body := coalesce('Tu insignia de verificación fue revocada: ' || v_reason, 'Tu insignia de verificación fue revocada por el equipo de Buddy.');
  end if;

  insert into public.notifications (user_id, title, body, kind, push_status, data)
  values (
    p_user_id,
    v_notif_title,
    v_notif_body,
    'profile_verification',
    'pending',
    jsonb_build_object(
      'status', v_next_status,
      'decision', p_decision,
      'reason', v_reason
    )
  );

  insert into public.activity_log (actor_id, entity, entity_id, action, payload)
  values (
    auth.uid(),
    'profiles',
    p_user_id,
    'profile_verification_review',
    jsonb_build_object('decision', p_decision, 'status', v_next_status, 'reason', v_reason)
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'verification_status', v_next_status,
    'review_reason', v_reason
  );
end;
$function$;

grant execute on function public.admin_list_profile_verifications(text) to authenticated, service_role;
grant execute on function public.admin_review_profile_verification(uuid, text, text) to authenticated, service_role;
