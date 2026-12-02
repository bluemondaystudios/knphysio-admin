// Home visits asked for in KN Physio Go: wording for the admin app, and the WhatsApp replies.
import { dateOf, dayLabel, timeOf } from './diary';
import type { PreferredTime, VisitRequest, VisitRequestStatus } from './types';

export const PREFERRED_TIME_LABEL: Record<PreferredTime, string> = {
  morning: 'Morning (9–12)',
  afternoon: 'Afternoon (12–3)',
  late: 'Late afternoon (3–6)',
  any: 'Any time',
};

/** The first slot to suggest for the time of day the patient chose. */
export const PREFERRED_TIME_START: Record<PreferredTime, string> = { morning: '09:00', afternoon: '12:00', late: '15:00', any: '09:00' };

export const REQUEST_STATUS_LABEL: Record<VisitRequestStatus, string> = { waiting: 'Waiting', booked: 'Booked', declined: 'Declined', withdrawn: 'Withdrawn' };
export const REQUEST_STATUS_TONE: Record<VisitRequestStatus, 'amber' | 'green' | 'red' | 'grey'> = { waiting: 'amber', booked: 'green', declined: 'red', withdrawn: 'grey' };

/** Ready-made replies for declining; the person can edit them. */
export const DECLINE_PRESETS = [
  "That day is fully booked. Please choose another day in the app, or WhatsApp us and we'll find a time.",
  "We don't do home visits in your area yet. Please WhatsApp us to talk about other options.",
  'Please WhatsApp or call us first so we can understand what you need before we book a visit.',
] as const;

/** "Wed 9 Dec 2026 · Morning (9–12)" */
export function preferredText(r: Pick<VisitRequest, 'preferred_date' | 'preferred_time'>): string {
  return `${dayLabel(r.preferred_date)} · ${PREFERRED_TIME_LABEL[r.preferred_time]}`;
}

/** "today", "yesterday", "3 days ago", from when the request was sent. */
export function askedAgo(createdAt: string, now = new Date()): string {
  const days = Math.floor((startOfDay(now) - startOfDay(new Date(createdAt))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Has the patient asked for somewhere other than the address on their file? */
export function differentAddress(r: Pick<VisitRequest, 'address' | 'patient_address'>): boolean {
  const norm = (s: string | null) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(r.address) !== norm(r.patient_address);
}

export function bookedText(o: { firstName: string; startsAt: string; clinicianName?: string | null; address: string; practiceName: string }): string {
  return `Hi ${o.firstName}, your home visit with ${o.practiceName} is booked for ${dayLabel(dateOf(o.startsAt))} at ${timeOf(o.startsAt)}`
    + `${o.clinicianName ? ` with ${o.clinicianName}` : ''}, at ${o.address}. You'll also see it in KN Physio Go. Please reply if you need to change it.`;
}

export function declinedText(o: { firstName: string; reply: string; practiceName: string }): string {
  return `Hi ${o.firstName}, thank you for your home visit request to ${o.practiceName}. ${o.reply.trim()}`;
}
