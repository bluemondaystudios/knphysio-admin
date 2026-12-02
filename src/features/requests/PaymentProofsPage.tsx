import { useState } from 'react';
import { Link } from 'react-router';
import { proofUrl, useAcceptProof, useDeclineProof, usePaymentProofs } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate } from '../../lib/dates';
import { centsToDecimal, formatZAR, parseZAR } from '../../lib/money';
import { METHOD_LABEL } from '../../lib/billing';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { whatsAppLink } from '../../lib/whatsapp';
import type { PaymentMethod, PaymentProof, ProofStatus } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { Sheet } from '../../ui/Sheet';

const STATUS_LABEL: Record<ProofStatus, string> = { received: 'Waiting', accepted: 'Payment recorded', not_found: 'Not received' };
const STATUS_TONE: Record<ProofStatus, string> = { received: 'amber', accepted: 'green', not_found: 'red' };
const NOT_FOUND_PRESETS = [
  "We can't see this payment in our account yet. Please send the bank's payment confirmation, or WhatsApp us.",
  'The amount on the proof is different from what we received. Please WhatsApp us so we can sort it out.',
] as const;
const firstName = (p: PaymentProof) => p.patient_name.split(' ')[0] ?? '';

function OpenProof({ p }: { p: PaymentProof }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={async () => {
        setError(null);
        // Open the window first (in the tap), so phones don't block it as a pop-up
        const win = window.open('', '_blank');
        try {
          const url = await proofUrl(p.storage_path);
          if (win) win.location.href = url; else window.location.assign(url);
        } catch (e) {
          win?.close();
          setError(friendlyError(e));
        }
      }}><Icon name={p.file_type === 'pdf' ? 'invoice' : 'camera'} /> Open proof</button>
      {error ? <p className="alert alert-error" role="alert">Couldn't open the proof. {error}</p> : null}
    </>
  );
}

function ProofCard({ p, onAccept, onDecline }: { p: PaymentProof; onAccept: () => void; onDecline: () => void }) {
  const online = useOnline();
  return (
    <article className="card request-card" aria-label={`Proof of payment from ${p.patient_name}`}>
      <div className="request-head">
        <Link to={`/patients/${p.patient_id}`} className="request-who">
          <strong>{p.patient_name}</strong>
          <span className="muted small">{[p.file_no, `sent ${formatDate(p.created_at.slice(0, 10))}`].filter(Boolean).join(' · ')}</span>
        </Link>
        <span className="pill pill-amber">Waiting</span>
      </div>
      <dl className="details">
        <div><dt>Says they paid</dt><dd><strong>{formatZAR(p.amount_cents)}</strong> on {formatDate(p.paid_on)}</dd></div>
        <div><dt>Invoice</dt><dd><Link to={`/billing/${p.invoice_id}`}>{p.invoice_number}</Link> · total {formatZAR(p.invoice_total_cents)} · owes {formatZAR(p.patient_owes_cents)}</dd></div>
        {p.reference ? <div><dt>Reference</dt><dd>{p.reference}</dd></div> : null}
        {p.note ? <div><dt>Note</dt><dd className="pre">{p.note}</dd></div> : null}
      </dl>
      {p.amount_cents !== p.patient_owes_cents ? (
        <p className="alert alert-warn small">The amount on the proof is {p.amount_cents > p.patient_owes_cents ? 'more' : 'less'} than what they owe on this invoice.</p>
      ) : null}
      <p className="muted small">Check that the money is in the bank before recording it.</p>
      <div className="detail-actions">
        <OpenProof p={p} />
        <button type="button" className="btn btn-primary" disabled={!online} onClick={onAccept}><Icon name="cash" /> Payment received</button>
        <button type="button" className="btn btn-secondary" disabled={!online} onClick={onDecline}>Not received</button>
      </div>
    </article>
  );
}

