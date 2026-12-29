// Find and book: search in your own words, compare centres, pick a time, say who it's for, send.
// The same screens choose a centre for a doctor's referral (?for=) and rebook after a centre cancels (?from=).
import { track } from '../lib/telemetry';
import { useEffect, useMemo, useState, useRef } from 'react';
import { clearDraft, saveDraft } from '../lib/draft';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Booking, Person, SafetyAnswer, Sex, Slot } from '../contract/portal';
import { NoteField } from '../bookings/phase2';

/** Step 1 of 2, step 2 of 2: where you are in booking. */
function Steps({ at, onBack }: { at: 1 | 2; onBack?: () => void }) {
  return (
    <div className="steps2" aria-label={`Step ${at} of 2`}>
      {onBack ? <button type="button" className="link-btn small" onClick={onBack}>Back</button> : null}
      <span className="steps2-bars" aria-hidden="true"><span className="on" /><span className={at === 2 ? 'on' : ''} /></span>
      <span className="muted small">Step {at} of 2</span>
    </div>
  );
}
import { AtCentre } from '../pay/extras';
import { blankName, joinName, NameFields, nameErrors, nameFilled } from '../ui/names';
import { blankContact, ContactFields, toContact, type ContactDraft } from '../ui/contacts';
import { matchVisit, needsContrastChoice, prepFor, safetyFor, slotLabel, slotTime, transactionFee, visitTitle, tzNote } from '../domain/booking';
import { putBooking, refreshBookings, useBooking, useCatalog, useCentre, usePolicy } from '../data/queries';
import { api } from '../api/client';
import { rememberGuest } from '../api/guest';
import { describeProblem } from '../api/errors';
import { rememberReturn, useSession } from '../session/session';
import { PartPicker, SlotPicker } from './pickers';
import { carry, readNeed } from './params';
import { Back, LoadingPage, PriceLines, ErrorPage, ngn } from '../pages/common';
import { Banner, Button, ButtonLink, EmptyState, Segmented, Sheet, TextField, useToast } from '../ui/components';
import { DateField, PhoneField } from '../ui/forms';
import { validatePhone, type Dial } from '../auth/validation';
import { Icon } from '../ui/Icon';
import { formatDate, formatPhone } from '../lib/format';
import { ConsentCheck, consentNow } from '../legal/legal';
import './book.css';
import { PhotoHeader } from '../ui/brand';
import { centrePhoto } from '../ui/media';


/* ───────────────────────────── Book ───────────────────────────── */

interface Draft { first: string; last: string; dob: string; sex: Sex | ''; dial: Dial; phone: string; email: string }
const emptyDraft: Draft = { first: '', last: '', dob: '', sex: '', dial: '+234', phone: '', email: '' };
/** A guest booking for someone else: the guest's own name and phone get the updates and hold the booking. */
const emptyContact = { name: blankName, dial: '+234' as Dial, phone: '', email: '' };

function ageOn(dob: string, at = new Date()): number {
  const [y, m, d] = dob.split('-').map(Number) as [number, number, number];
  let a = at.getFullYear() - y;
  if (at.getMonth() + 1 < m || (at.getMonth() + 1 === m && at.getDate() < d)) a -= 1;
  return a;
}

function readFile(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}

