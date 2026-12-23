// When a page leads with its own big search (a first visit, nothing booked), the pinned search in the top bar
// steps aside until that search scrolls out of view, so there are never two search boxes on screen.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

let visible = false;
const subs = new Set<() => void>();
const set = (v: boolean) => { if (v !== visible) { visible = v; subs.forEach((f) => f()); } };

export function useHeroSearchVisible(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => visible, () => false);
}

/** Put on the page's own search; the top bar's pinned search hides while it is on screen. */
export function useHeroSearchRef<T extends HTMLElement>() {
  const obs = useRef<IntersectionObserver | null>(null);
  useEffect(() => () => { obs.current?.disconnect(); set(false); }, []);
  return useCallback((el: T | null) => {
    obs.current?.disconnect();
    if (!el || typeof IntersectionObserver === 'undefined') { set(!!el); return; }
    obs.current = new IntersectionObserver(([e]) => set(!!e?.isIntersecting), { rootMargin: '-72px 0px 0px 0px' });
    obs.current.observe(el);
  }, []);
}
