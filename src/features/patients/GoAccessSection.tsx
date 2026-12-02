import { useState } from 'react';
import { useCreateGoLogin, useGoAccount, useLinkGoAccount, useResetGoPassword, useSetGoAccountActive, useSettings, type GoLoginResult } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { GO_APP_URL, GO_HELPER_MISSING, goLoginEmail, goResetText, goWelcomeText, temporaryPassword } from '../../lib/goLogin';
import { whatsAppLink } from '../../lib/whatsapp';
import type { Patient } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { Icon } from '../../ui/Icon';

const SUPABASE_USERS = 'https://supabase.com/dashboard/project/zgaolfrbyjciaoawulxm/auth/users';

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-secondary btn-sm" aria-label={`Copy ${label}`}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/** The new sign-in details, shown once after creating a login or resetting the password. */
function NewDetails({ patient, login, result, kind }: { patient: Patient; login: string; result: GoLoginResult; kind: 'created' | 'reset' }) {
  const settings = useSettings();
  const firstName = patient.preferred_name || patient.first_name;
  const text = kind === 'created'
    ? goWelcomeText({ firstName, login, password: result.temporary_password, practiceName: settings.data?.practice_name ?? 'KN Physio' })
    : goResetText({ firstName, login, password: result.temporary_password });
  return (
    <div className="go-new" role="status">
      <p className="small"><strong>{kind === 'created' ? 'Login created and linked.' : 'New temporary password set.'}</strong> Send it to {firstName} now: it isn't shown again.</p>
      <div className="go-copy"><span>Signs in with: <code>{login}</code></span></div>
      <div className="go-copy"><span>Temporary password: <code>{result.temporary_password}</code></span><Copy text={result.temporary_password} label="temporary password" /></div>
      <a className="btn btn-primary btn-sm" href={whatsAppLink(patient.phone, text)} target="_blank" rel="noopener noreferrer">
        <Icon name="chat" size={18} /> {kind === 'created' ? 'Send sign-in details on WhatsApp' : 'Send new password on WhatsApp'}
      </a>
    </div>
  );
}

