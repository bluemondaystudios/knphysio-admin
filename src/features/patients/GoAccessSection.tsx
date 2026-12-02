import { useState } from 'react';
import { Link } from 'react-router';
import { useGoAccount, useLinkGoAccount, useResetGoPassword, useSetGoAccountActive, type GoLoginResult } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDateTime } from '../../lib/dates';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { GO_APP_URL, GO_HELPER_MISSING, goLoginEmail, temporaryPassword } from '../../lib/goLogin';
import type { Patient } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { CreateLoginButton, NewDetails, SendDetailsButton, type GoPerson } from './GoSendDetails';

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

/** On the patient page: the patient's access to KN Physio Go, their own app. */
export function GoAccessSection({ patient }: { patient: Patient }) {
  const staff = useStaff();
  const online = useOnline();
  const q = useGoAccount(patient.id);
  const reset = useResetGoPassword();
  const link = useLinkGoAccount();
  const setActive = useSetGoAccountActive();
  const [login, setLogin] = useState(patient.phone ?? patient.email ?? '');
  const [password] = useState(() => temporaryPassword());
  // Details made in this visit to the page (temporary passwords are never stored, so they're shown once)
  const [fresh, setFresh] = useState<{ kind: 'welcome' | 'reset'; login: string; result: GoLoginResult } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const isAdmin = !!staff?.is_admin;
  const account = q.data;
  const email = goLoginEmail(login);
  const person: GoPerson = { patientId: patient.id, firstName: patient.preferred_name || patient.first_name, phone: patient.phone };
  const manualResult: GoLoginResult = { login_email: email ?? '', temporary_password: password };

  async function resetPassword() {
    if (!account || !window.confirm(`Give ${patient.first_name} a new temporary password? Their old password stops working, and they'll choose their own when they sign in.`)) return;
    await attempt(async () => setFresh({ kind: 'reset', login: account.login, result: await reset.mutateAsync({ patientId: patient.id }) }));
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>KN Physio Go</h2>
        {isAdmin ? <Link className="btn btn-link" to="/go-access">All patients</Link> : null}
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {account ? (
        <div className="card go-card">
          <div className="plan-head">
            <strong>Signs in with {account.login}</strong>
            <span className={`pill ${account.active ? (account.must_change_password ? 'pill-amber' : 'pill-green') : 'pill-grey'}`}>
              {!account.active ? 'No access' : account.must_change_password ? 'Not signed in yet' : 'Using the app'}
            </span>
          </div>
          <p className="muted small">
            {account.last_seen_at ? `Last opened ${formatDateTime(account.last_seen_at)}` : 'Hasn’t opened the app yet'}
            {account.active && account.must_change_password ? ` · ${account.details_sent_at ? `details sent ${formatDateTime(account.details_sent_at)}` : 'sign-in details not sent yet'}` : ''}
            {' · login '}{account.login_email}
          </p>
          {fresh ? <NewDetails person={person} login={fresh.login} result={fresh.result} kind={fresh.kind} /> : null}
          {isAdmin && account.active && account.must_change_password && !fresh ? (
            <SendDetailsButton person={person} sentBefore={!!account.details_sent_at} block
              onResult={(result) => setFresh({ kind: 'welcome', login: account.login, result })} />
          ) : null}
          {isAdmin ? (
            <div className="note-actions">
              {account.active && !account.must_change_password ? (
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
            <CreateLoginButton person={person} login={login} block
              onResult={(result) => setFresh({ kind: 'welcome', login: login.trim(), result })}
              onError={(e) => { if (e.status === 409 || e.message === GO_HELPER_MISSING) setManualOpen(true); }} />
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
                onClick={async () => { if (await attempt(() => link.mutateAsync({ patientId: patient.id, login: login.trim() }))) setFresh({ kind: 'welcome', login: login.trim(), result: manualResult }); }}>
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
