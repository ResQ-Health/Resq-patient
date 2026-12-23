// A fetch replacement that answers like the portal contract, for demo mode and tests.
// It keeps one small database in this browser so a reload, or another tab, shows the same bookings,
// and it moves bookings along on a clock (a request centre answers about 40 seconds after a booking).
import type { Account, AccountChange, Booking, BookingEvent, Consult, Centre, Consent, Contrast, MoneyItem, Notice, Person, ProblemCase, ReferralPreview, SafetyAnswer, SavedPerson, SentMessage, Slot } from '../../contract/portal';
import { addDays, cancelQuote, isLate, lagosYmd, matchVisit, payByTime, prepFor, slotTime, slotsFromHours, toMinutes, transactionFee, visitTitle } from '../../domain/booking';
import { account as seedAccount, catalog, centres, DEMO_CODE, DEMO_PASSWORD, policy, REFERRAL_CODES, referralSeeds, seedBookings } from './data';

const DB_KEY = 'resq_demo_db';
const ANSWER_MS = 40_000; // a request centre answers this long after a booking, in the demo
const RESCHEDULE_MS = 20_000;
const CHECKING_MS = 8_000;
const REFUND_MS = 20_000; // each refund step takes this long in the demo

interface Meta {
  owner: string; // account id, or 'guest:<phone>'
  decideAt?: number;
  decision?: 'accept' | 'decline';
  refundAt?: number;
  payKey?: string;
  bookKey?: string;
  consent?: Consent;
  /** Guests: the key in the receipt's private link. */
  linkKey?: string;
  pendingAt?: number;
  payRef?: string;
  checkingUntil?: number;
  outcome?: 'paid' | 'failed';
  payReminded?: boolean;
  /** Paying a balance after an approved price rise. */
  paying?: 'balance';
}
interface Db {
  v: 5;
  accounts: Account[];
  bookings: Booking[];
  meta: Record<string, Meta>;
  claimed: Record<string, string>; // referral token → booking id
  tokens: Record<string, string>; // session token → account id
  guests: Record<string, string>; // guest token → phone
  helpful?: Record<string, string[]>; // review id → account ids
  files?: Record<string, { name: string; size: number; type: string }>;
  refAccess?: Record<string, { token: string; until: number }>;
  changes?: Record<string, AccountChange[]>;
  intents?: Record<string, { phone: string; firstName?: string; lastName?: string; email?: string; until: number }>;
  recovery?: Record<string, { accountId: string; until: number }>;
  notMine?: string[];
  feedback?: { bookingId: string; note: string; at: string }[];
  /** Phase 5. */
  payLinks?: Record<string, { bookingId: string; until: number; payKey?: string; payRef?: string; payer?: string }>;
  challenges?: Record<string, { accountId: string; until: number }>;
  sessions?: Record<string, { id: string; device: string; place: string; lastSeen: string }[]>;
  twoStepPending?: Record<string, 'phone' | 'email'>;
  reviewReports?: { reviewId: string; by: string; reason: string; at: string }[];
  /** Phase 4. */
  generalCases?: (ProblemCase & { owner: string })[];
  caseReplyAt?: Record<string, number>;
  consults?: (Consult & { owner: string | null; key: string })[];
  noticeRead?: Record<string, { ids: string[]; allAt?: string }>;
  seq: number;
}

function fresh(): Db {
  const bookings = seedBookings();
  const meta: Record<string, Meta> = {};
  for (const b of bookings) meta[b.id] = { owner: seedAccount.id };
  // The waiting ultrasound at Gbagada: the centre accepts it a little after the demo opens.
  meta['bk-1002']!.decideAt = Date.now() + ANSWER_MS;
  meta['bk-1002']!.decision = 'accept';
  // Older updates in the demo count as read; the last few hours' are new.
  return { v: 5, accounts: [structuredClone(seedAccount)], bookings, meta, claimed: {}, tokens: {}, guests: {}, seq: 2000, noticeRead: { [seedAccount.id]: { ids: [], allAt: new Date(Date.now() - 4 * 3_600_000).toISOString() } } };
}

let db: Db = load();
function load(): Db {
  try {
    const raw = localStorage.getItem(DB_KEY);
    const v = raw ? (JSON.parse(raw) as Db) : null;
    if (v?.v === 5) return v;
  } catch { /* storage unavailable */ }
  return fresh();
}
function save() {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* storage unavailable */ }
}
/** Demo only: start again with the example bookings. */
export function resetDemo(): void {
  db = fresh();
  save();
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, message: string, code?: string) => json(status, { success: false, message, code });
const ok = (body: Record<string, unknown>) => json(200, { success: true, ...body });
const now = () => Date.now();
const iso = (t = now()) => new Date(t).toISOString();
const id = (p: string) => `${p}-${++db.seq}`;
const event = (b: Booking, type: BookingEvent['type'], by: BookingEvent['by'], note?: string) => b.events.push({ type, at: iso(), by, ...(note ? { note } : {}) });
const mask = (phone: string) => phone.replace(/^(\+\d{3})(\d{3})\d+(\d{4})$/, '$1 $2 *** $3');
const samePhone = (a?: string, b?: string) => !!a && !!b && a.replace(/\D/g, '').slice(-10) === b.replace(/\D/g, '').slice(-10);

function wait(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

/* ───────── The clock: centres answer, time changes are accepted, slow payments settle ───────── */

function tick() {
  const t = now();
  let changed = false;
  for (const b of db.bookings) {
    const m = db.meta[b.id];
    if (!m) continue;
    if (b.state === 'requested' && m.decideAt && t >= m.decideAt) {
      if (m.decision === 'decline') { b.state = 'declined'; event(b, 'declined', 'centre', 'No free time on that day.'); }
      else { b.state = 'accepted'; event(b, 'accepted', 'centre'); b.payBy = iso(payByTime(t, b.slot, policy)); }
      m.decideAt = undefined;
      changed = true;
    }
    // Pay-by (D131): one reminder two hours before, then the time is released. A payment still being checked holds it.
    if (b.state === 'accepted' && b.payBy && b.money.payment !== 'checking' && b.money.payment !== 'paid') {
      const due = Date.parse(b.payBy);
      if (t >= due) { b.state = 'released'; b.payBy = null; event(b, 'released', 'resq'); changed = true; }
      else if (!m.payReminded && due - t < 2 * 3_600_000) { m.payReminded = true; event(b, 'reminder_sent', 'resq', 'Pay-by reminder'); changed = true; }
    }
    if (b.pendingSlot && m.pendingAt && t >= m.pendingAt) {
      b.slot = b.pendingSlot; b.pendingSlot = null; m.pendingAt = undefined;
      event(b, 'rescheduled', 'centre');
      changed = true;
    }
    if (b.money.payment === 'checking' && m.checkingUntil && t >= m.checkingUntil) {
      settle(b, m.outcome ?? 'paid');
      m.checkingUntil = undefined;
      changed = true;
    }
    // Refunds move on by themselves in the demo: initiated, then processing, then back on the card (D117).
    if (b.refund && m.refundAt) {
      if (b.refund.status === 'initiated' && t >= m.refundAt) { b.refund.status = 'processing'; changed = true; }
      if (b.refund.status === 'processing' && t >= m.refundAt + REFUND_MS) { b.refund.status = 'refunded'; m.refundAt = undefined; changed = true; }
    }
    if (b.state === 'to_book' && b.expiresAt && Date.parse(b.expiresAt) < t) { b.state = 'expired'; event(b, 'expired', 'resq'); changed = true; }
  }
  // Support's first reply, a little after a case opens (in the demo).
  for (const { c, b } of allCases()) {
    const due = db.caseReplyAt?.[c.id];
    if (!due || t < due || c.status === 'resolved') continue;
    delete db.caseReplyAt![c.id];
    if ((c.messages ?? []).some((m) => m.from === 'resq' && Date.parse(m.at) > Date.parse(c.reopenedAt ?? c.createdAt) - 1)) continue;
    c.messages = [...(c.messages ?? []), { id: id('msg'), at: iso(t), from: 'resq', text: `Thanks${b ? ` for telling us about your ${visitTitle(b.scan).replace(/^(\w)/, (x) => x.toLowerCase())}` : ''}. We're looking into it${b?.centre ? ` with ${b.centre.name}` : ''} and will reply here by ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(c.replyBy))}. If money is owed to you, we refund you first.` }];
    if (b?.centre && c.kind !== 'payment' && c.kind !== 'charged_twice') c.status = 'with_centre';
    changed = true;
  }
  if (changed) save();
}

/** ResQ opens a support case by itself when a centre doesn't do all of a visit (D134). */
function openCase(b: Booking, note: string) {
  const p = newCase(b.id, 'not_done', undefined, undefined);
  p.messages = [{ id: id('msg'), at: iso(), from: 'resq', text: `${b.centre?.name ?? 'The centre'} told us part of your visit wasn't done (${note.replace(/^Not done: /, '').toLowerCase()}). We've opened this case and will come back to you with what happens next, including any refund.` }];
  b.problems = [...(b.problems ?? []), p];
  event(b, 'problem_reported', 'resq', note);
}

/** A support case with a reference and its first message. Support's first reply comes a little later in the demo. */
function newCase(bookingId: string | null, kind: ProblemCase['kind'], note?: string, photoName?: string): ProblemCase {
  const cid = id('pr');
  const p: ProblemCase = { id: cid, bookingId, reference: `SR-${cid.slice(-4)}`, kind, note, photoName, status: 'open', resolution: null, replyBy: iso(now() + policy.supportReplyHours * 3_600_000), createdAt: iso(), messages: note || photoName ? [{ id: id('msg'), at: iso(), from: 'you', text: note ?? '', photoName: photoName ?? null }] : [] };
  (db.caseReplyAt ??= {})[cid] = now() + 15_000;
  return p;
}
function allCases(): { c: ProblemCase; owner: string; b?: Booking }[] {
  const out: { c: ProblemCase; owner: string; b?: Booking }[] = [];
  for (const b of db.bookings) for (const c of b.problems ?? []) out.push({ c, owner: db.meta[b.id]?.owner ?? '', b });
  for (const c of db.generalCases ?? []) out.push({ c, owner: c.owner });
  return out;
}
const CASE_TITLE: Record<ProblemCase['kind'], string> = {
  turned_away: 'Turned away at the centre', waited_long: 'A long wait', charged_twice: 'Charged twice', not_as_booked: "Not what I booked", report_late: 'Results are late',
  payment: 'A payment problem', other: 'A question', not_found: "Centre couldn't find my booking", asked_to_pay: 'Asked to pay at the centre', marked_absent: 'Marked as missed', not_done: 'Visit not done in full',
};
const caseTitle = (c: ProblemCase, b?: Booking) => `${CASE_TITLE[c.kind]}${b ? ` · ${visitTitle(b.scan)}` : ''}`;

/** What a booking event means to the person: the notice and the text we send. null: nothing to tell them. */
function eventNotice(b: Booking, e: BookingEvent): Omit<Notice, 'id' | 'read'> | null {
  const c = b.centre?.name ?? 'The centre';
  const t = visitTitle(b.scan);
  const bk = `/bookings/${b.id}`;
  const n = (kind: Notice['kind'], title: string, body: string, href = bk) => ({ at: e.at, kind, title, body, href });
  if (e.by === 'person' && e.type !== 'paid') return null;
  switch (e.type) {
    case 'accepted': return n('payment', `${c} accepted your booking`, `${t}. Pay to secure your time.`);
    case 'declined': return n('booking', `${c} couldn't take your booking`, 'Nothing was paid. Choose another centre or time.');
    case 'no_answer': return n('booking', `${c} didn't confirm in time`, 'Nothing was paid. Choose another centre or time.');
    case 'released': return n('booking', 'Your time was released', `${t} wasn't paid for in time. Book again when you're ready.`);
    case 'cancelled_by_centre': return n('booking', `${c} cancelled your booking`, 'Your refund is on its way. You can book another centre now.');
    case 'rescheduled': return n('booking', 'Your new time is confirmed', `${t} at ${c}.`);
    case 'reminder_sent': return n('payment', 'Pay soon to keep your time', `${t} at ${c}.`);
    case 'paid': return n('payment', 'Payment received', e.note === 'Balance paid' ? 'Thanks. The difference is paid.' : `${t} at ${c} is confirmed.`);
    case 'checked_in': return n('booking', "You're checked in", `${c} will call you when it's your turn.`);
    case 'scanned': return n('result', 'Your visit is done', "We'll tell you as soon as your results are ready.");
    case 'report_ready': case 'report_added': return n('result', 'Your results are ready', `${t} from ${c}.`, `/results/${b.id}`);
    case 'report_amended': return n('result', 'A report was updated', 'The centre amended your report. The earlier version is kept.', `/results/${b.id}`);
    case 'price_changed': return b.ask?.kind === 'price' ? n('booking', `${c} needs your answer`, 'The price changed. Approve it or cancel.', `${bk}#ask`) : n('booking', 'The price went down', 'The difference is on its way back to you.');
    case 'time_proposed': return e.note === 'Earlier time open' ? n('booking', 'An earlier time opened', `${c} is holding it for you for 30 minutes.`) : n('booking', `${c} offered another time`, 'Take it, or choose another centre.', `${bk}#ask`);
    case 'partly_available': return n('booking', `${c} can't do part of it`, 'Go ahead without it, or choose another centre.', `${bk}#ask`);
    case 'letter_needed': return n('booking', `${c} needs a request letter`, 'Add a photo of yours, or talk to a ResQ doctor.', `${bk}#ask`);
    case 'not_done': return n('booking', "Your visit didn't happen", 'Our support team has your case.');
    case 'no_show': return n('booking', 'Your visit was marked as missed', "If you were there, tell us and we'll check.");
    case 'dispute_opened': return n('payment', 'Your bank asked about a payment', "ResQ is answering it. You don't need to do anything.");
    case 'dispute_closed': return n('payment', "Your bank's review closed", 'See the booking for the outcome.');
    default: return null;
  }
}

function noticesFor(acc: Account): Notice[] {
  const read = db.noticeRead?.[acc.id] ?? { ids: [] };
  const since = now() - 90 * 864e5;
  const out: Omit<Notice, 'read'>[] = [];
  for (const b of db.bookings.filter((x) => db.meta[x.id]?.owner === acc.id)) {
    b.events.forEach((e, i) => { const x = eventNotice(b, e); if (x) out.push({ id: `${b.id}:${i}`, ...x }); });
  }
  for (const { c, owner, b } of allCases()) {
    if (owner !== acc.id) continue;
    for (const m of c.messages ?? []) if (m.from === 'resq') out.push({ id: `${c.id}:${m.id}`, at: m.at, kind: 'support', title: c.status === 'resolved' && m === c.messages!.at(-1) ? 'Your support case is resolved' : 'ResQ support replied', body: `${c.reference ?? ''} · ${caseTitle(c, b)}`, href: `/support/${c.id}` });
  }
  for (const k of (db.consults ?? []).filter((x) => x.owner === acc.id)) {
    if (k.status === 'called') out.push({ id: `${k.id}:called`, at: k.callBy, kind: 'callback', title: k.outcome === 'letter' ? 'Your request letter is ready' : 'Notes from your call', body: k.outcome === 'letter' ? `${k.letter?.name ?? 'Request letter'}. Book with it in a minute.` : k.summary ?? '', href: `/consults/${k.id}` });
    if (k.status === 'missed') out.push({ id: `${k.id}:missed`, at: k.callBy, kind: 'callback', title: 'We missed you', body: 'The doctor tried to call. Ask again when it suits you.', href: `/consults/${k.id}` });
  }
  return out.filter((x) => Date.parse(x.at) > since).sort((a, b) => b.at.localeCompare(a.at)).map((x) => ({ ...x, read: read.ids.includes(x.id) || (!!read.allAt && x.at <= read.allAt) }));
}

/** The texts and emails we sent about a booking, newest first. */
function sentFor(b: Booking): SentMessage[] {
  const out: SentMessage[] = [];
  const phone = b.bookedBy && !b.bookedBy.id.startsWith('guest:') ? db.accounts.find((a) => a.id === b.bookedBy!.id)?.phone ?? b.person.phone : b.person.phone;
  const email = b.person.email;
  b.events.forEach((e) => {
    const x = eventNotice(b, e);
    if (!x || !phone) return;
    out.push({ at: e.at, channel: 'sms', to: phone, text: `ResQ: ${x.title}. ${x.body} Ref ${b.reference}.` });
    if (email && ['payment', 'result'].includes(x.kind)) out.push({ at: e.at, channel: 'email', to: email, text: `${x.title}. ${x.body}` });
    if (b.caregiver && ['checked_in', 'rescheduled', 'cancelled_by_centre', 'accepted'].includes(e.type)) out.push({ at: e.at, channel: 'sms', to: b.caregiver.phone, text: `ResQ: about ${b.person.firstName}'s booking. ${x.title}.` });
  });
  return out.sort((a, b2) => b2.at.localeCompare(a.at));
}

function consultFor(who: ReturnType<typeof caller>, cid: string, key: string | null) {
  const k = (db.consults ?? []).find((x) => x.id === cid);
  if (!k) return null;
  if ((who.account && k.owner === who.account.id) || (key && key === k.key)) return k;
  return null;
}
const publicConsult = (k: Consult & { owner?: string | null; key?: string }): Consult => { const { owner, key, ...rest } = k; void owner; void key; return rest; };

/** A refund always goes back to the source that paid (D117). */
function startRefund(b: Booking, amount: number, reason: string, lateCharge = 0) {
  b.refund = { amount, to: b.money.paid?.source ?? 'The card or account you paid with', status: 'initiated', reason, lateCharge: lateCharge || undefined, expectedBy: addDays(lagosYmd(), policy.refundDays), note: null };
  db.meta[b.id]!.refundAt = now() + REFUND_MS;
}

function settle(b: Booking, outcome: 'paid' | 'failed') {
  const m = db.meta[b.id]!;
  if (m.paying === 'balance') {
    m.paying = undefined;
    if (outcome === 'paid') {
      const amount = b.money.balanceDue ?? 0;
      b.money.extraPayments = [...(b.money.extraPayments ?? []), { at: iso(), reference: m.payRef ?? 'PSK-DEMO', amount, source: 'Card ending 4081' }];
      b.money.balanceDue = 0;
      b.money.payment = 'paid';
      event(b, 'paid', 'person', 'Balance paid');
    } else { b.money.payment = 'paid'; event(b, 'payment_failed', 'resq'); }
    return;
  }
  if (outcome === 'paid') {
    b.money.payment = 'paid';
    // The demo pays with Paystack's test card; the source is where any refund goes (D117).
    b.money.paid = { at: iso(), reference: db.meta[b.id]?.payRef ?? 'PSK-DEMO', amount: b.money.amountDue, method: 'card', source: 'Card ending 4081' };
    b.state = 'paid';
    b.payBy = null;
    // Paid through someone else's link: their card is the source any refund goes back to (D117).
    const lk = Object.values(db.payLinks ?? {}).find((x) => x.bookingId === b.id && x.payRef === db.meta[b.id]?.payRef);
    if (lk?.payer) { b.paidBy = { name: lk.payer }; b.money.paid = { ...b.money.paid!, source: `${lk.payer}'s card ending 5512` }; b.payLink = null; }
    event(b, 'paid', 'person', lk?.payer ? `Paid by ${lk.payer}` : undefined);
  } else {
    b.money.payment = 'failed';
    event(b, 'payment_failed', 'resq');
  }
}

/* ───────── Who is asking ───────── */

function caller(headers: Headers): { account?: Account; guestPhone?: string } {
  const auth = headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  const accountId = auth ? db.tokens[auth] : undefined;
  const account = accountId ? db.accounts.find((a) => a.id === accountId) : undefined;
  const g = headers.get('X-Guest-Token');
  return { account, guestPhone: g ? db.guests[g] : undefined };
}

function owns(b: Booking, who: ReturnType<typeof caller>): boolean {
  const owner = db.meta[b.id]?.owner;
  return (!!who.account && owner === who.account.id) || (!!who.guestPhone && owner === `guest:${who.guestPhone}`);
}

/** A guest pass for a phone (one per phone). */
function guestToken(phone: string): string {
  const found = Object.entries(db.guests).find(([, ph]) => ph === phone)?.[0];
  if (found) return found;
  const t = `g-${Math.random().toString(36).slice(2, 12)}`;
  db.guests[t] = phone;
  return t;
}

/**
 * Guest and referral bookings made with this account's verified phone number are its own (D149, replacing D124's
 * "Is it yours?"): they move in when the person signs in or creates an account with that number.
 */
function attachMine(a: Account) {
  for (const b of db.bookings) {
    const mt = db.meta[b.id];
    if (!mt?.owner.startsWith('guest:')) continue;
    if (samePhone(b.person.phone, a.phone) || samePhone(mt.owner.slice(6), a.phone)) { mt.owner = a.id; b.guest = false; }
  }
}

function maskEmail(e: string): string {
  const [u = '', d = ''] = e.split('@');
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`;
}

function logChange(a: Account, what: AccountChange['what'], detail?: string) {
  db.changes ??= {};
  (db.changes[a.id] ??= []).unshift({ at: iso(), what, detail });
}

/** The user record the core sign-in endpoints return. */
function core(a: Account) {
  return { id: a.id, full_name: `${a.firstName} ${a.lastName}`, email: a.email, phone_number: a.phone, user_type: 'Patient' };
}

function newSession(a: Account): string {
  const token = `demo-${a.id}-${Math.random().toString(36).slice(2, 10)}`;
  db.tokens[token] = a.id;
  return token;
}

/* ───────── Centres and times ───────── */

/** Some times are already taken, the same ones every time for a centre and day. */
function taken(providerId: string, date: string, time: string): boolean {
  let h = 0;
  for (const ch of `${providerId}${date}${time}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 4 === 0;
}
function busy(providerId: string, date: string, time: string): boolean {
  return db.bookings.some((b) => b.centre?.providerId === providerId && b.slot?.date === date && b.slot.time === time && ['requested', 'accepted', 'paid'].includes(b.state));
}
function freeDays(c: Centre, serviceIds: string[], from: string, days: number) {
  const duration = serviceIds.reduce((n, sid) => n + (c.services.find((s) => s.serviceId === sid)?.duration ?? 0), 0) || 30;
  // Closures and holidays, the booking window and the same-day cut-off come from the centre and the policy.
  const closed = (c.closures ?? []).map((x) => x.date);
  const last = addDays(lagosYmd(), policy.bookAheadDays);
  return slotsFromHours(c.hours, duration, from, days, new Date(), policy.sameDayCutoffMinutes, 30, closed, last)
    .filter((d) => d.date <= last)
    .map((d) => ({ date: d.date, times: d.times.filter((t) => !taken(c.providerId, d.date, t) && !busy(c.providerId, d.date, t)), closed: c.closures?.find((x) => x.date === d.date)?.reason ?? null }));
}
function firstFree(c: Centre, serviceIds: string[]): Slot | null {
  const d = freeDays(c, serviceIds, lagosYmd(), 14).find((x) => x.times.length);
  return d ? { date: d.date, time: d.times[0]! } : null;
}

/** Edit distance, for misspellings ("mammogrm", "ultrasond"). */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** Every word the catalogue knows, with what it means; used to fix spelling before matching. */
function vocabulary(): string[] {
  const words = new Set<string>();
  const add = (t: string) => t.toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length > 2).forEach((w) => words.add(w));
  catalog.synonyms.forEach((x) => add(x.words));
  catalog.scanTypes.forEach(add);
  catalog.bodyParts.forEach(add);
  centres.forEach((c) => add(c.name));
  return [...words];
}

