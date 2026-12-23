// Pieces shared by many screens: guards, errors, the booking card, money lines and the progress line.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SupportLine } from '../legal/legal';
import { api } from '../api/client';
import { Link, Navigate, useLocation, useNavigate, useRouteError, useSearchParams } from 'react-router-dom';
import type { Booking, Money } from '../contract/portal';
import { slotLabel, stateView, visitTitle } from '../domain/booking';
import { takeReturn, useSession } from '../session/session';
import { Button, ButtonLink, EmptyState, ErrorState, Loader, Skeleton, StateChip } from '../ui/components';
import { Icon } from '../ui/Icon';
import { describeProblem } from '../api/errors';
import { forgetGuest, guestPass, maskPhone } from '../api/guest';
import { Watermark } from '../ui/brand';
import { useScanPhoto } from '../ui/useScanPhoto';

const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });
/** "₦45,000". Zero shows as ₦0. */
export const ngn = (n: number) => naira.format(Math.max(0, Math.round(n)));

/** Re-renders every `ms` so "in 2 hours" and countdowns stay true. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function RequireSignIn({ children }: { children: ReactNode }) {
  const { state, goSignIn } = useSession();
  const location = useLocation();
  if (state.status === 'checking') return <Loader minHeight="50vh" />;
  if (state.status === 'signed-out') {
    const to = goSignIn(`${location.pathname}${location.search}`);
    return to ? <Navigate to={to} replace /> : <Loader minHeight="50vh" />;
  }
  return <>{children}</>;
}

/** The website's sign-in comes back here with ?handoff= (D89). */
export function HandoffPage() {
  const [params] = useSearchParams();
  const { exchangeHandoff } = useSession();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const code = params.get('handoff') ?? params.get('code');
    if (!code) { setFailed(true); return; }
    exchangeHandoff(code)
      .then(() => navigate(takeReturn(), { replace: true }))
      .catch(() => setFailed(true));
  }, [params, exchangeHandoff, navigate]);
  if (!failed) return <Loader minHeight="60vh" label="Signing you in" />;
  return (
    <div className="page page-narrow">
      <EmptyState icon="lock" title="That sign-in link has expired" body="Sign in again. It takes a few seconds." action={<ButtonLink to="/sign-in" variant="primary">Sign in</ButtonLink>} />
    </div>
  );
}

export function RouteError() {
  const err = useRouteError();
  const p = describeProblem(err);
  return (
    <div className="page page-narrow">
      <ErrorState problem={p} onRetry={() => window.location.reload()} />
      <ButtonLink to="/" variant="quiet">Go to Home</ButtonLink>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="page page-narrow">
      <EmptyState icon="search" title="We couldn't find that page" body="The link may be old or mistyped." action={<ButtonLink to="/" variant="primary">Go to Home</ButtonLink>} />
    </div>
  );
}

export function LoadingPage() {
  return (
    <div className="page page-mid" role="status" aria-label="Loading">
      <Skeleton h={30} w="50%" />
      <Skeleton h={160} r={22} />
      <Skeleton h={110} r={22} />
    </div>
  );
}

/** Every problem screen says what happened, offers a retry when it helps, and a way to reach a person. */
export function ErrorPage({ error, onRetry, reference }: { error: unknown; onRetry?: () => void | Promise<void>; reference?: string }) {
  return <div className="page page-narrow"><ErrorState problem={describeProblem(error)} onRetry={onRetry} support={<SupportLine reference={reference} />} /></div>;
}

/* ───────── Booking pieces ───────── */

