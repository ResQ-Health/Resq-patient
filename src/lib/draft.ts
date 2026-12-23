// A booking you started and didn't finish, kept on this device for a week so you can pick it up again (phase 4).
// It holds only where you were (the address with the centre, the visit and the time), never your details.
const KEY = 'resq_draft';
const WEEK = 7 * 864e5;
export interface Draft { path: string; title: string; centre: string; at: number }

export function saveDraft(d: Omit<Draft, 'at'>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...d, at: Date.now() })); } catch { /* storage unavailable */ }
}
export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null;
    if (!d || Date.now() - d.at > WEEK) return null;
    return d;
  } catch { return null; }
}
export function clearDraft(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