/** On the patient page: the patient's access to KN Physio Go, their own app. */
export function GoAccessSection({ patient }: { patient: Patient }) {
  const staff = useStaff();
  const online = useOnline();
  const q = useGoAccount(patient.id);
  const create = useCreateGoLogin();
  const reset = useResetGoPassword();
  const link = useLinkGoAccount();
  const setActive = useSetGoAccountActive();
  const settings = useSettings();
  const [login, setLogin] = useState(patient.phone ?? patient.email ?? '');
  const [password] = useState(() => temporaryPassword());
  const [fresh, setFresh] = useState<{ kind: 'created' | 'reset'; login: string; result: GoLoginResult } | null>(null);
  const [justLinked, setJustLinked] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const isAdmin = !!staff?.is_admin;
  const account = q.data;
  const email = goLoginEmail(login);
  const welcome = goWelcomeText({ firstName: patient.preferred_name || patient.first_name, login: login.trim(), password, practiceName: settings.data?.practice_name ?? 'KN Physio' });

  async function createLogin() {
    const typed = login.trim();
    try {
      const result = await create.mutateAsync({ patientId: patient.id, login: typed });
      setFresh({ kind: 'created', login: typed, result });
    } catch (e) {
      // Shown from create.error; an existing login or a missing helper opens the manual steps
      const err = e as Error & { status?: number };
      if (err.status === 409 || err.message === GO_HELPER_MISSING) setManualOpen(true);
    }
  }

  async function resetPassword() {
    if (!account || !window.confirm(`Give ${patient.first_name} a new temporary password? Their old password stops working, and they'll choose their own when they sign in.`)) return;
    await attempt(async () => {
      const result = await reset.mutateAsync({ patientId: patient.id });
      setFresh({ kind: 'reset', login: account.login, result });
    });
  }

  return (
    <section className="section">
      <h2>KN Physio Go</h2>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {account ? (
        <div className="card go-card">
          <div className="plan-head">
            <strong>Signs in with {account.login}</strong>
            <span className={`pill ${account.active ? (account.must_change_password ? 'pill-amber' : 'pill-green') : 'pill-grey'}`}>
              {!account.active ? 'No access' : account.must_change_password ? 'Not signed in yet' : 'Using the app'}
            </span>
          </div>
          <p className="muted small">{account.last_seen_at ? `Last opened ${formatDateTime(account.last_seen_at)}` : 'Hasn’t opened the app yet'} · login {account.login_email}</p>
          {fresh ? <NewDetails patient={patient} login={fresh.login} result={fresh.result} kind={fresh.kind} /> : null}
          {justLinked && !fresh ? (
            <a className="btn btn-primary btn-sm" href={whatsAppLink(patient.phone, welcome)} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} /> Send sign-in details on WhatsApp</a>
          ) : null}
          {isAdmin ? (
            <div className="note-actions">
              {account.active ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={!online || reset.isPending} onClick={() => void resetPassword()}>
                  {reset.isPending ? 'Resetting…' : 'Reset password'}
                </button>
              ) : null}
              <button type="button" className={`btn btn-link${account.active ? ' btn-danger-text' : ''}`} disabled={!online || setActive.isPending}
                onClick={() => { if (window.confirm(account.active ? `Remove ${patient.first_name}'s access to KN Physio Go? Their records stay as they are.` : `Give ${patient.first_name} access to KN Physio Go again?`)) void attempt(() => setActive.mutateAsync({ patientId: patient.id, active: !account.active })); }}>
                {account.active ? 'Remove access' : 'Restore access'}
              </button>
            </div>
          ) : null}
          {reset.isError ? <p className="alert alert-error small" role="alert">{reset.error.message}</p> : null}
          {setActive.isError ? <p className="alert alert-error small" role="alert">{friendlyError(setActive.error)}</p> : null}
        </div>
      ) : q.data === null ? (
        isAdmin ? (
          <div className="card go-card">
            <p className="small">Give {patient.first_name} their own app for home visits and exercises at <strong>{GO_APP_URL.replace('https://', '')}</strong>.</p>
            <label htmlFor="go-login" className="small">Their login: cellphone number (or email)</label>
            <input id="go-login" className="input" inputMode="tel" autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value)} />
            <button type="button" className="btn btn-primary btn-block" disabled={!online || !email || create.isPending} onClick={() => void createLogin()}>
              {create.isPending ? 'Creating…' : `Create login for ${patient.first_name}`}
            </button>
            {create.isError ? <p className="alert alert-error small" role="alert">{create.error.message}</p> : null}
            <p className="muted small">This creates the login with a temporary password and links it to {patient.first_name}'s file. They choose their own password the first time they sign in, and only ever see their own visits, exercises and invoices.</p>

            <details className="go-manual" open={manualOpen} onToggle={(e) => setManualOpen((e.target as HTMLDetailsElement).open)}>
              <summary className="small">Or create the login yourself in Supabase, then link it</summary>
              <ol className="steps small">
                <li>
                  In <a href={SUPABASE_USERS} target="_blank" rel="noopener noreferrer">Supabase → Users</a> → Add user → Create new user, with
                  <div className="go-copy"><span>Email: <code>{email ?? 'enter a valid number first'}</code></span>{email ? <Copy text={email} label="login email" /> : null}</div>
                  <div className="go-copy"><span>Password: <code>{password}</code></span><Copy text={password} label="temporary password" /></div>
                  and tick “Auto confirm user”.
                </li>
                <li>Then link it here:</li>
              </ol>
              <button type="button" className="btn btn-secondary btn-block" disabled={!online || !email || link.isPending}
                onClick={async () => { if (await attempt(() => link.mutateAsync({ patientId: patient.id, login: login.trim() }))) setJustLinked(true); }}>
                Link login to {patient.first_name}
              </button>
              {link.isError ? <p className="alert alert-error small" role="alert">{friendlyError(link.error)}</p> : null}
            </details>
          </div>
        ) : <p className="muted small">{patient.first_name} doesn't use KN Physio Go yet. An admin can give them access.</p>
      ) : null}
    </section>
  );
}
