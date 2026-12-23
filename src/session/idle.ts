// "Sign me out after 15 minutes" for shared and family phones: this device only.
const KEY = 'resq_idle_signout';
export const IDLE_MS = 15 * 60_000;
export function idleSignOut(): boolean { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
export function setIdleSignOut(on: boolean): void { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private mode */ } }
