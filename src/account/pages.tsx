// The account: one calm hub (phase 1). Personal information, Notifications, Login and security, Privacy and data,
// Preferences, Help, Sign out. Family and Payments & Refunds join it in phase 2.
import { useEffect, useRef, useState } from 'react';
import { Devices, TwoStep } from './more';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Account, AccountChange, Sex } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { useTheme, type ThemePref } from '../theme/theme';
import { Back } from '../pages/common';
import { Avatar, Banner, Button, ButtonLink, List, ListRow, Segmented, Sheet, TextField, useToast } from '../ui/components';
import { DateField, PhoneField } from '../ui/forms';
import { Icon } from '../ui/Icon';
import { CodeStep } from '../auth/CodeStep';
import { validatePhone, type Dial } from '../auth/validation';
import { ContactFields, toContact, toDraft } from '../ui/contacts';
import { formatDate, formatPhone } from '../lib/format';
import { Watermark } from '../ui/brand';
import { DemoReferralLinks } from '../pages/demoLinks';
import { isMock } from '../lib/env';
import { resetDemoData } from '../api/demo';
import { refreshBookings } from '../data/queries';
import { cookieChoice, setCookieChoice } from '../lib/consent';
import { legalLinks } from '../legal/legal';
import { idleSignOut, setIdleSignOut } from '../session/idle';
import { longDay } from '../domain/booking';
import './account.css';

const fullName = (a: Account) => `${a.firstName} ${a.lastName}`;

/* ───────── Photo: cropped to a square and shrunk to 512 px on the device; re-encoding drops location data ───────── */

async function squarePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file isn't a photo we can read.")); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("This browser can't prepare the photo.");
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 512, 512);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

function PhotoSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { account, updateAccount } = useSession();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!account) return null;
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr('');
    try {
      const data = await squarePhoto(f);
      updateAccount((await api('PUT /auth/me/photo', { body: { data } })).account);
      toast({ tone: 'done', title: 'Photo updated' });
      onClose();
    } catch (e) { setErr(e instanceof Error && !('status' in e) ? e.message : describeProblem(e).detail); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Profile photo">
      <div className="stack photo-sheet">
        <Avatar name={fullName(account)} src={account.photoUrl ?? undefined} size={112} />
        <p className="muted small center">Shown only to you. We crop it to a square and remove any location data before it leaves your phone.</p>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        <Button variant="primary" full icon="camera" loading={busy} onClick={() => input.current?.click()}>{account.photoUrl ? 'Choose a new photo' : 'Add a photo'}</Button>
        {account.photoUrl ? <Button variant="quiet" full icon="trash" onClick={async () => { updateAccount((await api('DELETE /auth/me/photo')).account); toast({ tone: 'neutral', title: 'Photo removed' }); onClose(); }}>Remove photo</Button> : null}
        {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      </div>
    </Sheet>
  );
}

/* ───────── The hub ───────── */

