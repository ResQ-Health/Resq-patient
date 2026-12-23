// A doctor's referral link (D118). First a locked preview: the doctor, the first name and initial, the scan type.
// One code to the referral's phone opens the details (prefilled, editable; the phone is locked), the scan and the
// expiry. Signed in with that verified phone: no code. The clinical note stays with the centre. Booking links to the
// referral; it is never overwritten (D114).
import { track } from '../lib/telemetry';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { Booking, ReferralPreview, Sex } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { rememberGuest } from '../api/guest';
import { putBooking, refreshBookings } from '../data/queries';
import { useSession } from '../session/session';
import { LoadingPage, ErrorPage } from '../pages/common';
import { Banner, Button, EmptyState, Segmented, TextField } from '../ui/components';
import { DateField } from '../ui/forms';
import { CodeStep } from '../auth/CodeStep';
import { ConsentCheck, consentNow } from '../legal/legal';
import { Icon } from '../ui/Icon';
import { MedIcon, scanIcon } from '../ui/MedIcon';
import { Logo } from '../ui/brand';
import { slotLabel, slotTime, visitTitle } from '../domain/booking';
import { env } from '../lib/env';
import '../auth/auth.css';
import './referral.css';

function next(b: Booking): string {
  // rf=1 keeps the referral's own look through choosing a centre, the time and paying (D166).
  if (b.state === 'to_book') return `/find?for=${b.id}&rf=1`;
  if (b.state === 'accepted') return `/pay/${b.id}?rf=1`;
  return `/bookings/${b.id}`;
}

// The access from the code lasts 30 minutes and only on this tab, so a reload doesn't ask again.
const accessKey = (t: string) => `resq_ref_access_${t}`;
const readAccess = (t: string) => { try { return sessionStorage.getItem(accessKey(t)) ?? ''; } catch { return ''; } };
const keepAccess = (t: string, a: string) => { try { sessionStorage.setItem(accessKey(t), a); } catch { /* private mode */ } };

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

/** "an MRI scan", "an X-ray", "an ultrasound", "a CT scan", "a lab test". */
function scanNoun(label: string): string {
  const l = label.trim();
  if (/^mri$/i.test(l)) return 'MRI scan';
  if (/^ct$/i.test(l)) return 'CT scan';
  if (/x-?ray/i.test(l)) return 'X-ray';
  return l.toLowerCase();
}
const aScan = (label: string) => { const n = scanNoun(label); return `${/^(mri|x|[aeiou])/i.test(n) ? 'an' : 'a'} ${n}`; };

/** The referral's own page (D157): the logo, the dotted background, you on the left, how it works on the right. */
function RefLayout({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="ref-page">
      <div className="ref-top"><a className="ref-logo" href={env.websiteUrl} aria-label="ResQ Health home"><Logo height={40} /></a></div>
      <div className={`ref-grid${aside ? '' : ' solo'}`}>
        <div className="ref-main">{children}</div>
        {aside}
      </div>
    </div>
  );
}

const STEPS: [string, string, string][] = [
  ['calendar', 'Book your scan', 'Choose a centre near you and a time that suits you. Your details are already filled in from the referral.'],
  ['check', 'Get ready for your visit', 'We remind you the day before, with what to bring and how to prepare.'],
  ['results', 'Get your results', 'We text you when your report is ready, and it stays here with your booking.'],
];

/** How it works: the referral as a card, then three steps. Nothing about payment. */
function HowItWorks({ scan, doctor }: { scan: string; doctor: string }) {
  return (
    <aside className="ref-how" aria-labelledby="how-h">
      <span className="ref-pill"><i aria-hidden="true" />How it works</span>
      <h2 id="how-h" className="ref-how-h">Your scan,<br /><mark>three easy steps.</mark></h2>
      <p className="ref-how-lead">Book the referral your doctor sent, get ready for your visit, and get your report in one place.</p>
      <div className="ref-mock" aria-hidden="true">
        <div className="ref-mock-top">
          <span className="ref-mock-ic"><MedIcon name={scanIcon(scan)} size={26} /></span>
          <span className="ref-mock-t"><b>{scan}</b><span>Referral from Dr {doctor}</span></span>
          <span className="ref-mock-chip">Ready to book</span>
        </div>
        <div className="ref-mock-bars"><span className="on"><i />Referred</span><span><i />Booked</span><span><i />Report ready</span></div>
      </div>
      <ol className="ref-steps">
        {STEPS.map(([ic, t, d]) => <li key={t}><span className="ref-step-ic"><Icon name={ic as 'calendar'} size={22} /></span><span><b>{t}</b><span>{d}</span></span></li>)}
      </ol>
    </aside>
  );
}

