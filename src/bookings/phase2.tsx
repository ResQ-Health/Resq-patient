// Phase 2 on the booking page: what the centre asks you (a new price, another time, part unavailable, a letter),
// what the centre should know (safety answers, a note, who gets updates, your number there), a card dispute,
// the receipt and Payments & Refunds (D128 to D131).
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Booking, MoneyItem, Receipt } from '../contract/portal';
import { askView, longDay, slotLabel, tzNote, visitTitle } from '../domain/booking';
import { putBooking, refreshBookings } from '../data/queries';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useResource } from '../data/store';
import { useSession } from '../session/session';
import { Back, ErrorPage, LoadingPage, PriceLines, ngn } from '../pages/common';
import { Banner, Button, ButtonLink, Chip, EmptyState, Sheet, Skeleton, TextField, useToast } from '../ui/components';
import { PhoneField } from '../ui/forms';
import { validatePhone, type Dial } from '../auth/validation';
import { Icon } from '../ui/Icon';
import { formatDate, formatPhone, formatTime } from '../lib/format';
import { joinName, NameFields, nameEmpty, nameFilled, splitName } from '../ui/names';

function readFile(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}

/* ───────── What the centre asks ───────── */

export function AskCard({ b }: { b: Booking }) {
  const toast = useToast();
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [err, setErr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const a = b.ask;
  const v = askView(b);
  if (!a || !v || a.kind === 'price') return null; // price changes need no approval (D147)
  const answer = async (yes: boolean) => {
    setBusy(yes ? 'yes' : 'no'); setErr('');
    try {
      const r = await api('POST /bookings/:id/answer', { params: { id: b.id }, body: { yes } });
      putBooking(r.booking); refreshBookings();
      toast({ tone: yes ? 'done' : 'neutral', title: yes ? 'Done' : 'Got it', body: yes ? (r.booking.state === 'accepted' ? 'The centre has it. You can pay now.' : 'Saved.') : r.booking.state === 'cancelled_by_person' ? 'Cancelled. Nothing was kept.' : 'Choose another centre below.' });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(null); }
  };
  const sendLetter = async () => {
    if (!file) return;
    setBusy('yes'); setErr('');
    try {
      const { fileId } = await api('POST /uploads', { body: { name: file.name, type: file.type, size: file.size, data: await readFile(file) } });
      const r = await api('POST /bookings/:id/letter', { params: { id: b.id }, body: { fileId } });
      putBooking(r.booking); refreshBookings();
      toast({ tone: 'progress', title: 'Letter sent', body: `${b.centre?.name ?? 'The centre'} will look at it and answer.` });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(null); }
  };
  return (
    <section id="ask" className="card pad stack ask" aria-labelledby="ask-h">
      <h2 id="ask-h" className="h3">{a.kind === 'time' ? 'Take the new time?' : a.kind === 'partial' ? 'Go ahead without it?' : 'Add your request letter'}</h2>
      {a.kind === 'time' ? (
        <>
          {a.note ? <p>{b.centre?.name} says: {a.note}</p> : null}
          <div className="ask-compare">
            <div><span className="muted small">You asked for</span><b>{b.slot ? slotLabel(b.slot) : ''}</b></div>
            <div className="new"><span className="muted small">They offer</span><b>{slotLabel(a.slot)}{tzNote()}</b></div>
          </div>
          <div className="ask-acts">
            <Button variant="primary" loading={busy === 'yes'} disabled={!!busy} onClick={() => void answer(true)}>Take {slotLabel(a.slot)}</Button>
            <Button variant="secondary" loading={busy === 'no'} disabled={!!busy} onClick={() => void answer(false)}>Choose another centre</Button>
          </div>
        </>
      ) : null}
      {a.kind === 'partial' ? (
        <>
          <p>{b.centre?.name} can't do {a.unavailable.map((x) => x.name.toLowerCase()).join(' and ')}{a.note ? `: ${a.note.charAt(0).toLowerCase()}${a.note.slice(1)}` : '.'}</p>
          <p className="muted small">Go ahead with the rest and pay {ngn(b.money.serviceTotal - a.unavailable.reduce((n, x) => n + x.price, 0))} for the service, or choose a centre that can do it all.</p>
          <div className="ask-acts">
            <Button variant="primary" loading={busy === 'yes'} disabled={!!busy} onClick={() => void answer(true)}>Go ahead without it</Button>
            <Button variant="secondary" loading={busy === 'no'} disabled={!!busy} onClick={() => void answer(false)}>Choose another centre</Button>
          </div>
        </>
      ) : null}
      {a.kind === 'letter' ? (
        <>
          <p>{a.note}</p>
          <label className="file-pick">
            <Icon name="camera" size={18} />
            <span>{file ? `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB` : 'Add a photo or PDF'}</span>
            <input type="file" accept="image/*,application/pdf" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > 10 * 1024 * 1024) { setErr('That file is over 10 MB. Try a photo instead.'); return; } setErr(''); setFile(f); }} />
          </label>
          <div className="ask-acts">
            <Button variant="primary" loading={busy === 'yes'} disabled={!file || !!busy} onClick={() => void sendLetter()}>Send to {b.centre?.name}</Button>
            <ButtonLink to="/consult" variant="secondary">No letter? Talk to a ResQ doctor</ButtonLink>
          </div>
        </>
      ) : null}
      {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
    </section>
  );
}