export function AccountPage() {
  const { account, signOut } = useSession();
  const navigate = useNavigate();
  const [photo, setPhoto] = useState(false);
  if (!account) return null;
  const sex = account.sex ? account.sex : null;
  const area = account.address ? [account.address.area, account.address.city !== account.address.area ? account.address.city : null].filter(Boolean).join(', ') : '';
  const facts: [string, string | null][] = [
    ['Phone number', formatPhone(account.phone) || null],
    ['Email', account.email ?? null],
    ['Date of birth', account.dob ? formatDate(account.dob) : null],
    ['Sex', sex],
    ['Home area', area || null],
  ];
  const ec = account.emergencyContact;
  // Profile (D156, variation 1 of the A/B): you in a card on the left, everything else in three short lists.
  return (
    <div className="page page-mid account">
      <h1 className="visually-hidden" tabIndex={-1}>Account</h1>
      <div className="acc-grid">
        <section className="acc-card" aria-label="Your profile">
          <Watermark className="acc-wm" size={220} />
          <button type="button" className="acc-photo" onClick={() => setPhoto(true)} aria-label={account.photoUrl ? 'Change profile photo' : 'Add a profile photo'}>
            <Avatar name={fullName(account)} src={account.photoUrl ?? undefined} size={88} />
            <span className="acc-photo-badge" aria-hidden="true"><Icon name="camera" size={15} /></span>
          </button>
          <h2 className="display acc-name">{fullName(account)}</h2>
          <dl className="acc-facts">
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? <span className="muted">Not added</span>}</dd></div>)}
          </dl>
          <div><ButtonLink to="/account/details" variant="secondary" size="sm" icon="edit">Edit details</ButtonLink></div>
        </section>

        <div className="acc-side">
          <section className="acc-group" aria-labelledby="g-care">
            <h2 id="g-care" className="h4">Your care</h2>
            <List>
              <ListRow leading={<Icon name="people" />} title="People you book for" subtitle={account.people?.length ? account.people.map((p) => p.firstName).join(', ') : 'Save family to book faster'} to="/account/people" />
              <ListRow leading={<Icon name="pin" />} title="Saved places" subtitle={account.places?.length ? account.places.map((p) => p.label).join(', ') : 'Home, work: for distances when you search'} to="/account/places" />
              <ListRow leading={<Icon name="heart" />} title="Emergency contact and next of kin" subtitle={ec ? `${ec.name}, ${ec.relationship}` : 'Not added'} to="/account/details" />
              <ListRow leading={<Icon name="phone" />} title="Calls with a ResQ doctor" subtitle="Ask for a call, and letters from your calls" to="/consults" />
            </List>
          </section>
          <section className="acc-group" aria-labelledby="g-pay">
            <h2 id="g-pay" className="h4">Payments and help</h2>
            <List>
              <ListRow leading={<Icon name="receipt" />} title="Payments & Refunds" subtitle="Every payment and receipt" to="/account/payments" />
              <ListRow leading={<Icon name="chat" />} title="Support requests" subtitle="Your questions and our replies" to="/support" />
              <ListRow leading={<Icon name="help" />} title="Help and support" subtitle="Questions, contact us" to="/help" />
            </List>
          </section>
          <section className="acc-group" aria-labelledby="g-set">
            <h2 id="g-set" className="h4">Settings</h2>
            <List>
              <ListRow leading={<Icon name="bell" />} title="Notifications" subtitle="How we keep you updated" to="/account/notifications" />
              <ListRow leading={<Icon name="lock" />} title="Login and security" subtitle="Password, recent changes, this device" to="/account/security" />
              <ListRow leading={<Icon name="shield" />} title="Privacy and data" subtitle="Cookies, deleting your account" to="/account/privacy" />
              <ListRow leading={<Icon name="settings" />} title="Preferences" subtitle="Appearance" to="/account/preferences" />
            </List>
          </section>
          <div className="acc-out">
            <Button variant="quiet" icon="logout" onClick={() => { signOut('manual'); navigate('/', { replace: true }); }}>Sign out</Button>
            {isMock ? <Button variant="quiet" onClick={async () => { await resetDemoData(); refreshBookings(); signOut('manual'); navigate('/'); }}>Reset the demo</Button> : null}
          </div>
          {isMock ? <DemoReferralLinks /> : null}
        </div>
      </div>
      <PhotoSheet open={photo} onClose={() => setPhoto(false)} />
    </div>
  );
}

/* ───────── Personal information ───────── */

const COUNTRIES: [string, string][] = [['NG', 'Nigeria'], ['GH', 'Ghana'], ['KE', 'Kenya'], ['ZA', 'South Africa'], ['GB', 'United Kingdom'], ['US', 'United States'], ['CA', 'Canada']];

