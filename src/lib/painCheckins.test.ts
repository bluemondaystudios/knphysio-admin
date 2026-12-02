import { describe, expect, it } from 'vitest';
import { checkinSeries, painTone, painTrend } from './painCheckins';

describe('pain check-ins', () => {
  it('becomes a chart series, oldest first', () => {
    const s = checkinSeries([{ checked_on: '2026-12-02', pain: 4, note: null }, { checked_on: '2026-11-30', pain: 8, note: 'bad' }]);
    expect(s.points.map((p) => [p.date, p.value])).toEqual([['2026-11-30', 8], ['2026-12-02', 4]]);
    expect(s).toMatchObject({ scaleMax: 10, better: 'lower', unit: '/10' });
  });
  it('says how it changed', () => {
    expect(painTrend(4, 8)).toBe('4/10, down from 8');
    expect(painTrend(6, 3)).toBe('6/10, up from 3');
    expect(painTrend(5, 5)).toBe('5/10, same as before');
    expect(painTrend(2, null)).toBe('2/10');
  });
  it('flags high pain', () => {
    expect(painTone(7)).toBe('red');
    expect(painTone(4)).toBe('amber');
    expect(painTone(1)).toBe('green');
  });
});
