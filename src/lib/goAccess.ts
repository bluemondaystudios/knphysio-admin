// KN Physio Go access at a glance: which group each patient is in, for More → KN Physio Go access.
import type { GoAccessRow } from './api';

export type GoGroup = 'to_send' | 'waiting' | 'using' | 'removed' | 'none';

export const GROUP_TITLE: Record<GoGroup, string> = {
  to_send: 'Sign-in details to send',
  waiting: 'Sent, not signed in yet',
  using: 'Using the app',
  removed: 'Access removed',
  none: 'No login yet',
};

export function goGroup(r: Pick<GoAccessRow, 'login' | 'active' | 'must_change_password' | 'details_sent_at'>): GoGroup {
  if (!r.login) return 'none';
  if (!r.active) return 'removed';
  if (!r.must_change_password) return 'using';
  return r.details_sent_at ? 'waiting' : 'to_send';
}

/** Rows by group; "to send" oldest link first, "waiting" longest-waiting first, the rest by name. */
export function groupRows(rows: GoAccessRow[]): Record<GoGroup, GoAccessRow[]> {
  const out: Record<GoGroup, GoAccessRow[]> = { to_send: [], waiting: [], using: [], removed: [], none: [] };
  for (const r of rows) out[goGroup(r)].push(r);
  out.to_send.sort((a, b) => (a.linked_at ?? '').localeCompare(b.linked_at ?? ''));
  out.waiting.sort((a, b) => (a.details_sent_at ?? '').localeCompare(b.details_sent_at ?? ''));
  return out;
}

/** Search by name, file number or phone (digits match with or without spaces). */
export function matchesPatient(r: Pick<GoAccessRow, 'patient_name' | 'file_no' | 'phone'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return r.patient_name.toLowerCase().includes(q) || (r.file_no ?? '').toLowerCase().includes(q)
    || (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits));
}