export function DetailsPage() {
  const { account, updateAccount } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    first: account?.firstName ?? '', last: account?.lastName ?? '', dob: account?.dob ?? '', sex: (account?.sex ?? '') as Sex | '',
    country: account?.address?.country ?? 'NG', state: account?.address?.state ?? 'Lagos', city: account?.address?.city ?? '', area: account?.address?.area ?? '', street: account?.address?.street ?? '',
  }));
  const [ec, setEc] = useState(() => toDraft(account?.emergencyContact));
  const [nok, setNok] = useState(() => toDraft(account?.nextOfKin));
  const [sameAs, setSameAs] = useState(account?.sameAsEmergency ?? !account?.nextOfKin);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!account) return null;
  const save = async () => {
    if (f.first.trim().length < 2 || f.last.trim().length < 2) { setErr('Enter your first and last name.'); return; }
    setBusy(true); setErr('');
    try {
      const emergencyContact = toContact(ec);
      const address = f.area || f.city || f.street ? { country: f.country, state: f.state.trim(), city: (f.city || f.area).trim(), area: (f.area || f.city).trim(), street: f.street.trim() || undefined } : null;
      const r = await api('PUT /auth/me', { body: { firstName: f.first.trim(), lastName: f.last.trim(), dob: f.dob || undefined, sex: (f.sex || undefined) as Sex | undefined, address, emergencyContact, nextOfKin: sameAs ? emergencyContact : toContact(nok), sameAsEmergency: sameAs } });
      updateAccount(r.account);
      toast({ tone: 'done', title: 'Saved' });
      navigate('/account');
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Personal information</h1>

      <form className="card pad stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="form-grid">
          <TextField label="First name" value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} autoComplete="given-name" />
          <TextField label="Last name" value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} autoComplete="family-name" />
        </div>
        <DateField label="Date of birth" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} />
        <div className="field"><span className="field-label">Sex</span><Segmented full label="Sex" value={f.sex || ('' as Sex)} onChange={(v) => setF({ ...f, sex: v })} options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }]} /></div>
        <hr className="rule" />
        <section className="stack-sm" aria-label="How we reach you">
          <div className="contact-row">
            <div><span className="muted small">Phone number</span>{account.phone ? (<><b className="tnum">{formatPhone(account.phone)}</b><span className="verified"><Icon name="check" size={13} />Verified · how you sign in</span></>) : <b>Not added</b>}</div>
            <Button type="button" size="sm" variant="secondary" onClick={() => navigate('/account/contact?kind=phone')}>{account.phone ? 'Change' : 'Add'}</Button>
          </div>
          <div className="contact-row">
            <div><span className="muted small">Email</span><b>{account.email ?? 'Not added'}</b>
              {account.email ? (account.emailVerified ? <span className="verified"><Icon name="check" size={13} />Verified</span> : <span className="unverified"><Icon name="alert" size={13} />Not verified yet</span>) : null}
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={() => navigate(`/account/contact?kind=email${account.email && !account.emailVerified ? '&verify=1' : ''}`)}>{!account.email ? 'Add' : account.emailVerified ? 'Change' : 'Verify'}</Button>
          </div>
        </section>
        <hr className="rule" />
        <h2 className="h4">Address <span className="muted">(optional)</span></h2>
        <label className="fsel"><span>Country</span>
          <select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} autoComplete="country">{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        </label>
        <div className="form-grid">
          <TextField label={f.country === 'NG' ? 'State' : 'State or region'} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} autoComplete="address-level1" />
          <TextField label="City or town" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} autoComplete="address-level2" />
        </div>
        <div className="form-grid">
          <TextField label="Area" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} hint="Helps us show centres near you." />
          <TextField label="Street" value={f.street} onChange={(e) => setF({ ...f, street: e.target.value })} autoComplete="address-line1" />
        </div>
        <hr className="rule" />
        <ContactFields value={ec} onChange={setEc} label="Emergency contact" />
        <label className="toggle"><input type="checkbox" checked={sameAs} onChange={(e) => setSameAs(e.target.checked)} /><span>Next of kin is the same person</span></label>
        {!sameAs ? <ContactFields value={nok} onChange={setNok} label="Next of kin" /> : null}
        {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
        <div className="bar-acts"><Button type="button" variant="quiet" onClick={() => navigate('/account')}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Save</Button></div>
      </form>
    </div>
  );
}

/* ───────── Change (or verify) the phone or email: a code to the new one; nothing changes until it is entered ───────── */

