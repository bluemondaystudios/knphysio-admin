import { useState } from 'react';
import { useCreateGoLogin, useMarkDetailsSent, useResetGoPassword, useSettings, type GoLoginResult } from '../../lib/api';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import { goResetText, goWelcomeText } from '../../lib/goLogin';
import { whatsAppLink } from '../../lib/whatsapp';
import { Icon } from '../../ui/Icon';

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-secondary btn-sm" aria-label={`Copy ${label}`}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export interface GoPerson { patientId: string; firstName: string; phone: string | null }

/**
 * The new sign-in details, shown once (temporary passwords are never stored). Opening the WhatsApp message records
 * that the details were sent, so the practice can see who still needs them.
 */
export function NewDetails({ person, login, result, kind }: { person: GoPerson; login: string; result: GoLoginResult; kind: 'welcome' | 'reset' }) {
  const settings = useSettings();
  const sent = useMarkDetailsSent();
  const [opened, setOpened] = useState(false);
  const text = kind === 'welcome'
    ? goWelcomeText({ firstName: person.firstName, login, password: result.temporary_password, practiceName: settings.data?.practice_name ?? 'KN Physio' })
    : goResetText({ firstName: person.firstName, login, password: result.temporary_password });
  return (
    <div className="go-new" role="status">
      <p className="small"><strong>{kind === 'welcome' ? 'Sign-in details ready.' : 'New temporary password set.'}</strong> Send them to {person.firstName} now: the password isn't shown again.</p>
      <div className="go-copy"><span>Signs in with: <code>{login}</code></span></div>
      <div className="go-copy"><span>Temporary password: <code>{result.temporary_password}</code></span><Copy text={result.temporary_password} label="temporary password" /></div>
      <a className="btn btn-primary btn-sm" href={whatsAppLink(person.phone, text)} target="_blank" rel="noopener noreferrer"
        onClick={() => { setOpened(true); sent.mutate(person.patientId); }}>
        <Icon name="chat" size={18} /> {opened ? 'Open WhatsApp again' : kind === 'welcome' ? 'Send sign-in details on WhatsApp' : 'Send new password on WhatsApp'}
      </a>
      {opened && !sent.isError ? <p className="muted small">Marked as sent.</p> : null}
      {!person.phone ? <p className="muted small">There's no cellphone number on file: WhatsApp will ask who to send it to, or copy the details instead.</p> : null}
    </div>
  );
}

/**
 * "Send sign-in details": makes a fresh temporary password (the old one stops working, which is fine before they've
 * signed in). The parent keeps the result and shows <NewDetails>, so it survives the list or section changing.
 */
export function SendDetailsButton({ person, sentBefore, block, onResult }: { person: GoPerson; sentBefore: boolean; block?: boolean; onResult: (r: GoLoginResult) => void }) {
  const online = useOnline();
  const reset = useResetGoPassword();
  return (
    <>
      <button type="button" className={`btn btn-primary btn-sm${block ? ' btn-block' : ''}`} disabled={!online || reset.isPending}
        onClick={() => void attempt(async () => onResult(await reset.mutateAsync({ patientId: person.patientId })))}>
        <Icon name="chat" size={18} /> {reset.isPending ? 'Preparing…' : sentBefore ? 'Send sign-in details again' : 'Send sign-in details'}
      </button>
      {reset.isError ? <p className="alert alert-error small" role="alert">{reset.error.message}</p> : null}
    </>
  );
}

/** "Create login": makes the login and links it; the parent shows <NewDetails> with the result. */
export function CreateLoginButton({ person, login, onResult, onError, label, block }: {
  person: GoPerson; login: string; onResult: (r: GoLoginResult) => void; onError?: (e: Error & { status?: number }) => void; label?: string; block?: boolean;
}) {
  const online = useOnline();
  const create = useCreateGoLogin();
  return (
    <>
      <button type="button" className={`btn btn-primary btn-sm${block ? ' btn-block' : ''}`} disabled={!online || !login.trim() || create.isPending}
        onClick={async () => {
          try { onResult(await create.mutateAsync({ patientId: person.patientId, login: login.trim() })); }
          catch (e) { onError?.(e as Error & { status?: number }); }
        }}>
        {create.isPending ? 'Creating…' : label ?? `Create login for ${person.firstName}`}
      </button>
      {create.isError ? <p className="alert alert-error small" role="alert">{create.error.message}</p> : null}
    </>
  );
}
