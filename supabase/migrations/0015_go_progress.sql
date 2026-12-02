-- KN Physio Administrative: KN Physio Go phase 3, progress and a pain check-in
--   Patients see their treatment plans (condition, goals, sessions) and the scores Kabelo recorded, charted, in
--   KN Physio Go, and can check in with their pain (0–10) once a day. Kabelo sees the check-ins on the clinical
--   record and in "Check-ins from KN Physio Go", and Today says when someone reported high pain.
--
--   * pain_checkins: one per patient per day. Clinical: no grants. Written through go_pain_checkin().
--   * go_progress(): the patient's plans (active, or ended in the last year), their scores (never the clinician's
--     notes on a score), and six months of check-ins.
--   * Clinicians: patient_clinical_record() returns 'checkins'; recent_pain_checkins() (logged 'view_checkins');
--     high_pain_count() (a number only, so Today can show it without opening anyone's record).

create table public.pain_checkins (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients (id),
  checked_on  date not null,
  pain        smallint not null check (pain between 0 and 10),
  note        text check (length(note) <= 300),
  created_by  uuid default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (patient_id, checked_on)
);
create trigger audit after insert or update or delete on public.pain_checkins for each row execute function public.write_audit_log('clinical');
create trigger set_updated_at before update on public.pain_checkins for each row execute function public.set_updated_at();
alter table public.pain_checkins enable row level security;   -- no policies and no grants: functions only

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme',
                    'create_report', 'send_report', 'view_adherence', 'view_checkins'));

-- ---------------------------------------------------------------------------
-- Patients (KN Physio Go)
-- ---------------------------------------------------------------------------

-- Today's pain, 0–10. Checking in again today replaces it.
create or replace function public.go_pain_checkin(p_pain int, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  if p_pain is null or p_pain not between 0 and 10 then
    raise exception 'Choose a number from 0 (no pain) to 10 (worst pain)';
  end if;
  insert into public.pain_checkins (patient_id, checked_on, pain, note)
  values (v_pid, (now() at time zone 'Africa/Johannesburg')::date, p_pain, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (patient_id, checked_on) do update set pain = excluded.pain, note = excluded.note;
end;
$$;

create or replace function public.go_progress()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', tp.id, 'condition', tp.condition, 'goals', tp.goals, 'status', tp.status, 'started_on', tp.started_on,
               'ended_on', tp.ended_on, 'planned_sessions', tp.planned_sessions,
               'sessions_done', (select count(*) from public.encounters e
                                 where e.patient_id = tp.patient_id
                                   and (e.seen_at at time zone 'Africa/Johannesburg')::date between tp.started_on and coalesce(tp.ended_on, 'infinity'::date)))
             order by (tp.status = 'active') desc, tp.started_on desc)
      from public.treatment_plans tp
      where tp.patient_id = v_pid and (tp.status = 'active' or tp.ended_on >= current_date - 365)), '[]'::jsonb),
    'measures', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'plan_id', m.plan_id, 'measured_on', m.measured_on, 'kind', m.kind, 'label', m.label,
                                          'side', m.side, 'value', m.value, 'scale_max', m.scale_max, 'unit', m.unit, 'created_at', m.created_at)
             order by m.measured_on, m.created_at)
      from public.outcome_measures m
      where m.patient_id = v_pid and m.measured_on >= current_date - 365), '[]'::jsonb),
    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('checked_on', pc.checked_on, 'pain', pc.pain, 'note', pc.note) order by pc.checked_on)
      from public.pain_checkins pc where pc.patient_id = v_pid and pc.checked_on >= current_date - 182), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Clinicians (admin app)
-- ---------------------------------------------------------------------------

