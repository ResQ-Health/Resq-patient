// Home reacts to what you need (D139, D140):
//  · something on (a visit, a result, a step to take): your next step leads (concept A);
//  · a new account with no bookings yet: book your first scan, and get ready along the way (A-initial);
//  · nothing on now (returning, no upcoming visit): search leads, with Book again.
// One main thing per screen; everything else is a quiet way in (D88: a care concierge, not a dashboard).
import { Link, Navigate } from 'react-router-dom';
import { useState, type CSSProperties } from 'react';
import type { Account, Booking, Centre } from '../contract/portal';
import { homeCard, isActive, longDay, shortScan, slotLabel, slotTime, stateView, visitTitle, payByLabel, type HomeCard } from '../domain/booking';
import { useSession } from '../session/session';
import { useBookings, useCatalog, useCentres, usePolicy } from '../data/queries';
import { Finder } from '../book/Finder';
import { contrastParam } from '../book/params';
import { ngn, useNow } from './common';
import { ButtonLink, Skeleton, StateChip } from '../ui/components';
import { Icon, type IconName } from '../ui/Icon';
import { MedIcon, scanIcon, type MedIconName } from '../ui/MedIcon';
import { Watermark } from '../ui/brand';
import { centrePhoto, PHOTOS } from '../ui/media';
import { formatRelative, greeting } from '../lib/format';
import { clearDraft, readDraft } from '../lib/draft';
import { hasGuestPasses } from '../api/guest';
import { useHeroSearchRef } from '../shell/heroSearch';
import './home.css';
import { useScanPhoto } from '../ui/useScanPhoto';

const lower = (s: string) => s.replace(/^(\w)/, (c) => c.toLowerCase());
const i = (n: number) => ({ '--i': n }) as CSSProperties;

export function HomePage() {
  const { state, account } = useSession();
  const bookings = useBookings();
  const now = useNow();
  if (state.status === 'checking') return <div className="page home"><Skeleton h={34} w="55%" /><Skeleton h={260} r={28} /></div>;
  const guest = state.status === 'signed-out' && hasGuestPasses();
  // Signed out, the website is the front door; the portal's own front page is the marketplace (D110).
  if (state.status === 'signed-out' && !guest) return <Navigate to="/find" replace />;
  if (bookings.loading && !bookings.data) return <div className="page home"><Skeleton h={34} w="55%" /><Skeleton h={260} r={28} /></div>;

  const list = bookings.data ?? [];
  const card = homeCard(list, now);
  if (list.length === 0 && account) return <FirstVisit account={account} />;
  if (card.kind === 'none') return <NothingOn list={list} account={account} />;
  return <CareFirst list={list} card={card} now={now} account={account} />;
}

/* ───────── A · Care first ───────── */

function CareFirst({ list, card, now, account }: { list: Booking[]; card: Exclude<HomeCard, { kind: 'none' }>; now: number; account: Account | null }) {
  const shown = card.booking.id;
  const others = list.filter((b) => b.id !== shown && isActive(b)).sort((a, b) => (a.slot ? slotTime(a.slot) : 0) - (b.slot ? slotTime(b.slot) : 0)).slice(0, 4);
  return (
    <div className="page home home-a">
      <header className="home-head rise">
        <p className="home-eyebrow">{account ? `${greeting()}, ${account.firstName}` : 'Your bookings'}</p>
        <h1 className="display home-title" tabIndex={-1}>{headline(card, now)}</h1>
      </header>
      <div className="home-grid">
        <div className="home-main">
          <NowCard card={card} now={now} />
          <Tracker b={card.booking} kind={card.kind} now={now} />
          <Draft />
          {others.length ? (
            <section aria-labelledby="also-h" className="home-sec rise" style={i(3)}>
              <div className="sec-head"><h2 id="also-h" className="h2">Also for you</h2><Link to="/bookings" className="sec-link">All bookings</Link></div>
              <ul className="also">{others.map((b) => <AlsoRow key={b.id} b={b} now={now} />)}</ul>
            </section>
          ) : null}
        </div>
        <aside className="home-side">
          <section className="side-card rise" style={i(2)} aria-labelledby="book-h">
            <h2 id="book-h" className="h2">Book a scan or test</h2>
            <Tiles />
          </section>
          <AskDoctor />
          <PromiseLine />
        </aside>
      </div>
    </div>
  );
}

