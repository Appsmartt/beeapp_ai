-- Persist direct call invitees so clients can detect a ringing call through Realtime.
create or replace function public.prepare_direct_call_invite()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.status = 'ringing' and exists (
      select 1 from public.conversations
      where id = new.conversation_id and kind = 'direct' and business_id is null
    ) then
      new.participants := coalesce(new.participants, '[]'::jsonb) || coalesce((
        select jsonb_agg(jsonb_build_object(
          'user_id', member.user_id,
          'identity_id', member.user_id,
          'agora_uid', 2,
          'status', 'invited'
        ))
        from public.conversation_members as member
        where member.conversation_id = new.conversation_id
          and member.status = 'active'
          and member.business_id is null
          and member.user_id <> new.started_by
          and not (coalesce(new.participants, '[]'::jsonb) @>
            jsonb_build_array(jsonb_build_object('user_id', member.user_id)))
      ), '[]'::jsonb);
    end if;
  elsif old.status = 'ringing' and new.status = 'active' and exists (
    select 1 from public.conversations
    where id = new.conversation_id and kind = 'direct' and business_id is null
  ) then
    -- The caller can publish their own track before the other participant accepts.
    if not exists (
      select 1 from jsonb_array_elements(coalesce(new.participants, '[]'::jsonb)) as participant
      where participant->>'user_id' <> new.started_by::text
        and participant->>'status' = 'joined'
    ) then
      new.status := 'ringing';
    end if;
  end if;
  return new;
end;
$function$;

revoke execute on function public.prepare_direct_call_invite() from public, anon;

create trigger prepare_direct_call_invite
before insert or update of status, participants on public.calls
for each row execute function public.prepare_direct_call_invite();
