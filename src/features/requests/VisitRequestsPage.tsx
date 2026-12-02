import { useState } from 'react';
import { Link } from 'react-router';
import { useAppointment, useDeclineVisitRequest, useHighPainCount, useSettings, useStaffList, useVisitRequests } from '../../lib/api';
import { useStaff } from '../auth/StaffContext';
import { canSeeClinical } from '../../lib/roles';
import { friendlyError } from '../../lib/supabase';
import { formatDate } from '../../lib/dates';
import { dateOf, dayLabel, timeOf } from '../../lib/diary';
import { attempt } from '../../lib/attempt';
import { whatsAppLink } from '../../lib/whatsapp';
import { useOnline } from '../../lib/useOnline';
import {
  DECLINE_PRESETS, REQUEST_STATUS_LABEL, REQUEST_STATUS_TONE, askedAgo, bookedText, declinedText, differentAddress, preferredText,
} from '../../lib/visitRequests';
import type { VisitRequest } from '../../lib/types';
import { BookingForm } from '../diary/BookingForm';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { Sheet } from '../../ui/Sheet';

const firstName = (r: VisitRequest) => r.patient_name.split(' ')[0] ?? '';
const phoneOf = (r: VisitRequest) => r.phone || r.patient_phone;

function RequestCard({ r, onBook, onDecline }: { r: VisitRequest; onBook: () => void; onDecline: () => void }) {
  const online = useOnline();
  const phone = phoneOf(r);
  return (
    <article className="card request-card" aria-label={`Request from ${r.patient_name}`}>
      <div className="request-head">
        <Link to={`/patients/${r.patient_id}`} className="request-who">
          <strong>{r.patient_name}</strong>
          <span className="muted small">{[r.file_no, `asked ${askedAgo(r.created_at)}`].filter(Boolean).join(' · ')}</span>
        </Link>
        <span className="pill pill-amber">Waiting</span>
      </div>
      <dl className="details">
        <div><dt>Would like</dt><dd><strong>{preferredText(r)}</strong></dd></div>
        <div><dt>Where</dt><dd className="pre">{r.address}{differentAddress(r) ? <span className="tag-note"> Not the address on file</span> : null}</dd></div>
        <div><dt>Why</dt><dd className="pre">{r.reason}</dd></div>
        {phone ? <div><dt>Phone</dt><dd>{phone}</dd></div> : null}
      </dl>
      <div className="detail-actions">
        <button type="button" className="btn btn-primary" disabled={!online} onClick={onBook}><Icon name="calendar" /> Book</button>
        <button type="button" className="btn btn-secondary" disabled={!online} onClick={onDecline}>Decline</button>
        {phone ? <a className="btn btn-secondary" href={whatsAppLink(phone, `Hi ${firstName(r)}, about your home visit request for ${dayLabel(r.preferred_date)}: `)} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> WhatsApp</a> : null}
        {phone ? <a className="btn btn-secondary" href={`tel:${phone.replace(/\s/g, '')}`}><Icon name="phone" /> Call</a> : null}
      </div>
    </article>
  );
}