/* ───────── A card dispute ───────── */

export function DisputeNote({ b }: { b: Booking }) {
  const d = b.money.dispute;
  if (!d) return null;
  if (d.status === 'open') return <Banner tone="progress" icon="shield">Your bank asked about this payment on {formatDate(d.openedAt)}. ResQ is answering it with your booking details; you don't need to do anything. Changing or cancelling is paused until it closes, usually within a few weeks.</Banner>;
  return <Banner icon="info">Your bank's review closed{d.outcome === 'refunded' ? ': the payment was returned to you.' : ': the payment stands.'}</Banner>;
}

/* ───────── For the centre: safety, note, updates, your number ───────── */

export function ForCentre({ b }: { b: Booking }) {
  const { account } = useSession();
  const toast = useToast();
  const open = ['to_book', 'requested', 'accepted', 'paid'].includes(b.state);
  const [edit, setEdit] = useState<'note' | 'updates' | 'number' | null>(null);
  const [note, setNote] = useState(b.note ?? '');
  const [num, setNum] = useState(b.centrePatientNumber ?? '');
  const [cg, setCg] = useState({ name: splitName(b.caregiver?.name), dial: '+234' as Dial, phone: b.caregiver?.phone?.replace(/^\+234/, '0') ?? '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (body: { note?: string | null; caregiver?: Booking['caregiver']; centrePatientNumber?: string | null }) => {
    setBusy(true); setErr('');
    try {
      const r = await api('PUT /bookings/:id/details', { params: { id: b.id }, body });
      putBooking(r.booking); refreshBookings(); setEdit(null);
      toast({ tone: 'done', title: 'Saved', body: 'The centre will see it.' });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const you = b.bookedBy ? b.bookedBy.name : 'You';
  const updatesTo = [`${you}${account?.phone ? ` (${formatPhone(account.phone)})` : b.person.phone ? ` (${formatPhone(b.person.phone)})` : ''}`, ...(b.caregiver ? [`${b.caregiver.name} (${formatPhone(b.caregiver.phone)})`] : [])];
  if (!b.centre) return null;
  return (
    <section className="card pad stack" aria-labelledby="fc-h">
      <h2 id="fc-h" className="h3">For the centre</h2>
      <dl className="facts">
        <div><dt>Updates go to</dt><dd><span className="edit-row"><span>{updatesTo.join(' and ')}</span>{open ? <button type="button" className="link-btn" onClick={() => setEdit('updates')}>{b.caregiver ? 'Change' : 'Add someone'}</button> : null}</span></dd></div>
        <div><dt>Note</dt><dd><span className="edit-row"><span>{b.note ?? <span className="muted">None</span>}</span>{open ? <button type="button" className="link-btn" onClick={() => setEdit('note')}>{b.note ? 'Change' : 'Add'}</button> : null}</span></dd></div>
        <div><dt>Patient ID</dt><dd><span className="edit-row"><span className="tnum">{b.centrePatientNumber ?? <span className="muted">Not added</span>}</span>{open ? <button type="button" className="link-btn" onClick={() => setEdit('number')}>{b.centrePatientNumber ? 'Change' : 'Add'}</button> : null}</span></dd></div>
      </dl>
      {b.safety?.length ? (
        <div className="stack-sm">
          <p className="small"><b>Your safety answers</b> <span className="muted">· {b.centre.name} has them and checks again when you arrive</span></p>
          <ul className="safety-list small">{b.safety.map((x) => <li key={x.id}><span>{x.text}</span><b>{x.answer === 'yes' ? 'Yes' : x.answer === 'no' ? 'No' : 'Not sure'}</b></li>)}</ul>
        </div>
      ) : null}

      <Sheet open={edit === 'note'} onClose={() => setEdit(null)} title="Anything the centre should know?">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ note: note.trim() || null }); }}>
          <NoteField value={note} onChange={setNote} />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <Button type="submit" variant="primary" full loading={busy}>Save</Button>
        </form>
      </Sheet>
      <Sheet open={edit === 'number'} onClose={() => setEdit(null)} title={`Your number at ${b.centre.name}`}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ centrePatientNumber: num.trim() || null }); }}>
          <TextField label="Patient ID" optional value={num} onChange={(e) => setNum(e.target.value)} hint="If you've been there before. It helps them find your earlier scans. We'll fill it in next time." maxLength={30} autoComplete="off" />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <Button type="submit" variant="primary" full loading={busy}>Save</Button>
        </form>
      </Sheet>
      <Sheet open={edit === 'updates'} onClose={() => setEdit(null)} title="Who gets updates">
        <form className="stack" onSubmit={(e) => {
          e.preventDefault();
          if (nameEmpty(cg.name) && !cg.phone.trim()) { void save({ caregiver: null }); return; }
          const ph = validatePhone(cg.dial, cg.phone);
          if (!nameFilled(cg.name) || !ph.ok) { setErr(!ph.ok ? ph.err ?? 'Check the phone number.' : 'Enter a first and last name.'); return; }
          void save({ caregiver: { name: joinName(cg.name), phone: ph.dest! } });
        }}>
          <p className="muted small">{you === 'You' ? 'You always' : `${you} always`} get the confirmation, reminders and receipt. Add one family member to get the same texts. They can't change the booking.</p>
          <NameFields value={cg.name} onChange={(n) => setCg({ ...cg, name: n })} />
          <PhoneField label="Phone number" dial={cg.dial} onDial={(v) => setCg({ ...cg, dial: v })} value={cg.phone} onChange={(v) => setCg({ ...cg, phone: v })} />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <Button type="submit" variant="primary" full loading={busy}>Save</Button>
          {b.caregiver ? <Button variant="quiet" full disabled={busy} onClick={() => void save({ caregiver: null })}>Stop their updates</Button> : null}
        </form>
      </Sheet>
    </section>
  );
}

