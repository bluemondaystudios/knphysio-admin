import { describe, expect, it } from 'vitest';
import { goLoginEmail, goWelcomeText, temporaryPassword } from './goLogin';

describe('KN Physio Go logins', () => {
  it('turns cellphone numbers into the login address, like the database', () => {
    expect(goLoginEmail('082 123 4567')).toBe('27821234567@phone.knphysio.online');
    expect(goLoginEmail('+27 82 123 4567')).toBe('27821234567@phone.knphysio.online');
    expect(goLoginEmail(' Thandi@Example.com ')).toBe('thandi@example.com');
    expect(goLoginEmail('12345')).toBeNull();
  });
  it('makes a readable temporary password', () => {
    let i = 0;
    const seq = () => ((i++ * 0.37) % 1);
    expect(temporaryPassword(seq)).toMatch(/^[a-z]{4}-[2-9]{4}-[a-z]{4}$/);
  });
  it('writes the welcome message', () => {
    expect(goWelcomeText({ firstName: 'Thabo', login: '082 123 4567', password: 'abcd-2345-efgh', practiceName: 'Kabelo Nyalungu Physiotherapy' }))
      .toContain('sign in with 082 123 4567 and the temporary password abcd-2345-efgh');
  });
});

describe('reset message', () => {
  it('gives the new temporary password and where to sign in', async () => {
    const { goResetText } = await import('./goLogin');
    expect(goResetText({ firstName: 'Thabo', login: '082 123 4567', password: 'abcd-2345-efgh' }))
      .toBe("Hi Thabo, here's a new temporary password for KN Physio Go: abcd-2345-efgh (sign in at https://app.knphysio.online with 082 123 4567). You'll choose your own password straight away.");
  });
});