function AcceptForm({ p, onDone }: { p: PaymentProof; onDone: () => void }) {
  const online = useOnline();
  const accept = useAcceptProof();
  const [amount, setAmount] = useState(centsToDecimal(p.amount_cents));
  const [paidOn, setPaidOn] = useState(p.paid_on);
  const [method, setMethod] = useState<PaymentMethod>('eft');
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="form" noValidate onSubmit={(e) => {
      e.preventDefault();
      const cents = parseZAR(amount);
      if (!cents || cents <= 0) return setError('Enter the amount that reached the bank.');
      setError(null);
      void attempt(async () => { await accept.mutateAsync({ proofId: p.id, amountCents: cents, paidOn, method }); onDone(); });
    }}>
      <p className="muted small">Records a payment from {p.patient_name} on {p.invoice_number}. {firstName(p)} sees the invoice updated in KN Physio Go.</p>
      <div className="row-2">
        <Field id="pp-amount" label="Amount received"><input id="pp-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field id="pp-date" label="Date received"><input id="pp-date" className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
      </div>
      <Field id="pp-method" label="Method">
        <select id="pp-method" className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
        </select>
      </Field>
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {accept.isError ? <p className="alert alert-error" role="alert">{friendlyError(accept.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || accept.isPending}>Record payment</button>
    </form>
  );
}

function DeclineForm({ p, onDone }: { p: PaymentProof; onDone: () => void }) {
  const online = useOnline();
  const decline = useDeclineProof();
  const [reply, setReply] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <div className="form">
        <p className="alert alert-info" role="status">Done. {firstName(p)} sees your message on the invoice in KN Physio Go.</p>
        {p.patient_phone ? (
          <a className="btn btn-primary btn-block" target="_blank" rel="noopener noreferrer"
            href={whatsAppLink(p.patient_phone, `Hi ${firstName(p)}, about your proof of payment for ${p.invoice_number}: ${reply.trim()}`)}>
            <Icon name="chat" /> Send it on WhatsApp too
          </a>
        ) : null}
        <button type="button" className="btn btn-secondary btn-block" onClick={onDone}>Done</button>
      </div>
    );
  }
  return (
    <form className="form" noValidate onSubmit={(e) => {
      e.preventDefault();
      void attempt(async () => { await decline.mutateAsync({ proofId: p.id, reply: reply.trim() }); setSent(true); });
    }}>
      <div className="preset-list">
        {NOT_FOUND_PRESETS.map((t) => <button key={t} type="button" className="chip chip-wrap" onClick={() => setReply(t)}>{t}</button>)}
      </div>
      <Field id="pp-reply" label="Message to the patient" hint="They see this on the invoice in the app">
        <textarea id="pp-reply" className="input" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
      </Field>
      {decline.isError ? <p className="alert alert-error" role="alert">{friendlyError(decline.error)}</p> : null}
      <button type="submit" className="btn btn-danger btn-block" disabled={!online || decline.isPending || !reply.trim()}>Mark as not received</button>
    </form>
  );
}

export function PaymentProofsPage() {
  const [tab, setTab] = useState<'waiting' | 'done'>('waiting');
  const waiting = usePaymentProofs(false);
  const all = usePaymentProofs(true);
  const [accepting, setAccepting] = useState<PaymentProof | null>(null);
  const [declining, setDeclining] = useState<PaymentProof | null>(null);
  const done = (all.data ?? []).filter((p) => p.status !== 'received');
  const q = tab === 'waiting' ? waiting : all;
  return (
    <div className="page">
      <PageHeader title="Proof of payment" back="/" sub="Bank slips patients sent in KN Physio Go" />
      <div className="chips" role="tablist" aria-label="Proof of payment">
        <button type="button" role="tab" aria-selected={tab === 'waiting'} className={`chip${tab === 'waiting' ? ' is-active' : ''}`} onClick={() => setTab('waiting')}>
          Waiting{waiting.data?.length ? <span className="chip-count">{waiting.data.length}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'done'} className={`chip${tab === 'done' ? ' is-active' : ''}`} onClick={() => setTab('done')}>Dealt with</button>
      </div>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {tab === 'waiting' ? (
        waiting.data && waiting.data.length === 0 ? (
          <EmptyState icon="cash" title="Nothing to check">When a patient pays an invoice and sends proof in KN Physio Go, it appears here to check against the bank and record.</EmptyState>
        ) : (
          <div className="request-list">
            {(waiting.data ?? []).map((p) => <ProofCard key={p.id} p={p} onAccept={() => setAccepting(p)} onDecline={() => setDeclining(p)} />)}
          </div>
        )
      ) : done.length === 0 && all.data ? <p className="muted">Nothing dealt with in the last six months.</p> : (
        <ul className="list card">
          {done.map((p) => (
            <li key={p.id}>
              <Link to={`/billing/${p.invoice_id}`} className="list-row">
                <span className="list-main wrap">
                  <strong>{p.patient_name} · {p.invoice_number}</strong>
                  <span className="muted small">{formatZAR(p.amount_cents)} paid {formatDate(p.paid_on)}{p.reviewed_by_name ? ` · checked by ${p.reviewed_by_name}` : ''}</span>
                  {p.reply ? <span className="small pre">“{p.reply}”</span> : null}
                </span>
                <span className={`pill pill-${STATUS_TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!accepting} onClose={() => setAccepting(null)} title="Payment received">
        {accepting ? <AcceptForm key={accepting.id} p={accepting} onDone={() => setAccepting(null)} /> : null}
      </Sheet>
      <Sheet open={!!declining} onClose={() => setDeclining(null)} title="Not received">
        {declining ? <DeclineForm key={declining.id} p={declining} onDone={() => setDeclining(null)} /> : null}
      </Sheet>
    </div>
  );
}

/** On Today, when proof of payment is waiting to be checked. */
export function WaitingProofsCard() {
  const q = usePaymentProofs(false);
  const n = q.data?.length ?? 0;
  if (!n) return null;
  const total = q.data!.reduce((s, p) => s + p.amount_cents, 0);
  return (
    <Link to="/proofs" className="card request-banner">
      <span className="list-icon"><Icon name="cash" /></span>
      <span className="list-main">
        <strong>{n === 1 ? '1 proof of payment' : `${n} proofs of payment`} to check</strong>
        <span className="muted small">{formatZAR(total)} in total, sent in KN Physio Go</span>
      </span>
      <Icon name="chevron" className="muted" />
    </Link>
  );
}
