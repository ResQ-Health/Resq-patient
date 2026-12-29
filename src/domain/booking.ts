// Rules for finding, booking, paying, cancelling and showing a booking.
// Pure functions shared by screens, the demo server and tests.
import type { Booking, BookingState, CancelQuote, Centre, CentreService, Contrast, Policy, SafetyQuestion, Sex, Slot } from '../contract/portal';

/* ───────── Dates and times (Lagos) ───────── */

export function lagosYmd(d: Date = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p; // en-CA formats as YYYY-MM-DD
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00+01:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return lagosYmd(d);
}

/** 'YYYY-MM-DD' → 0 (Sunday) to 6, read at noon Lagos time so it never slips a day. */
export function dayOfWeek(ymd: string): number {
  return new Date(`${ymd}T12:00:00+01:00`).getUTCDay();
}

/** 'HH:MM' (24 h) or 'h:mm AM' → minutes after midnight; NaN when unreadable. */
export function toMinutes(t: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(t.trim());
  if (!m) return Number.NaN;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const mer = (m[3] ?? '').toUpperCase();
  if (h > 23 || min > 59) return Number.NaN;
  if (mer === 'PM' && h < 12) h += 12;
  if (mer === 'AM' && h === 12) h = 0;
  return h * 60 + min;
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function lagosMinutes(d: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 0) * 60 + Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
}

/** The moment a slot starts, as epoch ms (Lagos is UTC+1 all year). */
export function slotTime(s: Slot): number {
  const min = toMinutes(s.time);
  return Date.parse(`${s.date}T00:00:00+01:00`) + (Number.isFinite(min) ? min : 0) * 60_000;
}

/**
 * Times a centre could offer, from its hours: one every `step` minutes, the last one ending by closing time,
 * today's at least `leadMin` from now.
 */
export function slotsFromHours(hours: Centre['hours'], duration: number, from: string, days: number, now = new Date(), leadMin = 90, step = 30, closed: string[] = [], lastDay?: string): { date: string; times: string[] }[] {
  const today = lagosYmd(now);
  const nowMin = lagosMinutes(now);
  const len = Math.max(15, duration || 30);
  const out: { date: string; times: string[] }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    if (date < today) continue;
    // Closures and public holidays, and days past the booking window, offer nothing.
    const wh = closed.includes(date) || (lastDay && date > lastDay) ? undefined : hours.find((h) => h.day === dayOfWeek(date));
    const times: string[] = [];
    if (wh) {
      const start = toMinutes(wh.open);
      const end = toMinutes(wh.close);
      for (let m = start; m + len <= end; m += step) {
        if (date === today && m < nowMin + leadMin) continue;
        times.push(fmtTime(m));
      }
    }
    out.push({ date, times });
  }
  return out;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon–Fri 8 AM–6 PM, Sat 9 AM–2 PM" style summary, grouped by equal hours. */
export function hoursSummary(hours: Centre['hours']): { days: string; time: string }[] {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const rows: { days: number[]; open: string; close: string }[] = [];
  for (const d of order) {
    const h = hours.find((x) => x.day === d);
    if (!h) continue;
    const last = rows.at(-1);
    if (last && last.open === h.open && last.close === h.close && order.indexOf(last.days.at(-1)!) === order.indexOf(d) - 1) last.days.push(d);
    else rows.push({ days: [d], open: h.open, close: h.close });
  }
  const t = (x: string) => fmtTime(toMinutes(x)).replace(':00', '');
  return rows.map((r) => ({ days: r.days.length > 2 ? `${DAY_NAMES[r.days[0]!]}–${DAY_NAMES[r.days.at(-1)!]}` : r.days.map((d) => DAY_NAMES[d]).join(', '), time: `${t(r.open)}–${t(r.close)}` }));
}

