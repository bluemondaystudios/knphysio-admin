-- KN Physio Administrative: KN Physio Go phase 4, invoices, what's owed, and proof of payment
--   Patients see their issued (and voided) invoices in KN Physio Go: what each cost, what the medical aid paid or is
--   still expected to pay, and what they owe. They see the practice's bank details, download an invoice as a PDF,
--   and send proof of payment (a photo or PDF of the bank slip). Staff check the proof and record the payment, or
--   reply that it wasn't received.
--
--   * payment_proofs: administrative (billing, not clinical): any staff member can read; nobody writes directly.
--     Patients add one with go_add_payment_proof(), which registers the file's path; the app then uploads the file
--     to that exact path in the private 'payment-proofs' bucket ({patient_id}/{proof_id}.jpg|pdf).
--   * Staff: payment_proof_list(), accept_payment_proof() (records the payment in the same step) and
--     decline_payment_proof() (a message the patient sees).
--   * Patients: go_invoices(), go_invoice() (with lines, payments and claims; internal notes left out),
--     go_bank_details().

create table public.payment_proofs (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id),
  invoice_id   uuid not null references public.invoices (id),
  amount_cents bigint not null check (amount_cents > 0),
  paid_on      date not null,
  reference    text check (length(reference) <= 80),
  note         text check (length(note) <= 300),
  storage_path text not null unique,
  file_type    text not null check (file_type in ('jpg', 'pdf')),
  status       text not null default 'received' check (status in ('received', 'accepted', 'not_found')),
  reply        text check (length(reply) <= 500),
  payment_id   uuid references public.payments (id),
  reviewed_by  uuid references auth.users (id),
  reviewed_at  timestamptz,
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint accepted_has_payment check ((status = 'accepted') = (payment_id is not null))
);
create index payment_proofs_status_idx on public.payment_proofs (status, created_at);
create index payment_proofs_invoice_idx on public.payment_proofs (invoice_id);
create trigger audit after insert or update or delete on public.payment_proofs for each row execute function public.write_audit_log();
create trigger set_updated_at before update on public.payment_proofs for each row execute function public.set_updated_at();
alter table public.payment_proofs enable row level security;
create policy staff_read on public.payment_proofs for select to authenticated using (public.is_staff());
grant select on public.payment_proofs to authenticated;

-- A payment recorded from a proof that is later removed (a mistake) puts the proof back in the waiting list
create or replace function public.reopen_proof_on_payment_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.payment_proofs set status = 'received', payment_id = null, reviewed_by = null, reviewed_at = null
  where payment_id = old.id;
  return old;
end;
$$;
create trigger reopen_proof before delete on public.payments for each row execute function public.reopen_proof_on_payment_delete();

insert into storage.buckets (id, name, public) values ('payment-proofs', 'payment-proofs', false);

-- A patient may upload only to the path registered for their own proof, and read only their own proofs
create or replace function public.go_may_upload_proof(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payment_proofs where storage_path = p_name and patient_id = public.my_patient_id());
$$;

create policy payment_proofs_patient_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-proofs' and public.go_may_upload_proof(name));
create policy payment_proofs_patient_read on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and public.go_may_upload_proof(name));
create policy payment_proofs_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and public.is_staff());
-- No update or delete policies: proof of payment is a record and is kept

