// The person's session. Sign-in runs on the website's phone-first flow and hands back with ?handoff= (D89);
// the demo runs the same steps inside the app. The token and profile are shared with the existing patient app.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, onUnauthorized, resetUnauthorizedLatch, ApiFailure } from '../api/client';
import type { Account } from '../contract/portal';
import { KEYS, LEGACY_KEYS, clearSessionData, read, readJson, remove, write } from '../lib/storage';
import { clearAll, invalidate } from '../data/store';
import { IDLE_MS, idleSignOut } from './idle';
import { forgetAllGuests, guestTokens } from '../api/guest';
import { env, isMock } from '../lib/env';

export type SignOutReason = 'manual' | 'unauthorized' | 'other-tab' | 'deleted' | 'idle';

export type SessionState =
  | { status: 'checking' }
  | { status: 'signed-out'; reason?: SignOutReason }
  /** confirmed false: the saved session could not be checked because the network is down. */
  | { status: 'signed-in'; account: Account; confirmed: boolean };

export interface SessionApi {
  state: SessionState;
  account: Account | null;
  establish: (token: string, account: Account) => void;
  /** After the website's sign-in calls: keeps the token, then loads the account. */
  establishToken: (token: string) => Promise<void>;
  signOut: (reason?: SignOutReason) => void;
  refresh: () => Promise<void>;
  exchangeHandoff: (code: string) => Promise<void>;
  updateAccount: (account: Account) => void;
  /** Sends the person to sign in and brings them back to `returnTo` afterwards. */
  goSignIn: (returnTo?: string, signupRef?: string) => string;
}

const Ctx = createContext<SessionApi | null>(null);
const CHANNEL = 'resq-session';

function looksLikeAccount(v: unknown): v is Account {
  return !!v && typeof v === 'object' && typeof (v as Account).id === 'string' && typeof (v as Account).firstName === 'string';
}

/** Remembers where to go after sign-in. Only paths inside the portal are kept. */
export function rememberReturn(path: string): void {
  if (/^\/(?!\/)/.test(path) && !path.startsWith('/sign-in')) write(KEYS.returnTo, path);
}
export function takeReturn(): string {
  const v = read(KEYS.returnTo);
  remove(KEYS.returnTo);
  return v && /^\/(?!\/)/.test(v) ? v : '/';
}

/** The server moves guest bookings to the account at the verified sign-in (D111); the passes on this phone can go. */
function attachGuests(): void {
  forgetAllGuests();
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'checking' });
  const channel = useRef<BroadcastChannel | null>(null);
  const generation = useRef(0);

  const signOut = useCallback((reason: SignOutReason = 'manual') => {
    generation.current += 1;
    if (reason === 'manual') void api('POST /auth/logout', { body: {} }).catch(() => {});
    clearSessionData();
    clearAll();
    // Anything this tab kept for the person goes too: location, referral access, sign-up details.
    try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('resq_')) sessionStorage.removeItem(k); localStorage.removeItem('resq_draft'); localStorage.removeItem('resq_recent'); } catch { /* private mode */ }
    setState({ status: 'signed-out', reason });
    if (reason !== 'other-tab') {
      try { channel.current?.postMessage({ type: 'signed-out' }); } catch { /* closed */ }
    }
  }, []);

  const establish = useCallback((token: string, account: Account) => {
    write(LEGACY_KEYS.token, token);
    // Guest bookings on this phone move to the account, then the guest passes go (D109).
    if (Object.keys(guestTokens()).length) { attachGuests(); invalidate('booking'); }
    write(LEGACY_KEYS.user, JSON.stringify(account));
    resetUnauthorizedLatch();
    clearAll(); // guest data or another person's cache must not carry over
    setState({ status: 'signed-in', account, confirmed: true });
    try { channel.current?.postMessage({ type: 'signed-in' }); } catch { /* closed */ }
  }, []);

  const establishToken = useCallback(async (token: string) => {
    write(LEGACY_KEYS.token, token);
    resetUnauthorizedLatch();
    const me = await api('GET /auth/me');
    establish(token, me.account);
  }, [establish]);

  const refresh = useCallback(async () => {
    const token = read(LEGACY_KEYS.token);
    if (!token) {
      setState({ status: 'signed-out' });
      return;
    }
    const cached = readJson<unknown>(LEGACY_KEYS.user);
    if (looksLikeAccount(cached)) setState({ status: 'signed-in', account: cached, confirmed: true });
    const gen = generation.current;
    const stale = () => gen !== generation.current || read(LEGACY_KEYS.token) !== token;
    try {
      const me = await api('GET /auth/me');
      if (stale()) return;
      write(LEGACY_KEYS.user, JSON.stringify(me.account));
      setState({ status: 'signed-in', account: me.account, confirmed: true });
    } catch (err) {
      if (stale()) return;
      if (err instanceof ApiFailure && (err.status === 401 || err.status === 403)) {
        signOut('unauthorized');
        return;
      }
      if (looksLikeAccount(cached)) setState({ status: 'signed-in', account: cached, confirmed: false });
      else setState({ status: 'signed-out' });
    }
  }, [signOut]);

  const updateAccount = useCallback((account: Account) => {
    write(LEGACY_KEYS.user, JSON.stringify(account));
    setState((st) => (st.status === 'signed-in' ? { ...st, account } : st));
  }, []);

  const exchangeHandoff = useCallback(async (code: string) => {
    const res = await api('POST /auth/handoff/exchange', { body: { code } });
    await establishToken(res.data.token);
  }, [establishToken]);

  const goSignIn = useCallback((returnTo?: string, signupRef?: string) => {
    rememberReturn(returnTo ?? `${window.location.pathname}${window.location.search}`);
    // Live: the website's sign-in (resq-website-dusky.vercel.app/sign-in). It hands back to this portal at /sign-in?handoff=CODE,
    // and the remembered page opens. Demo: the same page, served here. A guest's details never go in the link: only a
    // single-use reference the website reads from the server (D125).
    const q = signupRef ? `?ref=${encodeURIComponent(signupRef)}` : '';
    if (isMock || env.isPreview) return `/sign-in${q}`;
    window.location.assign(`${env.websiteUrl}/sign-in${q}`);
    return '';
  }, []);

  // "Sign me out after 15 minutes" on shared phones (Login and security): this device only.
  useEffect(() => {
    if (state.status !== 'signed-in' || !idleSignOut()) return;
    let timer = setTimeout(() => signOut('idle'), IDLE_MS);
    const poke = () => { clearTimeout(timer); timer = setTimeout(() => signOut('idle'), IDLE_MS); };
    const evs = ['pointerdown', 'keydown', 'scroll', 'visibilitychange'] as const;
    evs.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, poke)); };
  }, [state.status, signOut]);

  useEffect(() => {
    void refresh();
    const off = onUnauthorized(() => signOut('unauthorized'));
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = (e: MessageEvent<{ type?: string }>) => {
        if (e.data?.type === 'signed-out') signOut('other-tab');
        if (e.data?.type === 'signed-in') void refresh();
      };
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LEGACY_KEYS.token) return;
      if (!e.newValue) signOut('other-tab');
      else void refresh();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      off();
      channel.current?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh, signOut]);

  const value = useMemo<SessionApi>(() => ({
    state,
    account: state.status === 'signed-in' ? state.account : null,
    establish, establishToken, signOut, refresh, exchangeHandoff, updateAccount, goSignIn,
  }), [state, establish, establishToken, signOut, refresh, exchangeHandoff, updateAccount, goSignIn]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
