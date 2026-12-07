-- Fix GROUP BY / ORDER BY error in admin_list_transactions when aggregating paginated rows.
create or replace function public.admin_list_transactions(
  p_search text default ''::text,
  p_status text default ''::text,
  p_page integer default 1,
  p_page_size integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_total int;
begin
  perform public.assert_admin();

  select count(*)
  into v_total
  from public.payments pay
  join public.profiles p on p.id = pay.user_id
  where (coalesce(p_search, '') = '' or p.email ilike '%' || p_search || '%' or p.first_name ilike '%' || p_search || '%')
    and (coalesce(p_status, '') = '' or pay.status = p_status);

  return jsonb_build_object(
    'total', v_total,
    'items', coalesce((
      select jsonb_agg(row_item)
      from (
        select jsonb_build_object(
          'id', pay.id,
          'usuarioId', pay.user_id,
          'usuarioNombre', coalesce(nullif(trim(p.first_name || ' ' || p.last_name), ''), p.email, 'Usuario'),
          'planId', coalesce(pay.plan_id, 'free'),
          'tipo', pay.transaction_type,
          'estado', pay.status,
          'monto', pay.amount,
          'fecha', pay.created_at,
          'metodoPago', coalesce(pay.payment_method, '')
        ) as row_item
        from public.payments pay
        join public.profiles p on p.id = pay.user_id
        where (coalesce(p_search, '') = '' or p.email ilike '%' || p_search || '%' or p.first_name ilike '%' || p_search || '%')
          and (coalesce(p_status, '') = '' or pay.status = p_status)
        order by pay.created_at desc
        limit least(coalesce(p_page_size, 10), 100)
        offset greatest((coalesce(p_page, 1) - 1) * coalesce(p_page_size, 10), 0)
      ) sub
    ), '[]'::jsonb)
  );
end;
$function$;
