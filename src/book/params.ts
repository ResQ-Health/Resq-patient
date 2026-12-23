// What someone is looking for, read from the address so every page (and every link from the website) agrees.
import type { Booking, Contrast } from '../contract/portal';

export const splitList = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

/** The website's finder words (service and body) mapped to the catalogue (resq-website src/HomeHero.tsx). */
const WEB_SERVICE: Record<string, string> = {
  mri: 'MRI Scan', 'ct scan': 'CT Scan', 'ct-scan': 'CT Scan', ultrasound: 'Ultrasound', 'x-ray': 'X-Ray', xray: 'X-Ray',
  'lab test': 'Lab test', 'lab-tests': 'Lab test', 'health screening': 'Health screening', 'health-screenings': 'Health screening', mammogram: 'Mammogram',
};
const WEB_BODY: Record<string, string> = { head: 'Head and brain', 'brain / head': 'Head and brain', brain: 'Head and brain', 'lower back': 'Spine' };

export type ContrastChoice = Contrast | 'Not Specified';
const C_IN: Record<string, ContrastChoice> = { with: 'With Contrast', without: 'Without Contrast', unsure: 'Not Specified' };
export const contrastParam = (c: ContrastChoice | null | undefined) => (c === 'With Contrast' ? 'with' : c === 'Without Contrast' ? 'without' : c === 'Not Specified' ? 'unsure' : undefined);

/** A place to search near (D144): any place found with place search, or a saved place. In the address as at=lat,lng&atn=name. */
export interface NearPlace { name: string; lat: number; lng: number }
export interface Need { type?: string; parts: string[]; contrast?: ContrastChoice; area?: string; at?: NearPlace }

export function readAt(p: URLSearchParams): NearPlace | undefined {
  const [lat, lng] = (p.get('at') ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && p.get('at') ? { lat: lat!, lng: lng!, name: p.get('atn') ?? 'the place you chose' } : undefined;
}

/** The visit in the address: ?type=&parts=&contrast= (portal), or ?service=&body=&location= (website), or a booking's. */
export function readNeed(p: URLSearchParams, booking?: Booking | null): Need {
  if (booking) return { type: booking.scan.scanType, parts: booking.scan.bodyParts, contrast: booking.scan.contrast, area: p.get('area') ?? undefined, at: readAt(p) };
  const svc = p.get('service')?.trim().toLowerCase();
  const type = p.get('type') ?? (svc ? WEB_SERVICE[svc] : undefined);
  const body = p.get('body')?.trim();
  const parts = p.get('parts') ? splitList(p.get('parts')) : body ? [WEB_BODY[body.toLowerCase()] ?? body] : [];
  const loc = p.get('area') ?? p.get('location')?.trim();
  const area = loc && !/^(all|my current location|lagos)$/i.test(loc) ? loc : undefined;
  return { type: type ?? undefined, parts, contrast: C_IN[p.get('contrast') ?? ''], area, at: readAt(p) };
}

/** Search params a booking flow carries from page to page. */
export function carry(p: URLSearchParams, extra: Record<string, string | undefined> = {}): string {
  const n = readNeed(p);
  const out = new URLSearchParams();
  if (n.type) out.set('type', n.type);
  if (n.parts.length) out.set('parts', n.parts.join(','));
  const c = contrastParam(n.contrast);
  if (c) out.set('contrast', c);
  for (const k of ['for', 'from', 'letter', 'at', 'atn', 'near', 'rf']) { const v = p.get(k); if (v) out.set(k, v); }
  for (const [k, v] of Object.entries(extra)) { if (v) out.set(k, v); else out.delete(k); }
  return out.toString();
}

export const PRICE_RANGES: { value: string; label: string; min?: number; max?: number }[] = [
  { value: '', label: 'Any price' },
  { value: 'u20', label: 'Under ₦20,000', max: 20000 },
  { value: '20-50', label: '₦20,000 to ₦50,000', min: 20000, max: 50000 },
  { value: '50-100', label: '₦50,000 to ₦100,000', min: 50000, max: 100000 },
  { value: 'o100', label: 'Above ₦100,000', min: 100000 },
];
