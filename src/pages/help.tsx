// Help: how to reach us, and short answers to what people ask most. Rules come from policy (D93).
import { usePolicy } from '../data/queries';
import { env } from '../lib/env';
import { Icon } from '../ui/Icon';
import { ButtonLink } from '../ui/components';

export function HelpPage() {
  const p = usePolicy().data;
  const late = p?.lateWindowHours ?? 24;
  const qa: [string, string][] = [
    ['When do I pay?', 'Only after the centre accepts. Instant centres accept at once. Others answer within a day; if they say no, or don\u2019t answer, nothing is charged and we show you other centres.'],
    ['Can I change or cancel?', `Yes, from your booking. Up to ${late} hours before, it's free and you get the full scan or test price back. Within ${late} hours you get one free change of time, or if you cancel, ${p?.lateCancelPercent ?? 10}% is kept. The transaction fee isn't refundable.`],
    ['What if the centre cancels?', 'You get the full scan or test price back, and we show you centres that can see you soon.'],
    ['How do refunds work?', `They usually take up to ${p?.refundDays ?? 7} working days. The full rules are in our refund policy.`],
    ['My payment is stuck', `If your bank is slow to confirm, we keep checking for up to ${p?.paymentCheckMinutes ?? 30} minutes and lock the Pay button so you can't be charged twice.`],
    ['Where are my results?', 'In Results, and we text you when they arrive. If your doctor referred you, they get a copy too.'],
    ['Who can see my health details?', 'You, the centre you book, and the doctor who referred you. A referral link only shows your first name and initial until the code is entered.'],
  ];
  return (
    <div className="page page-narrow help">
      <h1 className="display page-title" tabIndex={-1}>Help</h1>
      <section className="card pad stack-sm">
        <h2 className="h3">Problem with a booking?</h2>
        <p className="muted">Open the booking and choose <b>Report a problem</b>. It takes a few taps, and we reply within {p?.supportReplyHours ?? 2} working hours.</p>
        <div className="ask-acts"><ButtonLink to="/bookings" variant="secondary">Go to my bookings</ButtonLink><ButtonLink to="/support" variant="quiet">Your support requests</ButtonLink></div>
      </section>
      <section className="contact">
        {env.supportWhatsApp ? <a className="contact-a" href={`https://wa.me/${env.supportWhatsApp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp</a> : <span className="contact-a"><Icon name="chat" />WhatsApp</span>}
        {env.supportPhone ? <a className="contact-a" href={`tel:${env.supportPhone}`}><Icon name="phone" />Call us</a> : <span className="contact-a"><Icon name="phone" />Call us</span>}
        {env.supportEmail ? <a className="contact-a" href={`mailto:${env.supportEmail}`}><Icon name="mail" />Email</a> : <span className="contact-a"><Icon name="mail" />Email</span>}
      </section>
      <p className="muted small">For anything else about ResQ, visit the <a className="sec-link" href={`${env.websiteUrl}/help-centre`}>Help Centre</a>. You can also reach us on {env.supportPhone} or {env.supportEmail}.</p>
      <section className="stack-sm" aria-labelledby="faq-h">
        <h2 id="faq-h" className="h3">Common questions</h2>
        <div className="faq">
          {qa.map(([q, a]) => <details key={q}><summary>{q}<Icon name="chevronDown" size={18} /></summary><p>{a}</p></details>)}
        </div>
      </section>
    </div>
  );
}
