// Bookings: the list, one booking with only the actions that fit its state, changing the time,
// cancelling with the refund shown first, and reporting a problem in a few steps (D92, D94, D95).
import { track } from '../lib/telemetry';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Booking, CancelQuote, Centre, ProblemKind, Slot } from '../contract/portal';
import { actions, isActive, longDay, payByLabel, slotLabel, slotTime, stateView, tzNote, visitTitle } from '../domain/booking';
import { AskCard, DisputeNote, ForCentre } from './phase2';
import { CheckInPass, EarlierTime, ReviewCard, SentMessages, VisitNote } from './phase3';
import { AtCentre } from '../pay/extras';
import { contrastParam } from '../book/params';
import { putBooking, refreshBookings, useBooking, useBookings, usePolicy } from '../data/queries';
import { api } from '../api/client';
import { demo } from '../api/demo';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { SlotPicker } from '../book/pickers';
import { AccountNeeded, Back, BookingList, GuestNote, useIsGuest, LoadingPage, PriceLines, ErrorPage, ProgressLine, ngn, useNow } from '../pages/common';
import { Banner, Button, ButtonLink, Chip, EmptyState, Segmented, Skeleton, StateChip, useToast } from '../ui/components';
import { Icon, type IconName } from '../ui/Icon';
import { formatDate, formatTime } from '../lib/format';
import { isMock } from '../lib/env';
import { hasGuestPasses } from '../api/guest';
import '../book/book.css';
import './bookings.css';
import { PhotoHeader } from '../ui/brand';
import { centrePhoto } from '../ui/media';
import { useScanPhoto } from '../ui/useScanPhoto';

/* ───────────────────────────── List ───────────────────────────── */

export function BookingsPage() {
  const { state, goSignIn } = useSession();
  const navigate = useNavigate();
  const bookings = useBookings();
  const now = useNow();
  const [tab, setTab] = useState<'now' | 'past'>('now');
  const [only, setOnly] = useState<'all' | 'referrals'>('all');
  const [find, setFind] = useState('');
  const guest = state.status === 'signed-out' && hasGuestPasses();
  if (state.status === 'signed-out' && !guest) {
    return (
      <div className="page page-narrow">
        <EmptyState icon="calendar" title="Your bookings live here" body="Sign in with your phone number to see them on any device." action={<Button variant="primary" onClick={() => { const to = goSignIn('/bookings'); if (to) navigate(to); }}>Sign in</Button>} />
      </div>
    );
  }
  const list = bookings.data ?? [];
  const active = list.filter(isActive).sort((a, b) => (a.slot ? slotTime(a.slot) : 0) - (b.slot ? slotTime(b.slot) : 0));
  const past = list.filter((b) => !isActive(b));
  const referrals = list.filter((b) => !!b.referral);
  const pick = (xs: typeof list) => (only === 'referrals' ? xs.filter((b) => !!b.referral) : xs);
  // Search your history (phase 5): every word must match the scan, centre, person, reference, month or year.
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (b: (typeof list)[number]) => [visitTitle(b.scan), b.scan.scanType, b.centre?.name, `${b.person.firstName} ${b.person.lastName}`, b.reference, b.slot?.date, b.slot ? longDay(b.slot.date) : '', b.referral ? `dr ${b.referral.doctorName}` : ''].join(' ').toLowerCase();
  const shown = words.length ? list.filter((b) => words.every((w) => hay(b).includes(w))) : pick(tab === 'now' ? active : past);
  return (
    <div className="page page-mid">
      <header className="page-head-row">
        <h1 className="display page-title" tabIndex={-1}>Bookings</h1>
        <ButtonLink to="/find" variant="secondary" size="sm" icon="plus">New booking</ButtonLink>
      </header>
      {guest ? <Banner icon="phone" action={<Button size="sm" variant="secondary" onClick={() => { const to = goSignIn('/bookings'); if (to) navigate(to); }}>Log in</Button>}>Booked as a guest on this phone. Create an account with the number you booked with to see results, change times or cancel.</Banner> : null}
      {list.length > 3 ? (
        <div className="sf-box bk-find"><Icon name="search" size={18} /><input type="search" aria-label="Search your bookings" placeholder="Search: MRI, Clinix, Halima, 2025" value={find} onChange={(e) => setFind(e.target.value)} /></div>
      ) : null}
      {words.length ? <p className="muted small" role="status">{shown.length} {shown.length === 1 ? 'booking' : 'bookings'} found</p> : null}
      <div className="bk-filters" hidden={words.length > 0}>
        <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'now', label: `Current${active.length ? ` (${active.length})` : ''}` }, { value: 'past', label: 'Past' }]} />
        {referrals.length ? <button type="button" className={`pop-chip${only === 'referrals' ? ' on' : ''}`} aria-pressed={only === 'referrals'} onClick={() => setOnly(only === 'referrals' ? 'all' : 'referrals')}>Referrals ({referrals.length})</button> : null}
      </div>
      {bookings.loading ? <div className="stack"><Skeleton h={76} r={18} /><Skeleton h={76} r={18} /></div>
        : bookings.error ? <ErrorPage error={bookings.error} onRetry={bookings.reload} />
          : shown.length ? <BookingList items={shown} now={now} />
            : <EmptyState icon="calendar" title={tab === 'now' ? 'Nothing booked right now' : 'No past bookings yet'} body={tab === 'now' ? 'Book a scan or test in a few steps.' : undefined} action={tab === 'now' ? <ButtonLink to="/find" variant="primary">Book a scan or test</ButtonLink> : undefined} />}
    </div>
  );
}

