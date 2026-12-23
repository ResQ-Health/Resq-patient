// The cookie notice (same choice and words as the website's), the footer links, and the support line every
// problem screen carries. Terms and the privacy notice live on the website; the portal links there.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { env } from '../lib/env';
import { setCookieChoice, useCookieChoice } from '../lib/consent';
import { Button } from '../ui/components';
import { Icon } from '../ui/Icon';
import './legal.css';

export const legalLinks = {
  terms: `${env.websiteUrl}/terms`,
  privacy: `${env.websiteUrl}/privacy`,
  cookies: `${env.websiteUrl}/privacy#cookies`,
};

export function CookieNotice() {
  const choice = useCookieChoice();
  const [settings, setSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  if (choice) return null;
  return (
    <div className="ck" role="dialog" aria-labelledby="ck-t" aria-describedby="ck-d">
      <h2 id="ck-t" className="h4">A quick note on cookies</h2>
      <p id="ck-d" className="small">We use essential cookies to make ResQ Health work. With your permission we also use analytics cookies to see which pages help and which do not, so we can improve them. <a href={legalLinks.privacy} target="_blank" rel="noopener">Privacy Policy</a></p>
      {settings ? (
        <ul className="ck-l">
          <li><div><b>Essential</b><small>Needed for the site to work. Always on.</small></div><span className="muted small">Always on</span></li>
          <li><label htmlFor="ck-an"><b>Analytics</b><small>Helps us understand how the site is used. Never your health details.</small></label><input id="ck-an" type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} /></li>
        </ul>
      ) : null}
      <div className="ck-b">
        {settings ? <Button size="sm" variant="primary" onClick={() => setCookieChoice(analytics ? 'all' : 'essential')}>Save choices</Button> : (
          <>
            <Button size="sm" variant="primary" onClick={() => setCookieChoice('all')}>Accept all</Button>
            <Button size="sm" variant="secondary" onClick={() => setSettings(true)}>Choose</Button>
            <Button size="sm" variant="quiet" onClick={() => setCookieChoice('essential')}>Essential only</Button>
          </>
        )}
      </div>
    </div>
  );
}

/** At the foot of every page: the legal links and the one-line disclaimer. */
export function SiteFooter() {
  return (
    <footer className="site-foot">
      <nav aria-label="Legal">
        <a href={legalLinks.terms} target="_blank" rel="noopener">Terms of Use</a>
        <a href={legalLinks.privacy} target="_blank" rel="noopener">Privacy Policy</a>
        <a href={legalLinks.cookies} target="_blank" rel="noopener">Cookies</a>
        <Link to="/help">Help</Link>
      </nav>
      <p className="small muted">ResQ helps you book diagnostic services with independent centres. It doesn't diagnose or give medical advice; talk to a doctor about your results. In an emergency, go to the nearest hospital or call 112.</p>
    </footer>
  );
}

/** "Need a hand?" with WhatsApp and a call, the booking reference already in the message. */
export function SupportLine({ reference, compact }: { reference?: string; compact?: boolean }) {
  const text = encodeURIComponent(reference ? `Hello ResQ, I need help with booking ${reference}.` : 'Hello ResQ, I need some help.');
  const wa = env.supportWhatsApp ? `https://wa.me/${env.supportWhatsApp.replace(/\D/g, '')}?text=${text}` : null;
  return (
    <p className={`support-line${compact ? ' compact' : ''}`}>
      <span>Need a hand?</span>
      {wa ? <a href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp us</a> : null}
      {env.supportPhone ? <a href={`tel:${env.supportPhone}`}><Icon name="phone" size={16} />Call</a> : null}
      {reference ? <span className="muted">Reference {reference}</span> : null}
    </p>
  );
}

export const CONSENT_VERSION = '2026-12';
export const consentNow = () => ({ terms: CONSENT_VERSION, privacy: CONSENT_VERSION, at: new Date().toISOString() });

/** Guests agree at booking, since they never see the sign-up's consent box (definition of done, item 1). */
export function ConsentCheck({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div className={`field${error ? ' field-error' : ''}`}>
      <label className="consent-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>I agree to the <a href={legalLinks.terms} target="_blank" rel="noopener">Terms of Use</a> and <a href={legalLinks.privacy} target="_blank" rel="noopener">Privacy Policy</a>, and to ResQ sharing my details with the centre for this booking.</span>
      </label>
      {error ? <p className="field-err" role="alert">{error}</p> : null}
    </div>
  );
}
