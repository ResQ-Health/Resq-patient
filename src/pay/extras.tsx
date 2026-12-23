// Pay page extras: a discount code (D129) and charges paid at the centre (no hidden charges).
import { useState } from 'react';
import type { Booking, Centre } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { putBooking, refreshBookings } from '../data/queries';
import '../care/care.css';
import { ngn } from '../pages/common';
import { Button, TextField } from '../ui/components';

export function DiscountCode({ b }: { b: Booking }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (remove = false) => {
    setBusy(true); setErr('');
    try {
      const r = remove
        ? await api('DELETE /bookings/:id/discount', { params: { id: b.id } })
        : await api('POST /bookings/:id/discount', { params: { id: b.id }, body: { code: code.trim() } });
      putBooking(r.booking); refreshBookings();
      if (!remove) { setOpen(false); setCode(''); }
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  if (b.money.discountCode) {
    return (
      <p className="disc-on small">
        <span><b>{b.money.discountCode}</b> applied: {ngn(b.money.discount)} off the service. The fee stays the same.</span>
        <Button size="sm" variant="quiet" loading={busy} onClick={() => void run(true)}>Remove</Button>
      </p>
    );
  }
  if (!open) return <button type="button" className="link-btn" onClick={() => setOpen(true)}>Have a discount code?</button>;
  return (
    <form className="disc" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void run(); }}>
      <TextField label="Discount code" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(''); }} error={err} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      <Button type="submit" variant="secondary" loading={busy} disabled={!code.trim()}>Apply</Button>
    </form>
  );
}

/** Someone else pays (phase 5): a link that lasts until the pay-by time. Their card is where any refund goes. */
export function PayLink({ b }: { b: Booking }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  // The preview runs on a hash router; live builds use real paths.
  const hashed = window.location.hash.startsWith('#/');
  const link = b.payLink ? (hashed ? `${window.location.origin}${window.location.pathname}${window.location.search}#${b.payLink.url}` : `${window.location.origin}${b.payLink.url}`) : '';
  const run = async () => {
    setBusy(true); setErr('');
    try { const r = await api('POST /bookings/:id/pay-link', { params: { id: b.id } }); putBooking(r.booking); refreshBookings(); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const share = async () => {
    const text = `Could you pay for ${b.person.firstName}'s ${b.scan.scanType.toLowerCase()} at ${b.centre?.name}? ${link}`;
    try { if (navigator.share) await navigator.share({ title: 'ResQ payment', text }); else { await navigator.clipboard.writeText(link); setCopied(true); } } catch { /* closed */ }
  };
  if (!b.payLink) return <><button type="button" className="link-btn" disabled={busy} onClick={() => void run()}>Ask someone else to pay</button>{err ? <p className="field-err" role="alert">{err}</p> : null}</>;
  return (
    <div className="card pad stack-sm paylink">
      <input className="care-ta" readOnly value={link} aria-label="Payment link" onFocus={(e) => e.target.select()} />
      <div className="ask-acts"><Button size="sm" variant="secondary" icon="share" onClick={() => void share()}>{copied ? 'Copied' : 'Share the link'}</Button></div>
    </div>
  );
}

export function AtCentre({ charges }: { charges: NonNullable<Centre['atCentreCharges']> }) {
  return (
    <div className="at-centre">
      <p className="small"><b>Paid at the centre, not here</b></p>
      <ul className="small">
        {charges.map((c) => <li key={c.name}><span>{c.name}{c.note ? <span className="muted"> · {c.note}</span> : null}</span><span className="tnum">{ngn(c.amount)}</span></li>)}
      </ul>
    </div>
  );
}
