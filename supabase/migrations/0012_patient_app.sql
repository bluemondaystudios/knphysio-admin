-- KN Physio Administrative: the patients' app, KN Physio Go (app.knphysio.online), phase 0
--   Patients sign in to KN Physio Go with their own login, in this same database. A patient account links a login
--   (auth.users) to a patient file. Patients are never staff: every existing table and function stays closed to them
--   (policies and functions check is_staff() / is_clinician()). They reach their own information only through the
--   go_* functions below, which find "their" patient from the login and return nothing about anyone else.
--
--   * Logins: an email, or a South African cellphone number turned into an address that never receives mail:
--     082 123 4567  ->  27821234567@phone.knphysio.online   (go_login_email())
--     The developer creates the login in Supabase (Authentication → Users → Add user, a temporary password,
--     Auto confirm), then an admin links it to the patient in the admin app. The patient must choose their own
--     password at first sign-in.
--   * patient_accounts: no grants; admins manage them through link_patient_account() and set_patient_account_active().

create table public.patient_accounts (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  patient_id           uuid not null unique references public.patients (id),
  login                text not null,                          -- as the patient types it: a cellphone number or an email
  must_change_password boolean not null default true,
  active               boolean not null default true,
  created_by           uuid default auth.uid() references auth.users (id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  last_seen_at         timestamptz
);
create trigger audit after insert or update or delete on public.patient_accounts for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.patient_accounts for each row execute function public.set_updated_at();
alter table public.patient_accounts enable row level security;   -- no policies and no grants: functions only

-- Staff and patients are kept apart: a staff login can't be a patient account, and a patient login can't become staff
create or replace function public.guard_staff_not_patient()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.patient_accounts where user_id = new.user_id) then
    raise exception 'That login belongs to a patient (KN Physio Go). Staff need their own login.';
  end if;
  return new;
end;
$$;
create trigger guard_staff_not_patient before insert or update of user_id on public.staff
  for each row execute function public.guard_staff_not_patient();

-- "082 123 4567" or "+27 82 123 4567" -> "27821234567@phone.knphysio.online"; an email stays as it is (lower case)
create or replace function public.go_login_email(p_login text)
returns text language plpgsql immutable as $$
declare
  v text := lower(btrim(coalesce(p_login, '')));
  d text := regexp_replace(v, '\D', '', 'g');
begin
  if v like '%@%' then return v; end if;
  if d ~ '^0\d{9}$' then return '27' || substr(d, 2) || '@phone.knphysio.online'; end if;
  if d ~ '^27\d{9}$' then return d || '@phone.knphysio.online'; end if;
  return null;
end;
$$;

-- The signed-in patient's file, or null (staff, strangers, removed access, archived patients)
create or replace function public.my_patient_id()
returns uuid language sql stable security definer set search_path = public as $$
  select pa.patient_id from public.patient_accounts pa join public.patients p on p.id = pa.patient_id
  where pa.user_id = auth.uid() and pa.active and not p.archived
    and not exists (select 1 from public.staff s where s.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Admin: give, check and remove a patient's access
-- ---------------------------------------------------------------------------

create or replace function public.link_patient_account(p_patient_id uuid, p_login text)
returns table (login text, login_email text, active boolean, must_change_password boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_email text := public.go_login_email(p_login);
  v_user  uuid;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can give a patient access to KN Physio Go';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id and not archived) then
    raise exception 'Patient not found (or archived)';
  end if;
  if v_email is null then
    raise exception 'Enter the patient''s cellphone number (e.g. 082 123 4567) or email';
  end if;
  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is null then
    raise exception 'There''s no login % yet. Create it in Supabase first (Authentication → Users → Add user, with a temporary password and Auto confirm), then try again.', v_email;
  end if;
  if exists (select 1 from public.staff where user_id = v_user) then
    raise exception 'That login belongs to a staff member. A patient needs their own login.';
  end if;
  if exists (select 1 from public.patient_accounts where user_id = v_user and patient_id <> p_patient_id) then
    raise exception 'That login is already linked to another patient';
  end if;

  delete from public.patient_accounts where patient_id = p_patient_id and user_id <> v_user;   -- a replaced login; the audit log keeps it
  insert into public.patient_accounts (user_id, patient_id, login)
  values (v_user, p_patient_id, btrim(p_login))
  on conflict (user_id) do update set active = true, login = excluded.login;
  return query select pa.login, v_email, pa.active, pa.must_change_password from public.patient_accounts pa where pa.user_id = v_user;
end;
$$;

create or replace function public.patient_account_status(p_patient_id uuid)
returns table (login text, login_email text, active boolean, must_change_password boolean, created_at timestamptz, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pa.login, u.email, pa.active, pa.must_change_password, pa.created_at, pa.last_seen_at
  from public.patient_accounts pa join auth.users u on u.id = pa.user_id
  where pa.patient_id = p_patient_id and public.is_staff();
$$;

create or replace function public.set_patient_account_active(p_patient_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can change a patient''s access';
  end if;
  update public.patient_accounts set active = p_active where patient_id = p_patient_id;
  if not found then
    raise exception 'This patient has no KN Physio Go login';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Patients: their own information only
-- ---------------------------------------------------------------------------

create or replace function public.go_me()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  update public.patient_accounts set last_seen_at = now() where user_id = auth.uid();
  return (
    select jsonb_build_object(
      'first_name', p.first_name, 'preferred_name', p.preferred_name, 'last_name', p.last_name, 'file_no', p.file_no,
      'phone', p.phone, 'address', p.address,
      'must_change_password', pa.must_change_password,
      'practice', (select jsonb_build_object('practice_name', s.practice_name, 'phone', s.phone, 'alt_phone', s.alt_phone, 'email', s.email, 'address', s.address)
                   from public.practice_settings s where s.id = 1))
    from public.patients p join public.patient_accounts pa on pa.patient_id = p.id and pa.user_id = auth.uid()
    where p.id = v_pid);
end;
$$;

-- Call after the patient has set their own password in the app
create or replace function public.go_password_changed()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_patient_id() is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  update public.patient_accounts set must_change_password = false where user_id = auth.uid();
end;
$$;

-- Upcoming visits and those of the last 90 days. No internal notes.
create or replace function public.go_visits()
returns table (id uuid, starts_at timestamptz, duration_minutes int, kind public.encounter_kind, status public.appointment_status,
               reason text, clinician_name text, address text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return query
    select a.id, a.starts_at, a.duration_minutes, a.kind, a.status, a.reason,
           (select s.display_name from public.staff s where s.user_id = a.clinician_id),
           case when a.kind = 'home_visit' then (select p.address from public.patients p where p.id = v_pid) end
    from public.appointments a
    where a.patient_id = v_pid and a.starts_at >= now() - interval '90 days'
    order by a.starts_at;
end;
$$;

revoke execute on function public.link_patient_account(uuid, text) from public, anon;
revoke execute on function public.patient_account_status(uuid) from public, anon;
revoke execute on function public.set_patient_account_active(uuid, boolean) from public, anon;
revoke execute on function public.my_patient_id() from public, anon;
revoke execute on function public.go_me() from public, anon;
revoke execute on function public.go_password_changed() from public, anon;
revoke execute on function public.go_visits() from public, anon;
grant execute on function public.link_patient_account(uuid, text) to authenticated;
grant execute on function public.patient_account_status(uuid) to authenticated;
grant execute on function public.set_patient_account_active(uuid, boolean) to authenticated;
grant execute on function public.my_patient_id() to authenticated;
grant execute on function public.go_me() to authenticated;
grant execute on function public.go_password_changed() to authenticated;
grant execute on function public.go_visits() to authenticated;