/** Fixes each word to the nearest known word when it is close (one or two letters off). */
function correct(text: string): { text: string; changed: boolean } {
  const vocab = vocabulary();
  let changed = false;
  const fixed = text.split(/\s+/).map((w) => {
    const plain = w.replace(/[^a-z0-9-]/g, '');
    if (plain.length < 4 || vocab.includes(plain)) return w;
    const best = vocab.map((v) => ({ v, d: editDistance(plain, v) })).filter((x) => x.d <= (plain.length > 6 ? 2 : 1)).sort((x, y) => x.d - y.d)[0];
    if (!best) return w;
    changed = true;
    return best.v;
  }).join(' ');
  return { text: fixed, changed };
}

function understand(q: string): { scanType?: string; bodyPart?: string; contrast?: Contrast; code?: string; centreName?: string; didYouMean?: string; rest: string } {
  const raw = q.toLowerCase().trim().replace(/x\s?ray/g, 'x-ray');
  if (!raw) return { rest: '' };
  // A procedure code (CPT), such as 70551: the exact service it names.
  const code = /\b(\d{5})\b/.exec(raw)?.[1];
  if (code) {
    const svc = centres.flatMap((c) => c.services).find((x) => x.code === code);
    if (svc) return { scanType: svc.scanType, bodyPart: svc.bodyPart ?? undefined, contrast: svc.contrast ?? undefined, code, rest: '' };
  }
  const fix = correct(raw);
  const text = fix.text;
  // A centre named in the words: show that centre, whatever else is said.
  const centre = centres.find((c) => text.includes(c.name.toLowerCase()) || c.name.toLowerCase().split(/\s+/).filter((w) => w.length > 4).some((w) => text.split(/\s+/).includes(w) && !catalog.scanTypes.some((t) => t.toLowerCase().includes(w))));
  const contrast: Contrast | undefined = /without contrast|no contrast|plain/.test(text) ? 'Without Contrast' : /with contrast|contrast/.test(text) ? 'With Contrast' : undefined;
  const hit = catalog.synonyms
    .map((s) => ({ s, word: s.words.split(' ').concat(s.words).filter((w) => w.length > 2 && text.includes(w)).sort((a, b) => b.length - a.length)[0] }))
    .filter((x) => x.word)
    .sort((a, b) => b.word!.length - a.word!.length || Number(!!b.s.bodyPart) - Number(!!a.s.bodyPart))[0];
  let bodyPart = hit?.s.bodyPart;
  const scanType = hit?.s.scanType ?? catalog.scanTypes.find((t) => text.includes(t.toLowerCase().replace(' scan', '')));
  if (scanType && !bodyPart) bodyPart = (catalog.partsByType[scanType] ?? []).find((p) => text.split(/\s+and\s+/).some((w) => p.toLowerCase().split(' and ').some((x) => w.includes(x))));
  return {
    scanType, bodyPart, contrast: scanType && catalog.contrastTypes.includes(scanType) ? contrast : undefined,
    centreName: centre?.name, didYouMean: fix.changed ? text : undefined,
    rest: centre ? centre.name.toLowerCase() : hit || scanType ? '' : text,
  };
}

/** Rough coordinates per area, standing in for each centre's real location. */
const AREA_GEO: Record<string, [number, number]> = {
  Ikeja: [6.6018, 3.3515], 'Victoria Island': [6.4281, 3.4219], Gbagada: [6.5536, 3.3886], Lekki: [6.4698, 3.5852], Maryland: [6.5715, 3.3672],
  Surulere: [6.4969, 3.3549], Yaba: [6.5095, 3.3711], Festac: [6.4667, 3.2833], Ikoyi: [6.4541, 3.4347], 'Lagos Island': [6.4550, 3.3941], Magodo: [6.6153, 3.3789], Ogba: [6.6297, 3.3392],
};
function km(a: [number, number], b: [number, number]): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

