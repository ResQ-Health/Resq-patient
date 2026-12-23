// Phase 5 in the account: saved places (for distances), devices signed in, and two-step sign-in.
import { useEffect, useState } from 'react';
import type { SessionInfo } from '../contract/portal';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { Back } from '../pages/common';
import { Banner, Button, EmptyState, List, ListRow, Segmented, Sheet, TextField, useToast } from '../ui/components';
import { Icon } from '../ui/Icon';
import { formatRelative } from '../lib/format';
import { PlaceSearch } from '../book/where';
import type { PlaceHit } from '../contract/portal';

export function PlacesPage() {
  const { account, updateAccount } = useSession();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ label: '', street: '' });
  const [at, setAt] = useState<PlaceHit | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const places = account.places ?? [];
  const add = async () => {
    setBusy(true); setErr('');
    try { updateAccount((await api('POST /auth/me/places', { body: { label: f.label.trim(), area: at!.name, city: at!.detail.split(',')[0], street: f.street.trim() || undefined, lat: at!.lat, lng: at!.lng } })).account); setOpen(false); setF({ label: '', street: '' }); setAt(null); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const remove = async (id: string) => { try { updateAccount((await api('DELETE /auth/me/places/:placeId', { params: { placeId: id } })).account); } catch (e) { setErr(describeProblem(e).detail); } };
  return (
    <div className="page page-narrow">
      <Back to="/account" label="Account" />
      <h1 className="display page-title" tabIndex={-1}>Saved places</h1>
      <p className="muted">Home, work, a parent's home, in any city. When you search, choose it under Near and centres are sorted by distance from there.</p>
      {places.length ? (
        <List label="Places">
          {places.map((p) => <ListRow key={p.id} leading={<Icon name="pin" />} title={p.label} subtitle={[p.street, p.area].filter(Boolean).join(', ')} trailing={<Button size="sm" variant="quiet" onClick={() => void remove(p.id)} aria-label={`Remove ${p.label}`}>Remove</Button>} />)}
        </List>
      ) : <EmptyState icon="pin" title="No places yet" body="Add one, and pick it when you search." />}
      <Button variant="secondary" icon="plus" onClick={() => setOpen(true)}>Add a place</Button>
      {err && !open ? <p className="field-err" role="alert">{err}</p> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title="Add a place">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <TextField label="Name" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="For example: Home, Work, Mum's" maxLength={30} />
          <div className="field">
            <span className="field-label">Where</span>
            {at ? (
              <div className="place-chosen"><Icon name="pin" size={18} /><span><b>{at.name}</b><span className="muted small"> · {at.detail}</span></span><button type="button" className="link-btn small" onClick={() => setAt(null)}>Change</button></div>
            ) : <PlaceSearch label="Search a city, area or address" onPick={setAt} />}
          </div>
          <TextField label="Street" optional value={f.street} onChange={(e) => setF({ ...f, street: e.target.value })} autoComplete="off" hint="Only for you to recognise it." />
          {err ? <p className="field-err" role="alert">{err}</p> : null}
          <div><Button type="submit" variant="primary" loading={busy} disabled={!f.label.trim() || !at}>Save</Button></div>
        </form>
      </Sheet>
    </div>
  );
}

/** Devices signed in to your account; sign one out, or all the others. */
export function Devices() {
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const [busy, setBusy] = useState('');
  const toast = useToast();
  useEffect(() => {
    api('GET /auth/me/sessions', { headers: { 'X-Device': deviceName() } }).then((r) => setList(r.sessions)).catch(() => setList([]));
  }, []);
  const out = async (id: string) => {
    setBusy(id);
    try { setList((await api('DELETE /auth/me/sessions/:sessionId', { params: { sessionId: id }, headers: { 'X-Device': deviceName() } })).sessions); toast({ tone: 'done', title: id === 'others' ? 'Signed out of the other devices' : 'Signed out of that device' }); }
    finally { setBusy(''); }
  };
  if (!list) return null;
  const others = list.filter((x) => !x.current);
  return (
    <section className="stack-sm" aria-labelledby="dv-h">
      <h2 id="dv-h" className="h3">Where you're signed in</h2>
      <ul className="changes card pad">
        {list.map((s) => (
          <li key={s.id}>
            <b>{s.device}{s.current ? <span className="muted"> · this device</span> : null}</b>
            <span className="muted small">{s.place} · {s.current ? 'now' : formatRelative(s.lastSeen)}</span>
            {!s.current ? <Button size="sm" variant="quiet" loading={busy === s.id} onClick={() => void out(s.id)}>Sign out</Button> : null}
          </li>
        ))}
      </ul>
      {others.length > 1 ? <Button variant="secondary" size="sm" loading={busy === 'others'} onClick={() => void out('others')}>Sign out of all other devices</Button> : null}
      <p className="muted small">Don't recognise one? Sign it out and change your password.</p>
    </section>
  );
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'A browser';
  const os = /Android/.test(ua) ? 'an Android phone' : /iPhone/.test(ua) ? 'an iPhone' : /iPad/.test(ua) ? 'an iPad' : /Mac OS/.test(ua) ? 'a Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'a device';
  return `${browser} on ${os}`;
}

/** Two-step sign-in: a code after your password. Phone codes stay as they are (they are already a code). */
export function TwoStep() {
  const { account, updateAccount } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'phone' | 'email'>('phone');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const on = !!account.twoStep?.on;
  const run = async (body: { on: boolean; channel?: 'phone' | 'email'; code?: string }) => {
    setBusy(true); setErr('');
    try {
      const r = await api('POST /auth/me/two-step', { body });
      if (r.sentTo) { setSent(r.sentTo); return; }
      if (r.account) updateAccount(r.account);
      setOpen(false); setSent(''); setCode('');
      toast({ tone: 'done', title: body.on ? 'Two-step sign-in is on' : 'Two-step sign-in is off' });
    } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <section className="card pad stack-sm">
      <div className="switch-row"><span><b>Two-step sign-in</b><small>{on ? `On. After your password, we send a code to your ${account.twoStep?.channel === 'email' ? 'email' : 'phone'}.` : 'After your password, a code too. Recommended if you sign in with a password.'}</small></span>
        <Button size="sm" variant={on ? 'quiet' : 'secondary'} loading={busy && !open} onClick={() => (on ? void run({ on: false }) : setOpen(true))}>{on ? 'Turn off' : 'Turn on'}</Button>
      </div>
      {!account.hasPassword && !on ? <p className="muted small">You sign in with a code already. This matters once you set a password.</p> : null}
      <Sheet open={open} onClose={() => { setOpen(false); setSent(''); }} title="Turn on two-step sign-in">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(sent ? { on: true, channel, code } : { on: true, channel }); }}>
          {!sent ? (
            <div className="field"><span className="field-label">Send codes to</span>
              <Segmented full label="Send codes to" value={channel} onChange={setChannel} options={[{ value: 'phone', label: 'My phone' }, { value: 'email', label: 'My email' }]} />
            </div>
          ) : (
            <>
              <p>We sent a code to {sent}. Enter it to turn this on.</p>
              <TextField label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </>
          )}
          {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
          <Button type="submit" variant="primary" full loading={busy} disabled={!!sent && code.length !== 6}>{sent ? 'Turn on' : 'Send a code'}</Button>
        </form>
      </Sheet>
    </section>
  );
}
