// "We texted a code to …": one field, paste works, a resend after 30 seconds. Used for sign-in, guests,
// referral links and deleting an account, so every code looks and behaves the same.
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../ui/components';
import { Icon } from '../ui/Icon';
import { describeProblem } from '../api/errors';
import { isMock } from '../lib/env';

export function CodeStep({ sentTo, onVerify, onResend, cta = 'Continue', onChange }: {
  sentTo: string;
  onVerify: (code: string) => Promise<void>;
  onResend?: () => Promise<unknown>;
  cta?: string;
  onChange?: () => void;
}) {
  const id = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(30);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (value = code) => {
    if (value.length !== 6) { setError('Enter the 6-digit code.'); return; }
    setBusy(true);
    setError('');
    try {
      await onVerify(value);
    } catch (err) {
      setError(describeProblem(err).detail);
      setCode('');
      ref.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="code-step" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p className="code-to">We texted a 6-digit code to <b className="tnum">{sentTo}</b>.{onChange ? <> <button type="button" className="link-btn" onClick={onChange}>Change</button></> : null}</p>
      <div className={`field${error ? ' field-error' : ''}`}>
        <label htmlFor={id}>Code</label>
        <input
          ref={ref} id={id} className="code-input tnum" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : `${id}-h`}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCode(v);
            setError('');
            if (v.length === 6) void submit(v);
          }}
        />
        {error ? <p id={`${id}-e`} className="field-err" role="alert"><Icon name="alert" size={14} />{error}</p>
          : <p id={`${id}-h`} className="field-hint">{isMock ? 'In the demo the code is 123456.' : 'It can take a minute to arrive.'}</p>}
      </div>
      <Button type="submit" variant="primary" size="lg" full loading={busy}>{cta}</Button>
      {onResend ? (
        <Button variant="quiet" disabled={wait > 0} onClick={async () => { await onResend(); setWait(30); }}>
          {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
        </Button>
      ) : null}
    </form>
  );
}