-- Each patient who checked in recently: their latest pain, the one before, and how many check-ins. Logged.
create or replace function public.recent_pain_checkins(p_days int default 14)
returns table (patient_id uuid, patient_name text, file_no text, last_on date, last_pain int, previous_pain int, checkins int, last_note text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  perform public.log_access(null, 'view_checkins');
  return query
    select p.id, concat_ws(' ', coalesce(nullif(p.preferred_name, ''), p.first_name), p.last_name), p.file_no,
           l.checked_on, l.pain::int,
           (select pc.pain::int from public.pain_checkins pc where pc.patient_id = p.id and pc.checked_on < l.checked_on order by pc.checked_on desc limit 1),
           (select count(*)::int from public.pain_checkins pc where pc.patient_id = p.id and pc.checked_on > current_date - greatest(p_days, 1)),
           l.note
    from public.patients p
    join lateral (select * from public.pain_checkins pc where pc.patient_id = p.id order by pc.checked_on desc limit 1) l on true
    where l.checked_on > current_date - greatest(p_days, 1) and not p.archived
    order by l.pain desc, l.checked_on desc;
end;
$$;

-- How many patients' latest check-in (in the last 3 days) is 7/10 or worse. A number only: nobody's record is opened.
create or replace function public.high_pain_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.is_clinician() then (
    select count(*)::int from (
      select distinct on (pc.patient_id) pc.pain from public.pain_checkins pc
      join public.patients p on p.id = pc.patient_id and not p.archived
      where pc.checked_on > current_date - 3
      order by pc.patient_id, pc.checked_on desc) x
    where x.pain >= 7) else 0 end;
$$;

create or replace function public.patient_clinical_record(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  if not exists (select 1 from public.patients where id = p_patient_id) then
    raise exception 'Patient not found';
  end if;
  perform public.log_access(p_patient_id, 'view_clinical_record');

  select jsonb_build_object(
    'summary', (select to_jsonb(pc) from public.patient_clinical pc where pc.patient_id = p_patient_id),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(n) || jsonb_build_object('author_name', s.display_name)
                       order by n.created_at desc)
      from public.clinical_notes n left join public.staff s on s.user_id = n.author
      where n.patient_id = p_patient_id
        and (n.signed_at is not null or n.author = auth.uid())   -- others' unsigned drafts stay private
    ), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(to_jsonb(tp) || jsonb_build_object('sessions_done', (
               select count(*) from public.encounters e
               where e.patient_id = tp.patient_id
                 and (e.seen_at at time zone 'Africa/Johannesburg')::date between tp.started_on and coalesce(tp.ended_on, 'infinity'::date)))
             order by (tp.status = 'active') desc, tp.started_on desc, tp.created_at desc)
      from public.treatment_plans tp where tp.patient_id = p_patient_id
    ), '[]'::jsonb),
    'measures', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at)
      from public.outcome_measures m where m.patient_id = p_patient_id
    ), '[]'::jsonb),
    'programmes', coalesce((
      select jsonb_agg(to_jsonb(hp) || jsonb_build_object('items', coalesce((
               select jsonb_agg(to_jsonb(i) order by i.position) from public.home_programme_items i where i.programme_id = hp.id
             ), '[]'::jsonb),
             -- what the patient ticked off in KN Physio Go over the last six weeks
             'sessions', coalesce((
               select jsonb_agg(jsonb_build_object('done_on', es.done_on, 'feeling', es.feeling, 'note', es.note) order by es.done_on desc)
               from public.exercise_sessions es where es.programme_id = hp.id and es.done_on >= current_date - 42
             ), '[]'::jsonb))
             order by (hp.status = 'active') desc, hp.created_at desc)
      from public.home_programmes hp where hp.patient_id = p_patient_id
    ), '[]'::jsonb),
    -- pain the patient reported in KN Physio Go, last six months
    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('checked_on', pc.checked_on, 'pain', pc.pain, 'note', pc.note) order by pc.checked_on)
      from public.pain_checkins pc where pc.patient_id = p_patient_id and pc.checked_on >= current_date - 182
    ), '[]'::jsonb),
    'letters', coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at desc)
      from public.report_letters rl where rl.patient_id = p_patient_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.backup_restricted_data()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_clinical boolean := public.is_clinician();
  v_result   jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: only an admin can make a backup';
  end if;

  select jsonb_build_object(
    'includes_clinical', v_clinical,
    'documents', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.uploaded_at)
      from public.documents d
      where v_clinical or not public.is_clinical_kind(d.kind)
    ), '[]'::jsonb),
    'patient_clinical', case when v_clinical then coalesce((select jsonb_agg(to_jsonb(c) order by c.patient_id) from public.patient_clinical c), '[]'::jsonb) end,
    -- Signed notes only: unsigned drafts are private to their author
    'clinical_notes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at) from public.clinical_notes n where n.signed_at is not null
    ), '[]'::jsonb) end,
    'treatment_plans', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(tp) order by tp.created_at) from public.treatment_plans tp
    ), '[]'::jsonb) end,
    'outcome_measures', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(m) order by m.measured_on, m.created_at) from public.outcome_measures m
    ), '[]'::jsonb) end,
    'home_programmes', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(hp) order by hp.created_at) from public.home_programmes hp
    ), '[]'::jsonb) end,
    'home_programme_items', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(i) order by i.programme_id, i.position) from public.home_programme_items i
    ), '[]'::jsonb) end,
    'report_letters', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(rl) order by rl.created_at) from public.report_letters rl
    ), '[]'::jsonb) end,
    'exercise_sessions', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(es) order by es.done_on, es.created_at) from public.exercise_sessions es
    ), '[]'::jsonb) end,
    'pain_checkins', case when v_clinical then coalesce((
      select jsonb_agg(to_jsonb(pc) order by pc.checked_on, pc.patient_id) from public.pain_checkins pc
    ), '[]'::jsonb) end
  ) into v_result;

  if v_clinical then
    insert into public.access_log (patient_id, action, detail)
    values (null, 'export_clinical', format('Backup with clinical records of %s patients',
      (select count(distinct patient_id) from (
         select patient_id from public.clinical_notes where signed_at is not null
         union select patient_id from public.treatment_plans
         union select patient_id from public.outcome_measures
         union select patient_id from public.home_programmes
         union select patient_id from public.report_letters
         union select patient_id from public.pain_checkins) x)));
  end if;
  return v_result;
end;
$$;

revoke execute on function public.go_pain_checkin(int, text) from public, anon;
revoke execute on function public.go_progress() from public, anon;
revoke execute on function public.recent_pain_checkins(int) from public, anon;
revoke execute on function public.high_pain_count() from public, anon;
grant execute on function public.go_pain_checkin(int, text) to authenticated;
grant execute on function public.go_progress() to authenticated;
grant execute on function public.recent_pain_checkins(int) to authenticated;
grant execute on function public.high_pain_count() to authenticated;
