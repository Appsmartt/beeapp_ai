-- La función qr-login valida el dispositivo y es la única que puede aprobar o canjear un QR.
revoke insert, update, delete, truncate on table public.qr_logins from public, anon, authenticated;
grant select, insert, update on table public.qr_logins to service_role;

drop policy if exists qr_own on public.qr_logins;
create policy qr_read_own on public.qr_logins for select to authenticated
  using (
    public.is_admin()
    or device_id in (select id from public.devices where user_id = (select auth.uid()))
  );
