// The marketplace: one search, quick choices for scan type, body part and contrast, filters that stay out of the way,
// and a centre page with everything the patient app's provider page shows. Open to everyone, signed in or not.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Centre, CentreService, Review } from '../contract/portal';
import { hoursSummary, lagosYmd, longDay, matchVisit, openNow, shortScan, slotLabel, transactionFee, visitTitle } from '../domain/booking';
import { useBooking, useCatalog, useCentre, useCentres, usePolicy, useSlots } from '../data/queries';
import { setData } from '../data/store';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { ReferralCodeForm } from '../referral/ReferralCode';
import { track } from '../lib/telemetry';
import { askHere, savedHere } from '../lib/here';
import { Finder, needQuery } from './Finder';
import { CompareChip, LetterReader, SaveCentre, useCompare, useYourCentres, YourCentresStrip } from './convenience';
import { Mark, Watermark } from '../ui/brand';
import { centrePhoto } from '../ui/media';
import { carry, contrastParam, PRICE_RANGES, readNeed, type ContrastChoice, type Need } from './params';
import { Back, ErrorPage, LoadingPage, PriceLines, ngn } from '../pages/common';
import { Banner, Button, ButtonLink, Chip, EmptyState, Sheet, useToast } from '../ui/components';
import { Icon } from '../ui/Icon';
import { formatDate } from '../lib/format';
import { isMock } from '../lib/env';
import { DemoReferralLinks } from '../pages/demoLinks';
import './book.css';
import './market.css';
import './finder.css';

type Sort = 'recommended' | 'soonest' | 'price' | 'rating' | 'nearest';
const SORTS: [Sort, string, string][] = [
  ['recommended', 'Best match', 'Price, distance, soonest time and rating together'],
  ['soonest', 'Soonest', 'The earliest free time first'],
  ['price', 'Lowest price', 'The visit total, cheapest first'],
  ['rating', 'Highest rated', 'Best reviewed first'],
  ['nearest', 'Nearest', 'Closest to where you search from'],
];
const img = (p?: string | null) => (p ? (/^https?:/.test(p) ? p : `${import.meta.env.BASE_URL}${p}`) : undefined);

/* ───────────────────────────── Find ───────────────────────────── */

const QUICK: { label: string; need: Need }[] = [
  { label: 'Chest X-ray', need: { type: 'X-Ray', parts: ['Chest'] } },
  { label: 'Pregnancy scan', need: { type: 'Ultrasound', parts: ['Pregnancy'] } },
  { label: 'MRI of the head', need: { type: 'MRI Scan', parts: ['Head and brain'], contrast: 'Not Specified' } },
  { label: 'CT of the chest', need: { type: 'CT Scan', parts: ['Chest'], contrast: 'Not Specified' } },
  { label: 'Full blood count', need: { type: 'Lab test', parts: ['Full blood count'] } },
  { label: 'Mammogram', need: { type: 'Mammogram', parts: ['Both breasts'] } },
];

