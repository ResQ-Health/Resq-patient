// Phase 3 on the booking page: the check-in pass, what happened at the visit, and your review (D133, D134).
import { useEffect, useState } from 'react';
import type { Booking, SentMessage } from '../contract/portal';
import { slotLabel as slotLabelOf, slotTime } from '../domain/booking';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { putBooking, refreshBookings } from '../data/queries';
import { Banner, Button, ButtonLink, useToast } from '../ui/components';
import { Icon } from '../ui/Icon';
import { formatPhone, formatRelative, formatTime } from '../lib/format';

/** A QR code of the booking reference, for the desk. The library loads only when a pass is shown. */
function Qr({ text, size = 168 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      const n = q.getModuleCount();
      let d = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      if (live) setSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#09202D"/></svg>`);
    });
    return () => { live = false; };
  }, [text, size]);
  return <div className="qr" role="img" aria-label={`QR code for booking ${text.replace(/^RESQ:/, '')}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function CheckInPass({ b }: { b: Booking }) {
  const [open, setOpen] = useState(false);
  const here = b.state === 'checked_in';
  return (
    <section className="card pad pass" aria-labelledby="pass-h">
      <div className="pass-top">
        <div className="stack-sm">
          <h2 id="pass-h" className="h3">{here ? "You're checked in" : 'Your check-in pass'}</h2>
          <p className="muted small">{here ? `Since ${formatTime(b.visit?.checkedInAt ?? new Date())}. Keep this handy until you're called.` : 'Show this at the front desk, with a photo ID.'}</p>
        </div>
        <span className="pass-ref tnum">{b.reference}</span>
      </div>
      {open || here ? <Qr text={`RESQ:${b.reference}`} /> : <Button variant="secondary" size="sm" icon="scan" onClick={() => setOpen(true)}>Show QR code</Button>}
      <p className="muted small">{b.person.firstName} {b.person.lastName}{b.centrePatientNumber ? ` · patient ID ${b.centrePatientNumber}` : ''}</p>
      <RunningLate b={b} />
    </section>
  );
}

/** "I'm running late": on the day, from 3 hours before the time until an hour after. The centre is told. */
function RunningLate({ b }: { b: Booking }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState('');
  if (!b.slot) return null;
  const at = slotTime(b.slot);
  const now = Date.now();
  if (b.state !== 'paid' || now < at - 3 * 3_600_000 || now > at + 3_600_000) return null;
  if (b.late) return <Banner tone="progress" icon="clock">{b.centre?.name} knows you're running about {b.late.minutes} minutes late. They'll fit you in if they can; you may have to wait.</Banner>;
  const send = async (minutes: 15 | 30 | 60) => {
    setBusy(minutes); setErr('');
    try { const r = await api('POST /bookings/:id/late', { params: { id: b.id }, body: { minutes } }); putBooking(r.booking); refreshBookings(); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(null); }
  };
  if (!open) return <button type="button" className="link-btn" onClick={() => setOpen(true)}>I'm running late</button>;
  return (
    <div className="stack-sm">
      <p className="small"><b>How late will you be?</b> We'll tell {b.centre?.name}.</p>
      <div className="ask-acts">{([15, 30, 60] as const).map((m) => <Button key={m} size="sm" variant="secondary" loading={busy === m} disabled={busy !== null} onClick={() => void send(m)}>{m === 60 ? 'About an hour' : `About ${m} minutes`}</Button>)}</div>
      {err ? <p className="field-err" role="alert">{err}</p> : null}
    </div>
  );
}

/** "Messages we sent": every text and email about this booking, so you can check what you were told. */
export function SentMessages({ b }: { b: Booking }) {
  const [list, setList] = useState<SentMessage[] | null>(null);
  const [err, setErr] = useState('');
  const load = () => { if (!list) api('GET /bookings/:id/messages', { params: { id: b.id } }).then((r) => setList(r.messages)).catch((e) => setErr(describeProblem(e).detail)); };
  return (
    <details className="card pad sent" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) load(); }}>
      <summary><b>Messages we sent</b> <span className="muted small">texts and emails about this booking</span></summary>
      {err ? <p className="field-err">{err}</p> : !list ? <p className="muted small">Loading…</p> : !list.length ? <p className="muted small">Nothing sent yet.</p> : (
        <ul className="sent-list">{list.map((m, i) => <li key={i}><span className="muted small">{m.channel === 'email' ? 'Email' : m.channel === 'whatsapp' ? 'WhatsApp' : 'Text'} to {m.channel === 'email' ? m.to : formatPhone(m.to)} · {formatRelative(m.at)}</span><span>{m.text}</span></li>)}</ul>
      )}
    </details>
  );
}

/** What happened at the visit, when it wasn't a plain "done" (D134). */
export function VisitNote({ b }: { b: Booking }) {
  const open = b.problems?.find((p) => p.kind === 'not_done' && p.status !== 'resolved');
  if (b.state === 'no_show') {
    const asked = b.problems?.some((p) => p.kind === 'marked_absent');
    return (
      <Banner tone="neutral" icon="info" action={asked ? undefined : <ButtonLink to={`/bookings/${b.id}/problem?kind=marked_absent`} variant="secondary" size="sm">I was there</ButtonLink>}>
        {asked ? "Thanks. We're checking with the centre and will reply to you." : 'Missed visits are not refunded. If you were there, tell us and we\u2019ll check with the centre.'}
      </Banner>
    );
  }
  if (b.state === 'not_done' || b.visit?.outcome === 'partly_completed') {
    return (
      <section className="card pad stack-sm" aria-labelledby="vn-h">
        <h2 id="vn-h" className="h3">{b.state === 'not_done' ? "Your visit didn't happen" : 'Part of your visit wasn\u2019t done'}</h2>
        {b.visit?.note ? <p>{b.centre?.name} says: {b.visit.note}</p> : null}
        {b.visit?.notDone?.length ? <p className="muted">Not done: {b.visit.notDone.map((x) => x.name).join(', ')}.</p> : null}
        <p className="muted small">{open ? `Our support team opened a case for you and will reply by ${formatTime(open.replyBy)}. They decide any refund with the centre and keep you updated here.` : 'Our support team has dealt with this.'}</p>
      </section>
    );
  }
  return null;
}

