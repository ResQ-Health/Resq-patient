// The frame around every page: a calm top bar, and on phones a tab bar with four places.
// People who are not signed in see the same frame with Sign in instead of the tabs (one portal, D85).
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../ui/Icon';
import { Avatar, Banner, Button, CountBadge } from '../ui/components';
import { useSession } from '../session/session';
import { usePwa } from '../pwa/pwa';
import { useOnline } from './useOnline';
import { env } from '../lib/env';
import { useBookings } from '../data/queries';
import { hasGuestPasses } from '../api/guest';
import { onServiceChange } from '../api/client';
import { CookieNotice, SiteFooter, SupportLine } from '../legal/legal';
import { useNotices } from '../care/queries';
import '../account/account.css';
import './shell.css';

interface NavItem { to: string; label: string; icon: IconName; count?: number; end?: boolean }

export function AppShell() {
  const { state, account, goSignIn } = useSession();
  const online = useOnline();
  const [down, setDown] = useState(false);
  useEffect(() => onServiceChange(setDown), []);
  const { needRefresh, applyUpdate, dismissUpdate } = usePwa();
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const signedIn = state.status === 'signed-in';
  const hasGuest = !signedIn && hasGuestPasses();
  const bookings = useBookings();
  const list = bookings.data ?? [];
  const needs = list.filter((b) => (b.state === 'accepted' && b.money.payment !== 'paid') || b.state === 'declined' || b.state === 'no_answer' || b.state === 'cancelled_by_centre' || b.state === 'to_book').length;
  const newResults = list.filter((b) => b.state === 'report_ready' && !b.report?.viewedAt).length;

  const nav: NavItem[] = signedIn || hasGuest
    ? [
      { to: '/', label: 'Home', icon: 'home', end: true },
      { to: '/bookings', label: 'Bookings', icon: 'calendar', count: needs },
      { to: '/results', label: 'Results', icon: 'results', count: newResults },
      signedIn ? { to: '/account', label: 'Account', icon: 'user' } : { to: '/help', label: 'Help', icon: 'help' },
    ]
    : [];

  // On every page change: back to the top, and focus the page title for screen readers.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    const t = setTimeout(() => mainRef.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
  }, [location.pathname]);

  const signIn = () => {
    const to = goSignIn(`${location.pathname}${location.search}`);
    if (to) navigate(to);
  };
  const keyboardOpen = useKeyboardOpen();
  // Search is always in reach: a field in the header on wide screens, a search icon on phones (D158).
  const bare = location.pathname.startsWith('/pay/');
  // Sign-in is the website's page, with the website's own header and footer.
  if (location.pathname.startsWith('/sign-in')) return <main id="main" ref={mainRef} tabIndex={-1} className="main"><Outlet /></main>;
  // A referral link is a landing page of its own: the logo and the referral, nothing else (D157).
  if (location.pathname.startsWith('/r/')) return <main id="main" ref={mainRef} tabIndex={-1} className="main main-bare"><Outlet /><CookieNotice /></main>;
  // The rest of a referral's booking keeps that look: the logo alone, the dotted background (D166).
  if (new URLSearchParams(location.search).get('rf') === '1') return (
    <div className="ref-flow">
      <header className="ref-flow-top"><a href={env.websiteUrl} aria-label="ResQ Health home"><Logo height={36} /></a></header>
      <main id="main" ref={mainRef} tabIndex={-1} className="main"><Outlet /></main>
      <CookieNotice />
    </div>
  );

  return (
    <div className={`shell${keyboardOpen ? ' kb-open' : ''}${nav.length ? ' with-tabs' : ''}${bare ? ' bare' : ''}`}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-in">
          {nav.length ? (
            <Link to="/" className="brand" aria-label="ResQ Health home"><Logo /></Link>
          ) : (
            <a href={env.websiteUrl} className="brand" aria-label="ResQ Health home"><Logo /></a>
          )}
          {nav.length ? (
            <nav className="topnav" aria-label="Main">
              {nav.slice(0, 3).map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive: on }) => `topnav-a${on ? ' on' : ''}`}>{n.label}{n.count ? <CountBadge count={n.count} /> : null}</NavLink>)}
            </nav>
          ) : (
            // Not signed in: the website's own links, so the portal reads as part of resq-website-dusky.vercel.app.
            <nav className="topnav" aria-label="ResQ Health">
              <a className="topnav-a" href={`${env.websiteUrl}/#services`}>Services</a>
              <a className="topnav-a" href={`${env.websiteUrl}/about`}>About</a>
              <a className="topnav-a" href={`${env.websiteUrl}/blog`}>Blog</a>
              <a className="topnav-a" href={`${env.websiteUrl}/help-centre`}>Help Centre</a>
            </nav>
          )}
          <div className="topbar-end">
            {/* Search is one tap away for everyone, signed in or not, on every screen size. */}
            <Link to="/find" className="find-link topbar-find"><Icon name="search" size={18} /><span>Find a scan, test or centre</span><span className="find-go" aria-hidden="true"><Icon name="arrowRight" size={16} /></span></Link>
            <Link to="/find" className="find-link topbar-search" aria-label="Find a scan, test or centre"><Icon name="search" size={20} /></Link>
            {signedIn ? <Bell /> : null}
            {signedIn ? (
              <Link to="/account" className="topbar-me" aria-label={`Account, ${account?.firstName ?? ''}`}>
                <Avatar name={`${account?.firstName ?? ''} ${account?.lastName ?? ''}`} src={account?.photoUrl ?? undefined} size={36} />
              </Link>
            ) : state.status === 'checking' ? null : (
              <>
                <Button variant="quiet" size="sm" onClick={signIn}>Log in</Button>
                <Button variant="primary" size="sm" onClick={signIn} className="topbar-book" style={{ boxShadow: 'none' }}>Get started</Button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="system-banners">
        {!online ? <Banner tone="neutral" icon="wifiOff">You're offline. You can still see your bookings. Changes wait until you're back.</Banner> : null}
        {down && online ? <Banner tone="attention" icon="alert">ResQ is having trouble right now. Your bookings and payments are safe; please try again in a few minutes. <SupportLine compact /></Banner> : null}
        {needRefresh ? <Banner tone="progress" icon="refresh" action={<Button size="sm" variant="secondary" onClick={applyUpdate}>Update</Button>} onDismiss={dismissUpdate}>A newer version of ResQ is ready.</Banner> : null}
      </div>

      <main id="main" className="main" ref={mainRef} tabIndex={-1}>
        <Outlet />
        <SiteFooter />
      </main>
      <CookieNotice />

      {nav.length && !bare ? (
        <nav className="tabbar" aria-label="Main">
          <div className="tab-capsule">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive: on }) => `tab${on ? ' on' : ''}`}>
                <span className="tab-ic"><Icon name={n.icon} size={22} />{n.count ? <span className="tab-dot" aria-hidden="true" /> : null}</span>
                <span>{n.label}</span>
                {n.count ? <span className="visually-hidden">, {n.count} need you</span> : null}
              </NavLink>
            ))}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

/** The bell: every update in one place, with how many are new. */
function Bell() {
  const n = useNotices().data?.unread ?? 0;
  return (
    <Link to="/notifications" className="topbar-bell" aria-label={n ? `Updates, ${n} new` : 'Updates'}>
      <Icon name="bell" size={20} />{n ? <span className="bell-n" aria-hidden="true">{n > 9 ? '9+' : n}</span> : null}
    </Link>
  );
}

/** True while an on-screen keyboard covers the bottom of the page, so the tab bar steps aside. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setOpen(window.innerHeight - vv.height > 140);
    vv.addEventListener('resize', on);
    return () => vv.removeEventListener('resize', on);
  }, []);
  return open;
}


export { Mark } from '../ui/brand';
import { Logo } from '../ui/brand';
