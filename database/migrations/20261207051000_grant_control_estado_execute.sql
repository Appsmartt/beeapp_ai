grant execute on function public.admin_list_businesses_control(text, text) to authenticated, service_role;
grant execute on function public.admin_list_offers_control(text, text, text) to authenticated, service_role;
grant execute on function public.admin_set_business_publication(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_set_offer_visibility(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_set_user_status(uuid, text, text, text, text) to authenticated, service_role;
