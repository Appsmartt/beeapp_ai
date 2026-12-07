-- Enforce all active plan entitlements from Superadmin across calls, chat AI auto-reply,
-- smart summaries, transcription minutes, document jobs, commercial stats, promotions and devices.

-- 1. Allow services_free to omit canStartCalls so it never overrides Buddy Free's canStartCalls=false.
create or replace function call_private.guard_plan_calls()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  previous jsonb;
  next jsonb;
begin
  if new.id = 'services_free' then
    if new.entitlements ? 'canStartCalls' and jsonb_typeof(new.entitlements->'canStartCalls') <> 'null' then
      if jsonb_typeof(new.entitlements->'canStartCalls') <> 'boolean' then
        raise exception 'Permitir iniciar llamadas debe ser verdadero o falso.';
      end if;
    else
      new.entitlements := coalesce(new.entitlements, '{}'::jsonb) - 'canStartCalls';
    end if;
    return new;
  end if;

  previous := case when tg_op = 'UPDATE' then coalesce(old.entitlements->'canStartCalls', 'true'::jsonb) else 'true'::jsonb end;
  next := coalesce(new.entitlements->'canStartCalls', previous);
  if jsonb_typeof(next) <> 'boolean' then
    raise exception 'Permitir iniciar llamadas debe ser verdadero o falso.';
  end if;
  if next is distinct from previous and (select auth.uid()) is not null then
    perform public.assert_superadmin();
  end if;
  new.entitlements := coalesce(new.entitlements, '{}'::jsonb) || jsonb_build_object('canStartCalls', next);
  return new;
end
$function$;

update public.plans
set entitlements = entitlements - 'canStartCalls',
    updated_at = now()
where id = 'services_free'
  and entitlements ? 'canStartCalls';

-- 2. Fix merge_plan_entitlements so omitted/null booleans on one plan don't overwrite the other.
create or replace function public.merge_plan_entitlements(p_base jsonb, p_added jsonb)
returns jsonb
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  v_result jsonb := coalesce(p_base, '{}'::jsonb);
  v_right jsonb := coalesce(p_added, '{}'::jsonb);
  v_key text;
  v_left_has boolean;
  v_right_has boolean;
  v_left_val jsonb;
  v_right_val jsonb;
  v_left_num numeric;
  v_right_num numeric;
  v_left_rank int;
  v_right_rank int;