function AnsweredRow({ r }: { r: VisitRequest }) {
  const when = r.status === 'booked' && r.starts_at ? `Booked for ${dayLabel(dateOf(r.starts_at))} at ${timeOf(r.starts_at)}` : preferredText(r);
  const inner = (
    <>
      <span className="list-main wrap">
        <strong>{r.patient_name}</strong>
        <span className="muted small">{when}</span>
        <span className="muted small">
          {[r.decided_at ? `${REQUEST_STATUS_LABEL[r.status]} ${formatDate(r.decided_at.slice(0, 10))}` : null, r.decided_by_name ? `by ${r.decided_by_name}` : null].filter(Boolean).join(' ')}
        </span>
        {r.reply ? <span className="small pre">“{r.reply}”</span> : null}
      </span>
      <span className={`pill pill-${REQUEST_STATUS_TONE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
    </>
  );
  return (
    <li>
      {r.appointment_id ? <Link to={`/diary?open=${r.appointment_id}`} className="list-row">{inner}</Link> : <div className="list-row static">{inner}</div>}
    </li>
  );
}

/** After booking: offer the WhatsApp confirmation. */
function Booked({ r, appointmentId, onClose }: { r: VisitRequest; appointmentId: string; onClose: () => void }) {
  const a = useAppointment(appointmentId);
  const staff = useStaffList();
  const settings = useSettings();
  const phone = phoneOf(r);
  if (!a.data) return <div aria-busy="true" />;
  const clinicianName = a.data.clinician_id ? staff.data?.find((s) => s.user_id === a.data!.clinician_id)?.display_name : null;
  return (
    <div className="form">
      <p className="alert alert-info" role="status">Booked for {dayLabel(dateOf(a.data.starts_at))} at {timeOf(a.data.starts_at)}. It's in the diary, and {firstName(r)} sees it in KN Physio Go.</p>
      {phone ? (
        <a className="btn btn-primary btn-block" target="_blank" rel="noopener noreferrer"
          href={whatsAppLink(phone, bookedText({ firstName: firstName(r), startsAt: a.data.starts_at, clinicianName, address: r.address, practiceName: settings.data?.practice_name ?? 'KN Physio' }))}>
          <Icon name="chat" /> Confirm on WhatsApp too
        </a>
      ) : null}
      <div className="detail-actions">
        <Link className="btn btn-secondary" to={`/diary?date=${dateOf(a.data.starts_at)}&open=${a.data.id}`}>Open in diary</Link>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function DeclineForm({ r, onClose }: { r: VisitRequest; onClose: () => void }) {
  const online = useOnline();
  const settings = useSettings();
  const decline = useDeclineVisitRequest();
  const [reply, setReply] = useState('');
  const [sent, setSent] = useState(false);
  const phone = phoneOf(r);

  if (sent) {
    return (
      <div className="form">
        <p className="alert alert-info" role="status">Declined. {firstName(r)} sees your message in KN Physio Go.</p>
        {phone ? (
          <a className="btn btn-primary btn-block" target="_blank" rel="noopener noreferrer"
            href={whatsAppLink(phone, declinedText({ firstName: firstName(r), reply, practiceName: settings.data?.practice_name ?? 'KN Physio' }))}>
            <Icon name="chat" /> Send it on WhatsApp too
          </a>
        ) : null}
        <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>Done</button>
      </div>
    );
  }
  return (
    <form className="form" noValidate onSubmit={(e) => {
      e.preventDefault();
      void attempt(async () => { await decline.mutateAsync({ requestId: r.id, reply: reply.trim() }); setSent(true); });
    }}>
      <p className="muted small">{r.patient_name} asked for {preferredText(r)}.</p>
      <div className="preset-list">
        {DECLINE_PRESETS.map((p) => <button key={p} type="button" className="chip chip-wrap" onClick={() => setReply(p)}>{p}</button>)}
      </div>
      <Field id="decline-reply" label="Message to the patient" hint="They see this in the app">
        <textarea id="decline-reply" className="input" rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
      </Field>
      {decline.isError ? <p className="alert alert-error" role="alert">{friendlyError(decline.error)}</p> : null}
      <button type="submit" className="btn btn-danger btn-block" disabled={!online || decline.isPending || !reply.trim()}>Decline request</button>
    </form>
  );
}

export function VisitRequestsPage() {
  const [tab, setTab] = useState<'waiting' | 'answered'>('waiting');
  const waiting = useVisitRequests(false);
  const all = useVisitRequests(true);
  const [booking, setBooking] = useState<VisitRequest | null>(null);
  const [bookedId, setBookedId] = useState<string | null>(null);
  const [declining, setDeclining] = useState<VisitRequest | null>(null);
  const answered = (all.data ?? []).filter((r) => r.status !== 'waiting');
  const q = tab === 'waiting' ? waiting : all;
  const closeBooking = () => { setBooking(null); setBookedId(null); };

  return (
    <div className="page">
      <PageHeader title="Visit requests" back="/" sub="Home visits patients asked for in KN Physio Go" />
      <div className="chips" role="tablist" aria-label="Requests">
        <button type="button" role="tab" aria-selected={tab === 'waiting'} className={`chip${tab === 'waiting' ? ' is-active' : ''}`} onClick={() => setTab('waiting')}>
          Waiting{waiting.data?.length ? <span className="chip-count">{waiting.data.length}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'answered'} className={`chip${tab === 'answered' ? ' is-active' : ''}`} onClick={() => setTab('answered')}>Answered</button>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}

      {tab === 'waiting' ? (
        waiting.data && waiting.data.length === 0 ? (
          <EmptyState icon="calendar" title="No requests waiting">
            When a patient asks for a home visit in KN Physio Go, it appears here to book or decline. Give a patient access on their page, under <strong>KN Physio Go</strong>.
          </EmptyState>
        ) : (
          <div className="request-list">
            {(waiting.data ?? []).map((r) => <RequestCard key={r.id} r={r} onBook={() => setBooking(r)} onDecline={() => setDeclining(r)} />)}
          </div>
        )
      ) : answered.length === 0 && all.data ? (
        <p className="muted">No answered requests in the last six months.</p>
      ) : (
        <ul className="list card">{answered.map((r) => <AnsweredRow key={r.id} r={r} />)}</ul>
      )}

      <Sheet open={!!booking} onClose={closeBooking} title={bookedId ? 'Home visit booked' : `Book ${booking?.patient_name ?? ''}`}>
        {booking && bookedId ? <Booked r={booking} appointmentId={bookedId} onClose={closeBooking} /> : null}
        {booking && !bookedId ? (
          <>
            <p className="muted small">Asked for {preferredText(booking)}, at {booking.address}.</p>
            <BookingForm key={booking.id} request={booking} defaults={{ date: booking.preferred_date }} onDone={setBookedId} />
          </>
        ) : null}
      </Sheet>
      <Sheet open={!!declining} onClose={() => setDeclining(null)} title="Decline request">
        {declining ? <DeclineForm key={declining.id} r={declining} onClose={() => setDeclining(null)} /> : null}
      </Sheet>
    </div>
  );
}

/** "Visit requests" card on Today, when any are waiting. */
export function WaitingRequestsCard() {
  const q = useVisitRequests(false);
  const n = q.data?.length ?? 0;
  if (!n) return null;
  const next = q.data![0]!;
  return (
    <Link to="/requests" className="card request-banner">
      <span className="list-icon"><Icon name="calendar" /></span>
      <span className="list-main">
        <strong>{n === 1 ? '1 home visit request' : `${n} home visit requests`} to answer</strong>
        <span className="muted small">{n === 1 ? `${next.patient_name}: ${preferredText(next)}` : `Earliest: ${next.patient_name}, ${preferredText(next)}`}</span>
      </span>
      <Icon name="chevron" className="muted" />
    </Link>
  );
}

/** For clinicians on Today: how many patients reported high pain in KN Physio Go (a number only; names on Check-ins). */
export function HighPainCard() {
  const staff = useStaff();
  const q = useHighPainCount(canSeeClinical(staff));
  const n = q.data ?? 0;
  if (!n) return null;
  return (
    <Link to="/check-ins" className="card request-banner high-pain-banner">
      <span className="list-icon"><Icon name="alert" /></span>
      <span className="list-main">
        <strong>{n === 1 ? '1 patient' : `${n} patients`} reported high pain (7/10 or more)</strong>
        <span className="muted small">In KN Physio Go, in the last 3 days. Open Check-ins to see who.</span>
      </span>
      <Icon name="chevron" className="muted" />
    </Link>
  );
}
