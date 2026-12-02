// Tests for the Supabase Edge Function supabase/functions/go-login (the logic, with stand-ins for Supabase).
import { describe, expect, it } from 'vitest';
import { handle, loginEmail, temporaryPassword, type Deps } from '../../supabase/functions/go-login/index';
import { goLoginEmail } from './goLogin';

const PID = 'a0000000-0000-0000-0000-000000000001';

function deps(over: Partial<Deps> = {}) {
  const calls: string[] = [];
  const d: Deps = {
    isAdmin: async () => true,
    createUser: async (email) => { calls.push(`create ${email}`); return { id: 'u1' }; },
    deleteUser: async (id) => { calls.push(`delete ${id}`); },
    link: async (p, login) => { calls.push(`link ${p} ${login}`); },
    account: async () => ({ user_id: 'u9', login_email: '27821234567@phone.knphysio.online' }),
    setPassword: async (id, pw) => { calls.push(`password ${id} ${pw}`); },
    requireNewPassword: async (p) => { calls.push(`require ${p}`); },
    ...over,
  };
  return { d, calls };
}

describe('go-login: create', () => {
  it('creates the login, links it as the admin, and returns the temporary password', async () => {
    const { d, calls } = deps();
    const r = await handle({ action: 'create', patient_id: PID, login: ' 082 123 4567 ' }, d, () => 'abcd-2345-efgh');
    expect(r).toEqual({ status: 200, body: { login_email: '27821234567@phone.knphysio.online', temporary_password: 'abcd-2345-efgh' } });
    expect(calls).toEqual(['create 27821234567@phone.knphysio.online', `link ${PID} 082 123 4567`]);
  });

  it('refuses anyone who is not an admin, before touching any login', async () => {
    const { d, calls } = deps({ isAdmin: async () => false });
    const r = await handle({ action: 'create', patient_id: PID, login: '0821234567' }, d);
    expect(r.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('says so when the login already exists', async () => {
    const { d } = deps({ createUser: async () => ({ exists: true }) });
    const r = await handle({ action: 'create', patient_id: PID, login: '0821234567' }, d);
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toMatch(/already a login 27821234567@phone.knphysio.online/);
  });

  it('removes the new login again when the database refuses to link it', async () => {
    const { d, calls } = deps({ link: async () => { throw { message: 'That login is already linked to another patient' }; } });
    const r = await handle({ action: 'create', patient_id: PID, login: 'thandi@example.com' }, d);
    expect(r).toEqual({ status: 400, body: { error: 'That login is already linked to another patient' } });
    expect(calls).toEqual(['create thandi@example.com', 'delete u1']);
  });

  it('checks the input', async () => {
    const { d } = deps();
    expect((await handle({ action: 'create', patient_id: PID, login: '12345' }, d)).status).toBe(400);
    expect((await handle({ action: 'create', patient_id: 'nope', login: '0821234567' }, d)).status).toBe(400);
    expect((await handle({ action: 'delete', patient_id: PID }, d)).status).toBe(400);
    expect((await handle(null, d)).status).toBe(400);
  });
});

describe('go-login: reset', () => {
  it('makes the patient choose a new password, then sets the temporary one', async () => {
    const { d, calls } = deps();
    const r = await handle({ action: 'reset', patient_id: PID }, d, () => 'wxyz-6789-abcd');
    expect(r).toEqual({ status: 200, body: { login_email: '27821234567@phone.knphysio.online', temporary_password: 'wxyz-6789-abcd' } });
    expect(calls).toEqual([`require ${PID}`, 'password u9 wxyz-6789-abcd']);
  });

  it('changes nothing when the database refuses', async () => {
    const { d, calls } = deps({ requireNewPassword: async () => { throw new Error('Not allowed'); } });
    const r = await handle({ action: 'reset', patient_id: PID }, d);
    expect(r.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('needs a linked login', async () => {
    const { d } = deps({ account: async () => null });
    expect((await handle({ action: 'reset', patient_id: PID }, d)).status).toBe(404);
  });
});

describe('go-login helpers', () => {
  it('turns logins into the same email as the app and the database', () => {
    for (const l of ['082 123 4567', '+27 82 123 4567', 'Thandi@Example.com', '12345']) expect(loginEmail(l)).toBe(goLoginEmail(l));
    expect(loginEmail('not-an-email@')).toBeNull();
  });

  it('makes readable temporary passwords from a secure source', () => {
    expect(temporaryPassword()).toMatch(/^[a-hj-km-np-z]{4}-[2-9]{4}-[a-hj-km-np-z]{4}$/);
    expect(temporaryPassword(() => new Uint32Array(12))).toBe('aaaa-2222-aaaa');
  });
});
