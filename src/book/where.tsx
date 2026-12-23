// "Near": where to search, anywhere (D144). Your current location, a saved place, or any city, area or address found
// with place search (GET /places, which the server answers from Google Places, so no key is in the browser).
// Nothing is limited to one city.
import { useEffect, useId, useRef, useState } from 'react';
import type { PlaceHit } from '../contract/portal';
import { api } from '../api/client';
import { useSession } from '../session/session';
import { approxHere, askHere, savedHere, type Here } from '../lib/here';
import { Icon } from '../ui/Icon';
import { Sheet, Spinner } from '../ui/components';
import type { NearPlace } from './params';
import './finder.css';

/** What "Near" says now. `here` is the device's location (its coordinates stay on this tab only). */
export type Where = { kind: 'any' } | { kind: 'here'; name: string; approx?: boolean } | { kind: 'at'; place: NearPlace } | { kind: 'area'; name: string };

export const whereLabel = (w: Where) => (w.kind === 'any' ? 'Anywhere' : w.kind === 'here' ? (w.approx ? (w.name ? `Around ${w.name}` : 'Around you') : `Current location${w.name ? ` · ${w.name}` : ''}`) : w.kind === 'at' ? w.place.name : w.name);

/** Search places as you type. Calls onPick with the chosen place. */
export function PlaceSearch({ onPick, label = 'Search a city, area or address', autoFocus }: { onPick: (p: PlaceHit) => void; label?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const id = useId();
  const seq = useRef(0);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits(null); setBusy(false); return; }
    const n = ++seq.current;
    setBusy(true);
    const timer = window.setTimeout(async () => {
      const here = savedHere();
      try {
        const r = await api('GET /places', { query: { q: t, ...(here ? { lat: here.lat, lng: here.lng } : {}) } });
        if (n === seq.current) { setHits(r.places); setErr(''); }
      } catch { if (n === seq.current) setErr("Place search isn't working right now. Try again in a moment."); }
      finally { if (n === seq.current) setBusy(false); }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [q]);
  return (
    <div className="place-search">
      <div className="search sheet-search">
        <Icon name="search" size={18} className="search-ic" />
        <input id={id} type="search" aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" autoFocus={autoFocus} />
        {busy ? <Spinner size={16} label="Searching" /> : null}
      </div>
      {err ? <p className="field-err" role="alert">{err}</p> : null}
      {hits ? (
        hits.length ? (
          <ul className="pick-list" role="listbox" aria-label="Places">
            {hits.map((p) => (
              <li key={p.id}><button type="button" role="option" aria-selected={false} onClick={() => onPick(p)}>
                <span className="place-row"><Icon name="pin" size={18} /><span className="pick-row"><b>{p.name}</b><span>{p.detail}</span></span></span>
              </button></li>
            ))}
          </ul>
        ) : <p className="muted pick-empty">No place called “{q.trim()}”. Try a nearby town or area.</p>
      ) : null}
    </div>
  );
}

/** The sheet behind "Near": current location, anywhere, your saved places, or search. */
export function WhereSheet({ open, onClose, value, onChange }: { open: boolean; onClose: () => void; value: Where; onChange: (w: Where) => void }) {
  const { account } = useSession();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const useHere = async () => {
    setBusy(true); setErr('');
    try { onChange(await hereWhere(await askHere())); onClose(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const saved = (account?.places ?? []).filter((p) => p.lat != null && p.lng != null);
  return (
    <Sheet open={open} onClose={onClose} title="Near">
      <div className="stack-sm where">
        <ul className="pick-list" role="listbox" aria-label="Where">
          <li><button type="button" role="option" aria-selected={value.kind === 'here'} className={value.kind === 'here' ? 'on' : ''} onClick={() => void useHere()}>
            <span className="place-row"><Icon name="pin" size={18} /><span className="pick-row"><b>Use my current location</b><span>{value.kind === 'here' && value.approx ? 'Approximate, from your connection. Allow location for a closer match.' : 'Centres sorted by distance from you'}</span></span></span>{busy ? <Spinner size={16} /> : value.kind === 'here' ? <Icon name="check" size={18} /> : null}
          </button></li>
          <li><button type="button" role="option" aria-selected={value.kind === 'any'} className={value.kind === 'any' ? 'on' : ''} onClick={() => { onChange({ kind: 'any' }); onClose(); }}>
            <span className="place-row"><Icon name="route" size={18} /><span className="pick-row"><b>Anywhere</b><span>Every centre that can do it</span></span></span>{value.kind === 'any' ? <Icon name="check" size={18} /> : null}
          </button></li>
          {saved.map((p) => {
            const on = value.kind === 'at' && value.place.name === `${p.label} (${p.area})`;
            return (
              <li key={p.id}><button type="button" role="option" aria-selected={on} className={on ? 'on' : ''} onClick={() => { onChange({ kind: 'at', place: { name: `${p.label} (${p.area})`, lat: p.lat!, lng: p.lng! } }); onClose(); }}>
                <span className="place-row"><Icon name="home" size={18} /><span className="pick-row"><b>Near {p.label}</b><span>{p.area}</span></span></span>{on ? <Icon name="check" size={18} /> : null}
              </button></li>
            );
          })}
        </ul>
        {err ? <p className="field-err" role="alert">{err}</p> : null}
        <PlaceSearch onPick={(p) => { onChange({ kind: 'at', place: { name: p.detail ? `${p.name}, ${p.detail.split(',')[0]}` : p.name, lat: p.lat, lng: p.lng } }); onClose(); }} />
      </div>
    </Sheet>
  );
}

/** "Near" for a found location: named by place search, or by the connection's city when approximate. */
export async function hereWhere(h: Here): Promise<Where> {
  return h.approx ? { kind: 'here', name: h.name ?? (await nameFor(h)), approx: true } : { kind: 'here', name: await nameFor(h) };
}

/** A short name for a location ("Ikeja, Lagos"), or nothing. */
export async function nameFor(here: { lat: number; lng: number }): Promise<string> {
  try { const r = await api('GET /places/reverse', { query: { lat: here.lat, lng: here.lng } }); return r.place ? `${r.place.name}${r.place.detail ? `, ${r.place.detail.split(',')[0]}` : ''}` : ''; }
  catch { return ''; }
}

/**
 * The default for "Near": your current location when you've already allowed it (no prompt), else your home area,
 * else anywhere. Runs once, and never replaces a choice the person has made meanwhile.
 */
export function useDefaultWhere(initial: Where, setWhere: (f: (w: Where) => Where) => void) {
  const { account } = useSession();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || initial.kind !== 'any') return;
    done.current = true;
    let live = true;
    (async () => {
      try {
        const perm = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
        if (perm?.state === 'granted') { const h = await askHere(); const name = await nameFor(h); if (live) setWhere((w) => (w.kind === 'any' ? { kind: 'here', name } : w)); return; }
      } catch { /* no permissions API */ }
      const area = account?.address?.area;
      if (!area) {
        // No device location and no home area: the connection's city, approximate, with no prompt (D152).
        const h = await approxHere();
        if (h && live) { const w = await hereWhere(h); setWhere((x) => (x.kind === 'any' ? w : x)); }
        return;
      }
      try {
        const r = await api('GET /places', { query: { q: area } });
        const p = r.places[0];
        if (p && live) setWhere((w) => (w.kind === 'any' ? { kind: 'at', place: { name: `${p.name}, ${p.detail.split(',')[0]}`, lat: p.lat, lng: p.lng } } : w));
      } catch { /* stay on anywhere */ }
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