/* Places, anywhere (D144). The real server asks Google Places; the demo knows a few hundred names. */
const PLACE_ROWS: [string, string, number, number][] = [
  ...Object.entries(AREA_GEO).map(([n, [la, ln]]) => [n, 'Lagos, Nigeria', la, ln] as [string, string, number, number]),
  ['Lekki', 'Lagos, Nigeria', 6.4698, 3.5852], ['Victoria Island', 'Lagos, Nigeria', 6.4281, 3.4219], ['Ajah', 'Lagos, Nigeria', 6.4667, 3.5667], ['Ikorodu', 'Lagos, Nigeria', 6.6194, 3.5105],
  ['Lagos', 'Nigeria', 6.5244, 3.3792], ['Abuja', 'Federal Capital Territory, Nigeria', 9.0765, 7.3986], ['Wuse', 'Abuja, Nigeria', 9.0700, 7.4800], ['Garki', 'Abuja, Nigeria', 9.0333, 7.4833], ['Maitama', 'Abuja, Nigeria', 9.0833, 7.5000],
  ['Port Harcourt', 'Rivers, Nigeria', 4.8156, 7.0498], ['Ibadan', 'Oyo, Nigeria', 7.3775, 3.9470], ['Abeokuta', 'Ogun, Nigeria', 7.1475, 3.3619], ['Kano', 'Kano, Nigeria', 12.0022, 8.5920], ['Kaduna', 'Kaduna, Nigeria', 10.5105, 7.4165],
  ['Enugu', 'Enugu, Nigeria', 6.4584, 7.5464], ['Benin City', 'Edo, Nigeria', 6.3350, 5.6037], ['Owerri', 'Imo, Nigeria', 5.4840, 7.0351], ['Uyo', 'Akwa Ibom, Nigeria', 5.0377, 7.9128], ['Calabar', 'Cross River, Nigeria', 4.9757, 8.3417],
  ['Jos', 'Plateau, Nigeria', 9.8965, 8.8583], ['Ilorin', 'Kwara, Nigeria', 8.4966, 4.5426], ['Osogbo', 'Osun, Nigeria', 7.7827, 4.5418], ['Akure', 'Ondo, Nigeria', 7.2571, 5.2058], ['Warri', 'Delta, Nigeria', 5.5167, 5.7500],
  ['Accra', 'Greater Accra, Ghana', 5.6037, -0.1870], ['East Legon', 'Accra, Ghana', 5.6350, -0.1580], ['Kumasi', 'Ashanti, Ghana', 6.6885, -1.6244], ['Nairobi', 'Kenya', -1.2921, 36.8219], ['Westlands', 'Nairobi, Kenya', -1.2676, 36.8108],
  ['Kigali', 'Rwanda', -1.9441, 30.0619], ['Johannesburg', 'Gauteng, South Africa', -26.2041, 28.0473], ['Cape Town', 'Western Cape, South Africa', -33.9249, 18.4241], ['Kampala', 'Uganda', 0.3476, 32.5825],
  ['Dar es Salaam', 'Tanzania', -6.7924, 39.2083], ['Cairo', 'Egypt', 30.0444, 31.2357], ['London', 'England, United Kingdom', 51.5072, -0.1276], ['Manchester', 'England, United Kingdom', 53.4808, -2.2426], ['Houston', 'Texas, United States', 29.7604, -95.3698],
];
const PLACES = PLACE_ROWS.map(([name, detail, lat, lng]) => ({ id: `pl-${name.toLowerCase().replace(/\W+/g, '-')}-${detail.slice(0, 3).toLowerCase()}`, name, detail, lat, lng }));
function findPlaces(text: string, near: [number, number] | null) {
  const t = text.trim().toLowerCase();
  if (t.length < 2) return [];
  const hits = PLACES.filter((p) => `${p.name} ${p.detail}`.toLowerCase().includes(t));
  const score = (p: (typeof PLACES)[number]) => (p.name.toLowerCase().startsWith(t) ? 0 : 1) * 1e5 + (near ? km(near, [p.lat, p.lng]) : 0);
  return hits.sort((a, b) => score(a) - score(b)).slice(0, 8);
}

function searchCentres(q: URLSearchParams) {
  const said = understand(q.get('q') ?? '');
  const scanType = q.get('scanType') || said.scanType || '';
  const parts = (q.get('bodyParts') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts.length && said.bodyPart) parts.push(said.bodyPart);
  const area = (q.get('area') ?? '').toLowerCase();
  const contrast = (q.get('contrast') as Contrast | null) || said.contrast;
  const text = said.rest;
  // A saved place (phase 5) gives its area's middle; "Use my location" gives the device's.
  const placeGeo = q.get('nearArea') ? AREA_GEO[Object.keys(AREA_GEO).find((k) => k.toLowerCase() === q.get('nearArea')!.toLowerCase()) ?? ''] : undefined;
  const here: [number, number] | null = q.get('lat') && q.get('lng') ? [Number(q.get('lat')), Number(q.get('lng'))] : placeGeo ?? null;
  const only = (q.get('ids') ?? '').split(',').filter(Boolean);
  const minRating = Number(q.get('minRating') ?? 0) || 0;
  const minPrice = Number(q.get('minPrice') ?? 0) || 0;
  const maxPrice = Number(q.get('maxPrice') ?? 0) || Infinity;
  const open = q.get('open');
  const today = lagosYmd();
  const rows = centres
    .filter((c) => !only.length || only.includes(c.providerId))
    .filter((c) => !scanType || c.services.some((s) => s.scanType === scanType))
    .filter((c) => !text || c.name.toLowerCase().includes(text) || c.address.area.toLowerCase().includes(text))
    .filter((c) => !area || [c.address.area, c.address.city, c.address.state].some((x) => x.toLowerCase().includes(area) || area.includes(x.toLowerCase())))
    .filter((c) => q.get('instant') !== '1' || c.instantBooking)
    .filter((c) => !minRating || (c.rating?.average ?? 0) >= minRating)
    .map((c) => {
      const m = scanType && parts.length ? matchVisit(c, { scanType, bodyParts: parts, contrast }) : null;
      if (scanType && parts.length && !m) return null;
      // Not sure about contrast: send the with-contrast services too, so the price difference can be shown.
      const alt = m && !contrast && catalog.contrastTypes.includes(scanType) ? matchVisit(c, { scanType, bodyParts: parts, contrast: 'With Contrast' }) : null;
      const used = m ? [...new Map([...m.lines, ...(alt?.lines ?? [])].map((l) => [l.service.serviceId, l.service])).values()] : c.services.filter((s) => !scanType || s.scanType === scanType);
      const total = m?.total ?? Math.min(...used.map((s) => s.price));
      const geo = AREA_GEO[c.address.area];
      const distanceKm = here && geo ? km(here, geo) : c.distanceKm;
      return { ...c, distanceKm, services: used, nextSlot: firstFree(c, used.slice(0, 1).map((s) => s.serviceId)), _total: total };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .filter((c) => c._total >= minPrice && c._total <= maxPrice)
    .filter((c) => !open || (c.nextSlot && (open === 'today' ? c.nextSlot.date === today : open === 'tomorrow' ? c.nextSlot.date <= addDays(today, 1) : c.nextSlot.date <= addDays(today, 6))));
  const soon = (c: (typeof rows)[number]) => (c.nextSlot ? slotTime(c.nextSlot) : Infinity);
  // Best match (D121): each of price, distance, soonest time and rating scored 0 to 1 across these results, then blended.
  // Instant booking only breaks ties, so a dearer or farther centre doesn't win just for accepting at once.
  const span = (xs: number[]) => { const f = xs.filter(Number.isFinite); return [Math.min(...f), Math.max(...f)] as const; };
  const [pLo, pHi] = span(rows.map((c) => c._total));
  const [dLo, dHi] = span(rows.map((c) => c.distanceKm ?? NaN));
  const [sLo, sHi] = span(rows.map(soon));
  const low = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? (hi > lo ? (hi - v) / (hi - lo) : 1) : 0);
  const best = (c: (typeof rows)[number]) => Math.round(1000 * (0.3 * low(c._total, pLo, pHi) + 0.25 * low(c.distanceKm ?? NaN, dLo, dHi) + 0.25 * low(soon(c), sLo, sHi) + 0.2 * ((c.rating?.average ?? 3.5) - 1) / 4));
  const sorts: Record<string, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
    price: (a, b) => a._total - b._total,
    rating: (a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0),
    soonest: (a, b) => soon(a) - soon(b),
    nearest: (a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99),
    recommended: (a, b) => best(b) - best(a) || Number(b.instantBooking) - Number(a.instantBooking),
  };
  rows.sort(sorts[q.get('sort') ?? 'recommended'] ?? sorts.recommended!);
  const limit = Math.min(30, Math.max(1, Number(q.get('limit') ?? 12) || 12));
  const page = Math.max(1, Number(q.get('page') ?? 1) || 1);
  return {
    centres: rows.slice((page - 1) * limit, page * limit).map(({ _total, ...c }) => { void _total; return c; }),
    total: rows.length, page, hasMore: page * limit < rows.length,
    understood: { scanType: scanType || null, bodyParts: parts, contrast: contrast ?? null, code: said.code ?? null, centreName: said.centreName ?? null, didYouMean: said.didYouMean ?? null },
    areas: [...new Set(centres.map((c) => c.address.area))].sort(),
  };
}

function centreRef(c: Centre): NonNullable<Booking['centre']> {
  return { providerId: c.providerId, name: c.name, address: c.address, phone: c.phone, instantBooking: c.instantBooking, confirmWithinHours: c.confirmWithinHours };
}

/** Puts a centre, its services and a time on a booking, and moves it to requested or accepted. */
function place(b: Booking, c: Centre, serviceIds: string[], slot: Slot): string | null {
  const svcs = serviceIds.map((sid) => c.services.find((s) => s.serviceId === sid));
  if (!svcs.length || svcs.some((s) => !s)) return 'That centre no longer offers this. Choose another centre.';
  if (slotTime(slot) < now() + 30 * 60_000) return 'That time has passed. Choose another time.';
  if (taken(c.providerId, slot.date, slot.time) || busy(c.providerId, slot.date, slot.time)) return 'Someone has just taken that time. Choose another.';
  const lines = b.scan.bodyParts.length === svcs.length
    ? svcs.map((s, i) => ({ serviceId: s!.serviceId, bodyPart: b.scan.bodyParts[i] ?? s!.bodyPart, name: s!.name, price: s!.price }))
    : svcs.map((s) => ({ serviceId: s!.serviceId, bodyPart: s!.bodyPart, name: s!.name, price: s!.price }));
  const total = lines.reduce((n, l) => n + l.price, 0);
  const fee = transactionFee(total, policy);
  b.centre = centreRef(c);
  b.services = lines;
  b.slot = slot;
  b.money = { serviceTotal: total, transactionFee: fee, discount: 0, amountDue: total + fee, payment: 'none' };
  b.preparation = prepFor(c, lines.map((l) => l.serviceId));
  b.bring = ['A photo ID', ...(c.bring ?? [])];
  b.atCentreCharges = c.atCentreCharges;
  b.freeReschedulesLeft = policy.freeReschedulesInWindow;
  event(b, 'requested', 'person');
  const m = db.meta[b.id]!;
  if (c.instantBooking) {
    b.state = 'accepted';
    b.acceptBy = null;
    b.payBy = iso(payByTime(now(), slot, policy));
    event(b, 'accepted', 'centre', 'Instant booking');
  } else {
    b.state = 'requested';
    b.acceptBy = iso(now() + policy.centreAnswerHours * 3_600_000);
    m.decideAt = now() + ANSWER_MS;
    // Marina Scan Centre says no in the demo, so the "choose another centre" path can be seen.
    m.decision = c.providerId === 'prov-marina' ? 'decline' : 'accept';
  }
  return null;
}

/** Three centres that can do the same visit, soonest first (D97). */
function alternatives(b: Booking): Centre[] {
  return centres
    .filter((c) => c.providerId !== b.centre?.providerId)
    .map((c) => ({ c, m: matchVisit(c, b.scan) }))
    .filter((x) => x.m)
    .map(({ c, m }) => ({ ...c, services: [...new Map(m!.lines.map((l) => [l.service.serviceId, l.service])).values()], nextSlot: firstFree(c, m!.lines.map((l) => l.service.serviceId)) }))
    .sort((a, b) => Number(b.instantBooking) - Number(a.instantBooking) || (a.nextSlot ? slotTime(a.nextSlot) : Infinity) - (b.nextSlot ? slotTime(b.nextSlot) : Infinity))
    .slice(0, 3);
}

/* ───────── Referral links ───────── */

function referralBooking(token: string, ownerId: string, person: Person): Booking {
  const r = referralSeeds.find((x) => x.token === token)!;
  const bid = id('bk');
  const b: Booking = {
    id: bid, reference: `RQ-${bid.slice(-4)}`, state: 'to_book', source: 'referral',
    referral: { id: `REF-${token.slice(5, 9).toUpperCase()}`, doctorName: r.doctorName, reason: r.reason },
    person, centre: null, scan: r.scan, services: [], slot: null, centreLocked: !!r.centreId,
    money: { serviceTotal: 0, transactionFee: 0, discount: 0, amountDue: 0, payment: 'none' },
    expiresAt: iso(now() + policy.referralExpiryDays * 864e5), freeReschedulesLeft: 1, createdAt: iso(), events: [{ type: 'to_book', at: iso(now() - 3_600_000), by: 'doctor' }],
  };
  db.bookings.unshift(b);
  db.meta[bid] = { owner: ownerId };
  // The doctor chose the centre and time: book it straight away (the person only pays, or changes the time).
  if (r.centreId && r.slot) {
    const c = centres.find((x) => x.providerId === r.centreId)!;
    const m = matchVisit(c, r.scan)!;
    let slot = r.slot;
    if (taken(c.providerId, slot.date, slot.time)) slot = firstFree(c, m.lines.map((l) => l.service.serviceId)) ?? slot;
    place(b, c, m.lines.map((l) => l.service.serviceId), slot);
    b.events = b.events.map((e) => (e.type === 'requested' ? { ...e, by: 'doctor' as const } : e));
  }
  db.claimed[token] = bid;
  return b;
}

/* ───────── Requests ───────── */

export async function mockFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'https://demo.invalid');
  const method = (init.method ?? 'GET').toUpperCase();
  const path = url.pathname.replace(/^.*?\/api\/v1/, '');
  const headers = new Headers(init.headers);
  await wait(200 + Math.random() * 350, init.signal);
  db = load();
  tick();
  const body = (init.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
  const who = caller(headers);
  if (who.account) attachMine(who.account);
  if (!who.guestPhone && typeof body.guestToken === 'string') who.guestPhone = db.guests[body.guestToken];
  const res = route(method, path, url.searchParams, body, who, headers);
  save();
  return res;
}