begin
  if v_right = '{}'::jsonb then
    return v_result;
  end if;
  if v_result = '{}'::jsonb then
    return v_right;
  end if;

  foreach v_key in array array[
    'contacts', 'groups', 'groupMembers', 'mailAccounts', 'calendars',
    'filesGb', 'mailStorageGb', 'catalogOffers', 'signatures',
    'documentJobs', 'transcriptionMinutes'
  ]
  loop
    v_left_has := v_result ? v_key;
    v_right_has := v_right ? v_key;
    if v_left_has and v_right_has then
      v_left_val := v_result -> v_key;
      v_right_val := v_right -> v_key;
      if jsonb_typeof(v_left_val) = 'null' or jsonb_typeof(v_right_val) = 'null' then
        v_result := jsonb_set(v_result, array[v_key], 'null'::jsonb, true);
      else
        v_left_num := public.entitlement_number(v_result, v_key);
        v_right_num := public.entitlement_number(v_right, v_key);
        if v_left_num is null or v_right_num is null then
          v_result := jsonb_set(v_result, array[v_key], 'null'::jsonb, true);
        else
          v_result := jsonb_set(v_result, array[v_key], to_jsonb(greatest(v_left_num, v_right_num)), true);
        end if;
      end if;
    elsif v_right_has then
      v_result := jsonb_set(v_result, array[v_key], v_right -> v_key, true);
    end if;
  end loop;

  foreach v_key in array array['callMinutes', 'aiCredits']
  loop
    v_left_has := v_result ? v_key;
    v_right_has := v_right ? v_key;
    if v_left_has and v_right_has then
      v_left_val := v_result -> v_key;
      v_right_val := v_right -> v_key;
      if jsonb_typeof(v_left_val) = 'null' or jsonb_typeof(v_right_val) = 'null' then
        v_result := jsonb_set(v_result, array[v_key], 'null'::jsonb, true);
      else
        v_left_num := public.entitlement_number(v_result, v_key);
        v_right_num := public.entitlement_number(v_right, v_key);
        if v_left_num is null or v_right_num is null then
          v_result := jsonb_set(v_result, array[v_key], 'null'::jsonb, true);
        else
          v_result := jsonb_set(v_result, array[v_key], to_jsonb(v_left_num + v_right_num), true);
        end if;
      end if;
    elsif v_right_has then
      v_result := jsonb_set(v_result, array[v_key], v_right -> v_key, true);
    end if;
  end loop;

  foreach v_key in array array[
    'transcription', 'smartSummaries', 'documentProcessing', 'canStartCalls',
    'chatAutoReplyPersonal', 'chatAutoReplyBusiness', 'commercialProfile',
    'organicSearch', 'commercialStats', 'advancedClientManagement',
    'advancedCommercialTools', 'promotionTools', 'advancedProductivity',
    'greaterCustomization', 'teamManagement', 'centralizedAdmin', 'sla'
  ]
  loop
    v_left_has := (v_result ? v_key) and jsonb_typeof(v_result -> v_key) = 'boolean';
    v_right_has := (v_right ? v_key) and jsonb_typeof(v_right -> v_key) = 'boolean';
    if v_left_has and v_right_has then
      v_result := jsonb_set(
        v_result,
        array[v_key],
        to_jsonb(
          coalesce((v_result ->> v_key)::boolean, false)
          or coalesce((v_right ->> v_key)::boolean, false)
        ),
        true
      );
    elsif v_right_has then
      v_result := jsonb_set(v_result, array[v_key], v_right -> v_key, true);
    elsif v_left_has then
      v_result := jsonb_set(v_result, array[v_key], v_result -> v_key, true);
    end if;
  end loop;

  if (v_result ? 'aiLevel') or (v_right ? 'aiLevel') then
    v_left_rank := case coalesce(v_result ->> 'aiLevel', 'basic')
      when 'custom' then 4 when 'commercial' then 3 when 'expanded' then 2 else 1 end;
    v_right_rank := case coalesce(v_right ->> 'aiLevel', 'basic')
      when 'custom' then 4 when 'commercial' then 3 when 'expanded' then 2 else 1 end;
    if v_right_rank > v_left_rank then
      v_result := jsonb_set(v_result, array['aiLevel'], to_jsonb(v_right ->> 'aiLevel'), true);
    end if;
  end if;

  if (v_result ? 'automations') or (v_right ? 'automations') then
    v_left_rank := case coalesce(v_result ->> 'automations', 'none')
      when 'custom' then 3 when 'advanced' then 2 when 'basic' then 1 else 0 end;
    v_right_rank := case coalesce(v_right ->> 'automations', 'none')
      when 'custom' then 3 when 'advanced' then 2 when 'basic' then 1 else 0 end;
    if v_right_rank > v_left_rank then
      v_result := jsonb_set(v_result, array['automations'], to_jsonb(v_right ->> 'automations'), true);
    end if;
  end if;

  if (v_result ? 'storageAddon') or (v_right ? 'storageAddon') then
    v_left_rank := case lower(coalesce(v_result ->> 'storageAddon', 'false'))
      when 'included' then 2 when 'true' then 1 else 0 end;
    v_right_rank := case lower(coalesce(v_right ->> 'storageAddon', 'false'))
      when 'included' then 2 when 'true' then 1 else 0 end;
    if v_right_rank > v_left_rank then
      v_result := jsonb_set(v_result, array['storageAddon'], v_right -> 'storageAddon', true);
    end if;
  end if;

  if (v_result ? 'extraAiCredits') or (v_right ? 'extraAiCredits') then
    v_left_rank := case lower(coalesce(v_result ->> 'extraAiCredits', 'false'))
      when 'included' then 3 when 'discount' then 2 when 'true' then 1 else 0 end;
    v_right_rank := case lower(coalesce(v_right ->> 'extraAiCredits', 'false'))
      when 'included' then 3 when 'discount' then 2 when 'true' then 1 else 0 end;
    if v_right_rank > v_left_rank then
      v_result := jsonb_set(v_result, array['extraAiCredits'], v_right -> 'extraAiCredits', true);
    end if;
  end if;

  if (v_result ? 'promotedSpaces') or (v_right ? 'promotedSpaces') then
    v_left_rank := case lower(coalesce(v_result ->> 'promotedSpaces', 'false'))
      when 'identified' then 2 when 'true' then 1 else 0 end;
    v_right_rank := case lower(coalesce(v_right ->> 'promotedSpaces', 'false'))
      when 'identified' then 2 when 'true' then 1 else 0 end;
    if v_right_rank > v_left_rank then
      v_result := jsonb_set(v_result, array['promotedSpaces'], v_right -> 'promotedSpaces', true);
    end if;
  end if;

  return v_result;
end;
$function$;

