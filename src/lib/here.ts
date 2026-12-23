// "Use my location": the device's location when the person allows it, rounded to about 100 m. When it's off,
// blocked or slow, an approximate location from the connection (the city, from /api/geo) stands in, marked as
// approximate (D152). Kept on this tab only and sent only to rank centres by distance. Never stored on the server.
import { isMock } from './env';

const KEY = 'resq_here';

export type Here = { lat: number; lng: number; approx?: boolean; name?: string };

export function savedHere(): Here | null {
  try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Here | null; return v && Number.isFinite(v.lat) && Number.isFinite(v.lng) ? v : null; } catch { return null; }
}
function keep(h: Here): Here { try { sessionStorage.setItem(KEY, JSON.stringify(h)); } catch { /* private mode */ } return h; }

/** The city this connection comes from, about 1 km, with no prompt. Null when unknown. */
export async function approxHere(): Promise<Here | null> {
  try {
    if (isMock) return keep({ lat: 6.601, lng: 3.351, approx: true, name: 'Ikeja, Lagos' });
    const r = await fetch('/api/geo', { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) return null;
    const g = (await r.json()) as { lat?: number | null; lng?: number | null; city?: string | null; region?: string | null };
    if (typeof g.lat !== 'number' || typeof g.lng !== 'number') return null;
    const name = [g.city, g.region].filter(Boolean).join(', ');
    return keep({ lat: Math.round(g.lat * 100) / 100, lng: Math.round(g.lng * 100) / 100, approx: true, name: name || undefined });
  } catch { return null; }
}

function device(): Promise<Here> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) { reject(new Error('none')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(keep({ lat: Math.round(p.coords.latitude * 1000) / 1000, lng: Math.round(p.coords.longitude * 1000) / 1000 })),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'denied' : 'failed')),
      { enableHighAccuracy: false, timeout: 8_000, maximumAge: 10 * 60_000 },
    );
  });
}

/** Resolves with the location (the device's, else approximate), or rejects with a sentence to show. */
export async function askHere(): Promise<Here> {
  try { return await device(); } catch { /* fall back below */ }
  const approx = await approxHere();
  if (approx) return approx;
  throw new Error("We couldn't find your location. Search for an area instead.");
}
