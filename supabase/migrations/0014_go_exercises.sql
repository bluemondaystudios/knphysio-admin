-- KN Physio Administrative: KN Physio Go phase 2, home exercises in the patients' app
--   Patients see their active home exercise programmes in KN Physio Go (with the pictures) and tick off the days
--   they did them, with how it felt. Kabelo sees it on the clinical record and in "Home exercise check-ins".
--
--   * exercise_sessions: one row per programme per day done. Clinical: no grants. Patients write through
--     go_log_session() / go_undo_session() (their own active programmes, the last 7 days only).
--   * go_programmes(): the patient's active programmes with exercises and the last six weeks' ticks.
--   * Storage: a patient may open an exercise picture only if it's in one of their active programmes.
--   * patient_clinical_record() returns each programme's recent sessions; programme_adherence() lists every
--     active programme with how often it was done (clinicians; logged as 'view_adherence').

create table public.exercise_sessions (
  id           uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.home_programmes (id),
  patient_id   uuid not null references public.patients (id),
  done_on      date not null,
  feeling      text not null default 'ok' check (feeling in ('easy', 'ok', 'hard')),
  note         text check (length(note) <= 300),
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  unique (programme_id, done_on)
);
create index on public.exercise_sessions (patient_id, done_on desc);
create trigger audit after insert or update or delete on public.exercise_sessions for each row execute function public.write_audit_log('clinical');
alter table public.exercise_sessions enable row level security;   -- no policies and no grants: functions only

alter table public.access_log drop constraint access_log_action_check;
alter table public.access_log add constraint access_log_action_check
  check (action in ('view_clinical_record', 'view_documents', 'open_document', 'export_clinical', 'share_programme',
                    'create_report', 'send_report', 'view_adherence'));

-- ---------------------------------------------------------------------------
-- Patients (KN Physio Go)
-- ---------------------------------------------------------------------------

create or replace function public.go_programmes()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', hp.id, 'title', hp.title, 'notes', hp.notes, 'created_at', hp.created_at, 'updated_at', hp.updated_at,
             'items', coalesce((
               select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'instructions', i.instructions, 'image_path', i.image_path,
                                                   'sets', i.sets, 'reps', i.reps, 'hold_seconds', i.hold_seconds, 'frequency', i.frequency, 'notes', i.notes)
                                order by i.position)
               from public.home_programme_items i where i.programme_id = hp.id), '[]'::jsonb),
             'sessions', coalesce((
               select jsonb_agg(jsonb_build_object('done_on', es.done_on, 'feeling', es.feeling, 'note', es.note) order by es.done_on desc)
               from public.exercise_sessions es where es.programme_id = hp.id and es.done_on >= current_date - 42), '[]'::jsonb))
           order by hp.created_at desc)
    from public.home_programmes hp
    where hp.patient_id = v_pid and hp.status = 'active'), '[]'::jsonb);
end;
$$;

-- Tick off a day (today, or up to a week back). Ticking the same day again updates how it felt.
create or replace function public.go_log_session(p_programme_id uuid, p_done_on date, p_feeling text default 'ok', p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pid   uuid := public.my_patient_id();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  if not exists (select 1 from public.home_programmes where id = p_programme_id and patient_id = v_pid and status = 'active') then
    raise exception 'This programme isn''t active any more. Ask Kabelo for your current exercises.';
  end if;
  if p_done_on is null or p_done_on > v_today or p_done_on < v_today - 7 then
    raise exception 'You can tick off today or the last seven days';
  end if;
  if coalesce(p_feeling, '') not in ('easy', 'ok', 'hard') then
    raise exception 'Choose how it felt';
  end if;
  insert into public.exercise_sessions (programme_id, patient_id, done_on, feeling, note)
  values (p_programme_id, v_pid, p_done_on, p_feeling, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (programme_id, done_on) do update set feeling = excluded.feeling, note = excluded.note;
end;
$$;

-- Untick a day (a mistake), within the last seven days. The change log keeps it.
create or replace function public.go_undo_session(p_programme_id uuid, p_done_on date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pid   uuid := public.my_patient_id();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  if p_done_on is null or p_done_on < v_today - 7 then
    raise exception 'You can only change the last seven days';
  end if;
  delete from public.exercise_sessions
  where programme_id = p_programme_id and patient_id = v_pid and done_on = p_done_on;
end;
$$;

-- May the signed-in patient open this exercise picture? Only pictures in their own active programmes.
create or replace function public.go_can_see_exercise_image(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.home_programme_items i join public.home_programmes hp on hp.id = i.programme_id
    where i.image_path = p_name and hp.status = 'active' and hp.patient_id = public.my_patient_id());
$$;

create policy exercise_images_patient_read on storage.objects for select to authenticated
  using (bucket_id = 'exercise-images' and public.go_can_see_exercise_image(name));

-- ---------------------------------------------------------------------------
-- Clinicians (admin app)
-- ---------------------------------------------------------------------------

-- Every active programme, with how often the patient ticked it off. Logged once per look.
create or replace function public.programme_adherence()
returns table (programme_id uuid, patient_id uuid, patient_name text, file_no text, title text, started timestamptz,
               uses_go boolean, last_seen_at timestamptz, done_7 int, done_28 int, last_done date, hard_7 int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_clinician() then
    raise exception 'Not allowed: clinical information is for clinicians only';
  end if;
  perform public.log_access(null, 'view_adherence');
  return query
    select hp.id, p.id, concat_ws(' ', coalesce(nullif(p.preferred_name, ''), p.first_name), p.last_name), p.file_no, hp.title, hp.created_at,
           (pa.user_id is not null and pa.active), pa.last_seen_at,
           (select count(*)::int from public.exercise_sessions es where es.programme_id = hp.id and es.done_on > current_date - 7),
           (select count(*)::int from public.exercise_sessions es where es.programme_id = hp.id and es.done_on > current_date - 28),
           (select max(es.done_on) from public.exercise_sessions es where es.programme_id = hp.id),
           (select count(*)::int from public.exercise_sessions es where es.programme_id = hp.id and es.done_on > current_date - 7 and es.feeling = 'hard')
    from public.home_programmes hp
    join public.patients p on p.id = hp.patient_id and not p.archived
    left join public.patient_accounts pa on pa.patient_id = p.id
    where hp.status = 'active'
    order by (pa.user_id is not null and pa.active) desc, 9, p.last_name, p.first_name;
end;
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
         union select patient_id from public.report_letters) x)));
  end if;
  return v_result;
end;
$$;

revoke execute on function public.go_programmes() from public, anon;
revoke execute on function public.go_log_session(uuid, date, text, text) from public, anon;
revoke execute on function public.go_undo_session(uuid, date) from public, anon;
revoke execute on function public.go_can_see_exercise_image(text) from public, anon;
revoke execute on function public.programme_adherence() from public, anon;
grant execute on function public.go_programmes() to authenticated;
grant execute on function public.go_log_session(uuid, date, text, text) to authenticated;
grant execute on function public.go_undo_session(uuid, date) to authenticated;
grant execute on function public.go_can_see_exercise_image(text) to authenticated;
grant execute on function public.programme_adherence() to authenticated;
