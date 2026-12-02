import { describe, expect, it } from 'vitest';
import { adherenceText, adherenceTone, doneIn, lastDays, whenDone } from './adherence';

const now = new Date(2026, 11, 2, 9, 0);

describe('home exercise adherence', () => {
  it('lists the last days, oldest first', () => {
    expect(lastDays(3, now)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
  });
  it('counts days done in a window', () => {
    const s = [{ done_on: '2026-12-02', feeling: 'ok', note: null }, { done_on: '2026-11-26', feeling: 'hard', note: null }, { done_on: '2026-11-20', feeling: 'ok', note: null }] as const;
    expect(doneIn([...s], 7, now)).toBe(2);
    expect(doneIn([...s], 28, now)).toBe(3);
  });
  it('says when, in words', () => {
    expect(whenDone('2026-12-02', now)).toBe('today');
    expect(whenDone('2026-12-01', now)).toBe('yesterday');
    expect(whenDone('2026-11-28', now)).toBe('4 days ago');
    expect(whenDone('2026-11-01', now)).toBe('1 Nov 2026');
  });
  it('sums it up', () => {
    expect(adherenceText({ done7: 4, lastDone: '2026-12-01', hard7: 2 }, now)).toBe('Done 4 of the last 7 days · last yesterday · felt hard twice');
    expect(adherenceText({ done7: 0, lastDone: null }, now)).toBe('Not ticked off yet');
    expect(adherenceTone(6)).toBe('green');
    expect(adherenceTone(3)).toBe('amber');
    expect(adherenceTone(1)).toBe('red');
  });
});