-- ---------------------------------------------------------------------------
-- Who owes what on an invoice (the same split as the admin app's accountSplit())
-- ---------------------------------------------------------------------------

create or replace function public.invoice_split(p_invoice_id uuid)
returns table (paid_cents bigint, scheme_paid_cents bigint, patient_paid_cents bigint, scheme_expected_cents bigint, balance_cents bigint, patient_owes_cents bigint)
language sql stable security definer set search_path = public as $$
  with i as (select total_cents, status from public.invoices where id = p_invoice_id),
  pay as (
    select coalesce(sum(amount_cents), 0)::bigint as paid,
           coalesce(sum(amount_cents) filter (where payer = 'medical_aid'), 0)::bigint as scheme,
           coalesce(sum(amount_cents) filter (where payer = 'patient'), 0)::bigint as patient
    from public.payments where invoice_id = p_invoice_id),
  open_claims as (
    select coalesce(sum(greatest(0, c.claimed_cents - coalesce((select sum(p.amount_cents) from public.payments p where p.claim_id = c.id), 0))), 0)::bigint as expected
    from public.claims c where c.invoice_id = p_invoice_id and c.status = 'submitted')
  select pay.paid, pay.scheme, pay.patient,
         least(open_claims.expected, greatest(0, i.total_cents - pay.paid))::bigint,
         case when i.status = 'void' then 0 else i.total_cents - pay.paid end::bigint,
         case when i.status = 'void' then 0 else greatest(0, i.total_cents - pay.paid - open_claims.expected) end::bigint
  from i, pay, open_claims;
$$;
revoke execute on function public.invoice_split(uuid) from public, anon, authenticated;   -- used inside the functions below

-- ---------------------------------------------------------------------------
-- Patients (KN Physio Go)
-- ---------------------------------------------------------------------------

-- Issued and voided invoices of the last two years (never drafts), newest first, with what's owed and any proofs sent
create or replace function public.go_invoices()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'number', i.number, 'status', i.status, 'bill_to', i.bill_to, 'issue_date', i.issue_date, 'due_date', i.due_date,
             'total_cents', i.total_cents, 'scheme_name', i.membership_snapshot ->> 'scheme_name', 'void_reason', i.void_reason,
             'first_service', (select min(l.service_date) from public.invoice_lines l where l.invoice_id = i.id),
             'description', (select string_agg(l.description, ', ' order by l.position) from public.invoice_lines l where l.invoice_id = i.id),
             'proofs', coalesce((
               select jsonb_agg(jsonb_build_object('id', pp.id, 'amount_cents', pp.amount_cents, 'paid_on', pp.paid_on, 'status', pp.status,
                                                   'reply', pp.reply, 'created_at', pp.created_at) order by pp.created_at desc)
               from public.payment_proofs pp where pp.invoice_id = i.id), '[]'::jsonb))
           || (select to_jsonb(s) from public.invoice_split(i.id) s)
           order by i.issue_date desc, i.seq desc)
    from public.invoices i
    where i.patient_id = v_pid and i.status <> 'draft' and i.issue_date >= current_date - 730), '[]'::jsonb);
end;
$$;