export function openNow(hours: Centre['hours'], now = new Date()): boolean {
  const h = hours.find((x) => x.day === dayOfWeek(lagosYmd(now)));
  if (!h) return false;
  const m = lagosMinutes(now);
  return m >= toMinutes(h.open) && m < toMinutes(h.close);
}

/** "Tomorrow, 9:30 AM", "Today, 2:00 PM" or "Tue 22 Dec, 9:30 AM". */
export function slotLabel(s: Slot, now = new Date()): string {
  const today = lagosYmd(now);
  const day = s.date === today ? 'Today' : s.date === addDays(today, 1) ? 'Tomorrow'
    : new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${s.date}T12:00:00+01:00`));
  return `${day}, ${s.time}`;
}

/** Times are the centre's (Lagos). Said only when this device is set to another time zone, so it never clutters. */
export function tzNote(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone === 'Africa/Lagos' ? '' : ' (Lagos time)'; } catch { return ''; }
}

export function longDay(ymd: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${ymd}T12:00:00+01:00`));
}

/* ───────── Matching a visit to a centre ───────── */

export interface VisitAsk { scanType: string; bodyParts: string[]; contrast?: Contrast | 'Not Specified' | null }
export interface VisitMatch { lines: { bodyPart: string | null; service: CentreService }[]; total: number; duration: number }

const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Best service for one body part: the named one first, then a general one; cheapest on a tie.
 * Contrast: a choice picks that kind and never the other; no choice (or "not sure") picks the one without contrast,
 * and the centre confirms whether contrast is needed.
 */
export function matchService(c: Pick<Centre, 'services'>, scanType: string, bodyPart: string, contrast?: VisitAsk['contrast']): CentreService | null {
  const same = c.services.filter((s) => norm(s.scanType) === norm(scanType));
  const want = contrast && contrast !== 'Not Specified' ? contrast : null;
  const fits = (s: CentreService) => (want ? !s.contrast || s.contrast === want : true);
  const rank = (s: CentreService) => (want ? (s.contrast === want ? 0 : 1) : s.contrast === 'With Contrast' ? 1 : 0);
  const pick = (list: CentreService[]) => list.filter(fits).sort((a, b) => rank(a) - rank(b) || a.price - b.price)[0];
  return pick(same.filter((s) => s.bodyPart && norm(s.bodyPart) === norm(bodyPart))) ?? pick(same.filter((s) => !s.bodyPart)) ?? null;
}

/**
 * The services a centre would use for a visit, or null when it cannot do every body part. A combined service
 * ("Abdomen and Pelvis") that names every body part wins; a general service covers any body part, priced per part.
 */
export function matchVisit(c: Pick<Centre, 'services'>, ask: VisitAsk): VisitMatch | null {
  const parts = ask.bodyParts.filter(Boolean);
  if (!ask.scanType || !parts.length) return null;
  if (parts.length > 1) {
    const want = ask.contrast && ask.contrast !== 'Not Specified' ? ask.contrast : null;
    const combined = c.services.filter((s) => norm(s.scanType) === norm(ask.scanType) && s.bodyPart && s.bodyPart.split(' and ').length > 1
      && parts.every((p) => norm(s.bodyPart!).split(/\s*(?:&|and|,)\s*/).includes(norm(p)))
      && (want ? !s.contrast || s.contrast === want : s.contrast !== 'With Contrast')).sort((a, b) => a.price - b.price)[0];
    if (combined) return { lines: [{ bodyPart: combined.bodyPart, service: combined }], total: combined.price, duration: combined.duration };
  }
  const lines: VisitMatch['lines'] = [];
  for (const p of parts) {
    const svc = matchService(c, ask.scanType, p, ask.contrast);
    if (!svc) return null;
    lines.push({ bodyPart: p, service: svc });
  }
  return { lines, total: lines.reduce((n, l) => n + l.service.price, 0), duration: lines.reduce((n, l) => n + l.service.duration, 0) };
}

