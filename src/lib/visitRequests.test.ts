import { describe, expect, it } from 'vitest';
import { askedAgo, bookedText, declinedText, differentAddress, preferredText } from './visitRequests';
import { localToIso } from './diary';

describe('visit requests', () => {
  it('describes the day and time of day asked for', () => {
    expect(preferredText({ preferred_date: '2026-12-09', preferred_time: 'morning' })).toBe('Wed 9 Dec 2026 · Morning (9–12)');
    expect(preferredText({ preferred_date: '2026-12-12', preferred_time: 'any' })).toBe('Sat 12 Dec 2026 · Any time');
  });

  it('says how long ago a request came in, by calendar day', () => {
    const now = new Date(2026, 11, 2, 8, 0);
    expect(askedAgo(new Date(2026, 11, 2, 7, 0).toISOString(), now)).toBe('today');
    expect(askedAgo(new Date(2026, 11, 1, 23, 0).toISOString(), now)).toBe('yesterday');
    expect(askedAgo(new Date(2026, 10, 28, 12, 0).toISOString(), now)).toBe('4 days ago');
  });

  it('spots an address other than the one on file, ignoring case and spaces', () => {
    expect(differentAddress({ address: '12 Jacaranda St,  Parkrand', patient_address: '12 jacaranda st, parkrand' })).toBe(false);
    expect(differentAddress({ address: '4 Oak Ave', patient_address: '12 Jacaranda St' })).toBe(true);
    expect(differentAddress({ address: '4 Oak Ave', patient_address: null })).toBe(true);
  });

  it('writes the WhatsApp replies', () => {
    const startsAt = localToIso('2026-12-09', '10:00');
    expect(bookedText({ firstName: 'Thandi', startsAt, clinicianName: 'Kabelo Nyalungu', address: '4 Oak Ave', practiceName: 'KN Physio' }))
      .toBe('Hi Thandi, your home visit with KN Physio is booked for Wed 9 Dec 2026 at 10:00 with Kabelo Nyalungu, at 4 Oak Ave. You\'ll also see it in KN Physio Go. Please reply if you need to change it.');
    expect(declinedText({ firstName: 'Thandi', reply: ' Fully booked that day. ', practiceName: 'KN Physio' }))
      .toBe('Hi Thandi, thank you for your home visit request to KN Physio. Fully booked that day.');
  });
});
