// Phase 5 on the marketplace: saved centres and the ones you've used, comparing centres side by side,
// and reading a request letter from a photo (a suggestion you confirm; it never books by itself).
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { LetterReading } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useBookings, useCentres } from '../data/queries';
import { matchVisit, slotLabel, visitTitle } from '../domain/booking';
import { useSession } from '../session/session';
import { Back, ErrorPage, LoadingPage, ngn } from '../pages/common';
import { Banner, Button, ButtonLink, Chip } from '../ui/components';
import { Icon } from '../ui/Icon';
import { carry, contrastParam, readNeed } from './params';
import { needQuery } from './Finder';

/** Saved centres (yours to keep) and the centres you've been to through ResQ. */
export function useYourCentres(): { saved: Set<string>; visited: Map<string, string> } {
  const { account } = useSession();
  const bookings = useBookings();
  const visited = new Map<string, string>();
  for (const b of bookings.data ?? []) if (b.centre && ['scanned', 'report_ready', 'paid', 'checked_in'].includes(b.state)) visited.set(b.centre.providerId, b.centre.name);
  return { saved: new Set(account?.savedCentres ?? []), visited };
}

export function SaveCentre({ id, name }: { id: string; name: string }) {
  const { account, updateAccount, state } = useSession();
  const [busy, setBusy] = useState(false);
  if (state.status !== 'signed-in' || !account) return null;
  const on = (account.savedCentres ?? []).includes(id);
  const toggle = async () => {
    setBusy(true);
    try { const r = on ? await api('DELETE /auth/me/centres/:providerId', { params: { providerId: id } }) : await api('POST /auth/me/centres/:providerId', { params: { providerId: id } }); updateAccount(r.account); }
    finally { setBusy(false); }
  };
  return <Button variant="secondary" size="sm" icon="heart" loading={busy} onClick={() => void toggle()} aria-pressed={on} aria-label={on ? `Saved: ${name}. Remove from your centres` : `Save ${name} to your centres`}>{on ? 'Saved' : 'Save'}</Button>;
}

/** On the finder: your centres, one tap away. */
export function YourCentresStrip() {
  const { saved, visited } = useYourCentres();
  const { account } = useSession();
  const ids = [...new Set([...saved, ...visited.keys()])];
  const res = useCentres(ids.length ? { ids } : null);
  if (!account || !ids.length) return null;
  const list = res.data?.centres ?? [];
  if (!list.length) return null;
  return (
    <section className="stack-sm" aria-labelledby="yc-h">
      <h2 id="yc-h" className="h3">Your centres</h2>
      <ul className="pop">{list.map((c) => <li key={c.providerId}><Link className="pop-chip" to={`/centres/${c.providerId}`}>{saved.has(c.providerId) ? <Icon name="heart" size={14} /> : <Icon name="clock" size={14} />} {c.name}</Link></li>)}</ul>
    </section>
  );
}

/** "Compare" on a centre card: up to three, kept in the address so Back works. */
export function useCompare() {
  const [params, setParams] = useSearchParams();
  const ids = (params.get('cmp') ?? '').split(',').filter(Boolean);
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].slice(-3);
    const n = new URLSearchParams(params);
    if (next.length) n.set('cmp', next.join(',')); else n.delete('cmp');
    setParams(n, { replace: true });
  };
  return { ids, toggle };
}

/** Compare sits first in the sort bar, which stays at the top as you scroll: nothing floats over the cards (D161). */
export function CompareChip({ ids }: { ids: string[] }) {
  const [params] = useSearchParams();
  if (!ids.length) return null;
  if (ids.length < 2) return <span className="tool-chip cmp-chip is-wait" role="status"><span>Compare</span><span className="tool-n">1</span><span className="muted small">pick one more</span></span>;
  const n = new URLSearchParams(carry(params));
  n.set('ids', ids.join(','));
  return <Link className="tool-chip cmp-chip" to={`/compare?${n.toString()}`} aria-label={`Compare ${ids.length} centres`}><span>Compare</span><span className="tool-n">{ids.length}</span></Link>;
}