/** "MRI", "CT", "X-ray": the short name people use. */
export function shortScan(scanType: string): string {
  const m = /\(([^)]+)\)/.exec(scanType);
  const t = scanType.replace(/\s*\(.*\)\s*/, '').trim();
  if (/^ct\b/i.test(t)) return 'CT scan';
  if (/^mri\b/i.test(t)) return 'MRI scan';
  if (/ultrasound/i.test(t)) return 'Ultrasound';
  if (/x-?ray/i.test(t)) return 'X-ray';
  if (/mammo/i.test(t)) return 'Mammogram';
  if (/lab/i.test(t)) return 'Lab test';
  if (/screening/i.test(t)) return 'Health screening';
  return m ? t : scanType;
}

/** "MRI scan of the brain", "CT scan of the chest and abdomen", "Full blood count". */
export function visitTitle(scan: { scanType: string; bodyParts: string[]; contrast?: string | null }): string {
  if (/lab|screening/i.test(scan.scanType)) return scan.bodyParts.join(', ') || scan.scanType;
  if (/ultrasound/i.test(scan.scanType) && scan.bodyParts.length === 1 && /^pregnancy$/i.test(scan.bodyParts[0]!)) {
    return 'Pregnancy ultrasound';
  }
  if (/mammo/i.test(scan.scanType) && scan.bodyParts.length === 1) {
    const p = scan.bodyParts[0]!;
    if (/^both breasts$/i.test(p)) return 'Mammogram (both breasts)';
    if (/^(left|right) breast$/i.test(p)) return `${p} mammogram`;
  }
  const parts = scan.bodyParts.map((p) => p.toLowerCase());
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
  const base = list ? `${shortScan(scan.scanType)} of the ${list}` : shortScan(scan.scanType);
  return scan.contrast === 'With Contrast' ? `${base}, with contrast` : scan.contrast === 'Without Contrast' ? `${base}, without contrast` : base;
}

export const needsContrastChoice = (scanType: string | null | undefined, types = ['CT Scan', 'MRI Scan']) => !!scanType && types.includes(scanType);

/* ───────── Money ───────── */

/** The transaction fee for an amount, from policy (D92: always paid by the person). */
export function transactionFee(amount: number, p: Pick<Policy, 'transactionFee'>): number {
  const f = p.transactionFee;
  const raw = Math.round((amount * f.percent) / 100 + f.flat);
  return f.cap != null ? Math.min(raw, f.cap) : raw;
}

export function isLate(slot: Slot | null, p: Pick<Policy, 'lateWindowHours'>, now = Date.now()): boolean {
  return !!slot && slotTime(slot) - now < p.lateWindowHours * 3_600_000;
}

/** What comes back if the person cancels now (D92). The fee is never refunded. */
export function cancelQuote(b: Pick<Booking, 'money' | 'slot' | 'freeReschedulesLeft'>, p: Policy, now = Date.now()): CancelQuote {
  const paid = b.money.payment === 'paid';
  const late = isLate(b.slot, p, now);
  const serviceAmount = paid ? b.money.serviceTotal - b.money.discount : 0;
  const lateCharge = paid && late ? Math.round((serviceAmount * p.lateCancelPercent) / 100) : 0;
  return {
    late,
    paid,
    serviceAmount,
    transactionFee: paid ? b.money.transactionFee : 0,
    lateCharge,
    refund: Math.max(0, serviceAmount - lateCharge),
    refundTo: paid ? b.money.paid?.source ?? 'The card or account you paid with' : null,
    freeRescheduleAvailable: paid && late && b.freeReschedulesLeft > 0,
  };
}

/* ───────── What each state says, and what it lets you do ───────── */

export type Tone = 'neutral' | 'progress' | 'done' | 'stopped' | 'attention';

export interface StateView {
  chip: string;
  tone: Tone;
  /** One sentence under the title: what happened and what is next. */
  line: string;
}

