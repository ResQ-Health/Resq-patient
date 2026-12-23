// Results: every report in one place, by person, opened through a short-lived link (never a public URL).
// A visit can have several reports, arriving at different times; an amended report keeps its earlier versions.
// To share a report, you download it and send it yourself (D132).
import { track } from '../lib/telemetry';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Booking } from '../contract/portal';
import { actions, longDay, visitTitle } from '../domain/booking';
import { refreshBookings, useBooking, useBookings } from '../data/queries';
import { api } from '../api/client';
import { describeProblem } from '../api/errors';
import { useSession } from '../session/session';
import { AccountNeeded, Back, useIsGuest, LoadingPage, ErrorPage } from '../pages/common';
import { Banner, Button, ButtonLink, Chip, EmptyState, Skeleton } from '../ui/components';
import { MedIcon, scanIcon } from '../ui/MedIcon';
import { Icon } from '../ui/Icon';
import { formatDate, formatRelative } from '../lib/format';
import { hasGuestPasses } from '../api/guest';
import './results.css';
import { PhotoHeader } from '../ui/brand';
import { useScanPhoto } from '../ui/useScanPhoto';

const who = (b: Booking) => `${b.person.firstName} ${b.person.lastName}`;
const unseen = (b: Booking) => (b.reports?.length ? b.reports.some((r) => !r.viewedAt) : !b.report?.viewedAt);

