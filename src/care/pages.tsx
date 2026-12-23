// Phase 4: the ongoing relationship. Updates in one place, support requests as conversations,
// and calls with a ResQ doctor from asking to booking with the letter (D113, D135).
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Consult, Notice, ProblemKind } from '../contract/portal';
import { api } from '../api/client';
import { demo } from '../api/demo';
import { describeProblem } from '../api/errors';
import { isMock } from '../lib/env';
import { contrastParam } from '../book/params';
import { usePolicy } from '../data/queries';
import { Back, ErrorPage, LoadingPage } from '../pages/common';
import { Banner, Button, ButtonLink, Chip, EmptyState, Segmented, Skeleton, useToast } from '../ui/components';
import { Icon, type IconName } from '../ui/Icon';
import { formatDate, formatRelative, formatTime } from '../lib/format';
import { refreshCases, refreshConsults, refreshNotices, useCase, useCases, useConsult, useConsults, useNotices } from './queries';
import './care.css';

/* ───────── Notifications ───────── */

const KIND_ICON: Record<Notice['kind'], IconName> = { booking: 'calendar', payment: 'card', result: 'results', support: 'chat', callback: 'phone' };

export function NoticesPage() {
  const res = useNotices();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const open = async (n: Notice) => {
    if (!n.read) void api('POST /notices/read', { body: { ids: [n.id] } }).then(refreshNotices).catch(() => {});
    navigate(n.href);
  };
  const all = async () => { setBusy(true); try { await api('POST /notices/read', { body: { all: true } }); refreshNotices(); } finally { setBusy(false); } };
  const list = res.data?.notices ?? [];
  return (
    <div className="page page-mid">
      <div className="page-head-row">
        <h1 className="display page-title" tabIndex={-1}>Updates</h1>
        {res.data?.unread ? <Button variant="quiet" size="sm" loading={busy} onClick={() => void all()}>Mark all as read</Button> : null}
      </div>
      {res.loading ? <Skeleton h={220} r={16} /> : !res.data ? <ErrorPage error={res.error} onRetry={res.reload} /> : !list.length ? (
        <EmptyState icon="bell" title="No updates yet" body="When something changes with a booking, a result, a payment or a support request, it shows here too." />
      ) : (
        <ul className="notice-list">
          {list.map((n) => (
            <li key={n.id}>
              <button type="button" className={`notice${n.read ? '' : ' unread'}`} onClick={() => void open(n)}>
                <span className="notice-ic"><Icon name={KIND_ICON[n.kind]} size={18} /></span>
                <span className="notice-main"><b>{n.title}</b><span className="muted small">{n.body}</span><span className="muted small">{formatRelative(n.at)}</span></span>
                {n.read ? null : <span className="notice-dot" aria-label="New" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">We also send these by text{res.data ? ', and by email or WhatsApp if you turned them on in Notifications' : ''}.</p>
    </div>
  );
}

/* ───────── Support requests ───────── */

const STATUS: Record<string, { label: string; tone: 'progress' | 'done' | 'attention' }> = {
  open: { label: 'Open', tone: 'progress' }, with_centre: { label: 'With the centre', tone: 'progress' }, resolved: { label: 'Resolved', tone: 'done' },
};

export function SupportListPage() {
  const res = useCases();
  return (
    <div className="page page-mid">
      <Back to="/account" label="Account" />
      <div className="page-head-row">
        <h1 className="display page-title" tabIndex={-1}>Support requests</h1>
        <ButtonLink to="/support/new" variant="secondary" size="sm" icon="plus">Ask a question</ButtonLink>
      </div>
      {res.loading ? <Skeleton h={200} r={16} /> : !res.data ? <ErrorPage error={res.error} onRetry={res.reload} /> : !res.data.length ? (
        <EmptyState icon="chat" title="No requests yet" body="For a problem with a booking, open it and choose Report a problem. For anything else, ask a question." />
      ) : (
        <ul className="money-list">
          {res.data.map((c) => {
            const last = c.messages?.at(-1);
            const st = STATUS[c.status]!;
            return (
              <li key={c.id}>
                <Link to={`/support/${c.id}`}>
                  <span><b>{c.title}</b></span>
                  <span><Chip size="sm" tone={st.tone}>{st.label}</Chip></span>
                  <span className="muted small">{c.reference} · {last ? `${last.from === 'resq' ? 'ResQ' : 'You'}: ${last.text.slice(0, 70)}${last.text.length > 70 ? '…' : ''}` : formatDate(c.createdAt)}</span>
                  <span className="muted small">{formatRelative(last?.at ?? c.createdAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const QUESTION_KINDS: [ProblemKind, string][] = [['payment', 'A payment or refund'], ['other', 'My account or something else']];

export function SupportNewPage() {
  const navigate = useNavigate();
  const policy = usePolicy().data;
  const [kind, setKind] = useState<ProblemKind>('other');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setErr('');
    try { const r = await api('POST /support', { body: { kind, note: note.trim() } }); refreshCases(); navigate(`/support/${r.case.id}`, { replace: true }); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  return (
    <div className="page page-narrow">
      <Back to="/support" label="Support requests" />
      <h1 className="display page-title" tabIndex={-1}>Ask a question</h1>
      <p className="lead">We reply within {policy?.supportReplyHours ?? 2} working hours. For a problem with a booking, open the booking and choose Report a problem.</p>
      <form className="card pad stack" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="field"><span className="field-label">About</span><Segmented full label="About" value={kind} onChange={setKind} options={QUESTION_KINDS.map(([value, label]) => ({ value, label }))} /></div>
        <div className="field">
          <label htmlFor="snote">Your question</label>
          <textarea id="snote" rows={5} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {err ? <p className="field-err" role="alert">{err}</p> : null}
        <Button type="submit" variant="primary" loading={busy} disabled={note.trim().length < 5}>Send</Button>
      </form>
    </div>
  );
}

const STARS = [1, 2, 3, 4, 5];

export function SupportCasePage() {
  const { id } = useParams();
  const res = useCase(id);
  const toast = useToast();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [reopen, setReopen] = useState(false);
  const [stars, setStars] = useState(0);
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const c = res.data;
  const st = STATUS[c.status]!;
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setErr('');
    try { await fn(); refreshCases(); await res.reload(); setText(''); setPhoto(''); setReopen(false); if (done) toast({ tone: 'done', title: done, body: '' }); }
    catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); }
  };
  const resolved = c.status === 'resolved';
  return (
    <div className="page page-narrow">
      <Back to="/support" label="Support requests" />
      <header className="stack-sm">
        <Chip size="sm" tone={st.tone}>{st.label}</Chip>
        <h1 className="display page-title" tabIndex={-1}>{c.title}</h1>
        <p className="muted">{c.reference} · opened {formatDate(c.createdAt)}{c.bookingId ? <> · <Link to={`/bookings/${c.bookingId}`}>the booking</Link></> : null}</p>
      </header>
      {!resolved ? <Banner tone="progress" icon="clock">We'll reply by {formatTime(c.replyBy)}{formatDate(c.replyBy) !== formatDate(new Date()) ? `, ${formatDate(c.replyBy)}` : ''}. We also text you when we do.</Banner> : null}
      <ol className="convo" aria-label="Conversation">
        {(c.messages ?? []).map((m) => (
          <li key={m.id} className={`msg msg-${m.from}`}>
            <span className="msg-who">{m.from === 'resq' ? 'ResQ support' : 'You'} · {formatRelative(m.at)}</span>
            {m.text ? <p>{m.text}</p> : null}
            {m.photoName ? <p className="muted small"><Icon name="camera" size={14} /> {m.photoName}</p> : null}
          </li>
        ))}
      </ol>
      {!resolved ? (
        <form className="card pad stack-sm" onSubmit={(e) => { e.preventDefault(); void run(() => api('POST /support/:id/messages', { params: { id: c.id }, body: { text: text.trim(), photoName: photo || undefined } })); }}>
          <label htmlFor="reply" className="field-label">Reply</label>
          <textarea className="care-ta" id="reply" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="ask-acts">
            <label className="file-pick"><Icon name="camera" size={18} /><span>{photo || 'Add a photo'}</span><input type="file" accept="image/*,application/pdf" onChange={(e) => setPhoto(e.target.files?.[0]?.name ?? '')} /></label>
            <Button type="submit" variant="primary" loading={busy} disabled={!text.trim() && !photo}>Send</Button>
          </div>
        </form>
      ) : (
        <section className="card pad stack-sm">
          {c.rating ? <p>You rated this {c.rating.stars} out of 5. Thank you.</p> : (
            <>
              <h2 className="h3">How did we do?</h2>
              <div className="star-pick" role="radiogroup" aria-label="Your rating">
                {STARS.map((s) => <button key={s} type="button" role="radio" aria-checked={stars === s} aria-label={`${s} star${s > 1 ? 's' : ''}`} className={s <= stars ? 'on' : ''} onClick={() => setStars(s)}><Icon name="star" size={28} /></button>)}
              </div>
              <Button variant="secondary" size="sm" disabled={!stars} loading={busy} onClick={() => void run(() => api('POST /support/:id/rate', { params: { id: c.id }, body: { stars } }), 'Thanks for rating us')}>Send rating</Button>
            </>
          )}
          {reopen ? (
            <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); void run(() => api('POST /support/:id/reopen', { params: { id: c.id }, body: { text: text.trim() } }), 'Reopened'); }}>
              <label htmlFor="ro" className="field-label">What's still wrong?</label>
              <textarea className="care-ta" id="ro" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" variant="primary" loading={busy} disabled={text.trim().length < 3}>Reopen</Button>
            </form>
          ) : <button type="button" className="link-btn" onClick={() => setReopen(true)}>Still not sorted? Reopen this request</button>}
        </section>
      )}
      {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      {isMock && !resolved ? <details className="demo"><summary>Demo: what support does</summary><div className="demo-acts"><Button size="sm" variant="secondary" onClick={() => void run(() => demo(`/support/${c.id}/resolve`))}>Support resolves it</Button></div></details> : null}
    </div>
  );
}

/* ───────── Calls with a ResQ doctor ───────── */

const WHEN: Record<Consult['when'], string> = { any: 'Soonest', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };
const CSTATUS: Record<Consult['status'], { label: string; tone: 'progress' | 'done' | 'attention' | 'neutral' }> = {
  waiting: { label: 'Waiting for the call', tone: 'progress' }, called: { label: 'Called', tone: 'done' }, missed: { label: 'Missed', tone: 'attention' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export function ConsultsPage() {
  const res = useConsults();
  return (
    <div className="page page-mid">
      <Back to="/account" label="Account" />
      <div className="page-head-row">
        <h1 className="display page-title" tabIndex={-1}>Calls with a ResQ doctor</h1>
        <ButtonLink to="/consult" variant="secondary" size="sm" icon="plus">Ask for a call</ButtonLink>
      </div>
      {res.loading ? <Skeleton h={160} r={16} /> : !res.data ? <ErrorPage error={res.error} onRetry={res.reload} /> : !res.data.length ? (
        <EmptyState icon="phone" title="No calls yet" body="A ResQ doctor can call you, free, and write a request letter if a scan or test is right for you." />
      ) : (
        <ul className="money-list">
          {res.data.map((k) => (
            <li key={k.id}><Link to={`/consults/${k.id}`}>
              <span><b>{k.concern.slice(0, 60)}{k.concern.length > 60 ? '…' : ''}</b></span>
              <span><Chip size="sm" tone={CSTATUS[k.status].tone}>{k.outcome === 'letter' ? 'Letter ready' : CSTATUS[k.status].label}</Chip></span>
              <span className="muted small">Asked {formatDate(k.createdAt)}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ConsultStatusPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const k = params.get('k');
  const navigate = useNavigate();
  const res = useConsult(id, k);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const c = res.data;
  const q = k ? { k } : {};
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); refreshConsults(); await res.reload(); } catch (e) { setErr(describeProblem(e).detail); } finally { setBusy(false); } };
  const book = c.letter ? `/find?type=${encodeURIComponent(c.letter.scanType)}&parts=${encodeURIComponent(c.letter.bodyParts.join(','))}${c.letter.contrast ? `&contrast=${contrastParam(c.letter.contrast)}` : ''}&letter=${c.letter.fileId}` : '';
  return (
    <div className="page page-narrow">
      {k ? null : <Back to="/consults" label="Calls with a ResQ doctor" />}
      <header className="stack-sm">
        <Chip size="sm" tone={CSTATUS[c.status].tone}>{CSTATUS[c.status].label}</Chip>
        <h1 className="display page-title" tabIndex={-1}>{c.status === 'waiting' ? 'A doctor will call you' : c.outcome === 'letter' ? 'Your request letter is ready' : c.status === 'missed' ? 'We missed you' : c.status === 'cancelled' ? 'Call cancelled' : 'Notes from your call'}</h1>
        <p className="muted">"{c.concern}"</p>
      </header>
      {c.status === 'waiting' ? (
        <section className="card pad stack">
          <p>{c.when === 'any' ? `Usually by ${formatTime(c.callBy)}.` : `In the ${c.when}.`} The call is free and comes from a ResQ number.</p>
          <div className="field"><span className="field-label">Best time to call</span>
            <Segmented full label="Best time to call" value={c.when} onChange={(v) => void run(() => api('PUT /consults/:id', { params: { id: c.id }, query: q, body: { when: v } }))} options={(Object.keys(WHEN) as Consult['when'][]).map((v) => ({ value: v, label: WHEN[v] }))} />
          </div>
          <Button variant="quiet" loading={busy} onClick={() => void run(() => api('POST /consults/:id/cancel', { params: { id: c.id }, query: q }))}>Cancel the call</Button>
        </section>
      ) : null}
      {c.status === 'called' ? (
        <section className="card pad stack">
          {c.doctorName ? <p className="muted small">{c.doctorName}, ResQ</p> : null}
          {c.summary ? <p>{c.summary}</p> : null}
          {c.letter ? <>
            <p className="small"><Icon name="report" size={16} /> {c.letter.name}. It goes with your booking, so the centre sees it.</p>
            <ButtonLink to={book} variant="primary" size="lg">Book with this letter</ButtonLink>
          </> : null}
        </section>
      ) : null}
      {c.status === 'missed' || c.status === 'cancelled' ? (
        <Button variant="primary" loading={busy} onClick={() => void run(async () => { const r = await api('POST /consults/:id/again', { params: { id: c.id }, query: q }); navigate(`/consults/${r.consult.id}${k ? `?k=${r.key}` : ''}`, { replace: true }); })}>Ask for a call again</Button>
      ) : null}
      {err ? <Banner tone="danger" icon="alert">{err}</Banner> : null}
      <Banner icon="info">Not for emergencies. If it's urgent, go to the nearest hospital or call 112.</Banner>
      {isMock && c.status === 'waiting' ? (
        <details className="demo"><summary>Demo: what the doctor does</summary><div className="demo-acts">
          <Button size="sm" variant="secondary" onClick={() => void run(() => demo(`/consults/${c.id}/letter`))}>Doctor calls and writes a letter</Button>
          <Button size="sm" variant="secondary" onClick={() => void run(() => demo(`/consults/${c.id}/no_scan`))}>Doctor calls: no scan needed</Button>
          <Button size="sm" variant="secondary" onClick={() => void run(() => demo(`/consults/${c.id}/missed`))}>Call missed</Button>
        </div></details>
      ) : null}
    </div>
  );
}
