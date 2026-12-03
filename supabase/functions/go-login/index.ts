// KN Physio Go: create a patient's login, or give them a new temporary password, from the admin app.
//
// Supabase Edge Function "go-login". Creating or changing a Supabase login needs the project's secret
// (service role) key, which must never be in a website. It stays here, inside Supabase. Everything else runs as
// the signed-in admin, through the database's own rules:
//   * only an admin may call this (is_admin(), checked with the caller's own sign-in);
//   * a new login is linked with link_patient_account(), which refuses staff logins and logins of other patients;
//   * after a reset, require_new_password() makes the patient choose their own password again.
// The admin app calls it with supabase.functions.invoke('go-login', { body }). One file, so it can be pasted into
// the Supabase dashboard (Edge Functions → Deploy a new function → Via editor). Tested in src/lib/goLoginFunction.test.ts.

// A plain import at the top, so Supabase bundles it when the function is deployed (an import built at run time
// isn't bundled and fails). The tests map this name to the app's own copy of supabase-js (vite.config.ts).
import { createClient } from 'npm:@supabase/supabase-js@2';

export type Body =
  | { action: 'create'; patient_id: string; login: string }
  | { action: 'reset'; patient_id: string };

export interface Deps {
  /** Is the caller an active admin (checked as the caller)? */
  isAdmin(): Promise<boolean>;
  /** Create a confirmed login; `exists` when that email is already taken. */
  createUser(email: string, password: string): Promise<{ id: string } | { exists: true }>;
  deleteUser(id: string): Promise<void>;
  /** link_patient_account(), as the caller; throws with the database's message. */
  link(patientId: string, login: string): Promise<void>;
  /** The patient's linked login (go_account_user(), as the caller). */
  account(patientId: string): Promise<{ user_id: string; login_email: string } | null>;
  setPassword(userId: string, password: string): Promise<void>;
  /** require_new_password(), as the caller. */
  requireNewPassword(patientId: string): Promise<void>;
}

export interface Result {
  status: number;
  body: { login_email: string; temporary_password: string } | { error: string };
}

const PHONE_DOMAIN = 'phone.knphysio.online';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same rule as go_login_email() in the database and goLoginEmail() in the admin app. */
export function loginEmail(login: string): string | null {
  const v = login.trim().toLowerCase();
  if (v.includes('@')) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
  const d = v.replace(/\D/g, '');
  if (/^0\d{9}$/.test(d)) return `27${d.slice(1)}@${PHONE_DOMAIN}`;
  if (/^27\d{9}$/.test(d)) return `${d}@${PHONE_DOMAIN}`;
  return null;
}

/** "kxmp-4827-tdhw": easy to read out, no look-alike characters, from a secure random source. */
export function temporaryPassword(randomInts: (n: number) => Uint32Array = (n) => crypto.getRandomValues(new Uint32Array(n))): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const r = randomInts(12);
  const pick = (s: string, from: number, n: number) => Array.from({ length: n }, (_, i) => s[r[from + i]! % s.length]).join('');
  return `${pick(letters, 0, 4)}-${pick(digits, 4, 4)}-${pick(letters, 8, 4)}`;
}

const err = (status: number, error: string): Result => ({ status, body: { error } });
const message = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e));

export async function handle(body: unknown, deps: Deps, makePassword: () => string = () => temporaryPassword()): Promise<Result> {
  const b = (body ?? {}) as Partial<Body> & { login?: unknown };
  if (b.action !== 'create' && b.action !== 'reset') return err(400, 'Unknown action');
  if (typeof b.patient_id !== 'string' || !UUID.test(b.patient_id)) return err(400, 'Patient not found');
  if (!(await deps.isAdmin())) return err(403, 'Only an admin can create or reset KN Physio Go logins');
  const password = makePassword();

  if (b.action === 'create') {
    const login = typeof b.login === 'string' ? b.login.trim() : '';
    const email = loginEmail(login);
    if (!email) return err(400, "Enter the patient's cellphone number (e.g. 082 123 4567) or email");
    const created = await deps.createUser(email, password);
    if ('exists' in created) {
      return err(409, `There's already a login ${email}. If it's this patient's, link it below instead, then use Reset password.`);
    }
    try {
      await deps.link(b.patient_id, login);
    } catch (e) {
      await deps.deleteUser(created.id).catch(() => undefined);   // don't leave an unlinked login behind
      return err(400, message(e));
    }
    return { status: 200, body: { login_email: email, temporary_password: password } };
  }

  const acc = await deps.account(b.patient_id);
  if (!acc) return err(404, 'This patient has no KN Physio Go login yet');
  try {
    await deps.requireNewPassword(b.patient_id);   // first, so a refusal changes nothing
  } catch (e) {
    return err(400, message(e));
  }
  await deps.setPassword(acc.user_id, password);
  return { status: 200, body: { login_email: acc.login_email, temporary_password: password } };
}

