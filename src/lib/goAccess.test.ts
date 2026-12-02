import { describe, expect, it } from 'vitest';
import { goGroup, groupRows, matchesPatient } from './goAccess';
import type { GoAccessRow } from './api';

const row = (p: Partial<GoAccessRow>): GoAccessRow => ({
  patient_id: 'p', patient_name: 'Thabo Molefe', file_no: 'KN-00001', phone: '082 123 4567', email: null, registered_at: '2026-12-01',
  login: null, login_email: null, active: null, must_change_password: null, linked_at: null, details_sent_at: null, last_seen_at: null, ...p,
});

describe('KN Physio Go access groups', () => {
  it('puts each patient in one group', () => {
    expect(goGroup(row({}))).toBe('none');
    expect(goGroup(row({ login: 'x', active: true, must_change_password: true }))).toBe('to_send');
    expect(goGroup(row({ login: 'x', active: true, must_change_password: true, details_sent_at: '2026-12-02' }))).toBe('waiting');
    expect(goGroup(row({ login: 'x', active: true, must_change_password: false }))).toBe('using');
    expect(goGroup(row({ login: 'x', active: false, must_change_password: false }))).toBe('removed');
  });

  it('lists the longest-waiting first', () => {
    const g = groupRows([
      row({ patient_id: 'a', login: 'x', active: true, must_change_password: true, linked_at: '2026-12-02' }),
      row({ patient_id: 'b', login: 'x', active: true, must_change_password: true, linked_at: '2026-11-20' }),
      row({ patient_id: 'c' }),
    ]);
    expect(g.to_send.map((r) => r.patient_id)).toEqual(['b', 'a']);
    expect(g.none).toHaveLength(1);
  });

  it('finds patients by name, file number or phone', () => {
    expect(matchesPatient(row({}), 'molefe')).toBe(true);
    expect(matchesPatient(row({}), 'kn-00001')).toBe(true);
    expect(matchesPatient(row({}), '0821234')).toBe(true);
    expect(matchesPatient(row({}), 'lerato')).toBe(false);
    expect(matchesPatient(row({}), '')).toBe(true);
  });
});
