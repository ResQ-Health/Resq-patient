// localStorage can throw (Safari private mode, storage full, blocked cookies). Every access goes through here.

/** The session the website hand-off and the existing patient app share. Do not rename. */
export const LEGACY_KEYS = { token: 'authToken', user: 'user' } as const;

/** This app's own keys. Anything holding patient data must be listed in PHI_KEYS so sign-out clears it. */
export const KEYS = {
  theme: 'resq_theme',
  installDismissedAt: 'resq_install_dismissed_at',
  installDismissCount: 'resq_install_dismiss_count',
  installNudged: 'resq_install_nudged',
  lastRoute: 'resq_last_route',
  /** Where to go after sign-in (a referral, a booking): kept through the website hand-off. */
  returnTo: 'resq_return_to',
  /** A guest's booking tokens, one per booking, from the phone code (D87). */
  guest: 'resq_guest_tokens',
} as const;

/** Prefixes of keys that may hold personal data (drafts and caches). Cleared on every sign-out. */
export const PHI_PREFIXES = ['resq_draft', 'resq_cache', 'resq_guest'] as const;

export function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function write(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* nothing to do */
  }
}

export function readJson<T>(key: string): T | null {
  const raw = read(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    remove(key); // corrupt value: drop it rather than crash on every start
    return null;
  }
}

/** Removes the session and every key that may hold patient data. Keeps preferences such as theme. */
export function clearSessionData(): void {
  remove(LEGACY_KEYS.token);
  remove(LEGACY_KEYS.user);
  remove(KEYS.lastRoute);
  try {
    const doomed: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && PHI_PREFIXES.some((p) => k.startsWith(p))) doomed.push(k);
    }
    doomed.forEach(remove);
    window.sessionStorage.clear();
  } catch {
    /* storage unavailable */
  }
}