export function ComparePage() {
  const [params] = useSearchParams();
  const need = readNeed(params);
  const ids = (params.get('ids') ?? '').split(',').filter(Boolean).slice(0, 3);
  const res = useCentres(ids.length && need.type ? { ids, scanType: need.type, bodyParts: need.parts, contrast: need.contrast && need.contrast !== 'Not Specified' ? need.contrast : undefined } : null);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const list = ids.map((id) => res.data!.centres.find((c) => c.providerId === id)).filter((c): c is NonNullable<typeof c> => !!c);
  const scan = need.type ? { scanType: need.type, bodyParts: need.parts, contrast: need.contrast } : null;
  const rows: [string, (c: (typeof list)[number]) => React.ReactNode][] = [
    ['Price', (c) => { const m = scan ? matchVisit(c, scan) : null; return m ? <b className="tnum">{ngn(m.total)}</b> : '—'; }],
    ['Soonest time', (c) => (c.nextSlot ? slotLabel(c.nextSlot) : 'None in two weeks')],
    ['Booking', (c) => (c.instantBooking ? 'Instant' : `Confirms within ${c.confirmWithinHours ?? 24} h`)],
    ['Rating', (c) => (c.rating ? `${c.rating.average.toFixed(1)} (${c.rating.count})` : 'New on ResQ')],
    ['Distance', (c) => (c.distanceKm != null ? `${c.distanceKm.toFixed(1)} km` : '—')],
    ['Area', (c) => c.address.area],
    ['Results', (c) => { const h = c.services.find((s) => s.scanType === need.type)?.turnaroundHours; return h ? `Usually within ${h} hours` : '—'; }],
    ['Paid at the centre', (c) => (c.atCentreCharges?.length ? c.atCentreCharges.map((x) => `${x.name} ${ngn(x.amount)}`).join(', ') : 'Nothing')],
  ];
  return (
    <div className="page page-mid">
      <Back to={`/search?${needQuery({ ...need })}`} label="Centres" />
      <h1 className="display page-title" tabIndex={-1}>Compare centres</h1>
      {need.type ? <p className="lead">{visitTitle({ scanType: need.type, bodyParts: need.parts, contrast: need.contrast === 'Not Specified' ? null : need.contrast ?? null })}</p> : null}
      <div className="compare-wrap">
        <table className="compare">
          <thead><tr><th scope="col"><span className="visually-hidden">What</span></th>{list.map((c) => <th key={c.providerId} scope="col"><Link to={`/centres/${c.providerId}?${carry(params)}`}>{c.name}</Link></th>)}</tr></thead>
          <tbody>
            {rows.map(([label, f]) => <tr key={label}><th scope="row">{label}</th>{list.map((c) => <td key={c.providerId}>{f(c)}</td>)}</tr>)}
            <tr><th scope="row"><span className="visually-hidden">Book</span></th>{list.map((c) => <td key={c.providerId}><ButtonLink to={`/book/${c.providerId}?${carry(params)}`} variant="primary" size="sm">Book</ButtonLink></td>)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function readFile(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}

/** "Have a request letter? Add a photo": we read what it asks for and you check it before searching. */
export function LetterReader() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [found, setFound] = useState<{ reading: LetterReading; fileId: string; name: string } | null>(null);
  const read = async (f: File) => {
    if (f.size > 10 * 1024 * 1024) { setErr('That file is over 10 MB. Try a photo instead.'); return; }
    setBusy(true); setErr(''); setFound(null);
    try {
      const { fileId } = await api('POST /uploads', { body: { name: f.name, type: f.type, size: f.size, data: await readFile(f) } });
      const r = await api('POST /uploads/:fileId/read', { params: { fileId } });
      setFound({ reading: r.reading, fileId, name: f.name });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const r = found?.reading;
  const go = () => {
    if (!r?.scanType || !found) return;
    const c = r.contrast ? contrastParam(r.contrast) : undefined;
    navigate(`/search?type=${encodeURIComponent(r.scanType)}&parts=${encodeURIComponent(r.bodyParts.join(','))}${c ? `&contrast=${c}` : ''}&letter=${found.fileId}`);
  };
  return (
    <section className="ref-hint letter-reader" aria-labelledby="lr-h">
      <Icon name="camera" size={22} />
      <div className="stack-sm">
        <b id="lr-h">Have a request letter?</b>
        <p>Add a photo and we'll find what it asks for. You check it before anything else happens, and the letter goes with your booking.</p>
        <label className="file-pick">
          <Icon name="camera" size={18} /><span>{busy ? 'Reading your letter…' : found ? found.name : 'Add a photo of the letter'}</span>
          <input type="file" accept="image/*,application/pdf" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
        </label>
        {err ? <p className="field-err" role="alert">{err}</p> : null}
        {r && r.scanType ? (
          <div className="card pad stack-sm">
            <p>It looks like your letter asks for <b>{visitTitle({ scanType: r.scanType, bodyParts: r.bodyParts, contrast: r.contrast === 'Not Specified' ? null : r.contrast })}</b>{r.contrast === 'Not Specified' ? ', and doesn\u2019t say whether contrast is needed' : ''}{r.doctorName ? `, from ${r.doctorName}` : ''}.</p>
            {!r.sure ? <Chip size="sm" tone="attention">Please check this carefully</Chip> : null}
            <div className="ask-acts"><Button variant="primary" size="sm" onClick={go}>Yes, that's right</Button><ButtonLink to="/find" variant="quiet" size="sm">No, I'll choose myself</ButtonLink></div>
          </div>
        ) : r ? <Banner tone="attention" icon="info">We couldn't read what your letter asks for. Choose it below, and add the letter when you book.</Banner> : null}
      </div>
    </section>
  );
}