export function ReferralLinkPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { state, account, signOut } = useSession();
  const [preview, setPreview] = useState<ReferralPreview | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [f, setF] = useState({ first: '', last: '', dob: '', sex: '' as Sex | '', email: '' });
  const signedIn = state.status === 'signed-in';
  const [access, setAccess] = useState(() => readAccess(token));
  const [sentTo, setSentTo] = useState('');
  const [agree, setAgree] = useState(false);
  const fill = (ref: ReferralPreview) => {
    setPreview(ref);
    const p = ref.person;
    if (p) setF({ first: p.firstName, last: p.lastName, dob: p.dob ?? '', sex: p.sex ?? '', email: p.email ?? '' });
  };

  useEffect(() => {
    if (state.status === 'checking') return;
    setPreview(null);
    api('GET /r/:token', { params: { token }, headers: access ? { 'X-Referral-Access': access } : undefined }).then((r) => fill(r.referral)).catch(setErr);
  }, [token, state.status, account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) {
    const p = describeProblem(err);
    return <RefLayout><EmptyState icon="alert" title={p.title} body={p.detail} /></RefLayout>;
  }
  if (!preview) return <LoadingPage />;
  if (preview.state === 'expired') {
    return (
      <RefLayout>
        <h1 className="ref-h" tabIndex={-1}>This referral has expired</h1>
        <p className="ref-lead">Ask Dr {preview.doctorName} to send you a new one. It takes them a minute.</p>
      </RefLayout>
    );
  }
  if (preview.bookingId) return <Navigate to={`/bookings/${preview.bookingId}`} replace />;

  const sendCode = async () => {
    setBusy(true);
    setProblem('');
    try { setSentTo((await api('POST /r/:token/code', { params: { token } })).sentTo); } catch (e) { setProblem(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const verify = async (code: string) => {
    const r = await api('POST /r/:token/verify', { params: { token }, body: { code } });
    keepAccess(token, r.access);
    setAccess(r.access);
    if (r.referral.bookingId) { navigate(`/bookings/${r.referral.bookingId}`, { replace: true }); return; }
    fill(r.referral);
  };

  const go = async () => {
    if (f.first.trim().length < 2 || f.last.trim().length < 2) { setProblem('Enter your first and last name.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) { setProblem('Enter your date of birth.'); return; }
    if (!f.sex) { setProblem('Choose your sex. The centre needs it for the scan.'); return; }
    if (!signedIn && !agree) { setProblem('Agree to the terms and privacy notice to continue.'); return; }
    setBusy(true);
    setProblem('');
    try {
      const r = await api('POST /r/:token/claim', { params: { token }, body: { access: access || undefined, ...(signedIn ? {} : { consent: consentNow() }), person: { firstName: f.first.trim(), lastName: f.last.trim(), dob: f.dob, sex: f.sex as Sex, email: f.email.trim() || undefined } } });
      if (r.guestToken) rememberGuest(r.booking.id, r.guestToken, r.booking.person.phone ?? '', r.booking.slot ? slotTime(r.booking.slot) : null);
      putBooking(r.booking);
      refreshBookings();
      track('referral_opened', { via: 'referral' });
      navigate(next(r.booking), { replace: true });
    } catch (e) { setProblem(describeProblem(e).detail); } finally { setBusy(false); }
  };

  // Locked: only the doctor, the first name and initial, and the scan type (D118).
  if (preview.locked || !preview.person || !preview.scan) {
    const first = preview.personLabel.split(' ')[0];
    return (
      <RefLayout aside={<HowItWorks scan={scanNoun(preview.scanLabel).replace(/^./, (c) => c.toUpperCase())} doctor={preview.doctorName} />}>
        <h1 className="ref-h" tabIndex={-1}>{first}, you've been referred for {aScan(preview.scanLabel)}</h1>
        <p className="ref-lead">Dr {preview.doctorName} made this referral for you on ResQ.</p>
        {preview.otherAccount ? (
          <div className="ref-act">
            <p>This referral is for <b>{preview.personLabel}</b>. You're logged in as {account?.firstName} {account?.lastName?.[0]}.</p>
            <div><Button variant="primary" size="lg" onClick={() => signOut('manual')}>Switch account</Button></div>
          </div>
        ) : sentTo ? (
          <div className="ref-act ref-code">
            <CodeStep sentTo={sentTo} onVerify={verify} onResend={() => api('POST /r/:token/code', { params: { token } })} cta="Open my referral" />
          </div>
        ) : (
          <div className="ref-act">
            <p>To keep your health details private, we'll text a 6-digit code to <b className="tnum">{preview.phoneHint}</b>, the number Dr {preview.doctorName} gave us.</p>
            {problem ? <Banner tone="danger" icon="alert">{problem}</Banner> : null}
            <div><Button variant="primary" size="lg" loading={busy} onClick={() => void sendCode()}>Text me a code</Button></div>
            <p className="ref-fine">Not your number? Ask Dr {preview.doctorName} to update it and send the link again.</p>
          </div>
        )}
      </RefLayout>
    );
  }

  const p = preview.person;
  const scan = preview.scan;
  const title = visitTitle({ scanType: scan.scanType, bodyParts: scan.bodyParts, contrast: scan.contrast === 'Not Specified' ? null : scan.contrast ?? null });
  return (
    <RefLayout aside={<HowItWorks scan={scan.scanType.replace(/ Scan$/, ' scan')} doctor={preview.doctorName} />}>
      <p className="ref-eyebrow">Referral from Dr {preview.doctorName}</p>
      <h1 className="ref-h ref-h-sm" tabIndex={-1}>{title}</h1>
      <dl className="ref-facts">
        <div><dt>For</dt><dd>{p.firstName} {p.lastName}</dd></div>
        {preview.centre ? <div><dt>Centre</dt><dd>{preview.centre.name}, {preview.centre.area} <span className="muted">· chosen by your doctor</span></dd></div> : null}
        {preview.slot ? <div><dt>Time</dt><dd>{slotLabel(preview.slot)} <span className="muted">· you can change it</span></dd></div> : null}
        {preview.expiresAt ? <div><dt>Book by</dt><dd>{day(preview.expiresAt)}</dd></div> : null}
      </dl>

      <section className="ref-form stack" aria-labelledby="cd-h">
        <h2 id="cd-h" className="h3">Check your details</h2>
        <p className="muted small">Fix anything that's wrong. Dr {preview.doctorName} and the centre will see the change.</p>
        <div className="form-grid">
          <TextField label="First name" value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} autoComplete="given-name" />
          <TextField label="Last name" value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} autoComplete="family-name" />
        </div>
        <DateField label="Date of birth" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} />
        <div className="field"><span className="field-label">Sex</span><Segmented full label="Sex" value={f.sex || ('' as Sex)} onChange={(v) => setF({ ...f, sex: v })} options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }]} /></div>
        <div className="field">
          <span className="field-label">Phone number</span>
          <p className="locked tnum"><Icon name="lock" size={16} />{preview.phoneHint}</p>
          <p className="field-hint">Updates go here. Only Dr {preview.doctorName} can change it.</p>
        </div>
        {!signedIn ? <TextField label="Email" optional type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} hint="For your booking confirmation." autoComplete="email" /> : null}
        {!signedIn ? <ConsentCheck checked={agree} onChange={setAgree} /> : null}
        {problem ? <Banner tone="danger" icon="alert">{problem}</Banner> : null}
        <div><Button variant="primary" size="lg" loading={busy} onClick={() => void go()}>{preview.centre ? 'Continue' : 'Choose a centre'}</Button></div>
      </section>
    </RefLayout>
  );
}

export { ErrorPage };
