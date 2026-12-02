-- KN Physio Administrative: KN Physio Go logins created and reset from the admin app
--   The Edge Function supabase/functions/go-login creates a patient's login (or sets a new temporary password) with
--   Supabase's secret key, which stays inside Supabase. Everything else goes through the database as the signed-in
--   admin: link_patient_account() links a new login, and require_new_password() below makes the patient choose
--   their own password again after a reset.

create or replace function public.require_new_password(p_patient_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can reset a patient''s KN Physio Go password';
  end if;
  update public.patient_accounts set must_change_password = true where patient_id = p_patient_id;
  if not found then
    raise exception 'This patient has no KN Physio Go login';
  end if;
end;
$$;

revoke execute on function public.require_new_password(uuid) from public, anon;
grant execute on function public.require_new_password(uuid) to authenticated;