export function FindPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const forId = params.get('for') ?? params.get('from') ?? undefined;
  const target = useBooking(forId);
  const t = target.data;
  const q = params.get('q') ?? '';
  // From Home's "Other ways to start": bring the referral code or the letter reader into view.
  const start = params.get('start');
  useEffect(() => {
    if (!start) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(start);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el?.querySelector('input, button') as HTMLElement | null)?.focus({ preventScroll: true });
    }, 350);
    return () => window.clearTimeout(t);
  }, [start]);
  const sort = (params.get('sort') as Sort) || 'recommended';
  const need = readNeed(params, t);
  const price = PRICE_RANGES.find((r) => r.value === (params.get('price') ?? '')) ?? PRICE_RANGES[0]!;
  const minRating = Number(params.get('rating') ?? 0) || undefined;
  const open = (params.get('open') as 'today' | 'tomorrow' | 'week' | null) ?? undefined;
  const instant = params.get('instant') === '1';
  // "Use my location": the coordinates stay on this tab; the URL only says near=1 (no personal data in addresses).
  const [here, setHere] = useState(() => (params.get('near') === '1' ? savedHere() : null));
  const [hereErr, setHereErr] = useState('');
  const near = !!here && params.get('near') === '1';
  // A saved place (phase 5): distances from its area.
  const { account } = useSession();
  const place = (account?.places ?? []).find((x) => x.id === params.get('place'));
  // A place chosen in "Near" (D144): anywhere, in the address as at=lat,lng.
  const at = need.at;
  const query = forId && !t ? null : {
    lat: near ? here!.lat : at?.lat, lng: near ? here!.lng : at?.lng, nearArea: !near && !at && place ? place.area : undefined,
    q: need.type ? undefined : q || undefined, scanType: need.type, bodyParts: need.parts.length ? need.parts : undefined,
    contrast: need.contrast && need.contrast !== 'Not Specified' ? need.contrast : undefined, area: need.area, sort, instant,
    minRating, minPrice: price.min, maxPrice: price.max, open,
  };
  const res = useCentres(query && (query.q || (query.scanType && query.bodyParts)) ? query : null);
  const und = res.data?.understood;
  const type = need.type ?? und?.scanType ?? undefined;
  const chosen = need.parts.length ? need.parts : und?.bodyParts ?? [];
  const contrast: ContrastChoice | undefined = need.contrast ?? (und?.contrast as ContrastChoice | null | undefined) ?? undefined;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const cmp = useCompare();
  const yours = useYourCentres();

  useEffect(() => { if (res.data) track('results_shown', { count: res.data.total }); }, [res.data]);
  useEffect(() => { if (t?.centreLocked && t.centre && !params.get('from')) navigate(`/bookings/${t.id}/change`, { replace: true }); }, [t, navigate, params]);
  const setFilter = (k: string, v: string | undefined) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); if (k === 'area') n.delete('location'); setParams(n, { replace: true }); };

  if (forId && target.loading) return <LoadingPage />;
  if (forId && target.error) return <ErrorPage error={target.error} onRetry={target.reload} />;

  const ready = !!type && chosen.length > 0;
  const centreOnly = !ready && !!q && !!und?.centreName && !!res.data?.centres.length;
  const useHere = async () => {
    setHereErr('');
    try { setHere(await askHere()); const n = new URLSearchParams(params); n.set('near', '1'); n.delete('area'); n.delete('location'); n.set('sort', 'nearest'); setParams(n, { replace: true }); } catch (e) { setHereErr((e as Error).message); }
  };

  // The finder: nothing chosen yet.
  if (!ready && !t && !centreOnly && !(q && res.loading)) {
    return (
      <div className="page page-mid market">
        <header className="stack-sm">
          <h1 className="display page-title" tabIndex={-1}>Book a scan or test</h1>
          <p className="lead">Choose what you need, and we'll show the centres that can do it, with prices and the soonest times.</p>
        </header>
        {q && res.data && type && !ready ? <Banner tone="progress" icon="search">{und?.didYouMean ? `Showing results for “${und.didYouMean}”. ` : ''}We found {shortScan(type).toLowerCase()}. Choose {/lab/i.test(type) ? 'the test' : 'the body part'} below.</Banner> : null}
        <Finder initial={!need.type && type ? { ...need, type, parts: chosen } : need} />
        <YourCentresStrip />
        <div id="letter"><LetterReader /></div>
        <section className="stack-sm" aria-labelledby="pop-h">
          <h2 id="pop-h" className="h3">Popular</h2>
          <ul className="pop">{QUICK.map((x) => <li key={x.label}><Link className="pop-chip" to={`/search?${needQuery(x.need)}`}>{x.label}</Link></li>)}</ul>
        </section>
        <ConsultHint />
        <section className="ref-hint" id="referral">
            <Icon name="referrals" size={22} />
            <div><b>Did your doctor refer you?</b><p>Open the link in the text they sent. Your request is ready, and you choose the centre and time.</p>
              <ReferralCodeForm />
              {isMock ? <DemoReferralLinks /> : null}
            </div>
          </section>
      </div>
    );
  }

  const activeFilters = [price.value ? 1 : 0, minRating ? 1 : 0, open ? 1 : 0, instant ? 1 : 0].reduce((a, b) => a + b, 0);
  const visit = type ? visitTitle({ scanType: type, bodyParts: chosen, contrast: contrast === 'Not Specified' ? null : contrast }) : '';
  const carryNeed = { type, parts: chosen.join(','), contrast: contrastParam(contrast) };
  const chipGroup = (label: string, key: string, cur: string, opts: [string, string][]) => (
    <fieldset className="plain filter-group">
      <legend className="field-label">{label}</legend>
      <div className="people-pick">{opts.map(([v, l]) => <button key={v || 'any'} type="button" className={`chip-btn${cur === v ? ' on' : ''}`} aria-pressed={cur === v} onClick={() => setFilter(key, v || undefined)}>{l}</button>)}</div>
    </fieldset>
  );
  const filters = (
    <div className="filters stack">
      {chipGroup('Price for this visit', 'price', price.value, PRICE_RANGES.map((r) => [r.value, r.label] as [string, string]))}
      {chipGroup('Rating', 'rating', String(minRating ?? ''), [['', 'Any rating'], ['4.5', '4.5 and above'], ['4', '4.0 and above']])}
      {chipGroup('Free times', 'open', open ?? '', [['', 'Any day'], ['today', 'Today'], ['tomorrow', 'By tomorrow'], ['week', 'This week']])}
      <label className="toggle"><input type="checkbox" checked={instant} onChange={(e) => setFilter('instant', e.target.checked ? '1' : undefined)} /><span>Instant booking only</span></label>
      {activeFilters ? <div><Button variant="quiet" size="sm" onClick={() => { const p = new URLSearchParams(params); for (const k of ['price', 'rating', 'open', 'instant']) p.delete(k); setParams(p); }}>Clear filters</Button></div> : null}
    </div>
  );

  // The results page.
  return (
    <div className="page market">
      <header className="res-head">
        {t ? <Back to={`/bookings/${t.id}`} label="Your booking" /> : <Back to={`/find?${needQuery({ type, parts: chosen, contrast, area: need.area })}`} label="Search" />}
        <h1 className="display page-title" tabIndex={-1}>{t ? (params.get('from') ? 'Book another centre' : 'Choose a centre') : 'Centres for you'}</h1>
        <div className="res-need">
          <b>{centreOnly ? `“${q}”` : visit}{near ? (here?.approx && here.name ? `, around ${here.name}` : ', near you') : at ? `, near ${at.name}` : place ? `, near ${place.label}` : need.area ? `, near ${need.area}` : ''}{und?.code ? <span className="muted"> · code {und.code}</span> : null}</b>
          {!t ? <Button size="sm" variant="secondary" icon="edit" onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? 'Close' : 'Edit search'}</Button> : null}
        </div>
        {t ? <p className="lead">{t.referral ? `From Dr ${t.referral.doctorName}. ` : ''}{t.state === 'cancelled_by_centre' ? 'This is a new booking. Your refund is already back.' : 'Nothing is paid until a centre accepts.'}</p> : null}
      </header>
      {und?.didYouMean ? <p className="muted small dym">Showing results for “{und.didYouMean}”.</p> : null}
      {hereErr ? <Banner tone="attention" icon="pin">{hereErr}</Banner> : null}
      {editing ? <Finder compact initial={{ type, parts: chosen, contrast, area: need.area, at }} onSearch={(n) => { setEditing(false); const p = new URLSearchParams(needQuery(n)); for (const k of ['price', 'rating', 'open', 'instant', 'sort']) { const v = params.get(k); if (v) p.set(k, v); } setParams(p); }} /> : null}

      {/* One bar for sorting and filtering (D160): quick chips, then Sort and Filters, which open the finder's own picker sheet. */}
      <div className="sort-bar">
        <p className="muted find-count" role="status">{res.data ? (centreOnly ? `${res.data.total} ${res.data.total === 1 ? 'centre' : 'centres'} found` : `${res.data.total} ${res.data.total === 1 ? 'centre can' : 'centres can'} do this`) : ''}</p>
        <div className="sort-tools" role="group" aria-label="Sort and filter">
          {!centreOnly && !t ? <CompareChip ids={cmp.ids} /> : null}
          <button type="button" className="tool-chip" aria-haspopup="dialog" onClick={() => setSortOpen(true)}><Icon name="sort" size={16} /><span>Sort: <b>{SORTS.find((x) => x[0] === sort)?.[1]}</b></span><Icon name="chevronDown" size={16} /></button>
          <button type="button" className={`tool-chip${activeFilters ? ' on' : ''}`} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}><Icon name="filter" size={16} /><span>Filters</span>{activeFilters ? <span className="tool-n">{activeFilters}</span> : null}</button>
          <button type="button" className={`tool-chip${open === 'today' ? ' on' : ''}`} aria-pressed={open === 'today'} onClick={() => setFilter('open', open === 'today' ? undefined : 'today')}>Free today</button>
          <button type="button" className={`tool-chip${instant ? ' on' : ''}`} aria-pressed={instant} onClick={() => setFilter('instant', instant ? undefined : '1')}>Instant booking</button>
          {!near ? <button type="button" className="tool-chip" onClick={() => void useHere()}><Icon name="pin" size={16} /><span>Use my location</span></button> : null}
        </div>
      </div>
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        <ul className="pick-list" role="listbox" aria-label="Sort by">
          {SORTS.map(([v, l, hint]) => (
            <li key={v}><button type="button" role="option" aria-selected={sort === v} className={sort === v ? 'on' : ''} onClick={() => { setFilter('sort', v === 'recommended' ? undefined : v); setSortOpen(false); }}><span className="pick-two"><b>{l}</b><span className="muted small">{hint}</span></span>{sort === v ? <Icon name="check" size={18} /> : null}</button></li>
          ))}
        </ul>
      </Sheet>

      {res.loading ? (
        <div className="results-loading" role="status"><span className="roll" aria-hidden="true"><Mark size={40} /></span><p>Finding centres{near ? ' near you' : at ? ` near ${at.name}` : need.area ? ` near ${need.area}` : ''}…</p></div>
      ) : res.error ? <ErrorPage error={res.error} onRetry={res.reload} />
        : res.data?.centres.length ? (
          <>
            <ul className="centres">
              {res.data.centres.filter((c) => c.providerId !== t?.centre?.providerId || t.state === 'to_book').map((c) => (
                centreOnly ? <CentreCard key={c.providerId} c={c} scan={null} href={`/centres/${c.providerId}`} infoHref={`/centres/${c.providerId}`} /> : <CentreCard key={c.providerId} c={c} scan={{ scanType: type!, bodyParts: chosen, contrast }}
                  href={`/book/${c.providerId}?${carry(params, carryNeed)}`} infoHref={`/centres/${c.providerId}?${carry(params, carryNeed)}`}
                  mine={yours.saved.has(c.providerId) ? 'Saved' : undefined}
                  compare={t ? undefined : { on: cmp.ids.includes(c.providerId), toggle: () => cmp.toggle(c.providerId) }} />
              ))}
            </ul>
          </>
        ) : (
          <EmptyState icon="search" title="No centre matches all of this" body={activeFilters || need.area ? 'Try a wider area or fewer filters.' : 'Try fewer body parts in one visit, or ask us and we will find one.'}
            action={activeFilters || need.area ? <Button variant="secondary" onClick={() => { const n = new URLSearchParams(params); for (const k of ['area', 'location', 'price', 'rating', 'open', 'instant']) n.delete(k); setParams(n, { replace: true }); }}>Clear filters</Button> : <ButtonLink to="/help" variant="secondary">Get help</ButtonLink>} />
        )}

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" footer={<Button variant="primary" full onClick={() => setFiltersOpen(false)}>Show {res.data?.total ?? ''} centres</Button>}>
        {filters}
      </Sheet>
    </div>
  );
}

