// Analytics and error reports (definition of done: items 18 and 19). Analytics waits for the cookie yes; error
// reports are essential and carry no personal or health data. Neither ever includes scan types, body parts, names,
// phone numbers, emails, booking details or query strings: only the step, the page's route pattern and counts.
import { cookieChoice } from './consent';
import { env } from './env';

/** The steps the charter measures: time to find, completion, acceptance, payment, visits, results, refunds. */
export type EventName =
  | 'search_started' | 'results_shown' | 'centre_opened' | 'booking_started' | 'booking_submitted'
  | 'payment_started' | 'payment_succeeded' | 'payment_failed' | 'results_opened' | 'cancel_confirmed'
  | 'problem_reported' | 'callback_requested' | 'account_created' | 'referral_opened';

type Props = { count?: number; ms?: number; instant?: boolean; guest?: boolean; via?: 'finder' | 'search' | 'link' | 'referral' };

const queue: { name: EventName; at: string; route: string; props?: Props }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/** The route without ids or query: "/bookings/:id". */
function route(): string {
  const raw = (window.location.hash.startsWith('#/') ? window.location.hash.slice(1) : window.location.pathname).split('?')[0] ?? '/';
  return raw.replace(/\/[A-Za-z]{2,4}-[\w-]+|\/[0-9a-f-]{8,}|\/demo-[\w-]+|\/prov-[\w-]+/g, '/:id');
}

function flush() {
  timer = null;
  if (!queue.length || env.isPreview) { queue.length = 0; return; }
  const events = queue.splice(0);
  try { navigator.sendBeacon?.(`${env.apiBase}/events`, new Blob([JSON.stringify({ events })], { type: 'application/json' })); } catch { /* best effort */ }
}

export function track(name: EventName, props?: Props): void {
  if (cookieChoice() !== 'all') return;
  queue.push({ name, at: new Date().toISOString(), route: route(), props });
  if (!timer) timer = setTimeout(flush, 4000);
}

/** Error reports: the message and the first lines of the stack, with anything that looks like a phone, email or token removed. */
export function reportError(err: unknown): void {
  if (env.isPreview) return;
  const scrub = (s: string) => s.replace(/\+?\d[\d\s-]{7,}\d/g, '[number]').replace(/[^\s@]+@[^\s@]+/g, '[email]').replace(/[A-Za-z0-9_-]{24,}/g, '[token]').slice(0, 1500);
  const e = err instanceof Error ? err : new Error(String(err));
  const body = { message: scrub(e.message), stack: scrub((e.stack ?? '').split('\n').slice(0, 6).join('\n')), route: route(), at: new Date().toISOString(), version: env.version };
  try { navigator.sendBeacon?.(`${env.apiBase}/telemetry/errors`, new Blob([JSON.stringify(body)], { type: 'application/json' })); } catch { /* best effort */ }
}

let installed = false;
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => reportError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
  window.addEventListener('pagehide', flush);
}