export function ContactPage() {
  const { account, updateAccount } = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const kind = params.get('kind') === 'email' ? 'email' : 'phone';
  const verifyOnly = params.get('verify') === '1';
  const [dial, setDial] = useState<Dial>('+234');
  const [value, setValue] = useState(verifyOnly ? account?.email ?? '' : '');
  const [dest, setDest] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (verifyOnly && account?.email) void send(account.email); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!account) return null;
  async function send(v?: string) {
    setErr('');
    let target = v ?? value.trim();
    if (kind === 'phone' && !v) {
      const ph = validatePhone(dial, value);
      if (!ph.ok) { setErr(ph.err ?? 'Check the number.'); return; }
      target = ph.dest!;
      if (target === account?.phone) { setErr("That's already your number."); return; }
    }
    if (kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(target)) { setErr('Check the email address.'); return; }
    setBusy(true);
    try { setSentTo((await api('POST /auth/me/contact/code', { body: { kind, value: target } })).sentTo); setDest(target); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  }
  const hasPhone = Boolean(account.phone);
  const title = kind === 'phone' ? (hasPhone ? 'Change your phone number' : 'Add your phone number') : verifyOnly ? 'Verify your email' : account.email ? 'Change your email' : 'Add your email';
  return (
    <div className="page page-narrow">
      <Back to="/account/details" label="Personal information" />
      <h1 className="display page-title" tabIndex={-1}>{title}</h1>
      <p className="lead">{kind === 'phone' ? (hasPhone ? "We'll text a code to the new number. Your bookings, results and history stay with you." : "We'll text a code to confirm your phone number so centres can reach you with booking updates.") : verifyOnly ? 'Enter the code we email you. Verified, it receives receipts, and bookings made with it can come into your account.' : "We'll email a code to the new address. Nothing changes until you enter it."}</p>
      <div className="card pad stack">
        {sentTo ? (
          <CodeStep sentTo={sentTo} cta="Confirm" onResend={() => api('POST /auth/me/contact/code', { body: { kind, value: dest } })} onChange={verifyOnly ? undefined : () => setSentTo('')}
            onVerify={async (code) => {
              updateAccount((await api('POST /auth/me/contact/verify', { body: { kind, value: dest, code } })).account);
              toast({ tone: 'done', title: kind === 'phone' ? 'Phone number changed' : verifyOnly ? 'Email verified' : 'Email saved', body: kind === 'phone' ? 'Sign in with it from now on.' : undefined });
              navigate('/account/details', { replace: true });
            }} />
        ) : verifyOnly ? null : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            {kind === 'phone'
              ? <PhoneField label={hasPhone ? 'New phone number' : 'Phone number'} dial={dial} onDial={setDial} value={value} onChange={setValue} error={err || undefined} />
              : <TextField label="New email" type="email" value={value} onChange={(e) => setValue(e.target.value)} error={err || undefined} autoComplete="email" />}
            <Button type="submit" variant="primary" loading={busy}>{kind === 'phone' ? 'Text me a code' : 'Email me a code'}</Button>
          </form>
        )}
        {err && (verifyOnly || sentTo) ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      </div>
    </div>
  );
}

/* ───────── Notifications ───────── */