-- 3. Update quota_upgrade_plan to recognize transcriptionMinutes and documentJobs.
create or replace function public.quota_upgrade_plan(p_user_id uuid, p_metric text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  current_entitlements jsonb;
  candidate record;
  current_number numeric;
  candidate_number numeric;
  current_flag text;
  candidate_flag text;
begin
  current_entitlements := public.resolve_user_entitlements(p_user_id);
  current_number := public.entitlement_number(current_entitlements, p_metric);
  current_flag := current_entitlements ->> p_metric;

  for candidate in
    select name, entitlements
    from public.plans
    where is_active
    order by sort_order asc
  loop
    candidate_number := public.entitlement_number(candidate.entitlements, p_metric);
    candidate_flag := candidate.entitlements ->> p_metric;

    if p_metric in (
      'contacts', 'groups', 'groupMembers', 'callMinutes', 'mailAccounts', 'calendars',
      'filesGb', 'mailStorageGb', 'catalogOffers', 'aiCredits',
      'transcriptionMinutes', 'documentJobs'
    ) then
      if (candidate.entitlements ? p_metric)
        and current_number is not null
        and (candidate_number is null or candidate_number > current_number) then
        return candidate.name;
      end if;
    elsif p_metric = 'automations' then
      if coalesce(current_flag, 'none') in ('none', '')
        and coalesce(candidate_flag, 'none') not in ('none', '') then
        return candidate.name;
      end if;
      if current_flag = 'basic' and candidate_flag in ('advanced', 'custom') then
        return candidate.name;
      end if;
    elsif coalesce(current_flag, 'false') in ('false', 'no', '')
      and coalesce(candidate_flag, 'false') not in ('false', 'no', '') then
      return candidate.name;
    end if;
  end loop;

  return 'Business / Enterprise';
end;
$function$;

-- 4. Enforce canStartCalls inside enforce_call_quota (covers start_call and direct inserts).
create or replace function public.enforce_call_quota()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_entitlements jsonb;
  cap numeric;
  used numeric;
begin
  if new.started_by is null then
    return new;
  end if;

  v_entitlements := public.resolve_user_entitlements(new.started_by);
  if coalesce((v_entitlements->>'canStartCalls')::boolean, true) is not true then
    raise exception 'Tu plan actual no permite iniciar llamadas. Necesitas el plan %.', public.quota_upgrade_plan(new.started_by, 'canStartCalls');
  end if;

  cap := public.entitlement_number(v_entitlements, 'callMinutes');
  if cap is null then
    return new;
  end if;
  used := public.meter_used(new.started_by, 'callMinutes');
  if used >= cap then
    raise exception 'Límite: minutos de llamadas (%). Necesitas el plan %.', cap::int, public.quota_upgrade_plan(new.started_by, 'callMinutes');
  end if;
  return new;
end;
$function$;

create or replace function call_private.can_start(p_user_id uuid)
returns boolean
language plpgsql
set search_path to ''
as $function$
declare
  v_entitlements jsonb;
begin
  if p_user_id is null then
    return false;
  end if;
  v_entitlements := public.resolve_user_entitlements(p_user_id);
  return coalesce((v_entitlements->>'canStartCalls')::boolean, true);
end
$function$;

-- 5. Simplify opt-in for business chat AI auto-reply (1 switch is enough, no double AND).
create or replace function public.get_conversation_ai_auto_reply(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_conv public.conversations;
  v_member public.conversation_members;
  v_settings public.assistant_settings;
  v_biz_ai public.business_ai_settings;
  v_entitlements jsonb;
  v_scope text;
  v_entitled boolean := false;
  v_global_enabled boolean := false;
  v_business_enabled boolean := false;
  v_effective boolean := false;
  v_paused_until timestamptz := null;
  v_pause_minutes integer := 30;
begin
  if v_uid is null or not public.has_active_device() then
    raise exception 'No autorizado.';
  end if;

  select * into v_conv from public.conversations where id = p_conversation_id;
  if not found or v_conv.kind not in ('direct', 'business') then
    return jsonb_build_object(
      'conversation_id', p_conversation_id,
      'supported', false,
      'scope', null,
      'entitled', false,
      'global_enabled', false,
      'business_enabled', false,
      'conversation_override', null,
      'effective_enabled', false,
      'paused_until', null,
      'pause_minutes', 30
    );
  end if;

  if v_conv.kind = 'business' then
    select m.*
    into v_member
    from public.conversation_members m
    join public.businesses b on b.id = m.business_id
    where m.conversation_id = p_conversation_id
      and m.user_id = v_uid
      and m.business_id = v_conv.business_id
      and m.status = 'active'
      and b.owner_id = v_uid
    limit 1;

    if not found then
      return jsonb_build_object(
        'conversation_id', p_conversation_id,
        'supported', false,
        'scope', 'business',
        'entitled', false,
        'global_enabled', false,
        'business_enabled', false,
        'conversation_override', null,
        'effective_enabled', false,
        'paused_until', null,
        'pause_minutes', 30
      );
    end if;
    v_scope := 'business';
  else
    select *
    into v_member
    from public.conversation_members
    where conversation_id = p_conversation_id
      and user_id = v_uid
      and business_id is null
      and status = 'active'
    limit 1;

    if not found then
      raise exception 'No perteneces a esta conversación.';
    end if;
    v_scope := 'personal';
  end if;

  v_entitlements := public.resolve_user_entitlements(v_uid);
  select * into v_settings from public.assistant_settings where user_id = v_uid;
  v_pause_minutes := coalesce(v_settings.auto_reply_pause_minutes, 30);

  if v_scope = 'business' then
    v_entitled := coalesce((v_entitlements->>'chatAutoReplyBusiness')::boolean, false);
    v_global_enabled := coalesce(v_settings.auto_reply_business_enabled, false);
    select * into v_biz_ai from public.business_ai_settings where business_id = v_conv.business_id;
    v_business_enabled := coalesce(v_biz_ai.enabled, false);
    v_effective := v_entitled
      and coalesce(
        v_member.ai_auto_reply_enabled,
        v_business_enabled or (v_biz_ai.enabled is null and v_global_enabled)
      );
  else
    v_entitled := coalesce((v_entitlements->>'chatAutoReplyPersonal')::boolean, false);
    v_global_enabled := coalesce(v_settings.auto_reply_personal_enabled, false);
    v_business_enabled := false;
    v_effective := v_entitled
      and coalesce(v_member.ai_auto_reply_enabled, v_global_enabled);
  end if;

  if v_member.ai_paused_until is not null and v_member.ai_paused_until > now() then
    v_paused_until := v_member.ai_paused_until;
  end if;

  return jsonb_build_object(
    'conversation_id', p_conversation_id,
    'supported', true,
    'scope', v_scope,
    'business_id', v_member.business_id,
    'entitled', v_entitled,
    'global_enabled', v_global_enabled,
    'business_enabled', v_business_enabled,
    'conversation_override', v_member.ai_auto_reply_enabled,
    'effective_enabled', v_effective,
    'paused_until', v_paused_until,
    'pause_minutes', v_pause_minutes
  );
end;
$function$;

create or replace function public.handle_message_chat_ai_auto_reply()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_conv record;
  v_pause_mins integer;
  v_target_user uuid;
  v_target_business uuid;
  v_scope text;
  v_member record;
  v_settings record;
  v_biz_ai record;
  v_entitlements jsonb;
  v_entitled boolean := false;
  v_should_reply boolean := false;
  v_recent_ai_count integer := 0;
  v_job_id uuid;
  v_ticket uuid;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  -- Paso A: si un humano responde manualmente, pausar su IA temporalmente en este chat
  if new.ai_generated is not true and new.sender_id is not null then
    select coalesce(auto_reply_pause_minutes, 30)
    into v_pause_mins
    from public.assistant_settings
    where user_id = new.sender_id;

    v_pause_mins := coalesce(v_pause_mins, 30);

    update public.conversation_members
    set ai_paused_until = now() + make_interval(mins => v_pause_mins)
    where conversation_id = new.conversation_id
      and user_id = new.sender_id
      and business_id is not distinct from new.sender_business_id
      and status = 'active';
  end if;

  -- Paso B: protección anti-bucle y filtro de mensajes elegibles
  if new.ai_generated is true
    or new.kind is distinct from 'text'
    or btrim(coalesce(new.body, '')) = '' then
    return new;
  end if;

  select id, kind, business_id
  into v_conv
  from public.conversations
  where id = new.conversation_id;

  if not found or v_conv.kind not in ('direct', 'business') then
    return new;
  end if;

  if v_conv.kind = 'business' then
    if new.sender_business_id is not null or v_conv.business_id is null then
      return new;
    end if;

    select b.owner_id, b.id
    into v_target_user, v_target_business
    from public.businesses b
    where b.id = v_conv.business_id
      and b.archived_at is null
      and b.suspended_at is null
      and b.owner_id is distinct from new.sender_id;

    if v_target_user is null then
      return new;
    end if;

    select m.ai_auto_reply_enabled, m.ai_paused_until
    into v_member
    from public.conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id = v_target_user
      and m.business_id = v_target_business
      and m.status = 'active'
    limit 1;

    if not found then
      return new;
    end if;

    v_scope := 'business';
  else
    select m.user_id, m.ai_auto_reply_enabled, m.ai_paused_until
    into v_member
    from public.conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id is distinct from new.sender_id
      and m.business_id is null
      and m.status = 'active'
    limit 1;

    if not found or v_member.user_id is null then
      return new;
    end if;

    v_target_user := v_member.user_id;
    v_target_business := null;
    v_scope := 'personal';
  end if;

  if v_member.ai_paused_until is not null and v_member.ai_paused_until > now() then
    return new;
  end if;

  v_entitlements := public.resolve_user_entitlements(v_target_user);

  select auto_reply_personal_enabled, auto_reply_business_enabled
  into v_settings
  from public.assistant_settings
  where user_id = v_target_user;

  if v_scope = 'business' then
    v_entitled := coalesce((v_entitlements->>'chatAutoReplyBusiness')::boolean, false);
    select enabled into v_biz_ai from public.business_ai_settings where business_id = v_target_business;
    v_should_reply := v_entitled
      and coalesce(
        v_member.ai_auto_reply_enabled,
        coalesce(v_biz_ai.enabled, false)
        or (v_biz_ai.enabled is null and coalesce(v_settings.auto_reply_business_enabled, false))
      );
  else
    v_entitled := coalesce((v_entitlements->>'chatAutoReplyPersonal')::boolean, false);
    v_should_reply := v_entitled
      and coalesce(v_member.ai_auto_reply_enabled, coalesce(v_settings.auto_reply_personal_enabled, false));
  end if;

  if not v_should_reply then
    return new;
  end if;

  select count(*)::int
  into v_recent_ai_count
  from public.messages m
  where m.conversation_id = new.conversation_id
    and m.ai_generated = true
    and m.created_at >= now() - interval '2 minutes';

  if v_recent_ai_count >= 5 then
    return new;
  end if;

  insert into public.chat_ai_reply_jobs (
    conversation_id,
    trigger_message_id,
    target_user_id,
    target_business_id,
    scope
  ) values (
    new.conversation_id,
    new.id,
    v_target_user,
    v_target_business,
    v_scope
  )
  on conflict (trigger_message_id, target_user_id) do nothing
  returning id, dispatch_ticket into v_job_id, v_ticket;

  if v_job_id is not null then
    perform public.dispatch_chat_ai_reply_job(v_job_id, v_ticket);
  end if;

  return new;
end;
$function$;

-- 6. Separate smartSummaries from transcription, and enforce transcriptionMinutes & documentJobs.
drop function if exists public.consume_ai_credits(text, integer, text);
create or replace function public.consume_ai_credits(
  p_feature text,
  p_amount integer default 1,
  p_tool text default ''::text,
  p_metric_units integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  entitlements jsonb;
  level text;
  cap numeric;
  used numeric;
  metric_cap numeric;
  metric_used numeric;
  cost integer := greatest(coalesce(p_amount, 0), 0);
  units integer := greatest(coalesce(p_metric_units, 1), 1);
begin
  if uid is null then
    raise exception 'No autorizado.';
  end if;

  entitlements := public.resolve_user_entitlements(uid);
  level := coalesce(entitlements->>'automations', 'none');

  if p_feature = 'transcription' then
    if coalesce((entitlements->>'transcription')::boolean, false) is not true then
      raise exception 'Límite: transcripción de audio/llamadas. Necesitas el plan %.', public.quota_upgrade_plan(uid, 'transcription');
    end if;
    metric_cap := public.entitlement_number(entitlements, 'transcriptionMinutes');
    metric_used := public.meter_used(uid, 'transcriptionMinutes');
    if metric_cap is not null and metric_used + units > metric_cap then
      raise exception 'Límite: minutos de transcripción (% de %). Necesitas el plan %.', metric_used::int, metric_cap::int, public.quota_upgrade_plan(uid, 'transcriptionMinutes');
    end if;
  end if;

  if p_feature in ('smart_summary', 'summary') then
    if coalesce((entitlements->>'smartSummaries')::boolean, false) is not true then
      raise exception 'Límite: resúmenes inteligentes. Necesitas el plan %.', public.quota_upgrade_plan(uid, 'smartSummaries');
    end if;
  end if;

  if p_feature = 'documents' then
    if coalesce((entitlements->>'documentProcessing')::boolean, false) is not true then
      raise exception 'Límite: procesamiento de documentos. Necesitas el plan %.', public.quota_upgrade_plan(uid, 'documentProcessing');
    end if;
    metric_cap := public.entitlement_number(entitlements, 'documentJobs');
    metric_used := public.meter_used(uid, 'documentJobs');
    if metric_cap is not null and metric_used + units > metric_cap then
      raise exception 'Límite: trabajos de documentos (% de %). Necesitas el plan %.', metric_used::int, metric_cap::int, public.quota_upgrade_plan(uid, 'documentJobs');
    end if;
  end if;

  if p_feature = 'automation' then
    if level in ('none', '') then
      raise exception 'Límite: automatizaciones de IA. Necesitas el plan %.', public.quota_upgrade_plan(uid, 'automations');
    end if;
    if level = 'basic' and p_tool not in (
      'send_email', 'send_chat_message', 'create_note', 'append_note',
      'create_event', 'update_event', 'cancel_event'
    ) then
      raise exception 'Límite: automatizaciones avanzadas. Necesitas el plan %.', public.quota_upgrade_plan(uid, 'automations');
    end if;
  end if;

  cap := public.entitlement_number(entitlements, 'aiCredits');
  used := public.meter_used(uid, 'aiCredits');
  if cap is not null and used + cost > cap then
    raise exception 'Límite: créditos de IA (% de %). Necesitas el plan %.', used::int, cap::int, public.quota_upgrade_plan(uid, 'aiCredits');
  end if;

  if cost > 0 then
    perform public.add_usage(uid, 'aiCredits', cost);
  end if;
  if p_feature = 'transcription' then
    perform public.add_usage(uid, 'transcriptionMinutes', units);
  elsif p_feature = 'documents' then
    perform public.add_usage(uid, 'documentJobs', units);
  end if;

  return jsonb_build_object('ok', true, 'used', used + cost, 'limit', cap);
end;
$function$;

-- 7. Enforce commercialStats in get_business_sales_metrics.
create or replace function public.get_business_sales_metrics(
  p_business_id uuid,
  p_grain text,
  p_anchor date default null::date
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_owner uuid;
  v_tz text;
  v_entitlements jsonb;
  v_grain text := lower(btrim(coalesce(p_grain, '')));
  v_anchor date;
  v_start date;
  v_end date;
  v_label text;
  v_currency text := 'COP';
  v_sales_count integer := 0;
  v_amount bigint := 0;
  v_buckets jsonb := '[]'::jsonb;
  v_top jsonb := '[]'::jsonb;
  v_months text[] := array[
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  v_short text[] := array[
    'ene', 'feb', 'mar', 'abr', 'may', 'jun',
    'jul', 'ago', 'sep', 'oct', 'nov', 'dic'
  ];
begin
  if v_user is null or not public.has_active_device() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if v_grain not in ('day', 'week', 'month') then
    raise exception 'El periodo debe ser día, semana o mes.' using errcode = '22023';
  end if;

  select
    owner_id,
    coalesce(nullif(btrim(timezone), ''), 'America/Bogota')
  into v_owner, v_tz
  from public.businesses
  where id = p_business_id;

  if v_owner is null then
    raise exception 'No encontramos el negocio' using errcode = 'P0002';
  end if;

  if v_owner <> v_user and not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if not public.is_admin() then
    v_entitlements := public.resolve_user_entitlements(v_owner);
    if coalesce((v_entitlements->>'commercialStats')::boolean, false) is not true then
      raise exception 'Límite: estadísticas comerciales. Necesitas el plan %.', public.quota_upgrade_plan(v_owner, 'commercialStats');
    end if;
  end if;

  begin
    perform now() at time zone v_tz;
  exception
    when others then
      v_tz := 'America/Bogota';
  end;

  v_anchor := coalesce(p_anchor, (now() at time zone v_tz)::date);

  if v_grain = 'day' then
    v_start := v_anchor;
    v_end := v_anchor;
    v_label := extract(day from v_start)::integer::text
      || ' de ' || v_months[extract(month from v_start)::integer]
      || ' de ' || extract(year from v_start)::integer::text;
  elsif v_grain = 'week' then
    v_start := date_trunc('week', v_anchor::timestamp)::date;
    v_end := v_start + 6;
    if extract(month from v_start) = extract(month from v_end)
      and extract(year from v_start) = extract(year from v_end) then
      v_label := extract(day from v_start)::integer::text
        || '–' || extract(day from v_end)::integer::text
        || ' ' || v_short[extract(month from v_start)::integer]
        || ' ' || extract(year from v_start)::integer::text;
    else
      v_label := extract(day from v_start)::integer::text
        || ' ' || v_short[extract(month from v_start)::integer]
        || ' – ' || extract(day from v_end)::integer::text
        || ' ' || v_short[extract(month from v_end)::integer]
        || ' ' || extract(year from v_end)::integer::text;
    end if;
  else
    v_start := date_trunc('month', v_anchor::timestamp)::date;
    v_end := (v_start + interval '1 month' - interval '1 day')::date;
    v_label := v_months[extract(month from v_start)::integer]
      || ' ' || extract(year from v_start)::integer::text;
  end if;

  select grouped.currency_code
  into v_currency
  from (
    select
      coalesce(nullif(btrim(o.currency_code), ''), 'COP') as currency_code,
      count(*) as sales_count
    from public.orders as o
    where o.business_id = p_business_id
      and o.status = 'completed'
      and (public.order_sale_at(o.history, o.updated_at) at time zone v_tz)::date
        between v_start and v_end
    group by 1
    order by sales_count desc, currency_code
    limit 1
  ) as grouped;

  if v_currency is null or btrim(v_currency) = '' then
    v_currency := 'COP';
  end if;

  select
    count(*)::integer,
    coalesce(sum(o.total_amount), 0)::bigint
  into v_sales_count, v_amount
  from public.orders as o
  where o.business_id = p_business_id
    and o.status = 'completed'
    and coalesce(nullif(btrim(o.currency_code), ''), 'COP') = v_currency
    and (public.order_sale_at(o.history, o.updated_at) at time zone v_tz)::date
      between v_start and v_end;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'date', to_char(day_row.sale_day, 'YYYY-MM-DD'),
      'sales_count', coalesce(day_sales.sales_count, 0),
      'amount', coalesce(day_sales.amount, 0)
    )
    order by day_row.sale_day
  ), '[]'::jsonb)
  into v_buckets
  from generate_series(v_start, v_end, interval '1 day') as day_row(sale_day)
  left join (
    select
      (public.order_sale_at(o.history, o.updated_at) at time zone v_tz)::date as sale_day,
      count(*)::integer as sales_count,
      coalesce(sum(o.total_amount), 0)::bigint as amount
    from public.orders as o
    where o.business_id = p_business_id
      and o.status = 'completed'
      and coalesce(nullif(btrim(o.currency_code), ''), 'COP') = v_currency
      and (public.order_sale_at(o.history, o.updated_at) at time zone v_tz)::date
        between v_start and v_end
    group by 1
  ) as day_sales
    on day_sales.sale_day = day_row.sale_day::date;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', ranked.offer_id,
      'title', ranked.title,
      'offer_kind', ranked.offer_kind,
      'units', ranked.units,
      'amount', ranked.amount
    )
    order by ranked.units desc, ranked.amount desc, ranked.title
  ), '[]'::jsonb)
  into v_top
  from (
    select
      max(nullif(btrim(coalesce(
        item->>'commercial_offer_id',
        item->>'offer_id'
      )), '')) as offer_id,
      max(coalesce(nullif(btrim(item->>'title'), ''), 'Oferta')) as title,
      max(coalesce(nullif(btrim(item->>'offer_kind'), ''), 'product')) as offer_kind,
      sum(
        case
          when coalesce(item->>'quantity', '') ~ '^[0-9]+(\.[0-9]+)?$'
            then (item->>'quantity')::numeric
          else 1
        end
      ) as units,
      round(sum(
        case
          when coalesce(item->>'line_total_amount', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
            then (item->>'line_total_amount')::numeric
          else 0
        end
      ))::bigint as amount
    from public.orders as o
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(coalesce(o.items, '[]'::jsonb)) = 'array'
          then coalesce(o.items, '[]'::jsonb)
        else '[]'::jsonb
      end
    ) as item
    where o.business_id = p_business_id
      and o.status = 'completed'
      and coalesce(nullif(btrim(o.currency_code), ''), 'COP') = v_currency
      and (public.order_sale_at(o.history, o.updated_at) at time zone v_tz)::date
        between v_start and v_end
    group by coalesce(
      nullif(btrim(item->>'commercial_offer_id'), ''),
      nullif(btrim(item->>'offer_id'), ''),
      'title:' || lower(coalesce(nullif(btrim(item->>'title'), ''), 'oferta'))
    )
    order by units desc, amount desc, title
    limit 50
  ) as ranked;

  return jsonb_build_object(
    'period', jsonb_build_object(
      'grain', v_grain,
      'anchor', to_char(v_anchor, 'YYYY-MM-DD'),
      'start', to_char(v_start, 'YYYY-MM-DD'),
      'end', to_char(v_end, 'YYYY-MM-DD'),
      'timezone', v_tz,
      'label', v_label
    ),
    'totals', jsonb_build_object(
      'sales_count', v_sales_count,
      'amount', v_amount,
      'currency_code', v_currency
    ),
    'buckets', v_buckets,
    'top_offers', v_top
  );
