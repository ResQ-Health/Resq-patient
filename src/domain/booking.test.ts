import { describe, expect, it } from 'vitest';
import { actions, cancelQuote, homeCard, matchVisit, payByTime, safetyFor, slotsFromHours, transactionFee, visitTitle } from './booking';
import { catalog, centres, policy, seedBookings } from '../api/mock/data';
import type { Booking } from '../contract/portal';

const H = 3_600_000;
const at = (ms: number) => { const d = new Date(Date.now() + ms); const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d); const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).toUpperCase().replace(/\s?([AP])M$/, ' $1M'); return { date: ymd, time: hm }; };
const paid = (slotIn: number): Booking => ({ ...seedBookings()[0]!, slot: at(slotIn) });

describe('money rules (D92)', () => {
  it('fee is percent plus flat, capped, always its own line', () => {
    expect(transactionFee(10_000, policy)).toBe(250);
    expect(transactionFee(1_000_000, policy)).toBe(2000);
  });
  it('cancelling 24 h or more before gives the full service amount back, never the fee', () => {
    const q = cancelQuote(paid(72 * H), policy);
    expect(q.late).toBe(false);
    expect(q.refund).toBe(q.serviceAmount);
    expect(q.lateCharge).toBe(0);
  });
  it('within 24 h: 10% kept, and a free change is offered first', () => {
    const q = cancelQuote(paid(5 * H), policy);
    expect(q.late).toBe(true);
    expect(q.lateCharge).toBe(Math.round(q.serviceAmount * 0.1));
    expect(q.refund).toBe(q.serviceAmount - q.lateCharge);
    expect(q.freeRescheduleAvailable).toBe(true);
  });
  it('nothing paid, nothing refunded', () => {
    const b = { ...paid(72 * H), money: { ...paid(72 * H).money, payment: 'none' as const } };
    expect(cancelQuote(b, policy)).toMatchObject({ paid: false, refund: 0 });
  });
});

describe('payment opens only after the centre accepts (D91)', () => {
  it('requested bookings cannot be paid', () => {
    const b = { ...paid(72 * H), state: 'requested' as const, money: { ...paid(72 * H).money, payment: 'none' as const } };
    expect(actions(b).pay).toBe(false);
    expect(actions({ ...b, state: 'accepted' }).pay).toBe(true);
    expect(actions({ ...b, state: 'accepted', money: { ...b.money, payment: 'checking' } }).pay).toBe(false);
  });
});

describe('matching a visit', () => {
  it('a combined service wins for several body parts', () => {
    const harbour = centres.find((c) => c.providerId === 'prov-harbour')!;
    const m = matchVisit(harbour, { scanType: 'CT Scan', bodyParts: ['Abdomen', 'Pelvis'] })!;
    expect(m.lines).toHaveLength(1);
    expect(m.lines[0]!.service.bodyPart).toBe('Abdomen and Pelvis');
  });
  it('a centre that cannot do every part is left out', () => {
    const surulere = centres.find((c) => c.providerId === 'prov-surulere')!;
    expect(matchVisit(surulere, { scanType: 'CT Scan', bodyParts: ['Head and brain', 'Neck'] })).toBeNull();
  });
  it('titles read the way people talk', () => {
    expect(visitTitle({ scanType: 'MRI Scan', bodyParts: ['Knee'] })).toBe('MRI scan of the knee');
    expect(visitTitle({ scanType: 'Lab test', bodyParts: ['Full blood count'] })).toBe('Full blood count');
    expect(visitTitle({ scanType: 'Ultrasound', bodyParts: ['Pregnancy'] })).toBe('Pregnancy ultrasound');
    expect(visitTitle({ scanType: 'Mammogram', bodyParts: ['Both breasts'] })).toBe('Mammogram (both breasts)');
  });
});

describe('home shows one thing (D88)', () => {
  it('unseen results come first, then a question from a centre, then a visit within two days before a waiting request', () => {
    const all = seedBookings();
    const pick = (...ids: string[]) => all.filter((b) => ids.includes(b.id));
    const calm = pick('bk-1001', 'bk-1002', 'bk-1004', 'bk-1003');
    expect(homeCard(calm).kind).toBe('upcoming');
    expect(homeCard(all).kind).toBe('results'); // Halima's first lab result is new
    expect(homeCard(all.filter((b) => b.id !== 'bk-1010')).kind).toBe('decide');
    const done = all.find((b) => b.id === 'bk-1003')!;
    const ready = { ...done, report: { ...done.report!, viewedAt: null } };
    expect(homeCard([...all.filter((b) => b.id !== 'bk-1003' && b.id !== 'bk-1010'), ready]).kind).toBe('results');
    expect(homeCard([]).kind).toBe('none');
  });
});

describe('phase 2 rules', () => {
  it('pay-by is 12 hours after acceptance, but never later than 2 hours before the visit', () => {
    const p = { payByHours: 12, payByBeforeVisitHours: 2 };
    const t = Date.parse('2026-12-21T08:00:00+01:00');
    expect(payByTime(t, { date: '2026-12-28', time: '10:00 AM' }, p)).toBe(t + 12 * 3_600_000);
    expect(payByTime(t, { date: '2026-12-21', time: '2:00 PM' }, p)).toBe(Date.parse('2026-12-21T12:00:00+01:00'));
  });
  it('safety questions follow the scan, contrast and person', () => {
    const qs = catalog.safety!;
    const ids = (scanType: string, contrast: string | null, sex: 'Female' | 'Male', dob: string) => safetyFor(qs, { scanType, contrast }, { sex, dob }).map((q) => q.id);
    expect(ids('MRI Scan', 'Without Contrast', 'Male', '1980-01-01')).toEqual(['pacemaker', 'metal', 'small-spaces']);
    expect(ids('CT Scan', 'With Contrast', 'Female', '1990-01-01')).toContain('pregnant');
    expect(ids('CT Scan', 'With Contrast', 'Female', '1990-01-01')).toContain('kidney');
    expect(ids('X-Ray', null, 'Female', '1950-01-01')).toEqual([]);
    expect(ids('Ultrasound', null, 'Female', '1990-01-01')).toEqual([]);
  });
  it('a closed day offers no times', () => {
    const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '08:00', close: '12:00' }));
    const days = slotsFromHours(hours, 30, '2026-12-24', 3, new Date('2026-12-20T08:00:00+01:00'), 90, 30, ['2026-12-25']);
    expect(days.map((d) => d.times.length > 0)).toEqual([true, false, true]);
  });
});
