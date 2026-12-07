-- Fix calls signaling (invitees, status transitions, unique Agora UIDs, push notifications, timeout)
-- and resolve real contact / group / business names and avatars per viewer.

create index if not exists calls_active_ringing_started_at_idx
  on public.calls (started_at desc)
  where status in ('ringing', 'active');

drop policy if exists calls_update on public.calls;
create policy calls_update
  on public.calls
  for update
  to public
  using (
    started_by = (select auth.uid())
    or public.is_admin()
    or public.is_conversation_member(conversation_id)
  )
  with check (
    started_by = (select auth.uid())
    or public.is_admin()
    or public.is_conversation_member(conversation_id)
  );

create or replace function public.resolve_call_peer_identity(
  p_conversation_id uuid,
  p_viewer_id uuid,
  p_other_user_id uuid default null
)
returns table (
  display_name text,
  avatar_file_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_conv record;
  v_target_user_id uuid := p_other_user_id;
  v_contact_name text;
  v_profile_name text;
  v_profile_avatar uuid;
  v_business_name text;
  v_business_logo uuid;
  v_business_owner uuid;
begin
  select c.kind, c.name, c.image_file_id, c.business_id
    into v_conv
  from public.conversations c
  where c.id = p_conversation_id;

  if not found then
    return query select null::text, null::uuid;
    return;
  end if;

  if v_conv.kind <> 'direct' then
    return query
      select
        coalesce(nullif(btrim(v_conv.name), ''), 'Grupo'),
        v_conv.image_file_id;
    return;
  end if;

  if v_target_user_id is null or v_target_user_id = p_viewer_id then
    select cm.user_id
      into v_target_user_id
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.status = 'active'
      and cm.user_id <> p_viewer_id
    order by cm.joined_at asc, cm.user_id asc
    limit 1;
  end if;

  if v_target_user_id is not null then
    select nullif(btrim(ct.display_name), '')
      into v_contact_name
    from public.contacts ct
    where ct.owner_id = p_viewer_id
      and ct.linked_user_id = v_target_user_id
      and nullif(btrim(ct.display_name), '') is not null
    order by ct.updated_at desc nulls last, ct.created_at desc
    limit 1;

    select
      coalesce(
        nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
        nullif(btrim(p.email), '')
      ),
      p.avatar_file_id
      into v_profile_name, v_profile_avatar
    from public.profiles p
    where p.id = v_target_user_id;
  end if;

  if v_conv.business_id is not null then
    select
      nullif(btrim(b.display_name), ''),
      b.logo_file_id,
      b.owner_id
      into v_business_name, v_business_logo, v_business_owner
    from public.businesses b
    where b.id = v_conv.business_id;

    if v_business_owner is distinct from p_viewer_id and v_business_name is not null then
      return query
        select
          coalesce(v_contact_name, v_business_name, v_profile_name),
          coalesce(v_business_logo, v_profile_avatar);
      return;
    end if;
  end if;

  return query
    select
      coalesce(v_contact_name, v_profile_name, nullif(btrim(v_conv.name), '')),
      coalesce(v_profile_avatar, v_conv.image_file_id);
end;
$function$;

revoke execute on function public.resolve_call_peer_identity(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.expire_stale_ringing_calls()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer := 0;
begin
  update public.calls
     set status = 'missed',
         ended_at = coalesce(ended_at, now()),
         participants = coalesce((
           select jsonb_agg(
             case
               when item->>'status' = 'invited'
                 then jsonb_set(item, '{status}', '"missed"')
               else item
             end
           )
           from jsonb_array_elements(coalesce(participants, '[]'::jsonb)) item
         ), '[]'::jsonb)
   where status = 'ringing'
     and started_at < now() - interval '60 seconds';

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke execute on function public.expire_stale_ringing_calls() from public, anon, authenticated;

create or replace function public.start_call(p_conversation_id uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_caller_id uuid := auth.uid();
  v_id uuid := gen_random_uuid();
  v_kind text := case when p_kind in ('video', 'video_call') then 'video' else 'audio' end;
  v_call_type text := case when p_kind in ('video', 'video_call') then 'video' else 'voice' end;
  v_channel text;
  v_conv_type text;
  v_participants jsonb;
  v_invitees jsonb;
  v_peer record;
  v_invitee record;
  v_caller_for_invitee record;
  v_now timestamptz := now();
begin
  if v_caller_id is null or not public.is_conversation_member(p_conversation_id) then
    raise exception 'No puedes iniciar esta llamada';
  end if;

  -- Expire stale ringing calls in this conversation so they never block a new call.
  update public.calls
     set status = 'missed',
         ended_at = coalesce(ended_at, v_now)
   where conversation_id = p_conversation_id
     and status = 'ringing'
     and started_at < v_now - interval '60 seconds';

  select case when c.kind = 'direct' then 'direct' else 'group' end
    into v_conv_type
  from public.conversations c
  where c.id = p_conversation_id;

  v_conv_type := coalesce(v_conv_type, 'direct');
  v_channel := 'call_' || replace(v_id::text, '-', '');

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', m.user_id,
      'identity_id', m.user_id,
      'status', 'invited',
      'agora_uid', 1 + m.rn
    )
    order by m.rn
  ), '[]'::jsonb)
    into v_invitees
  from (
    select
      cm.user_id,
      row_number() over (order by min(cm.joined_at) asc, cm.user_id asc) as rn
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.status = 'active'
      and cm.user_id <> v_caller_id
    group by cm.user_id
  ) m;

  v_participants := jsonb_build_array(
    jsonb_build_object(
      'user_id', v_caller_id,
      'identity_id', v_caller_id,
      'status', 'joined',
      'agora_uid', 1
    )
  ) || v_invitees;

  insert into public.calls (id, conversation_id, started_by, kind, status, participants, started_at)
  values (
    v_id,
    p_conversation_id,
    v_caller_id,
    v_kind,
    'ringing',
    v_participants,
    v_now
  );

  -- Queue push notification for every invited participant (background / closed app delivery).
  for v_invitee in
    select (elem->>'user_id')::uuid as user_id
    from jsonb_array_elements(v_invitees) elem
  loop
    select * into v_caller_for_invitee
    from public.resolve_call_peer_identity(p_conversation_id, v_invitee.user_id, v_caller_id);

    insert into public.notifications (user_id, title, body, kind, push_status, data)
    values (
      v_invitee.user_id,
      coalesce(v_caller_for_invitee.display_name, 'Llamada de Buddy AI'),
      case when v_call_type = 'video' then 'Videollamada entrante' else 'Llamada entrante' end,
      'call',
      'pending',
      jsonb_build_object(
        'module', 'calls',
        'type', 'incoming_call',
        'call_id', v_id,
        'conversation_id', p_conversation_id,
        'call_type', v_call_type,
        'caller_identity_id', v_caller_id,
        'caller_name', coalesce(v_caller_for_invitee.display_name, 'Buddy AI')
      )
    );
  end loop;

  select * into v_peer
  from public.resolve_call_peer_identity(p_conversation_id, v_caller_id, null);

  return jsonb_build_object(
    'id', v_id,
    'conversation_id', p_conversation_id,
    'call_type', v_call_type,
    'status', 'ringing',
    'agora_channel_name', v_channel,
    'conversation_type', v_conv_type,
    'started_at', v_now,
    'participants', v_participants,
    'display_name', v_peer.display_name,
    'avatar_file_id', v_peer.avatar_file_id
  );
