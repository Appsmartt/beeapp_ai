begin;
set local lock_timeout = '2s';

do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  super_user uuid := gen_random_uuid();
  da uuid := gen_random_uuid();
  db uuid := gen_random_uuid();
  db2 uuid := gen_random_uuid();
  dadmin uuid := gen_random_uuid();
  dsuper uuid := gen_random_uuid();
  sa uuid := gen_random_uuid();
  sb uuid := gen_random_uuid();
  sb2 uuid := gen_random_uuid();
  sadmin uuid := gen_random_uuid();
  ssuper uuid := gen_random_uuid();
  chat uuid := gen_random_uuid();
  c uuid;
  replacement uuid;
  result jsonb;
  refused boolean;
begin
  insert into auth.users(id,aud,role,email,created_at,updated_at)
    select u,'authenticated','authenticated',u::text || '@calls-test.invalid',now(),now()
    from unnest(array[a,b,admin,super_user]) u;
  insert into public.profiles(id,first_name,role) values
    (a,'Test A','USER'),(b,'Test B','USER'),(admin,'Test Admin','ADMIN'),(super_user,'Test Super','SUPER_ADMIN') on conflict (id) do update set role=excluded.role;
  insert into public.devices(id,user_id,auth_session_id,session_token_hash,device_type) values
    (da,a,sa,sa::text,'MOBILE'),(db,b,sb,sb::text,'MOBILE'),(db2,b,sb2,sb2::text,'MOBILE'),
    (dadmin,admin,sadmin,sadmin::text,'MOBILE'),(dsuper,super_user,ssuper,ssuper::text,'MOBILE');
  insert into public.conversations(id,kind,owner_id) values (chat,'direct',a);
  insert into public.conversation_members(conversation_id,user_id) values (chat,a),(chat,b);

  perform set_config('request.jwt.claims', jsonb_build_object('sub',a,'session_id',sa)::text, true);
  result := public.start_call(chat,'audio');
  c := (result->>'id')::uuid;
  if result->>'status' <> 'ringing' or not exists (
    select 1 from public.notifications where user_id=b and kind='call' and data->>'call_id'=c::text
  ) then raise exception 'Free call did not queue an invitation'; end if;
  if (public.start_call(chat,'audio')->>'id')::uuid <> c then
    raise exception 'Retry created a second call';
  end if;
  perform public.call_action(c,'confirm');

  perform set_config('request.jwt.claims', jsonb_build_object('sub',b,'session_id',sb)::text, true);
  if (public.find_live_call()->'call'->>'id')::uuid is distinct from c then
    raise exception 'Incoming call not found by recipient';
  end if;
  result := public.call_action(c,'accept');
  if result->'call'->>'status' <> 'ringing' or result->'call'->>'answered_at' is null
    or result->>'device_can_connect' <> 'true' then raise exception 'Accept connected media too early'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',b,'session_id',sb2)::text, true);
  refused := false;
  begin perform public.call_action(c,'accept');
  exception when raise_exception then refused := sqlerrm like 'Ya contestaste%';
  end;
  if not refused then raise exception 'Second device could accept'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',b,'session_id',sb)::text, true);
  result := public.call_action(c,'confirm');
  if result->'call'->>'status' <> 'active' then raise exception 'Confirmed media did not activate call'; end if;
  perform public.call_action(c,'end');
  if (select connected_at is null from public.calls where id=c) then raise exception 'Missing connected timestamp'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',a,'session_id',sa)::text, true);
  c := (public.start_call(chat,'video')->>'id')::uuid;
  update public.calls set ring_expires_at = now() - interval '1 second' where id=c;
  replacement := (public.start_call(chat,'audio')->>'id')::uuid;
  if replacement=c or (select status from public.calls where id=c) <> 'missed' then
    raise exception 'Expired invitation prevented a new call';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin,'session_id',sadmin)::text, true);
  refused := false;
  begin update public.plans set entitlements=entitlements || '{"canStartCalls":false}'::jsonb where id='free';
  exception when others then refused := true;
  end;
  if not refused then raise exception 'Admin changed call entitlement'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',super_user,'session_id',ssuper)::text, true);
  update public.plans set entitlements=entitlements || '{"canStartCalls":false}'::jsonb where id='free';
  perform set_config('request.jwt.claims', jsonb_build_object('sub',b,'session_id',sb)::text, true);
  result := public.call_action(replacement,'accept');
  if result->>'device_can_connect' <> 'true' then raise exception 'Blocked plan could not answer'; end if;
  perform public.call_action(replacement,'cancel');

  perform set_config('request.jwt.claims', jsonb_build_object('sub',a,'session_id',sa)::text, true);
  refused := false;
  begin perform public.start_call(chat,'audio');
  exception when insufficient_privilege then refused := sqlerrm like 'Tu plan%';
  end;
  if not refused then raise exception 'Disabled plan started a call'; end if;
end
$test$;

rollback;