/* ───────────────────────────── One booking ───────────────────────────── */

export function BookingPage() {
  const photo = useScanPhoto();
  const { id } = useParams();
  const res = useBooking(id);
  const policy = usePolicy().data;
  const now = useNow(15_000);
  const guest = useIsGuest(res.data);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const b = res.data;
  const v = stateView(b);
  const can = actions(b, now);
  const lab = /lab/i.test(b.scan.scanType);

  return (
    <div className="page page-mid booking">
      <Back to="/bookings" label="Bookings" />
      <PhotoHeader photo={b.centre ? centrePhoto(b.centre) : photo(b.scan.scanType)}>
        <StateChip state={v} />
        <h1 className="display page-title" tabIndex={-1}>{visitTitle(b.scan)}</h1>
        <p className="lead">{v.line}</p>
      </PhotoHeader>

      <GuestNote booking={b} />
      <DisputeNote b={b} />

      <ProgressLine b={b} />

      {b.pendingSlot ? <Banner tone="progress" icon="clock">You asked to move to {slotLabel(b.pendingSlot)}. Your current time stands until {b.centre?.name} accepts.</Banner> : null}

      <VisitNote b={b} />

      {b.ask ? <AskCard b={b} /> : <Primary b={b} now={now} />}

      {can.pass ? <CheckInPass b={b} /> : null}

      {b.slot && b.centre ? (
        <section className="card pad when" aria-labelledby="when-h">
          <div className="when-top">
            <span className="when-date"><b>{new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric' }).format(new Date(`${b.slot.date}T12:00:00+01:00`))}</b><small>{new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', month: 'short' }).format(new Date(`${b.slot.date}T12:00:00+01:00`))}</small></span>
            <div>
              <h2 id="when-h" className="h3">{longDay(b.slot.date)}, {b.slot.time}{tzNote()}</h2>
              <p className="muted">{b.centre.name} · {[b.centre.address.street, b.centre.address.area].filter(Boolean).join(', ')}</p>
            </div>
          </div>
          {['paid', 'accepted', 'requested'].includes(b.state) ? (
            <div className="when-acts">
              <a className="btn btn-secondary btn-sm" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.centre.name}, ${b.centre.address.street ?? ''}, ${b.centre.address.area}, Lagos`)}`} target="_blank" rel="noreferrer"><Icon name="route" size={16} />Directions</a>
              {b.centre.phone ? <a className="btn btn-secondary btn-sm" href={`tel:${b.centre.phone}`}><Icon name="phone" size={16} />Call the centre</a> : null}
              {b.state === 'paid' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => downloadIcs(b)}><Icon name="calendar" size={16} />Add to calendar</button> : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {!guest && !b.ask ? <EarlierTime b={b} /> : null}

      {['requested', 'accepted', 'paid'].includes(b.state) && (b.preparation?.length || b.bring?.length) ? (
        <section className="card pad stack-sm" aria-labelledby="prep-h">
          <h2 id="prep-h" className="h3">Get ready</h2>
          <ul className="ticks">
            {(b.preparation ?? []).map((x) => <li key={x}><Icon name="check" size={16} />{x}</li>)}
            {(b.bring ?? []).filter((x) => x !== 'A photo ID').map((x) => <li key={x}><Icon name="check" size={16} />Bring {x.charAt(0).toLowerCase()}{x.slice(1)}</li>)}
            <li><Icon name="check" size={16} />Bring a photo ID and show your booking reference, {b.reference}.</li>
          </ul>
          {b.atCentreCharges?.length ? <AtCentre charges={b.atCentreCharges} /> : null}
        </section>
      ) : null}

      {b.refund ? <RefundCard b={b} /> : null}

      {b.problems?.length ? (
        <section className="card pad stack-sm" aria-labelledby="pr-h">
          <h2 id="pr-h" className="h3">Problems you reported</h2>
          <ul className="probs">
            {b.problems.map((p) => (
              <li key={p.id}>
                <b><Link to={`/support/${p.id}`}>{PROBLEM_LABEL[p.kind]}</Link>{p.reference ? <span className="muted small"> · {p.reference}</span> : null}</b>
                <span className="muted">{p.status === 'resolved' ? p.resolution ?? 'Resolved' : `We'll reply by ${formatTime(p.replyBy)}${formatDate(p.replyBy) !== formatDate(new Date()) ? `, ${formatDate(p.replyBy)}` : ''}.`}</span>
                <Chip size="sm" tone={p.status === 'resolved' ? 'done' : 'progress'}>{p.status === 'resolved' ? 'Resolved' : 'Open'}</Chip>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card pad stack" aria-labelledby="det-h">
        <h2 id="det-h" className="h3">Details</h2>
        <dl className="facts">
          <div><dt>Reference</dt><dd className="tnum">{b.reference}</dd></div>
          <div><dt>For</dt><dd>{b.person.firstName} {b.person.lastName}{b.bookedBy ? <span className="muted"> · booked by {b.bookedBy.name}</span> : null}</dd></div>
          {b.referral ? <div><dt>Referred by</dt><dd>Dr {b.referral.doctorName}{b.referral.reason && !guest ? <span className="muted"> · {b.referral.reason}</span> : null}</dd></div> : null}
          {b.corrections?.length ? <div><dt>Your changes</dt><dd>You corrected your {b.corrections.join(', ')}. Dr {b.referral?.doctorName ?? 'your doctor'} and the centre can see it.</dd></div> : null}
          {b.letter ? <div><dt>Request letter</dt><dd>{b.letter.name} <span className="muted">· the centre can see it</span></dd></div> : null}
          {b.caregiver ? <div><dt>Kept updated</dt><dd>{b.caregiver.name}</dd></div> : null}
          {b.paidBy ? <div><dt>Paid by</dt><dd>{b.paidBy.name}</dd></div> : null}
          {b.money.paid ? <div><dt>Paid</dt><dd>{ngn(b.money.paid.amount)} on {formatDate(b.money.paid.at)}{b.money.paid.source ? <span className="muted"> · {b.money.paid.source}</span> : null}</dd></div> : null}
        </dl>
        {b.services.length ? <PriceLines lines={b.services} money={b.money} compact /> : null}
        {can.receipt ? <div><ButtonLink to={`/bookings/${b.id}/receipt`} variant="secondary" size="sm" icon="receipt">Receipt</ButtonLink></div> : null}
      </section>

      {!guest ? <ForCentre b={b} /> : null}

      {can.review && !guest ? <ReviewCard b={b} /> : null}

      {guest && (can.reschedule || can.cancel) ? (
        <section className="more-acts" aria-label="Other actions">
          <AccountNeeded booking={b} what={can.reschedule && can.cancel ? 'Change the time or cancel' : can.reschedule ? 'Change the time' : 'Cancel'} />
          {can.problem ? <ButtonLink to={`/bookings/${b.id}/problem`} variant="quiet" icon="flag">Report a problem</ButtonLink> : null}
        </section>
      ) : (can.reschedule || can.cancel || can.problem) ? (
        <section className="more-acts" aria-label="Other actions">
          {can.reschedule ? <ButtonLink to={`/bookings/${b.id}/change`} variant="secondary" icon="calendar">Change the time</ButtonLink> : null}
          {can.cancel ? <ButtonLink to={`/bookings/${b.id}/cancel`} variant="secondary" icon="close">{b.money.payment === 'paid' ? 'Cancel booking' : b.state === 'to_book' ? 'I don\u2019t need this' : 'Cancel request'}</ButtonLink> : null}
          {can.problem ? <ButtonLink to={`/bookings/${b.id}/problem`} variant="quiet" icon="flag">Report a problem</ButtonLink> : null}
        </section>
      ) : null}

      {bookAgain(b) ? (
        <section className="more-acts" aria-label="Book again">
          <ButtonLink to={bookAgain(b)!} variant="secondary" icon="refresh">Book again{b.centre ? ` at ${b.centre.name}` : ''}</ButtonLink>
          <ButtonLink to={`/find?type=${encodeURIComponent(b.scan.scanType)}&parts=${encodeURIComponent(b.scan.bodyParts.join(','))}${b.scan.contrast ? `&contrast=${contrastParam(b.scan.contrast)}` : ''}`} variant="quiet">Other centres</ButtonLink>
        </section>
      ) : null}

      {!guest && b.events.length ? <SentMessages b={b} /> : null}

      {policy ? <p className="muted small fine">Free to change or cancel up to {policy.lateWindowHours} hours before your time..{lab ? '' : ''}</p> : null}

      {isMock ? <DemoControls b={b} onDone={() => void res.reload()} /> : null}
    </div>
  );
}

/** Book the same visit again, at the same centre: for a visit that's over or didn't go ahead (phase 4). */
function bookAgain(b: Booking): string | null {
  if (!['scanned', 'report_ready', 'cancelled_by_person', 'no_show', 'not_done'].includes(b.state) || !b.centre) return null;
  const c = contrastParam(b.scan.contrast);
  return `/book/${b.centre.providerId}?type=${encodeURIComponent(b.scan.scanType)}&parts=${encodeURIComponent(b.scan.bodyParts.join(','))}${c ? `&contrast=${c}` : ''}`;
}

/** The one main action for the state, or the alternatives when a centre said no (D97: three suggestions). */
function Primary({ b, now }: { b: Booking; now: number }) {
  const can = actions(b, now);
  const guest = useIsGuest(b);
  if (b.state === 'to_book') {
    return (
      <section className="card pad stack hi">
        <p>Dr {b.referral?.doctorName} has sent your request. Choose a centre and time that suits you. {b.expiresAt ? `It stays open until ${longDay(b.expiresAt.slice(0, 10))}.` : ''}</p>
        <ButtonLink to={`/find?for=${b.id}`} variant="primary" size="lg">Choose a centre</ButtonLink>
      </section>
    );
  }
  if (b.state === 'requested') {
    const due = b.acceptBy ? Date.parse(b.acceptBy) : null;
    return (
      <section className="card pad wait">
        <span className="wait-pulse" aria-hidden="true" />
        <div>
          <b>{b.centre?.name} has your request</b>
          <p className="muted">{due ? `They answer by ${formatTime(due)}${formatDate(due) !== formatDate(now) ? ` ${formatDate(due)}` : ''}.` : ''} We'll text you the moment they do. Nothing is charged until then.</p>
        </div>
      </section>
    );
  }
  if (b.state === 'paid' && can.pay) {
    return (
      <section className="card pad stack hi">
        <div className="pay-row"><span>The difference to pay</span><b className="tnum">{ngn(b.money.balanceDue ?? 0)}</b></div>
        <ButtonLink to={`/pay/${b.id}`} variant="primary" size="lg">{`Pay ${ngn(b.money.balanceDue ?? 0)}`}</ButtonLink>
      </section>
    );
  }
  if (b.state === 'accepted') {
    if (b.money.payment === 'checking') return <Banner tone="progress" icon="clock">We're checking your payment with your bank. This can take a few minutes. You won't be charged twice.</Banner>;
    if (!can.pay) return <Banner tone="stopped" icon="alert">This time has passed. Change the time to book again.</Banner>;
    return (
      <section className="card pad stack hi">
        {b.money.payment === 'failed' ? <Banner tone="stopped" icon="alert">Your last payment didn't go through. Nothing was taken.</Banner> : null}
        <div className="pay-now">
          <div className="pay-now-t"><span className="muted">Total to pay</span><b className="tnum">{ngn(b.money.amountDue)}</b><span className="muted small">{b.payBy ? `Pay by ${payByLabel(b.payBy, new Date(now))} to keep this time slot` : 'Pay before your time to keep it'}</span></div>
          <ButtonLink to={`/pay/${b.id}`} variant="primary" size="lg">{b.money.payment === 'failed' ? 'Try again' : `Pay ${ngn(b.money.amountDue)}`}</ButtonLink>
        </div>
      </section>
    );
  }
  if (b.state === 'report_ready') return guest ? <AccountNeeded booking={b} what="Your results are ready" /> : <ButtonLink to={`/results/${b.id}`} variant="primary" size="lg" icon="results">View results</ButtonLink>;
  if (b.state === 'declined' || b.state === 'no_answer' || b.state === 'cancelled_by_centre' || b.state === 'released') return <Alternatives b={b} />;
  if (b.state === 'expired') return <Banner icon="info">Your doctor can send a new referral in a minute. Ask them to resend it.</Banner>;
  return null;
}

function Alternatives({ b }: { b: Booking }) {
  const [list, setList] = useState<Centre[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    api('GET /bookings/:id/alternatives', { params: { id: b.id } }).then((r) => live && setList(r.centres)).catch((e) => live && setErr(e));
    return () => { live = false; };
  }, [b.id]);
  const mode = b.state === 'cancelled_by_centre' ? 'from' : 'for';
  const q = (c: Centre) => `/book/${c.providerId}?type=${encodeURIComponent(b.scan.scanType)}&parts=${encodeURIComponent(b.scan.bodyParts.join(','))}&${mode}=${b.id}`;
  return (
    <section id="alternatives" className="stack" aria-labelledby="alt-h">
      <h2 id="alt-h" className="h2">Centres that can see you soon</h2>
      {err ? <p className="muted">{describeProblem(err).detail}</p> : !list ? <Skeleton h={120} r={20} /> : (
        <ul className="alts">
          {list.map((c) => {
            const total = c.services.reduce((n, s) => n + s.price, 0);
            return (
              <li key={c.providerId} className="alt">
                <div className="alt-main">
                  <b>{c.name}</b>
                  <span className="muted">{c.address.area}{c.distanceKm != null ? ` · ${c.distanceKm.toFixed(1)} km` : ''} · {c.instantBooking ? 'Instant booking' : `Confirms within ${c.confirmWithinHours ?? 24} h`}</span>
                  {c.nextSlot ? <span className="alt-next"><Icon name="clock" size={14} />{slotLabel(c.nextSlot)}</span> : null}
                </div>
                <div className="alt-end"><b className="tnum">{ngn(total)}</b><ButtonLink to={q(c)} variant="primary" size="sm">Choose</ButtonLink></div>
              </li>
            );
          })}
        </ul>
      )}
      <Link to={`/find?${mode}=${b.id}`} className="sec-link">See all centres</Link>
    </section>
  );
}

function RefundCard({ b }: { b: Booking }) {
  const r = b.refund!;
  // Refunds go back to the source that paid (D117): initiated, processing, refunded; unsuccessful goes to support.
  const order = ['initiated', 'processing', 'refunded'] as const;
  const at = r.status === 'unsuccessful' ? -1 : order.indexOf(r.status);
  const steps = [{ label: 'Started', done: at >= 0 }, { label: 'Processing', done: at >= 1 }, { label: 'Refunded', done: at >= 2 }];
  const title = r.status === 'refunded' ? 'Refunded' : r.status === 'unsuccessful' ? "We couldn't refund this automatically" : 'Refund started';
  return (
    <section className="card pad stack-sm refund" aria-labelledby="rf-h">
      <div className="refund-top"><Icon name="wallet" size={20} /><h2 id="rf-h" className="h3">{title}</h2></div>
      <p className="tnum">{ngn(r.amount)}{r.lateCharge ? <span className="muted"> · {ngn(r.lateCharge)} kept for a late cancellation</span> : null}</p>
      {r.status === 'unsuccessful' ? (
        <Banner tone="attention" icon="alert" action={<ButtonLink to={`/bookings/${b.id}/problem?kind=payment`} variant="secondary" size="sm">Contact support</ButtonLink>}>{r.note ?? 'Our support team will contact you to return it another way.'}</Banner>
      ) : (
        <>
          <ol className="refund-steps">{steps.map((s) => <li key={s.label} className={s.done ? 'done' : ''}><span aria-hidden="true">{s.done ? <Icon name="check" size={12} /> : null}</span>{s.label}</li>)}</ol>
        </>
      )}
    </section>
  );
}

function DemoControls({ b, onDone }: { b: Booking; onDone: () => void }) {
  const run = async (what: string) => { await demo(`/bookings/${b.id}/${what}`); refreshBookings(); onDone(); };
  const list: { what: string; label: string; when: boolean }[] = [
    { what: 'answer', label: 'Centre answers now', when: b.state === 'requested' && !b.ask },
    { what: 'ask_price', label: 'Centre changes the price', when: b.state === 'requested' && !b.ask },
    { what: 'ask_time', label: 'Centre offers another time', when: b.state === 'requested' && !b.ask },
    { what: 'ask_letter', label: 'Centre asks for a letter', when: b.state === 'requested' && !b.ask },
    { what: 'price_drop', label: 'Centre lowers the price', when: b.state === 'paid' && !b.ask },
    { what: 'earlier', label: 'An earlier time opens', when: !!b.earlier?.watching && !b.earlier.offer },
    { what: 'pay_by', label: 'Pay-by time passes', when: b.state === 'accepted' && b.money.payment !== 'paid' },
    { what: 'dispute', label: 'Bank disputes the payment', when: !!b.money.paid && !b.money.dispute },
    { what: 'dispute_close', label: 'Bank review closes', when: b.money.dispute?.status === 'open' },
    { what: 'centre_cancel', label: 'Centre cancels', when: b.state === 'paid' },
    { what: 'check_in', label: 'You check in', when: b.state === 'paid' },
    { what: 'scanned', label: 'Mark the visit done', when: b.state === 'paid' || b.state === 'checked_in' },
    { what: 'partial', label: 'Visit done in part', when: (b.state === 'paid' || b.state === 'checked_in') && b.services.length > 1 },
    { what: 'not_performed', label: "Visit couldn't be done", when: b.state === 'paid' || b.state === 'checked_in' },
    { what: 'no_show', label: 'Centre marks you missed', when: b.state === 'paid' },
    { what: 'report', label: (b.reports?.length ?? 0) ? 'Next result arrives' : 'Results arrive', when: (b.state === 'scanned' || b.state === 'report_ready') && (b.reports?.length ?? 0) < (b.reportsExpected ?? b.services.length) },
    { what: 'amend', label: 'Centre amends the report', when: b.state === 'report_ready' && !!b.reports?.length },
  ].filter((x) => x.when);
  if (!list.length) return null;
  return (
    <details className="demo">
      <summary>Demo: what the centre does</summary>
      <div className="demo-acts">{list.map((x) => <Button key={x.what} size="sm" variant="secondary" onClick={() => void run(x.what)}>{x.label}</Button>)}</div>
    </details>
  );
}

function downloadIcs(b: Booking) {
  if (!b.slot || !b.centre) return;
  const start = new Date(slotTime(b.slot));
  const end = new Date(start.getTime() + 45 * 60_000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ResQ Health//Portal//EN', 'BEGIN:VEVENT', `UID:${b.id}@resqhealth.africa`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${visitTitle(b.scan)} at ${b.centre.name}`, `LOCATION:${[b.centre.address.street, b.centre.address.area, 'Lagos'].filter(Boolean).join(', ')}`, `DESCRIPTION:Booking ${b.reference}. Bring a photo ID.`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ResQ-${b.reference}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ───────────────────────────── Change the time ───────────────────────────── */

export function ChangePage() {
  const { id } = useParams();
  const res = useBooking(id);
  const policy = usePolicy().data;
  const navigate = useNavigate();
  const toast = useToast();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const b = res.data;
  if (!b.centre) return <ErrorPage error={null} />;
  const late = b.slot ? slotTime(b.slot) - Date.now() < (policy?.lateWindowHours ?? 24) * 3_600_000 : false;
  const blocked = late && b.money.payment === 'paid' && b.freeReschedulesLeft < 1;
  const needsCentre = !b.centre.instantBooking && b.state !== 'requested';
  const save = async () => {
    if (!slot) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api('POST /bookings/:id/reschedule', { params: { id: b.id }, body: { slot } });
      putBooking(r.booking);
      toast({ tone: 'done', title: r.booking.pendingSlot ? 'New time requested' : 'Time changed', body: r.booking.pendingSlot ? `${b.centre!.name} has been notified.` : slotLabel(slot) });
      navigate(`/bookings/${b.id}`, { replace: true });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-mid">
      <Back to={`/bookings/${b.id}`} label="Your booking" />
      <header className="stack-sm">
        <h1 className="display page-title" tabIndex={-1}>Change the time</h1>
        <p className="lead">{visitTitle(b.scan)} at {b.centre.name}{b.centreLocked ? ', the centre your doctor chose' : ''}. Now {b.slot ? slotLabel(b.slot) : 'not set'}.</p>
      </header>
      {blocked ? <Banner tone="stopped" icon="alert">You've used your free change for this booking. You can still cancel.</Banner> : (
        <>
          {late && b.money.payment === 'paid' ? <Banner tone="attention" icon="info">Your visit is within {policy?.lateWindowHours ?? 24} hours. You have one free change.</Banner> : null}
          <SlotPicker centreId={b.centre.providerId} serviceIds={b.services.map((s) => s.serviceId)} value={slot} onChange={setSlot} exclude={b.slot} />
          {needsCentre ? <p className="muted small">{b.centre.name} confirms new times. Your current time stands until they do.</p> : null}
          {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
          <div className="bar-acts"><Button variant="primary" size="lg" disabled={!slot} loading={busy} onClick={() => void save()}>{slot ? `Move to ${slotLabel(slot)}` : 'Choose a new time'}</Button></div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── Cancel ───────────────────────────── */

export function CancelPage() {
  const { id } = useParams();
  const res = useBooking(id);
  const navigate = useNavigate();
  const toast = useToast();
  const policy = usePolicy().data;
  const [quote, setQuote] = useState<CancelQuote | null>(null);
  const [reason, setReason] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!id) return;
    api('GET /bookings/:id/cancel-quote', { params: { id } }).then((r) => { setQuote(r.quote); }).catch((e) => setErr(describeProblem(e).detail));
  }, [id]);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const b = res.data;
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      track('cancel_confirmed');
      const r = await api('POST /bookings/:id/cancel', { params: { id: b.id }, body: { reason: (reason === 'Something else' && why.trim() ? `Something else: ${why.trim()}` : reason) || undefined } });
      putBooking(r.booking);
      refreshBookings();
      toast({ tone: 'neutral', title: 'Booking cancelled', body: r.booking.refund ? 'Refund started.' : undefined });
      navigate(`/bookings/${b.id}`, { replace: true });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const reasons = ['My plans changed', 'I found another centre', 'My doctor changed the request', 'It costs too much', 'Something else'];
  return (
    <div className="page page-narrow">
      <Back to={`/bookings/${b.id}`} label="Your booking" />
      <h1 className="display page-title" tabIndex={-1}>{quote?.paid ? 'Cancel this booking?' : b.state === 'to_book' ? 'Close this referral?' : 'Cancel this request?'}</h1>
      <p className="lead">{visitTitle(b.scan)}{b.centre ? ` at ${b.centre.name}` : ''}{b.slot ? `, ${slotLabel(b.slot)}` : ''}.</p>
      {!quote && !err ? <Skeleton h={160} r={20} /> : null}
      {quote?.freeRescheduleAvailable ? (
        <Banner tone="attention" icon="calendar" action={<ButtonLink to={`/bookings/${b.id}/change`} variant="secondary" size="sm">Change time</ButtonLink>}>Can't make it? Change the time for free instead and keep all your money.</Banner>
      ) : null}
      {quote ? (
        quote.paid ? (
          <section className="card pad stack">
            <dl className="price">
              <div className="price-row"><dt>You paid for the {/lab/i.test(b.scan.scanType) ? 'test' : 'scan'}</dt><dd className="tnum">{ngn(quote.serviceAmount)}</dd></div>
              {quote.lateCharge ? <div className="price-row"><dt>Kept for cancelling within {policy?.lateWindowHours ?? 24} hours</dt><dd className="tnum">−{ngn(quote.lateCharge)}</dd></div> : null}
              <div className="price-row price-total"><dt>You get back</dt><dd className="tnum">{ngn(quote.refund)}</dd></div>
            </dl>
          </section>
        ) : <Banner icon="shield">Nothing has been paid, so nothing is charged. {b.centre ? `${b.centre.name} will be told.` : ''}</Banner>
      ) : null}
      <fieldset className="stack-sm plain">
        <legend className="h4">Why are you cancelling? <span className="muted">(optional)</span></legend>
        <div className="pop">{reasons.map((r) => <button key={r} type="button" className={`pop-chip${reason === r ? ' on' : ''}`} aria-pressed={reason === r} onClick={() => setReason(reason === r ? '' : r)}>{r}</button>)}</div>
        {reason === 'Something else' ? (
          <label className="field">
            <span className="field-label">Tell us why</span>
            <textarea rows={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} autoFocus />
          </label>
        ) : null}
      </fieldset>
      {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      <div className="bar-acts">
        <ButtonLink to={`/bookings/${b.id}`} variant="secondary">Keep it</ButtonLink>
        <Button variant="danger" loading={busy} disabled={!quote} onClick={() => void go()}>{quote?.paid ? `Cancel and get ${ngn(quote.refund)} back` : 'Cancel'}</Button>
      </div>
    </div>
  );
}

/* ───────────────────────────── Report a problem ───────────────────────────── */

const PROBLEM_LABEL: Record<ProblemKind, string> = {
  turned_away: 'The centre turned me away',
  waited_long: 'I waited too long',
  charged_twice: 'I was charged twice',
  not_as_booked: "It wasn't what I booked",
  report_late: 'My results are late',
  payment: 'A problem with payment',
  other: 'Something else',
  not_found: "The centre couldn't find my booking",
  asked_to_pay: 'I was asked to pay again or extra',
  marked_absent: 'I was there, but marked as missed',
  not_done: "The centre didn't do all of it",
};
const PROBLEM_ICON: Record<ProblemKind, IconName> = { turned_away: 'close', waited_long: 'clock', charged_twice: 'card', not_as_booked: 'alert', report_late: 'results', payment: 'wallet', other: 'chat', not_found: 'search', asked_to_pay: 'card', marked_absent: 'flag', not_done: 'alert' };

export function ProblemPage() {
  const { id } = useParams();
  const res = useBooking(id);
  const policy = usePolicy().data;
  const [params] = useSearchParams();
  const guest = useIsGuest(res.data);
  const [kind, setKind] = useState<ProblemKind | null>(() => (params.get('kind') as ProblemKind | null) ?? null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ replyBy: string; id: string } | null>(null);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const b = res.data;
  const base: ProblemKind[] = b.state === 'no_show' ? ['marked_absent', 'other']
    : b.state === 'scanned' || b.state === 'report_ready'
    ? ['report_late', 'not_done', 'not_as_booked', 'asked_to_pay', 'waited_long', 'charged_twice', 'other']
    : b.money.payment === 'paid' || b.state === 'checked_in' ? ['turned_away', 'not_found', 'asked_to_pay', 'waited_long', 'charged_twice', 'not_as_booked', 'payment', 'other'] : ['payment', 'other'];
  const asked = params.get('kind') as ProblemKind | null;
  const kinds = asked && PROBLEM_LABEL[asked] && !base.includes(asked) ? [asked, ...base] : base;
  const send = async () => {
    if (!kind) return;
    setBusy(true);
    setErr('');
    try {
      track('problem_reported');
      const r = await api('POST /bookings/:id/problems', { params: { id: b.id }, body: { kind, note: note.trim() || undefined, photoName: photo || undefined } });
      refreshBookings();
      setDone({ replyBy: r.problem.replyBy, id: r.problem.id });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  if (done) {
    return (
      <div className="page page-narrow">
        <EmptyState icon="check" title="We're on it" body={`We'll reply by ${formatTime(done.replyBy)}.`} action={<div className="ask-acts">{guest ? null : <ButtonLink to={`/support/${done.id}`} variant="primary">See your request</ButtonLink>}<ButtonLink to={`/bookings/${b.id}`} variant={guest ? 'primary' : 'secondary'}>Back to your booking</ButtonLink></div>} />
      </div>
    );
  }
  return (
    <div className="page page-narrow">
      <Back to={`/bookings/${b.id}`} label="Your booking" />
      <h1 className="display page-title" tabIndex={-1}>What went wrong?</h1>
      <p className="lead">{visitTitle(b.scan)}{b.centre ? ` at ${b.centre.name}` : ''}. We reply within {policy?.supportReplyHours ?? 2} working hours.</p>
      <div className="stack-sm" role="radiogroup" aria-label="What went wrong">
        {kinds.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`choose-card${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
            <span className="choose-ic"><Icon name={PROBLEM_ICON[k]} size={20} /></span>
            <span><b>{PROBLEM_LABEL[k]}</b>{k === 'charged_twice' ? <small>The extra payment comes back in full, fee included.</small> : null}</span>
            <span className="radio-dot" aria-hidden="true" />
          </button>
        ))}
      </div>
      {kind ? (
        <section className="stack">
          <div className="field">
            <label htmlFor="pnote">Tell us more <span className="optional">(optional)</span></label>
            <textarea id="pnote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened, and when?" />
          </div>
          <label className="file-pick">
            <Icon name="camera" size={18} />
            <span>{photo ? photo : 'Add a photo or receipt (optional)'}</span>
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setPhoto(e.target.files?.[0]?.name ?? '')} />
          </label>
          {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
          <Button variant="primary" size="lg" full loading={busy} onClick={() => void send()}>Send</Button>
        </section>
      ) : null}
    </div>
  );
}
