// Server data for screens. One cache key per thing, so every screen shows the same booking (D90).
import { useCallback, useEffect } from 'react';
import { api } from '../api/client';
import type { Booking, Catalog, Centre, Contrast, Policy } from '../contract/portal';
import { invalidate, peek, setData, useResource } from './store';
import { useSession } from '../session/session';
import { currentGuestToken } from '../api/guest';
import { isMock } from '../lib/env';

/** States that change without the person doing anything, so screens check again on their own. */
const MOVING = (b: Booking) => b.state === 'requested' || b.money.payment === 'checking' || !!b.pendingSlot;
const POLL_MS = isMock ? 5_000 : 20_000;

export function usePolicy() {
  return useResource<Policy>('policy', useCallback(async (signal) => (await api('GET /policy', { signal })).policy, []), 10 * 60_000);
}

export function useCatalog() {
  return useResource<Catalog>('catalog', useCallback(async (signal) => (await api('GET /catalog', { signal })).catalog, []), 60 * 60_000);
}

export interface CentreQuery { q?: string; lat?: number; lng?: number; nearArea?: string; ids?: string[]; scanType?: string; bodyParts?: string[]; contrast?: Contrast; area?: string; instant?: boolean; minRating?: number; minPrice?: number; maxPrice?: number; open?: 'today' | 'tomorrow' | 'week'; sort?: 'recommended' | 'soonest' | 'price' | 'rating' | 'nearest' }
export function useCentres(query: CentreQuery | null) {
  const key = query ? `centres:${JSON.stringify(query)}` : null;
  const fetcher = useCallback(async (signal: AbortSignal) => {
    const res = await api('GET /centres', {
      signal,
      query: { q: query?.q, lat: query?.lat, lng: query?.lng, nearArea: query?.nearArea, ids: query?.ids?.join(','), scanType: query?.scanType, bodyParts: query?.bodyParts?.join(','), contrast: query?.contrast, area: query?.area, instant: query?.instant ? '1' : undefined, minRating: query?.minRating, minPrice: query?.minPrice, maxPrice: query?.maxPrice, open: query?.open, sort: query?.sort, limit: 30 },
    });
    return res as typeof res & { understood?: { scanType: string | null; bodyParts: string[]; contrast?: string | null; code?: string | null; centreName?: string | null; didYouMean?: string | null } };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useResource(key, fetcher, 60_000);
}

export function useCentre(id: string | undefined) {
  return useResource<Centre>(id ? `centre:${id}` : null, useCallback(async (signal) => (await api('GET /centres/:id', { signal, params: { id: id! } })).centre, [id]), 5 * 60_000);
}

export function useSlots(centreId: string | undefined, serviceIds: string[], from: string, days = 14) {
  const ids = serviceIds.join(',');
  const key = centreId && ids ? `slots:${centreId}:${ids}:${from}:${days}` : null;
  return useResource(key, useCallback(async (signal: AbortSignal) => (await api('GET /centres/:id/slots', { signal, params: { id: centreId! }, query: { serviceIds: ids, from, days } })).days, [centreId, ids, from, days]), 30_000);
}

/** The cache key for this person's bookings: the account, or the guest token on this device. */
function ownerKey(accountId: string | undefined): string | null {
  if (accountId) return `bookings:${accountId}`;
  const g = currentGuestToken();
  return g ? `bookings:guest:${g}` : null;
}

export function useBookings() {
  const { account } = useSession();
  const key = ownerKey(account?.id);
  if (key) listKeys.add(key);
  const res = useResource<Booking[]>(key, useCallback(async (signal) => (await api('GET /bookings', { signal })).bookings, []), 15_000);
  const moving = res.data?.some(MOVING) ?? false;
  const { reload } = res;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [moving, reload]);
  return res;
}

export function useBooking(id: string | undefined) {
  const res = useResource<Booking>(id ? `booking:${id}` : null, useCallback(async (signal) => (await api('GET /bookings/:id', { signal, params: { id: id! } })).booking, [id]), 10_000);
  const moving = res.data ? MOVING(res.data) : false;
  const { reload } = res;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [moving, reload]);
  // Keep the list in step when this booking changes.
  useEffect(() => { if (res.data) mergeIntoLists(res.data); }, [res.data]);
  return res;
}

/** After any change: the booking page, the list and the home card all show the new state at once. */
export function putBooking(b: Booking): void {
  setData(`booking:${b.id}`, b);
  mergeIntoLists(b);
}

function mergeIntoLists(b: Booking) {
  // Every bookings list in the cache that holds this booking (account or guest).
  for (const k of listKeys) {
    const list = peek<Booking[]>(k);
    if (!list) continue;
    const i = list.findIndex((x) => x.id === b.id);
    if (i === -1 || list[i] === b) continue;
    const next = list.slice();
    next[i] = b;
    setData(k, next);
  }
}

const listKeys = new Set<string>();

export function refreshBookings(): void {
  invalidate('bookings:');
  invalidate('booking:');
}