/** A ResQ doctor can call and, if right, issue the request needed for a scan. Free. */
export function ConsultHint({ compact }: { compact?: boolean }) {
  return (
    <section className={`ref-hint consult-hint${compact ? ' compact' : ''}`}>
      <Icon name="chat" size={22} />
      <div className="ch-text"><b>No request letter from a doctor?</b><p>A ResQ doctor can call you, free, and give you the request you need if it's right for you.</p></div>
      <ButtonLink to="/consult" variant="secondary" size="sm" className="ch-act">Request a call</ButtonLink>
    </section>
  );
}

function CentreCard({ c, scan, href, infoHref, mine, compare }: { c: Centre; scan: { scanType: string; bodyParts: string[]; contrast?: ContrastChoice } | null; href: string; infoHref: string; mine?: string; compare?: { on: boolean; toggle: () => void } }) {
  const m = scan ? matchVisit(c, scan) : null;
  const withC = scan && scan.contrast === 'Not Specified' && m ? matchVisit(c, { ...scan, contrast: 'With Contrast' }) : null;
  const extra = withC && m && withC.total > m.total ? withC.total - m.total : 0;
  const from = !scan ? Math.min(...c.services.map((s) => s.price)) : null;
  return (
    <li className="ccard lift rise">
      <Link to={infoHref} className="ccard-media" aria-hidden="true" tabIndex={-1}>
        <img className="photo" src={centrePhoto(c)} alt="" loading="lazy" />
        {c.images?.logo ? <span className="ccard-logo"><img src={img(c.images.logo)} alt="" loading="lazy" /></span> : null}
        {c.instantBooking ? <span className="ccard-instant"><Icon name="bolt" size={14} />Instant booking</span> : null}
      </Link>
      <div className="ccard-body">
        <div className="ccard-top">
          <div className="ccard-name">
            <h3><Link to={infoHref}>{c.name}</Link></h3>
            <p className="muted"><Icon name="pin" size={14} />{c.address.area}{c.distanceKm != null ? ` · ${c.distanceKm.toFixed(1)} km` : ''}</p>
            <p className="ccard-rate">{c.rating ? <><Icon name="star" size={14} />{c.rating.average.toFixed(1)} ({c.rating.count} reviews)</> : 'New on ResQ'}</p>
          </div>
          <div className="ccard-price"><b className="tnum">{m ? ngn(m.total) : from ? `From ${ngn(from)}` : ''}</b><small>{m ? '+ fee' : ''}</small></div>
        </div>
        <div className="ccard-tags">
          {c.nextSlot ? <span className="ccard-next"><Icon name="clock" size={14} />Next: {slotLabel(c.nextSlot)}</span> : <span className="ccard-next muted">No free times in two weeks</span>}
          {mine ? <Chip tone="progress" size="sm">{mine}</Chip> : null}
        </div>
        {extra ? <p className="muted small">If contrast is needed: +{ngn(extra)}</p> : null}
        <div className="ccard-acts">
          {scan ? <ButtonLink to={href} variant="primary" size="sm">Book</ButtonLink> : null}
          {!scan ? <ButtonLink to={infoHref} variant="secondary" size="sm">See the centre</ButtonLink> : null}
          {compare ? <label className="toggle cmp-toggle"><input type="checkbox" checked={compare.on} onChange={compare.toggle} aria-label={`Compare ${c.name}`} /><span>Compare</span></label> : null}
        </div>
      </div>
    </li>
  );
}