// ---------------------------------------------------------------------------
// Running inside Supabase (Deno). Not used by the tests.
// ---------------------------------------------------------------------------

const ALLOWED_ORIGINS = ['https://admin.knphysio.online', 'http://localhost:5173', 'http://localhost:4173'];

type DenoLike = { env: { get(k: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): void };
const deno = (globalThis as unknown as { Deno?: DenoLike }).Deno;

if (deno) {
  deno.serve(async (req: Request) => {
    const origin = req.headers.get('origin') ?? '';
    const cors: Record<string, string> = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]!,
      // The headers Supabase's library sends (as in @supabase/supabase-js/cors)
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    const reply = (r: Result) => new Response(JSON.stringify(r.body), { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method !== 'POST') return reply(err(405, 'Use POST'));
    // Everything below runs inside try, so any failure still comes back as a readable message with the CORS headers
    try {

    // Keys: the public key the app itself sent (always one the project accepts), else Supabase's own; the secret key
    // from the older setting, else the newer SUPABASE_SECRET_KEYS (a JSON list of named keys)
    const named = (name: string): string | undefined => {
      const v = deno.env.get(name);
      if (!v) return undefined;
      try { const o = JSON.parse(v) as Record<string, string>; return o.default ?? Object.values(o)[0]; } catch { return v; }
    };
    const url = deno.env.get('SUPABASE_URL');
    const anon = req.headers.get('apikey') || deno.env.get('SUPABASE_ANON_KEY') || named('SUPABASE_PUBLISHABLE_KEYS');
    const secret = deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || named('SUPABASE_SECRET_KEYS');
    if (!url || !anon || !secret) return reply(err(500, 'The login helper is missing its Supabase keys. Ask the developer to check the function in Supabase.'));
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return reply(err(401, 'Sign in again, then try once more'));
    // As the signed-in admin: the database's rules apply
    const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    // With the secret key: only for creating logins and setting passwords
    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

    const deps: Deps = {
      async isAdmin() {
        const { data, error } = await asCaller.rpc('is_admin');
        return !error && data === true;
      },
      async createUser(email, password) {
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) {
          if (/already (been )?registered|already exists|email_exists/i.test(`${error.message} ${(error as { code?: string }).code ?? ''}`)) return { exists: true };
          throw error;
        }
        return { id: data.user.id };
      },
      async deleteUser(id) {
        await admin.auth.admin.deleteUser(id);
      },
      async link(patientId, login) {
        const { error } = await asCaller.rpc('link_patient_account', { p_patient_id: patientId, p_login: login });
        if (error) throw error;
      },
      async account(patientId) {
        // As the admin, through the database (the secret key can't read the table, by design)
        const { data, error } = await asCaller.rpc('go_account_user', { p_patient_id: patientId });
        if (error) throw error;
        const row = (data as { user_id: string; login_email: string }[] | null)?.[0];
        return row ? { user_id: row.user_id, login_email: row.login_email } : null;
      },
      async setPassword(userId, password) {
        const { error } = await admin.auth.admin.updateUserById(userId, { password });
        if (error) throw error;
      },
      async requireNewPassword(patientId) {
        const { error } = await asCaller.rpc('require_new_password', { p_patient_id: patientId });
        if (error) throw error;
      },
    };

      return reply(await handle(await req.json().catch(() => ({})), deps));
    } catch (e) {
      return reply(err(500, `Something went wrong in the login helper: ${message(e)}`));
    }
  });
}
