# KN Physio Administrative: build context

(The app is called **KN Physio Administrative**: “Administrative” under the logo, by the developer's choice.)

Handoff document for **KN Physio Administrative**, the in-house patient records, treatment, billing and practice records system for Kabelo Nyalungu Physiotherapy. It's built by Blue Monday Studios (GitHub org `bluemondaystudios`) **from the Vitastar Records code** (`bluemondaystudios/vitastar-admin`), reusing its stack, CI and conventions. Decisions below were made with the developer; don't reopen them unless the developer asks. Items marked **[CONFIRM]** still need an answer.

---

## 1. The practice and the people

- **Practice:** Kabelo Nyalungu Physiotherapy, a one-physiotherapist practice at **Vita Star Medical Centre**, K90 Centre, Cnr North Rand & Rondebult Rd, Jansen Park, Boksburg, 1459 **[CONFIRM suite]**, plus **home visits**. 082 310 5343 · kabelonyalungu7@gmail.com. Practice number (Pr) **1204459**.
- **Physiotherapist:** Kabelo Nyalungu, BSc Physiotherapy (SMU/MEDUNSA); FIFA Diploma in Football Medicine, BokSmart, dry needling, taping.
- **Focus:** back and neck pain (musculoskeletal), sports injuries, neurological rehab, orthopaedic and joint conditions, post-surgical rehab.
- **Patients:** cash and medical aid.
- **Public website:** https://knphysio.online, from repo `edwardmawela222/knphysio` (static, GitHub Pages). Its **online booking** reads and writes **Kabelo's Google Calendar** through a Google Apps Script web app (`google-apps-script/` in that repo): Mon–Sat 09:00–18:00, one-hour slots, first come first served, max 2 upcoming bookings per phone number.
- **Users:** Kabelo (clinician, admin; login `knphysio@bluemondaystudios.co.za`) and the developer (reception, admin, `admin@bluemondaystudios.co.za`; can't read clinical notes). The reception role exists if he ever hires one.
- **Built from:** `bluemondaystudios/vitastar-admin` (Vitastar Records 1.0.1, live for the GP practice in the same building), adapted for physiotherapy. Separate repo, separate database: the two practices are separate responsible parties under POPIA.
- **Developer:** Blue Monday Studios. Explain choices in plain language; the developer shares updates with a non-technical client.

## 2. The product

Custom software paid for **once**, with no software subscription: patient records, clinical notes, treatment and progress, home exercise programmes, referral letters, billing and claims, expenses, and the tax-year records. The only running cost is database hosting, which the practice pays directly to Supabase (section 3).

**Goals**
1. A patient register: find any patient in seconds by name, ID number, phone or file number.
2. Medical aid details per patient: scheme, plan, member number, dependant code, main member.
3. Clinical notes per visit, typed or uploaded (lab results, referrals, scripts, scanned notes), visible to clinicians only.
4. **Billing:** invoices per visit for cash and medical aid patients (tariff, ICD-10 and NAPPI codes per line), and payments.
5. **Claims tracking:** what was submitted to each scheme, what it paid or rejected, and the shortfall the patient owes.
6. **Expenses** with receipt photos, and a **tax-year pack** for SARS or an accountant (port from EDRAM).
7. An **appointments diary** (separate from Google Calendar; see Decisions).
8. **Treatment plans and progress:** diagnosis, goals, planned sessions, and outcome scores (pain, range of motion, function) charted over time.
9. **Home exercise programmes:** pick exercises with sets, reps and notes; send the patient a PDF or WhatsApp.
10. **Referrals:** who referred the patient (e.g. a GP), and a progress/discharge report letter back as a PDF.
11. Keep records confidential, unaltered, and for as long as the law requires.

**Non-goals (for now)**
- **Electronic claim submission.** That needs a licensed switching house (Healthbridge, MediKredit, Altron). Claims are submitted on each scheme's own portal and tracked here.
- Payroll, full double-entry accounting, e-prescribing, a patient portal, and lab integrations.

**VAT:** the practice isn't VAT-registered, but VAT is a **setting** (`practice_settings.vat_registered`, `vat_no`, `vat_rate_bp`). Off: the document says **INVOICE** and shows no VAT. On: it says **TAX INVOICE**, shows the practice VAT number, and adds VAT (15%) to the subtotal. An invoice takes the setting in force on the day it's issued, and keeps it forever (`seller_snapshot`). Turning VAT on requires a VAT number.

## 3. Decisions

| Decision | Choice | Why |
|---|---|---|
| App type | PWA, like EDRAM and Vitastar | Works on Kabelo's phone, a tablet in the treatment room, or a laptop; no app store |
| Layout | Phone and desktop: bottom tabs on phones, a left rail from 900px | He works between the clinic and home visits |
| Repo | `bluemondaystudios/knphysio-admin` (public: code only) | No patient data or secrets ever go in Git |
| Address | `admin.knphysio.online` (confirmed) | Separate origin from the public site |
| Hosting | GitHub Pages via Actions | Free |
| Backend | **A new Supabase project in Kabelo's name, free plan for now**, moving to **Pro** once he's satisfied (developer's decision). Project `zgaolfrbyjciaoawulxm` | While on free: no restorable backups, so the in-app **Backup** (download everything, as in EDRAM) is the practice's only copy; the project pauses after about a week of inactivity; storage is about 1 GB. Pro adds daily backups and no pausing (about US$25/month; check current pricing) |
| Region | Closest Supabase region on offer. If outside South Africa, it's a cross-border transfer of health information (POPIA s72); Supabase's DPA covers it. Tell the practice **[CONFIRM]** | |
| Users | Staff allowlist (`staff`) with a **role** (`clinician` or `reception`) and an **admin** flag. Sign-ups off. In practice: Kabelo + the developer | Same model as Vitastar; ready if he hires reception |
| Diary | **Google Calendar stays Kabelo's main diary** and the website keeps booking into it. The app's own diary (from Vitastar) is separate (developer's decision) | Don't change the website booking without asking |
| Visit types | At the clinic, **home visit**, video call, phone call (`encounter_kind` has `home_visit`) | Home visits are part of the service |
| Sign-in | Email + password. The **authenticator app code (TOTP MFA) is a setting** (`practice_settings.require_mfa`, Settings → Security), **off for now** (developer's decision, migration `0007_mfa_switch.sql`). When on, the database refuses everything without the second step (`aal2`), via `mfa_ok()` | Health data: turn it on once real patient records are in |
| Idle sign-out | After `idle_sign_out_minutes` (default 15) without activity | Shared or lost devices |
| Connectivity | Online-only for data; the app shell opens offline. Expense capture may work offline later (as EDRAM) | Health data shouldn't sit in a browser's offline store |
| Numbers | Patient files `KN-00001`; invoices `INV-0001` **[CONFIRM prefixes]**. Payment terms 7 days. Diary Mon–Sat 09:00–18:00, one-hour slots (as on the website) | |

## 4. Architecture

Same as Vitastar (and EDRAM): a React + Vite + TypeScript PWA on GitHub Pages; Supabase for Auth, Postgres and Storage. **Business rules live in the database** (`supabase/migrations/0001_init.sql`), not only in the UI:

- **Access:** `is_staff()`, `is_clinician()` and `is_admin()` all require an active staff row **and** `mfa_ok()` (`aal2`, or the practice has `require_mfa` off). `whoami()` works before MFA, so the app can tell someone they aren't set up yet.
- **No self-escalation:** nobody can change their own role, admin flag or active state (`guard_staff`). An admin therefore can't make themselves a clinician to read notes.
- **Clinical information** (`patient_clinical`, `clinical_notes`, `documents`) has **no table grants**. It's read and written only through security-definer functions, which check the role and **log each access** in `access_log`:
  - `patient_clinical_record(patient_id)` → `{summary, notes}`; others' unsigned drafts stay private
  - `save_clinical_summary(...)`, `save_note(...)`, `sign_note(id)`, `delete_draft_note(id)`
  - `add_document(...)` registers a file and returns its `storage_path`; **then** the app uploads to that path
  - `patient_documents(patient_id)`: clinicians see everything (logged); reception sees administrative kinds only
  - `log_document_open(id)`: call it before opening a file
- **Signed notes are permanent.** Corrections are addenda (`amends_note_id`). The database sets `signed_at`.
- **Documents are never changed or deleted.** Storage bucket `patient-files` is private. Uploads are allowed only to registered paths; reception can open administrative kinds only. Bucket `receipts` holds expense slips.
- **Billing**, as in EDRAM: gap-free numbers from the hidden `counters` table; issued invoices frozen; void with a reason (blocked while payments or claims exist); payments and claims only on issued invoices; totals and VAT calculated by the database. A `medical_aid` invoice needs a membership of the same patient and an ICD-10 code on every line.
- **Logs:** `audit_log` records every change. Rows from clinical tables are flagged `clinical`, and admins see those only if they're also clinicians. `access_log` records every look at clinical information. Both are readable by admins only.
- **Never deleted:** patients (archive), medical aid memberships (end-date with `valid_to`), expenses (soft delete), documents, and files.

## 5. Tech stack

React 19, Vite, TypeScript (strict), React Router (**hash router**), `@supabase/supabase-js` v2 (PKCE), TanStack Query, react-hook-form + zod, jsPDF + autotable, fflate, vite-plugin-pwa, Vitest. Font: the system font, as on the website (no web fonts). Plain CSS with custom properties.

**Brand tokens** (from knphysio.online, Tailwind blues): blue `#1D4ED8` (main action, `--navy`), navy `#0B1D4F` (top bar, sign-in, `--navy-deep`), light blue `#60A5FA` (accent, `--gold`), `#DBEAFE`, paper `#F9FAFB`, ink `#1F2937`, line `#E5E7EB`. Token names are kept from Vitastar so the CSS is shared. Logo: `src/assets/logo.png` (`images/logo1.png` from the website, 256px; ask for a higher-resolution one). Icons: `node scripts/make-icons.mjs`.

**Access-log noise:** every load of `patient_clinical_record` is logged, so its query has `staleTime` 60s and no refetch on window focus. Don't add refetches casually.

**Forms:** save errors are shown from the mutation's error state; wrap `mutateAsync` in `attempt()` (src/lib/attempt.ts) so a failed save never becomes an unhandled rejection.

**Gotchas carried over from EDRAM:** jsPDF can't draw the special spaces `Intl` uses in `en-ZA` amounts (use `plainSpaces`); inputs at 16px or more; `inputmode` for amounts and phones. **MFA re-checks** are keyed on the session's `aal`, not the token: the browser refreshes the token when you return from the authenticator app, and keying on the token restarted enrolment with a new QR code (fixed in 1.0.1; `e2e/phase0.cjs` guards it). **Also:** Supabase returns the MFA QR code as an unencoded SVG data URL; `safeSvgDataUrl()` re-encodes it. **Supabase refuses `DELETE`/`UPDATE` without `WHERE`** (safeupdate), even inside functions: use `where true` to mean every row. `db_tests.sql` checks every function for it, and the fake refuses a `WHERE`-less delete (migration `0011_icd10_import_fix.sql` fixed the ICD-10 import).

## 6. Repo layout

```
src/lib/            supabase, money, dates, phone, roles, idle, greeting (+ tests)
src/features/auth/  sign-in, MFA enrol/challenge, RequireAuth, StaffContext, idle sign-out
src/features/       dashboard, patients, billing, more (later: clinical, appointments, expenses, reports, settings, staff)
src/ui/             AppShell, Logo, Icon, Sheet, EmptyState, PageHeader, Field
src/styles/         tokens.css, base.css, app.css
supabase/migrations 0001_init.sql (schema and rules), 0002_grants.sql (exact rights for `authenticated`; nothing for anon)
supabase/functions  go-login (Edge Function: create and reset KN Physio Go logins; SETUP.md section 6)
supabase/tests      supabase_stub.sql (fake auth/storage; NEVER run on the real project), db_tests.sql
scripts/            db-test.sh, make-icons.mjs
e2e/phase0.cjs      headless walkthrough of sign-in and MFA against a fake Supabase, saves screenshots/
e2e/phase1.cjs      patients, medical aid, documents, settings, staff, as doctor and reception (uses e2e/fakeSupabase.cjs)
e2e/phase2.cjs      visits, clinical summary, notes, addenda, ICD-10, access log, and reception's limits
e2e/phase3.cjs      ICD-10 import, price list, cash and medical aid invoices, claims, payments, PDF, void, VAT
e2e/phase4.cjs      expenses, reports, export pack and backup (opens the ZIPs and checks their contents)
e2e/phase5.cjs      diary: booking, clash warning, check-in, registering a caller, cancel/delete, week view, hours
e2e/phase6.cjs      treatment plans and outcome scores with charts (physio phase 1)
e2e/phase7.cjs      exercise library, home programmes, PDF and sending (physio phase 2)
e2e/phase8.cjs      referring practitioners, referred-by, progress and discharge letters (physio phase 3)
e2e/go-access.cjs   KN Physio Go logins: create, send details (again), reset; the access list; or create in Supabase and link
e2e/go-requests.cjs home visit requests from KN Physio Go: Today card, book into the diary, decline
e2e/go-exercises.cjs ticks and pain check-ins from KN Physio Go: clinical record, Check-ins, the Today card
e2e/go-payments.cjs proof of payment from KN Physio Go: Today card, open, record the payment, not received
(The walkthroughs' test patients and wording come from Vitastar; they check the shared features.)
```

## 7. Setup (developer)

Step by step, with direct links to this project's Supabase screens (`zgaolfrbyjciaoawulxm`): **[SETUP.md](SETUP.md)**. The database goes in as one paste: `supabase/setup/all-migrations.sql` (generated by `npm run build:setup-sql`; `npm run test:db` checks it's up to date and passes every check), then `supabase/setup/add-first-staff.sql` (by email). From a phone, use `supabase/setup/run-from-github.sql` instead: ~20 lines that make the database download `all-migrations.sql` (pinned to a commit) with the `http` extension and EXECUTE it in one DO block (tested: EXECUTE of the whole file passes every check). **When migrations change, update the commit hash in that file** to the commit that last changed `all-migrations.sql`.


1. **Supabase:** project `zgaolfrbyjciaoawulxm`, in Kabelo's name, free plan for now (Pro later). Auth: Email on, **sign-ups off**, TOTP enabled (whether the app asks for it is the in-app switch). Site URL is the app's address. Add each staff user under Auth → Users.
2. **Database:** run the migrations in order (`0001_init.sql`, `0002_grants.sql`, `0003_patients_and_staff.sql`, `0004_billing.sql`, `0005_records.sql`, `0006_diary.sql`, `0007_mfa_switch.sql`, `0008_treatment.sql`, `0009_exercises.sql`, `0010_referrals.sql`, `0011_icd10_import_fix.sql`, `0012_patient_app.sql`, `0013_visit_requests.sql`, `0014_go_exercises.sql`, `0015_go_progress.sql`, `0016_go_payments.sql`, `0017_go_password_reset.sql`, `0018_go_access_list.sql`, `0019_go_login_lookup.sql`) in the SQL editor. Then deploy the Edge Function `supabase/functions/go-login` (SETUP.md section 6). Then add staff:
   ```sql
   insert into public.staff (user_id, display_name, role, is_admin, hpcsa_no) values
     ('<kabelo-user-id>', 'Kabelo Nyalungu', 'clinician', true, '<HPCSA no>'),
     ('<developer-user-id>', 'Blue Monday Studios', 'reception', true, null);
   ```
   The developer is **not** a clinician, so it can't read clinical notes. Once the practice is set up, consider removing the developer's admin flag.
   After that, admins add further staff in the app (More → Staff → Add) using the email of a login created in Supabase.
3. **GitHub:** Settings → Pages → Source: GitHub Actions; custom domain. Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. **DNS** (where knphysio.online is managed): CNAME `admin` → `bluemondaystudios.github.io`.
5. **Lost phone:** in the Supabase dashboard, remove the user's MFA factor (Auth → Users → user → factors) and revoke their sessions. They set up the authenticator again at next sign-in.

## 8. Security and law (general guidance, not legal advice)

- **POPIA:** health information is special personal information. Providers may process it for treatment (s32). The practice is the responsible party; Supabase is an operator (s21 agreement: its DPA). Report breaches (s22). No patient data in Git, logs, analytics or error trackers.
- **HPCSA record-keeping (Booklet 9):** generally at least 6 years after the last visit; for minors, until age 21; longer in some cases. Nothing is ever deleted. **[CONFIRM with the practice]**
- The browser only has the publishable key. `noindex`, `robots.txt` with `Disallow: /`, and `no-referrer`.

## 9. Phases

**Inherited from Vitastar Records 1.0.1** (all working, all tests passing here): sign-in (authenticator switch, off), roles, patients and medical aid, documents, visits, clinical summary, notes (sign, addenda), access log, billing and claims, ICD-10 import, price list, expenses, tax-year reports and export pack, backup, appointments diary. See `bluemondaystudios/vitastar-admin` CLAUDE.md for how each works; the code is the same here except for the changes listed.

- **Phase 0 (done): the KN Physio version.** Rebranded (name, logo, blues, system font), practice defaults (name, address, phone, email, Pr 1204459, `KN-` file numbers, 7-day terms), **home visit** visit type, diary Mon–Sat 09:00–18:00 with one-hour slots (45/60-minute slots allowed), physio ICD-10 starter list, physio expense labels, PDF in KN Physio blue. Database checks, unit tests and all walkthroughs pass.
- **Phase 1 (done): treatment plans and progress.** Migration `0008_treatment.sql`: `treatment_plans` (condition, ICD-10, goals, planned sessions, started, status active/completed/discharged, ended date, outcome summary; ended plans are frozen until reopened) and `outcome_measures` (pain 0–10, range of motion in degrees with side, functional scores ODI, NDI, LEFS, QuickDASH, PSFS, TUG, 6MWT; ranges checked by the database). No table grants: read through `patient_clinical_record()` (now also returns `plans`, with `sessions_done` counted from visits in the plan's dates, and `measures`), written through `save_plan()`, `set_plan_status()`, `add_measures()` (one session's scores in one call) and `delete_measure()` (only the recorder, within 24 hours, for typos; the audit log keeps it). Clinician-admin backups include both. App: Treatment plan and Progress sections on the clinical record (plan card with “Session X of Y” bar, edit, complete or discharge, reopen; “+ Add scores” sheet with a 0–10 pain row, movements prefilled from last session, functional scales); one small line chart per measure and side (single blue series, latest value labelled, change in words, crosshair and tooltip on touch or hover, plus a table view). Logic in `src/lib/progress.ts` (tested); walkthrough `e2e/phase6.cjs`.
- **Phase 2 (done): home exercise programmes.** Migration `0009_exercises.sql`: `exercises` (the library: name unique ignoring case, body area, instructions, usual sets/reps/hold/frequency, optional picture; clinicians only through RLS; never deleted, retired with `active = false`), `home_programmes` and `home_programme_items` (clinical: no grants; each item copies the exercise's name, instructions and picture when added, so later library edits don't change what a patient was given), `save_programme()` (replaces the item list; the audit log keeps the old one), `set_programme_status()` (active/stopped; stopped ones can't be edited), `record_programme_shared()` (logs `share_programme` in access_log and stamps `last_shared_at`). `patient_clinical_record()` now also returns `programmes` with `items`; clinician backups include them; `exercises` is in the backup tables. Storage bucket `exercise-images` (private, `{exercise_id}.jpg`, clinicians only, no delete). App: More → Exercise library (clinicians: search, body-area filter, picture, retire; a one-tap **starter list** of 27 common exercises in `src/lib/exercises.ts`, which Kabelo should review and reword in his own teaching words), Home exercises section on the clinical record (send to patient via the share sheet, or download plus an Open WhatsApp link; PDF; edit; stop), programme editor (`/patients/:id/programmes/new|:programmeId`: pick from the library or add a one-off, dose per patient, per-patient notes and instructions, reorder). PDF: `src/lib/pdf/programmePdf.ts` (KN Physio header, pictures, dose in blue, safety line in the footer). Walkthrough `e2e/phase7.cjs`.
- **Phase 3 (done): referrals and report letters.** Migration `0010_referrals.sql`: `referrers` (referring practitioners: name, profession, practice, practice no., phone, email, address; any staff member adds or edits; never deleted, `active = false`), `patients.referrer_id` (administrative: reception records it on the patient form, shown on the patient page) and `treatment_plans.referrer_id` (`save_plan()` gains `p_referrer_id`; a new plan takes the patient's referrer). `report_letters` (clinical: no grants; `kind` progress/discharge; created once by `create_report_letter()` with a frozen `snapshot` of practice, physio (name, HPCSA no.), patient, referrer, plan with sessions and first/last visit, first and latest outcome score per measure, and the physio's text: findings, treatment, progress, recommendations; a guard trigger refuses any change but `last_sent_at`, and any delete), `record_letter_sent()`; writing and sending are logged (`create_report`, `send_report`). `patient_clinical_record()` returns `letters`; clinician backups include them; `referrers` is in the backup tables. App: More → Referring practitioners; a `ReferrerPicker` (select plus “+ New” in a portalled sheet, so it works inside other forms); “Write report” on a plan card (progress for active plans, discharge for ended ones); letter editor (`/patients/:id/letters/new?plan=`) with a preview of the scores; Letters section on the clinical record (Send via the share sheet, or download plus an email link to the referrer; PDF). PDF: `src/lib/pdf/letterPdf.ts`, printed only from the snapshot. Wording: `src/lib/letters.ts` (tested). Walkthrough `e2e/phase8.cjs`. Kabelo's HPCSA number goes on letters once it's on his staff record (More → Staff).
- **KN Physio Go, the patients' app (done: phases 0–4; developer's decision).** Kabelo's work is moving to home visits, so patients get their own app, **KN Physio Go** at `app.knphysio.online` (repo `bluemondaystudios/knphysio-go`), on **this same database**. This admin app stays as it is. Migration `0012_patient_app.sql` (phase 0): `patient_accounts` (a login linked to a patient file; no grants), `go_login_email()` (an SA cellphone number becomes `27XXXXXXXXX@phone.knphysio.online`, an address that never receives mail, so Supabase's email login works without email; same rule in `src/lib/goLogin.ts`), `my_patient_id()`, admin `link_patient_account()` / `set_patient_account_active()`, staff `patient_account_status()`, and the patient-only `go_me()`, `go_password_changed()`, `go_visits()` (own bookings, no internal notes). Patients are never staff: a staff login can't be linked and a patient login can't become staff (trigger); every existing policy and function stays closed to them. Process: the developer creates the login in Supabase (Users → Add user, temporary password, Auto confirm), an admin links it on the patient page (**KN Physio Go** section: login, copyable email and suggested password, Link, then a WhatsApp with the sign-in details; remove or restore access); the patient must choose their own password at first sign-in. Walkthrough `e2e/go-access.cjs`. **Go phase 1 (done): asking for a home visit.** Migration `0013_visit_requests.sql`: `visit_requests` (patient, preferred day Mon–Sat up to 90 days ahead, time of day morning/afternoon/late/any, address, reason, phone; status waiting/booked/declined/withdrawn; `reply` is the message the patient sees; staff can read, nobody writes directly), `appointments.visit_address` (a visit somewhere other than the patient's address; shown on the appointment sheet; `go_visits()` uses it first), booking source `app` (“KN Physio Go”). Patients: `go_request_visit()` (at most two waiting), `go_withdraw_request()`, `go_requests()`. Staff: `visit_request_list()`, `book_visit_request()` (creates the diary booking and marks the request booked in one step), `decline_visit_request()` (a message is required). App: **Visit requests** (`/requests`, under More, and a card on Today when any are waiting): Book opens the booking form prefilled (day, time from the time of day, home visit, reason; a note for the practice and a message for the patient), then a WhatsApp confirmation; Decline with ready-made replies, then the same message on WhatsApp; an Answered tab. `visit_requests` is in the backup tables. Wording: `src/lib/visitRequests.ts` (tested). Walkthrough `e2e/go-requests.cjs`. **Go phase 2 (done): home exercises.** Migration `0014_go_exercises.sql`: `exercise_sessions` (clinical, no grants: one tick per programme per day, with how it felt easy/ok/hard and an optional note), `go_programmes()` (the patient's active programmes with items and six weeks of ticks), `go_log_session()` / `go_undo_session()` (own active programme, today or up to 7 days back), a storage policy so a patient can open only the pictures in their own active programmes (`go_can_see_exercise_image()`), `patient_clinical_record()` returns each programme's `sessions`, clinician `programme_adherence()` (logged as `view_adherence`), clinician backups include `exercise_sessions`. App: each active programme card shows what was ticked off in KN Physio Go (summary, 14-day dots, the patient's comments); **More → Home exercise check-ins** (`/check-ins`, clinicians): every active programme, least done first, and who isn't on the app. Logic: `src/lib/adherence.ts` (tested). Walkthrough `e2e/go-exercises.cjs`. **Go phase 3 (done): progress and a pain check-in.** Migration `0015_go_progress.sql`: `pain_checkins` (clinical, no grants: one per patient per day, 0–10 and a note), `go_pain_checkin()`, `go_progress()` (the patient's plans, active or ended in the last year, with sessions and goals; their scores without the clinician's notes; six months of check-ins), `patient_clinical_record()` returns `checkins`, clinician `recent_pain_checkins()` (logged `view_checkins`) and `high_pain_count()` (a number only, not logged, for Today), clinician backups include `pain_checkins`. App: the Progress section of the clinical record charts "Pain reported in KN Physio Go" with the patient's comments; **More → Check-ins** (was Home exercise check-ins): pain in the last 14 days, worst first, with the change since last time, then home exercises; Today shows "N patients reported high pain (7/10 or more)" for clinicians. Logic: `src/lib/painCheckins.ts` (tested). Walkthrough `e2e/go-exercises.cjs` (now also pain). **Go phase 4 (done): invoices and proof of payment.** Migration `0016_go_payments.sql`: `payment_proofs` (billing, not clinical: staff read, nobody writes directly; patient, invoice, amount, date paid, reference, note, file path and type; status received/accepted/not_found with a reply), private bucket `payment-proofs` (`{patient_id}/{proof_id}.jpg|pdf`; a patient uploads only to a path registered for them and reads only their own; staff read; nobody deletes), `invoice_split()` (who owes what, the database twin of `accountSplit()`), patients' `go_invoices()`, `go_invoice()` (internal notes on payments and claims left out), `go_bank_details()`, `go_add_payment_proof()`, staff `payment_proof_list()`, `accept_payment_proof()` (records the patient's payment in the same step), `decline_payment_proof()` (message required); deleting a payment recorded from a proof puts the proof back in the waiting list. App: **Proof of payment** (`/proofs`, under More for all staff, and a card on Today): open the proof from the private store, **Payment received** (amount and date prefilled, method) or **Not received** (ready-made replies, then WhatsApp), a warning when the amount differs from what's owed, a Dealt with tab. `payment_proofs` is in the backup tables (the files stay in storage). Walkthrough `e2e/go-payments.cjs`. **Go logins from the admin app (done, 1.9.0).** Edge Function `supabase/functions/go-login/index.ts` (one file, pasteable into the Supabase dashboard; `npm:@supabase/supabase-js@2`): `create` makes a confirmed login with a temporary password and links it with `link_patient_account()` as the calling admin (the new login is deleted again if the database refuses), `reset` runs `require_new_password()` (migration `0017_go_password_reset.sql`, admin only) then sets a new temporary password. The secret key is used only for creating logins, setting passwords and finding the linked login; `is_admin()`, linking and the reset flag run with the caller's own sign-in. Logic in an exported `handle(body, deps)`, unit-tested in `src/lib/goLoginFunction.test.ts`, and run under Deno against a stand-in Supabase during development. **1.10.1 fix:** supabase-js must be a plain top-level `import … from 'npm:@supabase/supabase-js@2'` (a run-time `import()` with a variable isn't bundled on deploy, so the live function failed after its first checks and the browser got no readable reply); the tests map that name to the app's copy (`vite.config.ts` alias, `src/denoImports.d.ts`). The whole handler runs inside try, so every failure returns JSON with the CORS headers; CORS allows every header supabase-js sends; the caller's own `apikey` header is used for the as-caller client (newer Supabase keys), and the secret key falls back to `SUPABASE_SECRET_KEYS`. The app tells "not set up" (404) apart from "no reply" (5xx or network). **1.10.2 fix:** newer Supabase projects grant tables to nobody, not even the secret key's `service_role`, so the helper's direct read of `patient_accounts` was refused; it now finds the login through `go_account_user()` (migration `0019_go_login_lookup.sql`, admin only) as the caller, and the secret key is used only for the auth admin calls (create, delete, set password). App: patient page → KN Physio Go → **Create login for …** (shows the temporary password once, then WhatsApp), **Reset password** (new temporary password, then WhatsApp); the manual Supabase steps stay under “Or create the login yourself”, and open by themselves when the helper isn't deployed (404) or the login already exists (409). Walkthrough `e2e/go-access.cjs`. **KN Physio Go access list (done, 1.10.0).** Temporary passwords are never stored, so **Send sign-in details** (patient page, for logins not signed in yet) makes a fresh temporary password through the helper's reset and shows it once with the WhatsApp button; opening that WhatsApp message records `patient_accounts.details_sent_at` (`go_details_sent()`, admin; a reset clears it). Migration `0018_go_access_list.sql` also adds `go_access_overview()` (every current patient with their Go status; any staff) and `details_sent_at` in `patient_account_status()`. App: **More → KN Physio Go access** (`/go-access`, admins; also linked from Settings and the patient page): tiles, then Sign-in details to send, Sent but not signed in (send again), No login yet (search, Create login per row, or Add a number), Using the app, Access removed; details made on the page stay in a Ready to send list. Today shows "N patients need their KN Physio Go sign-in details" for admins. Shared buttons in `src/features/patients/GoSendDetails.tsx`; grouping in `src/lib/goAccess.ts` (tested). Walkthrough `e2e/go-access.cjs`. **KN Physio Go is complete (1.0.0)**; later ideas need confirming first.
- **Later (confirm first):** showing the Google Calendar busy times in the app's diary (read-only, from the website's script), importing existing records.

## 10. Working conventions

Same as EDRAM: work on a feature branch; open a PR and merge only when the developer asks. Before pushing: `npm test`, `npm run typecheck`, `npm run test:db` (local Postgres 16), and screenshots at 390×844 and 1366×768 (`node e2e/phase0.cjs` against `vite preview`). Send the developer screenshots of new screens. Keep secrets out of chat, the repo and logs; ask for credentials through the secure form.

## 11. Open questions for the practice

1. Does he keep existing patient records anywhere that need importing (paper, spreadsheets)?
2. How does he claim from medical aids today, and which physio tariff codes does he use most (for the price list)?
3. When to move from the free plan to Supabase Pro (in his name).
4. The file and invoice prefixes, and the clinic suite number.
5. His HPCSA number and bank details for invoices.
6. Which outcome measures he uses (beyond pain and range of motion), and his common exercises (to seed the library).
7. A higher-resolution logo.
