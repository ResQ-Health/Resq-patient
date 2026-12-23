// The booking guide: the whole journey on one calm page, in plain words, with the rules from policy (D93).
// Clinical preparation is not written here: each booking shows what its centre asks for (O24).
import { Link } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { usePolicy } from '../data/queries';
import { ButtonLink } from '../ui/components';
import { MedIcon, type MedIconName } from '../ui/MedIcon';
import { Watermark } from '../ui/brand';
import './guide.css';

export function GuidePage() {
  const p = usePolicy().data;
  const late = p?.lateWindowHours ?? 24;
  const parts: { icon: MedIconName; title: string; points: string[]; link?: { to: string; label: string } }[] = [
    { icon: 'mri', title: 'Find the right scan or test', points: [
      'Search by name, or choose the kind of scan and the part of the body.',
      'Have a request letter? Snap it and we suggest what it asks for. You confirm before searching.',
      "No letter, or not sure? A ResQ doctor can call you, free, and write one if a scan is right for you.",
    ], link: { to: '/consult', label: 'Ask for a call' } },
    { icon: 'pin', title: 'Choose a centre and time', points: [
      'Every centre shows its real price, its soonest free times and how far it is.',
      'Instant booking centres confirm at once. Others answer within a day.',
      'Compare up to three centres side by side before you choose.',
    ] },
    { icon: 'idcard', title: 'Pay once the centre accepts', points: [
      "You're never charged before the centre says yes. If they can't take you, nothing is paid and we show you other centres.",
      'The transaction fee is shown as its own line before you pay. A discount code lowers the scan price, not the fee.',
      `After a centre accepts you have until the pay-by time (usually ${p?.payByHours ?? 12} hours) to pay. Someone else can pay for you with a link.`,
    ] },
    { icon: 'letter', title: 'Get ready', points: [
      'Your booking shows any preparation your centre asks for. Follow it, and ask the centre if anything is unclear.',
      'Bring a photo ID, your request letter if you have one, and any earlier scans or results.',
      "Arrive 15 minutes early. Running late? Tell the centre from your booking.",
    ] },
    { icon: 'check', title: 'On the day', points: [
      'Show your check-in pass at reception. It is on your booking, and works without data.',
      'We remind you the day before and two hours before, with directions.',
    ] },
    { icon: 'lab', title: 'Your results', points: [
      'Results arrive in the Results tab, and we text you when they do.',
      'If your doctor referred you, they get a copy too. You can download yours and share it yourself.',
    ] },
    { icon: 'contact', title: 'Changes and cancelling', points: [
      `Up to ${late} hours before: change or cancel free, and get the full scan price back.`,
      `Within ${late} hours: one free change of time; if you cancel, ${p?.lateCancelPercent ?? 10}% is kept.`,
    ], link: { to: '/help', label: 'More answers in Help' } },
  ];
  return (
    <div className="page guide">
      <header className="guide-head rise">
        <Watermark tone="color" size={300} spin className="guide-wm" />
        <p className="home-eyebrow">Booking guide</p>
        <h1 className="display guide-title" tabIndex={-1}>From search to results, step by step</h1>
        <p className="lead">Seven short steps. Most people are booked in a few minutes.</p>
      </header>
      <ol className="guide-steps">
        {parts.map((x, n) => (
          <li key={x.title} className="guide-step rise" style={{ '--i': n } as CSSProperties}>
            <span className="guide-rail" aria-hidden="true"><span className="guide-ic"><MedIcon name={x.icon} size={24} /></span></span>
            <div className="guide-card">
              <h2 className="h2"><span className="guide-n">{n + 1}</span>{x.title}</h2>
              <ul>{x.points.map((t) => <li key={t}>{t}</li>)}</ul>
              {x.link ? <Link className="sec-link" to={x.link.to}>{x.link.label}</Link> : null}
            </div>
          </li>
        ))}
      </ol>
      <div className="guide-end rise"><ButtonLink to="/find" variant="primary" size="lg">Book a scan or test</ButtonLink></div>
    </div>
  );
}
