# Setting up KN Physio Administrative

Supabase project: **`zgaolfrbyjciaoawulxm`** (`https://zgaolfrbyjciaoawulxm.supabase.co`).
Each step links straight to the right screen. Do them in order; most take a minute.

## 1. Supabase project

1. **Plan:** the **free plan** while the practice tries the system out. On the free plan:
   - there are no backups to restore, so **make a backup in the app regularly** (More → Backup; Today reminds admins after 30 days), and keep the ZIP somewhere safe and private;
   - the project **pauses after about a week without use**; restore it from the [dashboard](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm) if that happens;
   - file storage is about **1 GB** (receipts and patient documents).
   Move to **Pro** ([billing](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/settings/billing)) once the practice is happy and relies on it day to day.
2. **Sign-ups off, email on:** [Sign In / Providers](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/providers): turn **off** "Allow new users to sign up"; keep Email on.
3. **Authenticator app (MFA):** leave **TOTP (App Authenticator)** enabled in [Multi-Factor](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/mfa). Whether the app asks for a code is a switch in the app (**More → Settings → Security**), off for now.
4. **Site address:** [URL Configuration](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/url-configuration): Site URL `https://admin.knphysio.online` (or the address you choose).

## 2. Database (one short paste)

1. Open the [SQL editor](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/sql/new).
2. Paste [`supabase/setup/run-from-github.sql`](supabase/setup/run-from-github.sql) (about 20 lines) and press **Run**. The database downloads the full setup file from GitHub and runs it as one transaction: if anything fails, nothing is applied. The last line should show **34** tables created.
   Run it **once**, on this new project only.
   - On a computer you can instead paste all of [`supabase/setup/all-migrations.sql`](supabase/setup/all-migrations.sql). Don't try that on a phone: phones only paste part of a file that long.
   - If it says something "already exists", an earlier attempt got partly in. Stop and ask before running anything else.

## 3. The first two logins

1. [Users](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/users) → **Add user** → **Create new user**, twice: Kabelo and you. Use strong passwords and tick "Auto confirm".
2. Back in the [SQL editor](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/sql/new), paste [`supabase/setup/add-first-staff.sql`](supabase/setup/add-first-staff.sql), put the two emails in, and Run. The last line lists both people.

Everyone else is added later in the app: **More → Staff → Add** (create their login in Users first).

## 4. Connect the app (GitHub)

1. [API keys](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/settings/api-keys): copy the **publishable** key (starts `sb_publishable_`). Never the secret key.
2. [GitHub → Actions variables](https://github.com/bluemondaystudios/knphysio-admin/settings/variables/actions) → **New repository variable**, twice (Variables, not Secrets; both are public by design):
   - `VITE_SUPABASE_URL` = `https://zgaolfrbyjciaoawulxm.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the publishable key
3. [GitHub → Pages](https://github.com/bluemondaystudios/knphysio-admin/settings/pages): Source **GitHub Actions**; Custom domain `admin.knphysio.online`; tick **Enforce HTTPS** once offered.
4. **DNS** (wherever knphysio.online is managed): CNAME `admin` → `bluemondaystudios.github.io`.

The site builds and deploys when the branch is merged into `main`.

## 5. In the app

Sign in, set up the authenticator app, then as Kabelo:
- **More → Settings:** practice number (BHF/PCNS), bank details, check the VAT switch is off.
- **More → Settings → ICD-10 codes:** import the ICD-10 Master Industry Table from the National Department of Health (health.gov.za). Expect roughly 40 000+ codes.
- **More → Price list:** the usual fees with tariff codes.
- **More → Staff:** add reception and any nurses.
- **More → Backup:** make the first backup.

## 6. KN Physio Go login helper (once)

With this in place, an admin creates a patient's KN Physio Go login, or gives them a new temporary password, straight from the patient page (**Create login**, **Reset password**). Without it, those buttons say the helper isn't set up, and the login is created by hand in Supabase instead (the steps are on the same page).

It's a small Supabase **Edge Function** called `go-login`. It holds the project's secret key inside Supabase, so the key never reaches the website. It only works for a signed-in admin, and links logins through the database's own rules.

**From the Supabase dashboard (works on a phone or laptop):**
1. [Edge Functions](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/functions) → **Deploy a new function** → **Via Editor**.
2. Name it exactly `go-login`.
3. Delete the example code, and paste the whole of [`supabase/functions/go-login/index.ts`](supabase/functions/go-login/index.ts) (open it on GitHub, then **Raw**, select all and copy).
4. **Deploy function.**
5. Test: in the admin app, open a test patient → KN Physio Go → **Create login**.

**Or with the Supabase CLI** (on a laptop): `supabase functions deploy go-login --project-ref zgaolfrbyjciaoawulxm`.

If **Create login** says "Invalid JWT" or "Unauthorized", open the function's **Details** in Supabase, switch off **Enforce JWT verification** and save. It's safe: the function asks the database who's calling, and the database refuses anyone who isn't an admin.

When `index.ts` changes in a later version, paste it again (or redeploy with the CLI).

## If a phone is lost

[Users](https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/users) → the person → remove their MFA factor and sign them out everywhere. They set up the authenticator again when they next sign in.