/** What the centre is asking you, in one line (the booking page shows the choice). */
export function askView(b: Booking): StateView | null {
  const centre = b.centre?.name ?? 'The centre';
  const a = b.ask;
  if (!a) return null;
  switch (a.kind) {
    case 'price': return { chip: 'New price to approve', tone: 'attention', line: `${centre} changed the price${a.reason ? ` (${a.reason.toLowerCase()})` : ''}. Approve it, or cancel with nothing kept.` };
    case 'time': return { chip: 'New time offered', tone: 'attention', line: `${centre} can't do your time and offered another. Take it, or choose another centre.` };
    case 'partial': return { chip: 'Part of it unavailable', tone: 'attention', line: `${centre} can't do everything you booked. Go ahead without it, or choose another centre.` };
    case 'letter': return { chip: 'Letter needed', tone: 'attention', line: `${centre} needs a doctor's request letter before it can accept.` };
  }
}

export function stateView(b: Booking): StateView {
  const centre = b.centre?.name ?? 'the centre';
  const asked = askView(b);
  if (asked) return asked;
  if (b.money.dispute?.status === 'open') return { chip: 'Payment under review', tone: 'progress', line: 'Your bank is reviewing this payment. ResQ is answering it; you don\'t need to do anything. Changes are paused until it closes.' };
  if (b.state === 'paid' && (b.money.balanceDue ?? 0) > 0) return { chip: 'Balance to pay', tone: 'attention', line: 'You approved the new price. Pay the difference to keep your time.' };
  switch (b.state) {
    case 'released': return { chip: 'Time released', tone: 'stopped', line: "This time wasn't paid for in time, so it went back to the centre. Nothing was taken. Book again when you're ready." };
    case 'to_book': return { chip: 'Choose a centre', tone: 'attention', line: `Dr ${b.referral?.doctorName ?? ''} has referred you. Choose a centre and time that suits you.`.replace('Dr  ', '') };
    case 'requested': return { chip: 'Waiting for the centre', tone: 'progress', line: `${centre} is reviewing your preferred time. You won't be charged until they accept.` };
    case 'accepted':
      if (b.money.payment === 'checking') return { chip: 'Checking payment', tone: 'progress', line: "We're checking your payment. You won't be charged twice." };
      if (b.money.payment === 'failed') return { chip: 'Payment not completed', tone: 'attention', line: 'Nothing was taken. You can try again.' };
      return { chip: 'Confirmed. Pay to secure it', tone: 'attention', line: `${centre} has accepted. Pay to secure your appointment.` };
    case 'paid': return { chip: 'Confirmed', tone: 'done', line: "You're all set. We'll remind you before your visit." };
    case 'checked_in': return { chip: 'Checked in', tone: 'progress', line: `You're checked in at ${centre}. They'll call you when it's your turn.` };
    case 'not_done': return { chip: "Visit didn't happen", tone: 'stopped', line: `${centre} couldn't do your visit. Our support team has your case and will tell you what happens next, including any refund.` };
    case 'no_show': return { chip: 'Marked as missed', tone: 'neutral', line: `${centre} recorded that you didn't come. If you were there, tell us and we'll look into it.` };
    case 'scanned':
      if (b.visit?.outcome === 'partly_completed') return { chip: 'Done in part', tone: 'attention', line: `${centre} couldn't do all of your visit. Our support team has your case and will tell you what happens next.` };
      return { chip: 'Results being prepared', tone: 'progress', line: b.report?.status === 'late' ? 'Your results are taking longer than usual. We are following up with the centre.' : "We'll let you know as soon as your report is ready." };
    // Results arriving in parts (reportsExpected) is in the backlog until the provider workspace can send it (D145):
    // every report that has arrived shows; nothing promises more.
    case 'report_ready': return { chip: 'Results ready', tone: 'done', line: (b.reports?.length ?? 1) > 1 ? 'Your reports are ready to view.' : 'Your report is ready to view.' };
    case 'declined': return { chip: "Centre couldn't take it", tone: 'stopped', line: `${centre} couldn't take this time. Nothing was paid. Choose another centre or time.` };
    case 'no_answer': return { chip: "Centre didn't confirm", tone: 'stopped', line: `${centre} didn't confirm in time. Nothing was paid. Choose another centre or time.` };
    case 'cancelled_by_person': return { chip: 'Cancelled', tone: 'neutral', line: b.refund ? 'You cancelled this booking. Your refund is on its way.' : 'You cancelled this booking.' };
    case 'cancelled_by_centre': return { chip: 'Cancelled by the centre', tone: 'stopped', line: `${centre} cancelled. Your money is coming back, and you can book another centre now.` };
    case 'expired': return { chip: 'Expired', tone: 'neutral', line: 'This referral has expired. Ask your doctor for a new one.' };
  }
}

