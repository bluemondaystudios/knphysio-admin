-- KN Physio Administrative: KN Physio Go phase 1, asking for a home visit
--   A patient asks for a home visit in KN Physio Go: the day they'd like, a time of day, where, and why.
--   The request appears in the admin app. Staff book it (the booking goes into the diary in the same step) or
--   decline it with a message the patient sees. The patient can withdraw a request while it's waiting.
--
--   * visit_requests: staff can read them (RLS); nobody writes them directly. Patients write through
--     go_request_visit() / go_withdraw_request(); staff through book_visit_request() / decline_visit_request().
--   * appointments.visit_address: where a visit happens when it isn't the patient's usual address.
--   * booking_source gains 'app' (booked from a KN Physio Go request).

alter type public.booking_source add value if not exists 'app';

alter table public.appointments add column visit_address text;

create table public.visit_requests (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id),
  requested_by   uuid default auth.uid() references auth.users (id),
  preferred_date date not null,
  preferred_time text not null default 'any' check (preferred_time in ('morning', 'afternoon', 'late', 'any')),
  address        text not null check (btrim(address) <> ''),
  reason         text not null check (btrim(reason) <> ''),
  phone          text,
  status         text not null default 'waiting' check (status in ('waiting', 'booked', 'declined', 'withdrawn')),
  appointment_id uuid references public.appointments (id),
  reply          text,                -- the practice's message to the patient (why it was declined, or a note with the booking)
  decided_by     uuid references auth.users (id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint booked_has_appointment check ((status = 'booked') = (appointment_id is not null))
);
create index visit_requests_status_idx on public.visit_requests (status, preferred_date);
create index visit_requests_patient_idx on public.visit_requests (patient_id, created_at desc);
create trigger audit after insert or update or delete on public.visit_requests for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.visit_requests for each row execute function public.set_updated_at();
alter table public.visit_requests enable row level security;
create policy staff_read on public.visit_requests for select to authenticated using (public.is_staff());
grant select on public.visit_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Patients (KN Physio Go)
-- ---------------------------------------------------------------------------

