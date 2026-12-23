import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, createHashRouter, Navigate, RouterProvider, type RouteObject } from 'react-router-dom';
import { AppShell } from './shell/AppShell';
import { HomePage } from './pages/home';
import { HandoffPage, NotFoundPage, RequireSignIn, RouteError } from './pages/common';
import { env } from './lib/env';
import { Skeleton } from './ui/components';

// Home and the frame load first; every other screen loads when it is opened, so a slow phone gets going fast.
type Mod = Record<string, ComponentType<Record<string, unknown>>>;
function page<M extends Mod>(load: () => Promise<M>, name: keyof M & string) {
  return lazy(async () => ({ default: (await load())[name]! }));
}
const loading = <div className="page route-loading" role="status" aria-label="Loading"><Skeleton h={28} w="40%" /><Skeleton h={140} r={22} /><Skeleton h={100} r={22} /></div>;
const S = (el: ReactNode) => <Suspense fallback={loading}>{el}</Suspense>;

const book = () => import('./book/pages') as unknown as Promise<Mod>;
const ComparePage = page(() => import('./book/convenience') as unknown as Promise<Mod>, 'ComparePage');
const PayLinkPage = page(() => import('./pay/PayLinkPage') as unknown as Promise<Mod>, 'PayLinkPage');
// Finding (search, results, centre page) and booking load as two screens, so neither grows past the budget.
const market = () => import('./book/market') as unknown as Promise<Mod>;
const FindPage = page(market, 'FindPage'), CentrePage = page(market, 'CentrePage'), BookPage = page(book, 'BookPage');
const bk = () => import('./bookings/pages') as unknown as Promise<Mod>;
const BookingsPage = page(bk, 'BookingsPage'), BookingPage = page(bk, 'BookingPage'), ChangePage = page(bk, 'ChangePage'), CancelPage = page(bk, 'CancelPage'), ProblemPage = page(bk, 'ProblemPage');
const PayPage = page(() => import('./pay/PayPage') as unknown as Promise<Mod>, 'PayPage');
const res = () => import('./results/pages') as unknown as Promise<Mod>;
const ResultsPage = page(res, 'ResultsPage'), ResultPage = page(res, 'ResultPage');
const ReferralLinkPage = page(() => import('./referral/ReferralLinkPage') as unknown as Promise<Mod>, 'ReferralLinkPage');
const SignInPage = page(() => import('./auth/SignInPage') as unknown as Promise<Mod>, 'SignInPage');
const acc = () => import('./account/pages') as unknown as Promise<Mod>;
const AccountPage = page(acc, 'AccountPage'), DetailsPage = page(acc, 'DetailsPage'), DeletePage = page(acc, 'DeletePage');
const ContactPage = page(acc, 'ContactPage'), NotificationsPage = page(acc, 'NotificationsPage'), SecurityPage = page(acc, 'SecurityPage'), PrivacyPage = page(acc, 'PrivacyPage'), PreferencesPage = page(acc, 'PreferencesPage');
const PeoplePage = page(() => import('./account/people') as unknown as Promise<Mod>, 'PeoplePage');
const p2 = () => import('./bookings/phase2') as unknown as Promise<Mod>;
const ReceiptPage = page(p2, 'ReceiptPage'), PaymentsPage = page(p2, 'PaymentsPage');
const care = () => import('./care/pages') as unknown as Promise<Mod>;
const NoticesPage = page(care, 'NoticesPage'), SupportListPage = page(care, 'SupportListPage'), SupportNewPage = page(care, 'SupportNewPage'), SupportCasePage = page(care, 'SupportCasePage'), ConsultsPage = page(care, 'ConsultsPage'), ConsultStatusPage = page(care, 'ConsultStatusPage');
const PlacesPage = page(() => import('./account/more') as unknown as Promise<Mod>, 'PlacesPage');
const RecoverPage = page(() => import('./auth/RecoverPage') as unknown as Promise<Mod>, 'RecoverPage');
const cons = () => import('./consult/pages') as unknown as Promise<Mod>;
const ConsultPage = page(cons, 'ConsultPage'), ReceiptLinkPage = page(cons, 'ReceiptLinkPage');
const HelpPage = page(() => import('./pages/help') as unknown as Promise<Mod>, 'HelpPage');
const GuidePage = page(() => import('./pages/guide') as unknown as Promise<Mod>, 'GuidePage');

