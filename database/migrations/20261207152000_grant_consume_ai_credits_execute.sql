-- Otorgar permiso EXECUTE a consume_ai_credits (firma de 4 parámetros usada por la Edge Function assistant) y admin_update_plan.

grant execute on function public.consume_ai_credits(text, integer, text, integer) to authenticated, service_role;
grant execute on function public.admin_update_plan(text, text, text, numeric, numeric, integer, integer, integer, jsonb, text[], jsonb) to authenticated, service_role;
