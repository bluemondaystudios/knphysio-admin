// KN Physio Go logins: a patient signs in with their cellphone number or email. A cellphone number becomes an
// address that never receives mail, so Supabase's email login can be used: 082 123 4567 -> 27821234567@phone.knphysio.online
// Keep in step with go_login_email() in supabase/migrations/0012_patient_app.sql.

export const GO_PHONE_DOMAIN = 'phone.knphysio.online';
export const GO_APP_URL = 'https://app.knphysio.online';

export function goLoginEmail(login: string): string | null {
  const v = login.trim().toLowerCase();
  if (v.includes('@')) return v;
  const d = v.replace(/\D/g, '');
  if (/^0\d{9}$/.test(d)) return `27${d.slice(1)}@${GO_PHONE_DOMAIN}`;
  if (/^27\d{9}$/.test(d)) return `${d}@${GO_PHONE_DOMAIN}`;
  return null;
}

/** A temporary password that's easy to read out over WhatsApp: three words-ish chunks and digits, no look-alikes. */
export function temporaryPassword(random: () => number = Math.random): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const pick = (s: string, n: number) => Array.from({ length: n }, () => s[Math.floor(random() * s.length)]).join('');
  return `${pick(letters, 4)}-${pick(digits, 4)}-${pick(letters, 4)}`;
}

/** The WhatsApp message with their sign-in details. */
export function goWelcomeText(o: { firstName: string; login: string; password: string; practiceName: string }): string {
  return `Hi ${o.firstName}, welcome to KN Physio Go, ${o.practiceName}'s app for your home visits and exercises. Open ${GO_APP_URL} and sign in with ${o.login} and the temporary password ${o.password}. You'll choose your own password straight away.`;
}

/** The WhatsApp message after a password reset. */
export function goResetText(o: { firstName: string; login: string; password: string }): string {
  return `Hi ${o.firstName}, here's a new temporary password for KN Physio Go: ${o.password} (sign in at ${GO_APP_URL} with ${o.login}). You'll choose your own password straight away.`;
}

/** What to show when the go-login helper (Supabase Edge Function) isn't there yet. */
export const GO_HELPER_MISSING = "The login helper isn't set up in Supabase yet, so this can't be done from here. Create the login yourself in Supabase (steps below), or ask the developer to set up the helper.";

/** When the helper exists but no readable reply came back (no connection, or it failed before answering). */
export const GO_HELPER_NO_REPLY = "Couldn't get a reply from the login helper. Check your connection and try again. If it keeps happening, ask the developer to look at the go-login function's Logs in Supabase.";