export function BookPage() {
  const { centreId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { account, state, updateAccount } = useSession();
  const centre = useCentre(centreId);
  const policy = usePolicy().data;
  const catalog = useCatalog().data;
  const forId = params.get('for') ?? undefined;
  // A request letter from a call with a ResQ doctor rides along with the booking (phase 4).
  const resqLetter = params.get('letter') ?? undefined;
  const fromId = params.get('from') ?? undefined;
  const target = useBooking(forId ?? fromId);
  const t = target.data;
  const need = readNeed(params, t);
  const scanType = need.type ?? '';
  const chosen = need.parts;
  const contrast = need.contrast;
  const signedIn = state.status === 'signed-in';
  const [pick, setPick] = useState<string[]>([]);
  // A time chosen on the centre page (?slot=YYYY-MM-DD|9:30 AM) is picked already.
  const [slot, setSlot] = useState<Slot | null>(() => { const [date, time] = (params.get('slot') ?? '').split('|'); return date && time ? { date, time } : null; });
  const [who, setWho] = useState<'me' | 'other'>('me');
  // Booking for yourself: your profile details, prefilled and editable; corrections save to your profile.
  const [you, setYou] = useState(emptyContact);
  const [youErr, setYouErr] = useState<{ first?: string; last?: string; phone?: string; email?: string }>({});
  const [d, setD] = useState<Draft>(() => (account ? { ...emptyDraft, first: account.firstName, last: account.lastName, dob: account.dob ?? '', sex: account.sex ?? '', email: account.email ?? '' } : emptyDraft));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft | 'letter', string>>>({});
  const [keep, setKeep] = useState(false);
  const [carer, setCarer] = useState({ name: blankName, phone: '', dial: '+234' as Dial });
  const [letter, setLetter] = useState<File | null>(null);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [ec, setEc] = useState<ContactDraft>(blankContact);
  const [nok, setNok] = useState<ContactDraft>(blankContact);
  const [sameAs, setSameAs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>('');
  const [confirm, setConfirm] = useState<Person | null>(null);
  const [agree, setAgree] = useState(false);
  // Phase 2: safety answers (D128), a note for the centre, your number there, and people you book for.
  const [safety, setSafety] = useState<Record<string, SafetyAnswer['answer']>>({});
  const [note, setNote] = useState('');
  const [personId, setPersonId] = useState<string | null>(null);
  const [savePerson, setSavePerson] = useState(true);
  const [relation, setRelation] = useState('');
  const [num, setNum] = useState<string | null>(null);
  const [agreeErr, setAgreeErr] = useState('');
  // Two steps (Mo, Dec 21): choose a time and who it's for, then Review.
  const [stage, setStage] = useState<'choose' | 'review'>('choose');
  const [moreOpen, setMoreOpen] = useState(false);
  const [meEdit, setMeEdit] = useState(false);
  // One key per booking attempt on this page: the server turns repeats into the same booking.
  const bookKey = useRef(`bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const sending = useRef(false);

  const c = centre.data;
  // Keep where you are, so an unfinished booking can be picked up from Home (not for a referral or a rebook).
  useEffect(() => {
    if (!c || !slot || !scanType || !chosen.length || forId || fromId) return;
    const p = new URLSearchParams(params);
    p.set('slot', `${slot.date}|${slot.time}`);
    saveDraft({ path: `/book/${c.providerId}?${p.toString()}`, title: visitTitle({ scanType, bodyParts: chosen, contrast: contrast === 'Not Specified' ? null : contrast }), centre: c.name });
  }, [c?.providerId, slot?.date, slot?.time, scanType, chosen.join(','), contrast]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useMemo(() => (c && scanType && chosen.length ? matchVisit(c, { scanType, bodyParts: chosen, contrast }) : null), [c, scanType, chosen.join(','), contrast]); // eslint-disable-line react-hooks/exhaustive-deps
  const serviceIds = m?.lines.map((l) => l.service.serviceId) ?? [];

  if (centre.loading || ((forId || fromId) && target.loading)) return <LoadingPage />;
  if (!c) return <ErrorPage error={centre.error} onRetry={centre.reload} />;
  if (t?.centreLocked && t.centre && !fromId) return <Navigate to={`/bookings/${t.id}/change`} replace />;

  const fixedPerson: Person | null = t ? t.person : null;
  const usingMe = signedIn && who === 'me' && !fixedPerson;
  // Booking for yourself: we know you, so your details show as a summary with Change (D153).
  const meKnown = usingMe && !!account?.dob && !!account?.sex && !meEdit && d.first === account.firstName && d.last === account.lastName;
  const forMe = who === 'me' && !fixedPerson;
  const askContacts = !fixedPerson && (!signedIn || (usingMe && !account?.emergencyContact));
  const person = (): Person | null => {
    if (fixedPerson) return fixedPerson;
    const e: typeof errors = {};
    if (d.first.trim().length < 2) e.first = usingMe ? 'Enter your first name.' : 'Enter their first name.';
    if (d.last.trim().length < 2) e.last = usingMe ? 'Enter your last name.' : 'Enter their last name.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob)) e.dob = 'Enter the date of birth.';
    if (!d.sex) e.sex = 'Choose one.';
    // Booking for yourself needs you to be 18 (D123); a parent or guardian books for anyone younger.
    if (forMe && /^\d{4}-\d{2}-\d{2}$/.test(d.dob) && ageOn(d.dob) < 18) e.dob = 'You need to be 18 or over to book for yourself. Ask a parent or guardian to book for you.';
    let phone = usingMe ? account?.phone : undefined;
    if (!usingMe) {
      const ph = d.phone.trim() ? validatePhone(d.dial, d.phone) : null;
      const required = !signedIn && who === 'me';
      if (required && !ph?.ok) e.phone = ph?.err ?? 'Enter a phone number for updates about this booking.';
      else if (ph && !ph.ok) e.phone = ph.err;
      phone = ph?.dest;
    }
    // A guest booking for someone else: their own name and phone, which hold the booking and get the updates.
    if (!signedIn && who === 'other') {
      const ye: typeof youErr = {};
      Object.assign(ye, nameErrors(you.name));
      const yp = validatePhone(you.dial, you.phone);
      if (!yp.ok) ye.phone = yp.err ?? 'Enter your phone number for updates.';
      if (you.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(you.email.trim())) ye.email = 'Check the email address.';
      setYouErr(ye);
      if (Object.keys(ye).length) { setErrors(e); return null; }
    }
    const email = d.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = 'Check the email address.';
    setErrors(e);
    if (Object.keys(e).length) return null;
    return { firstName: d.first.trim(), lastName: d.last.trim(), dob: d.dob, sex: d.sex as Sex, phone, email: email || undefined };
  };

  const start = () => {
    if (!m || !slot) return;
    const p = person();
    if (!p) return;
    if (!signedIn && !fixedPerson && !agree) { setAgreeErr('Tick this to book.'); return; }
    if (c.minAge && p.dob && ageOn(p.dob) < c.minAge) { setProblem(`${c.name} sees people aged ${c.minAge} and over. Choose another centre.`); return; }
    // Guests: show the number back before booking, to catch typos (no code until they create an account, D111).
    if (!signedIn && !fixedPerson) { setConfirm(who === 'other' ? { ...p, phone: validatePhone(you.dial, you.phone).dest, email: you.email.trim() || p.email } : p); return; }
    void send(p);
  };

  const send = async (p: Person) => {
    if (!m || !slot || sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem('');
    try {
      let letterFileId: string | undefined;
      if (letter) letterFileId = (await api('POST /uploads', { body: { name: letter.name, type: letter.type, size: letter.size, data: await readFile(letter) } })).fileId;
      else if (resqLetter) letterFileId = resqLetter;
      const caregiver = keep && nameFilled(carer.name) && validatePhone(carer.dial, carer.phone).ok ? { name: joinName(carer.name), phone: validatePhone(carer.dial, carer.phone).dest! } : null;
      const emergencyContact = askContacts ? toContact(ec) : null;
      const nextOfKin = askContacts ? (sameAs ? emergencyContact : toContact(nok)) : null;
      let b: Booking;
      let guestToken: string | undefined;
      if (forId && t && ['to_book', 'declined', 'no_answer'].includes(t.state)) {
        b = (await api('POST /bookings/:id/choose', { params: { id: t.id }, body: { centreId: c.providerId, serviceIds, slot } })).booking;
      } else {
        const guestContact = !signedIn && who === 'other' ? { name: joinName(you.name), phone: validatePhone(you.dial, you.phone).dest!, email: you.email.trim() || undefined } : undefined;
        const answers: SafetyAnswer[] = questions.filter((q) => safety[q.id]).map((q) => ({ id: q.id, text: q.text, answer: safety[q.id]! }));
        const centreNum = (num ?? account?.centreNumbers?.[c.providerId] ?? '').trim();
        const r = await api('POST /bookings', { body: { centreId: c.providerId, serviceIds, scan: { scanType, bodyParts: chosen, ...(contrast ? { contrast } : {}) }, slot, person: p, forSomeoneElse: who === 'other', contact: guestContact, caregiver, letterFileId, emergencyContact, nextOfKin, idempotencyKey: bookKey.current, safety: answers, note: note.trim() || undefined, centrePatientNumber: who === 'me' && centreNum ? centreNum : undefined, ...(signedIn && who === 'other' ? (personId ? { personId } : savePerson ? { savePerson: { relationship: relation || undefined } } : {}) : {}), ...(signedIn || fixedPerson ? {} : { consent: consentNow() }) } });
        b = r.booking;
        guestToken = r.guestToken;
      }
      if (guestToken) rememberGuest(b.id, guestToken, (!signedIn && who === 'other' ? validatePhone(you.dial, you.phone).dest : p.phone) ?? '', b.slot ? slotTime(b.slot) : null);
      // Corrections to your own details, and contacts given now, save to your profile.
      if (usingMe && account && (p.firstName !== account.firstName || p.lastName !== account.lastName || p.dob !== account.dob || p.sex !== account.sex || (p.email && p.email !== account.email) || emergencyContact)) {
        void api('PUT /auth/me', { body: { firstName: p.firstName, lastName: p.lastName, dob: p.dob, sex: p.sex, email: p.email, ...(emergencyContact ? { emergencyContact, nextOfKin, sameAsEmergency: sameAs } : {}) } }).then((x) => updateAccount(x.account)).catch(() => {});
      }
      if (signedIn && who === 'other' && !personId && savePerson) void api('GET /auth/me').then((x) => updateAccount(x.account)).catch(() => {});
      clearDraft();
      putBooking(b);
      track('booking_submitted', { instant: b.state === 'accepted', guest: !signedIn });
      refreshBookings();
      if (b.state === 'accepted') navigate(`/pay/${b.id}`, { replace: true });
      else { toast({ tone: 'progress', title: 'Request sent', body: `${c.name} has been notified.` }); navigate(`/bookings/${b.id}`, { replace: true }); }
    } catch (err) {
      setProblem(describeProblem(err).detail);
    } finally {
      setBusy(false);
      setConfirm(null);
      sending.current = false;
    }
  };

  const max = policy?.bodyPartLimits[scanType] ?? 3;
  const offered = [...new Set(c.services.filter((s) => s.scanType === scanType).flatMap((s) => (s.bodyPart ? [s.bodyPart] : catalog?.partsByType[scanType] ?? [])))];
  const stepTime = !!m && !(needsContrastChoice(scanType, catalog?.contrastTypes) && !contrast && !t);
  const stepWho = stepTime && !!slot;
  const fee = m && policy ? transactionFee(m.total, policy) : 0;
  const forPerson = fixedPerson ?? { sex: d.sex, dob: d.dob };
  const questions = safetyFor(catalog?.safety, { scanType, contrast: contrast ?? null }, forPerson);
  const prep = prepFor(c, serviceIds);
  const includes = m ? m.lines.filter((l) => l.service.includes?.length) : [];
  const people = account?.people ?? [];
  const pickPerson = (id: string | null) => {
    setPersonId(id);
    setErrors({});
    const x = people.find((y) => y.id === id);
    setD(x ? { ...emptyDraft, first: x.firstName, last: x.lastName, dob: x.dob, sex: x.sex, phone: x.phone?.replace(/^\+234/, '0') ?? '' } : emptyDraft);
  };

  // Review → back to the part to change, opened and in view (D153).
  const changeAt = (id: string, open?: () => void) => {
    open?.();
    setStage('choose');
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const goReview = () => {
    if (!slot) return;
    if (!fixedPerson && !person()) {
      setTimeout(() => document.querySelector<HTMLElement>('.field-error input, .field-error button, [role="alert"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30);
      return;
    }
    setStage('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="page page-mid book">
      <Back to={`/centres/${c.providerId}?${carry(params)}`} label={c.name} />
      <PhotoHeader photo={centrePhoto(c)}>
        <h1 className="display page-title" tabIndex={-1}>{c.name}</h1>
        <p className="lead">{scanType ? visitTitle({ scanType, bodyParts: chosen.length ? chosen : [], contrast: contrast === 'Not Specified' ? null : contrast }) : 'Choose what you need'}{t?.referral ? ` · from Dr ${t.referral.doctorName}` : ''}</p>
      </PhotoHeader>

      {scanType && !chosen.length ? (
        <section className="card pad stack">
          <h2 className="h3">{/lab/i.test(scanType) ? 'Which test?' : 'Which part?'}</h2>
          <PartPicker options={offered} value={pick} onChange={setPick} max={max} />
          <div><Button variant="primary" disabled={!pick.length} onClick={() => setParams({ ...Object.fromEntries(params), parts: pick.join(',') })}>Continue</Button></div>
        </section>
      ) : null}

      {needsContrastChoice(scanType, catalog?.contrastTypes) && chosen.length && !contrast && !t ? (
        <section className="card pad stack">
          <h2 className="h3">With or without contrast?</h2>
          <p className="muted small">Your doctor's request says which. Not sure? Choose that, and the centre will confirm.</p>
          <div className="stack-sm">
            {([['without', 'Without contrast'], ['with', 'With contrast'], ['unsure', 'Not sure']] as const).map(([v, l]) => (
              <button key={v} type="button" className="choose-card" onClick={() => setParams({ ...Object.fromEntries(params), contrast: v }, { replace: true })}>
                <span><b>{l}</b></span><span className="radio-dot" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {scanType && chosen.length && !m ? (
        <EmptyState icon="alert" title={`${c.name} can't do all of this in one visit`} body="Choose another centre, or book fewer parts here." action={<ButtonLink to={`/find?${carry(params)}`} variant="primary">See other centres</ButtonLink>} />
      ) : null}

      {stepTime && stage === 'choose' ? (
        <section className="step" id="sec-time" aria-labelledby="s1">
          <Steps at={1} />
          <h2 id="s1" className="step-h">{fixedPerson ? 'Choose a time' : "Choose a time and who it's for"}</h2>
          <SlotPicker centreId={c.providerId} serviceIds={serviceIds} value={slot} onChange={setSlot} />
          {c.atCentreCharges?.length ? <AtCentre charges={c.atCentreCharges} /> : null}
        </section>
      ) : null}

      {stepWho && !fixedPerson && stage === 'choose' ? (
        <section className="step step-who" id="sec-who" aria-labelledby="s1b">
          <h3 id="s1b" className="h2">Who is it for?</h3>
          {signedIn ? <Segmented full label="Who is it for" value={who} onChange={(v) => { setWho(v); setErrors({}); setPersonId(null); setMeEdit(false); setD(v === 'me' && account ? { ...emptyDraft, first: account.firstName, last: account.lastName, dob: account.dob ?? '', sex: account.sex ?? '', email: account.email ?? '' } : emptyDraft); }} options={[{ value: 'me', label: `Me, ${account?.firstName ?? ''}` }, { value: 'other', label: 'A loved one' }]} /> : (
            <>
              <Segmented full label="Who is it for" value={who} onChange={(v) => { setWho(v); setErrors({}); setYouErr({}); }} options={[{ value: 'me', label: 'Me' }, { value: 'other', label: 'A loved one' }]} />
              <p className="muted small">Have an account? <Link to="/sign-in" onClick={() => rememberReturn(`${window.location.pathname}${window.location.search}`)}>Log in</Link></p>
            </>
          )}
          {!signedIn && who === 'other' ? <h3 className="h4">Their details</h3> : null}
          {signedIn && who === 'other' && people.length ? (
            <div className="people-pick" role="group" aria-label="People you book for">
              {people.map((x) => <button key={x.id} type="button" className={`chip-btn${personId === x.id ? ' on' : ''}`} aria-pressed={personId === x.id} onClick={() => pickPerson(x.id)}>{x.firstName} {x.lastName}{x.relationship ? <span className="muted"> · {x.relationship}</span> : null}</button>)}
              <button type="button" className={`chip-btn${!personId ? ' on' : ''}`} aria-pressed={!personId} onClick={() => pickPerson(null)}>+ Someone new</button>
            </div>
          ) : null}
          {meKnown ? (
            <div className="view-card">
              <dl className="view-rows">
                <div><dt>Name</dt><dd>{d.first} {d.last}</dd></div>
                <div><dt>Date of birth</dt><dd>{formatDate(d.dob)}</dd></div>
                <div><dt>Sex</dt><dd>{d.sex}</dd></div>
                <div><dt>Phone number</dt><dd>{formatPhone(account?.phone ?? '') || 'Not added'}</dd></div>
              </dl>
              <button type="button" className="link-btn view-change" onClick={() => setMeEdit(true)}>Change</button>
            </div>
          ) : <>
          <div className="form-grid">
            <TextField label="First name" value={d.first} onChange={(e) => setD({ ...d, first: e.target.value })} error={errors.first} autoComplete={usingMe || !signedIn ? 'given-name' : 'off'} />
            <TextField label="Last name" value={d.last} onChange={(e) => setD({ ...d, last: e.target.value })} error={errors.last} autoComplete={usingMe || !signedIn ? 'family-name' : 'off'} />
          </div>
          <DateField label="Date of birth" value={d.dob} onChange={(v) => setD({ ...d, dob: v })} error={errors.dob} />
          <div className={`field${errors.sex ? ' field-error' : ''}`}>
            <span className="field-label">Sex</span>
            <Segmented full label="Sex" value={d.sex || ('' as Sex)} onChange={(v) => setD({ ...d, sex: v })} options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }]} />
            {errors.sex ? <p className="field-err" role="alert">{errors.sex}</p> : <p className="field-hint">The centre needs this for the scan.</p>}
          </div>
          {usingMe ? <p className="muted small">{account?.phone ? `Updates go to ${formatPhone(account.phone)}. ` : account?.email ? `Updates go to ${account.email}. ` : ''}Changes to your details save to your profile.</p> : null}
          </>}
          {usingMe ? null : (
            <div className="form-grid">
              <PhoneField label="Phone number" optional={signedIn || who === 'other'} dial={d.dial} onDial={(v) => setD({ ...d, dial: v })} value={d.phone} onChange={(v) => setD({ ...d, phone: v })} error={errors.phone} hint={!signedIn && who === 'me' ? 'For the booking confirmation, reminders and the receipt.' : 'So the centre can reach them.'} />
              {!signedIn && who === 'other' ? null : <TextField label="Email" optional type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} error={errors.email} autoComplete={signedIn ? 'off' : 'email'} hint="For the receipt." />}
            </div>
          )}
          {!signedIn && who === 'other' ? (
            <fieldset className="plain stack-sm you-box">
              <legend className="h4">Your details, for updates</legend>
              <p className="muted small">You hold this booking: the confirmation, reminders and receipt come to you.</p>
              <NameFields value={you.name} onChange={(n) => setYou({ ...you, name: n })} errors={youErr} auto />
              <div className="form-grid">
                <PhoneField label="Phone number" dial={you.dial} onDial={(v) => setYou({ ...you, dial: v })} value={you.phone} onChange={(v) => setYou({ ...you, phone: v })} error={youErr.phone} />
                <TextField label="Email" optional type="email" value={you.email} onChange={(e) => setYou({ ...you, email: e.target.value })} error={youErr.email} autoComplete="email" hint="For the receipt." />
              </div>
            </fieldset>
          ) : null}

          {signedIn && who === 'other' && !personId ? (
            <div className="stack-sm">
              <label className="toggle"><input type="checkbox" checked={savePerson} onChange={(e) => setSavePerson(e.target.checked)} /><span>Save them for next time</span></label>
              {savePerson ? <TextField label="How they're related to you" optional value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="For example: Mother" maxLength={30} /> : null}
            </div>
          ) : null}

          {questions.length ? (
            <fieldset className="plain extra stack-sm" id="sec-safety">
              <legend className="h4">Safety questions <span className="muted">(optional)</span></legend>
              <p className="muted small">{usingMe || (!signedIn && who === 'me') ? 'Answer what you know.' : 'Answer for them, if you know.'} The centre gets your answers and checks again when you arrive.</p>
              {questions.map((q) => (
                <div key={q.id} className="safety-q" role="group" aria-label={q.text}>
                  <span>{q.text}{q.help ? <span className="muted small"> {q.help}</span> : null}</span>
                  <div className="safety-opts">
                    {([['yes', 'Yes'], ['no', 'No'], ['not_sure', 'Not sure']] as const).map(([v, l]) => <button key={v} type="button" className={`chip-btn${safety[q.id] === v ? ' on' : ''}`} aria-pressed={safety[q.id] === v} onClick={() => setSafety({ ...safety, [q.id]: safety[q.id] === v ? undefined! : v })}>{l}</button>)}
                  </div>
                </div>
              ))}
            </fieldset>
          ) : null}

          <div className="extras">
            <div className="extra" id="sec-letter">
              <h3 className="h4">Request letter <span className="muted">(optional)</span></h3>
              {resqLetter && !letter ? <p className="small"><Icon name="report" size={16} /> Your request letter goes with this booking. The centre sees it.</p> : <p className="muted small">If a doctor wrote you a request, add a photo or PDF. The centre sees it.</p>}
              <label className="file-pick">
                <Icon name="camera" size={18} />
                <span>{letter ? `${letter.name} · ${Math.max(1, Math.round(letter.size / 1024))} KB` : 'Add a photo or PDF'}</span>
                <input type="file" accept="image/*,application/pdf" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > 10 * 1024 * 1024) { setErrors({ ...errors, letter: 'That file is over 10 MB. Try a photo instead.' }); return; } setErrors({ ...errors, letter: undefined }); setLetter(f); }} />
              </label>
              {letter ? <button type="button" className="link-btn" onClick={() => setLetter(null)}>Remove</button> : null}
              {errors.letter ? <p className="field-err" role="alert">{errors.letter}</p> : null}
              {!letter ? <p className="small">No request? <Link to="/consult">A ResQ doctor can call you, free</Link>.</p> : null}
            </div>

            <div className="extra" id="sec-more">
              <button type="button" className="extra-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
                <span><b>More for the centre</b> <span className="muted">(optional)</span></span><Icon name="chevronDown" size={18} className={moreOpen ? 'flip' : ''} />
              </button>
              {moreOpen ? (
                <div className="stack">
                  <NoteField value={note} onChange={setNote} />
                  {who === 'me' ? <TextField label={`Your patient ID at ${c.name}`} optional value={num ?? account?.centreNumbers?.[c.providerId] ?? ''} onChange={(e) => setNum(e.target.value)} hint="If you've been there before. It helps them find your earlier records." maxLength={30} autoComplete="off" /> : null}
                  <label className="toggle"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep a family member updated</span></label>
                  {keep ? (
                    <div className="stack-sm">
                      <NameFields value={carer.name} onChange={(n) => setCarer({ ...carer, name: n })} />
                      <PhoneField label="Phone number" dial={carer.dial} onDial={(v) => setCarer({ ...carer, dial: v })} value={carer.phone} onChange={(v) => setCarer({ ...carer, phone: v })} hint="They get texts about this booking. They can't change it." />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {askContacts ? (
              <div className="extra" id="sec-contacts">
                <button type="button" className="extra-toggle" aria-expanded={contactsOpen} onClick={() => setContactsOpen(!contactsOpen)}>
                  <span><b>Emergency contact and next of kin</b> <span className="muted">(optional)</span></span><Icon name="chevronDown" size={18} className={contactsOpen ? 'flip' : ''} />
                </button>
                {contactsOpen ? (
                  <div className="stack">
                    <ContactFields value={ec} onChange={setEc} label="Emergency contact" />
                    <label className="toggle"><input type="checkbox" checked={sameAs} onChange={(e) => setSameAs(e.target.checked)} /><span>Next of kin is the same person</span></label>
                    {!sameAs ? <ContactFields value={nok} onChange={setNok} label="Next of kin" /> : null}
                    {signedIn ? <p className="muted small">Saved to your profile, so we only ask once.</p> : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {stepTime && stage === 'choose' ? (
        <div className="step-go">
          {slot ? <p className="step-go-sum"><b>{slotLabel(slot)}</b><span className="muted">{m ? ` · ${ngn(m.total + fee)}` : ''}</span></p> : <p className="muted step-go-sum">Choose a time to continue</p>}
          <Button variant="primary" size="lg" disabled={!slot} onClick={goReview}>Continue to review</Button>
        </div>
      ) : null}

      {stepWho && m && stage === 'review' ? (
        <section className="step review" aria-labelledby="s2">
          <Steps at={2} onBack={() => setStage('choose')} />
          <h2 id="s2" className="step-h">Review</h2>
          <div className="review-grid">
          <div className="review-facts">
            <ReviewBlock title="Your visit" onChange={() => changeAt('sec-time')}>
              <div><dt>What</dt><dd>{visitTitle({ scanType, bodyParts: chosen, contrast: contrast === 'Not Specified' ? null : contrast })}{contrast === 'Not Specified' ? <span className="muted"> · the centre will confirm if contrast is needed</span> : null}</dd></div>
              <div><dt>Where</dt><dd>{c.name}, {c.address.area}</dd></div>
              <div><dt>When</dt><dd>{slot ? `${slotLabel(slot)}${tzNote()}` : ''}</dd></div>
            </ReviewBlock>
            <ReviewBlock title="Who it's for" onChange={fixedPerson ? undefined : () => changeAt('sec-who', () => setMeEdit(true))}>
              <div><dt>Name</dt><dd>{fixedPerson ? `${fixedPerson.firstName} ${fixedPerson.lastName}` : `${d.first} ${d.last}`.trim()}</dd></div>
              {(fixedPerson?.dob ?? d.dob) ? <div><dt>Date of birth</dt><dd>{formatDate(fixedPerson?.dob ?? d.dob)}</dd></div> : null}
              {(fixedPerson?.sex ?? d.sex) ? <div><dt>Sex</dt><dd>{fixedPerson?.sex ?? d.sex}</dd></div> : null}
              {usingMe ? <div><dt>Phone number</dt><dd>{formatPhone(account?.phone ?? '') || 'Not added'}</dd></div> : d.phone ? <div><dt>Phone number</dt><dd>{d.dial} {d.phone}</dd></div> : null}
              {!signedIn && who === 'other' && you.phone ? <div><dt>Updates to</dt><dd>{joinName(you.name)} · {you.dial} {you.phone}</dd></div> : null}
            </ReviewBlock>
            <ReviewBlock title="Request letter" onChange={() => changeAt('sec-letter')} action={letter || resqLetter ? 'Change' : 'Add'} body={letter ? <div className="rv-letter"><LetterThumb file={letter} /><span><b>{letter.name}</b><span className="muted small">{Math.max(1, Math.round(letter.size / 1024))} KB · the centre sees it</span></span></div>
                : resqLetter ? <p>From your call with a ResQ doctor</p> : <p className="muted">None added</p>} />
            {questions.length ? (
              <ReviewBlock title="Safety check" onChange={() => changeAt('sec-safety')} action={Object.keys(safety).some((k) => safety[k]) ? 'Change' : 'Answer'} body={Object.keys(safety).some((k) => safety[k]) ? undefined : <p className="muted">Not answered. The centre asks when you arrive.</p>}>
                {questions.filter((q) => safety[q.id]).map((q) => <div key={q.id}><dt>{q.text}</dt><dd className={safety[q.id] === 'yes' ? 'rv-yes' : ''}>{safety[q.id] === 'yes' ? 'Yes' : safety[q.id] === 'no' ? 'No' : 'Not sure'}</dd></div>)}
              </ReviewBlock>
            ) : null}
            {note.trim() || num || keep || toContact(ec) ? (
              <ReviewBlock title="For the centre" onChange={() => changeAt(toContact(ec) && !note.trim() && !num && !keep ? 'sec-contacts' : 'sec-more', () => { setMoreOpen(true); if (toContact(ec)) setContactsOpen(true); })}>
                {note.trim() ? <div><dt>Note</dt><dd>{note.trim()}</dd></div> : null}
                {num ? <div><dt>Patient ID</dt><dd>{num}</dd></div> : null}
                {keep && nameFilled(carer.name) ? <div><dt>Updates also to</dt><dd>{joinName(carer.name)} · {carer.dial} {carer.phone}</dd></div> : null}
                {toContact(ec) ? <div><dt>Emergency contact</dt><dd>{joinName(ec.name)} · {ec.relationship || 'Other'}</dd></div> : null}
              </ReviewBlock>
            ) : (
              <button type="button" className="link-btn rv-add" onClick={() => changeAt('sec-more', () => setMoreOpen(true))}>Add a note or your patient ID for the centre</button>
            )}
          </div>
          <div className="card pad stack check">
            <PriceLines lines={m.lines.map((l) => ({ name: l.service.name, price: l.service.price, bodyPart: l.bodyPart }))} money={{ serviceTotal: m.total, transactionFee: fee, discount: 0, amountDue: m.total + fee }} />
            {includes.map((l) => <p key={l.service.serviceId} className="muted small"><b>{l.service.name} includes:</b> {l.service.includes!.join(', ')}.</p>)}
            {c.atCentreCharges?.length ? <AtCentre charges={c.atCentreCharges} /> : null}
            {prep.length ? (
              <div className="stack-sm">
                <p className="small"><b>To get ready</b></p>
                <ul className="ticks small">{prep.map((x) => <li key={x}><Icon name="check" size={14} />{x}</li>)}</ul>
              </div>
            ) : null}
            <p className="muted small">Have a discount code? Add it when you pay.</p>
            <Banner tone={c.instantBooking ? 'done' : 'progress'} icon={c.instantBooking ? 'bolt' : 'shield'}>
              {c.instantBooking ? 'This centre accepts at once. You pay next to secure the time.' : `${c.name} confirms within ${c.confirmWithinHours ?? policy?.centreAnswerHours ?? 24} hours. You pay only after they accept.`}
            </Banner>
            <p className="muted small">Free to change or cancel up to {policy?.lateWindowHours ?? 24} hours before.</p>
            {!signedIn && !fixedPerson ? <ConsentCheck checked={agree} onChange={(v) => { setAgree(v); setAgreeErr(''); }} error={agreeErr} /> : null}
            {problem ? <Banner tone="danger" icon="alert">{problem}</Banner> : null}
            <div><Button variant="primary" size="lg" loading={busy && !confirm} disabled={busy} onClick={start}>Book</Button></div>
          </div>
          </div>
        </section>
      ) : null}

      <Sheet open={!!confirm} onClose={() => setConfirm(null)} title="Is this number right?">
        {confirm ? (
          <div className="stack">
            <p>We'll send the confirmation, reminders and your receipt to</p>
            <p className="confirm-num tnum">{formatPhone(confirm.phone ?? '')}</p>
            {confirm.email ? <p className="muted small">The receipt also goes to {confirm.email}.</p> : null}
            <Button variant="primary" size="lg" full loading={busy} onClick={() => void send(confirm)}>Yes, book</Button>
            <Button variant="secondary" full onClick={() => { setConfirm(null); setTimeout(() => document.querySelector<HTMLInputElement>('input[type="tel"]')?.focus(), 50); }}>Change the number</Button>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

/** One part of Review, read-only, with its own Change (D153). */
function ReviewBlock({ title, onChange, action = 'Change', children, body }: { title: string; onChange?: () => void; action?: string; children?: React.ReactNode; body?: React.ReactNode }) {
  return (
    <section className="rv-block">
      <div className="rv-head"><h3 className="h4">{title}</h3>{onChange ? <button type="button" className="link-btn" onClick={onChange} aria-label={`${action}: ${title}`}>{action}</button> : null}</div>
      {body ?? <dl className="view-rows">{children}</dl>}
    </section>
  );
}

/** A small preview of the letter you added: the photo itself, or a document icon for a PDF. */
function LetterThumb({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file.type.startsWith('image/')) return;
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url ? <img className="rv-thumb" src={url} alt="" /> : <span className="rv-thumb rv-doc" aria-hidden="true"><Icon name="report" size={22} /></span>;
}
