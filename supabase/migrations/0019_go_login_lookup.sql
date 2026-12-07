-- KN Physio Administrative: the go-login helper finds a patient's login through the database, as the admin
--   The helper first read patient_accounts with Supabase's secret key. Newer Supabase projects grant tables to nobody
--   by default (not even that key's role), and patient_accounts is deliberately closed, so the read was refused
--   ("permission denied for table patient_accounts"). Rather than open the table, the helper now asks this function
--   as the signed-in admin; the secret key is used only for creating logins and setting passwords.

create or replace function public.go_account_user(p_patient_id uuid)
returns table (user_id uuid, login_email text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can manage KN Physio Go logins';
  end if;
  return query
    select pa.user_id, u.email::text from public.patient_accounts pa join auth.users u on u.id = pa.user_id
    where pa.patient_id = p_patient_id;
end;
$$;

revoke execute on function public.go_account_user(uuid) from public, anon;
grant execute on function public.go_account_user(uuid) to authenticated;
