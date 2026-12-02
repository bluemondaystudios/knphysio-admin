import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { useGoAccessOverview, type GoAccessRow, type GoLoginResult } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime } from '../../lib/dates';
import { GROUP_TITLE, groupRows, matchesPatient, type GoGroup } from '../../lib/goAccess';
import { GO_APP_URL } from '../../lib/goLogin';
import { useStaff } from '../auth/StaffContext';
import { CreateLoginButton, NewDetails, SendDetailsButton, type GoPerson } from '../patients/GoSendDetails';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

const person = (r: GoAccessRow): GoPerson => ({ patientId: r.patient_id, firstName: r.patient_name.split(' ')[0] ?? '', phone: r.phone });
type Fresh = Record<string, { login: string; result: GoLoginResult }>;

function Row({ r, sub, action }: { r: GoAccessRow; sub: string; action?: React.ReactNode }) {
  return (
    <li className="go-row">
      <Link to={`/patients/${r.patient_id}`} className="go-row-main">
        <strong>{r.patient_name}</strong>
        <span className="muted small">{sub}</span>
      </Link>
      {action ? <div className="go-row-action">{action}</div> : null}
    </li>
  );
}

/** Everyone's KN Physio Go access in one place: who still needs their sign-in details, who's waiting, who's using it. */
export function GoAccessPage() {
  const staff = useStaff();
  const q = useGoAccessOverview(!!staff?.is_admin);
  const [fresh, setFresh] = useState<Fresh>({});
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState<Partial<Record<GoGroup, boolean>>>({});
  if (staff && !staff.is_admin) return <Navigate to="/more" replace />;
  const g = groupRows(q.data ?? []);
  const keep = (r: GoAccessRow, login: string) => (result: GoLoginResult) => setFresh((f) => ({ ...f, [r.patient_id]: { login, result } }));
  const freshRows = (q.data ?? []).filter((r) => fresh[r.patient_id]);
  const none = g.none.filter((r) => !fresh[r.patient_id] && matchesPatient(r, search));
  const limit = (k: GoGroup, list: GoAccessRow[], n = 8) => (showAll[k] ? list : list.slice(0, n));
  const more = (k: GoGroup, list: GoAccessRow[], n = 8) => list.length > n && !showAll[k]
    ? <button type="button" className="btn btn-link" onClick={() => setShowAll((s) => ({ ...s, [k]: true }))}>Show all {list.length}</button> : null;

  return (
    <div className="page">
      <PageHeader title="KN Physio Go access" back="/more" sub={`Patients' app at ${GO_APP_URL.replace('https://', '')}`} />
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data ? (
        <div className="tiles go-tiles">
          <div className="tile card tile-amber"><span className="tile-label">To send</span><strong className="tile-value">{g.to_send.length}</strong></div>
          <div className="tile card"><span className="tile-label">Not signed in</span><strong className="tile-value">{g.waiting.length}</strong></div>
          <div className="tile card"><span className="tile-label">Using the app</span><strong className="tile-value">{g.using.length}</strong></div>
          <div className="tile card"><span className="tile-label">No login</span><strong className="tile-value">{g.none.length}</strong></div>
        </div>
      ) : null}

      {freshRows.length ? (
        <section className="section">
          <h2>Ready to send</h2>
          <ul className="list card go-list">
            {freshRows.map((r) => (
              <li key={r.patient_id} className="go-row go-row-fresh">
                <strong>{r.patient_name}</strong>
                <NewDetails person={person(r)} login={fresh[r.patient_id]!.login} result={fresh[r.patient_id]!.result} kind="welcome" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="section">
        <h2>{GROUP_TITLE.to_send} ({g.to_send.filter((r) => !fresh[r.patient_id]).length})</h2>
        {g.to_send.filter((r) => !fresh[r.patient_id]).length === 0 ? <p className="muted small">Everyone with a login has been sent their details.</p> : (
          <ul className="list card go-list">
            {limit('to_send', g.to_send.filter((r) => !fresh[r.patient_id])).map((r) => (
              <Row key={r.patient_id} r={r} sub={`${r.login} · login made ${formatDate(r.linked_at!.slice(0, 10))}`}
                action={<SendDetailsButton person={person(r)} sentBefore={false} onResult={keep(r, r.login!)} />} />
            ))}
          </ul>
        )}
        {more('to_send', g.to_send.filter((r) => !fresh[r.patient_id]))}
      </section>

      {g.waiting.filter((r) => !fresh[r.patient_id]).length ? (
        <section className="section">
          <h2>{GROUP_TITLE.waiting} ({g.waiting.filter((r) => !fresh[r.patient_id]).length})</h2>
          <p className="muted small">They have their details but haven't signed in. Send again if they lost the message: it makes a new temporary password.</p>
          <ul className="list card go-list">
            {limit('waiting', g.waiting.filter((r) => !fresh[r.patient_id])).map((r) => (
              <Row key={r.patient_id} r={r} sub={`${r.login} · sent ${formatDateTime(r.details_sent_at!)}`}
                action={<SendDetailsButton person={person(r)} sentBefore onResult={keep(r, r.login!)} />} />
            ))}
          </ul>
          {more('waiting', g.waiting.filter((r) => !fresh[r.patient_id]))}
        </section>
      ) : null}

      <section className="section">
        <h2>{GROUP_TITLE.none} ({g.none.filter((r) => !fresh[r.patient_id]).length})</h2>
        <input className="input" type="search" placeholder="Find a patient: name, file no. or phone" aria-label="Find a patient without a login" value={search} onChange={(e) => setSearch(e.target.value)} />
        {none.length === 0 ? <p className="muted small">{search ? 'No patient without a login matches.' : 'Every current patient has a login.'}</p> : (
          <ul className="list card go-list">
            {limit('none', none).map((r) => (
              <Row key={r.patient_id} r={r} sub={[r.file_no, r.phone ?? 'no cellphone on file'].filter(Boolean).join(' · ')}
                action={r.phone || r.email
                  ? <CreateLoginButton person={person(r)} login={r.phone ?? r.email ?? ''} label="Create login" onResult={keep(r, (r.phone ?? r.email ?? '').trim())} />
                  : <Link className="btn btn-secondary btn-sm" to={`/patients/${r.patient_id}/edit`}>Add a number</Link>} />
            ))}
          </ul>
        )}
        {more('none', none)}
      </section>

      {g.using.length ? (
        <section className="section">
          <h2>{GROUP_TITLE.using} ({g.using.length})</h2>
          <ul className="list card go-list">
            {limit('using', g.using).map((r) => <Row key={r.patient_id} r={r} sub={`${r.login}${r.last_seen_at ? ` · last opened ${formatDateTime(r.last_seen_at)}` : ''}`} />)}
          </ul>
          {more('using', g.using)}
        </section>
      ) : null}

      {g.removed.length ? (
        <section className="section">
          <h2>{GROUP_TITLE.removed} ({g.removed.length})</h2>
          <ul className="list card go-list">{g.removed.map((r) => <Row key={r.patient_id} r={r} sub={`${r.login} · restore access on their page`} />)}</ul>
        </section>
      ) : null}

      {q.data && q.data.length === 0 ? <EmptyState icon="users" title="No patients yet">Register patients first. Then give them KN Physio Go from here or from their page.</EmptyState> : null}
      <p className="muted small">Temporary passwords are never stored. Sending details makes a new one each time, so only the latest message works. Patients choose their own password when they first sign in.</p>
    </div>
  );
}

/** On Today, for admins: how many patients still need their KN Physio Go sign-in details. */
export function GoToSendCard() {
  const staff = useStaff();
  const q = useGoAccessOverview(!!staff?.is_admin);
  const n = q.data ? groupRows(q.data).to_send.length : 0;
  if (!staff?.is_admin || !n) return null;
  return (
    <Link to="/go-access" className="card request-banner">
      <span className="list-icon"><Icon name="phone" /></span>
      <span className="list-main">
        <strong>{n === 1 ? '1 patient needs' : `${n} patients need`} their KN Physio Go sign-in details</strong>
        <span className="muted small">Their login is made, but the details haven't been sent</span>
      </span>
    </Link>
  );
}
