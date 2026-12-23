// Account recovery when the phone is lost (PAT-005): a code to the account's verified email, then the new phone and
// its code. Every other session ends, so whoever has the old phone is signed out. Live, this runs on the website's
// sign-in (handoff, section 11); the demo serves it here.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { Back } from '../pages/common';
import { Banner, Button, TextField, useToast } from '../ui/components';
import { PhoneField } from '../ui/forms';
import { CodeStep } from './CodeStep';
import { validatePhone, type Dial } from './validation';

type Step = 'email' | 'emailCode' | 'phone' | 'phoneCode';

export function RecoverPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { establishToken } = useSession();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [token, setToken] = useState('');
  const [hint, setHint] = useState('');
  const [dial, setDial] = useState<Dial>('+234');
  const [phone, setPhone] = useState('');
  const [dest, setDest] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setErr(''); setBusy(true); try { await fn(); } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); } };

  return (
    <div className="page page-narrow">
      <Back to="/sign-in" label="Sign in" />
      <h1 className="display page-title" tabIndex={-1}>Get back into your account</h1>
      <p className="lead">Lost the phone you signed up with? We'll check your email, then move your account to your new number. Your bookings and results stay with you.</p>
      <div className="card pad stack">
        {step === 'email' ? (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) throw new Error('Check the email address.');
            setSentTo((await api('POST /auth/recover/code', { body: { email: email.trim() } })).sentTo); setStep('emailCode');
          }); }}>
            <TextField label="The email on your account" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" hint="It must be one you verified." />
            <Button type="submit" variant="primary" loading={busy}>Email me a code</Button>
          </form>
        ) : step === 'emailCode' ? (
          <CodeStep sentTo={sentTo} cta="Continue" onResend={() => api('POST /auth/recover/code', { body: { email: email.trim() } })} onChange={() => setStep('email')}
            onVerify={async (code) => { const r = await api('POST /auth/recover/verify', { body: { email: email.trim(), code } }); setToken(r.recoveryToken); setHint(r.phoneHint); setStep('phone'); }} />
        ) : step === 'phone' ? (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => {
            const ph = validatePhone(dial, phone);
            if (!ph.ok) throw new Error(ph.err ?? 'Check the number.');
            setSentTo((await api('POST /auth/recover/phone/code', { body: { recoveryToken: token, phone: ph.dest! } })).sentTo); setDest(ph.dest!); setStep('phoneCode');
          }); }}>
            <p>Your account used <b className="tnum">{hint}</b>. Enter your new number.</p>
            <PhoneField label="New phone number" dial={dial} onDial={setDial} value={phone} onChange={setPhone} />
            <Button type="submit" variant="primary" loading={busy}>Text me a code</Button>
          </form>
        ) : (
          <CodeStep sentTo={sentTo} cta="Finish" onChange={() => setStep('phone')} onResend={() => api('POST /auth/recover/phone/code', { body: { recoveryToken: token, phone: dest } })}
            onVerify={async (code) => {
              const r = await api('POST /auth/recover/phone/verify', { body: { recoveryToken: token, phone: dest, code } });
              await establishToken(r.token);
              toast({ tone: 'done', title: "You're back in", body: 'Sign in with your new number from now on. Any other device was signed out.' });
              navigate('/account/security', { replace: true });
            }} />
        )}
        {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
        <p className="muted small">No access to that email either? Contact us and we'll check it's you another way.</p>
      </div>
    </div>
  );
}
