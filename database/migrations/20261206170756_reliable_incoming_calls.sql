-- Direct and group call signaling. Keep the existing calls and notification history.
create schema if not exists call_private;
revoke all on schema call_private from public, anon, authenticated;

alter table public.calls add column if not exists connected_at timestamptz;
alter table public.calls add column if not exists answered_at timestamptz;
alter table public.calls add column if not exists ring_expires_at timestamptz;

create table call_private.devices (
  device_id uuid primary key references public.devices(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  token text not null,
  environment text check (environment in ('sandbox', 'production')),
  unique (platform, token)
);

create table call_private.connections (
  call_id uuid not null references public.calls(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null,
  confirmed_at timestamptz,
  heartbeat_at timestamptz,
  last_seen_at timestamptz not null default now(),
  primary key (call_id, user_id)
);

create table call_private.deliveries (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  status text not null default 'sending',
  updated_at timestamptz not null default now(),
  primary key (notification_id, device_id)
);

create or replace function call_private.current_device()
returns uuid language sql stable set search_path = '' as $$
  select d.id from public.devices d
   where d.user_id = (select auth.uid())
     and d.auth_session_id = nullif(auth.jwt()->>'session_id', '')::uuid
     and d.is_active and d.revoked_at is null
     and (d.expires_at is null or d.expires_at > now())
   limit 1
$$;

create or replace function public.register_call_device(
  p_device_id uuid, p_platform text, p_token text, p_environment text default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_device_id is null or p_device_id is distinct from call_private.current_device() then
    raise exception using errcode = '42501', message = 'Dispositivo de llamada no autorizado.';
  end if;
  if p_platform not in ('android', 'ios') or p_platform is null or
     (p_platform = 'ios' and (p_environment is null or p_environment not in ('sandbox', 'production'))) then
    raise exception 'Registro de llamadas inválido.';
  end if;
  if p_token is null then
    delete from call_private.devices where device_id = p_device_id;
    return;
  end if;
  if length(p_token) not between 16 and 512 then
    raise exception 'Token de dispositivo inválido.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_platform || p_token, 0));
  delete from call_private.devices
   where platform = p_platform and token = p_token and device_id <> p_device_id;
  insert into call_private.devices (device_id, platform, token, environment)
    values (p_device_id, p_platform, p_token, p_environment)
    on conflict (device_id) do update
      set platform = excluded.platform, token = excluded.token, environment = excluded.environment;
end
$$;
revoke all on function public.register_call_device(uuid,text,text,text) from public, anon;
grant execute on function public.register_call_device(uuid,text,text,text) to authenticated;

update public.plans
set entitlements = coalesce(entitlements, '{}'::jsonb) || '{"canStartCalls":true}'::jsonb
where not (coalesce(entitlements, '{}'::jsonb) ? 'canStartCalls');

create or replace function call_private.guard_plan_calls()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  previous jsonb := 'true'::jsonb;
  next jsonb;
begin
  if tg_op = 'UPDATE' then
    previous := coalesce(old.entitlements->'canStartCalls', previous);
  end if;
  next := coalesce(new.entitlements->'canStartCalls', previous);
  if jsonb_typeof(next) <> 'boolean' then
    raise exception 'Permitir iniciar llamadas debe ser verdadero o falso.';
  end if;
  if next is distinct from previous and (select auth.uid()) is not null then
    perform public.assert_superadmin();
  end if;
  new.entitlements := coalesce(new.entitlements, '{}'::jsonb) ||
    jsonb_build_object('canStartCalls', next);
  return new;
end
$$;
drop trigger if exists guard_plan_calls on public.plans;
create trigger guard_plan_calls before insert or update of entitlements on public.plans
  for each row execute function call_private.guard_plan_calls();

create or replace function call_private.can_start(p_user_id uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  allowed boolean;
begin
  perform public.expire_lapsed_subscription(p_user_id);
  select (p.entitlements->'canStartCalls') is distinct from 'false'::jsonb into allowed
  from public.plans p
  where p.id = coalesce((
    select s.plan_id from public.subscriptions s
    where s.user_id = p_user_id and s.status = 'active'
    order by s.created_at desc limit 1
  ), 'free');
  return coalesce(allowed, true);
end
$$;

create or replace function call_private.expire_calls(p_conversation_id uuid)
returns integer language plpgsql set search_path = '' as $$
declare
  affected integer;
begin
  update public.calls c
  set status = case when c.status = 'active' and c.connected_at is not null then 'ended' else 'missed' end,
      ended_at = statement_timestamp(),
      participants = coalesce((
        select jsonb_agg(case when item->>'status' = 'invited'
          then jsonb_set(item, '{status}', '"missed"') else item end)
        from jsonb_array_elements(c.participants) item
      ), '[]'::jsonb)
  where (p_conversation_id is null or c.conversation_id = p_conversation_id)
    and (
      (c.status = 'ringing' and
        case when c.answered_at is not null then c.answered_at + interval '25 seconds'
          else coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') end <= now())
      or (c.status = 'active' and (
        (c.started_at <= now() - interval '60 seconds' and not exists (
          select 1 from jsonb_array_elements(c.participants) item
          where coalesce(item->>'user_id', item->>'identity_id') <> c.started_by::text
            and item->>'status' = 'joined'
        ))
        or (c.ring_expires_at is not null
          and exists (select 1 from call_private.connections x where x.call_id = c.id and x.heartbeat_at is not null)
          and not exists (select 1 from call_private.connections x
            where x.call_id = c.id and x.last_seen_at > now() - interval '90 seconds'))
      ))
    );
  get diagnostics affected = row_count;
  return affected;
end
$$;

create or replace function public.expire_stale_ringing_calls()
returns integer language sql security definer set search_path = '' as $$
  select call_private.expire_calls(null)
$$;
revoke all on function public.expire_stale_ringing_calls() from public, anon, authenticated;

-- A call has a single authoritative start/transition path.
revoke insert, update, delete on public.calls from public, anon, authenticated;

create or replace function call_private.kick_dispatch()
returns void language plpgsql set search_path = '' as $$
declare
  endpoint text;
  secret text;
begin
  select decrypted_secret into endpoint from vault.decrypted_secrets where name = 'call_push_dispatch_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'call_push_dispatch_secret' limit 1;
  if endpoint is not null and secret is not null then
    perform net.http_post(
      url := endpoint, body := '{"calls_only":true}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-dispatch-secret', secret),
      timeout_milliseconds := 5000
    );
  end if;
end
$$;

create or replace function call_private.dispatch_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform call_private.kick_dispatch();
  return new;
exception when others then
  -- The durable notification remains available to the scheduled dispatch.
  return new;
end
$$;

create trigger dispatch_call_notification after insert on public.notifications
  for each row when (new.kind = 'call' and new.push_status = 'pending')
  execute function call_private.dispatch_notification();

create or replace function call_private.notify_call_closed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('ended', 'declined', 'cancelled', 'missed')
     or (new.answered_at is not null and old.answered_at is null) then
    insert into public.notifications (user_id, title, body, kind, push_status, read_at, data)
    select n.user_id, n.title, n.body, 'call', 'pending', now(),
      (n.data - 'caller_identity_id' - 'caller_name') || jsonb_build_object('type', 'call_closed')
    from public.notifications n
    where n.kind = 'call' and n.data->>'call_id' = new.id::text
      and n.data->>'type' = 'incoming_call'
      and (new.answered_at is null or new.status not in ('ringing', 'active') or
        n.user_id in (
          select x.user_id from call_private.connections x where x.call_id = new.id
        ));
  end if;
  return new;
end
$$;
create trigger notify_call_closed after update of status, answered_at on public.calls
  for each row when (old.status is distinct from new.status or old.answered_at is distinct from new.answered_at)
  execute function call_private.notify_call_closed();

create or replace function public.start_call(p_conversation_id uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  device uuid := call_private.current_device();
  call_id uuid := gen_random_uuid();
  kind text := case when p_kind in ('video', 'video_call') then 'video' else 'audio' end;
  call_type text := case when kind = 'video' then 'video' else 'voice' end;
  started timestamptz := now();
  expires timestamptz := started + interval '60 seconds';
  invitees jsonb;
  members jsonb;
  participant record;
  peer record;
  chat public.conversations%rowtype;
  existing public.calls%rowtype;
begin
  if actor is null or device is null or not public.is_conversation_member(p_conversation_id) then
    raise exception using errcode = '42501', message = 'No puedes iniciar esta llamada.';
  end if;
  if not call_private.can_start(actor) then
    raise exception using errcode = '42501', message = 'Tu plan activo no permite iniciar llamadas.';
  end if;
  select * into chat from public.conversations where id = p_conversation_id for update;
  perform call_private.expire_calls(p_conversation_id);
  select * into existing from public.calls
    where conversation_id = p_conversation_id and status in ('ringing','active')
    order by started_at desc limit 1;
  if found then
    if existing.started_by = actor and existing.status = 'ringing' and existing.answered_at is null
      and exists (select 1 from call_private.connections x where x.call_id = existing.id
        and x.user_id = actor and x.device_id = device) then
      return public.get_call_detail(existing.id)->'call' || jsonb_build_object(
        'participants', existing.participants, 'ring_expires_at', existing.ring_expires_at
      );
    end if;
    raise exception using errcode = '55000', message = 'Ya existe una llamada vigente en esta conversación.';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object('user_id', user_id, 'identity_id', user_id, 'status', 'invited', 'agora_uid', uid)
    order by uid
  ), '[]'::jsonb) into invitees
  from (
    select cm.user_id, 1 + row_number() over (order by min(cm.joined_at), cm.user_id) as uid
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id and cm.status = 'active' and cm.user_id <> actor
    group by cm.user_id
  ) i;
  if jsonb_array_length(invitees) = 0 then
    raise exception 'No hay otro participante disponible para llamar.';
  end if;
  if chat.kind = 'direct' and chat.business_id is null and exists (
    select 1 from jsonb_array_elements(invitees) item where
      public.is_blocked(actor, (item->>'user_id')::uuid) or
      public.is_blocked((item->>'user_id')::uuid, actor)
  ) then
    raise exception using errcode = '42501', message = 'La comunicación con este contacto no está disponible.';
  end if;
  members := jsonb_build_array(jsonb_build_object(
    'user_id', actor, 'identity_id', actor, 'status', 'joined', 'agora_uid', 1
  )) || invitees;
  insert into public.calls (id, conversation_id, started_by, kind, status, participants, started_at, ring_expires_at)
    values (call_id, p_conversation_id, actor, kind, 'ringing', members, started, expires);
  insert into call_private.connections (call_id, user_id, device_id) values (call_id, actor, device);
  for participant in select (item->>'user_id')::uuid as user_id from jsonb_array_elements(invitees) item loop
    select * into peer from public.resolve_call_peer_identity(p_conversation_id, participant.user_id, actor);
    insert into public.notifications (user_id, title, body, kind, push_status, data)
    values (participant.user_id, coalesce(peer.display_name, 'Buddy AI'),
      case when call_type = 'video' then 'Videollamada entrante' else 'Llamada entrante' end, 'call', 'pending',
      jsonb_build_object('module', 'calls', 'type', 'incoming_call', 'call_id', call_id,
        'conversation_id', p_conversation_id, 'call_type', call_type, 'caller_identity_id', actor,
        'caller_name', coalesce(peer.display_name, 'Buddy AI'), 'ring_expires_at', expires));
  end loop;
  select * into peer from public.resolve_call_peer_identity(p_conversation_id, actor, null);
  return jsonb_build_object('id', call_id, 'conversation_id', p_conversation_id, 'call_type', call_type,
    'status', 'ringing', 'agora_channel_name', 'call_' || replace(call_id::text, '-', ''),
    'conversation_type', case when chat.kind = 'direct' then 'direct' else 'group' end,
    'started_at', started, 'ring_expires_at', expires, 'participants', members,
    'display_name', peer.display_name, 'avatar_file_id', peer.avatar_file_id);
end
$$;
revoke all on function public.start_call(uuid,text) from public, anon;
grant execute on function public.start_call(uuid,text) to authenticated;

create or replace function call_private.act(
  p_call_id uuid, p_action text, p_actor uuid, p_device uuid
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  c public.calls%rowtype;
  mine jsonb;
  conn call_private.connections%rowtype;
  direct boolean;
  next_status text;
  next_participants jsonb;
  connected timestamptz;
  answer_time timestamptz;
  i integer;
begin
  if p_actor is null or p_device is null or not exists (
    select 1 from public.devices d where d.id = p_device and d.user_id = p_actor
      and d.is_active and d.revoked_at is null and (d.expires_at is null or d.expires_at > now())
  ) then
    raise exception using errcode = '42501', message = 'Sesión de llamada no autorizada.';
  end if;
  select * into c from public.calls where id = p_call_id for update;
  if not found then raise exception 'Llamada no encontrada.'; end if;
  select item.elem, (item.ordinality - 1)::integer into mine, i
  from jsonb_array_elements(c.participants) with ordinality item(elem, ordinality)
  where coalesce(item.elem->>'user_id', item.elem->>'identity_id') = p_actor::text limit 1;
  if mine is null or (c.started_by <> p_actor and not exists (
    select 1 from public.conversation_members m where m.conversation_id = c.conversation_id
      and m.user_id = p_actor and m.status = 'active'
  )) then
    raise exception using errcode = '42501', message = 'No puedes acceder a esta llamada.';
  end if;

  select * into conn from call_private.connections x where x.call_id = c.id and x.user_id = p_actor;
  select kind = 'direct' into direct from public.conversations where id = c.conversation_id;
  if p_actor = c.started_by and conn.device_id is null and c.ring_expires_at is null
    and c.status in ('ringing','active') then
    insert into call_private.connections (call_id, user_id, device_id)
      values (c.id, p_actor, p_device) on conflict (call_id,user_id) do nothing;
    conn.device_id := p_device;
  end if;
  next_participants := c.participants;
  next_status := c.status;
  connected := c.connected_at;
  answer_time := c.answered_at;
  if c.status in ('ringing','active') then
    if c.status = 'ringing' and
      (case when c.answered_at is not null then c.answered_at + interval '25 seconds'
      else coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') end) <= now() then
      next_status := 'missed';
    end if;
    if next_status in ('ringing','active') then
      if p_action in ('accept','join') and p_actor <> c.started_by then
        if conn.device_id is not null and conn.device_id <> p_device then
          raise exception 'Ya contestaste esta llamada en otro dispositivo.';
        end if;
        if conn.device_id is null and (mine->>'status' <> 'invited'
          or coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') <= now()) then
          raise exception 'La invitación a esta llamada ya terminó.';
        end if;
        insert into call_private.connections (call_id, user_id, device_id)
          values (c.id, p_actor, p_device) on conflict (call_id,user_id) do nothing;
        conn.device_id := p_device;
        answer_time := coalesce(answer_time, now());
      end if;

      if p_action in ('join','confirm','heartbeat') then
        -- Older clients send "join" both when accepting and after joining Agora.
        if p_action = 'join' and p_actor = c.started_by and conn.device_id is null then
          insert into call_private.connections (call_id, user_id, device_id)
            values (c.id, p_actor, p_device) on conflict (call_id,user_id) do nothing;
          conn.device_id := p_device;
        end if;
        if conn.device_id is distinct from p_device then
          raise exception 'Este dispositivo no tiene reservada la llamada.';
        end if;
        if p_action <> 'heartbeat' then
          update call_private.connections set confirmed_at = coalesce(confirmed_at, now()), last_seen_at = now()
            where call_id = c.id and user_id = p_actor and device_id = p_device;
          next_participants := jsonb_set(next_participants, array[i::text,'status'], '"joined"');
          if exists (select 1 from call_private.connections x
              where x.call_id = c.id and x.user_id <> c.started_by and x.confirmed_at is not null)
            and (p_action = 'join' or exists (select 1 from call_private.connections x
              where x.call_id = c.id and x.user_id = c.started_by and x.confirmed_at is not null)) then
            next_status := 'active';
            connected := coalesce(connected, now());
          end if;
        else
          update call_private.connections set last_seen_at = now(), heartbeat_at = now()
            where call_id = c.id and user_id = p_actor and device_id = p_device;
        end if;
      elsif p_action = 'decline' and mine->>'status' = 'invited' and conn.device_id is null then
        next_participants := jsonb_set(next_participants, array[i::text,'status'], '"declined"');
        if direct or (c.status = 'ringing' and not exists (
          select 1 from jsonb_array_elements(next_participants) item where item->>'status' = 'invited'
        )) then next_status := 'declined'; end if;
      elsif p_action in ('end','leave','cancel','miss') and conn.device_id = p_device then
        if p_action = 'miss' then
          if c.status = 'ringing' and c.answered_at is null then next_status := 'missed'; end if;
        elsif c.status = 'ringing' then
          next_status := 'cancelled';
        elsif direct or (p_actor = c.started_by and p_action = 'end') then
          next_status := 'ended';
        else
          next_participants := jsonb_set(next_participants, array[i::text,'status'], '"left"');
          if (select count(*) from jsonb_array_elements(next_participants) item where item->>'status' = 'joined') <= 1
          then next_status := 'ended'; end if;
        end if;
      elsif p_action not in ('status','accept','token','decline') then
        raise exception using errcode = '42501', message = 'Acción de llamada no autorizada.';
      end if;
    end if;
  end if;
  if next_status = 'missed' and c.status <> 'missed' then
    select coalesce(jsonb_agg(case when item->>'status' = 'invited' then jsonb_set(item, '{status}', '"missed"')
      else item end), '[]'::jsonb) into next_participants from jsonb_array_elements(next_participants) item;
  end if;
  if (next_status, next_participants, answer_time, connected) is distinct from
    (c.status, c.participants, c.answered_at, c.connected_at) then
    update public.calls set status = next_status, participants = next_participants,
      answered_at = answer_time, connected_at = connected,
      ended_at = case when next_status in ('ended','declined','cancelled','missed') then coalesce(ended_at, now()) else ended_at end
    where id = c.id returning * into c;
  end if;
  return jsonb_build_object(
    'call', jsonb_build_object('id', c.id, 'conversation_id', c.conversation_id, 'status', c.status,
      'call_type', case when c.kind = 'video' then 'video' else 'voice' end,
      'agora_channel_name', 'call_' || replace(c.id::text, '-', ''),
      'conversation_type', case when direct then 'direct' else 'group' end,
      'started_at', c.started_at, 'ended_at', c.ended_at, 'ring_expires_at',
      coalesce(c.ring_expires_at, c.started_at + interval '60 seconds'), 'answered_at', c.answered_at),
    'participant', c.participants->i, 'participants', c.participants,
    'can_end_call', c.started_by = p_actor, 'can_kick_participants', false,
    'device_can_connect', conn.device_id = p_device and c.status in ('ringing','active'),
    'can_answer', conn.device_id is null and p_actor <> c.started_by and mine->>'status' = 'invited'
      and c.status in ('ringing','active') and coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') > now()
  );
end
$$;

create or replace function public.call_action(p_call_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  info jsonb;
begin
  info := call_private.act(p_call_id, p_action, auth.uid(), call_private.current_device());
  return public.get_call_detail(p_call_id) || info;
end
$$;
revoke all on function public.call_action(uuid,text) from public, anon;
grant execute on function public.call_action(uuid,text) to authenticated;

create or replace function public.call_device_action(
  p_call_id uuid, p_action text, p_user_id uuid, p_device_id uuid
)
returns jsonb language sql security definer set search_path = '' as $$
  select call_private.act(p_call_id, p_action, p_user_id, p_device_id)
$$;
revoke all on function public.call_device_action(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.call_device_action(uuid,text,uuid,uuid) to service_role;

create or replace function public.find_live_call(p_conversation_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  found_call public.calls%rowtype;
  actor uuid := auth.uid();
begin
  if call_private.current_device() is null then return null; end if;
  select c.* into found_call from public.calls c
  where c.status in ('ringing','active')
    and public.is_conversation_member(c.conversation_id)
    and (
      (p_conversation_id is not null and c.conversation_id = p_conversation_id
        and (c.status = 'active' or
          case when c.answered_at is not null then c.answered_at + interval '25 seconds' > now()
            else coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') > now() end))
      or (p_conversation_id is null and c.started_by <> actor
        and coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') > now()
        and c.participants @> jsonb_build_array(jsonb_build_object('user_id', actor, 'status', 'invited'))
        and not exists (select 1 from call_private.connections x where x.call_id = c.id and x.user_id = actor))
    )
  order by c.started_at desc limit 1;
  if not found then return null; end if;
  return public.get_call_detail(found_call.id) ||
    jsonb_build_object('started_by', found_call.started_by, 'call',
      (public.get_call_detail(found_call.id)->'call') || jsonb_build_object(
        'ring_expires_at', coalesce(found_call.ring_expires_at, found_call.started_at + interval '60 seconds'),
        'answered_at', found_call.answered_at));
end
$$;
revoke all on function public.find_live_call(uuid) from public, anon;
grant execute on function public.find_live_call(uuid) to authenticated;

create or replace function public.call_push_targets(p_notification_id uuid)
returns table (device_id uuid, platform text, token text, environment text)
language sql stable security definer set search_path = '' as $$
  select d.device_id, d.platform, d.token, d.environment
  from public.notifications n join public.devices v on v.user_id = n.user_id
  join call_private.devices d on d.device_id = v.id
  where n.id = p_notification_id and n.kind = 'call' and n.push_status = 'sending'
    and v.is_active and v.revoked_at is null and (v.expires_at is null or v.expires_at > now())
    and (
      (n.data->>'type' = 'call_closed' and d.platform = 'android')
      or (n.data->>'type' = 'incoming_call' and exists (
        select 1 from public.calls c where c.id = (n.data->>'call_id')::uuid
          and c.status in ('ringing','active')
          and coalesce(c.ring_expires_at, c.started_at + interval '60 seconds') > now()
          and c.participants @> jsonb_build_array(jsonb_build_object('user_id', v.user_id, 'status', 'invited'))
          and not exists (select 1 from call_private.connections x where x.call_id = c.id and x.user_id = v.user_id)
      ))
    )
$$;

create or replace function public.claim_call_push_delivery(p_notification_id uuid, p_device_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into call_private.deliveries (notification_id, device_id)
    values (p_notification_id, p_device_id)
    on conflict (notification_id, device_id) do update set status = 'sending', updated_at = now()
      where deliveries.status = 'retry' or
        (deliveries.status = 'sending' and deliveries.updated_at < now() - interval '10 seconds');
  return found;
end
$$;

create or replace function public.finish_call_push_delivery(p_notification_id uuid, p_device_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent','failed','retry','invalid') then raise exception 'Estado inválido'; end if;
  update call_private.deliveries set status = p_status, updated_at = now()
    where notification_id = p_notification_id and device_id = p_device_id;
end
$$;

alter table public.notifications add column if not exists call_push_claimed_at timestamptz;
create index if not exists notifications_call_lookup_idx
  on public.notifications ((data->>'call_id')) where kind = 'call';
create index if not exists notifications_pending_call_push_idx
  on public.notifications (created_at desc)
  where kind = 'call' and push_status in ('pending', 'sending');
create policy hide_internal_call_updates on public.notifications
  as restrictive for select to authenticated
  using (coalesce(data->>'type', '') <> 'call_closed');

create or replace function public.claim_call_push_notifications(p_limit integer default 20)
returns setof public.notifications language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notifications n
    where n.kind = 'call' and (n.push_status = 'pending' or
      (n.push_status = 'sending' and coalesce(n.call_push_claimed_at, n.created_at) < now() - interval '12 seconds'))
    order by n.created_at desc
    limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked
  )
  update public.notifications n set push_status = 'sending', call_push_claimed_at = now()
  from picked where n.id = picked.id returning n.*
$$;

revoke all on function public.call_push_targets(uuid), public.claim_call_push_delivery(uuid,uuid),
  public.finish_call_push_delivery(uuid,uuid,text), public.claim_call_push_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.call_push_targets(uuid), public.claim_call_push_delivery(uuid,uuid),
  public.finish_call_push_delivery(uuid,uuid,text), public.claim_call_push_notifications(integer)
  to service_role;

create or replace function public.record_call_minutes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.started_by is not null and new.connected_at is not null
    and new.ended_at is not null and old.ended_at is null then
    perform public.add_usage(new.started_by, 'callMinutes',
      greatest(1, ceil(extract(epoch from (new.ended_at - new.connected_at)) / 60.0)));
  end if;
  return new;
end
$$;

drop trigger if exists record_call_connection on public.calls;

create or replace function public.summarize_call_push(p_notification_id uuid, p_expired boolean)
returns void language sql security definer set search_path = '' as $$
  update public.notifications n set push_status =
    case
      when not p_expired and coalesce(summary.incomplete, false) then 'pending'
      when coalesce(summary.sent, false) then 'sent'
      when coalesce(summary.failed, false) then 'failed'
      else 'skipped'
    end
  from (
    select bool_or(status in ('retry','sending')) as incomplete,
      bool_or(status = 'sent') as sent, bool_or(status in ('failed','retry')) as failed
    from call_private.deliveries where notification_id = p_notification_id
  ) summary
  where n.id = p_notification_id and n.kind = 'call' and n.push_status = 'sending'
$$;
revoke all on function public.summarize_call_push(uuid,boolean) from public, anon, authenticated;
grant execute on function public.summarize_call_push(uuid,boolean) to service_role;

create or replace function public.claim_pending_push_notifications(p_limit integer default 20)
returns table (id uuid, user_id uuid, title text, body text, kind text, data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set push_status = 'pending'
  from public.notification_campaigns c where n.campaign_id = c.id and n.push_status = 'scheduled'
    and c.scheduled_for <= now();
  update public.notification_campaigns set status = 'sent'
    where status = 'scheduled' and scheduled_for <= now();
  return query with picked as (
    select n.id from public.notifications n where n.push_status = 'pending'
      and n.kind is distinct from 'call'
    order by n.created_at
    limit greatest(1, coalesce(p_limit, 20)) for update skip locked
  )
  update public.notifications n set push_status = 'sending' from picked where n.id = picked.id
  returning n.id, n.user_id, n.title, n.body, n.kind, n.data;
end
$$;
revoke all on function public.claim_pending_push_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_pending_push_notifications(integer) to service_role;

select cron.schedule('push-calls-retry', '5 seconds', $job$
  select call_private.kick_dispatch()
  where exists (
    select 1 from public.notifications
    where kind = 'call' and (push_status = 'pending' or
      (push_status = 'sending' and coalesce(call_push_claimed_at, created_at) < now() - interval '12 seconds'))
  )
$job$);

select cron.schedule('expire-stale-ringing-calls', '* * * * *',
  'select public.expire_stale_ringing_calls()');

create or replace function public.get_call_push_app_id()
returns text language sql stable security definer set search_path = '' as $$
  select pg_catalog.btrim(s.decrypted_secret) from vault.decrypted_secrets s
  where s.name = 'onesignal_app_id'
    and pg_catalog.btrim(s.decrypted_secret) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  limit 1
$$;
revoke all on function public.get_call_push_app_id() from public, anon;
grant execute on function public.get_call_push_app_id() to authenticated;
