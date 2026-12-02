-- KN Physio Administrative: KN Physio Go access at a glance, and sign-in details that can be sent any time
--   Temporary passwords are never stored. So "send sign-in details" makes a fresh temporary password (through the
--   go-login helper's reset) and the admin sends that. The database remembers *when* details were last sent, so the
--   practice can see who still needs them.
--
--   * patient_accounts.details_sent_at: when sign-in details were last sent (set by go_details_sent(); cleared by a
--     password reset, because the old details no longer work).
--   * go_access_overview(): every current patient with their KN Physio Go status, for More → KN Physio Go access.
--   * patient_account_status() also returns details_sent_at.

alter table public.patient_accounts add column details_sent_at timestamptz;

create or replace function public.go_details_sent(p_patient_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can send KN Physio Go sign-in details';
  end if;
  update public.patient_accounts set details_sent_at = now() where patient_id = p_patient_id;
  if not found then
    raise exception 'This patient has no KN Physio Go login';
  end if;
end;
$$;

-- After a reset the old details no longer work: they need sending again
create or replace function public.require_new_password(p_patient_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can reset a patient''s KN Physio Go password';
  end if;
  update public.patient_accounts set must_change_password = true, details_sent_at = null where patient_id = p_patient_id;
  if not found then
    raise exception 'This patient has no KN Physio Go login';
  end if;
end;
$$;

drop function public.patient_account_status(uuid);
create function public.patient_account_status(p_patient_id uuid)
returns table (login text, login_email text, active boolean, must_change_password boolean, created_at timestamptz,
               last_seen_at timestamptz, details_sent_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pa.login, u.email, pa.active, pa.must_change_password, pa.created_at, pa.last_seen_at, pa.details_sent_at
  from public.patient_accounts pa join auth.users u on u.id = pa.user_id
  where pa.patient_id = p_patient_id and public.is_staff();
$$;

-- Every current (not archived) patient and their KN Physio Go status; administrative, so any staff member may look
create or replace function public.go_access_overview()
returns table (patient_id uuid, patient_name text, file_no text, phone text, email text, registered_at timestamptz,
               login text, login_email text, active boolean, must_change_password boolean, linked_at timestamptz,
               details_sent_at timestamptz, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, concat_ws(' ', coalesce(nullif(p.preferred_name, ''), p.first_name), p.last_name), p.file_no, p.phone, p.email, p.created_at,
         pa.login, u.email, pa.active, pa.must_change_password, pa.created_at, pa.details_sent_at, pa.last_seen_at
  from public.patients p
  left join public.patient_accounts pa on pa.patient_id = p.id
  left join auth.users u on u.id = pa.user_id
  where public.is_staff() and not p.archived
  order by p.last_name, p.first_name;
$$;

revoke execute on function public.go_details_sent(uuid) from public, anon;
revoke execute on function public.patient_account_status(uuid) from public, anon;
revoke execute on function public.go_access_overview() from public, anon;
grant execute on function public.go_details_sent(uuid) to authenticated;
grant execute on function public.patient_account_status(uuid) to authenticated;
grant execute on function public.go_access_overview() to authenticated;