export const ACTIVE: BookingState[] = ['to_book', 'requested', 'accepted', 'paid', 'checked_in', 'scanned', 'declined', 'no_answer', 'cancelled_by_centre', 'released', 'not_done'];
export const isActive = (b: Booking) => ACTIVE.includes(b.state) || (b.state === 'report_ready' && !b.report?.viewedAt);

/** What can be done now (the booking page shows only these). */
export function actions(b: Booking, now = Date.now()) {
  const ahead = !!b.slot && slotTime(b.slot) > now;
  // A card dispute pauses changes; an open question from the centre comes first.
  const paused = b.money.dispute?.status === 'open';
  return {
    pay: ((b.state === 'accepted' && !b.ask) || (b.state === 'paid' && (b.money.balanceDue ?? 0) > 0)) && b.money.payment !== 'checking' && ahead,
    choose: ['to_book', 'declined', 'no_answer', 'cancelled_by_centre', 'released'].includes(b.state),
    reschedule: ['requested', 'accepted', 'paid'].includes(b.state) && ahead && !b.pendingSlot && !b.ask && !paused,
    cancel: ['to_book', 'requested', 'accepted', 'paid'].includes(b.state) && (b.state === 'to_book' || ahead) && !paused,
    receipt: b.money.payment === 'paid' || !!b.money.paid,
    viewReport: b.state === 'report_ready',
    problem: !['to_book', 'expired'].includes(b.state),
    // A review after a completed visit (D133), and the check-in pass before it.
    review: (b.state === 'scanned' || b.state === 'report_ready') && b.visit?.outcome !== 'not_performed',
    pass: (b.state === 'paid' || b.state === 'checked_in') && !!b.slot && slotTime(b.slot) > now - 3 * 3_600_000 && slotTime(b.slot) - now < 2 * 864e5,
  };
}

/* ───────── Home: the one card that matters now ───────── */

export type HomeCard =
  | { kind: 'results'; booking: Booking }
  | { kind: 'pay'; booking: Booking }
  | { kind: 'decide'; booking: Booking }
  | { kind: 'rebook'; booking: Booking }
  | { kind: 'referral'; booking: Booking }
  | { kind: 'waiting'; booking: Booking }
  | { kind: 'upcoming'; booking: Booking }
  | { kind: 'preparing'; booking: Booking }
  | { kind: 'none' };

