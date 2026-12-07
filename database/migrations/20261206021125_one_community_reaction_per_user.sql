begin;
lock table public.message_reactions in share row exclusive mode;

with ranked as (
  select id, row_number() over (
    partition by message_id, user_id order by created_at desc nulls last, id desc
  ) as position
  from public.message_reactions
)
delete from public.message_reactions as reaction
using ranked
where reaction.id = ranked.id and ranked.position > 1;

alter table public.message_reactions
  add constraint message_reactions_one_per_user unique (message_id, user_id);

create or replace function public.toggle_message_reaction(p_message_id uuid, p_reaction_type text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  user_id_for_reaction uuid := auth.uid();
begin
  if user_id_for_reaction is null or not public.has_active_device() then
    raise exception 'Sesión no válida' using errcode = '42501';
  end if;

  if p_reaction_type is null or p_reaction_type not in ('like', 'love', 'laugh') then
    raise exception 'Reacción no válida' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.messages as message
    join public.conversations as conversation on conversation.id = message.conversation_id
    where message.id = p_message_id
      and conversation.kind = 'community'
      and public.is_conversation_member(conversation.id)
  ) then
    raise exception 'Publicación no disponible' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_message_id::text || ':' || user_id_for_reaction::text, 0
  ));

  delete from public.message_reactions
  where message_id = p_message_id and user_id = user_id_for_reaction
    and reaction_type = p_reaction_type;
  if found then
    return jsonb_build_object('active', false);
  end if;

  insert into public.message_reactions (message_id, user_id, reaction_type)
  values (p_message_id, user_id_for_reaction, p_reaction_type)
  on conflict (message_id, user_id) do update
    set reaction_type = excluded.reaction_type, created_at = now();

  return jsonb_build_object('active', true);
end;
$$;

revoke execute on function public.toggle_message_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_message_reaction(uuid, text) to authenticated;
commit;
