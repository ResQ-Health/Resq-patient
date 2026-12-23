// Cookie consent, the same choice and words as the website's notice (resq-website src/CookieNotice.tsx): essential
// cookies always, analytics only with a yes. Stored under the same key, so one choice reads the same on both.
import { useSyncExternalStore } from 'react';

const KEY = 'resq-cookies';
export type CookieChoice = 'all' | 'essential' | null;
const listeners = new Set<() => void>();

export function cookieChoice(): CookieChoice {
  try { const v = localStorage.getItem(KEY); return v === 'all' || v === 'essential' ? v : null; } catch { return 'essential'; }
}
export function setCookieChoice(v: 'all' | 'essential'): void {
  try { localStorage.setItem(KEY, v); } catch { /* private mode: the choice lasts this visit */ }
  listeners.forEach((l) => l());
}
export function useCookieChoice(): CookieChoice {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, cookieChoice, () => 'essential');
}