export function NotificationsPage() {
  const { account, updateAccount } = useSession();
  const toast = useToast();
  const [pushErr, setPushErr] = useState('');
  if (!account) return null;
  const n = account.notifications;
  const set = async (patch: Partial<Account['notifications']>) => {
    const next = { ...n, ...patch };
    updateAccount({ ...account, notifications: next });
    try { updateAccount((await api('PUT /auth/me', { body: { notifications: next } })).account); }
    catch (e) { updateAccount(account); toast({ tone: 'danger', title: "That didn't save", body: describeProblem(e).detail }); }
  };
  const push = async (on: boolean) => {
    setPushErr('');
    if (!on) { void set({ push: false }); return; }
    if (!('Notification' in window)) { setPushErr('This browser can’t show notifications. Add ResQ to your home screen first.'); return; }
    const p = await Notification.requestPermission();
    if (p === 'granted') void set({ push: true });
    else setPushErr('Notifications are blocked for ResQ. Allow them in your browser settings to turn this on.');
  };
  const Row = ({ title, sub, checked, onChange, disabled }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
    <label className="switch-row"><span><b>{title}</b><small>{sub}</small></span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>
  );
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Notifications</h1>
      <Banner icon="shield">We always tell you when a centre answers, when to pay, when results are ready, and about anything that affects your account's security. Messages never show health details on your lock screen.</Banner>
      <section className="card pad stack-sm">
        <h2 className="h4">How we reach you</h2>
        <Row title="Text message" sub="Always on. It's how we reach you for anything important." checked disabled onChange={() => {}} />
        <Row title="WhatsApp" sub="The same updates on WhatsApp too." checked={n.whatsapp} onChange={(v) => void set({ whatsapp: v })} />
        <Row title="Email" sub={account.email ? (account.emailVerified ? `To ${account.email}, with receipts.` : 'Verify your email first, in Personal information.') : 'Add an email in Personal information.'} checked={!!n.email && !!account.emailVerified} disabled={!account.emailVerified} onChange={(v) => void set({ email: v })} />
        <Row title="Notifications on this device" sub="On phones, works once ResQ is on your home screen." checked={!!n.push} onChange={(v) => void push(v)} />
        {pushErr ? <p className="field-err" role="alert">{pushErr}</p> : null}
      </section>
      <section className="card pad stack-sm">
        <h2 className="h4">What we send</h2>
        <Row title="Visit reminders" sub="The day before and 2 hours before, with what to do." checked={n.reminders} onChange={(v) => void set({ reminders: v })} />
        <Row title="News and offers" sub={n.offers && n.offersAt ? `You said yes on ${longDay(n.offersAt.slice(0, 10))}. Turn off any time.` : 'Occasional offers on scans and tests. Off unless you say yes.'} checked={!!n.offers} onChange={(v) => void set({ offers: v })} />
      </section>
    </div>
  );
}

/* ───────── Login and security ───────── */

const CHANGE_WORDS: Record<AccountChange['what'], string> = {
  phone: 'Phone number changed', email: 'Email changed', password: 'Password changed', photo: 'Profile photo changed', name: 'Name changed',
  date_of_birth: 'Date of birth changed', deleted_request: 'Asked to delete the account', export_request: 'Asked for a copy of your data', recovered: 'Account recovered with a new phone', two_step: 'Two-step sign-in changed', devices: 'Signed out of other devices',
};

