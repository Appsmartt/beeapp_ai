-- Avoid evaluating table-specific NEW columns (like NEW.status on payments) when
-- admin_audit_change() fires on app_settings, plans or profiles.
create or replace function public.admin_audit_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_table_name = 'profiles' then
    if tg_op = 'UPDATE' then
      if new.account_status is distinct from old.account_status
        or new.role is distinct from old.role then
        insert into public.activity_log (actor_id, entity, entity_id, action, payload)
        values (
          auth.uid(),
          'profiles',
          new.id,
          'update',
          jsonb_build_object(
            'account_status', new.account_status,
            'previous_status', old.account_status,
            'role', new.role,
            'previous_role', old.role
          )
        );
      end if;
    end if;
  elsif tg_table_name = 'plans' then
    if tg_op = 'UPDATE' then
      insert into public.activity_log (actor_id, entity, action, payload)
      values (
        auth.uid(),
        'plans',
        'update',
        jsonb_build_object('planId', new.id, 'name', new.name)
      );
    end if;
  elsif tg_table_name = 'payments' then
    if tg_op = 'UPDATE' then
      if new.status is distinct from old.status then
        insert into public.activity_log (actor_id, entity, entity_id, action, payload)
        values (
          auth.uid(),
          'payments',
          new.id,
          'status',
          jsonb_build_object('status', new.status, 'previous', old.status)
        );
      end if;
    end if;
  elsif tg_table_name = 'app_settings' then
    insert into public.activity_log (actor_id, entity, action, payload)
    values (
      auth.uid(),
      'app_settings',
      lower(tg_op),
      jsonb_build_object('key', new.key)
    );
  end if;

  return new;
end;
$function$;