/** One booking in a list: what, where, when, and its state in words. */
export function BookingRow({ b, now = Date.now() }: { b: Booking; now?: number }) {
  const photo = useScanPhoto();
  const v = stateView(b);
  return (
    <li>
      <Link to={`/bookings/${b.id}`} className="bk-row">
        <span className={`bk-ph t-${v.tone}`} aria-hidden="true"><img src={photo(b.scan.scanType)} alt="" loading="lazy" /><span className="bk-dot" /></span>
        <span className="bk-main">
          <span className="bk-title">{visitTitle(b.scan)}{b.bookedBy && b.person ? <span className="muted"> · for {b.person.firstName}</span> : null}</span>
          <span className="bk-sub">{b.centre ? b.centre.name : `From Dr ${b.referral?.doctorName ?? ''}`}{b.slot ? ` · ${slotLabel(b.slot, new Date(now))}` : ''}</span>
        </span>
        <span className="bk-end"><StateChip state={v} size="sm" /></span>
        <Icon name="chevronRight" size={18} className="row-chev" />
      </Link>
    </li>
  );
}

export function BookingList({ items, now }: { items: Booking[]; now?: number }) {
  return <ul className="bk-list">{items.map((b) => <BookingRow key={b.id} b={b} now={now} />)}</ul>;
}

/** Service lines, the transaction fee on its own line (D92), and the total. */
export function PriceLines({ lines, money, compact }: { lines: { name: string; price: number; bodyPart?: string | null }[]; money: Pick<Money, 'serviceTotal' | 'transactionFee' | 'discount' | 'amountDue'>; compact?: boolean }) {
  return (
    <dl className={`price${compact ? ' price-compact' : ''}`}>
      {lines.map((l, i) => (
        <div key={`${l.name}-${i}`} className="price-row"><dt>{l.bodyPart && !l.name.toLowerCase().includes(l.bodyPart.toLowerCase()) ? `${l.name}, ${l.bodyPart.toLowerCase()}` : l.name}</dt><dd className="tnum">{ngn(l.price)}</dd></div>
      ))}
      {money.discount > 0 ? <div className="price-row price-off"><dt>Discount</dt><dd className="tnum">−{ngn(money.discount)}</dd></div> : null}
      <div className="price-row price-fee"><dt>Transaction fee <span className="muted">· not refundable</span></dt><dd className="tnum">{ngn(money.transactionFee)}</dd></div>
      <div className="price-row price-total"><dt>Total</dt><dd className="tnum">{ngn(money.amountDue)}</dd></div>
    </dl>
  );
}