export function SecurityPage() {
  const { account, updateAccount } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState<AccountChange[] | null>(null);
  const [idle, setIdle] = useState(idleSignOut());
  useEffect(() => { api('GET /auth/me/changes').then((r) => setChanges(r.changes)).catch(() => setChanges([])); }, [account?.hasPassword, account?.phone, account?.email]);
  if (!account) return null;
  const save = async () => {
    setErr('');
    if (next.length < 8) { setErr('Use at least 8 characters.'); return; }
    setBusy(true);
    try {
      updateAccount((await api('POST /auth/me/password', { body: { current: account.hasPassword ? cur : undefined, next } })).account);
      toast({ tone: 'done', title: account.hasPassword ? 'Password changed' : 'Password set' });
      setOpen(false); setCur(''); setNext('');
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Login and security</h1>
      <List label="Signing in">
        <ListRow leading={<Icon name="phone" />} title="Phone number" subtitle={account.phone ? `${formatPhone(account.phone)} · a code each time` : 'Add a phone number for SMS codes and updates'} to="/account/contact?kind=phone" />
        <ListRow leading={<Icon name="lock" />} title={account.hasPassword ? 'Change password' : 'Set a password'} subtitle={account.hasPassword ? 'Sign in with your phone or email and password' : 'Optional. Sign in without waiting for a code.'} onClick={() => setOpen(true)} />
      </List>
      <section className="card pad stack-sm">
        <label className="switch-row"><span><b>Sign me out on this device after 15 minutes</b><small>For a shared or family phone. Only this device.</small></span><input type="checkbox" role="switch" checked={idle} onChange={(e) => { setIdleSignOut(e.target.checked); setIdle(e.target.checked); }} /></label>
      </section>
      <TwoStep />
      <Devices />
      <section className="stack-sm" aria-labelledby="ch-h">
        <h2 id="ch-h" className="h3">Recent changes</h2>
        {changes === null ? null : changes.length ? (
          <ul className="changes card pad">{changes.slice(0, 8).map((c, i) => <li key={i}><b>{CHANGE_WORDS[c.what]}</b>{c.detail ? <span className="muted"> · {c.detail}</span> : null}<span className="muted small">{new Date(c.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></li>)}</ul>
        ) : <p className="muted">No changes yet. If something here wasn't you, contact us straight away.</p>}
      </section>
      <Sheet open={open} onClose={() => setOpen(false)} title={account.hasPassword ? 'Change password' : 'Set a password'}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {account.hasPassword ? <TextField label="Current password" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /> : null}
          <TextField label="New password" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" hint="At least 8 characters." />
          {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
          <Button type="submit" variant="primary" full loading={busy}>Save</Button>
        </form>
      </Sheet>
    </div>
  );
}

/* ───────── Privacy and data ───────── */

export function PrivacyPage() {
  const navigate = useNavigate();
  const { account } = useSession();
  const [cookies, setCookies] = useState(cookieChoice() === 'all');
  if (!account) return null;
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Privacy and data</h1>
      <section className="card pad stack-sm">
        <h2 className="h4">Cookies</h2>
        <label className="switch-row"><span><b>Analytics cookies</b><small>Help us see which pages help. Never your health details.</small></span><input type="checkbox" role="switch" checked={cookies} onChange={(e) => { setCookieChoice(e.target.checked ? 'all' : 'essential'); setCookies(e.target.checked); }} /></label>
      </section>
      <List label="Read more">
        <ListRow leading={<Icon name="report" />} title="Privacy Policy" href={legalLinks.privacy} />
        <ListRow leading={<Icon name="report" />} title="Terms of Use" href={legalLinks.terms} />
      </List>
      <div className="acc-foot"><Button variant="quiet" onClick={() => navigate('/account/delete')}>Delete my account</Button></div>
    </div>
  );
}

/* ───────── Preferences ───────── */

export function PreferencesPage() {
  const { pref, setPref } = useTheme();
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Preferences</h1>
      <section className="stack-sm" aria-labelledby="t-h">
        <h2 id="t-h" className="h3">Appearance</h2>
        <Segmented<ThemePref> full label="Theme" value={pref} onChange={setPref} options={[{ value: 'system', label: 'Automatic', icon: 'monitor' }, { value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }]} />
        <p className="muted small">Text size follows your phone's settings.</p>
      </section>
    </div>
  );
}

/* ───────── Delete: not while a visit is paid or a refund is on its way ───────── */

export function DeletePage() {
  const { account, signOut } = useSession();
  const navigate = useNavigate();
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!account) return null;
  return (
    <div className="page page-narrow">
      <Back to="/account/privacy" label="Privacy and data" />
      <h1 className="display page-title" tabIndex={-1}>Delete your account?</h1>
      <div className="card pad stack">
        <ul className="ticks">
          <li><Icon name="close" size={16} />You won't be able to sign in or see your bookings and results here.</li>
          <li><Icon name="info" size={16} />If you have a paid visit coming up, cancel or keep it first. Any refund on its way must arrive first.</li>
          <li><Icon name="info" size={16} />We keep medical and payment records for as long as the law requires, then delete them.</li>
        </ul>
        {err ? <Banner tone="attention" icon="alert" action={<Button size="sm" variant="secondary" onClick={() => navigate('/bookings')}>See bookings</Button>}>{err}</Banner> : null}
        {sentTo ? (
          <CodeStep sentTo={sentTo} cta="Delete my account" onVerify={async (code) => {
            try { await api('DELETE /auth/me', { body: { code } }); signOut('deleted'); navigate('/', { replace: true }); }
            catch (e) { const p = describeProblem(e); if (p.code === 'open_items') { setErr(p.detail); setSentTo(''); return; } throw e; }
          }} />
        ) : (
          <Button variant="danger" loading={busy} onClick={async () => { setBusy(true); try { setSentTo((await api('POST /auth/me/code')).sentTo); } finally { setBusy(false); } }}>Text me a code to confirm</Button>
        )}
      </div>
    </div>
  );
}