export function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor="cnote">Note for the centre <span className="muted">(optional)</span></label>
      <textarea id="cnote" rows={3} maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} placeholder="For example: I use a wheelchair." />
      <p className="field-hint">The centre sees this before your visit, so they can plan.</p>
    </div>
  );
}

/* ───────── Receipt ───────── */

export function ReceiptPage() {
  const { id } = useParams();
  const fetcher = useCallback(async (signal: AbortSignal) => (await api('GET /bookings/:id/receipt', { signal, params: { id: id! } })).receipt, [id]);
  const res = useResource<Receipt>(id ? `receipt:${id}` : null, fetcher, 60_000);
  const [sent, setSent] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const { booking: b, issuer } = res.data;
  const p = b.money.paid!;
  const method = p.method === 'bank_transfer' ? 'Bank transfer' : p.method === 'ussd' ? 'USSD' : 'Card';
  const email = async () => {
    setBusy(true); setErr('');
    try { setSent((await api('POST /bookings/:id/receipt/email', { params: { id: b.id } })).sentTo); } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-mid">
      <Back to={`/bookings/${b.id}`} label="Your booking" />
      <article className="card pad stack receipt" aria-labelledby="rc-h">
        <div className="receipt-head">
          <div className="stack-sm">
            <h1 id="rc-h" className="h2" tabIndex={-1}>Receipt</h1>
            <p className="muted small">{issuer.name}{issuer.rcNumber ? ` · RC ${issuer.rcNumber}` : ''}{issuer.address ? ` · ${issuer.address}` : ''} · {issuer.email}</p>
          </div>
          <Chip tone={b.money.dispute?.status === 'open' ? 'progress' : 'done'} size="sm">{b.money.dispute?.status === 'open' ? 'Under review by your bank' : 'Paid'}</Chip>
        </div>
        <dl className="facts">
          <div><dt>Receipt for</dt><dd>{b.bookedBy ? `${b.bookedBy.name}, for ${b.person.firstName} ${b.person.lastName}` : `${b.person.firstName} ${b.person.lastName}`}</dd></div>
          <div><dt>Booking</dt><dd className="tnum">{b.reference}</dd></div>
          <div><dt>Service</dt><dd>{visitTitle(b.scan)}</dd></div>
          <div><dt>Centre</dt><dd>{b.centre?.name}, {b.centre?.address.area}</dd></div>
          {b.slot ? <div><dt>Visit</dt><dd>{longDay(b.slot.date)}, {b.slot.time}</dd></div> : null}
          <div><dt>Paid</dt><dd>{formatDate(p.at)}, {formatTime(p.at)}</dd></div>
          <div><dt>Method</dt><dd>{method}{p.source ? ` · ${p.source}` : ''}</dd></div>
          <div><dt>Payment ref</dt><dd className="tnum">{p.reference}</dd></div>
        </dl>
        <PriceLines lines={b.services} money={{ ...b.money, amountDue: p.amount }} />
        {b.money.discountCode ? <p className="muted small">Discount code {b.money.discountCode}.</p> : null}
        {(b.money.extraPayments ?? []).map((x) => <p key={x.reference} className="small">Balance paid {formatDate(x.at)}: <b className="tnum">{ngn(x.amount)}</b> · ref {x.reference}</p>)}
        {b.refund ? <p className="small">Refund {b.refund.status === 'refunded' ? 'made' : 'started'}: <b className="tnum">{ngn(b.refund.amount)}</b> to {b.refund.to.toLowerCase()} · {b.refund.reason}{b.refund.lateCharge ? ` · ${ngn(b.refund.lateCharge)} kept for a late cancellation` : ''}</p> : null}
        {issuer.taxNote ? <p className="muted small">{issuer.taxNote}</p> : null}
        <p className="muted small">ResQ takes the payment for {b.centre?.name}. The transaction fee covers card and bank charges and isn't refundable.</p>
        <div className="receipt-acts ask-acts">
          <Button variant="primary" icon="download" onClick={() => window.print()}>Save as PDF</Button>
          <Button variant="secondary" icon="mail" loading={busy} onClick={() => void email()}>Email it to me</Button>
        </div>
        {sent ? <p className="small" role="status">Sent to {sent}.</p> : null}
        {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      </article>
      <p className="muted small receipt-acts">Something wrong with this payment? <Link to={`/bookings/${b.id}/problem?kind=payment`}>Report a payment problem</Link></p>
    </div>
  );
}

/* ───────── Payments & Refunds ───────── */

const STATUS: Record<MoneyItem['status'], { label: string; tone: 'done' | 'progress' | 'attention' | 'stopped' | 'neutral' }> = {
  paid: { label: 'Paid', tone: 'done' }, checking: { label: 'Checking', tone: 'progress' }, failed: { label: "Didn't go through", tone: 'attention' },
  initiated: { label: 'Refund started', tone: 'progress' }, processing: { label: 'Processing', tone: 'progress' }, refunded: { label: 'Refunded', tone: 'done' },
  unsuccessful: { label: 'Support is on it', tone: 'attention' }, disputed: { label: 'Bank reviewing', tone: 'progress' },
};

export function PaymentsPage() {
  const fetcher = useCallback(async (signal: AbortSignal) => (await api('GET /payments', { signal })).items, []);
  const res = useResource<MoneyItem[]>('payments:list', fetcher, 15_000);
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Payments & Refunds</h1>
      <p className="muted">Every payment and refund, newest first.</p>
      {res.loading ? <Skeleton h={200} r={16} /> : !res.data ? <ErrorPage error={res.error} onRetry={res.reload} /> : !res.data.length ? (
        <EmptyState icon="receipt" title="No payments yet" body="When you pay for a booking, it shows here with its receipt." />
      ) : (
        <ul className="money-list">
          {res.data.map((x, i) => {
            const st = STATUS[x.status];
            const to = x.status === 'failed' ? `/pay/${x.bookingId}` : x.kind === 'refund' ? `/bookings/${x.bookingId}` : `/bookings/${x.bookingId}/receipt`;
            return (
              <li key={`${x.bookingId}-${x.kind}-${i}`}>
                <Link to={to}>
                  <span><b>{x.kind === 'refund' ? 'Refund' : x.kind === 'balance' ? 'Balance' : 'Payment'}</b> · {x.title}{x.personLabel ? ` for ${x.personLabel}` : ''}</span>
                  <span className={`amt tnum${x.kind === 'refund' ? ' in' : ''}`}>{x.kind === 'refund' ? '+' : ''}{ngn(x.amount)}</span>
                  <span className="muted small">{formatDate(x.at)} · {x.reference}{x.source ? ` · ${x.source}` : ''}</span>
                  <span><Chip size="sm" tone={st.tone}>{x.status === 'failed' ? 'Try again' : st.label}</Chip></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">A problem with a payment? Open the booking and choose Report a problem, or reply to any ResQ text.</p>
    </div>
  );
}