end;
$function$;

create or replace function public.get_call_detail(p_call_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer_id uuid := auth.uid();
  v_call public.calls%rowtype;
  v_participants jsonb;
  v_my_participant jsonb;
  v_conv_type text;
  v_peer record;
  v_caller record;
  v_display_name text;
  v_avatar_file_id uuid;
begin
  if v_viewer_id is null then
    raise exception 'Sesion requerida';
  end if;

  select * into v_call from public.calls where id = p_call_id;
  if v_call.id is null then
    raise exception 'Llamada no encontrada';
  end if;

  if v_call.started_by is distinct from v_viewer_id
     and not public.is_conversation_member(v_call.conversation_id) then
    raise exception 'No puedes ver esta llamada';
  end if;

  v_participants := coalesce(v_call.participants, '[]'::jsonb);

  select item
    into v_my_participant
  from jsonb_array_elements(v_participants) item
  where item->>'user_id' = v_viewer_id::text
     or item->>'identity_id' = v_viewer_id::text
  limit 1;

  select case when c.kind = 'direct' then 'direct' else 'group' end
    into v_conv_type
  from public.conversations c
  where c.id = v_call.conversation_id;
  v_conv_type := coalesce(v_conv_type, 'direct');

  select * into v_peer
  from public.resolve_call_peer_identity(v_call.conversation_id, v_viewer_id, null);

  select * into v_caller
  from public.resolve_call_peer_identity(v_call.conversation_id, v_viewer_id, v_call.started_by);

  if v_call.started_by = v_viewer_id then
    v_display_name := v_peer.display_name;
    v_avatar_file_id := v_peer.avatar_file_id;
  else
    v_display_name := coalesce(v_caller.display_name, v_peer.display_name);
    v_avatar_file_id := coalesce(v_caller.avatar_file_id, v_peer.avatar_file_id);
  end if;

  return jsonb_build_object(
    'call', jsonb_build_object(
      'id', v_call.id,
      'conversation_id', v_call.conversation_id,
      'call_type', case when v_call.kind = 'video' then 'video' else 'voice' end,
      'status', v_call.status,
      'agora_channel_name', 'call_' || replace(v_call.id::text, '-', ''),
      'conversation_type', v_conv_type,
      'started_at', v_call.started_at,
      'ended_at', v_call.ended_at
    ),
    'participant', v_my_participant,
    'participants', v_participants,
    'can_end_call', v_call.started_by = v_viewer_id,
    'can_kick_participants', false,
    'display_name', v_display_name,
    'avatar_file_id', v_avatar_file_id,
    'caller_name', v_caller.display_name,
    'caller_avatar_file_id', v_caller.avatar_file_id
  );
end;
$function$;

create or replace function public.call_action(p_call_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_call public.calls%rowtype;
  v_participants jsonb;
  v_status text;
  v_conv_type text;
  v_existing_uid integer;
  v_max_uid integer;
  v_uid integer;
  v_has_other_joined boolean;
  v_joined_count integer;
  v_invited_count integer;
begin
  if v_actor_id is null then
    raise exception 'Sesion requerida';
  end if;

  select * into v_call from public.calls where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'Llamada no encontrada';
  end if;

  if v_call.started_by is distinct from v_actor_id
     and not public.is_conversation_member(v_call.conversation_id) then
    raise exception 'No puedes modificar esta llamada';
  end if;

  select case when c.kind = 'direct' then 'direct' else 'group' end
    into v_conv_type
  from public.conversations c
  where c.id = v_call.conversation_id;
  v_conv_type := coalesce(v_conv_type, 'direct');

  v_participants := coalesce(v_call.participants, '[]'::jsonb);

  if p_action = 'join' then
    select nullif(item->>'agora_uid', '')::integer
      into v_existing_uid
    from jsonb_array_elements(v_participants) item
    where item->>'user_id' = v_actor_id::text
       or item->>'identity_id' = v_actor_id::text
    limit 1;

    select coalesce(max(nullif(item->>'agora_uid', '')::integer), 1)
      into v_max_uid
    from jsonb_array_elements(v_participants) item;

    if v_actor_id = v_call.started_by then
      v_uid := 1;
    elsif v_existing_uid is not null and v_existing_uid > 1 then
      v_uid := v_existing_uid;
    elsif v_conv_type = 'direct' then
      v_uid := 2;
    else
      v_uid := greatest(v_max_uid + 1, 2);
    end if;

    v_participants := (
      select coalesce(jsonb_agg(item), '[]'::jsonb)
      from jsonb_array_elements(v_participants) item
      where item->>'user_id' is distinct from v_actor_id::text
        and item->>'identity_id' is distinct from v_actor_id::text
    ) || jsonb_build_array(
      jsonb_build_object(
        'user_id', v_actor_id,
        'identity_id', v_actor_id,
        'status', 'joined',
        'agora_uid', v_uid
      )
    );

    select exists (
      select 1
      from jsonb_array_elements(v_participants) item
      where item->>'user_id' is distinct from v_call.started_by::text
        and item->>'status' = 'joined'
    ) into v_has_other_joined;

    if v_call.status = 'ringing' then
      v_status := case when v_has_other_joined then 'active' else 'ringing' end;
    else
      v_status := v_call.status;
    end if;

  elsif p_action = 'leave' then
    v_participants := (
      select coalesce(jsonb_agg(
        case
          when item->>'user_id' = v_actor_id::text or item->>'identity_id' = v_actor_id::text
            then jsonb_set(item, '{status}', '"left"')
          else item
        end
      ), '[]'::jsonb)
      from jsonb_array_elements(v_participants) item
    );

    select count(*) filter (where item->>'status' = 'joined'),
           count(*) filter (where item->>'status' = 'invited')
      into v_joined_count, v_invited_count
    from jsonb_array_elements(v_participants) item;

    if v_conv_type = 'direct' or v_joined_count = 0 or (v_joined_count <= 1 and v_invited_count = 0) then
      v_status := 'ended';
    else
      v_status := v_call.status;
    end if;

  elsif p_action = 'decline' then
    v_participants := (
      select coalesce(jsonb_agg(
        case
          when item->>'user_id' = v_actor_id::text or item->>'identity_id' = v_actor_id::text
            then jsonb_set(item, '{status}', '"declined"')
          else item
        end
      ), '[]'::jsonb)
      from jsonb_array_elements(v_participants) item
    );

    select count(*) filter (where item->>'user_id' is distinct from v_call.started_by::text and item->>'status' = 'joined'),
           count(*) filter (where item->>'status' = 'invited')
      into v_joined_count, v_invited_count
    from jsonb_array_elements(v_participants) item;

    if v_conv_type = 'direct' or (v_joined_count = 0 and v_invited_count = 0) then
      v_status := 'declined';
    else
      v_status := v_call.status;
    end if;

  elsif p_action = 'miss' then
    select exists (
      select 1
      from jsonb_array_elements(v_participants) item
      where item->>'user_id' is distinct from v_call.started_by::text
        and item->>'status' = 'joined'
    ) into v_has_other_joined;

    if v_call.status = 'ringing' and not v_has_other_joined then
      v_participants := (
        select coalesce(jsonb_agg(
          case
            when item->>'status' = 'invited'
              then jsonb_set(item, '{status}', '"missed"')
            else item
          end
        ), '[]'::jsonb)
        from jsonb_array_elements(v_participants) item
      );
      v_status := 'missed';
    else
      v_status := v_call.status;
    end if;

  elsif p_action = 'end' then
    v_status := 'ended';

  elsif p_action = 'cancel' then
    v_status := 'cancelled';

  else
    v_status := v_call.status;
  end if;

  update public.calls
     set participants = v_participants,
         status = v_status,
         ended_at = case
           when v_status in ('ended', 'declined', 'cancelled', 'missed')
             then coalesce(ended_at, now())
           else ended_at
         end
   where id = p_call_id;

  return public.get_call_detail(p_call_id);
end;
$function$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'expire-stale-ringing-calls') then
    perform cron.unschedule('expire-stale-ringing-calls');
  end if;
  perform cron.schedule(
    'expire-stale-ringing-calls',
    '* * * * *',
    'select public.expire_stale_ringing_calls();'
  );
end $$;