/** The page's headline says the one thing in plain words; the card below holds the detail. */
function headline(card: Exclude<HomeCard, { kind: 'none' }>, now: number): string {
  const b = card.booking;
  const scan = shortScan(b.scan.scanType).replace(/ scan$/, '');
  const centre = b.centre?.name ?? 'The centre';
  switch (card.kind) {
    case 'upcoming': return b.slot ? `Your ${scan} is ${lower(slotLabel(b.slot, new Date(now)).replace(', ', ' at '))}` : `Your ${scan} is booked`;
    case 'results': return b.person && b.bookedBy ? `${b.person.firstName}'s results are ready` : 'Your results are ready';
    case 'pay': return b.money.balanceDue ? 'One more step to keep your time' : `${centre} said yes`;
    case 'decide': return 'We need a quick answer';
    case 'rebook': return "Let's find you another time";
    case 'referral': return 'Your doctor sent a referral';
    case 'waiting': return `Your request is with ${centre}`;
    case 'preparing': return 'Your results are on the way';
  }
}

/** The one card that matters now, in the order of the workflows doc ("Home that adapts"). */
function NowCard({ card, now }: { card: Exclude<HomeCard, { kind: 'none' }>; now: number }) {
  const photo = useScanPhoto();
  const policy = usePolicy().data;
  const b = card.booking;
  const v = stateView(b);
  const when = b.slot ? slotLabel(b.slot, new Date(now)) : '';
  const centre = b.centre?.name ?? '';
  const parts: Record<Exclude<HomeCard['kind'], 'none'>, { title: string; line: string; cta?: { to: string; label: string; icon?: IconName }; second?: { to: string; label: string } }> = {
    results: { title: visitTitle(b.scan), line: `From ${centre}. Share them with your doctor when you see them.`, cta: { to: `/results/${b.id}`, label: 'View results' } },
    pay: b.money.balanceDue ? { title: 'Pay the difference', line: `You approved ${centre}'s new price. Pay ${ngn(b.money.balanceDue)} to keep ${when}.`, cta: { to: `/pay/${b.id}`, label: `Pay ${ngn(b.money.balanceDue)}` }, second: { to: `/bookings/${b.id}`, label: 'View booking' } }
      : { title: `${centre} accepted your booking`, line: `Pay ${ngn(b.money.amountDue)} to secure ${when}${b.payBy ? ` by ${payByLabel(b.payBy)}` : ''}.`, cta: { to: `/pay/${b.id}`, label: `Pay ${ngn(b.money.amountDue)}` }, second: { to: `/bookings/${b.id}`, label: 'View booking' } },
    decide: { title: v.chip, line: v.line, cta: { to: `/bookings/${b.id}#ask`, label: 'Answer' }, second: { to: `/bookings/${b.id}`, label: 'View booking' } },
    rebook: { title: b.state === 'released' ? 'Your time was released' : b.state === 'cancelled_by_centre' ? `${centre} cancelled your booking` : b.state === 'no_answer' ? `${centre} didn't confirm in time` : `${centre} couldn't take this time`, line: b.state === 'released' ? "It wasn't paid for in time. Nothing was taken. Book the same visit again in a minute." : b.state === 'cancelled_by_centre' ? `Your ${ngn(b.refund?.amount ?? 0)} refund is on its way back. Book another centre in a minute.` : 'Nothing was paid. Here are centres that can see you soon.', cta: { to: `/bookings/${b.id}#alternatives`, label: 'See other centres' } },
    referral: { title: `Dr ${b.referral?.doctorName ?? ''} referred you for ${lower(visitTitle(b.scan))}`, line: b.expiresAt ? `Choose a centre and time that suits you. The referral is open until ${longDay(b.expiresAt.slice(0, 10))}.` : 'Choose a centre and time that suits you.', cta: { to: `/find?for=${b.id}`, label: 'Choose a centre' } },
    waiting: { title: visitTitle(b.scan), line: `${centre} usually answers within ${b.centre?.confirmWithinHours ?? policy?.centreAnswerHours ?? 24} hours. You won't be charged until they accept.`, second: { to: `/bookings/${b.id}`, label: 'View booking' } },
    upcoming: { title: visitTitle(b.scan), line: `${centre}${b.centre?.address ? `, ${b.centre.address.area}` : ''} · ${when}`, cta: { to: `/bookings/${b.id}`, label: 'Get ready' }, second: b.centre?.address ? { to: `/bookings/${b.id}`, label: 'Directions' } : undefined },
    preparing: { title: visitTitle(b.scan), line: `${centre} will send them when they're ready${b.report?.turnaroundHours ? `, usually within ${b.report.turnaroundHours} hours` : ''}. We'll tell you.` },
  };
  const p = parts[card.kind];
  const prep = card.kind === 'upcoming' ? (b.preparation ?? []).slice(0, 2) : [];
  return (
    <article className={`now now-${v.tone} rise`} style={i(1)} aria-labelledby="now-t">
      <div className="now-photo">
        <img className="photo" src={photo(b.scan.scanType)} alt="" />
        <span className="now-chip"><StateChip state={v} size="sm" /></span>
      </div>
      <div className="now-body">
        <Watermark size={240} className="now-wm" />
        <div className="now-text">
          <h2 id="now-t" className="now-title">{p.title}</h2>
          <p className="now-line">{p.line}</p>
        </div>
        {prep.length ? <ul className="now-prep">{prep.map((x) => <li key={x}><Icon name="check" size={18} />{x}</li>)}</ul> : null}
        {p.cta || p.second ? (
          <div className="now-acts">
            {p.cta ? <ButtonLink to={p.cta.to} variant="primary" size="lg">{p.cta.label}</ButtonLink> : null}
            {p.second ? <ButtonLink to={p.second.to} variant="secondary" size="lg" icon={p.second.label === 'Directions' ? 'pin' : undefined}>{p.second.label}</ButtonLink> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

/** Booked, paid, visit, report: where this booking is, as four bars that fill. */
function Tracker({ b, kind, now }: { b: Booking; kind: HomeCard['kind']; now: number }) {
  if (!['upcoming', 'waiting', 'pay', 'preparing', 'results'].includes(kind) || !b.slot) return null;
  const at = ({ requested: 0, accepted: 1, paid: 2, checked_in: 2, scanned: 3, report_ready: 4 } as Record<string, number>)[b.state] ?? 0;
  const steps = [
    { label: b.state === 'requested' ? 'Requested' : 'Booked', sub: b.state === 'requested' ? 'Waiting for the centre' : 'Accepted' },
    { label: 'Paid', sub: at >= 2 ? 'Done' : 'Next' },
    { label: 'Visit', sub: slotLabel(b.slot, new Date(now)) },
    { label: 'Report', sub: at >= 4 ? 'Ready' : b.report?.turnaroundHours ? `Within ${Math.round(b.report.turnaroundHours / 24) || 1} day${Math.round(b.report.turnaroundHours / 24) > 1 ? 's' : ''}` : 'When ready' },
  ];
  return (
    <ol className="track rise" style={i(2)} aria-label="Where this booking is">
      {steps.map((s, n) => {
        const st = n < at ? 'done' : n === at ? 'cur' : 'todo';
        return (
          <li key={s.label} className={`track-${st}`} aria-current={st === 'cur' ? 'step' : undefined}>
            <span className="track-bar"><span className="fill" style={i(n)} /></span>
            <span className="track-label">{s.label}</span>
            <span className="track-sub">{s.sub}</span>
          </li>
        );
      })}
    </ol>
  );
}

function AlsoRow({ b, now }: { b: Booking; now: number }) {
  const photo = useScanPhoto();
  const v = stateView(b);
  return (
    <li>
      <Link to={`/bookings/${b.id}`} className="also-row lift">
        <img className="also-ph" src={photo(b.scan.scanType)} alt="" />
        <span className="also-main">
          <span className="also-title">{visitTitle(b.scan)}{b.bookedBy && b.person ? <span className="muted"> · for {b.person.firstName}</span> : null}</span>
          <span className="also-sub">{b.centre ? b.centre.name : `From Dr ${b.referral?.doctorName ?? ''}`}{b.slot ? ` · ${slotLabel(b.slot, new Date(now))}` : ''}</span>
          <span className="also-chip"><StateChip state={v} size="sm" /></span>
        </span>
        <Icon name="chevronRight" size={18} />
      </Link>
    </li>
  );
}

/** A booking started on this device and not finished. */
function Draft() {
  const [draft, setDraft] = useState(() => readDraft());
  if (!draft) return null;
  return (
    <div className="draft rise" style={i(3)}>
      <span className="draft-ic"><Icon name="calendar" size={20} /></span>
      <div className="draft-main"><b>Finish booking your {lower(draft.title)}</b><span className="muted small">{draft.centre} · started {formatRelative(draft.at)}</span></div>
      <div className="draft-acts"><ButtonLink to={draft.path} variant="primary" size="sm">Continue</ButtonLink><button type="button" className="link-btn small" onClick={() => { clearDraft(); setDraft(null); }}>Not now</button></div>
    </div>
  );
}

/* ───────── Shared pieces ───────── */

const TILE_ORDER = ['MRI Scan', 'CT Scan', 'X-Ray', 'Ultrasound', 'Lab test', 'Health screening', 'Mammogram'];

/** Kinds of scan and test as tiles, then Ask a doctor. */
function Tiles({ big }: { big?: boolean }) {
  const types = useCatalog().data?.scanTypes ?? TILE_ORDER;
  const shown = [...types].sort((a, b) => (TILE_ORDER.indexOf(a) + 99) % 99 - (TILE_ORDER.indexOf(b) + 99) % 99).slice(0, 7);
  return (
    <ul className={`tiles${big ? ' tiles-big' : ''}`}>
      {shown.map((t, n) => (
        <li key={t} className="rise" style={i(n)}>
          <Link to={`/find?type=${encodeURIComponent(t)}`} className="tile">
            <span className="tile-ic"><MedIcon name={scanIcon(t)} size={big ? 30 : 26} /></span>
            <span className="tile-label">{tileName(t)}</span>
          </Link>
        </li>
      ))}
      <li className="rise" style={i(shown.length)}>
        <Link to="/consult" className="tile tile-doc">
          <span className="tile-ic"><MedIcon name="doc" size={big ? 30 : 26} /></span>
          <span className="tile-label">Ask a doctor</span>
        </Link>
      </li>
    </ul>
  );
}
const tileName = (t: string) => (/health screening/i.test(t) ? 'Check-ups' : /lab/i.test(t) ? 'Lab tests' : shortScan(t).replace(/ scan$/i, /mri/i.test(t) ? '' : ' scan'));

function AskDoctor() {
  return (
    <Link to="/consult" className="ask-doc lift rise" style={i(3)}>
      <img className="ask-doc-ph" src={PHOTOS.doctor()} alt="" />
      <span className="ask-doc-text"><b>No request letter?</b> A ResQ doctor can call you, free.</span>
      <Icon name="arrowRight" size={18} />
    </Link>
  );
}

function PromiseLine() {
  const p = usePolicy().data;
  return (
    <p className="promise rise" style={i(4)}>
      <Icon name="shield" size={20} />
      <span><b>You pay only after a centre accepts.</b> Change or cancel free up to {p?.lateWindowHours ?? 24} hours before.</span>
    </p>
  );
}

/** The page's own big search: the search bar (scan or test, body part, near). */
function HeroSearch() {
  const ref = useHeroSearchRef<HTMLDivElement>();
  return (
    <div className="hero-search rise" style={i(1)} ref={ref}>
      <Finder />
    </div>
  );
}

function CentresNear({ area }: { area?: string }) {
  const res = useCentres({ nearArea: area, sort: 'recommended' });
  const list = (res.data?.centres ?? []).slice(0, 3);
  if (res.loading && !res.data) return <div className="near-list">{[0, 1, 2].map((n) => <Skeleton key={n} h={250} r={24} />)}</div>;
  if (!list.length) return null;
  return (
    <section className="home-sec" aria-labelledby="near-h">
      <div className="sec-head"><h2 id="near-h" className="h2">Centres near you</h2><Link to="/find" className="sec-link">See all</Link></div>
      <ul className="near-list">{list.map((c, n) => <CentreCard key={c.providerId} c={c} n={n} />)}</ul>
    </section>
  );
}

function CentreCard({ c, n }: { c: Centre; n: number }) {
  return (
    <li className="rise" style={i(n)}>
      <Link to={`/centres/${c.providerId}`} className="near-card lift">
        <span className="near-ph">
          <img className="photo" src={centrePhoto(c)} alt="" loading="lazy" />
          {c.instantBooking ? <span className="near-tag"><Icon name="bolt" size={14} />Instant booking</span> : null}
        </span>
        <span className="near-body">
          <span className="near-name">{c.name}</span>
          <span className="near-sub">{c.address.area}{c.distanceKm != null ? ` · ${c.distanceKm.toFixed(1)} km` : ''}{c.rating?.count ? <> · <Icon name="star" size={13} /> {c.rating.average.toFixed(1)}</> : null}</span>
          {c.nextSlot ? <span className="near-next">Next free: {slotLabel(c.nextSlot)}</span> : null}
        </span>
      </Link>
    </li>
  );
}

/* ───────── A-initial · First visit ───────── */

function FirstVisit({ account }: { account: Account }) {
  return (
    <div className="page home home-first">
      <header className="home-head home-hero rise">
        <Watermark tone="color" size={320} spin className="hero-wm" />
        <p className="home-eyebrow">Welcome to ResQ, {account.firstName}</p>
        <h1 className="display home-title home-title-xl" tabIndex={-1}>Let's book your first scan or test</h1>
        <HeroSearch />
        <ul className="ways rise" style={i(2)} aria-label="Other ways to start">
          <WayLink to="/find?start=referral" icon="code" title="I have a referral code" sub="From your doctor, starts with REF" />
          <WayLink to="/find?start=letter" icon="letter" title="Read my request letter" sub="Snap it and we find the scan" />
          <WayLink to="/consult" icon="doc" title="Talk to a ResQ doctor" sub="Free call if you have no letter" />
        </ul>
      </header>
      <section aria-label="Kinds of scan and test"><Tiles big /></section>
      <div className="home-grid home-grid-first">
        <div className="home-main">
          <GetReady account={account} />
        </div>
        <aside className="home-side">
          <HowItWorks />
        </aside>
      </div>
      <CentresNear area={account.address?.area} />
      <PromiseLine />
    </div>
  );
}

function WayLink({ to, icon, title, sub }: { to: string; icon: MedIconName; title: string; sub: string }) {
  return (
    <li>
      <Link to={to} className="way lift">
        <span className="way-ic"><MedIcon name={icon} size={20} stroke={1.9} /></span>
        <span className="way-main"><span className="way-title">{title}</span><span className="way-sub">{sub}</span></span>
        <Icon name="chevronRight" size={18} />
      </Link>
    </li>
  );
}

/** Getting ready for the first visit: optional, saved to the profile, so booking asks less (D103, D115). */
function GetReady({ account }: { account: Account }) {
  const items: { icon: MedIconName; title: string; sub: string; done: boolean; to: string }[] = [
    { icon: 'phone', title: 'Phone number', sub: account.phone ? 'Verified' : 'Add a phone number for booking updates', done: Boolean(account.phone), to: account.phone ? '/account/details' : '/account/contact?kind=phone' },
    { icon: 'idcard', title: 'Date of birth and sex', sub: account.dob && account.sex ? 'Added' : 'Centres need these for your scan', done: !!(account.dob && account.sex), to: '/account/details' },
    { icon: 'contact', title: 'Emergency contact', sub: account.emergencyContact ? account.emergencyContact.name : "Who we call if we can't reach you", done: !!account.emergencyContact, to: '/account/details' },
    { icon: 'pin', title: 'Home area', sub: account.address?.area ? `${account.address.area}, ${account.address.city}` : 'So centres near you show first', done: !!account.address?.area || !!account.places?.length, to: account.address?.area ? '/account/places' : '/account/details' },
  ];
  const done = items.filter((x) => x.done).length;
  if (done === items.length) return null;
  return (
    <section className="ready rise" style={i(3)} aria-labelledby="ready-h">
      <div className="ready-head">
        <h2 id="ready-h" className="h2">Get ready for your first visit</h2>
        <span className="ready-n">{done} of {items.length}</span>
      </div>
      <p className="muted small">Two minutes now, a faster booking later. All optional.</p>
      <span className="ready-bars" aria-hidden="true">{items.map((x, n) => <span key={x.title} className={x.done ? 'on' : ''}><span className="fill" style={i(n)} /></span>)}</span>
      <ul className="ready-list">
        {items.map((x) => (
          <li key={x.title}>
            <Link to={x.to} className={`ready-row${x.done ? ' is-done' : ''}`}>
              <span className="ready-ic"><MedIcon name={x.icon} size={20} stroke={1.9} /></span>
              <span className="ready-main"><span className="ready-title">{x.title}</span><span className="ready-sub">{x.sub}</span></span>
              {x.done ? <span className="ready-tick" aria-label="Done"><Icon name="check" size={14} /></span> : <Icon name="chevronRight" size={18} />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    ['Choose a centre and time', 'Real prices and free times'],
    ['The centre accepts, then you pay', 'Nothing is charged before that'],
    ['Visit, then get your report here', 'We remind you the day before'],
  ];
  return (
    <section className="how-card rise" style={i(4)} aria-labelledby="how-h">
      <h2 id="how-h" className="h2">How booking works</h2>
      <ol className="how-list">
        {steps.map(([t, s], n) => <li key={t}><span className="how-n">{n + 1}</span><span><b>{t}</b><span className="muted small">{s}</span></span></li>)}
      </ol>
      <Link to="/guide" className="guide-link">
        <MedIcon name="book" size={20} stroke={1.9} />
        <span><b>Read the booking guide</b><span className="muted small">Preparing for your scan and what to bring</span></span>
        <Icon name="chevronRight" size={18} />
      </Link>
    </section>
  );
}

/* ───────── Nothing on now ───────── */

function NothingOn({ list, account }: { list: Booking[]; account: Account | null }) {
  const photo = useScanPhoto();
  const last = [...list].filter((b) => b.centre && ['scanned', 'report_ready', 'cancelled_by_person', 'no_show', 'not_done'].includes(b.state)).sort((a, b) => (b.slot ? slotTime(b.slot) : 0) - (a.slot ? slotTime(a.slot) : 0))[0];
  return (
    <div className="page home home-first">
      <header className="home-head home-hero rise">
        <Watermark tone="color" size={320} spin className="hero-wm" />
        <p className="home-eyebrow">{account ? `${greeting()}, ${account.firstName}` : 'Welcome back'}</p>
        <h1 className="display home-title home-title-xl" tabIndex={-1}>What scan or test do you need?</h1>
        <HeroSearch />
      </header>
      <section aria-label="Kinds of scan and test"><Tiles big /></section>
      <Draft />
      <div className="home-grid home-grid-first">
        <div className="home-main">
          {last ? (
            <section className="home-sec rise" style={i(2)} aria-labelledby="again-h">
              <h2 id="again-h" className="h2">Book again</h2>
              <Link to={againPath(last)} className="also-row lift">
                <img className="also-ph" src={photo(last.scan.scanType)} alt="" />
                <span className="also-main"><span className="also-title">{visitTitle(last.scan)}</span><span className="also-sub">{last.centre!.name}{last.slot ? ` · last visit ${longDay(last.slot.date)}` : ''}</span></span>
                <Icon name="arrowRight" size={18} />
              </Link>
            </section>
          ) : null}
          <AskDoctor />
        </div>
        <aside className="home-side"><PromiseLine /></aside>
      </div>
      <CentresNear area={account?.address?.area} />
    </div>
  );
}

function againPath(b: Booking): string {
  const c = contrastParam(b.scan.contrast);
  return `/book/${b.centre!.providerId}?type=${encodeURIComponent(b.scan.scanType)}&parts=${encodeURIComponent(b.scan.bodyParts.join(','))}${c ? `&contrast=${c}` : ''}`;
}

export type { Booking };
