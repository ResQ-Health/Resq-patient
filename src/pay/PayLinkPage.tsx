// Someone else pays by link (phase 5). The link shows what is being paid for and nothing clinical: the scan, the
// centre, the time, the first name and initial. A refund goes back to the payer's own card (D117).
import { useCallback, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { PayLinkView } from '../contract/portal';
import { api } from '../api/client';
import { demo } from '../api/demo';
import { describeProblem } from '../api/errors';
import { useResource } from '../data/store';
import { isMock } from '../lib/env';
import { ErrorPage, LoadingPage, ngn } from '../pages/common';
import { Banner, Button, Sheet, TextField } from '../ui/components';
import { Icon } from '../ui/Icon';
import { longDay } from '../domain/booking';
import '../bookings/bookings.css';
import { blankName, joinName, NameFields, nameFilled, type Name } from '../ui/names';

export function PayLinkPage() {
  const { token = '' } = useParams();
  const res = useResource<PayLinkView>(`paylink:${token}`, useCallback(async (signal) => (await api('GET /pay-links/:token', { signal, params: { token } })).link, [token]), 5_000);
  const [name, setName] = useState<Name>(blankName);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkout, setCheckout] = useState<{ ref: string; amount: number } | null>(null);
  const key = useRef(`pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const l = res.data;
  const pay = async () => {
    if (!nameFilled(name)) { setErr('Enter your first and last name.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await api('POST /pay-links/:token/pay', { params: { token }, body: { name: joinName(name), email: email.trim() || undefined, idempotencyKey: key.current } });
      if (r.checkoutUrl.startsWith('mock:')) setCheckout({ ref: r.reference, amount: r.amount }); else window.location.assign(r.checkoutUrl);
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const when = l.when ? `${longDay(l.when.slice(0, 10))}, ${l.when.slice(11)}` : '';
  if (l.state === 'paid') {
    return (
      <div className="page page-narrow pay"><div className="pay-state">
        <span className="pay-tick" aria-hidden="true"><Icon name="check" size={34} /></span>
        <h1 className="display page-title" tabIndex={-1}>Paid. Thank you</h1>
        <p className="lead">{l.askedBy} has been told. {l.forName}'s visit is confirmed. If it's ever refunded, the money comes back to your card.</p>
      </div></div>
    );
  }
  return (
    <div className="page page-narrow pay">
      <header className="stack-sm">
        <h1 className="display page-title" tabIndex={-1}>{l.askedBy} asked you to pay</h1>
        <p className="lead">For {l.forName}'s visit, booked through ResQ Health.</p>
      </header>
      {l.state === 'expired' ? <Banner tone="stopped" icon="alert">This link has expired. Ask {l.askedBy} for a new one.</Banner> : (
        <section className="card pad stack">
          <dl className="facts">
            <div><dt>What</dt><dd>{l.title}</dd></div>
            <div><dt>Where</dt><dd>{l.centre}</dd></div>
            {when ? <div><dt>When</dt><dd>{when}</dd></div> : null}
            <div><dt>Amount</dt><dd className="tnum"><b>{ngn(l.amount)}</b> <span className="muted small">with the transaction fee</span></dd></div>
          </dl>
          <NameFields value={name} onChange={(n) => { setName(n); setErr(''); }} auto />
          <TextField label="Email" optional type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" hint="For your receipt." />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <Button variant="primary" size="lg" full loading={busy} onClick={() => void pay()}>Pay {ngn(l.amount)}</Button>
          <p className="muted small pay-safe"><Icon name="lock" size={14} />Secured by Paystack.</p>
        </section>
      )}
      {isMock ? (
        <Sheet open={!!checkout} onClose={() => setCheckout(null)} title="Paystack (demo)">
          {checkout ? <div className="stack">
            <p className="muted">This stands in for Paystack's checkout page.</p>
            <Button variant="primary" size="lg" full onClick={async () => { const c = checkout; setCheckout(null); await demo(`/paystack/${c.ref}`, { outcome: 'paid' }); void res.reload(); }}>Pay {ngn(checkout.amount)}</Button>
            <Button variant="quiet" full onClick={async () => { const c = checkout; setCheckout(null); await demo(`/paystack/${c.ref}`, { outcome: 'failed' }); setErr("The payment didn't go through. Nothing was taken. Try again."); }}>The payment fails</Button>
          </div> : null}
        </Sheet>
      ) : null}
    </div>
  );
}