export function ResultsPage() {
  const { state, goSignIn, account } = useSession();
  const navigate = useNavigate();
  const bookings = useBookings();
  const [person, setPerson] = useState<string>('all');
  const guest = state.status === 'signed-out' && hasGuestPasses();
  if (state.status === 'signed-out' && !guest) {
    return <div className="page page-narrow"><EmptyState icon="results" title="Your results live here" body="Sign in with your phone number to see them." action={<Button variant="primary" onClick={() => { const to = goSignIn('/results'); if (to) navigate(to); }}>Sign in</Button>} /></div>;
  }
  const all = (bookings.data ?? []).filter((b) => ['scanned', 'report_ready'].includes(b.state));
  const people = [...new Set(all.map(who))];
  const list = person === 'all' ? all : all.filter((b) => who(b) === person);
  const ready = list.filter((b) => b.state === 'report_ready').sort((a, b) => (b.report?.readyAt ?? '').localeCompare(a.report?.readyAt ?? ''));
  const fresh = ready.filter(unseen);
  const coming = list.filter((b) => b.state === 'scanned');
  const me = account ? `${account.firstName} ${account.lastName}` : '';
  // Ready results by month, newest first.
  const months = ready.reduce<[string, Booking[]][]>((acc, b) => {
    const k = b.report?.readyAt ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(b.report.readyAt)) : 'Earlier';
    const g = acc.find(([m]) => m === k);
    if (g) g[1].push(b); else acc.push([k, [b]]);
    return acc;
  }, []);
  return (
    <div className="page page-wide results-pg">
      <header className="res-top">
        <div>
          <h1 className="display page-title" tabIndex={-1}>Results</h1>
          <p className="lead">Your reports in one place. Only you can open them.</p>
        </div>
        {people.length > 1 ? (
          <div className="people-pick" role="group" aria-label="Whose results">
            {['all', ...people].map((p) => <button key={p} type="button" className={`chip-btn${person === p ? ' on' : ''}`} aria-pressed={person === p} onClick={() => setPerson(p)}>{p === 'all' ? 'Everyone' : p === me ? 'You' : p.split(' ')[0]}</button>)}
          </div>
        ) : null}
      </header>
      {bookings.loading ? <Skeleton h={120} r={24} /> : null}

      {fresh.length ? (
        <section aria-labelledby="new-h" className="res-fresh">
          <h2 id="new-h" className="visually-hidden">New results</h2>
          {fresh.map((b) => (
            <Link key={b.id} to={`/results/${b.id}`} className="res-feature lift">
              <span className="res-feature-body">
                <span className="res-new">New</span>
                <span className="res-feature-t">{visitTitle(b.scan)}</span>
                <span className="muted">{b.bookedBy ? `For ${who(b)} · ` : ''}{b.centre?.name} · ready {formatRelative(b.report?.readyAt ?? '')}</span>
                <span className="res-feature-go">View results <Icon name="arrowRight" size={16} /></span>
              </span>
            </Link>
          ))}
        </section>
      ) : null}

      <div className="res-cols">
        <section aria-labelledby="all-h" className="res-all">
          <h2 id="all-h" className="h2">All results</h2>
          {months.map(([m, items]) => (
            <div key={m} className="res-month">
              <h3 className="res-month-h">{m}</h3>
              <ul className="res-flat">
                {items.map((b) => (
                  <li key={b.id}>
                    <Link className="res-row" to={`/results/${b.id}`}>
                      <span className="res-th res-th-ic" aria-hidden="true"><MedIcon name={scanIcon(b.scan.scanType)} size={22} /></span>
                      <span className="res-main"><b>{visitTitle(b.scan)}</b><span className="muted">{b.bookedBy ? `For ${who(b)} · ` : ''}{b.centre?.name} · {formatDate(b.report?.readyAt)}{b.reports?.some((r) => r.status === 'amended') ? ' · amended' : ''}</span></span>
                      {unseen(b) ? <span className="res-new">New</span> : null}
                      <Icon name="chevronRight" size={18} className="row-chev" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!bookings.loading && !ready.length ? <p className="muted">No results yet. When a centre sends your report, it appears here and we text you.</p> : null}
        </section>

        <aside aria-labelledby="coming-h" className="res-coming">
          <h2 id="coming-h" className="h2">On the way</h2>
          {coming.length ? (
            <ul className="res-flat">
              {coming.map((b) => {
                const late = !!b.report?.expectedBy && Date.parse(b.report.expectedBy) < Date.now();
                return (
                  <li key={b.id} className="res-row res-wait">
                    <span className="res-ic pulse"><Icon name="clock" size={18} /></span>
                    <span className="res-main">
                      <b>{visitTitle(b.scan)}</b>
                      <span className="muted">{b.bookedBy ? `For ${who(b)} · ` : ''}{b.centre?.name}{b.report?.expectedBy && !late ? ` · expected by ${longDay(b.report.expectedBy.slice(0, 10))}` : b.report?.turnaroundHours && !late ? ` · usually within ${b.report.turnaroundHours} hours` : ''}</span>
                      {late ? <span className="small">Taking longer than expected. <Link to={`/bookings/${b.id}/problem?kind=report_late`}>Tell us</Link> and we'll chase the centre.</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">Nothing on the way. After a visit, the report shows here while the centre prepares it.</p>}
          {!ready.length && !coming.length && !bookings.loading ? <ButtonLink to="/find" variant="secondary">Book a scan or test</ButtonLink> : null}
        </aside>
      </div>
    </div>
  );
}

function saveText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function ResultPage() {
  const photo = useScanPhoto();
  const { id } = useParams();
  const res = useBooking(id);
  const [pick, setPick] = useState<{ reportId?: string; version?: number }>({});
  const [report, setReport] = useState<{ fileName: string; text: string[]; url: string; reportId?: string; version?: number } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [imgErr, setImgErr] = useState('');
  const guest = useIsGuest(res.data);
  useEffect(() => {
    if (!id || !res.data || guest) return;
    setReport(null);
    api('GET /bookings/:id/report', { params: { id }, query: { ...(pick.reportId ? { reportId: pick.reportId } : {}), ...(pick.version ? { version: pick.version } : {}) } })
      .then((r) => { track('results_opened'); setReport(r); refreshBookings(); }).catch(setErr);
  }, [id, !!res.data, guest, pick.reportId, pick.version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (res.loading) return <LoadingPage />;
  if (!res.data) return <ErrorPage error={res.error} onRetry={res.reload} />;
  const b = res.data;
  const reports = b.reports ?? [];
  const current = reports.find((r) => r.id === (report?.reportId ?? pick.reportId)) ?? reports[0];
  const latest = current?.versions?.[0]?.version ?? 1;
  const can = actions(b);
  const download = () => {
    if (!report) return;
    if (report.url && !report.url.startsWith('#')) { window.location.assign(report.url); return; }
    saveText(report.fileName.replace(/\.pdf$/, '.txt'), `${report.text.join('\n\n')}\n\n${b.centre?.name ?? ''}\nResQ reference ${b.reference}\n`);
  };
  const image = async (imageId: string) => {
    setImgErr('');
    try {
      const r = await api('GET /bookings/:id/images/:imageId', { params: { id: b.id, imageId } });
      if (!r.url.startsWith('#')) { window.location.assign(r.url); return; }
      saveText(`${r.fileName}.txt`, `Demo: the real file (${r.fileName}) downloads from a link that lasts 15 minutes.`);
    } catch (e) { setImgErr(describeProblem(e).detail); }
  };
  return (
    <div className="page page-mid result">
      <Back to="/results" label="Results" />
      <PhotoHeader photo={photo(b.scan.scanType)}>
        <h1 className="display page-title" tabIndex={-1}>{visitTitle(b.scan)}</h1>
        {b.bookedBy ? <span className="for-tag">For {who(b)}</span> : null}
        <p className="lead">{b.centre?.name}{b.report?.readyAt ? ` · ready ${formatRelative(b.report.readyAt)}` : ''}</p>
      </PhotoHeader>
      {guest ? <AccountNeeded booking={b} what="Your results are ready" /> : null}

      {reports.length > 1 ? (
        <div className="people-pick" role="tablist" aria-label="Reports from this visit">
          {reports.map((r) => <button key={r.id} type="button" role="tab" aria-selected={current?.id === r.id} className={`chip-btn${current?.id === r.id ? ' on' : ''}`} onClick={() => setPick({ reportId: r.id })}>{r.title}{!r.viewedAt ? ' · new' : ''}</button>)}
        </div>
      ) : null}

      {current?.status === 'amended' && current.versions?.length ? (
        <div className="stack-sm amend">
          <p className="small"><Chip size="sm" tone="attention">Amended</Chip> {current.versions[0]!.reason ?? 'The centre updated this report'} on {formatDate(current.versions[0]!.at)}. The earlier version is kept.</p>
          <div className="people-pick" role="group" aria-label="Versions">
            {current.versions.map((v) => <button key={v.version} type="button" className={`chip-btn${(report?.version ?? latest) === v.version ? ' on' : ''}`} aria-pressed={(report?.version ?? latest) === v.version} onClick={() => setPick({ reportId: current.id, version: v.version })}>{v.version === latest ? 'Latest' : `Version ${v.version}, ${formatDate(v.at)}`}</button>)}
          </div>
        </div>
      ) : null}

      {err ? <Banner tone="stopped" icon="alert">{describeProblem(err).detail}</Banner> : null}
      {!report && !err && !guest ? <Skeleton h={260} r={20} /> : null}
      {report ? (
        <>
          <article className="report card pad" aria-label="Report">
            {report.text.map((line, i) => (i === 0 ? <h2 key={i} className="h3">{line}</h2> : <p key={i}>{line}</p>))}
          </article>
          <div className="more-acts">
            <Button variant="primary" icon="download" onClick={download}>Download report</Button>
            <Button variant="quiet" icon="print" onClick={() => window.print()}>Print</Button>
          </div>
          {current?.images?.length ? (
            <section className="card pad stack-sm" aria-labelledby="img-h">
              <h2 id="img-h" className="h3">Images</h2>
              <ul className="img-list">
                {current.images.map((im) => (
                  <li key={im.id}>
                    <span><b>{im.name}</b><span className="muted small"> · {im.type === 'application/dicom' ? 'for a doctor\u2019s viewer' : 'opens on any device'} · {(im.size / 1_000_000).toFixed(1)} MB</span></span>
                    <Button size="sm" variant="secondary" icon="download" onClick={() => void image(im.id)}>Download</Button>
                  </li>
                ))}
              </ul>
              {imgErr ? <p className="field-err" role="alert">{imgErr}</p> : null}
            </section>
          ) : null}
          <Banner icon="info">{b.referral ? `Dr ${b.referral.doctorName} has a copy too. ` : ''}To share it with a doctor, download it and send it yourself. Talk to them about what your results mean for you.</Banner>
          <section className="card pad stack-sm">
            <h2 className="h3">Questions about your results?</h2>
            <p className="muted">A ResQ doctor can call you, free, to talk them through and what to do next.</p>
            <div><ButtonLink to={`/consult?about=${b.id}&title=${encodeURIComponent(visitTitle(b.scan))}`} variant="secondary" icon="phone">Talk to a ResQ doctor about this</ButtonLink></div>
          </section>
        </>
      ) : null}

      {b.collect && !guest ? (
        <section className="card pad stack-sm" aria-labelledby="col-h">
          <h2 id="col-h" className="h3">To collect in person</h2>
          <p>{b.collect.items.join(', ')}{b.collect.readyFrom ? `, ready from ${formatDate(b.collect.readyFrom)}` : ''}.</p>
          <p className="muted small">{b.collect.where}. {b.collect.hours}. Bring a photo ID and your booking reference, {b.reference}.</p>
          {b.collect.collectedAt ? <Chip size="sm" tone="done">Collected {formatDate(b.collect.collectedAt)}</Chip> : null}
        </section>
      ) : null}

      {can.review && !b.review && !guest ? <p className="small"><Link to={`/bookings/${b.id}#rv-h`}>How was {b.centre?.name}? Leave a review</Link></p> : null}
    </div>
  );
}