const routes: RouteObject[] = [
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'find', element: S(<FindPage />) },
      // The website's finder and centre links (resq-website src/marketplaceSearch.ts): /search?service=&body=&location=
      { path: 'search', element: S(<FindPage />) },
      { path: 'search/provider/:id', element: S(<CentrePage />) },
      { path: 'centres/:id', element: S(<CentrePage />) },
      { path: 'book/:centreId', element: S(<BookPage />) },
      { path: 'compare', element: S(<ComparePage />) },
      { path: 'p/:token', element: S(<PayLinkPage />) },
      { path: 'r/:token', element: S(<ReferralLinkPage />) },
      { path: 'b/:id', element: S(<ReceiptLinkPage />) },
      { path: 'consult', element: S(<ConsultPage />) },
      { path: 'sign-in', element: S(<SignInPage />) },
      { path: 'auth/handoff', element: <HandoffPage /> },
      { path: 'help', element: S(<HelpPage />) },
      { path: 'guide', element: S(<GuidePage />) },
      // Guests see bookings made on this phone, or opened from their receipt link (D111).
      { path: 'bookings', element: S(<BookingsPage />) },
      { path: 'bookings/:id', element: S(<BookingPage />) },
      { path: 'bookings/:id/change', element: S(<ChangePage />) },
      { path: 'bookings/:id/cancel', element: S(<CancelPage />) },
      { path: 'bookings/:id/problem', element: S(<ProblemPage />) },
      { path: 'bookings/:id/receipt', element: S(<ReceiptPage />) },
      { path: 'pay/:id', element: S(<PayPage />) },
      { path: 'results', element: S(<ResultsPage />) },
      { path: 'results/:id', element: S(<ResultPage />) },
      { path: 'account', element: <RequireSignIn>{S(<AccountPage />)}</RequireSignIn> },
      { path: 'account/details', element: <RequireSignIn>{S(<DetailsPage />)}</RequireSignIn> },
      { path: 'account/delete', element: <RequireSignIn>{S(<DeletePage />)}</RequireSignIn> },
      { path: 'account/contact', element: <RequireSignIn>{S(<ContactPage />)}</RequireSignIn> },
      { path: 'account/notifications', element: <RequireSignIn>{S(<NotificationsPage />)}</RequireSignIn> },
      { path: 'account/security', element: <RequireSignIn>{S(<SecurityPage />)}</RequireSignIn> },
      { path: 'account/privacy', element: <RequireSignIn>{S(<PrivacyPage />)}</RequireSignIn> },
      { path: 'notifications', element: <RequireSignIn>{S(<NoticesPage />)}</RequireSignIn> },
      { path: 'support', element: <RequireSignIn>{S(<SupportListPage />)}</RequireSignIn> },
      { path: 'support/new', element: <RequireSignIn>{S(<SupportNewPage />)}</RequireSignIn> },
      { path: 'support/:id', element: <RequireSignIn>{S(<SupportCasePage />)}</RequireSignIn> },
      { path: 'consults', element: <RequireSignIn>{S(<ConsultsPage />)}</RequireSignIn> },
      { path: 'consults/:id', element: S(<ConsultStatusPage />) },
      { path: 'account/places', element: <RequireSignIn>{S(<PlacesPage />)}</RequireSignIn> },
      { path: 'account/people', element: <RequireSignIn>{S(<PeoplePage />)}</RequireSignIn> },
      { path: 'account/payments', element: <RequireSignIn>{S(<PaymentsPage />)}</RequireSignIn> },
      { path: 'account/preferences', element: <RequireSignIn>{S(<PreferencesPage />)}</RequireSignIn> },
      { path: 'recover', element: S(<RecoverPage />) },
      { path: 'appointments/*', element: <Navigate to="/bookings" replace /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

// Previews are static files with no server rewrites, so they use hash URLs.
const router = env.isPreview ? createHashRouter(routes) : createBrowserRouter(routes);

export function App() {
  return <RouterProvider router={router} />;
}