const STARS = [1, 2, 3, 4, 5];

export function ReviewCard({ b }: { b: Booking }) {
  const toast = useToast();
  const r = b.review;
  const [edit, setEdit] = useState(!r);
  const [rating, setRating] = useState(r?.rating ?? 0);
  const [text, setText] = useState(r?.text ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    if (!rating) { setErr('Choose from 1 to 5 stars.'); return; }
    setBusy(true); setErr('');
    try {
      const x = await api('POST /bookings/:id/review', { params: { id: b.id }, body: { rating, text: text.trim() || undefined, privateNote: note.trim() || undefined } });
      putBooking(x.booking); refreshBookings(); setEdit(false); setNote('');
      toast({ tone: 'done', title: r ? 'Review updated' : 'Thanks for your review', body: `It's on ${b.centre?.name}'s page now.` });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { const x = await api('DELETE /bookings/:id/review', { params: { id: b.id } }); putBooking(x.booking); refreshBookings(); setRating(0); setText(''); setEdit(true); toast({ tone: 'neutral', title: 'Review removed', body: '' }); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  if (r && !edit) {
    return (
      <section className="card pad stack-sm" aria-labelledby="rv-h">
        <h2 id="rv-h" className="h3">Your review</h2>
        <p className="stars" aria-label={`${r.rating} out of 5 stars`}>{STARS.map((s) => <Icon key={s} name="star" size={18} className={s <= r.rating ? 'on' : ''} />)}</p>
        {r.text ? <p>{r.text}</p> : null}
        <div className="ask-acts"><Button variant="secondary" size="sm" icon="pen" onClick={() => setEdit(true)}>Edit</Button><Button variant="quiet" size="sm" loading={busy} onClick={() => void remove()}>Remove</Button></div>
      </section>
    );
  }
  return (
    <section className="card pad stack" aria-labelledby="rv-h">
      <h2 id="rv-h" className="h3">How was {b.centre?.name}?</h2>
      <div className="star-pick" role="radiogroup" aria-label="Your rating">
        {STARS.map((s) => <button key={s} type="button" role="radio" aria-checked={rating === s} aria-label={`${s} star${s > 1 ? 's' : ''}`} className={s <= rating ? 'on' : ''} onClick={() => { setRating(s); setErr(''); }}><Icon name="star" size={28} /></button>)}
      </div>
      <div className="field">
        <label htmlFor="rvt">Your review <span className="optional">(optional)</span></label>
        <textarea id="rvt" rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder="What went well, and what could be better?" />
        <p className="field-hint">Shown on the centre's page with your first name and initial.</p>
      </div>
      <div className="field">
        <label htmlFor="rvp">Just for ResQ <span className="optional">(optional)</span></label>
        <textarea id="rvp" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything you'd rather tell us privately" />
        <p className="field-hint">Not shown to anyone else.</p>
      </div>
      {err ? <p className="field-err" role="alert">{err}</p> : null}
      <div className="ask-acts"><Button variant="primary" loading={busy} onClick={() => void save()}>{r ? 'Save' : 'Post review'}</Button>{r ? <Button variant="quiet" onClick={() => setEdit(false)}>Cancel</Button> : null}</div>
    </section>
  );
}

/** Earlier-time alerts (phase 5): we watch the centre's diary and hold an earlier time for you for 30 minutes. */
export function EarlierTime({ b }: { b: Booking }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toast = useToast();
  if (!b.slot || !['requested', 'accepted', 'paid'].includes(b.state) || slotTime(b.slot) - Date.now() < 6 * 3_600_000) return null;
  const o = b.earlier?.offer && Date.parse(b.earlier.offer.holdUntil) > Date.now() ? b.earlier.offer : null;
  const run = async (fn: () => Promise<{ booking: Booking }>, done?: string) => {
    setBusy(true); setErr('');
    try { const r = await fn(); putBooking(r.booking); refreshBookings(); if (done) toast({ tone: 'done', title: done, body: '' }); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  if (o) {
    return (
      <section className="card pad stack-sm ask" aria-labelledby="et-h">
        <h2 id="et-h" className="h3">An earlier time opened</h2>
        <p>{b.centre?.name} has <b>{slotLabelOf(o.slot)}</b>. We're holding it for you until {formatTime(o.holdUntil)}.</p>
        <div className="ask-acts"><Button variant="primary" loading={busy} onClick={() => void run(() => api('POST /bookings/:id/earlier/take', { params: { id: b.id } }), 'Moved to the earlier time')}>Move to {slotLabelOf(o.slot)}</Button><Button variant="quiet" disabled={busy} onClick={() => void run(() => api('PUT /bookings/:id/earlier', { params: { id: b.id }, body: { watching: false } }))}>Keep my time</Button></div>
        {err ? <p className="field-err" role="alert">{err}</p> : null}
      </section>
    );
  }
  return (
    <label className="toggle earlier-toggle">
      <input type="checkbox" checked={!!b.earlier?.watching} disabled={busy} onChange={(e) => void run(() => api('PUT /bookings/:id/earlier', { params: { id: b.id }, body: { watching: e.target.checked } }))} />
      <span>Tell me if an earlier time opens at {b.centre?.name}{err ? <span className="field-err"> {err}</span> : null}</span>
    </label>
  );
}
