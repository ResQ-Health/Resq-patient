// No request letter? A ResQ doctor calls you back, free, and writes one if a scan or test is right for you (D113).
import { track } from '../lib/telemetry';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { rememberGuest } from '../api/guest';
import { validatePhone, type Dial } from '../auth/validation';
import { slotTime } from '../domain/booking';
import { putBooking } from '../data/queries';
import { useSession } from '../session/session';
import { Back, LoadingPage } from '../pages/common';
import { Banner, Button, ButtonLink, EmptyState, Segmented, TextField } from '../ui/components';
import { PhoneField } from '../ui/forms';
import { Icon } from '../ui/Icon';
import { formatTime } from '../lib/format';
import { blankName, joinName, NameFields, nameErrors } from '../ui/names';

type When = 'morning' | 'afternoon' | 'evening' | 'any';

export function ConsultPage() {
  const { account } = useSession();
  const [params] = useSearchParams();
  // "Talk to a ResQ doctor about this" from a result: the doctor sees which one.
  const about = params.get('about') ?? undefined;
  const aboutTitle = params.get('title') ?? '';
  const [f, setF] = useState({ name: account ? { first: account.firstName, last: account.lastName } : blankName, dial: '+234' as Dial, phone: account ? '' : '', email: account?.email ?? '', concern: about && aboutTitle ? `About my ${aboutTitle.charAt(0).toLowerCase()}${aboutTitle.slice(1)} results: ` : '', when: 'any' as When, ok: false });
  const [e, setE] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<{ callBy: string; id: string; key: string } | null>(null);

  const send = async () => {
    const er: Record<string, string> = {};
    Object.assign(er, nameErrors(f.name));
    const ph = account && !f.phone.trim() ? { ok: true, dest: account.phone } : validatePhone(f.dial, f.phone);
    if (!ph.ok) er.phone = ('err' in ph && ph.err) || 'Enter a number we can call.';
    if (f.concern.trim().length < 5) er.concern = 'Tell the doctor a little about what is going on.';
    if (!f.ok) er.ok = 'Tick this so the doctor can call you.';
    setE(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    setProblem('');
    try {
      const r = await api('POST /consults/callback', { body: { name: joinName(f.name), phone: ph.dest!, email: f.email.trim() || undefined, concern: f.concern.trim(), when: f.when, bookingId: about } });
      setDone({ callBy: r.callBy, id: r.id, key: r.key });
      track('callback_requested');
    } catch (x) { setProblem(describeProblem(x).detail); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="page page-narrow consult">
        <div className="pay-state">
          <span className="pay-tick" aria-hidden="true"><Icon name="phone" size={30} /></span>
          <h1 className="display page-title" tabIndex={-1}>A doctor will call you</h1>
          <p className="lead">{f.when === 'any' ? `Usually by ${formatTime(done.callBy)}.` : `In the ${f.when}.`} The call is free. If a scan or test is right for you, the doctor sends a request letter by text, and you can book with it.</p>
          <ButtonLink to={account ? `/consults/${done.id}` : `/consults/${done.id}?k=${done.key}`} variant="primary">See your call</ButtonLink>
          {account ? null : <p className="muted small">Keep this page's link, or use the one in our text, to change the time or cancel.</p>}
          <ButtonLink to="/find" variant="quiet">Back to search</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="page page-narrow consult">
      <Back to="/find" label="Search" />
      <header className="stack-sm">
        <h1 className="display page-title" tabIndex={-1}>Talk to a ResQ doctor</h1>
        <p className="lead">{about ? 'A doctor calls you, free, to talk through your results and what to do next. Your own doctor is still the one to follow up with.' : 'No request letter? A doctor calls you, free, and writes one if a scan or test is right for you.'}</p>
      </header>
      <form className="card pad stack" onSubmit={(x) => { x.preventDefault(); void send(); }} noValidate>
        <NameFields value={f.name} onChange={(n) => setF({ ...f, name: n })} errors={e} auto />
        <PhoneField label="Phone number" dial={f.dial} onDial={(v) => setF({ ...f, dial: v })} value={f.phone} onChange={(v) => setF({ ...f, phone: v })} error={e.phone} autoComplete="tel-national" hint={account?.phone ? `Leave empty to use ${account.phone}.` : 'The doctor calls this number.'} optional={!!account?.phone} />
        <TextField label="Email" optional type="email" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} autoComplete="email" hint="For a copy of the letter." />
        <label className={`field${e.concern ? ' field-error' : ''}`}>
          <span className="field-label">What's going on?</span>
          <textarea rows={4} value={f.concern} onChange={(x) => setF({ ...f, concern: x.target.value })} placeholder="For example: knee pain for three weeks after a fall" />
          {e.concern ? <span className="field-err" role="alert">{e.concern}</span> : <span className="field-hint">Only the doctor sees this.</span>}
        </label>
        <div className="field"><span className="field-label">Best time to call</span>
          <Segmented full label="Best time to call" value={f.when} onChange={(v) => setF({ ...f, when: v })} options={[{ value: 'any', label: 'Soonest' }, { value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' }, { value: 'evening', label: 'Evening' }]} />
        </div>
        <label className="toggle"><input type="checkbox" checked={f.ok} onChange={(x) => setF({ ...f, ok: x.target.checked })} /><span>A ResQ doctor may call me about this.</span></label>
        {e.ok ? <p className="field-err" role="alert">{e.ok}</p> : null}
        <Banner icon="info">Not for emergencies. If it's urgent, go to the nearest hospital or call 112.</Banner>
        {problem ? <Banner tone="danger" icon="alert">{problem}</Banner> : null}
        <Button type="submit" variant="primary" size="lg" full loading={busy}>Ask for a call</Button>
      </form>
    </div>
  );
}

/** The private link in a guest's receipt and texts: /b/:id?k=KEY opens the booking on any device. */
export function ReceiptLinkPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { state } = useSession();
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (state.status === 'checking') return;
    if (state.status === 'signed-in') { navigate(`/bookings/${id}`, { replace: true }); return; }
    api('GET /b/:bookingId', { params: { bookingId: id }, query: { k: params.get('k') ?? '' } })
      .then((r) => { rememberGuest(r.booking.id, r.guestToken, r.booking.person.phone ?? '', r.booking.slot ? slotTime(r.booking.slot) : null); putBooking(r.booking); navigate(`/bookings/${r.booking.id}`, { replace: true }); })
      .catch(setErr);
  }, [id, state.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) {
    const p = describeProblem(err);
    return <div className="page page-narrow"><EmptyState icon="alert" title={p.title} body={p.detail} action={<ButtonLink to="/sign-in" variant="secondary">Log in</ButtonLink>} /></div>;
  }
  return state.status === 'signed-in' ? <Navigate to={`/bookings/${id}`} replace /> : <LoadingPage />;
}
