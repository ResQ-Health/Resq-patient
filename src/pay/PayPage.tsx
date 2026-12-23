// Paying for an accepted booking (D91). Paystack takes the payment; the server confirms it with Paystack,
// never on the browser's word. An unclear result is checked for up to 30 minutes with Pay locked (D97).
import { track } from '../lib/telemetry';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import type { Booking } from '../contract/portal';
import { longDay, payByLabel, slotLabel, stateView, tzNote, visitTitle } from '../domain/booking';
import { AtCentre, DiscountCode, PayLink } from './extras';
import { putBooking, refreshBookings, useBooking, usePolicy } from '../data/queries';
import { api } from '../api/client';
import { demo } from '../api/demo';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { Back, GuestNote, LoadingPage, PriceLines, ErrorPage, ngn } from '../pages/common';
import { Banner, Button, ButtonLink, Sheet, Spinner } from '../ui/components';
import { Icon } from '../ui/Icon';
import { isMock } from '../lib/env';
import '../book/book.css';
import '../bookings/bookings.css';

type Phase = 'ready' | 'opening' | 'checking' | 'failed' | 'paid';

export function PayPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const res = useBooking(id);
  const policy = usePolicy().data;
  const { account, updateAccount } = useSession();
  const [phase, setPhase] = useState<Phase>('ready');
  const payKey = useRef(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const [err, setErr] = useState('');
  const [checkout, setCheckout] = useState<{ ref: string; amount: number } | null>(null);
  const started = useRef<number | null>(null);
  const b = res.data;

  // Back from Paystack (?reference=), or after the in-app stand-in: ask the server what happened.
  const verify = async (reference: string) => {
    setPhase('checking');
    started.current ??= Date.now();
    try {
      const r = await api('GET /payments/verify/:reference', { params: { reference } });
      putBooking(r.booking);
      refreshBookings();
      if (r.status === 'paid') {
        track('payment_succeeded');
        setPhase('paid');
        if (account) void api('GET /auth/me').then((m) => updateAccount(m.account)).catch(() => {});
      } else if (r.status === 'failed') { track('payment_failed'); setPhase('failed'); }
      else if (Date.now() - started.current < (policy?.paymentCheckMinutes ?? 30) * 60_000) setTimeout(() => void verify(reference), 4000);
    } catch (e) {
      setErr(describeProblem(e).detail);
      setPhase('failed');
    }
  };

  const ref = params.get('reference') ?? params.get('trxref');
  useEffect(() => {
    if (ref) void verify(ref);
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps

  if (res.loading) return <LoadingPage />;
  if (!b) return <ErrorPage error={res.error} onRetry={res.reload} />;

  const balance = b.state === 'paid' && (b.money.balanceDue ?? 0) > 0;
  if (phase === 'paid' || (b.state === 'paid' && phase !== 'checking' && !balance)) return <Paid b={b} />;
  if (b.money.payment === 'checking' || phase === 'checking') {
    return (
      <div className="page page-narrow pay">
        <div className="pay-state">
          <Spinner size={40} label="Checking" />
          <h1 className="display page-title" tabIndex={-1}>Checking your payment</h1>
          <p className="lead">Your bank hasn't confirmed it yet. This usually takes a minute or two. You won't be charged twice, so please don't pay again.</p>
          <ButtonLink to={`/bookings/${b.id}`} variant="secondary">I'll wait on my booking</ButtonLink>
        </div>
      </div>
    );
  }
  if (b.state !== 'accepted' && !balance) {
    const v = stateView(b);
    return (
      <div className="page page-narrow pay">
        <Back to={`/bookings/${b.id}`} label="Your booking" />
        <h1 className="display page-title" tabIndex={-1}>{b.state === 'requested' ? 'Not yet. The centre is still deciding' : "There's nothing to pay"}</h1>
        <p className="lead">{v.line}</p>
        <ButtonLink to={`/bookings/${b.id}`} variant="primary">See your booking</ButtonLink>
      </div>
    );
  }

  const due = balance ? b.money.balanceDue! : b.money.amountDue;

  const pay = async () => {
    setErr('');
    setPhase('opening');
    try {
      // One key per attempt on this booking: a double tap or a retry returns the same checkout (no second charge).
      track('payment_started');
      const r = await api('POST /bookings/:id/pay', { params: { id: b.id }, body: { idempotencyKey: payKey.current } });
      setParams({}, { replace: true });
      if (r.checkoutUrl.startsWith('mock:')) setCheckout({ ref: r.reference, amount: r.amount });
      else window.location.assign(r.checkoutUrl);
    } catch (e) {
      setErr(describeProblem(e).detail);
      setPhase(b.money.payment === 'failed' ? 'failed' : 'ready');
    }
  };

  return (
    <div className="page page-narrow pay">
      <Back to={`/bookings/${b.id}`} label="Your booking" />
      <header className="stack-sm">
        <h1 className="display page-title" tabIndex={-1}>{balance ? 'Pay the difference' : 'Pay to secure your time'}</h1>
        <p className="lead">{balance ? 'Pay the difference to keep your time slot.' : b.payBy ? `${b.centre?.name} accepted. Pay by ${payByLabel(b.payBy)} to keep this time slot.` : `${b.centre?.name} accepted. Pay before ${b.slot ? slotLabel(b.slot) : 'your time'} to keep it.`}</p>
      </header>
      {phase === 'failed' || b.money.payment === 'failed' ? <Banner tone="stopped" icon="alert">The payment didn't go through. Nothing was taken. You can try again.</Banner> : null}
      <section className="card pad stack">
        <dl className="facts">
          <div><dt>What</dt><dd>{visitTitle(b.scan)}</dd></div>
          <div><dt>Where</dt><dd>{b.centre?.name}, {b.centre?.address.area}</dd></div>
          <div><dt>When</dt><dd>{b.slot ? `${longDay(b.slot.date)}, ${b.slot.time}${tzNote()}` : ''}</dd></div>
          <div><dt>For</dt><dd>{b.person.firstName} {b.person.lastName}</dd></div>
        </dl>
        {balance ? (
          <dl className="price">
            <div className="price-row"><dt>New price</dt><dd className="tnum">{ngn(b.money.serviceTotal)}</dd></div>
            <div className="price-row"><dt>You paid</dt><dd className="tnum">{ngn(b.money.paid?.amount ?? 0)}</dd></div>
            <div className="price-row price-total"><dt>The difference <span className="muted">· with its transaction fee</span></dt><dd className="tnum">{ngn(due)}</dd></div>
          </dl>
        ) : (
          <>
            <PriceLines lines={b.services} money={b.money} />
            <DiscountCode b={b} />
          </>
        )}
        {b.atCentreCharges?.length ? <AtCentre charges={b.atCentreCharges} /> : null}
      </section>
      {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      <div className="pay-cta">
        <Button variant="primary" size="lg" full loading={phase === 'opening'} onClick={() => void pay()}>{`Pay ${ngn(due)}`}</Button>
        {!balance && account ? <PayLink b={b} /> : null}
        <p className="muted small pay-safe"><Icon name="lock" size={14} />Secured by Paystack.</p>
      </div>

      {isMock ? (
        <Sheet open={!!checkout} onClose={() => { const c = checkout; setCheckout(null); setPhase('ready'); if (c) void verify(c.ref); }} title="Paystack (demo)">
          {checkout ? (
            <div className="stack">
              <p className="muted">This stands in for Paystack's checkout page. Choose what happens.</p>
              <div className="pay-row"><span>Amount</span><b className="tnum">{ngn(checkout.amount)}</b></div>
              <Button variant="primary" size="lg" full onClick={async () => { const c = checkout; setCheckout(null); await demo(`/paystack/${c.ref}`, { outcome: 'paid' }); void verify(c.ref); }}>Pay {ngn(checkout.amount)}</Button>
              <Button variant="secondary" full onClick={async () => { const c = checkout; setCheckout(null); await demo(`/paystack/${c.ref}`, { outcome: 'slow' }); void verify(c.ref); }}>The bank is slow to confirm</Button>
              <Button variant="quiet" full onClick={async () => { const c = checkout; setCheckout(null); await demo(`/paystack/${c.ref}`, { outcome: 'failed' }); void verify(c.ref); }}>The payment fails</Button>
            </div>
          ) : null}
        </Sheet>
      ) : null}
    </div>
  );
}

function Paid({ b }: { b: Booking }) {
  return (
    <div className="page page-narrow pay">
      <div className="pay-state">
        <span className="pay-tick" aria-hidden="true"><Icon name="check" size={34} /></span>
        <h1 className="display page-title" tabIndex={-1}>You're booked</h1>
        <p className="lead">{visitTitle(b.scan)} at {b.centre?.name}, {b.slot ? `${longDay(b.slot.date)} at ${b.slot.time}` : ''}. We'll remind you the day before and 2 hours before.</p>
        {b.money.paid ? <p className="muted">Paid {ngn(b.money.paid.amount)}{b.money.paid.source ? ` with ${b.money.paid.source.toLowerCase()}` : ''}. Reference {b.reference}.</p> : null}
        <ButtonLink to={`/bookings/${b.id}`} variant="primary" size="lg">See how to get ready</ButtonLink>
        <ButtonLink to={`/bookings/${b.id}/receipt`} variant="secondary" icon="receipt">Receipt</ButtonLink>
        <GuestNote booking={b} strong />
        <ButtonLink to="/" variant="quiet">Go to Home</ButtonLink>
      </div>
    </div>
  );
}
