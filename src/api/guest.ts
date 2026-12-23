// A guest proves their phone with a code and gets a pass for their bookings (D87, D109). Kept on this phone only.
// A pass ends 30 days after the visit, when the guest logs in (the bookings move to the account), or when they
// remove it from this phone.
import { KEYS, readJson, remove, write } from '../lib/storage';

export interface GuestPass { token: string; phone: string; until: number }
interface Store { passes: Record<string, GuestPass> }

const KEEP_AFTER_VISIT_MS = 30 * 864e5;
let active: string | null = null;

function load(): Store {
  const raw = readJson<Store>(KEYS.guest);
  const passes = raw && typeof raw === 'object' && raw.passes && typeof raw.passes === 'object' ? raw.passes : {};
  // Drop ended passes as they are read.
  const now = Date.now();
  const live = Object.fromEntries(Object.entries(passes).filter(([, p]) => p && typeof p.token === 'string' && p.until > now));
  if (Object.keys(live).length !== Object.keys(passes).length) save({ passes: live });
  return { passes: live };
}
function save(s: Store) {
  if (Object.keys(s.passes).length) write(KEYS.guest, JSON.stringify(s));
  else remove(KEYS.guest);
}

/** Passes on this phone, by booking id. */
export function guestTokens(): Record<string, GuestPass> {
  return load().passes;
}
export const hasGuestPasses = () => Object.keys(guestTokens()).length > 0;

/** Keeps a pass for a booking. `visitAt` is the visit time; the pass ends 30 days after it. */
export function rememberGuest(bookingId: string, token: string, phone: string, visitAt: number | null): void {
  const s = load();
  s.passes[bookingId] = { token, phone, until: (visitAt ?? Date.now()) + KEEP_AFTER_VISIT_MS };
  save(s);
  active = token;
}
export function forgetGuest(bookingId: string): void {
  const s = load();
  const gone = s.passes[bookingId]?.token;
  delete s.passes[bookingId];
  save(s);
  if (gone && active === gone) active = null;
}
export function forgetAllGuests(): void {
  remove(KEYS.guest);
  active = null;
}
export function guestPass(bookingId: string): GuestPass | null {
  return guestTokens()[bookingId] ?? null;
}
/** The token sent with requests: the one just used, or the newest on this phone. */
export function currentGuestToken(): string | null {
  if (active) return active;
  const list = Object.values(guestTokens()).sort((a, b) => b.until - a.until);
  return list[0]?.token ?? null;
}
export function setActiveGuest(token: string | null): void {
  active = token;
}
export const maskPhone = (p: string) => p.replace(/^(\+\d{3})(\d{3})\d+(\d{4})$/, '$1 $2 *** $3');

/** What the sign-up page prefills for a guest (D125), read from the server by reference. */
export interface SignupPrefill { phone: string; firstName?: string; lastName?: string; email?: string }
