do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'assistant_messages'
  ) then
    alter publication supabase_realtime add table public.assistant_messages;
  end if;
end
$$;
