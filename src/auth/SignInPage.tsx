// Sign-in is the website's sign-in (D89). Live builds send people to resq-website-dusky.vercel.app/sign-in, which hands them back
// here at /sign-in?handoff=CODE. The demo serves the same page: the markup, wording, steps and rules of
// resq-website src/auth/PatientSignIn.tsx and clientApiRuntime.ts, and its styles (auth/website-auth.css, scoped to .wa).
import { track } from '../lib/telemetry';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SignupPrefill } from '../api/guest';
import { formatPhone } from '../lib/format';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiFailure } from '../api/client';
import { takeReturn, useSession } from '../session/session';
import { inferDial, passwordRule, validateEmail, validateName, validatePhone, type Dial } from './validation';
import { env, isMock } from '../lib/env';
import './website-auth.css';

type Screen = 'entry' | 'email' | 'google' | 'code' | 'password' | 'forgot' | 'newpass' | 'setup' | 'notice';
interface Flow { kind: 'phone' | 'email'; dest: string; display: string; purpose: 'auth' | 'reset'; setupToken?: string; resetToken?: string; google?: boolean; /** Two-step sign-in after a password (phase 5). */ challenge?: string }

const asset = (p: string) => `${import.meta.env.BASE_URL}site/${p}`;

export function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { state, establishToken, exchangeHandoff } = useSession();
  const [screen, setScreen] = useState<Screen>('entry');
  const [flow, setFlow] = useState<Flow | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState('');
  const [fix, setFix] = useState('');
  const [remember, setRemember] = useState(false);
  const [agree, setAgree] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [wait, setWait] = useState(0);
  const [resends, setResends] = useState(0);
  const [notice, setNotice] = useState<{ title: string; body: string }>({ title: '', body: '' });
  const [pw, setPw] = useState({ a: '', b: '' });
  // A guest creating an account (D111): the booking's number, fixed, so their bookings move in; name and email to edit.
  // A guest creating an account (D125): the link carries ?ref=, and the details come from the server.
  const [prefill, setPrefill] = useState<SignupPrefill | null>(null);
  useEffect(() => {
    const ref = params.get('ref');
    if (!ref) return;
    api('GET /auth/signup-intent/:ref', { params: { ref } }).then((d) => setPrefill(d)).catch(() => setPrefill(null));
  }, [params]);
  const ran = useRef(false);

  // Back from the website with ?handoff=: swap it for a session, then open the page they were going to.
  const handoff = params.get('handoff') ?? params.get('code');
  useEffect(() => {
    if (!handoff || ran.current) return;
    ran.current = true;
    exchangeHandoff(handoff)
      .then(() => navigate(takeReturn(), { replace: true }))
      .catch(() => { setNotice({ title: 'That sign-in link has expired', body: 'Sign in again. It takes a few seconds.' }); setScreen('notice'); });
  }, [handoff, exchangeHandoff, navigate]);

  // Already signed in (another tab, or a page reload): carry on. A hand-off in progress navigates by itself.
  useEffect(() => { if (state.status === 'signed-in' && !ran.current && !handoff) navigate(takeReturn(), { replace: true }); }, [state.status, handoff, navigate]);
  // Live builds: this page belongs to the website.
  useEffect(() => { if (!isMock && !env.isPreview && !handoff) window.location.replace(`${env.websiteUrl}/sign-in`); }, [handoff]);
  useEffect(() => { document.getElementById(`h-${screen}`)?.focus(); }, [screen]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const go = (s: Screen) => { setErr({}); setBanner(''); setFix(''); setScreen(s); };
  const val = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  const clear = (k: string) => () => { if (err[k] || banner || fix) { const n = { ...err }; delete n[k]; setErr(n); setBanner(''); setFix(''); } };
  const fc = (k: string) => (err[k] ? 'bad' : '');
  const msg = (e: unknown, fallback: string) => (e instanceof ApiFailure ? (e.network ? 'Unable to reach the server. Please try again.' : e.message || fallback) : fallback);
  const finish = async (token: string) => { ran.current = true; await establishToken(token); navigate(takeReturn(), { replace: true }); };

  async function send(f: Flow, key: string) {
    setBusy(key);
    try {
      await api('POST /auth/otp/send', { body: { channel: f.kind, destination: f.dest, purpose: f.purpose, role: 'Patient' } });
      setFlow(f);
      setWait(30);
      setResends(0);
      go('code');
    } catch (e) { setErr({ [key === 'forgot' ? 'ident' : f.kind === 'phone' ? 'phone' : 'email']: msg(e, 'Could not send verification code.') }); } finally { setBusy(''); }
  }

  const onPhone = (e: FormEvent) => {
    e.preventDefault();
    const v = validatePhone(val('cc'), val('phone'));
    if (!v.ok) { setErr({ phone: v.err ?? '' }); return; }
    void send({ kind: 'phone', dest: v.dest!, display: v.display!, purpose: 'auth' }, 'phone');
  };
  const onEmail = (e: FormEvent, google = false) => {
    e.preventDefault();
    const v = validateEmail(val(google ? 'gm' : 'email'));
    if (!v.ok) { setErr({ [google ? 'gm' : 'email']: v.err ?? '' }); if (v.fix) setFix(v.fix); return; }
    void send({ kind: 'email', dest: v.value!, display: v.display!, purpose: 'auth', google }, google ? 'google' : 'email');
  };
  const onForgot = (e: FormEvent) => {
    e.preventDefault();
    const raw = val('ident').trim();
    const ph = /@/.test(raw) ? null : validatePhone(inferDial(raw), raw);
    const em = /@/.test(raw) ? validateEmail(raw) : null;
    if (ph?.ok) void send({ kind: 'phone', dest: ph.dest!, display: ph.display!, purpose: 'reset' }, 'forgot');
    else if (em?.ok) void send({ kind: 'email', dest: em.value!, display: em.display!, purpose: 'reset' }, 'forgot');
    else setErr({ ident: 'Enter the phone number or email on your account.' });
  };
  const onCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!flow) return;
    const raw = val('code').replace(/\D/g, '');
    if (!raw) { setErr({ code: 'Enter the 6-digit code.' }); return; }
    if (raw.length !== 6) { setErr({ code: 'The code has 6 digits. Check it and try again.' }); return; }
    setBusy('code');
    if (flow.challenge) {
      try { const r = await api('POST /auth/two-step/verify', { body: { challenge: flow.challenge, code: raw } }); await finish(r.token); }
      catch (er) { const box = document.getElementById('code') as HTMLInputElement | null; if (box) box.value = ''; setErr({ code: msg(er, 'That code is not right. Check it and try again.') }); }
      finally { setBusy(''); }
      return;
    }
    try {
      const r = await api('POST /auth/otp/verify', { body: { channel: flow.kind, destination: flow.dest, code: raw, purpose: flow.purpose, role: 'Patient' } });
      if (r.needsSetup && r.setupToken) { setFlow({ ...flow, purpose: 'auth', setupToken: r.setupToken }); go('setup'); return; }
      if (flow.purpose === 'reset') { setFlow({ ...flow, resetToken: r.resetToken }); go('newpass'); return; }
      const token = r.token ?? r.data?.token;
      if (token) await finish(token);
      else setErr({ code: 'Verification succeeded, but no session token was returned.' });
    } catch (er) {
      const box = document.getElementById('code') as HTMLInputElement | null;
      if (box) box.value = '';
      const left = er instanceof ApiFailure ? (er.body?.left as number | undefined) : undefined;
      setErr({ code: typeof left === 'number' ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : msg(er, 'That code is not right. Check it and try again.') });
    } finally { setBusy(''); }
  };
  const onResend = async () => {
    if (!flow) return;
    if (flow.challenge) { setBanner('For a new code, go back and sign in with your password again.'); return; }
    try {
      await api('POST /auth/otp/send', { body: { channel: flow.kind, destination: flow.dest, purpose: flow.purpose, role: 'Patient' } });
      setResends((n) => n + 1);
      setWait(30);
      setBanner('');
    } catch (e) { setBanner(msg(e, 'Could not send a new code.')); }
  };
  const onPassword = async (e: FormEvent) => {
    e.preventDefault();
    const identifier = val('ident').trim();
    const password = val('pw');
    const er: Record<string, string> = {};
    if (!identifier) er.ident = 'Enter your phone number or email.';
    if (!password) er.pw = 'Enter your password.';
    if (Object.keys(er).length) { setErr(er); return; }
    setBusy('pw');
    try {
      const r = await api('POST /auth/portal-login', { body: { identifier, password, role: 'Patient' } });
      if (r.twoStep) { setFlow({ kind: r.twoStep.channel, dest: r.twoStep.sentTo, display: r.twoStep.sentTo, purpose: 'auth', challenge: r.twoStep.challenge }); setWait(30); go('code'); return; }
      const token = r.token ?? r.data?.token;
      if (token) await finish(token);
      else setErr({ pw: 'Sign-in succeeded, but no session token was returned.' });
    } catch (x) { setErr({ pw: msg(x, 'That phone number or email and password do not match.') }); } finally { setBusy(''); }
  };
  const onNewPass = async (e: FormEvent) => {
    e.preventDefault();
    if (!flow?.resetToken) return;
    const rule = passwordRule(pw.a);
    const er: Record<string, string> = {};
    if (pw.a.length < 8) er.pw = 'Use at least 8 characters.';
    else if (rule) er.pw = rule;
    if (pw.a !== pw.b) er.pw2 = 'The passwords do not match.';
    if (Object.keys(er).length) { setErr(er); return; }
    setBusy('np');
    try {
      const r = await api('POST /auth/otp/reset-password', { body: { resetToken: flow.resetToken, newPassword: pw.a } });
      const token = r.token ?? r.data?.token;
      if (token) await finish(token);
    } catch (x) { setErr({ pw: msg(x, 'Could not save your password.') }); } finally { setBusy(''); }
  };
  const onSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!flow?.setupToken) { setNotice({ title: 'Your verification timed out', body: 'For your security we ask you to verify again. It only takes a moment.' }); go('notice'); return; }
    const er: Record<string, string> = {};
    const fn = validateName(val('fn'), 'your first name');
    if (fn.err) er.fn = fn.err;
    const ln = validateName(val('ln'), 'your last name');
    if (ln.err) er.ln = ln.err;
    let email = flow.kind === 'email' ? flow.dest : '';
    if (flow.kind === 'phone') {
      const raw = val('semail').trim();
      if (!raw) er.semail = 'Enter your email address for booking confirmations.';
      else { const em = validateEmail(raw); if (em.err) { er.semail = em.err; if (em.fix) setFix(em.fix); } else email = em.value!; }
    }
    let phoneNumber = flow.kind === 'phone' ? flow.dest : '';
    if (flow.kind === 'email') {
      const raw = val('sphone').trim();
      if (raw) { const pr = validatePhone(inferDial(raw), raw); if (pr.err) er.sphone = pr.err; else phoneNumber = pr.dest!; }
    }
    if (!agree) er.agree = 'Tick the box to agree before you continue.';
    if (Object.keys(er).length) { setErr(er); setBanner('Fix the highlighted fields to continue.'); return; }
    setBusy('setup');
    try {
      track('account_created');
      const r = await api('POST /auth/otp/complete-setup', { body: { setupToken: flow.setupToken, firstName: fn.value!, lastName: ln.value!, email, phoneNumber } });
      const token = r.token ?? r.data?.token;
      if (token) await finish(token);
    } catch (x) {
      const code = x instanceof ApiFailure ? x.body?.error : undefined;
      if (code === 'phoneTaken') setErr({ sphone: msg(x, 'That number is already on another account.') });
      else if (code === 'emailTaken') setErr({ semail: msg(x, 'That email is already on another account.') });
      else setBanner(msg(x, 'Could not create your account.'));
    } finally { setBusy(''); }
  };

  const back = screen === 'entry' ? null : screen === 'code' ? () => go(flow?.purpose === 'reset' ? 'forgot' : flow?.google ? 'google' : flow?.kind === 'email' ? 'email' : 'entry')
    : screen === 'forgot' ? () => go('password') : screen === 'newpass' ? () => go('forgot') : () => go('entry');
  const isBusy = !!busy;
  const spin = (label: string) => <><span className="spin" aria-hidden="true" />{label}</>;
  const codeFlowEmail = flow?.kind === 'email';

  const phoneField = (
    <div className={`field ${fc('phone')}`}>
      <label htmlFor="phone">Phone number</label>
      <div className="phone">
        <div className="cc">
          <select id="cc" name="cc" aria-label="Country code" defaultValue="+234">
            <option value="+234">🇳🇬 Nigeria +234</option><option value="+233">🇬🇭 Ghana +233</option><option value="+27">🇿🇦 South Africa +27</option><option value="+44">🇬🇧 United Kingdom +44</option>
          </select>
          <span className="cc-face" aria-hidden="true"><i className="fl" /><b /><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>
        </div>
        <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="0801 234 5678" defaultValue={isMock ? '0803 000 0014' : ''} onInput={clear('phone')} />
      </div>
      {err.phone ? <div className="err" role="alert">{err.phone}</div> : null}
    </div>
  );

  if (handoff && screen !== 'notice') return <div className="wa"><div className="rq"><div className="app"><main className="app-main"><p className="lede"><span className="spin dark" aria-hidden="true" />Signing you in…</p></main></div></div></div>;

  return (
    <div className="wa">
      <div className="rq vpf" style={{ width: '100%' }}>
        <div className="shell">
          <div className="col">
            <header className="top"><a className="logo" aria-label="ResQ Health home" href={env.websiteUrl}><img src={asset('resq-logo.svg')} alt="ResQ Health" /></a></header>
            <main className="main">
              <div className="wrap">
                {back ? (
                  <button type="button" className="sign-in-back" aria-label={screen === 'code' ? 'Back' : 'Back to sign in'} onClick={back}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg>
                  </button>
                ) : null}
                {banner ? <div className="banner show err-b" role="alert">{banner}</div> : null}

                {screen === 'entry' && prefill ? (
                  <div>
                    <h1 id="h-entry" tabIndex={-1}>Create your account</h1>
                    <p className="lede">Use the number you booked with. Your booking moves into your account by itself.</p>
                    <div className="card">
                      <form onSubmit={(e) => { e.preventDefault(); void send({ kind: 'phone', dest: prefill.phone, display: formatPhone(prefill.phone), purpose: 'auth' }, 'phone'); }} noValidate>
                        <div className={`field ${fc('phone')}`}><label htmlFor="lp0">Phone number</label><div className="rel"><input id="lp0" type="text" value={formatPhone(prefill.phone)} readOnly aria-readonly="true" /><Lock /></div><div className="hint">We'll text a code to check it's yours.</div>{err.phone ? <div className="err" role="alert">{err.phone}</div> : null}</div>
                        <button className="btn primary" type="submit" disabled={isBusy}>{busy === 'phone' ? spin('Sending code…') : 'Text me a code'}</button>
                      </form>
                      <p className="fixrow"><button type="button" className="linkbtn" onClick={() => setPrefill(null)}>Use a different account</button></p>
                    </div>
                  </div>
                ) : screen === 'entry' ? (
                  <div>
                    <h1 id="h-entry" tabIndex={-1}>Welcome to ResQ.</h1>
                    <p className="lede">Sign in or create an account to keep your diagnostic appointments in one place.</p>
                    <p className="ax-line">Your diagnostic journey, all in one place.</p>
                    <div className="card">
                      <form onSubmit={onPhone} noValidate>
                        {phoneField}
                        <button className="btn primary" type="submit" disabled={isBusy}>{busy === 'phone' ? spin('Sending code…') : 'Continue'}</button>
                      </form>
                      <div className="or"><span>or</span></div>
                      <div className="stack">
                        <button type="button" className="btn sec" disabled={isBusy} onClick={() => go('email')}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 8 8 6 8-6" /></svg>Continue with email</button>
                        <button type="button" className="btn sec" disabled={isBusy} onClick={() => go('google')}><GoogleMark />Continue with Google</button>
                      </div>
                      <p className="small center" style={{ margin: '18px 0 0' }}>By continuing you agree to the <a target="_blank" rel="noopener" href={`${env.websiteUrl}/terms`}>Terms of Use</a> and <a target="_blank" rel="noopener" href={`${env.websiteUrl}/privacy`}>Privacy Policy</a>.</p>
                    </div>
                    <p className="links"><button type="button" className="linkbtn" onClick={() => go('password')}>Sign in with a password</button></p>
                    <p className="links"><a className="linkbtn" href="#/recover" onClick={(e) => { e.preventDefault(); navigate('/recover'); }}>Lost the phone you signed up with?</a></p>
                  </div>
                ) : null}

                {screen === 'email' || screen === 'google' ? (
                  <div>
                    <h1 id={`h-${screen}`} tabIndex={-1}>{screen === 'email' ? 'Continue with email' : 'Continue with Google'}</h1>
                    <p className="lede">{screen === 'email' ? 'We will send a 6-digit code to your email address.' : 'Enter the Google account you want to use with ResQ.'}</p>
                    <div className="card">
                      <form onSubmit={(e) => onEmail(e, screen === 'google')} noValidate>
                        <div className={`field ${fc(screen === 'email' ? 'email' : 'gm')}`}>
                          <label htmlFor={screen === 'email' ? 'email' : 'gm'}>{screen === 'email' ? 'Email address' : 'Google email address'}</label>
                          <input id={screen === 'email' ? 'email' : 'gm'} type="email" placeholder={screen === 'email' ? 'you@example.com' : 'you@gmail.com'} autoComplete="email" onInput={clear(screen === 'email' ? 'email' : 'gm')} />
                          {err.email || err.gm ? <div className="err" role="alert">{err.email || err.gm}</div> : null}
                        </div>
                        {fix ? <p className="fixrow"><button type="button" className="linkbtn" onClick={() => { const i = document.getElementById(screen === 'email' ? 'email' : 'gm') as HTMLInputElement; i.value = fix; setFix(''); setErr({}); }}>Use {fix}</button></p> : null}
                        <button className="btn primary" type="submit" disabled={isBusy}>{busy ? spin(screen === 'email' ? 'Sending code…' : 'Connecting…') : screen === 'email' ? 'Send code' : 'Continue'}</button>
                      </form>
                    </div>
                  </div>
                ) : null}

                {screen === 'code' && flow ? (
                  <div>
                    <h1 id="h-code" tabIndex={-1}>Enter your code</h1>
                    <p className="lede">{flow.purpose === 'reset' ? 'If there is a ResQ account for ' : 'We sent a 6-digit code to '}<strong>{flow.display}</strong>{flow.purpose === 'reset' ? `, we sent it a 6-digit code ${codeFlowEmail ? 'by email' : 'by SMS'}. It is valid for 10 minutes.` : ` ${codeFlowEmail ? 'by email' : 'by SMS'}. It is valid for 10 minutes.`}</p>
                    <div className="card">
                      <form onSubmit={onCode} noValidate>
                        <div className={`field ${fc('code')}`}>
                          <label htmlFor="code">6-digit code</label>
                          <input id="code" name="code" className="codebox" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="••••••" onInput={clear('code')} />
                          {err.code ? <div className="err" role="alert">{err.code}</div> : null}
                        </div>
                        {flow.purpose === 'auth' ? <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Remember this device<br /><span className="small">Leave this off on a shared phone or computer.</span></span></label> : null}
                        <button className="btn primary" type="submit" disabled={isBusy}>{busy === 'code' ? spin('Verifying…') : 'Verify'}</button>
                      </form>
                      <div className="resend">
                        {resends >= 3 ? <p className="small">You have used all your resends. Use the last code we sent.</p>
                          : wait > 0 ? <p className="small">You can send a new code in 0:{String(wait).padStart(2, '0')}</p>
                            : <p><button type="button" className="linkbtn" onClick={() => void onResend()}>Send a new code</button></p>}
                      </div>
                      <details className="help">
                        <summary>Didn’t get a code?</summary>
                        <ul>
                          <li>It can take a minute to arrive.</li>
                          {codeFlowEmail ? <li>Check your inbox and your spam folder.</li> : <li>Check your SMS messages.</li>}
                          <li>Check the details, or <button type="button" className="linkbtn" onClick={back ?? undefined}>{codeFlowEmail ? 'change the email' : 'change the number'}</button>.</li>
                          {flow.purpose === 'auth' ? <li><button type="button" className="linkbtn" onClick={() => go('password')}>Try another way to sign in</button></li> : null}
                        </ul>
                      </details>
                      {isMock ? <p className="small" style={{ marginTop: 12 }}>Demo code: 123456</p> : null}
                    </div>
                  </div>
                ) : null}

                {screen === 'password' ? (
                  <div>
                    <h1 id="h-password" tabIndex={-1}>Sign in with a password</h1>
                    <p className="lede">Use the phone number or email on your account.</p>
                    <div className="card">
                      <form onSubmit={onPassword} noValidate>
                        <div className={`field ${fc('ident')}`}><label htmlFor="ident">Phone number or email</label><input id="ident" type="text" placeholder="0801 234 5678 or you@example.com" autoComplete="username" onInput={clear('ident')} />{err.ident ? <div className="err" role="alert">{err.ident}</div> : null}</div>
                        <div className={`field ${fc('pw')}`}><label htmlFor="pw">Password</label><div className="rel"><input id="pw" type={showPw ? 'text' : 'password'} autoComplete="current-password" onInput={clear('pw')} style={{ paddingRight: 76 }} /><button type="button" className="eye" onClick={() => setShowPw(!showPw)}>{showPw ? 'Hide' : 'Show'}</button></div>{err.pw ? <div className="err" role="alert">{err.pw}</div> : null}</div>
                        <button className="btn primary" type="submit" disabled={isBusy}>{busy === 'pw' ? spin('Signing in…') : 'Sign in'}</button>
                      </form>
                      <p className="links" style={{ marginTop: 18 }}><button type="button" className="linkbtn" onClick={() => go('forgot')}>Forgot your password?</button></p>
                    </div>
                  </div>
                ) : null}

                {screen === 'forgot' ? (
                  <div>
                    <h1 id="h-forgot" tabIndex={-1}>Reset your password</h1>
                    <p className="lede">Enter the phone number or email on your account. We will send you a code.</p>
                    <div className="card"><form onSubmit={onForgot} noValidate>
                      <div className={`field ${fc('ident')}`}><label htmlFor="ident">Phone number or email</label><input id="ident" type="text" placeholder="0801 234 5678 or you@example.com" autoComplete="username" onInput={clear('ident')} />{err.ident ? <div className="err" role="alert">{err.ident}</div> : null}</div>
                      <button className="btn primary" type="submit" disabled={isBusy}>{busy ? spin('Sending code…') : 'Send code'}</button>
                    </form></div>
                  </div>
                ) : null}

                {screen === 'newpass' ? (
                  <div>
                    <h1 id="h-newpass" tabIndex={-1}>Choose a new password</h1>
                    <p className="lede">You will be signed in as soon as you save it.</p>
                    <div className="card"><form onSubmit={onNewPass} noValidate>
                      <div className={`field ${fc('pw')}`}><label htmlFor="pw">New password</label><div className="rel"><input id="pw" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={pw.a} onChange={(e) => { setPw({ ...pw, a: e.target.value }); setErr({}); }} style={{ paddingRight: 76 }} /><button type="button" className="eye" onClick={() => setShowPw(!showPw)}>{showPw ? 'Hide' : 'Show'}</button></div>{err.pw ? <div className="err" role="alert">{err.pw}</div> : null}</div>
                      <div className={`field ${fc('pw2')}`}><label htmlFor="pw2">Confirm new password</label><div className="rel"><input id="pw2" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={pw.b} onChange={(e) => { setPw({ ...pw, b: e.target.value }); setErr({}); }} style={{ paddingRight: 76 }} /></div>{err.pw2 ? <div className="err" role="alert">{err.pw2}</div> : null}</div>
                      <ul className="pwlist"><li className={pw.a.length >= 8 ? 'ok' : ''}>At least 8 characters</li><li className={pw.a && pw.a === pw.b ? 'ok' : ''}>Both passwords match</li></ul>
                      <button className="btn primary" type="submit" disabled={isBusy}>{busy ? spin('Saving…') : 'Save password and sign in'}</button>
                    </form></div>
                  </div>
                ) : null}

                {screen === 'setup' && flow ? (
                  <div>
                    <h1 id="h-setup" tabIndex={-1}>Set up your account</h1>
                    <p className="lede">Tell us a bit about you. You can change this later.</p>
                    <div className="card"><form onSubmit={onSetup} noValidate>
                      <div className="two">
                        <div className={`field ${fc('fn')}`}><label htmlFor="fn">First name</label><input id="fn" type="text" autoComplete="given-name" defaultValue={prefill?.firstName ?? ''} onInput={clear('fn')} />{err.fn ? <div className="err" role="alert">{err.fn}</div> : null}</div>
                        <div className={`field ${fc('ln')}`}><label htmlFor="ln">Last name</label><input id="ln" type="text" autoComplete="family-name" defaultValue={prefill?.lastName ?? ''} onInput={clear('ln')} />{err.ln ? <div className="err" role="alert">{err.ln}</div> : null}</div>
                      </div>
                      {flow.kind === 'phone' ? (
                        <>
                          <div className="field"><label htmlFor="lp">Phone number</label><div className="rel"><input id="lp" type="text" value={flow.display} readOnly aria-readonly="true" /><Lock /></div><div className="hint">Verified.</div></div>
                          <div className={`field ${fc('semail')}`}><label htmlFor="semail">Email address</label><input id="semail" type="email" placeholder="you@example.com" autoComplete="email" defaultValue={prefill?.email ?? ''} onInput={clear('semail')} />{err.semail ? <div className="err" role="alert">{err.semail}</div> : null}<div className="hint">For booking confirmations.</div></div>
                          {fix ? <p className="fixrow" style={{ marginTop: -10 }}><button type="button" className="linkbtn" onClick={() => { (document.getElementById('semail') as HTMLInputElement).value = fix; setFix(''); setErr({}); }}>Use {fix}</button></p> : null}
                        </>
                      ) : (
                        <>
                          <div className={`field ${fc('sphone')}`}><label htmlFor="sphone">Phone number <span className="opt">(optional)</span></label><input id="sphone" type="tel" placeholder="0801 234 5678" autoComplete="tel" onInput={clear('sphone')} />{err.sphone ? <div className="err" role="alert">{err.sphone}</div> : null}<div className="hint">We will not verify this now.</div></div>
                          <div className="field"><label htmlFor="le">Email address</label><div className="rel"><input id="le" type="text" value={flow.dest} readOnly aria-readonly="true" /><Lock /></div><div className="hint">{flow.google ? 'From your Google account.' : 'Verified.'}</div></div>
                        </>
                      )}
                      <div className={`field ${fc('agree')}`}><label className="check" style={{ margin: 0 }}><input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); clear('agree')(); }} /><span>I agree to the <a target="_blank" rel="noopener" href={`${env.websiteUrl}/terms`}>Terms of Use</a> and <a target="_blank" rel="noopener" href={`${env.websiteUrl}/privacy`}>Privacy Policy</a>.</span></label>{err.agree ? <div className="err" role="alert">{err.agree}</div> : null}</div>
                      <button className="btn primary" type="submit" disabled={isBusy}>{busy ? spin('Creating account…') : 'Create account'}</button>
                    </form></div>
                  </div>
                ) : null}

                {screen === 'notice' ? (
                  <div>
                    <h1 id="h-notice" tabIndex={-1}>{notice.title}</h1>
                    <p className="lede" aria-live="polite">{notice.body}</p>
                    <div className="card stack"><button type="button" className="btn primary" onClick={() => go('entry')}>Sign in</button></div>
                    <p className="links">Need help? <a href={`${env.websiteUrl}/help-centre`}>Visit the Help Centre</a></p>
                  </div>
                ) : null}
              </div>
            </main>
            <footer className="foot"><a href={`${env.websiteUrl}/help-centre`}>Help</a><a href={`${env.clinicianUrl}/sign-in`}>Doctor sign in</a></footer>
          </div>
          <Panel />
        </div>
      </div>
    </div>
  );
}