/* ───────────────────────────── Centre page ───────────────────────────── */

const SECTIONS = [['about', 'About'], ['services', 'Services'], ['info', 'Practice information'], ['contact', 'Contact'], ['reviews', 'Reviews']] as const;

export function CentrePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const centre = useCentre(id);
  const catalog = useCatalog().data;
  const policy = usePolicy().data;
  useEffect(() => { if (id) track('centre_opened'); }, [id]);
  if (centre.loading) return <LoadingPage />;
  if (centre.error || !centre.data) return <ErrorPage error={centre.error} onRetry={centre.reload} />;
  const c = centre.data;
  const need = readNeed(params);
  const m = need.type && need.parts.length ? matchVisit(c, { scanType: need.type, bodyParts: need.parts, contrast: need.contrast }) : null;
  const open = openNow(c.hours);
  const fee = (n: number) => (policy ? transactionFee(n, policy) : 0);
  const bookHref = (extra: Record<string, string | undefined> = {}) => `/book/${c.providerId}?${carry(params, extra)}`;
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.name, c.address.street, c.address.area, 'Lagos'].filter(Boolean).join(', '))}`;

  return (
    <div className="page centre-pg">
      <Back to={need.type ? `/find?${carry(params)}` : '/find'} label="Centres" />

      <header className="cover rise">
        <span className="cover-ph"><img className="cover-img photo" src={centrePhoto(c)} alt="" /></span>
        <div className="cover-in">
          <Watermark size={220} className="cover-wm" />
          {c.images?.logo ? <span className="cover-logo"><img src={img(c.images.logo)} alt={`${c.name} logo`} /></span> : null}
          <h1 className="display page-title" tabIndex={-1}>{c.name}</h1>
          <p className="cover-meta"><Icon name="pin" size={15} />{[c.address.street, c.address.area].filter(Boolean).join(', ')}{c.rating ? <span className="nowrap"> · <Icon name="star" size={15} />{c.rating.average.toFixed(1)} from {c.rating.count} reviews</span> : null}</p>
          <div className="ccard-tags">
            {c.instantBooking ? <Chip tone="done" size="sm">Instant booking</Chip> : <Chip tone="neutral" size="sm">Confirms within {c.confirmWithinHours ?? 24} h</Chip>}
            <Chip tone={open ? 'done' : 'neutral'} size="sm">{open ? 'Open now' : 'Closed now'}</Chip>
            {c.minAge ? <Chip tone="neutral" size="sm">Ages {c.minAge} and over</Chip> : null}
          </div>
          <SaveCentre id={c.providerId} name={c.name} />
        </div>
      </header>

      <nav className="sec-tabs scroll" aria-label="On this page">{SECTIONS.map(([k, l]) => <a key={k} href={`#c-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`c-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{l}</a>)}</nav>

      <div className="centre-grid">
        <div className="stack centre-main">
          {c.images?.gallery.length ? <Gallery photos={c.images.gallery} name={c.name} /> : null}

          <section id="c-about" className="card pad stack-sm" aria-labelledby="ab-h">
            <h2 id="ab-h" className="h3">About</h2>
            <p>{c.about || `${c.name} is a diagnostic centre in ${c.address.area}.`}</p>
          </section>

          <Services c={c} contrastTypes={catalog?.contrastTypes ?? ['CT Scan', 'MRI Scan']} bookHref={bookHref} />

          <section id="c-info" className="card pad stack" aria-labelledby="pi-h">
            <h2 id="pi-h" className="h3">Practice information</h2>
            <div className="info-grid">
              <div className="stack-sm"><h3 className="h4">Opening hours</h3><dl className="hours">{hoursSummary(c.hours).map((h) => <div key={h.days}><dt>{h.days}</dt><dd>{h.time}</dd></div>)}</dl></div>
              {c.preparation?.length || c.bring?.length ? <div className="stack-sm"><h3 className="h4">Before you go</h3><ul className="ticks">{[...(c.preparation ?? []), ...(c.bring ?? []).map((x) => `Bring ${x.charAt(0).toLowerCase()}${x.slice(1)}`)].map((x) => <li key={x}><Icon name="check" size={16} />{x}</li>)}</ul></div> : null}
              {c.facilities?.length ? <div className="stack-sm"><h3 className="h4">At the centre</h3><ul className="ticks">{c.facilities.map((x) => <li key={x}><Icon name="check" size={16} />{x}</li>)}</ul></div> : null}
              {c.atCentreCharges?.length ? <div className="stack-sm"><h3 className="h4">Paid at the centre</h3><ul className="ticks">{c.atCentreCharges.map((x) => <li key={x.name}><Icon name="info" size={16} />{x.name}: {ngn(x.amount)}{x.note ? ` (${x.note.charAt(0).toLowerCase()}${x.note.slice(1)})` : ''}</li>)}</ul></div> : null}
              {c.closures?.length ? <div className="stack-sm"><h3 className="h4">Closed on</h3><p className="muted">{c.closures.map((x) => `${longDay(x.date)} (${x.reason})`).join(', ')}</p></div> : null}
              {c.bookingPolicy ? <div className="stack-sm"><h3 className="h4">Booking policy</h3><p className="muted">{c.bookingPolicy}</p></div> : null}
              {c.accreditations?.length ? <div className="stack-sm"><h3 className="h4">Accreditations</h3><ul className="ticks">{c.accreditations.map((a) => <li key={a.name}><Icon name="shield" size={16} />{a.name}{a.issuer ? `, ${a.issuer}` : ''}{a.year ? ` (${a.year})` : ''}</li>)}</ul></div> : null}
            </div>
          </section>

          <section id="c-contact" className="card pad stack-sm" aria-labelledby="ct-h">
            <h2 id="ct-h" className="h3">Contact</h2>
            <ul className="contact-list">
              <li><Icon name="pin" size={18} /><span>{[c.address.street, c.address.area, c.address.state].filter(Boolean).join(', ')}</span><a href={mapsHref} target="_blank" rel="noreferrer" className="sec-link">Directions</a></li>
              {c.phone ? <li><Icon name="phone" size={18} /><span className="tnum">{c.phone}</span><a href={`tel:${c.phone}`} className="sec-link">Call</a></li> : null}
              {c.email ? <li><Icon name="mail" size={18} /><span>{c.email}</span><a href={`mailto:${c.email}`} className="sec-link">Email</a></li> : null}
              {c.social?.website ? <li><Icon name="share" size={18} /><span>Website</span><a href={c.social.website} target="_blank" rel="noreferrer" className="sec-link">Open</a></li> : null}
              {c.social?.instagram ? <li><Icon name="camera" size={18} /><span>Instagram</span><a href={c.social.instagram} target="_blank" rel="noreferrer" className="sec-link">Open</a></li> : null}
            </ul>
            {!c.phone && !c.email ? <p className="muted small">Questions about a booking? Message ResQ from the booking, and we'll speak to the centre.</p> : null}
          </section>

          <Reviews c={c} onChange={(r) => setData(`centre:${c.providerId}`, { ...c, reviews: c.reviews?.map((x) => (x.id === r.id ? r : x)) })} />
        </div>

        <aside className="centre-side">
          <section className="card pad stack book-box" aria-labelledby="bk-h">
            <h2 id="bk-h" className="h3">{m ? visitTitle({ scanType: need.type!, bodyParts: need.parts, contrast: need.contrast === 'Not Specified' ? null : need.contrast }) : 'Book here'}</h2>
            {m ? (
              <>
                <PriceLines lines={m.lines.map((l) => ({ name: l.service.name, price: l.service.price }))} money={{ serviceTotal: m.total, transactionFee: fee(m.total), discount: 0, amountDue: m.total + fee(m.total) }} compact />
              </>
            ) : need.type && need.parts.length ? <p className="muted">{c.name} can't do all of this in one visit. <Link to={`/find?${carry(params)}`}>See other centres</Link></p>
              : <p className="muted">Choose a service below to see free times.</p>}
            {m ? <SoonTimes centreId={c.providerId} serviceIds={[...new Set(m.lines.map((l) => l.service.serviceId))]} href={(slot) => bookHref({ slot })} /> : null}
            {m ? <ButtonLink to={bookHref()} variant="primary" size="lg">{c.soon?.some((d) => d.times.length) ? 'See all times' : 'Choose a time'}</ButtonLink> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Gallery({ photos, name }: { photos: string[]; name: string }) {
  const [at, setAt] = useState(0);
  const go = (i: number) => {
    const n = (i + photos.length) % photos.length;
    setAt(n);
    document.getElementById(`g-${n}`)?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  };
  return (
    <section className="gallery" aria-label={`Photos of ${name}`} onKeyDown={(e) => { if (e.key === 'ArrowRight') go(at + 1); if (e.key === 'ArrowLeft') go(at - 1); }}>
      <div className="gallery-track" tabIndex={0} aria-label="Photos, use the arrow keys">
        {photos.map((p, i) => <img key={p} id={`g-${i}`} src={img(p)} alt={`${name}, photo ${i + 1} of ${photos.length}`} loading="lazy" />)}
      </div>
      {photos.length > 1 ? (
        <div className="gallery-nav">
          <button type="button" aria-label="Previous photo" onClick={() => go(at - 1)}><Icon name="chevronLeft" size={18} /></button>
          <span className="small tnum">{at + 1} / {photos.length}</span>
          <button type="button" aria-label="Next photo" onClick={() => go(at + 1)}><Icon name="chevronRight" size={18} /></button>
        </div>
      ) : null}
    </section>
  );
}

function Services({ c, contrastTypes, bookHref }: { c: Centre; contrastTypes: string[]; bookHref: (x: Record<string, string | undefined>) => string }) {
  const groups = useMemo(() => c.services.reduce<Record<string, CentreService[]>>((acc, s) => { (acc[s.scanType] ??= []).push(s); return acc; }, {}), [c.services]);
  const types = Object.keys(groups);
  const [tab, setTab] = useState(types[0] ?? '');
  const [find, setFind] = useState('');
  const shown = (groups[tab] ?? []).filter((s) => !find || `${s.name} ${s.code ?? ''}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <section id="c-services" className="card pad stack" aria-labelledby="sv-h">
      <h2 id="sv-h" className="h3">Services and prices</h2>
      <div className="svc-tabs scroll" role="tablist" aria-label="Kind of service">
        {types.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tpill${tab === t ? ' on' : ''}`} onClick={() => { setTab(t); }}>{shortScan(t)} <span className="muted">{groups[t]!.length}</span></button>)}
      </div>
      {(groups[tab]?.length ?? 0) > 6 ? <input className="svc-find" type="search" placeholder="Find a service or code" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a service or code" /> : null}
      <div role="tabpanel" aria-label={shortScan(tab)}><ul className="svc-rows">
        {shown.map((s) => {
          const contrast = contrastTypes.includes(s.scanType) ? contrastParam(s.contrast ?? undefined) : undefined;
          return (
            <li key={s.serviceId} className="svc-row">
              <div className="svc-head">
                <span className="svc-name">
                  <span>{s.name}</span>
                  {s.code ? <small className="muted">Code {s.code}</small> : null}
                  {s.includes?.length ? <small className="muted svc-inc">Includes {s.includes.join(', ')}</small> : null}
                </span>
                <span className="svc-price tnum">{ngn(s.price)}</span>
                <ButtonLink to={bookHref({ type: s.scanType, parts: s.bodyPart ?? undefined, contrast })} variant="secondary" size="sm">Book</ButtonLink>
              </div>
            </li>
          );
        })}
      </ul></div>
    </section>
  );
}

