// How often a patient did their home exercises, from what they ticked off in KN Physio Go.
import { formatDate } from './dates';
import type { ExerciseSession, SessionFeeling } from './types';

export const FEELING_LABEL: Record<SessionFeeling, string> = { easy: 'Easy', ok: 'OK', hard: 'Hard' };

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The last `n` days ending today, oldest first (local dates). */
export function lastDays(n: number, now: Date = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i))));
}

/** Days done within the last `n` days. */
export function doneIn(sessions: ExerciseSession[], n: number, now: Date = new Date()): number {
  const days = new Set(lastDays(n, now));
  return sessions.filter((s) => days.has(s.done_on)).length;
}

/** "today", "yesterday", "4 days ago", or the date */
export function whenDone(dateIso: string, now: Date = new Date()): string {
  const days = lastDays(8, now).reverse();
  const i = days.indexOf(dateIso);
  if (i === 0) return 'today';
  if (i === 1) return 'yesterday';
  if (i > 1) return `${i} days ago`;
  return formatDate(dateIso);
}

/** "Done 4 of the last 7 days · last yesterday · hard twice" */
export function adherenceText(o: { done7: number; lastDone: string | null; hard7?: number }, now: Date = new Date()): string {
  if (!o.lastDone) return 'Not ticked off yet';
  const parts = [`Done ${o.done7} of the last 7 days`, `last ${whenDone(o.lastDone, now)}`];
  if (o.hard7) parts.push(`felt hard ${o.hard7 === 1 ? 'once' : o.hard7 === 2 ? 'twice' : `${o.hard7} times`}`);
  return parts.join(' · ');
}

/** A rough tone for the list: keeping up (5+ of 7), some (2–4), little (0–1). */
export function adherenceTone(done7: number): 'green' | 'amber' | 'red' {
  return done7 >= 5 ? 'green' : done7 >= 2 ? 'amber' : 'red';
}