const Lock = () => <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
const GoogleMark = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6C12.3 13.5 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" /><path fill="#FBBC05" d="M10.4 28.8a14.5 14.5 0 0 1 0-9.6l-7.8-6a24 24 0 0 0 0 21.6l7.8-6z" /><path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.5-5.8c-2.1 1.4-4.7 2.3-7.7 2.3-6.3 0-11.7-4-13.6-9.8l-7.8 6C6.5 42.6 14.6 48 24 48z" /></svg>
);

/** The website's patient panel, as it is on resq-website-dusky.vercel.app/sign-in. */
function Panel() {
  const tl = (d: string) => <span className="ax-tl "><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} /></span>;
  return (
    <aside className="ax ax-pt" aria-label="About ResQ for patients">
      <div className="ax-in">
        <div className="ax-head"><span className="ax-ey"><i />Meet ResQ</span><h2>Your care, made <mark className="ax-mk">easier to navigate.</mark></h2><p>Find diagnostic services, manage appointments and stay informed about what comes next.</p></div>
        <figure className="ax-demo" role="img" aria-label="Illustration of a ResQ booking: an MRI scan listing with a confirmed appointment and its progress.">
          <svg className="ax-sk ax-sk1" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3c1.6 10 5 17 21 21-16 4-19.4 11-21 21-1.6-10-5-17-21-21C19 20 22.4 13 24 3z" fill="var(--hi)" stroke="#181962" strokeWidth="2.5" strokeLinejoin="round" /></svg>
          <svg className="ax-sk ax-sk2" viewBox="0 0 90 30" aria-hidden="true"><path d="M4 18c8-14 14-14 20 0s12 14 20 0 14-14 20 0 8 10 14 4" fill="none" stroke="#181962" strokeWidth="3.5" strokeLinecap="round" /></svg>
          <div className="ax-frame ax-tilt">
            <div className="ax-fh"><span className="ax-tl sm"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></svg></span><b>Book a scan</b></div>
            <div className="ax-photo"><img src={asset('mri-patient.jpg')} alt="" /></div>
            <div className="ax-fb">
              <div className="ax-li"><span className="ax-tl big"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" /></svg></span><div><b>MRI scan · Head</b><small>Nearby diagnostic centre</small></div><span className="ax-ch done">Confirmed</span></div>
              <div className="ax-rows"><div className="ax-row"><span>When</span><b>Thu, 10:30</b></div><div className="ax-row"><span>For</span><b>You</b></div><div className="ax-row"><span>Preparation</span><b>Nothing special</b></div></div>
              <ol className="ax-trk"><li className="done">Requested</li><li className="now">Confirmed</li><li className="">Report ready</li></ol>
            </div>
          </div>
          <div className="ax-upd ax-u1"><span className="ax-tl "><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></span><div><b>Appointment confirmed</b><span>Thu, 10:30</span></div><time>Just now</time></div>
        </figure>
        <ul className="ax-pts">
          <li>{tl('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>')}<b>Find scans</b><span>Find the right scan near you, without the runaround.</span></li>
          <li>{tl('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>')}<b>Manage appointments</b><span>Everything you have booked, and what is next, in one place.</span></li>
          <li>{tl('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3 3 0 010 5.6M18 14.8c1.9.7 3 2.4 3 5.2"/>')}<b>Book for someone else</b><span>Arrange a scan for a parent, child or friend.</span></li>
        </ul>
      </div>
    </aside>
  );
}

export type { Dial };