end;
$function$;

-- 8. Enforce promotionTools for promotional discounts on offers, alongside promotedSpaces.
create or replace function public.enforce_promoted_offer()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  owner uuid;
  entitlements jsonb;
  allowed text;
  check_promoted boolean := false;
  check_discount boolean := false;
begin
  if public.is_admin() then
    return new;
  end if;

  if coalesce(new.is_promoted, false) is true
     and (tg_op = 'INSERT' or coalesce(old.is_promoted, false) is not true) then
    check_promoted := true;
  end if;

  if coalesce(new.discount_percent, 0) > 0
     and (tg_op = 'INSERT' or coalesce(new.discount_percent, 0) is distinct from coalesce(old.discount_percent, 0)) then
    check_discount := true;
  end if;

  if not check_promoted and not check_discount then
    return new;
  end if;

  select b.owner_id into owner from public.businesses b where b.id = new.business_id;
  if owner is null then
    return new;
  end if;

  entitlements := public.resolve_user_entitlements(owner);

  if check_promoted then
    allowed := entitlements->>'promotedSpaces';
    if allowed is null or allowed in ('false', 'no') then
      raise exception 'Límite: espacios promocionados. Necesitas el plan %.', public.quota_upgrade_plan(owner, 'promotedSpaces');
    end if;
  end if;

  if check_discount then
    if coalesce((entitlements->>'promotionTools')::boolean, false) is not true then
      raise exception 'Límite: herramientas de promoción y descuentos. Necesitas el plan %.', public.quota_upgrade_plan(owner, 'promotionTools');
    end if;
  end if;

  return new;
