import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './styles/alive.css';
import './ui/ui.css';
import './ui/forms.css';
import './ui/choose.css';
import './shell/shell.css';
import './pages/pages.css';
import { App } from './App';
import { ThemeProvider } from './theme/theme';
import { SessionProvider } from './session/session';
import { PwaProvider } from './pwa/pwa';
import { ToastProvider } from './ui/components';
import { env } from './lib/env';

/**
 * Links the old patient app sent keep working (D85, D89):
 *   /?referralId=ID, /referral/ID, /patient/referral/ID → /r/ID
 *   /patient/appointments/ID/pay (the old payment email) → /pay/ID
 *   /patient/* → /
 */
function legacyPath(): string | null {
  const { pathname, search } = window.location;
  const ref = new URLSearchParams(search).get('referralId') ?? /^\/(?:patient\/)?referral\/([A-Za-z0-9-]{3,60})\/?$/.exec(pathname)?.[1];
  if (ref && /^[A-Za-z0-9-]{3,60}$/.test(ref)) return `/r/${encodeURIComponent(ref)}`;
  const pay = /^\/patient\/appointments\/([A-Za-z0-9-]{3,60})\/pay\/?$/.exec(pathname)?.[1];
  if (pay) return `/pay/${encodeURIComponent(pay)}`;
  if (/^\/patient(\/|$)/.test(pathname)) return '/';
  return null;
}

export function boot(root: HTMLElement) {
  const to = legacyPath();
  if (to && !env.isPreview) window.history.replaceState(null, '', to);
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <PwaProvider>
          <ToastProvider>
            <SessionProvider>
              <App />
            </SessionProvider>
          </ToastProvider>
        </PwaProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}
