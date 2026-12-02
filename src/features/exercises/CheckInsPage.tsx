import { Link, Navigate } from 'react-router';
import { useProgrammeAdherence } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { adherenceText, adherenceTone } from '../../lib/adherence';
import { formatDateTime } from '../../lib/dates';
import { canSeeClinical } from '../../lib/roles';
import type { ProgrammeAdherence } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function Row({ a }: { a: ProgrammeAdherence }) {
  return (
    <li>
      <Link to={`/patients/${a.patient_id}/clinical`} className="list-row">
        <span className="list-main wrap">
          <strong>{a.patient_name}</strong>
          <span className="muted small">{a.title}</span>
          <span className="small">{adherenceText({ done7: a.done_7, lastDone: a.last_done, hard7: a.hard_7 })}</span>
        </span>
        <span className={`pill pill-${adherenceTone(a.done_7)}`}>{a.done_7}/7</span>
        <Icon name="chevron" className="muted" />
      </Link>
    </li>
  );
}

/** Who keeps up with their home exercises: every active programme, least done first. */
export function CheckInsPage() {
  const staff = useStaff();
  const allowed = canSeeClinical(staff);
  const q = useProgrammeAdherence();
  if (!allowed) return <Navigate to="/more" replace />;
  const withGo = (q.data ?? []).filter((a) => a.uses_go);
  const without = (q.data ?? []).filter((a) => !a.uses_go);
  return (
    <div className="page">
      <PageHeader title="Home exercise check-ins" back="/more" sub="What patients ticked off in KN Physio Go" />
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && q.data.length === 0 ? (
        <EmptyState icon="person" title="No active programmes">Give a patient a home exercise programme on their clinical record. If they use KN Physio Go, they see it there and tick off the days they do it.</EmptyState>
      ) : null}
      {withGo.length ? (
        <section className="section">
          <h2>Using KN Physio Go ({withGo.length})</h2>
          <ul className="list card">{withGo.map((a) => <Row key={a.programme_id} a={a} />)}</ul>
        </section>
      ) : null}
      {without.length ? (
        <section className="section">
          <h2>Not on KN Physio Go ({without.length})</h2>
          <p className="muted small">These patients have a programme but no app login, so nothing is ticked off. Give them access on their patient page.</p>
          <ul className="list card">
            {without.map((a) => (
              <li key={a.programme_id}>
                <Link to={`/patients/${a.patient_id}`} className="list-row">
                  <span className="list-main"><strong>{a.patient_name}</strong><span className="muted small">{a.title}{a.last_seen_at ? ` · last opened the app ${formatDateTime(a.last_seen_at)}` : ''}</span></span>
                  <Icon name="chevron" className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="muted small">Opening this list is logged in the access log.</p>
    </div>
  );
}