/** Picked in a fixed order (workflows doc, "Home that adapts"). */
export function homeCard(list: Booking[], now = Date.now()): HomeCard {
  const by = (s: BookingState[]) => list.filter((b) => s.includes(b.state));
  const soon = (b: Booking) => (b.slot ? slotTime(b.slot) : Infinity);
  const results = list.find((b) => b.state === 'report_ready' && !b.report?.viewedAt);
  if (results) return { kind: 'results', booking: results };
  const decide = list.find((b) => b.ask && ['requested', 'accepted', 'paid'].includes(b.state));
  if (decide) return { kind: 'decide', booking: decide };
  const balance = by(['paid']).find((b) => (b.money.balanceDue ?? 0) > 0);
  if (balance) return { kind: 'pay', booking: balance };
  const pay = by(['accepted']).filter((b) => b.slot && slotTime(b.slot) > now).sort((a, b) => soon(a) - soon(b))[0];
  if (pay) return { kind: 'pay', booking: pay };
  const rebook = by(['declined', 'no_answer', 'cancelled_by_centre', 'released'])[0];
  if (rebook) return { kind: 'rebook', booking: rebook };
  const ref = by(['to_book'])[0];
  if (ref) return { kind: 'referral', booking: ref };
  const here = by(['checked_in'])[0];
  if (here) return { kind: 'upcoming', booking: here };
  const paidSoon = by(['paid']).filter((b) => b.slot && slotTime(b.slot) > now).sort((a, b) => soon(a) - soon(b));
  const near = paidSoon.find((b) => soon(b) - now < 2 * 864e5);
  if (near) return { kind: 'upcoming', booking: near };
  const waiting = by(['requested'])[0];
  if (waiting) return { kind: 'waiting', booking: waiting };
  const upcoming = paidSoon.find((b) => soon(b) - now < 7 * 864e5);
  if (upcoming) return { kind: 'upcoming', booking: upcoming };
  const prep = by(['scanned'])[0];
  if (prep) return { kind: 'preparing', booking: prep };
  return { kind: 'none' };
}

/** Pay-by (D131): hours after acceptance, but no later than a set time before the visit. */
export function payByTime(acceptedAt: number, slot: Slot | null, p: Pick<Policy, 'payByHours' | 'payByBeforeVisitHours'>): number {
  const after = acceptedAt + p.payByHours * 3_600_000;
  if (!slot) return after;
  return Math.max(acceptedAt + 15 * 60_000, Math.min(after, slotTime(slot) - p.payByBeforeVisitHours * 3_600_000));
}

/** Safety questions that apply to this visit and person (D128). */
export function safetyFor(qs: SafetyQuestion[] | undefined, scan: { scanType: string; contrast?: string | null }, person: { sex?: Sex | ''; dob?: string }): SafetyQuestion[] {
  const age = person.dob && /^\d{4}-\d{2}-\d{2}$/.test(person.dob) ? Math.floor((Date.now() - Date.parse(person.dob)) / (365.25 * 864e5)) : null;
  return (qs ?? []).filter((q) => {
    const a = q.appliesTo;
    if (!a.scanTypes.includes(scan.scanType)) return false;
    if (a.contrastOnly && scan.contrast !== 'With Contrast' && scan.contrast !== 'Not Specified') return false;
    if (a.sex && person.sex && person.sex !== a.sex) return false;
    if (a.sex && !person.sex) return false;
    if (age !== null && ((a.minAge && age < a.minAge) || (a.maxAge && age > a.maxAge))) return false;
    return true;
  });
}

/** Everything to get ready for a visit: the centre's own notes, then each service's (signed off, O24), without repeats. */
export function prepFor(c: Pick<Centre, 'preparation' | 'services'> | null | undefined, serviceIds: string[]): string[] {
  const out = [...(c?.preparation ?? [])];
  for (const id of serviceIds) for (const line of c?.services.find((s) => s.serviceId === id)?.preparation ?? []) if (!out.includes(line)) out.push(line);
  return out;
}

/** "4:30 PM today", "9:00 AM tomorrow" or "Tue 23 Dec, 9:00 AM", in Lagos time. */
export function payByLabel(at: string, now = new Date()): string {
  const d = new Date(at);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/\s?([ap])m$/i, (_, x: string) => ` ${x.toUpperCase()}M`);
  const day = lagosYmd(d);
  if (day === lagosYmd(now)) return `${time} today`;
  if (day === addDays(lagosYmd(now), 1)) return `${time} tomorrow`;
  return `${longDay(day)}, ${time}`;
}