function Reviews({ c, onChange }: { c: Centre; onChange: (r: Review) => void }) {
  const { state } = useSession();
  const toast = useToast();
  const [sort, setSort] = useState<'new' | 'high' | 'low' | 'helpful'>('new');
  const [reporting, setReporting] = useState<Review | null>(null);
  const [reason, setReason] = useState<'not_true' | 'rude' | 'private_details' | 'not_a_visit' | 'other'>('not_true');
  const sendReport = async () => {
    if (!reporting) return;
    if (state.status !== 'signed-in') { setReporting(null); toast({ tone: 'neutral', title: 'Log in to report a review' }); return; }
    try { await api('POST /centres/:id/reviews/:reviewId/report', { params: { id: c.providerId, reviewId: reporting.id }, body: { reason } }); toast({ tone: 'done', title: 'Thanks for telling us', body: 'ResQ will check it and take it down if it breaks the rules.' }); }
    catch (e) { toast({ tone: 'danger', title: describeProblem(e).title, body: describeProblem(e).detail }); }
    setReporting(null);
  };
  const list = [...(c.reviews ?? [])].sort((a, b) => (sort === 'new' ? b.at.localeCompare(a.at) : sort === 'high' ? b.rating - a.rating : sort === 'low' ? a.rating - b.rating : b.helpful - a.helpful));
  const total = Object.values(c.ratingBreakdown ?? {}).reduce((n, x) => n + x, 0);
  const helpful = async (r: Review) => {
    if (state.status !== 'signed-in') { toast({ tone: 'neutral', title: 'Log in to mark reviews as helpful' }); return; }
    try { onChange((await api('POST /centres/:id/reviews/:reviewId/helpful', { params: { id: c.providerId, reviewId: r.id } })).review); }
    catch (e) { toast({ tone: 'danger', title: describeProblem(e).title }); }
  };
  return (
    <section id="c-reviews" className="card pad stack" aria-labelledby="rv-h">
      <h2 id="rv-h" className="h3">Ratings and reviews</h2>
      {c.rating && c.ratingBreakdown ? (
        <div className="rv-sum">
          <div className="rv-avg"><b className="display">{c.rating.average.toFixed(1)}</b><span aria-label={`${c.rating.average.toFixed(1)} out of 5`}>{'★★★★★'.slice(0, Math.round(c.rating.average))}<span className="rv-dim">{'★★★★★'.slice(Math.round(c.rating.average))}</span></span><small className="muted">{c.rating.count} reviews</small></div>
          <ul className="rv-bars">
            {(['5', '4', '3', '2', '1'] as const).map((k) => {
              const n = c.ratingBreakdown![k];
              return <li key={k}><span>{k} ★</span><span className="rv-bar"><i style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></span><span className="tnum muted">{n}</span></li>;
            })}
          </ul>
        </div>
      ) : !list.length ? <p className="muted">No reviews yet. People who visit through ResQ can review it after their visit.</p> : null}
      {list.length ? (
        <>
          <label className="fsel fsel-sort"><span>Sort</span><select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="new">Newest</option><option value="high">Highest rated</option><option value="low">Lowest rated</option><option value="helpful">Most helpful</option></select></label>
          <ul className="rv-list">
            {list.map((r) => (
              <li key={r.id}>
                <div className="rv-top"><b>{r.author}{r.mine ? <span className="muted"> · your review</span> : null}</b><span className="rv-stars" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}<span className="rv-dim">{'★'.repeat(5 - r.rating)}</span></span><span className="muted small">{formatDate(r.at)}</span></div>
                <p>{r.text}</p>
                <div className="rv-acts">
                  <button type="button" className={`rv-help${r.helpfulByMe ? ' on' : ''}`} aria-pressed={!!r.helpfulByMe} onClick={() => void helpful(r)}><Icon name="check" size={14} />Helpful{r.helpful ? ` (${r.helpful})` : ''}</button>
                  {!r.mine ? <button type="button" className="link-btn small" onClick={() => setReporting(r)}>Report</button> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Sheet open={!!reporting} onClose={() => setReporting(null)} title="Report this review">
        <div className="stack" role="radiogroup" aria-label="Why">
          {([['not_true', "It isn't true"], ['rude', "It's rude or hateful"], ['private_details', 'It shares private details'], ['not_a_visit', "It isn't about a visit"], ['other', 'Something else']] as const).map(([v, l]) => (
            <label key={v} className="toggle"><input type="radio" name="rvr" checked={reason === v} onChange={() => setReason(v)} /><span>{l}</span></label>
          ))}
          <Button variant="primary" full onClick={() => void sendReport()}>Send report</Button>
        </div>
      </Sheet>
    </section>
  );
}

/** The soonest free times for the chosen visit: the same times the booking page offers (its services, not the centre's first). */
function SoonTimes({ centreId, serviceIds, href }: { centreId: string; serviceIds: string[]; href: (slot: string) => string }) {
  const slots = useSlots(centreId, serviceIds, lagosYmd(), 7);
  const days = (slots.data ?? []).filter((d) => d.times.length).slice(0, 2);
  if (!days.length) return null;
  return (
    <div className="stack-sm">
      <h3 className="h4">Soonest times</h3>
      {days.map((d) => (
        <div key={d.date} className="soon">
          <span className="muted small">{slotLabel({ date: d.date, time: '' }).replace(/,\s*$/, '')}</span>
          <div className="soon-times">{d.times.slice(0, 4).map((tm) => <Link key={tm} className="time" to={href(`${d.date}|${tm}`)}>{tm}</Link>)}</div>
        </div>
      ))}
    </div>
  );
}