end;
$function$;

-- 9. Enforce plan device_limit inside register_device_session.
create or replace function public.register_device_session(
  p_device_name text,
  p_platform text default 'android'::text,
  p_device_type text default 'MOBILE'::text,
  p_user_agent text default null::text
)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'extensions', 'auth'
as $function$
declare
  v_user uuid := auth.uid();
  v_session uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_type text := upper(coalesce(nullif(p_device_type, ''), 'MOBILE'));
  v_hash text;
  v_id uuid;
  v_revoked timestamptz;
  v_device_limit integer;
  rec record;
begin
  if v_user is null or v_session is null then
    raise exception 'Sesión no válida';
  end if;
  if v_type not in ('WEB', 'MOBILE', 'DESKTOP') then
    v_type := 'MOBILE';
  end if;

  select revoked_at
  into v_revoked
  from public.devices
  where user_id = v_user
    and auth_session_id = v_session
  limit 1;

  if found and v_revoked is not null then
    raise exception 'Esta sesión fue cerrada';
  end if;

  if v_type <> 'WEB' then
    for rec in
      select id, auth_session_id
      from public.devices
      where user_id = v_user
        and device_type = v_type
        and is_active
        and auth_session_id is distinct from v_session
    loop
      update public.devices
      set is_active = false,
          revoked_at = now()
      where id = rec.id;

      perform public.revoke_auth_session(rec.auth_session_id);
    end loop;
  end if;

  v_hash := encode(extensions.digest(v_session::text || v_user::text, 'sha256'), 'hex');

  insert into public.devices (
    user_id, device_name, device_type, platform, user_agent,
    session_token_hash, auth_session_id, is_active, last_seen_at, expires_at
  ) values (
    v_user,
    coalesce(nullif(p_device_name, ''), 'Buddy AI'),
    v_type,
    coalesce(nullif(p_platform, ''), 'android'),
    p_user_agent,
    v_hash,
    v_session,
    true,
    now(),
    now() + case when v_type = 'WEB' then interval '10 years' else interval '30 days' end
  )
  on conflict (user_id, auth_session_id) where auth_session_id is not null
  do update set
    is_active = true,
    revoked_at = null,
    last_seen_at = now(),
    expires_at = now() + case when v_type = 'WEB' then interval '10 years' else interval '30 days' end,
    device_name = excluded.device_name,
    platform = excluded.platform,
    user_agent = excluded.user_agent
  where public.devices.revoked_at is null
  returning id into v_id;

  if v_id is null then
    raise exception 'Esta sesión fue cerrada';
  end if;

  -- Enforce effective plan device_limit by revoking oldest excess active sessions.
  select greatest(
    coalesce((
      select max(p.device_limit)
      from public.subscriptions s
      join public.plans p on p.id = s.plan_id
      where s.user_id = v_user
        and s.status = 'active'
        and (s.current_period_end is null or s.current_period_end > now())
    ), 0),
    coalesce((select p.device_limit from public.plans p where p.id = 'free'), 3),
    1
  ) into v_device_limit;

  for rec in
    select id, auth_session_id
    from (
      select
        d.id,
        d.auth_session_id,
        row_number() over (
          order by
            case when d.id = v_id then 0 else 1 end asc,
            d.last_seen_at desc nulls last,
            d.created_at desc
        ) as rn
      from public.devices d
      where d.user_id = v_user
        and d.is_active
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
    ) ranked
    where ranked.rn > v_device_limit
  loop
    update public.devices
    set is_active = false,
        revoked_at = now()
    where id = rec.id;

    if rec.auth_session_id is not null then
      perform public.revoke_auth_session(rec.auth_session_id);
    end if;
  end loop;

  return v_id;