create or replace function public.go_request_visit(p_date date, p_time text, p_address text, p_reason text, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_pid   uuid := public.my_patient_id();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
  v_id    uuid;
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  if p_date is null or p_date < v_today then
    raise exception 'Choose a day from today onwards';
  end if;
  if p_date > v_today + 90 then
    raise exception 'Choose a day in the next three months';
  end if;
  if extract(isodow from p_date) = 7 then
    raise exception 'Home visits are Monday to Saturday. Choose another day.';
  end if;
  if coalesce(p_time, '') not in ('morning', 'afternoon', 'late', 'any') then
    raise exception 'Choose a time of day';
  end if;
  if btrim(coalesce(p_address, '')) = '' then
    raise exception 'Enter the address for the visit';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'Tell us briefly what the visit is for';
  end if;
  if (select count(*) from public.visit_requests where patient_id = v_pid and status = 'waiting') >= 2 then
    raise exception 'You already have two requests waiting. We''ll reply to those first.';
  end if;

  insert into public.visit_requests (patient_id, preferred_date, preferred_time, address, reason, phone)
  values (v_pid, p_date, p_time, btrim(p_address), btrim(p_reason), nullif(btrim(coalesce(p_phone, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.go_withdraw_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  update public.visit_requests set status = 'withdrawn', decided_at = now()
  where id = p_request_id and patient_id = v_pid and status = 'waiting';
  if not found then
    raise exception 'This request has already been answered. Contact the practice to change a booking.';
  end if;
end;
$$;

-- The patient's own requests: waiting ones, and those answered in the last 90 days
create or replace function public.go_requests()
returns table (id uuid, preferred_date date, preferred_time text, address text, reason text, status text, reply text,
               created_at timestamptz, decided_at timestamptz, starts_at timestamptz, clinician_name text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return query
    select r.id, r.preferred_date, r.preferred_time, r.address, r.reason, r.status, r.reply, r.created_at, r.decided_at,
           a.starts_at, (select s.display_name from public.staff s where s.user_id = a.clinician_id)
    from public.visit_requests r left join public.appointments a on a.id = r.appointment_id
    where r.patient_id = v_pid and (r.status = 'waiting' or r.created_at >= now() - interval '90 days')
    order by r.created_at desc;
end;
$$;

-- go_visits(): a booking's own visit address comes first, then the patient's address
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
           case when a.kind = 'home_visit' then coalesce(nullif(btrim(a.visit_address), ''), (select p.address from public.patients p where p.id = v_pid)) end
    from public.appointments a
    where a.patient_id = v_pid and a.starts_at >= now() - interval '90 days'
    order by a.starts_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff (admin app)
-- ---------------------------------------------------------------------------

-- Book a request: creates the diary booking and marks the request booked, in one step
create or replace function public.book_visit_request(p_request_id uuid, p_starts_at timestamptz, p_duration_minutes int,
                                                     p_clinician_id uuid, p_kind public.encounter_kind default 'home_visit',
                                                     p_reason text default null, p_notes text default null, p_reply text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_req public.visit_requests;
  v_app uuid;
  v_home text;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  select * into v_req from public.visit_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found';
  end if;
  if v_req.status <> 'waiting' then
    raise exception 'This request is already %', v_req.status;
  end if;
  if p_starts_at is null then
    raise exception 'Choose the date and time';
  end if;
  if p_clinician_id is not null and not exists (select 1 from public.staff where user_id = p_clinician_id and role = 'clinician' and active) then
    raise exception 'Choose a clinician';
  end if;

  select address into v_home from public.patients where id = v_req.patient_id;
  insert into public.appointments (patient_id, starts_at, duration_minutes, kind, reason, clinician_id, status, source, notes, visit_address)
  values (v_req.patient_id, p_starts_at, coalesce(p_duration_minutes, 60), coalesce(p_kind, 'home_visit'),
          coalesce(nullif(btrim(p_reason), ''), v_req.reason), p_clinician_id, 'booked', 'app', nullif(btrim(coalesce(p_notes, '')), ''),
          case when lower(btrim(v_req.address)) is distinct from lower(btrim(coalesce(v_home, ''))) then v_req.address end)
  returning id into v_app;

  update public.visit_requests
  set status = 'booked', appointment_id = v_app, reply = nullif(btrim(coalesce(p_reply, '')), ''), decided_by = auth.uid(), decided_at = now()
  where id = p_request_id;
  return v_app;
end;
$$;

create or replace function public.decline_visit_request(p_request_id uuid, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if btrim(coalesce(p_reply, '')) = '' then
    raise exception 'Write a short message for the patient: they''ll see it in the app';
  end if;
  update public.visit_requests set status = 'declined', reply = btrim(p_reply), decided_by = auth.uid(), decided_at = now()
  where id = p_request_id and status = 'waiting';
  if not found then
    raise exception 'This request has already been answered or withdrawn';
  end if;
end;
$$;

-- Requests for the admin app, with the patient's name and phone
create or replace function public.visit_request_list(p_waiting_only boolean default true)
returns table (id uuid, patient_id uuid, patient_name text, file_no text, patient_phone text, patient_address text,
               preferred_date date, preferred_time text, address text, reason text, phone text, status text, reply text,
               appointment_id uuid, starts_at timestamptz, created_at timestamptz, decided_at timestamptz, decided_by_name text)
language sql stable security definer set search_path = public as $$
  select r.id, r.patient_id, concat_ws(' ', coalesce(nullif(p.preferred_name, ''), p.first_name), p.last_name), p.file_no, p.phone, p.address,
         r.preferred_date, r.preferred_time, r.address, r.reason, r.phone, r.status, r.reply,
         r.appointment_id, a.starts_at, r.created_at, r.decided_at, (select s.display_name from public.staff s where s.user_id = r.decided_by)
  from public.visit_requests r
  join public.patients p on p.id = r.patient_id
  left join public.appointments a on a.id = r.appointment_id
  where public.is_staff()
    and (r.status = 'waiting' or (not p_waiting_only and r.created_at >= now() - interval '180 days'))
  order by (r.status = 'waiting') desc, case when r.status = 'waiting' then r.preferred_date end, r.created_at desc;
$$;

revoke execute on function public.go_request_visit(date, text, text, text, text) from public, anon;
revoke execute on function public.go_withdraw_request(uuid) from public, anon;
revoke execute on function public.go_requests() from public, anon;
revoke execute on function public.book_visit_request(uuid, timestamptz, int, uuid, public.encounter_kind, text, text, text) from public, anon;
revoke execute on function public.decline_visit_request(uuid, text) from public, anon;
revoke execute on function public.visit_request_list(boolean) from public, anon;
grant execute on function public.go_request_visit(date, text, text, text, text) to authenticated;
grant execute on function public.go_withdraw_request(uuid) to authenticated;
grant execute on function public.go_requests() to authenticated;
grant execute on function public.book_visit_request(uuid, timestamptz, int, uuid, public.encounter_kind, text, text, text) to authenticated;
grant execute on function public.decline_visit_request(uuid, text) to authenticated;
grant execute on function public.visit_request_list(boolean) to authenticated;