/** Where the booking is in five steps. Words, not colour alone. */
export function ProgressLine({ b }: { b: Booking }) {
  const steps = [
    { key: 'requested', label: b.centre?.instantBooking ? 'Booked' : 'Requested' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'paid', label: 'Paid' },
    { key: 'scanned', label: /lab/i.test(b.scan.scanType) ? 'Sample taken' : 'Scan done' },
    { key: 'report_ready', label: 'Results' },
  ];
  const order = ['requested', 'accepted', 'paid', 'scanned', 'report_ready'];
  const at = order.indexOf(b.state);
  if (at < 0) return null;
  return (
    <ol className="progress" aria-label="Progress">
      {steps.map((s, i) => {
        const done = i < at || (i === at && (b.state === 'report_ready' || b.state === 'paid'));
        const current = i === at && !done;
        return (
          <li key={s.key} className={`${done ? 'done' : ''}${current ? ' cur' : ''}`} aria-current={current ? 'step' : undefined}>
            <span className="progress-dot" aria-hidden="true">{done ? <Icon name="check" size={12} /> : null}</span>
            <span className="progress-label">{s.label}</span>
            {done ? <span className="visually-hidden">, done</span> : current ? <span className="visually-hidden">, now</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * On a guest's booking: says plainly why it shows without logging in, how to keep it, and how to take it off a shared
 * phone (D109).
 */
/** Signed out with a booking made as a guest on this phone: the way to an account (D111). */
function useGuest(b: Booking) {
  const { state, goSignIn } = useSession();
  const navigate = useNavigate();
  const pass = guestPass(b.id);
  const isGuest = state.status === 'signed-out' && (!!pass || !!b.guest);
  // The holder's phone: the guest's own, even when they booked for someone else.
  const phone = pass?.phone ?? b.person.phone ?? '';
  // The guest's details go to the server; the sign-up link carries only a short-lived reference (D125).
  const create = async () => {
    let ref: string | undefined;
    try { ref = (await api('POST /auth/signup-intent', { body: { phone, firstName: b.bookedBy ? b.bookedBy.name.split(' ')[0] : b.person.firstName, lastName: b.bookedBy ? b.bookedBy.name.split(' ').slice(1).join(' ') || undefined : b.person.lastName, email: b.bookedBy ? undefined : b.person.email } })).ref; } catch { /* sign-up still works, just not prefilled */ }
    // After sign-up, Home leads with this booking's next step (D149).
    const to = goSignIn('/', ref);
    if (to) navigate(to);
  };
  return { isGuest, phone, create };
}

/**
 * On a guest's booking: the way to an account, designed as a step of its own (D163). Says what an account gives you,
 * which number to use, and that the booking moves in by itself. `strong` right after paying.
 */
export function GuestNote({ booking: b, strong }: { booking: Booking; strong?: boolean }) {
  const navigate = useNavigate();
  const g = useGuest(b);
  const [hidden, setHidden] = useState(false);
  if (!g.isGuest || hidden) return null;
  return (
    <section className={`acct-card${strong ? ' strong' : ''}`} aria-labelledby={`acct-${b.id}`}>
      <Watermark className="acct-wm" size={200} />
      <span className="acct-ic" aria-hidden="true"><Icon name="user" size={24} /></span>
      <div className="acct-body">
        <p className="acct-eyebrow">{strong ? 'One more step' : 'Booked as a guest'}</p>
        <h2 id={`acct-${b.id}`} className="acct-h">Keep this booking in your account</h2>
        <p className="acct-lead">Create your account with <b className="tnum">{maskPhone(g.phone)}</b>. It takes a minute, and this booking moves in by itself.</p>
        <ul className="acct-gets">
          <li><Icon name="check" size={16} />See your results the moment they're ready</li>
          <li><Icon name="check" size={16} />Change the time or cancel</li>
          <li><Icon name="check" size={16} />Find your bookings on any device</li>
        </ul>
        <div className="acct-acts">
          <Button variant="primary" onClick={() => void g.create()}>Create my account</Button>
          {strong ? <Button variant="quiet" onClick={() => setHidden(true)}>Not now</Button> : (
            <Button variant="quiet" onClick={() => { forgetGuest(b.id); navigate('/', { replace: true }); }}>Remove from this phone</Button>
          )}
        </div>
      </div>
    </section>
  );
}

/** In place of an action a guest can't take yet (results, change, cancel, refunds): what it is, and the way in. */
export function AccountNeeded({ booking, what }: { booking: Booking; what: string }) {
  const g = useGuest(booking);
  return (
    <div className="acct-needed">
      <span className="acct-ic sm" aria-hidden="true"><Icon name="lock" size={18} /></span>
      <div className="acct-needed-t">
        <b>{what}</b>
        <span className="muted small">Create your account with {maskPhone(g.phone)} to do this. The booking moves in by itself.</span>
      </div>
      <Button size="sm" variant="primary" onClick={() => void g.create()}>Create account</Button>
    </div>
  );
}

/** True when the signed-out viewer holds this booking as a guest. */
export function useIsGuest(b: Booking | null | undefined): boolean {
  const { state } = useSession();
  return !!b && state.status === 'signed-out' && (!!guestPass(b.id) || !!b.guest);
}

/** A plain "Back" link at the top of a page. */
export function Back({ to, label = 'Back' }: { to: string; label?: string }) {
  return <Link to={to} className="back-link"><Icon name="chevronLeft" size={18} />{label}</Link>;
}

export function Retry({ onClick }: { onClick: () => void }) {
  return <Button variant="secondary" icon="refresh" onClick={onClick}>Try again</Button>;
}