end;
$function$;

-- 10. Expose transcriptionMinutes, documentJobs and deviceLimit in get_my_subscription_for.
create or replace function public.get_my_subscription_for(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_primary_sub public.subscriptions;
  v_primary_plan public.plans;
  v_personal_sub public.subscriptions;
  v_personal_plan public.plans;
  v_commercial_sub public.subscriptions;
  v_commercial_plan public.plans;
  v_enterprise_sub public.subscriptions;
  v_enterprise_plan public.plans;
  v_entitlements jsonb;
  v_overlimits jsonb;
  v_file_bytes bigint;
  v_mail_bytes bigint;
  v_groups_used bigint;
  v_contacts_used bigint;
  v_mail_used bigint;
  v_calendar_used bigint;
  v_catalog_used bigint;
  v_device_limit integer;
  v_active_subs jsonb := '[]'::jsonb;
begin
  if p_user_id is not null
    and auth.role() is distinct from 'service_role'
    and auth.uid() is distinct from p_user_id
    and not public.is_plan_admin() then
    raise exception 'No autorizado.';
  end if;

  if p_user_id is null then
    select * into v_primary_plan from public.plans where id = 'free';
    return jsonb_build_object(
      'subscription', null,
      'plan', to_jsonb(v_primary_plan),
      'entitlements', public.resolve_user_entitlements(null),
      'deviceLimit', coalesce(v_primary_plan.device_limit, 3),
      'usage', '{}'::jsonb,
      'subscriptions', '[]'::jsonb,
      'subscriptionsByCategory', jsonb_build_object('personal', null, 'commercial', null, 'enterprise', null),
      'overLimitResources', '[]'::jsonb,
      'pausedResources', '[]'::jsonb
    );
  end if;

  perform public.expire_lapsed_subscription(p_user_id);
  v_entitlements := public.resolve_user_entitlements(p_user_id);
  v_overlimits := public.get_user_overlimits_summary(p_user_id);

  select * into v_enterprise_sub
  from public.subscriptions
  where user_id = p_user_id and status = 'active' and category = 'enterprise'
  order by created_at desc limit 1;
  if found then
    select * into v_enterprise_plan from public.plans where id = v_enterprise_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_enterprise_sub), 'plan', to_jsonb(v_enterprise_plan));
  end if;

  select * into v_personal_sub
  from public.subscriptions
  where user_id = p_user_id and status = 'active' and category = 'personal'
  order by created_at desc limit 1;
  if found then
    select * into v_personal_plan from public.plans where id = v_personal_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_personal_sub), 'plan', to_jsonb(v_personal_plan));
  else
    select * into v_personal_plan from public.plans where id = 'free';
  end if;

  select * into v_commercial_sub
  from public.subscriptions
  where user_id = p_user_id and status = 'active' and category = 'commercial'
  order by created_at desc limit 1;
  if found then
    select * into v_commercial_plan from public.plans where id = v_commercial_sub.plan_id;
    v_active_subs := v_active_subs || jsonb_build_object('subscription', to_jsonb(v_commercial_sub), 'plan', to_jsonb(v_commercial_plan));
  else
    select * into v_commercial_plan from public.plans where id = 'services_free';
  end if;

  if v_enterprise_sub.id is not null then
    v_primary_sub := v_enterprise_sub;
    v_primary_plan := v_enterprise_plan;
  elsif v_commercial_sub.id is not null and v_commercial_plan.is_default_free = false then
    v_primary_sub := v_commercial_sub;
    v_primary_plan := v_commercial_plan;
  elsif v_personal_sub.id is not null and v_personal_plan.is_default_free = false then
    v_primary_sub := v_personal_sub;
    v_primary_plan := v_personal_plan;
  else
    v_primary_sub := v_personal_sub;
    v_primary_plan := v_personal_plan;
  end if;

  v_device_limit := greatest(
    coalesce(v_enterprise_plan.device_limit, 0),
    coalesce(v_commercial_plan.device_limit, 0),
    coalesce(v_personal_plan.device_limit, 0),
    1
  );

  select count(*) into v_groups_used from public.conversations where owner_id = p_user_id and kind = 'group' and downgrade_paused_at is null;
  select count(*) into v_contacts_used from public.contacts where owner_id = p_user_id and kind = 'contact' and downgrade_paused_at is null;
  select count(*) into v_mail_used from public.integrations where user_id = p_user_id and status in ('active', 'connected') and public.integration_counts_as_mail(capabilities, granted_scopes);
  select count(*) into v_calendar_used from public.integrations where user_id = p_user_id and status in ('active', 'connected') and public.integration_counts_as_calendar(capabilities, granted_scopes);
  select coalesce(sum(size_bytes), 0) into v_file_bytes from public.files where owner_id = p_user_id and kind = 'file' and trashed_at is null;
  select coalesce(sum(public.mail_message_bytes(body, attachments)), 0) into v_mail_bytes from public.mail_messages where user_id = p_user_id;
  select count(*) into v_catalog_used from public.offers o join public.businesses b on b.id = o.business_id where b.owner_id = p_user_id and o.archived_at is null;

  return jsonb_build_object(
    'subscription', to_jsonb(v_primary_sub),
    'plan', to_jsonb(v_primary_plan),
    'entitlements', v_entitlements,
    'deviceLimit', v_device_limit,
    'subscriptions', v_active_subs,
    'subscriptionsByCategory', jsonb_build_object(
      'personal', case when v_personal_sub.id is not null then jsonb_build_object('subscription', to_jsonb(v_personal_sub), 'plan', to_jsonb(v_personal_plan)) else null end,
      'commercial', case when v_commercial_sub.id is not null then jsonb_build_object('subscription', to_jsonb(v_commercial_sub), 'plan', to_jsonb(v_commercial_plan)) else null end,
      'enterprise', case when v_enterprise_sub.id is not null then jsonb_build_object('subscription', to_jsonb(v_enterprise_sub), 'plan', to_jsonb(v_enterprise_plan)) else null end
    ),
    'overLimitResources', v_overlimits -> 'overLimitResources',
    'pausedResources', v_overlimits -> 'pausedResources',
    'usage', jsonb_build_object(
      'contacts', v_contacts_used,
      'groups', v_groups_used,
      'mailAccounts', v_mail_used,
      'calendars', v_calendar_used,
      'filesBytes', v_file_bytes,
      'mailBytes', v_mail_bytes,
      'catalogOffers', v_catalog_used,
      'callMinutes', public.meter_used(p_user_id, 'callMinutes'),
      'aiCredits', public.meter_used(p_user_id, 'aiCredits'),
      'transcriptionMinutes', public.meter_used(p_user_id, 'transcriptionMinutes'),
      'documentJobs', public.meter_used(p_user_id, 'documentJobs')
    )
  );
end;
$function$;