function route(method: string, path: string, q: URLSearchParams, body: Record<string, unknown>, who: ReturnType<typeof caller>, headers: Headers): Response {
  const at = (rx: RegExp) => rx.exec(path);
  let m: RegExpExecArray | null;

  // Rules and lists
  if (method === 'GET' && path === '/policy') return ok({ policy });
  if (method === 'GET' && path === '/catalog') return ok({ catalog });

  // Discovery
  if (method === 'GET' && path === '/places') return ok({ places: findPlaces(q.get('q') ?? '', q.get('lat') ? [Number(q.get('lat')), Number(q.get('lng'))] : null) });
  if (method === 'GET' && path === '/places/reverse') {
    const at2: [number, number] = [Number(q.get('lat')), Number(q.get('lng'))];
    const near = [...PLACES].sort((a, b) => km(at2, [a.lat, a.lng]) - km(at2, [b.lat, b.lng]))[0];
    return ok({ place: near && km(at2, [near.lat, near.lng]) < 40 ? near : null });
  }
  if (method === 'GET' && path === '/centres') return ok(searchCentres(q));
  if (method === 'GET' && (m = at(/^\/centres\/([^/]+)$/))) {
    const c = centres.find((x) => x.providerId === decodeURIComponent(m![1]!));
    if (!c) return fail(404, "We couldn't find that centre.");
    const first = c.services.slice(0, 1).map((s) => s.serviceId);
    const soon = freeDays(c, first, lagosYmd(), 7).filter((d) => d.times.length).slice(0, 2);
    // Reviews from visits through ResQ show at once (D133), with the first name and initial.
    const fromVisits = db.bookings.filter((x) => x.centre?.providerId === c.providerId && x.review).map((x) => {
      const owner = db.accounts.find((a) => a.id === db.meta[x.id]?.owner);
      return { id: x.review!.id, author: owner ? `${owner.firstName} ${owner.lastName[0]}.` : 'A ResQ patient', rating: x.review!.rating, text: x.review!.text ?? '', at: x.review!.editedAt ?? x.review!.at, helpful: 0, mine: !!who.account && owner?.id === who.account.id };
    });
    const reviews = [...fromVisits, ...(c.reviews ?? [])].map((r) => ({ ...r, helpful: r.helpful + (db.helpful?.[r.id]?.length ?? 0), helpfulByMe: !!who.account && (db.helpful?.[r.id] ?? []).includes(who.account.id) }));
    return ok({ centre: { ...c, reviews, nextSlot: firstFree(c, first), soon } });
  }
  if (method === 'POST' && (m = at(/^\/centres\/([^/]+)\/reviews\/([^/]+)\/report$/))) {
    if (!who.account) return fail(401, 'Log in to report a review.', 'signed_out');
    (db.reviewReports ??= []).push({ reviewId: m[2]!, by: who.account.id, reason: String(body.reason ?? 'other'), at: iso() });
    return ok({});
  }
  if (method === 'POST' && (m = at(/^\/centres\/([^/]+)\/reviews\/([^/]+)\/helpful$/))) {
    if (!who.account) return fail(401, 'Log in to mark a review as helpful.', 'signed_out');
    const c = centres.find((x) => x.providerId === decodeURIComponent(m![1]!));
    const r = c?.reviews?.find((x) => x.id === m![2]);
    if (!c || !r) return fail(404, "We couldn't find that review.");
    db.helpful ??= {};
    const list = db.helpful[r.id] ?? [];
    db.helpful[r.id] = list.includes(who.account.id) ? list.filter((x) => x !== who.account!.id) : [...list, who.account.id];
    return ok({ review: { ...r, helpful: r.helpful + db.helpful[r.id]!.length, helpfulByMe: db.helpful[r.id]!.includes(who.account.id) } });
  }
  if (method === 'GET' && (m = at(/^\/centres\/([^/]+)\/slots$/))) {
    const c = centres.find((x) => x.providerId === decodeURIComponent(m![1]!));
    if (!c) return fail(404, "We couldn't find that centre.");
    return ok({ days: freeDays(c, (q.get('serviceIds') ?? '').split(',').filter(Boolean), q.get('from') || lagosYmd(), Math.min(21, Number(q.get('days') ?? 14) || 14)) });
  }

  // Guests (D111): the private link in the receipt opens the booking on any device.
  if (method === 'GET' && (m = at(/^\/b\/([^/]+)$/))) {
    const b = db.bookings.find((x) => x.id === decodeURIComponent(m![1]!));
    const mt = b ? db.meta[b.id] : undefined;
    if (!b || !mt?.linkKey || mt.linkKey !== q.get('k')) return fail(404, "This link isn't valid. Use the latest message from ResQ.", 'not_found');
    if (!mt.owner.startsWith('guest:')) return fail(409, 'This booking is in an account now. Log in to see it.', 'in_account');
    const token = Object.entries(db.guests).find(([, ph]) => `guest:${ph}` === mt.owner)?.[0] ?? guestToken(mt.owner.slice(6));
    return ok({ booking: b, guestToken: token });
  }
  // Reading a request letter from a photo (phase 5). The demo reads the file's name; the real one reads the page.
  if (method === 'POST' && (m = at(/^\/uploads\/([^/]+)\/read$/))) {
    const f = db.files?.[m[1]!];
    if (!f) return fail(404, 'Add the letter again.');
    const n = f.name.toLowerCase();
    const guess: [string | null, string[], Contrast | 'Not Specified' | null] =
      /knee/.test(n) ? ['MRI Scan', ['Knee'], 'Without Contrast'] : /chest|xray|x-ray/.test(n) ? ['X-Ray', ['Chest'], null] : /pelvi|abdom|ultra/.test(n) ? ['Ultrasound', ['Pelvis'], null]
        : /ct|head|brain/.test(n) ? ['CT Scan', ['Head and brain'], 'Not Specified'] : /blood|fbc|lab/.test(n) ? ['Lab test', ['Full blood count'], null] : [null, [], null];
    return ok({ reading: { scanType: guess[0], bodyParts: guess[1], contrast: guess[2], doctorName: guess[0] ? 'Dr A. Nwosu' : null, sure: !!guess[0] && !/ct|head/.test(n) } });
  }
  if (method === 'POST' && path === '/uploads') {
    if (Number(body.size) > 10 * 1024 * 1024) return fail(413, 'That file is over 10 MB. Try a photo or a smaller PDF.');
    if (!/^(image\/|application\/pdf)/.test(String(body.type))) return fail(400, 'Upload a photo or a PDF.');
    const fileId = id('file');
    db.files ??= {};
    db.files[fileId] = { name: String(body.name), size: Number(body.size), type: String(body.type) };
    return ok({ fileId });
  }
  if (method === 'POST' && path === '/consults/callback') {
    if (!body.name || !/^\+\d{10,15}$/.test(String(body.phone ?? ''))) return fail(400, 'Enter your name and a phone number we can call.');
    const k = { id: id('cb'), key: Math.random().toString(36).slice(2, 12), owner: who.account?.id ?? null, status: 'waiting' as const, when: (['morning', 'afternoon', 'evening', 'any'] as const).find((w) => w === body.when) ?? 'any', phone: String(body.phone), concern: String(body.concern ?? '').slice(0, 2000), callBy: iso(now() + 2 * 3_600_000), createdAt: iso(), bookingId: typeof body.bookingId === 'string' ? body.bookingId : null };
    (db.consults ??= []).push(k);
    return ok({ id: k.id, callBy: k.callBy, key: k.key });
  }

  // Sign-in: the same calls and answers as the website's sign-in (D89)
  if (method === 'POST' && path === '/auth/otp/send') {
    const dest = String(body.destination ?? '');
    if (body.channel === 'phone' ? !/^\+\d{10,15}$/.test(dest) : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(dest)) return fail(400, 'Check the details and try again.');
    return ok({ resendAt: now() + 30_000 });
  }
  if (method === 'POST' && path === '/auth/otp/verify') {
    if (body.code !== DEMO_CODE) return json(400, { success: false, message: "That code is not right. Check it and try again.", error: 'wrong', left: 4 });
    const dest = String(body.destination ?? '');
    const a = db.accounts.find((x) => (body.channel === 'phone' ? samePhone(x.phone, dest) : x.email?.toLowerCase() === dest.toLowerCase()));
    if (body.purpose === 'reset') return a ? ok({ resetToken: `rst:${a.id}` }) : ok({ needsSetup: true, setupToken: `reg:${body.channel}:${dest}` });
    if (a) { if (body.channel === 'email') a.emailVerified = true; return ok({ token: newSession(a), data: core(a) }); }
    return ok({ needsSetup: true, setupToken: `reg:${body.channel}:${dest}` });
  }
  if (method === 'POST' && path === '/auth/otp/complete-setup') {
    const m2 = /^reg:(phone|email):(.+)$/.exec(String(body.setupToken ?? ''));
    if (!m2) return json(401, { success: false, error: 'regexpired', message: 'Start again from your phone number.' });
    const phone = m2[1] === 'phone' ? m2[2]! : String(body.phoneNumber ?? '');
    const email = m2[1] === 'email' ? m2[2]! : String(body.email ?? '');
    if (phone && db.accounts.some((x) => samePhone(x.phone, phone))) return json(409, { success: false, error: 'phoneTaken', message: 'That number is already on another account.' });
    if (email && db.accounts.some((x) => x.email?.toLowerCase() === email.toLowerCase())) return json(409, { success: false, error: 'emailTaken', message: 'That email is already on another account.' });
    const a: Account = { id: id('usr'), firstName: String(body.firstName), lastName: String(body.lastName), email: email || undefined, phone, address: null, photoUrl: null, emailVerified: m2[1] === 'email', hasPassword: false, notifications: { reminders: true, whatsapp: false, email: true, push: false, offers: false, offersAt: null } };
    db.accounts.push(a);
    return ok({ token: newSession(a), data: core(a) });
  }
  if (method === 'POST' && path === '/auth/portal-login') {
    const ident = String(body.identifier ?? '').trim();
    const a = db.accounts.find((x) => samePhone(x.phone, ident.replace(/^0/, '+234')) || x.email?.toLowerCase() === ident.toLowerCase());
    if (!a || body.password !== DEMO_PASSWORD) return json(401, { success: false, message: 'That phone number or email and password do not match.', left: 4 });
    // Two-step sign-in (phase 5): the password is not enough; a code follows.
    if (a.twoStep?.on) {
      const challenge = `ch-${Math.random().toString(36).slice(2, 12)}`;
      (db.challenges ??= {})[challenge] = { accountId: a.id, until: now() + 10 * 60_000 };
      return ok({ twoStep: { challenge, channel: a.twoStep.channel, sentTo: a.twoStep.channel === 'email' ? maskEmail(a.email ?? '') : mask(a.phone) } });
    }
    return ok({ token: newSession(a), data: core(a) });
  }
  if (method === 'POST' && path === '/auth/two-step/verify') {
    const ch = db.challenges?.[String(body.challenge ?? '')];
    if (!ch || ch.until < now()) return fail(400, 'That sign-in timed out. Start again.', 'expired');
    if (String(body.code ?? '') !== DEMO_CODE) return json(400, { success: false, message: 'That code is not right. Check it and try again.', code: 'bad_code', left: 4 });
    delete db.challenges![String(body.challenge)];
    const a = db.accounts.find((x) => x.id === ch.accountId)!;
    return ok({ token: newSession(a), data: core(a) });
  }
  if (method === 'POST' && path === '/auth/otp/reset-password') {
    const a = db.accounts.find((x) => `rst:${x.id}` === body.resetToken);
    if (!a) return fail(401, 'This reset has expired. Start again.');
    return ok({ token: newSession(a), data: core(a) });
  }
  if (method === 'POST' && path === '/auth/handoff/exchange') {
    if (body.code !== 'demo') return fail(401, 'This sign-in link has expired. Sign in again.', 'handoff_expired');
    const a = db.accounts.find((x) => x.id === seedAccount.id)!;
    return ok({ data: { ...core(a), token: newSession(a) } });
  }

  // Account recovery when the phone is lost: the verified email, then the new phone.
  if (method === 'POST' && path === '/auth/recover/code') return ok({ sentTo: maskEmail(String(body.email ?? '')) });
  if (method === 'POST' && path === '/auth/recover/verify') {
    if (String(body.code) !== DEMO_CODE) return fail(400, "That code doesn't match. Check your email and try again.", 'bad_code');
    const a = db.accounts.find((x) => x.emailVerified && x.email?.toLowerCase() === String(body.email ?? '').toLowerCase());
    if (!a) return fail(404, "We couldn't find an account with that verified email. Contact us and we'll help you get back in.", 'not_found');
    const t = `rc-${Math.random().toString(36).slice(2, 12)}`;
    db.recovery ??= {};
    db.recovery[t] = { accountId: a.id, until: now() + 15 * 60_000 };
    return ok({ recoveryToken: t, phoneHint: mask(a.phone) });
  }
  if (method === 'POST' && (path === '/auth/recover/phone/code' || path === '/auth/recover/phone/verify')) {
    const rec = db.recovery?.[String(body.recoveryToken ?? '')];
    if (!rec || rec.until < now()) return fail(401, 'That took too long. Start again with your email.', 'expired');
    const phone = String(body.phone ?? '');
    if (!/^\+\d{10,15}$/.test(phone)) return fail(400, 'Check the number and try again.', 'bad_phone');
    if (db.accounts.some((x) => x.id !== rec.accountId && samePhone(x.phone, phone))) return fail(409, 'That number is on another ResQ account.', 'in_use');
    if (path.endsWith('/code')) return ok({ sentTo: mask(phone) });
    if (String(body.code) !== DEMO_CODE) return fail(400, "That code doesn't match. Check the text and try again.", 'bad_code');
    const a = db.accounts.find((x) => x.id === rec.accountId)!;
    a.phone = phone;
    logChange(a, 'recovered', mask(phone));
    delete db.recovery![String(body.recoveryToken)];
    // Every other session ends: whoever has the old phone is signed out.
    for (const [t, v] of Object.entries(db.tokens)) if (v === a.id) delete db.tokens[t];
    return ok({ token: newSession(a), data: core(a) });
  }
  // The website's sign-up, prefilled for a guest (D125).
  if (method === 'POST' && path === '/auth/signup-intent') {
    const ref = `su-${Math.random().toString(36).slice(2, 10)}`;
    db.intents ??= {};
    db.intents[ref] = { phone: String(body.phone ?? ''), firstName: body.firstName as string | undefined, lastName: body.lastName as string | undefined, email: body.email as string | undefined, until: now() + 15 * 60_000 };
    return ok({ ref, expiresAt: iso(now() + 15 * 60_000) });
  }
  if (method === 'GET' && (m = at(/^\/auth\/signup-intent\/([^/]+)$/))) {
    const it = db.intents?.[decodeURIComponent(m[1]!)];
    if (!it || it.until < now()) return fail(404, 'That link has expired. Start again from your booking.', 'expired');
    const { until, ...details } = it;
    void until;
    return ok(details);
  }
  if (method === 'GET' && (m = at(/^\/r\/code\/([^/]+)$/))) {
    const token = REFERRAL_CODES[decodeURIComponent(m[1]!).trim().toUpperCase()];
    return token ? ok({ token }) : fail(404, "We couldn't find that referral code. Check it against your doctor's form.", 'not_found');
  }

  // Referral links (D118): a locked preview, then one code to the referral's phone. The clinical note is never shown.
  if ((m = at(/^\/r\/([^/]+)(\/claim|\/code|\/verify)?$/))) {
    const token = decodeURIComponent(m[1]!);
    const r = referralSeeds.find((x) => x.token === token);
    if (!r) return fail(404, "This link isn't valid. Ask your doctor to send it again.", 'not_found');
    const claimedId = db.claimed[token];
    const claimed = claimedId ? db.bookings.find((b) => b.id === claimedId) : undefined;
    const signedInMatches = !!who.account && samePhone(who.account.phone, r.person.phone);
    const access = String(body.access ?? headers.get('X-Referral-Access') ?? '');
    const hasAccess = !!access && db.refAccess?.[access]?.token === token && db.refAccess[access]!.until > now();
    const view = (unlocked: boolean): ReferralPreview => {
      const c = r.centreId ? centres.find((x) => x.providerId === r.centreId) : null;
      return {
        token, doctorName: r.doctorName, personLabel: `${r.person.firstName} ${r.person.lastName[0]}.`,
        scanLabel: r.scan.scanType.replace(' Scan', ''), state: r.expired ? 'expired' : claimed ? 'claimed' : 'open',
        locked: !unlocked, phoneHint: mask(r.person.phone),
        ...(unlocked ? {
          person: { firstName: r.person.firstName, lastName: r.person.lastName, dob: r.person.dob, sex: r.person.sex },
          scan: r.scan, centre: c ? { name: c.name, area: c.address.area } : null, slot: r.slot, expiresAt: iso(now() + 30 * 864e5),
        } : {}),
        matchesSignedIn: signedInMatches, otherAccount: !!who.account && !signedInMatches,
        bookingId: claimed && (signedInMatches || owns(claimed, who) || hasAccess) ? claimed.id : null,
      };
    };
    if (method === 'GET' && !m[2]) return ok({ referral: view(signedInMatches || hasAccess) });
    if (r.expired) return fail(410, 'This referral has expired. Ask your doctor for a new one.', 'expired');
    if (method === 'POST' && m[2] === '/code') {
      if (who.account && !signedInMatches) return fail(403, `This referral is for ${r.person.firstName} ${r.person.lastName[0]}. Switch account to open it.`, 'other_account');
      return ok({ sentTo: mask(r.person.phone) });
    }
    if (method === 'POST' && m[2] === '/verify') {
      if (String(body.code) !== DEMO_CODE) return fail(400, "That code doesn't match. Check the text and try again.", 'bad_code');
      const a2 = `ra-${Math.random().toString(36).slice(2, 12)}`;
      db.refAccess ??= {};
      db.refAccess[a2] = { token, until: now() + 30 * 60_000 };
      return ok({ referral: view(true), access: a2 });
    }
    if (method === 'POST' && m[2] === '/claim') {
      if (!who.account && !(body.consent as { terms?: string } | undefined)?.terms) return fail(400, 'Agree to the terms and privacy notice to continue.', 'consent_needed');
      if (who.account && !signedInMatches) return fail(403, `This referral is for ${r.person.firstName} ${r.person.lastName[0]}. Switch account to open it.`, 'other_account');
      if (!signedInMatches && !hasAccess) return fail(401, 'Enter the code we texted to open this referral.', 'code_needed');
      const corr = body.person as { firstName: string; lastName: string; dob?: string; sex?: Person['sex']; email?: string } | undefined;
      const person: Person = { ...r.person, ...(corr ?? {}) };
      const changed = corr ? ([['firstName', 'first name'], ['lastName', 'last name'], ['dob', 'date of birth'], ['sex', 'sex']] as const).filter(([k]) => corr[k] && corr[k] !== r.person[k]).map(([, l]) => l) : [];
      const owner = signedInMatches ? who.account!.id : `guest:${r.person.phone}`;
      const b = claimed ?? referralBooking(token, owner, person);
      if (!claimed) { db.meta[b.id] = { ...db.meta[b.id]!, owner }; if (changed.length) b.corrections = changed; }
      if (!signedInMatches) { b.guest = true; db.meta[b.id]!.linkKey ??= Math.random().toString(36).slice(2, 12); }
      return ok({ booking: b, ...(signedInMatches ? {} : { guestToken: guestToken(r.person.phone) }) });
    }
  }

  // Everything below needs an account or a guest token
  if (path.startsWith('/auth/me') || path === '/auth/logout') {
    if (!who.account) return fail(401, 'Sign in to continue.', 'signed_out');
    const me = who.account;
    if (method === 'GET' && path === '/auth/me') return ok({ account: me });
    if (method === 'PUT' && path === '/auth/me') {
      // The email is changed only through its code (contact/verify); the phone likewise.
      const { firstName, lastName, dob, sex, address, notifications, emergencyContact, nextOfKin, sameAsEmergency, searchPrefs } = body as Partial<Account>;
      if (firstName && lastName && (firstName !== me.firstName || lastName !== me.lastName)) logChange(me, 'name');
      if (dob && dob !== me.dob && me.dob) logChange(me, 'date_of_birth');
      if (notifications && notifications.offers !== me.notifications.offers) notifications.offersAt = notifications.offers ? iso() : null;
      if (!me.email && typeof body.email === 'string' && body.email) { me.email = body.email; me.emailVerified = false; }
      Object.assign(me, Object.fromEntries(Object.entries({ firstName, lastName, dob, sex, address, notifications, emergencyContact, nextOfKin, sameAsEmergency, searchPrefs }).filter(([, v]) => v !== undefined)));
      return ok({ account: me });
    }
    // Phase 5: saved centres, places, devices, two-step sign-in.
    if ((m = at(/^\/auth\/me\/centres\/([^/]+)$/))) {
      const pid = decodeURIComponent(m[1]!);
      const set = new Set(me.savedCentres ?? []);
      if (method === 'POST') { if (!centres.some((c) => c.providerId === pid)) return fail(404, "We couldn't find that centre."); set.add(pid); }
      if (method === 'DELETE') set.delete(pid);
      me.savedCentres = [...set].slice(0, 50);
      return ok({ account: me });
    }
    if (method === 'POST' && path === '/auth/me/places') {
      const label = String(body.label ?? '').trim(); const area = String(body.area ?? '').trim();
      if (!label || !area) return fail(400, 'Give the place a name and choose where it is.');
      if ((me.places ?? []).length >= 10) return fail(409, 'You can save up to 10 places.');
      me.places = [...(me.places ?? []), { id: id('pl'), label: label.slice(0, 30), area, city: body.city ? String(body.city) : undefined, street: body.street ? String(body.street).slice(0, 80) : undefined, ...(Number.isFinite(Number(body.lat)) && body.lat != null ? { lat: Number(body.lat), lng: Number(body.lng) } : {}) }];
      return ok({ account: me });
    }
    if (method === 'DELETE' && (m = at(/^\/auth\/me\/places\/([^/]+)$/))) { me.places = (me.places ?? []).filter((x) => x.id !== m![1]); return ok({ account: me }); }
    if (path === '/auth/me/sessions' || path.startsWith('/auth/me/sessions/')) {
      const list = ((db.sessions ??= {})[me.id] ??= [
        { id: 'ss-android', device: 'Chrome on an Android phone', place: 'Lagos, Nigeria', lastSeen: iso(now() - 3 * 864e5) },
        { id: 'ss-laptop', device: 'Safari on a Mac', place: 'Abuja, Nigeria', lastSeen: iso(now() - 9 * 864e5) },
      ]);
      const ua = headers.get('X-Device') ?? 'This browser';
      const view = () => ({ sessions: [{ id: 'current', device: ua, place: 'Lagos, Nigeria', lastSeen: iso(), current: true }, ...db.sessions![me.id]!.map((x) => ({ ...x, current: false }))] });
      if (method === 'GET') return ok(view());
      const sid = path.split('/')[4] ?? '';
      if (method === 'DELETE') { db.sessions![me.id] = sid === 'others' ? [] : list.filter((x) => x.id !== sid); logChange(me, 'devices'); return ok(view()); }
    }
    if (method === 'POST' && path === '/auth/me/two-step') {
      if (body.on !== true) { me.twoStep = { on: false, channel: me.twoStep?.channel ?? 'phone' }; logChange(me, 'two_step', 'Off'); return ok({ account: me }); }
      const channel = body.channel === 'email' ? 'email' : 'phone';
      if (channel === 'email' && !me.emailVerified) return fail(409, 'Verify your email first, in Personal information.', 'no_email');
      if (!body.code) { (db.twoStepPending ??= {})[me.id] = channel; return ok({ sentTo: channel === 'email' ? maskEmail(me.email ?? '') : mask(me.phone) }); }
      if (String(body.code) !== DEMO_CODE) return json(400, { success: false, message: 'That code is not right. Check it and try again.', code: 'bad_code' });
      me.twoStep = { on: true, channel: db.twoStepPending?.[me.id] ?? channel };
      logChange(me, 'two_step', 'On');
      return ok({ account: me });
    }

    // People you book for.
    if (path === '/auth/me/people' || path.startsWith('/auth/me/people/')) {
      const pid = decodeURIComponent(path.split('/')[4] ?? '');
      const pb = body as Partial<SavedPerson>;
      const check = () => !pb.firstName?.trim() || !pb.lastName?.trim() ? 'Enter their first and last name.' : !/^\d{4}-\d{2}-\d{2}$/.test(pb.dob ?? '') ? 'Enter their date of birth.' : pb.sex !== 'Female' && pb.sex !== 'Male' ? 'Choose their sex.' : null;
      const clean = (): Omit<SavedPerson, 'id'> => ({ firstName: pb.firstName!.trim(), lastName: pb.lastName!.trim(), dob: pb.dob!, sex: pb.sex!, relationship: pb.relationship?.trim() || undefined, phone: pb.phone || undefined });
      if (method === 'POST' && !pid) {
        const e = check(); if (e) return fail(400, e);
        if ((me.people ?? []).length >= 20) return fail(409, 'You can save up to 20 people.');
        me.people = [...(me.people ?? []), { id: id('ppl'), ...clean() }];
        return ok({ account: me });
      }
      const at = (me.people ?? []).findIndex((x) => x.id === pid);
      if (at < 0) return fail(404, "We couldn't find that person.");
      if (method === 'PUT') { const e = check(); if (e) return fail(400, e); me.people![at] = { id: pid, ...clean() }; return ok({ account: me }); }
      if (method === 'DELETE') { me.people = me.people!.filter((x) => x.id !== pid); return ok({ account: me }); }
    }
    if (method === 'POST' && path === '/auth/me/contact/code') {
      const kind = body.kind === 'email' ? 'email' : 'phone';
      const value = String(body.value ?? '').trim();
      if (kind === 'phone' ? !/^\+\d{10,15}$/.test(value) : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return fail(400, kind === 'phone' ? 'Check the number and try again.' : 'Check the email address.', 'bad_contact');
      if (db.accounts.some((x) => x.id !== me.id && (kind === 'phone' ? samePhone(x.phone, value) : x.email?.toLowerCase() === value.toLowerCase()))) return fail(409, kind === 'phone' ? 'That number is on another ResQ account.' : 'That email is on another ResQ account.', 'in_use');
      return ok({ sentTo: kind === 'phone' ? mask(value) : maskEmail(value) });
    }
    if (method === 'POST' && path === '/auth/me/contact/verify') {
      if (String(body.code) !== DEMO_CODE) return fail(400, "That code doesn't match. Check it and try again.", 'bad_code');
      const value = String(body.value ?? '').trim();
      if (body.kind === 'email') {
        const changed = me.email?.toLowerCase() !== value.toLowerCase();
        me.email = value; me.emailVerified = true;
        if (changed) logChange(me, 'email', maskEmail(value));
      } else {
        me.phone = value;
        logChange(me, 'phone', mask(value));
      }
      return ok({ account: me });
    }
    if (method === 'PUT' && path === '/auth/me/photo') {
      const data = String(body.data ?? '');
      if (!data.startsWith('data:image/') || data.length > 400_000) return fail(400, 'Use a photo under 300 KB. The app shrinks it for you.', 'bad_photo');
      me.photoUrl = data;
      logChange(me, 'photo');
      return ok({ account: me });
    }
    if (method === 'DELETE' && path === '/auth/me/photo') { me.photoUrl = null; logChange(me, 'photo', 'removed'); return ok({ account: me }); }
    if (method === 'POST' && path === '/auth/me/password') {
      if (me.hasPassword && body.current !== DEMO_PASSWORD) return fail(400, "That isn't your current password.", 'bad_password');
      if (String(body.next ?? '').length < 8) return fail(400, 'Use at least 8 characters.', 'weak_password');
      me.hasPassword = true;
      logChange(me, 'password');
      return ok({ account: me });
    }
    if (method === 'GET' && path === '/auth/me/changes') return ok({ changes: db.changes?.[me.id] ?? [] });
    if (method === 'POST' && path === '/auth/me/export') {
      logChange(me, 'export_request');
      return ok({ readyBy: iso(now() + 3 * 864e5) });
    }
    if (method === 'POST' && path === '/auth/logout') {
      const t = headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
      if (t) delete db.tokens[t];
      return ok({});
    }
    if (method === 'POST' && path === '/auth/me/code') return ok({ sentTo: mask(who.account.phone) });
    if (method === 'DELETE' && path === '/auth/me') {
      // Not while a visit is booked and paid, or a refund is still on its way.
      const open = db.bookings.filter((b) => db.meta[b.id]?.owner === me.id && (b.state === 'paid' || (b.refund && b.refund.status !== 'refunded')));
      if (open.length) return fail(409, open.some((b) => b.state === 'paid') ? 'You have a paid visit coming up. Cancel it or keep it before deleting your account.' : 'A refund is still on its way. You can delete your account once it arrives.', 'open_items');
      if (body.code !== DEMO_CODE) return fail(400, "That code isn't right. Check the text and try again.", 'bad_code');
      const aid = who.account.id;
      db.accounts = db.accounts.filter((x) => x.id !== aid);
      for (const [t, v] of Object.entries(db.tokens)) if (v === aid) delete db.tokens[t];
      return ok({});
    }
  }

  // Demo only: the in-app stand-in for Paystack's checkout page, and the demo controls.
  if (method === 'POST' && (m = at(/^\/__demo\/paystack\/([^/]+)$/))) {
    const b = db.bookings.find((x) => db.meta[x.id]?.payRef === m![1]);
    if (!b) return fail(404, 'Unknown payment');
    const outcome = String(body.outcome);
    if (outcome === 'paid') settle(b, 'paid');
    else if (outcome === 'slow') { b.money.payment = 'checking'; db.meta[b.id]!.checkingUntil = now() + CHECKING_MS; db.meta[b.id]!.outcome = 'paid'; }
    else if (outcome === 'failed') settle(b, 'failed');
    return ok({});
  }
  if (method === 'POST' && (m = at(/^\/__demo\/bookings\/([^/]+)\/(\w+)$/))) {
    const b = db.bookings.find((x) => x.id === m![1]);
    if (!b) return fail(404, 'Unknown booking');
    const what = m[2];
    if (what === 'centre_cancel' && b.state === 'paid') {
      b.state = 'cancelled_by_centre';
      event(b, 'cancelled_by_centre', 'centre', 'The scanner is out of service that day.');
      const amount = b.money.serviceTotal - b.money.discount;
      startRefund(b, amount, 'The centre cancelled');
    }
    const visitDone = (outcome: 'completed' | 'partly_completed') => {
      b.state = 'scanned';
      b.visit = { ...(b.visit ?? {}), checkedInAt: b.visit?.checkedInAt ?? iso(now() - 3_600_000), completedAt: iso(), outcome };
      b.reportsExpected = b.services.length - (b.visit.notDone?.length ?? 0);
      b.report = { status: 'preparing', turnaroundHours: 24, expectedBy: iso(now() + 24 * 3_600_000) };
      event(b, 'scanned', 'centre');
    };
    if (what === 'check_in' && b.state === 'paid') { b.state = 'checked_in'; b.visit = { checkedInAt: iso() }; event(b, 'checked_in', 'centre'); }
    if (what === 'scanned' && (b.state === 'paid' || b.state === 'checked_in')) visitDone('completed');
    if (what === 'partial' && (b.state === 'paid' || b.state === 'checked_in') && b.services.length > 1) {
      const last = b.services[b.services.length - 1]!;
      b.visit = { ...(b.visit ?? {}), notDone: [{ serviceId: last.serviceId, name: last.name, price: last.price }], note: 'The machine stopped working during your visit.' };
      visitDone('partly_completed');
      openCase(b, `Not done: ${last.name}`);
    }
    if (what === 'not_performed' && (b.state === 'paid' || b.state === 'checked_in')) {
      b.state = 'not_done';
      b.visit = { ...(b.visit ?? {}), outcome: 'not_performed', note: 'The scanner was out of service when you arrived.' };
      event(b, 'not_done', 'centre');
      openCase(b, 'The visit was not done');
    }
    if (what === 'no_show' && b.state === 'paid') { b.state = 'no_show'; b.visit = { outcome: 'no_show' }; event(b, 'no_show', 'centre'); }
    if (what === 'report' && (b.state === 'scanned' || b.state === 'report_ready')) {
      // Reports arrive one at a time: one per service done.
      const due = b.reportsExpected ?? b.services.length;
      const have = b.reports?.length ?? 0;
      if (have < due) {
        const line = b.services.filter((l) => !(b.visit?.notDone ?? []).some((x) => x.serviceId === l.serviceId))[have] ?? b.services[0]!;
        const title = /lab|screening/i.test(b.scan.scanType) ? line.name : visitTitle({ scanType: b.scan.scanType, bodyParts: [line.bodyPart ?? ''], contrast: null });
        b.reports = [...(b.reports ?? []), { id: id('rp'), title, status: 'final', readyAt: iso(), viewedAt: null, images: /lab|screening/i.test(b.scan.scanType) ? [] : [{ id: id('im'), name: `${title}.jpg`, type: 'image/jpeg', size: 790_000 }] }];
        b.state = 'report_ready';
        b.report = { ...b.report!, status: 'ready', readyAt: iso(), viewedAt: null };
        event(b, have ? 'report_added' : 'report_ready', 'centre');
        if (!/lab|screening/i.test(b.scan.scanType) && !b.collect) b.collect = { items: ['Your films'], where: `The front desk at ${b.centre?.name ?? 'the centre'}`, hours: 'Mon to Fri 8 AM to 6 PM', readyFrom: iso(), collectedAt: null };
      }
    }
    if (what === 'amend' && b.reports?.length) {
      const rp = b.reports[0]!;
      const versions = rp.versions?.length ? rp.versions : [{ version: 1, at: rp.readyAt, reason: null }];
      rp.versions = [{ version: versions[0]!.version + 1, at: iso(), reason: 'The radiologist added a finding' }, ...versions];
      rp.status = 'amended'; rp.viewedAt = null; rp.readyAt = iso();
      b.report = { ...b.report!, viewedAt: null };
      event(b, 'report_amended', 'centre');
    }
    if (what === 'answer' && b.state === 'requested') db.meta[b.id]!.decideAt = now();
    const mt = db.meta[b.id]!;
    if (what === 'ask_price' && !b.ask && b.state !== 'paid') {
      // A new price applies at checkout; nothing to approve (Mo, Dec 21).
      const up = Math.round((b.money.serviceTotal * 1.2) / 500) * 500;
      b.services = b.services.map((x, n) => (n === 0 ? { ...x, price: x.price + (up - b.money.serviceTotal) } : x));
      b.money = { ...b.money, serviceTotal: up, amountDue: up + transactionFee(up, policy) };
    }
    if (what === 'ask_time' && b.state === 'requested' && b.slot) {
      b.ask = { kind: 'time', slot: { date: addDays(b.slot.date, 1), time: '2:00 PM' }, note: 'That time is full.' };
      mt.decideAt = undefined; event(b, 'time_proposed', 'centre');
    }
    if (what === 'ask_letter' && b.state === 'requested') {
      b.ask = { kind: 'letter', note: "This scan needs a doctor's request letter. Add a photo of yours, or a ResQ doctor can call you, free." };
      mt.decideAt = undefined; event(b, 'letter_needed', 'centre');
    }
    if (what === 'price_drop' && b.state === 'paid') {
      // A lower price after paying: the difference goes back automatically (D130).
      const down = Math.round((b.money.serviceTotal * 0.9) / 500) * 500;
      const diff = b.money.serviceTotal - down;
      b.services = b.services.map((l) => ({ ...l, price: Math.round(l.price * (down / b.money.serviceTotal)) }));
      b.money.serviceTotal = down;
      event(b, 'price_changed', 'centre', 'Lower price');
      startRefund(b, diff, 'The centre lowered the price');
    }
    if (what === 'pay_by' && b.state === 'accepted') b.payBy = iso(now() - 1000);
    if (what === 'earlier' && b.slot && b.centre) {
      const c = centres.find((x) => x.providerId === b.centre!.providerId)!;
      const free = freeDays(c, b.services.map((l) => l.serviceId), lagosYmd(), 7).flatMap((d) => d.times.map((t) => ({ date: d.date, time: t }))).find((x) => slotTime(x) < slotTime(b.slot!) && slotTime(x) > now() + 3 * 3_600_000);
      const slot = free ?? { date: lagosYmd(new Date(now() + 864e5)), time: '8:00 AM' };
      b.earlier = { watching: true, offer: { slot, holdUntil: iso(now() + 30 * 60_000) } };
      event(b, 'time_proposed', 'resq', 'Earlier time open');
    }
    if (what === 'dispute' && b.money.paid) { b.money.dispute = { status: 'open', openedAt: iso(), outcome: null }; event(b, 'dispute_opened', 'resq'); }
    if (what === 'dispute_close' && b.money.dispute) { b.money.dispute = { ...b.money.dispute, status: 'closed', outcome: 'payment_stands' }; event(b, 'dispute_closed', 'resq'); }
    tick();
    return ok({ booking: b });
  }
  if (method === 'POST' && path === '/__demo/reset') { db = fresh(); return ok({}); }

  // Call-backs: yours when signed in, or with the key from the confirmation.
  if (method === 'GET' && path === '/consults') {
    if (!who.account) return fail(401, 'Log in to see this.', 'signed_out');
    return ok({ consults: (db.consults ?? []).filter((k) => k.owner === who.account!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicConsult) });
  }
  if ((m = at(/^\/consults\/([^/]+)(\/cancel|\/again)?$/)) && m[1] !== 'callback') {
    const k = consultFor(who, m[1]!, q.get('k'));
    if (!k) return fail(404, "We couldn't find that call. Use the link in your text.", 'not_found');
    const act = m[2] ?? '';
    if (method === 'GET' && !act) return ok({ consult: publicConsult(k) });
    if (method === 'PUT' && !act) {
      if (k.status !== 'waiting') return fail(409, 'This call has already happened.');
      k.when = (['morning', 'afternoon', 'evening', 'any'] as const).find((w) => w === body.when) ?? 'any';
      return ok({ consult: publicConsult(k) });
    }
    if (method === 'POST' && act === '/cancel') {
      if (k.status !== 'waiting') return fail(409, 'This call has already happened.');
      k.status = 'cancelled';
      return ok({ consult: publicConsult(k) });
    }
    if (method === 'POST' && act === '/again') {
      if (!['missed', 'cancelled', 'called'].includes(k.status)) return fail(409, 'This call is still waiting.');
      const n = { ...k, id: id('cb'), key: Math.random().toString(36).slice(2, 12), status: 'waiting' as const, callBy: iso(now() + 2 * 3_600_000), createdAt: iso(), outcome: null, summary: null, letter: null, doctorName: null };
      (db.consults ??= []).push(n);
      return ok({ consult: publicConsult(n), key: n.key });
    }
  }
  if (method === 'POST' && (m = at(/^\/__demo\/consults\/([^/]+)\/(\w+)$/))) {
    const k = (db.consults ?? []).find((x) => x.id === m![1]);
    if (!k) return fail(404, 'Unknown call');
    const what = m[2];
    if (what === 'missed') k.status = 'missed';
    if (what === 'no_scan') { k.status = 'called'; k.outcome = 'no_scan_needed'; k.doctorName = 'Dr Funmi Okafor'; k.summary = "We talked it through. You don't need a scan now. Rest, and see your own doctor if it isn't better in two weeks."; }
    if (what === 'letter') {
      const text = k.concern.toLowerCase();
      const pick: [string, string[]] = /knee/.test(text) ? ['MRI Scan', ['Knee']] : /back|spine/.test(text) ? ['MRI Scan', ['Spine']] : /chest|cough|lung/.test(text) ? ['X-Ray', ['Chest']] : /head|headache/.test(text) ? ['CT Scan', ['Head and brain']] : ['Ultrasound', ['Abdomen']];
      const fileId = id('file');
      (db.files ??= {})[fileId] = { name: 'ResQ request letter.pdf', size: 84_000, type: 'application/pdf' };
      k.status = 'called'; k.outcome = 'letter'; k.doctorName = 'Dr Funmi Okafor';
      k.summary = `A ${visitTitle({ scanType: pick[0], bodyParts: pick[1], contrast: null }).replace(/^(\w)/, (x) => x.toLowerCase())} is the right next step. Your letter is ready; book with it at any centre.`;
      k.letter = { fileId, name: 'ResQ request letter.pdf', scanType: pick[0], bodyParts: pick[1], contrast: pick[0] === 'MRI Scan' || pick[0] === 'CT Scan' ? 'Without Contrast' : null };
    }
    return ok({ consult: publicConsult(k) });
  }
  if (method === 'POST' && (m = at(/^\/__demo\/support\/([^/]+)\/(\w+)$/))) {
    const x = allCases().find((y) => y.c.id === m![1]);
    if (!x) return fail(404, 'Unknown case');
    const c = x.c;
    if (m[2] === 'resolve') {
      c.status = 'resolved';
      c.resolution = c.kind === 'charged_twice' || c.kind === 'payment' ? 'We refunded the extra payment to your card.' : 'Sorted with the centre. Thanks for your patience.';
      c.messages = [...(c.messages ?? []), { id: id('msg'), at: iso(), from: 'resq', text: `${c.resolution} If anything is still wrong, reopen this request.` }];
    }
    return ok({});
  }

  // Someone else pays by link (phase 5): public, shows nothing clinical.
  if ((m = at(/^\/pay-links\/([^/]+)(\/pay)?$/))) {
    const lk = db.payLinks?.[m[1]!];
    const b = lk ? db.bookings.find((x) => x.id === lk.bookingId) : undefined;
    if (!lk || !b) return fail(404, "This payment link isn't valid. Ask for a new one.", 'not_found');
    const state = b.money.payment === 'paid' ? 'paid' : lk.until < now() || b.state !== 'accepted' ? 'expired' : 'open';
    if (method === 'GET' && !m[2]) {
      const owner = db.accounts.find((a) => a.id === db.meta[b.id]?.owner);
      return ok({ link: { title: visitTitle(b.scan), centre: b.centre?.name ?? '', when: b.slot ? `${b.slot.date} ${b.slot.time}` : null, forName: `${b.person.firstName} ${b.person.lastName[0] ?? ''}.`, askedBy: owner ? `${owner.firstName} ${owner.lastName[0]}.` : `${b.person.firstName} ${b.person.lastName[0] ?? ''}.`, amount: b.money.amountDue, state } });
    }
    if (method === 'POST' && m[2] === '/pay') {
      if (state !== 'open') return fail(409, state === 'paid' ? 'This booking is already paid. Thank you.' : 'This link has expired. Ask for a new one.', 'not_payable');
      if (String(body.name ?? '').trim().length < 2) return fail(400, 'Enter your name.');
      const key = String(body.idempotencyKey ?? '');
      if (key && lk.payKey === key && lk.payRef) return ok({ checkoutUrl: `mock:paystack?ref=${lk.payRef}`, reference: lk.payRef, amount: b.money.amountDue });
      lk.payKey = key; lk.payRef = `PSK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`; lk.payer = String(body.name).trim();
      db.meta[b.id]!.payRef = lk.payRef; db.meta[b.id]!.outcome = undefined;
      return ok({ checkoutUrl: `mock:paystack?ref=${lk.payRef}`, reference: lk.payRef, amount: b.money.amountDue });
    }
  }
  // A guest books with no code (D111): the booking's phone becomes its guest pass.
  if (method === 'POST' && path === '/bookings' && !who.account) {
    const ph = String((body.contact as { phone?: string } | undefined)?.phone ?? (body.person as Person | undefined)?.phone ?? '');
    if (!/^\+\d{10,15}$/.test(ph)) return fail(400, 'Enter a phone number for updates about this booking.', 'bad_phone');
    who.guestPhone = ph;
  }
  if (!who.account && !who.guestPhone) return fail(401, 'Sign in to continue.', 'signed_out');

  if (method === 'GET' && path === '/bookings') {
    return ok({ bookings: db.bookings.filter((b) => owns(b, who)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  }
  if (method === 'POST' && path === '/bookings') {
    // One booking per action: the same key returns the booking it already made.
    const key = String(body.idempotencyKey ?? '');
    const made = key ? db.bookings.find((x) => db.meta[x.id]?.bookKey === key) : undefined;
    if (made) return ok({ booking: made, ...(who.account ? {} : { guestToken: guestToken(who.guestPhone!) }) });
    if (!who.account && !(body.consent as { terms?: string } | undefined)?.terms) return fail(400, 'Agree to the terms and privacy notice to book.', 'consent_needed');
    const c = centres.find((x) => x.providerId === body.centreId);
    if (!c) return fail(404, "We couldn't find that centre.");
    const person = body.person as Person;
    const bid = id('bk');
    const b: Booking = {
      id: bid, reference: `RQ-${bid.slice(-4)}`, state: 'requested', source: 'search', referral: null, person,
      bookedBy: body.forSomeoneElse ? (who.account ? { id: who.account.id, name: `${who.account.firstName} ${who.account.lastName}` } : { id: `guest:${who.guestPhone}`, name: String((body.contact as { name?: string } | undefined)?.name ?? '') }) : null,
      caregiver: (body.caregiver as Booking['caregiver']) ?? null, centre: null, scan: body.scan as Booking['scan'], services: [], slot: null, centreLocked: false,
      money: { serviceTotal: 0, transactionFee: 0, discount: 0, amountDue: 0, payment: 'none' }, freeReschedulesLeft: 1, createdAt: iso(), events: [],
    };
    db.meta[bid] = { owner: who.account ? who.account.id : `guest:${who.guestPhone}`, bookKey: key || undefined, consent: (body.consent as Consent | undefined) ?? undefined };
    const err = place(b, c, body.serviceIds as string[], body.slot as Slot);
    if (err) { delete db.meta[bid]; return fail(409, err, 'slot_unavailable'); }
    const f = body.letterFileId ? db.files?.[String(body.letterFileId)] : undefined;
    if (f) b.letter = { fileId: String(body.letterFileId), ...f };
    // Safety answers, a note for the centre and your number there go to the centre with the booking (D128).
    const safety = Array.isArray(body.safety) ? (body.safety as SafetyAnswer[]).filter((x) => ['yes', 'no', 'not_sure'].includes(x.answer)).slice(0, 12) : [];
    if (safety.length) b.safety = safety;
    if (typeof body.note === 'string' && body.note.trim()) b.note = body.note.trim().slice(0, 500);
    const num = typeof body.centrePatientNumber === 'string' ? body.centrePatientNumber.trim().slice(0, 30) : '';
    if (num) b.centrePatientNumber = num;
    if (who.account) {
      if (num) who.account.centreNumbers = { ...(who.account.centreNumbers ?? {}), [c.providerId]: num };
      // Booking for someone new: saved to your people for next time.
      if (body.forSomeoneElse && body.savePerson && !body.personId) {
        const sp: SavedPerson = { id: id('ppl'), firstName: person.firstName, lastName: person.lastName, dob: person.dob, sex: person.sex, phone: person.phone, relationship: (body.savePerson as { relationship?: string }).relationship || undefined };
        const dup = (who.account.people ?? []).some((x) => x.firstName.toLowerCase() === sp.firstName.toLowerCase() && x.lastName.toLowerCase() === sp.lastName.toLowerCase() && x.dob === sp.dob);
        if (!dup) who.account.people = [...(who.account.people ?? []), sp];
      }
    }
    // Contacts given at the first booking are saved to the account (D115).
    if (who.account) {
      if (body.emergencyContact && !who.account.emergencyContact) who.account.emergencyContact = body.emergencyContact as Account['emergencyContact'];
      if (body.nextOfKin && !who.account.nextOfKin) who.account.nextOfKin = body.nextOfKin as Account['nextOfKin'];
    }
    db.bookings.unshift(b);
    if (who.account) return ok({ booking: b });
    b.guest = true;
    db.meta[bid]!.linkKey = Math.random().toString(36).slice(2, 12);
    return ok({ booking: b, guestToken: guestToken(who.guestPhone!) });
  }

  if (method === 'GET' && (m = at(/^\/payments\/verify\/([^/]+)$/))) {
    const b = db.bookings.find((x) => db.meta[x.id]?.payRef === decodeURIComponent(m![1]!));
    if (!b) return fail(404, "We couldn't find that payment.", 'not_found');
    if (!owns(b, who)) return fail(403, 'This booking belongs to another account.', 'not_owner');
    const status = b.money.payment === 'paid' ? 'paid' : b.money.payment === 'checking' ? 'checking' : 'failed';
    return ok({ status, booking: b });
  }

  // Notifications and support (signed in).
  if (path === '/notices' || path === '/notices/read' || path === '/support' || path.startsWith('/support/')) {
    if (!who.account) return fail(401, 'Log in to see this.', 'signed_out');
    const me = who.account;
    if (method === 'GET' && path === '/notices') { const list = noticesFor(me); return ok({ notices: list, unread: list.filter((x) => !x.read).length }); }
    if (method === 'POST' && path === '/notices/read') {
      const cur = (db.noticeRead ??= {})[me.id] ?? { ids: [] };
      if (body.all) cur.allAt = iso(); else cur.ids = [...new Set([...cur.ids, ...((body.ids as string[] | undefined) ?? [])])].slice(-500);
      db.noticeRead[me.id] = cur;
      return ok({ unread: noticesFor(me).filter((x) => !x.read).length });
    }
    const mine = allCases().filter((x) => x.owner === me.id);
    const view = (x: { c: ProblemCase; b?: Booking }) => ({ ...x.c, title: caseTitle(x.c, x.b) });
    if (method === 'GET' && path === '/support') return ok({ cases: mine.sort((a, b) => (b.c.messages?.at(-1)?.at ?? b.c.createdAt).localeCompare(a.c.messages?.at(-1)?.at ?? a.c.createdAt)).map(view) });
    if (method === 'POST' && path === '/support') {
      const note = String(body.note ?? '').trim();
      if (note.length < 5) return fail(400, 'Tell us a little more, so we can help.');
      const c = { ...newCase(null, (body.kind as ProblemCase['kind']) ?? 'other', note.slice(0, 2000), body.photoName ? String(body.photoName) : undefined), owner: me.id };
      (db.generalCases ??= []).push(c);
      return ok({ case: c });
    }
    const m2 = path.match(/^\/support\/([^/]+)(\/[a-z]+)?$/);
    const x = m2 ? mine.find((y) => y.c.id === m2[1]) : undefined;
    if (!x) return fail(404, "We couldn't find that request.", 'not_found');
    const c = x.c;
    const act = m2![2] ?? '';
    if (method === 'GET' && !act) return ok({ case: view(x) });
    if (method === 'POST' && act === '/messages') {
      const text = String(body.text ?? '').trim();
      if (!text && !body.photoName) return fail(400, 'Write a message first.');
      if (c.status === 'resolved') return fail(409, 'This request is resolved. Reopen it to write again.', 'resolved');
      c.messages = [...(c.messages ?? []), { id: id('msg'), at: iso(), from: 'you', text: text.slice(0, 2000), photoName: body.photoName ? String(body.photoName) : null }];
      (db.caseReplyAt ??= {})[c.id] = now() + 15_000;
      c.replyBy = iso(now() + policy.supportReplyHours * 3_600_000);
      return ok({ case: c });
    }
    if (method === 'POST' && act === '/reopen') {
      if (c.status !== 'resolved') return fail(409, 'This request is still open.');
      const text = String(body.text ?? '').trim();
      if (text.length < 3) return fail(400, "Tell us what's still wrong.");
      c.status = 'open'; c.reopenedAt = iso(); c.rating = null;
      c.messages = [...(c.messages ?? []), { id: id('msg'), at: iso(), from: 'you', text: text.slice(0, 2000) }];
      c.replyBy = iso(now() + policy.supportReplyHours * 3_600_000);
      (db.caseReplyAt ??= {})[c.id] = now() + 15_000;
      return ok({ case: c });
    }
    if (method === 'POST' && act === '/rate') {
      if (c.status !== 'resolved') return fail(409, 'You can rate this once it is resolved.');
      const stars = Math.round(Number(body.stars));
      if (!(stars >= 1 && stars <= 5)) return fail(400, 'Choose from 1 to 5 stars.');
      c.rating = { stars, note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 600) : null, at: iso() };
      return ok({ case: c });
    }
  }

  // Payments & Refunds: every payment, balance and refund, newest first.
  if (method === 'GET' && path === '/payments') {
    const items: MoneyItem[] = [];
    for (const b of db.bookings.filter((x) => owns(x, who))) {
      const base = { bookingId: b.id, reference: b.reference, title: visitTitle(b.scan), personLabel: b.bookedBy ? `${b.person.firstName} ${b.person.lastName}` : null };
      const p = b.money.paid;
      if (p) items.push({ ...base, kind: 'payment', amount: p.amount, at: p.at, status: b.money.dispute?.status === 'open' ? 'disputed' : 'paid', source: p.source ?? null });
      else if (b.money.payment === 'checking' || b.money.payment === 'failed') items.push({ ...base, kind: 'payment', amount: b.money.amountDue, at: b.events.filter((e) => e.type === 'payment_failed' || e.type === 'accepted').at(-1)?.at ?? b.createdAt, status: b.money.payment === 'checking' ? 'checking' : 'failed', source: null });
      for (const x of b.money.extraPayments ?? []) items.push({ ...base, kind: 'balance', amount: x.amount, at: x.at, status: 'paid', source: x.source ?? null });
      if (b.refund) items.push({ ...base, kind: 'refund', amount: b.refund.amount, at: b.events.filter((e) => e.type.startsWith('cancelled') || e.type === 'price_approved').at(-1)?.at ?? iso(), status: b.refund.status, source: b.refund.to });
    }
    return ok({ items: items.sort((a, b) => b.at.localeCompare(a.at)) });
  }

  if ((m = at(/^\/bookings\/([^/]+)(\/[a-z-]+(?:\/[a-z0-9-]+)?)?$/))) {
    const b = db.bookings.find((x) => x.id === decodeURIComponent(m![1]!));
    if (!b) return fail(404, "We couldn't find that booking.", 'not_found');
    if (!owns(b, who)) return fail(403, 'This booking belongs to another account.', 'not_owner');
    const meta = db.meta[b.id]!;
    const action = m[2] ?? '';

    if (method === 'GET' && !action) return ok({ booking: b });
    // Guests: changes, cancelling, refunds and results need the account, where the phone is checked (D111).
    if (!who.account && (['/reschedule', '/cancel', '/cancel-quote', '/report'].includes(action) || action.startsWith('/images'))) {
      return fail(403, `Create an account with ${mask(b.person.phone ?? '')} to do this. It takes a minute.`, 'account_needed');
    }

    if (method === 'POST' && action === '/pay' && b.state === 'paid' && (b.money.balanceDue ?? 0) > 0) {
      // The difference after an approved price rise (D130).
      const key = String(body.idempotencyKey ?? '');
      if (key && meta.payKey === key && meta.payRef) return ok({ checkoutUrl: `mock:paystack?ref=${meta.payRef}`, reference: meta.payRef, amount: b.money.balanceDue });
      meta.payKey = key || undefined;
      meta.payRef = `PSK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      meta.paying = 'balance';
      return ok({ checkoutUrl: `mock:paystack?ref=${meta.payRef}`, reference: meta.payRef, amount: b.money.balanceDue });
    }
    if (method === 'POST' && action === '/pay') {
      if (b.state !== 'accepted') return fail(409, b.state === 'requested' ? "You can pay once the centre accepts. We'll let you know." : 'This booking is already paid or closed.', 'not_payable');
      if (b.money.payment === 'checking') return fail(409, "We're still checking your last payment. You won't be charged twice.", 'checking');
      if (!b.slot || slotTime(b.slot) < now()) return fail(409, 'This time has passed. Choose a new time.', 'slot_passed');
      // The same idempotency key returns the same checkout, so a double tap or a retry never starts two payments.
      const key = String(body.idempotencyKey ?? '');
      if (key && meta.payKey === key && meta.payRef) return ok({ checkoutUrl: `mock:paystack?ref=${meta.payRef}`, reference: meta.payRef, amount: b.money.amountDue });
      meta.payKey = key || undefined;
      meta.payRef = `PSK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      meta.outcome = undefined;
      return ok({ checkoutUrl: `mock:paystack?ref=${meta.payRef}`, reference: meta.payRef, amount: b.money.amountDue });
    }

    if (b.money.dispute?.status === 'open' && ['/reschedule', '/cancel'].includes(action)) return fail(409, 'Your bank is reviewing this payment. Changes are paused until it closes. ResQ will let you know.', 'disputed');
    if (b.ask && ['/reschedule', '/pay'].includes(action)) return fail(409, 'The centre is waiting for your answer first.', 'ask_open');

    if (method === 'POST' && action === '/reschedule') {
      const slot = body.slot as Slot;
      if (!['requested', 'accepted', 'paid'].includes(b.state)) return fail(409, "This booking can't be changed now.");
      if (b.slot && isLate(b.slot, policy) && b.money.payment === 'paid') {
        if (b.freeReschedulesLeft < 1) return fail(409, "You've used your free change for this booking. You can still cancel.", 'no_free_reschedule');
        b.freeReschedulesLeft -= 1;
      }
      if (slotTime(slot) < now() + 30 * 60_000) return fail(409, 'That time has passed. Choose another time.');
      if (b.centre?.instantBooking || b.state === 'requested') {
        b.slot = slot;
        b.pendingSlot = null;
        event(b, 'rescheduled', 'person');
        if (b.state === 'requested') meta.decideAt = now() + ANSWER_MS;
      } else {
        b.pendingSlot = slot;
        meta.pendingAt = now() + RESCHEDULE_MS;
        event(b, 'time_change_requested', 'person');
      }
      return ok({ booking: b });
    }

    if (method === 'GET' && action === '/cancel-quote') return ok({ quote: cancelQuote(b, policy) });

    if (method === 'POST' && action === '/cancel') {
      if (!['to_book', 'requested', 'accepted', 'paid'].includes(b.state)) return fail(409, 'This booking is already closed.');
      const qt = cancelQuote(b, policy);
      b.state = 'cancelled_by_person';
      meta.decideAt = undefined;
      event(b, 'cancelled_by_person', 'person', body.reason ? String(body.reason) : undefined);
      if (qt.paid && qt.refund > 0) startRefund(b, qt.refund, qt.late ? `Cancelled within ${policy.lateWindowHours} hours` : 'Cancelled in time', qt.lateCharge);
      return ok({ booking: b });
    }

    if (method === 'GET' && action === '/alternatives') return ok({ centres: alternatives(b) });

    if (method === 'POST' && action === '/choose') {
      if (!['to_book', 'declined', 'no_answer'].includes(b.state)) return fail(409, b.state === 'cancelled_by_centre' ? 'Book this as a new booking.' : "This booking can't be changed now.", 'new_booking');
      if (b.centreLocked && b.centre && b.centre.providerId !== body.centreId) return fail(409, 'Your doctor chose this centre. You can change the time.', 'centre_locked');
      const c = centres.find((x) => x.providerId === body.centreId);
      if (!c) return fail(404, "We couldn't find that centre.");
      const err = place(b, c, body.serviceIds as string[], body.slot as Slot);
      return err ? fail(409, err, 'slot_unavailable') : ok({ booking: b });
    }

    if (method === 'GET' && action === '/report') {
      if (b.state !== 'report_ready') return fail(409, "Your results aren't ready yet. We'll let you know.");
      const rp = b.reports?.find((x) => x.id === q.get('reportId')) ?? b.reports?.[0];
      const version = Number(q.get('version') ?? 0) || rp?.versions?.[0]?.version || 1;
      if (rp) rp.viewedAt = rp.viewedAt ?? iso();
      // The visit counts as seen once every report that has arrived is opened.
      if (!b.reports?.length || b.reports.every((x) => x.viewedAt)) b.report = { ...b.report!, viewedAt: b.report?.viewedAt ?? iso() };
      return ok({ url: '#report', expiresAt: iso(now() + 15 * 60_000), fileName: `ResQ-${b.reference}-${(rp?.title ?? 'report').replace(/\W+/g, '-')}${version > 1 ? `-v${version}` : ''}.pdf`, text: reportText(b, rp?.title, version, rp?.versions?.[0]?.version ?? 1), reportId: rp?.id, version });
    }
    if (method === 'GET' && action.startsWith('/images')) {
      const img = b.reports?.flatMap((x) => x.images ?? []).find((x) => x.id === action.split('/')[2]);
      if (!img) return fail(404, "We couldn't find that image.");
      return ok({ url: '#image', expiresAt: iso(now() + 15 * 60_000), fileName: img.name });
    }

    // Reviews after a completed visit (D133): one per booking, live at once.
    if (action === '/review') {
      if (!who.account) return fail(403, 'Log in to leave a review.', 'account_needed');
      if (!['scanned', 'report_ready'].includes(b.state)) return fail(409, 'You can review a centre after your visit.', 'not_yet');
      if (method === 'DELETE') { b.review = null; return ok({ booking: b }); }
      const rating = Math.round(Number(body.rating));
      if (!(rating >= 1 && rating <= 5)) return fail(400, 'Choose from 1 to 5 stars.');
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 600) : '';
      b.review = { id: b.review?.id ?? id('rv'), rating, text: text || null, at: b.review?.at ?? iso(), editedAt: b.review ? iso() : null };
      if (typeof body.privateNote === 'string' && body.privateNote.trim()) (db.feedback ??= []).push({ bookingId: b.id, note: body.privateNote.trim().slice(0, 1000), at: iso() });
      return ok({ booking: b });
    }

    // A discount code at Pay (D129): one per booking, the service amount only, never the fee.
    if (action === '/discount') {
      if (!['accepted'].includes(b.state) || b.money.payment === 'paid' || b.money.payment === 'checking') return fail(409, 'Codes can be added before you pay.', 'not_payable');
      if (method === 'DELETE') { b.money.discount = 0; b.money.discountCode = null; b.money.amountDue = b.money.serviceTotal + b.money.transactionFee; return ok({ booking: b }); }
      const code = String(body.code ?? '').trim().toUpperCase();
      const rule = DISCOUNTS[code];
      if (!rule) return fail(409, "That code isn't right. Check it and try again.", 'not_found');
      if (rule.expired) return fail(409, `${code} ended on ${rule.expired}.`, 'expired');
      if (rule.only && !rule.only.includes(b.scan.scanType)) return fail(409, `${code} is for ${rule.only.join(' and ').toLowerCase()}s only.`, 'not_valid_here');
      if (rule.min && b.money.serviceTotal < rule.min) return fail(409, `${code} works on bookings of ₦${rule.min.toLocaleString('en-NG')} or more.`, 'min_spend');
      const used = db.bookings.some((x) => x.id !== b.id && owns(x, who) && x.money.discountCode === code && x.money.payment === 'paid');
      if (rule.once && used) return fail(409, `You've already used ${code}.`, 'used');
      const off = Math.min(b.money.serviceTotal, rule.amount ?? Math.min(rule.cap ?? Infinity, Math.round((b.money.serviceTotal * (rule.percent ?? 0)) / 100)));
      b.money.discount = off; b.money.discountCode = code; b.money.amountDue = b.money.serviceTotal - off + b.money.transactionFee;
      event(b, 'discount_applied', 'person', code);
      return ok({ booking: b });
    }

    // Your answer to what the centre asked.
    if (method === 'POST' && action === '/answer') {
      const a = b.ask;
      if (!a || a.kind === 'letter') return fail(409, 'Nothing to answer here.', 'no_ask');
      const yes = body.yes === true;
      const accept = () => { b.state = 'accepted'; b.acceptBy = null; b.payBy = iso(payByTime(now(), b.slot, policy)); event(b, 'accepted', 'centre'); };
      b.ask = null;
      if (a.kind === 'price') {
        if (!yes) {
          b.state = 'cancelled_by_person'; meta.decideAt = undefined;
          event(b, 'cancelled_by_person', 'person', 'Did not approve the new price');
          if (a.paid) startRefund(b, b.money.paid!.amount - b.money.transactionFee, 'You did not approve the new price');
          return ok({ booking: b });
        }
        event(b, 'price_approved', 'person');
        if (a.contrast) {
          b.scan = { ...b.scan, contrast: a.contrast };
          const c = centres.find((x) => x.providerId === b.centre?.providerId);
          const mm = c ? matchVisit(c, b.scan) : null;
          if (mm) b.services = mm.lines.map((l) => ({ serviceId: l.service.serviceId, bodyPart: l.bodyPart, name: l.service.name, price: l.service.price }));
        } else {
          const ratio = a.to / Math.max(1, a.from);
          b.services = b.services.map((l) => ({ ...l, price: Math.round(l.price * ratio) }));
        }
        const total = b.services.reduce((n, l) => n + l.price, 0);
        if (a.paid) {
          // Already paid: the difference, with its own fee, is paid through Pay. Nothing else moves.
          const diff = total - b.money.serviceTotal;
          b.money = { ...b.money, serviceTotal: total, balanceDue: diff + transactionFee(diff, policy) };
        } else {
          const fee = transactionFee(total, policy);
          b.money = { ...b.money, serviceTotal: total, transactionFee: fee, discount: 0, discountCode: null, amountDue: total + fee };
          accept();
        }
        return ok({ booking: b });
      }
      if (!yes) { b.state = 'declined'; meta.decideAt = undefined; event(b, 'declined', 'person', a.kind === 'time' ? 'Did not take the new time' : 'Did not go ahead without part of it'); return ok({ booking: b }); }
      if (a.kind === 'time') { b.slot = a.slot; event(b, 'rescheduled', 'centre'); accept(); }
      if (a.kind === 'partial') {
        const gone = new Set(a.unavailable.map((x) => x.serviceId));
        b.services = b.services.filter((l) => !gone.has(l.serviceId));
        b.scan = { ...b.scan, bodyParts: b.services.map((l) => l.bodyPart ?? '').filter(Boolean) };
        const total = b.services.reduce((n, l) => n + l.price, 0);
        const fee = transactionFee(total, policy);
        b.money = { ...b.money, serviceTotal: total, transactionFee: fee, discount: 0, discountCode: null, amountDue: total + fee };
        accept();
      }
      return ok({ booking: b });
    }
    if (method === 'POST' && action === '/letter') {
      if (b.ask?.kind !== 'letter') return fail(409, 'The centre has not asked for a letter.', 'no_ask');
      const f = db.files?.[String(body.fileId)];
      if (!f) return fail(400, 'Add the letter again.');
      b.letter = { fileId: String(body.fileId), ...f };
      b.ask = null;
      event(b, 'letter_added', 'person');
      meta.decideAt = now() + ANSWER_MS; meta.decision = 'accept';
      return ok({ booking: b });
    }
    if (method === 'PUT' && action === '/details') {
      if (!['to_book', 'requested', 'accepted', 'paid'].includes(b.state)) return fail(409, 'This booking is closed.');
      if ('note' in body) b.note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null;
      if ('caregiver' in body) {
        const cg = body.caregiver as Booking['caregiver'];
        if (cg && (!cg.name?.trim() || !/^\+\d{10,15}$/.test(cg.phone ?? ''))) return fail(400, 'Enter their name and phone number.');
        b.caregiver = cg ? { name: cg.name.trim(), phone: cg.phone, relationship: cg.relationship } : null;
      }
      if ('centrePatientNumber' in body) {
        const n = typeof body.centrePatientNumber === 'string' ? body.centrePatientNumber.trim().slice(0, 30) : '';
        b.centrePatientNumber = n || null;
        if (who.account && b.centre) {
          const map = { ...(who.account.centreNumbers ?? {}) };
          if (n) map[b.centre.providerId] = n; else delete map[b.centre.providerId];
          who.account.centreNumbers = map;
        }
      }
      return ok({ booking: b });
    }
    if (method === 'GET' && action === '/receipt') {
      if (!b.money.paid) return fail(409, 'The receipt is ready once you pay.', 'not_paid');
      return ok({ receipt: { booking: b, issuer: policy.company, issuedAt: b.money.paid.at } });
    }
    if (method === 'POST' && action === '/receipt/email') {
      if (!b.money.paid) return fail(409, 'The receipt is ready once you pay.', 'not_paid');
      const to = who.account?.emailVerified ? who.account.email : b.person.email;
      if (!to) return fail(409, 'Add and verify an email in Personal information first.', 'no_email');
      return ok({ sentTo: maskEmail(to) });
    }

    if (method === 'PUT' && action === '/earlier') {
      if (!['requested', 'accepted', 'paid'].includes(b.state)) return fail(409, 'This booking is closed.');
      b.earlier = { watching: body.watching === true, offer: body.watching === true ? b.earlier?.offer ?? null : null };
      return ok({ booking: b });
    }
    if (method === 'POST' && action === '/earlier/take') {
      const o = b.earlier?.offer;
      if (!o || Date.parse(o.holdUntil) < now()) return fail(409, 'That earlier time has gone. We will tell you if another opens.', 'gone');
      b.slot = o.slot; b.earlier = { watching: false, offer: null };
      event(b, 'rescheduled', 'centre', 'Earlier time');
      return ok({ booking: b });
    }
    if (action === '/pay-link') {
      if (!who.account) return fail(403, 'Log in to ask someone else to pay.', 'account_needed');
      if (method === 'DELETE') { for (const [k, v] of Object.entries(db.payLinks ?? {})) if (v.bookingId === b.id) delete db.payLinks![k]; b.payLink = null; return ok({ booking: b }); }
      if (b.state !== 'accepted' || b.money.payment === 'paid') return fail(409, 'You can share a payment link once the centre accepts, before it is paid.', 'not_payable');
      const token = Math.random().toString(36).slice(2, 12);
      const until = b.payBy ? Date.parse(b.payBy) : now() + 12 * 3_600_000;
      (db.payLinks ??= {})[token] = { bookingId: b.id, until };
      b.payLink = { url: `/p/${token}`, expiresAt: iso(until) };
      return ok({ booking: b });
    }

    if (method === 'POST' && action === '/late') {
      if (!['paid', 'checked_in'].includes(b.state) || !b.slot) return fail(409, 'This is for the day of your visit.', 'not_today');
      const at = slotTime(b.slot);
      if (now() < at - 3 * 3_600_000 || now() > at + 3_600_000) return fail(409, 'You can tell the centre on the day, from 3 hours before your time.', 'not_today');
      const minutes = [15, 30, 60].includes(Number(body.minutes)) ? Number(body.minutes) : 15;
      b.late = { minutes, at: iso() };
      event(b, 'running_late', 'person', `About ${minutes} minutes`);
      return ok({ booking: b });
    }
    if (method === 'GET' && action === '/messages') return ok({ messages: sentFor(b) });

    if (method === 'POST' && action === '/problems') {
      const p = newCase(b.id, body.kind as ProblemCase['kind'], body.note ? String(body.note) : undefined, body.photoName ? String(body.photoName) : undefined);
      b.problems = [...(b.problems ?? []), p];
      event(b, 'problem_reported', 'person');
      return ok({ problem: p });
    }
  }

  return fail(404, `Not found: ${method} ${path}`);
}

function reportText(b: Booking, title?: string, version = 1, latest = 1): string[] {
  const part = b.scan.bodyParts.join(' and ').toLowerCase();
  const amended = latest > 1 ? [version === latest ? `Amended report (version ${version}). The earlier version is kept.` : `Earlier version ${version}. A newer version replaces this one.`] : [];
  if (/lab/i.test(b.scan.scanType)) return [
    title ?? `${b.scan.bodyParts.join(', ')}`, ...amended, 'All values are within the reference range for an adult woman.',
    'Haemoglobin 12.9 g/dL (12.0–15.5)', 'White cell count 6.1 ×10⁹/L (4.0–11.0)', 'Platelets 268 ×10⁹/L (150–400)',
    'Comment: no abnormality detected.',
  ];
  return [
    title ?? `${b.scan.scanType} of the ${part}`, ...amended,
    `Clinical details: ${b.referral?.reason || 'Routine examination.'}`,
    'Findings: The lungs are clear. The heart size is normal. No pleural effusion. The bones seen are normal.',
    'Impression: Normal study.',
    'Reported by: Dr T. Bakare, Consultant Radiologist',
  ];
}

/** Demo discount codes (the admin portal sets the real ones, D129). */
const DISCOUNTS: Record<string, { percent?: number; amount?: number; cap?: number; min?: number; only?: string[]; once?: boolean; expired?: string }> = {
  WELCOME10: { percent: 10, cap: 5000, once: true },
  RESQ2000: { amount: 2000, min: 20000 },
  LAB50: { percent: 50, cap: 10000, only: ['Lab test'] },
  OLD2025: { percent: 20, expired: '31 Dec 2025' },
};

/** Demo controls the preview shows beside the app. */
export const demoTimes = { ANSWER_MS, RESCHEDULE_MS, CHECKING_MS };
export { toMinutes };