-- One invoice in the shape the invoice PDF needs. Internal notes on payments and claims are left out.
create or replace function public.go_invoice(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pid uuid := public.my_patient_id();
  v_inv public.invoices;
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  select * into v_inv from public.invoices where id = p_invoice_id and patient_id = v_pid and status <> 'draft';
  if not found then
    raise exception 'Invoice not found';
  end if;
  return to_jsonb(v_inv) || jsonb_build_object(
    'invoice_lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.position) from public.invoice_lines l where l.invoice_id = v_inv.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'notes' - 'created_by' order by p.paid_on, p.created_at) from public.payments p where p.invoice_id = v_inv.id), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(to_jsonb(c) - 'notes' - 'created_by' order by c.submitted_on) from public.claims c where c.invoice_id = v_inv.id), '[]'::jsonb),
    'split', (select to_jsonb(s) from public.invoice_split(v_inv.id) s),
    'proofs', coalesce((
      select jsonb_agg(jsonb_build_object('id', pp.id, 'amount_cents', pp.amount_cents, 'paid_on', pp.paid_on, 'reference', pp.reference,
                                          'status', pp.status, 'reply', pp.reply, 'created_at', pp.created_at) order by pp.created_at desc)
      from public.payment_proofs pp where pp.invoice_id = v_inv.id), '[]'::jsonb));
end;
$$;

-- The practice's current bank details, for paying
create or replace function public.go_bank_details()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_patient_id() is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  return (select jsonb_build_object('practice_name', s.practice_name, 'bank_name', s.bank_name, 'account_name', s.account_name,
                                    'account_no', s.account_no, 'branch_code', s.branch_code, 'account_type', s.account_type)
          from public.practice_settings s where s.id = 1);
end;
$$;

-- Register proof of payment and get the path to upload the file to
create or replace function public.go_add_payment_proof(p_invoice_id uuid, p_amount_cents bigint, p_paid_on date, p_reference text,
                                                       p_note text, p_file_type text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_pid   uuid := public.my_patient_id();
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
  v_id    uuid := gen_random_uuid();
  v_path  text;
begin
  if v_pid is null then
    raise exception 'This login isn''t linked to a patient. Contact the practice.';
  end if;
  if not exists (select 1 from public.invoices where id = p_invoice_id and patient_id = v_pid and status = 'issued') then
    raise exception 'Proof of payment can only be sent for one of your open invoices';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter the amount you paid';
  end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 then
    raise exception 'Enter the date you paid (not in the future)';
  end if;
  if coalesce(p_file_type, '') not in ('jpg', 'pdf') then
    raise exception 'Send a photo or a PDF of the proof of payment';
  end if;
  if (select count(*) from public.payment_proofs where invoice_id = p_invoice_id and status = 'received') >= 3 then
    raise exception 'You''ve already sent proof for this invoice. We''ll check it and update the invoice.';
  end if;
  v_path := v_pid::text || '/' || v_id::text || '.' || p_file_type;
  insert into public.payment_proofs (id, patient_id, invoice_id, amount_cents, paid_on, reference, note, storage_path, file_type)
  values (v_id, v_pid, p_invoice_id, p_amount_cents, p_paid_on, nullif(btrim(coalesce(p_reference, '')), ''), nullif(btrim(coalesce(p_note, '')), ''),
          v_path, p_file_type);
  return v_path;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff (admin app)
-- ---------------------------------------------------------------------------

create or replace function public.payment_proof_list(p_open_only boolean default true)
returns table (id uuid, patient_id uuid, patient_name text, file_no text, patient_phone text, invoice_id uuid, invoice_number text,
               invoice_total_cents bigint, patient_owes_cents bigint, amount_cents bigint, paid_on date, reference text, note text,
               storage_path text, file_type text, status text, reply text, payment_id uuid, created_at timestamptz,
               reviewed_at timestamptz, reviewed_by_name text)
language sql stable security definer set search_path = public as $$
  select pp.id, p.id, concat_ws(' ', coalesce(nullif(p.preferred_name, ''), p.first_name), p.last_name), p.file_no, p.phone,
         i.id, i.number, i.total_cents, (select s.patient_owes_cents from public.invoice_split(i.id) s),
         pp.amount_cents, pp.paid_on, pp.reference, pp.note, pp.storage_path, pp.file_type, pp.status, pp.reply, pp.payment_id,
         pp.created_at, pp.reviewed_at, (select st.display_name from public.staff st where st.user_id = pp.reviewed_by)
  from public.payment_proofs pp
  join public.patients p on p.id = pp.patient_id
  join public.invoices i on i.id = pp.invoice_id
  where public.is_staff() and (pp.status = 'received' or (not p_open_only and pp.created_at >= now() - interval '180 days'))
  order by (pp.status = 'received') desc, case when pp.status = 'received' then pp.created_at end, pp.created_at desc;
$$;

-- The money is in the bank: record the payment against the invoice and mark the proof accepted, in one step
create or replace function public.accept_payment_proof(p_proof_id uuid, p_amount_cents bigint, p_paid_on date,
                                                       p_method public.payment_method default 'eft')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_proof public.payment_proofs;
  v_pay   uuid;
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  select * into v_proof from public.payment_proofs where id = p_proof_id for update;
  if not found then
    raise exception 'Proof of payment not found';
  end if;
  if v_proof.status <> 'received' then
    raise exception 'This proof of payment has already been dealt with';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter the amount received';
  end if;
  insert into public.payments (invoice_id, payer, paid_on, amount_cents, method, reference, notes)
  values (v_proof.invoice_id, 'patient', coalesce(p_paid_on, v_proof.paid_on), p_amount_cents, coalesce(p_method, 'eft'),
          coalesce(v_proof.reference, 'Proof of payment (KN Physio Go)'), 'From proof of payment sent in KN Physio Go')
  returning id into v_pay;
  update public.payment_proofs set status = 'accepted', payment_id = v_pay, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_proof_id;
  return v_pay;
end;
$$;

create or replace function public.decline_payment_proof(p_proof_id uuid, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Not allowed';
  end if;
  if btrim(coalesce(p_reply, '')) = '' then
    raise exception 'Write a short message for the patient: they''ll see it in the app';
  end if;
  update public.payment_proofs set status = 'not_found', reply = btrim(p_reply), reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_proof_id and status = 'received';
  if not found then
    raise exception 'This proof of payment has already been dealt with';
  end if;
end;
$$;

revoke execute on function public.go_may_upload_proof(text) from public, anon;
revoke execute on function public.go_invoices() from public, anon;
revoke execute on function public.go_invoice(uuid) from public, anon;
revoke execute on function public.go_bank_details() from public, anon;
revoke execute on function public.go_add_payment_proof(uuid, bigint, date, text, text, text) from public, anon;
revoke execute on function public.payment_proof_list(boolean) from public, anon;
revoke execute on function public.accept_payment_proof(uuid, bigint, date, public.payment_method) from public, anon;
revoke execute on function public.decline_payment_proof(uuid, text) from public, anon;
grant execute on function public.go_may_upload_proof(text) to authenticated;
grant execute on function public.go_invoices() to authenticated;
grant execute on function public.go_invoice(uuid) to authenticated;
grant execute on function public.go_bank_details() to authenticated;
grant execute on function public.go_add_payment_proof(uuid, bigint, date, text, text, text) to authenticated;
grant execute on function public.payment_proof_list(boolean) to authenticated;
grant execute on function public.accept_payment_proof(uuid, bigint, date, public.payment_method) to authenticated;
grant execute on function public.decline_payment_proof(uuid, text) to authenticated;
