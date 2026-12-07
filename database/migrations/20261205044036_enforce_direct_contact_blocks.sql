-- Apply personal contact blocks to new direct messages and calls in either direction.
insert into public.contacts (owner_id, linked_user_id, kind)
select owner_id, linked_user_id, 'block'
from public.contacts
where kind = 'contact' and is_blocked and linked_user_id is not null
on conflict do nothing;

create or replace function public.reject_blocked_direct_contact()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  sender uuid;
begin
  if tg_table_name = 'messages' then
    if new.sender_business_id is not null then
      return new;
    end if;
    sender := new.sender_id;
  elsif tg_table_name = 'calls' then
    sender := new.started_by;
  end if;

  if exists (
    select 1
    from public.conversations as chat
    join public.conversation_members as member on member.conversation_id = chat.id
    where chat.id = new.conversation_id
      and chat.kind = 'direct'
      and chat.business_id is null
      and member.business_id is null
      and member.status = 'active'
      and member.user_id <> sender
      and (
        public.is_blocked(sender, member.user_id)
        or public.is_blocked(member.user_id, sender)
      )
  ) then
    raise exception using errcode = '42501', message = 'La comunicación con este contacto no está disponible.';
  end if;

  return new;
end;
$function$;

revoke execute on function public.reject_blocked_direct_contact() from public, anon;

create trigger reject_blocked_direct_message
before insert on public.messages
for each row execute function public.reject_blocked_direct_contact();

create trigger reject_blocked_direct_call
before insert on public.calls
for each row execute function public.reject_blocked_direct_contact();

-- started_at includes ringing. Track the transition to an answered call.
alter table public.calls add column if not exists connected_at timestamptz;

create or replace function public.record_call_connection()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if new.status = 'active' and old.connected_at is null and exists (
    select 1
    from jsonb_array_elements(coalesce(new.participants, '[]'::jsonb)) as participant
    where participant->>'status' = 'joined'
      and participant->>'user_id' <> new.started_by::text
  ) then
    new.connected_at := statement_timestamp();
  else
    new.connected_at := old.connected_at;
  end if;
  return new;
end;
$function$;

revoke execute on function public.record_call_connection() from public, anon;

create trigger record_call_connection
before update on public.calls
for each row execute function public.record_call_connection();

-- Allow signed downloads only for files the sender owns and attached to a visible
-- message in a personal direct chat. The same check protects metadata and storage.
create index if not exists messages_available_attachments_idx
on public.messages using gin (attachments jsonb_path_ops)
where deleted_at is null and sender_business_id is null;

create or replace function public.can_read_direct_chat_attachment(
  p_file_id uuid, p_bucket text, p_path text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null
    and (select public.has_active_device())
    and exists (
      select 1
      from public.files as file
      join public.messages as message
        on message.sender_id = file.owner_id
        and message.attachments @> jsonb_build_array(jsonb_build_object('file_id', file.id::text))
      join public.conversations as chat on chat.id = message.conversation_id
      join public.conversation_members as member on member.conversation_id = chat.id
      where ((p_file_id is not null and file.id = p_file_id)
        or (p_file_id is null and file.bucket = p_bucket and file.path = p_path))
        and file.trashed_at is null
        and message.deleted_at is null
        and message.sender_business_id is null
        and chat.kind = 'direct' and chat.business_id is null
        and member.user_id = (select auth.uid())
        and member.status = 'active' and member.business_id is null
    );
$function$;

revoke execute on function public.can_read_direct_chat_attachment(uuid, text, text) from public, anon;
grant execute on function public.can_read_direct_chat_attachment(uuid, text, text) to authenticated;

create policy direct_chat_attachment_metadata on public.files
for select to authenticated
using (public.can_read_direct_chat_attachment(id, null, null));

create policy direct_chat_attachment_storage on storage.objects
for select to authenticated
using (
  bucket_id = 'beeapp-files'
  and public.can_read_direct_chat_attachment(null, bucket_id, name)
);
