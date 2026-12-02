// Pain the patient reported in KN Physio Go (0–10), as a chart series and in words.
import type { Series } from './progress';
import type { PainCheckin } from './types';

/** The check-ins as one series, so the usual progress chart can draw them. */
export function checkinSeries(checkins: PainCheckin[]): Series {
  return {
    key: 'checkins', kind: 'pain', label: 'Pain', side: null, title: 'Pain reported in KN Physio Go', unit: '/10', scaleMax: 10, better: 'lower',
    points: [...checkins].sort((a, b) => a.checked_on.localeCompare(b.checked_on)).map((c) => ({ date: c.checked_on, value: c.pain, id: c.checked_on })),
  };
}

/** 7 and above is high: it shows in red and counts on Today. */
export const HIGH_PAIN = 7;

export function painTone(pain: number): 'red' | 'amber' | 'green' {
  return pain >= HIGH_PAIN ? 'red' : pain >= 4 ? 'amber' : 'green';
}

/** "4/10, down from 8" */
export function painTrend(last: number, previous: number | null): string {
  if (previous === null) return `${last}/10`;
  if (previous === last) return `${last}/10, same as before`;
  return `${last}/10, ${last < previous ? 'down' : 'up'} from ${previous}`;
}
