/**
 * ResQ portal contract: the records and endpoints the portal uses.
 *
 * One booking record is shared by the portal, RefByResQ and the provider workspace (D90), so the
 * state names and money fields here are the ones every app reads. Rules that are business decisions
 * (fees, refund terms, windows, limits) are data from GET /policy, set in the internal admin portal (D93).
 *
 * Marks on each endpoint: today = exists on the core server and keeps its shape; changed = exists, the
 * shape or rules change; new = to build. See the portal backend handoff for the rules behind each one.
 */

/* ───────────────────────────── 1. Shared records ───────────────────────────── */

/** The one lifecycle every booking follows, whoever made it (diagram in "ResQ portal workflows"). */
export type BookingState =
  | 'to_book' // a referral where the doctor left the centre and time to the person
  | 'requested' // waiting for a request centre to accept (no payment yet, D91)
  | 'accepted' // the centre accepted (instant centres accept at once); payment is open
  | 'paid'
  | 'checked_in' // at the centre (Rego); the visit is under way
  | 'scanned' // the visit is done (in full, or in part: visit.outcome)
  | 'report_ready'
  | 'declined' // the centre said no; nothing was paid
  | 'no_answer' // a request centre did not answer within policy.centreAnswerHours
  | 'cancelled_by_person'
  | 'cancelled_by_centre' // after payment: full service amount back, alternatives offered (D94)
  | 'released' // accepted but not paid by payBy: the time went back to the centre (D131); book again
  | 'not_done' // the centre couldn't do the visit on the day; a support case is open (D134)
  | 'no_show' // the centre marked you absent; no refund (D92). "I was there" opens a case (D134)
  | 'expired'; // an unbooked referral after policy.referralExpiryDays

export type Sex = 'Female' | 'Male';

export interface Person {
  firstName: string;
  lastName: string;
  dob: string; // YYYY-MM-DD
  sex: Sex;
  phone?: string; // E.164
  email?: string;
}

/** country: ISO code ("NG"); the portal is global, so state and city are free text outside Nigeria. */
export interface Address { street?: string; area: string; city: string; state: string; country?: string }

export interface CentreService {
  serviceId: string;
  name: string;
  scanType: string;
  /** null = covers any body part of this scan type, priced once per body part. */
  bodyPart: string | null;
  price: number; // naira
  duration: number; // minutes
  turnaroundHours?: number | null;
  /** CT and MRI: core procedure_details.contrast. null for services where it does not apply. */
  contrast?: Contrast | null;
  category?: 'Scans' | 'Tests' | string;
  description?: string;
  uses?: string;
  /** Procedure code, such as CPT 70551; people can search by it. */
  code?: string | null;
  /** Packages and panels: what is in them ("Full blood count", "Doctor's review"). */
  includes?: string[];
  /** How to get ready for this service ("No food for 8 hours"), signed off clinically (O24). Added to the centre's own. */
  preparation?: string[];
}

export type Contrast = 'With Contrast' | 'Without Contrast';

export interface Review { id: string; author: string; rating: number; text: string; at: string; helpful: number; helpfulByMe?: boolean; /** Yours (D133): edit or remove it from the booking. */ mine?: boolean }

export interface Centre {
  providerId: string;
  name: string;
  address: Address;
  phone?: string;
  rating?: { average: number; count: number } | null;
  /** Accepts bookings at once (core auto_confirm_appointments). Otherwise the centre accepts by hand. */
  instantBooking: boolean;
  /** Request centres: how fast they usually answer. */
  confirmWithinHours?: number | null;
  minAge?: number | null;
  hours: { day: number; open: string; close: string }[]; // day 0 = Sunday; 24-hour 'HH:MM'
  /** Only what the centre itself confirmed (D31). */
  preparation?: string[];
  bring?: string[];
  facilities?: string[];
  services: CentreService[];
  nextSlot?: Slot | null;
  distanceKm?: number | null;
  /** The centre page (GET /centres/:id): what the patient app's provider page shows today. */
  about?: string;
  email?: string;
  images?: { cover?: string | null; logo?: string | null; gallery: string[] };
  social?: { website?: string; instagram?: string; facebook?: string; twitter?: string };
  accreditations?: { name: string; issuer?: string; year?: string }[];
  bookingPolicy?: string;
  ratingBreakdown?: Record<'1' | '2' | '3' | '4' | '5', number>;
  reviews?: Review[];
  /** Free times today and tomorrow for the first service, so the page can offer them at once. */
  soon?: { date: string; times: string[] }[];
  /** Days the centre is shut (public holidays, closures). No free times are offered on them. */
  closures?: { date: string; reason: string }[];
  /** Paid at the centre, not through ResQ (a film or CD, consumables). Shown before booking: no hidden charges. */
  atCentreCharges?: { name: string; amount: number; note?: string }[];
}

export interface Slot { date: string; time: string } // date YYYY-MM-DD, time 'H:MM AM'

export interface Money {
  serviceTotal: number;
  /** Always paid by the person and shown as its own line (D92). Never refunded, except a duplicate payment (D97). */
  transactionFee: number;
  discount: number;
  amountDue: number; // serviceTotal + transactionFee - discount
  /** method and source: how it was paid, shown on the receipt; refunds go back to that source (D117). */
  paid?: { at: string; reference: string; amount: number; method?: PayMethod; source?: string } | null;
  /** 'checking': a result is not settled yet; Pay stays locked (D97, up to policy.paymentCheckMinutes). */
  payment: 'none' | 'checking' | 'paid' | 'failed';
  /** The discount code applied at Pay (D129); it lowers the service amount only. */
  discountCode?: string | null;
  /** A price rise you approved after paying (D130): the difference, paid through Pay. 0 or absent when nothing is owed. */
  balanceDue?: number;
  /** Paid again for a balance: kept for the receipt. */
  extraPayments?: { at: string; reference: string; amount: number; source?: string }[];
  /** A card dispute (chargeback) on this payment. ResQ answers it; changes to the booking pause meanwhile. */
  dispute?: { status: 'open' | 'closed'; openedAt: string; outcome?: 'refunded' | 'payment_stands' | null; note?: string | null } | null;
}

/** What a guest agreed to, and when: kept with the booking (NDPA). */
export interface Consent { terms: string; privacy: string; at: string }

export type PayMethod = 'card' | 'bank_transfer' | 'ussd';

/** Refunds go back to the payment source that paid, whoever paid it (D117). No ResQ credit. */
export interface Refund {
  amount: number;
  /** Where it goes, as the person recognises it: "Card ending 4417", "Bank account (GTBank)". */
  to: string;
  status: 'initiated' | 'processing' | 'refunded' | 'unsuccessful';
  reason: string;
  /** What was kept, if a late cancellation (D92). */
  lateCharge?: number;
  expectedBy?: string | null;
  /** 'unsuccessful': support settles it directly; this says what happens next. */
  note?: string | null;
}

export type EventType = BookingState | 'running_late' | 'report_amended' | 'report_added' | 'rescheduled' | 'time_change_requested' | 'payment_failed' | 'problem_reported' | 'reminder_sent'
  | 'price_changed' | 'price_approved' | 'time_proposed' | 'partly_available' | 'letter_needed' | 'letter_added' | 'discount_applied' | 'dispute_opened' | 'dispute_closed';

/** A safety question for a scan, from the catalogue; who sees it depends on the scan, contrast, sex and age (O30). */
export interface SafetyQuestion {
  id: string;
  text: string;
  help?: string;
  appliesTo: { scanTypes: string[]; contrastOnly?: boolean; sex?: Sex; minAge?: number; maxAge?: number };
}
/** Optional answers; a "yes" goes to the centre with the booking and changes nothing else (D128). */
export interface SafetyAnswer { id: string; text: string; answer: 'yes' | 'no' | 'not_sure' }

/** Something the centre asks before it can accept (D130 and the phase 2 changes). Only one at a time. */
export type CentreAsk =
  | { kind: 'price'; from: number; to: number; reason: string; contrast?: Contrast | null; paid: boolean }
  | { kind: 'time'; slot: Slot; note?: string | null }
  | { kind: 'partial'; unavailable: { serviceId: string; name: string; price: number }[]; note?: string | null }
  | { kind: 'letter'; note: string };

/** Someone you book for, saved on your account (D122: their bookings stay yours, tagged with their name). */
export interface SavedPerson { id: string; firstName: string; lastName: string; dob: string; sex: Sex; relationship?: string; phone?: string }

/** A place you go from, for distances: home, work, a parent's home. Only its area is used. */
export interface SavedPlace { id: string; label: string; area: string; city?: string; street?: string; lat?: number; lng?: number }

/** A device signed in to your account. */
export interface SessionInfo { id: string; device: string; place: string; lastSeen: string; current: boolean }

/** What a request letter asks for, read from a photo. A suggestion until you confirm it matches (phase 5). */
export interface LetterReading { scanType: string | null; bodyParts: string[]; contrast: Contrast | 'Not Specified' | null; doctorName?: string | null; sure: boolean }

/** What a payer sees on a pay link: enough to know what they pay for, nothing clinical. */
export interface PayLinkView { title: string; centre: string; when: string | null; forName: string; askedBy: string; amount: number; state: 'open' | 'paid' | 'expired' }

/** One line of Payments & Refunds. */
export interface MoneyItem {
  bookingId: string;
  reference: string;
  title: string;
  personLabel?: string | null;
  kind: 'payment' | 'balance' | 'refund';
  amount: number;
  at: string;
  status: 'paid' | 'checking' | 'failed' | 'initiated' | 'processing' | 'refunded' | 'unsuccessful' | 'disputed';
  source?: string | null;
}

/** The receipt, for claims: everything an employer or insurer asks for. */
export interface Receipt {
  booking: Booking;
  issuer: Policy['company'];
  issuedAt: string;
}

export interface BookingEvent { type: EventType; at: string; by: 'person' | 'doctor' | 'centre' | 'resq'; note?: string }

export interface Booking {
  id: string;
  reference: string; // short, shown to people and centres
  state: BookingState;
  source: 'search' | 'referral' | 'centre_link';
  referral?: { id: string; doctorName: string; reason?: string } | null;
  person: Person;
  /** Booked for someone else: the account that made it. */
  bookedBy?: { id: string; name: string } | null;
  /** Notified only; does not hold the booking (D86). */
  caregiver?: { name: string; phone: string; relationship?: string } | null;
  /** null only while state is 'to_book'. */
  centre: Pick<Centre, 'providerId' | 'name' | 'address' | 'phone' | 'instantBooking' | 'confirmWithinHours'> | null;
  /** A request letter the person uploaded at booking; the centre sees it. */
  letter?: { fileId: string; name: string; size: number; type: string } | null;
  /** A referred person corrected the doctor's details; the doctor's referral keeps the original (D114). */
  corrections?: string[];
  /** Booked without an account: only the booking page actions that need no proof are open (D111). */
  guest?: boolean;
  /** contrast: what the doctor or the person chose; 'Not Specified' lets the centre decide (CT and MRI only). */
  scan: { scanType: string; bodyParts: string[]; contrast?: Contrast | 'Not Specified' };
  services: { serviceId: string; bodyPart: string | null; name: string; price: number }[];
  slot: Slot | null;
  /** Request centres: when the answer is due. */
  acceptBy?: string | null;
  /** A time change waiting for a request centre to accept; the old slot stands meanwhile. */
  pendingSlot?: Slot | null;
  /** Referral bookings: when the doctor chose the centre, only the time can change (D83). */
  centreLocked: boolean;
  money: Money;
  refund?: Refund | null;
  preparation?: string[];
  bring?: string[];
  report?: { status: 'preparing' | 'ready' | 'late'; readyAt?: string | null; turnaroundHours?: number | null; viewedAt?: string | null; expectedBy?: string | null } | null;
  /** Every report for the visit; some may still be coming (expected says how many in all). */
  reports?: ReportItem[];
  reportsExpected?: number;
  /** Things to pick up at the centre (films, a CD, a printed report). */
  collect?: { items: string[]; where: string; hours: string; readyFrom?: string | null; collectedAt?: string | null } | null;
  /** What happened at the visit (from the centre's system, Rego). */
  visit?: { checkedInAt?: string | null; completedAt?: string | null; outcome?: 'completed' | 'partly_completed' | 'not_performed' | 'no_show' | null; notDone?: { serviceId: string; name: string; price: number }[]; note?: string | null } | null;
  /** Earlier-time alerts (phase 5): watching for an earlier free time at this centre, and an offer when one opens. */
  earlier?: { watching: boolean; offer?: { slot: Slot; holdUntil: string } | null } | null;
  /** Someone else pays by link (phase 5): the link while it's open; who paid once they have. */
  payLink?: { url: string; expiresAt: string } | null;
  paidBy?: { name: string } | null;
  /** "I'm running late" (on the day): how late, and when you said. */
  late?: { minutes: number; at: string } | null;
  /** Your review of the centre for this visit (D133). */
  review?: { id: string; rating: number; text?: string | null; at: string; editedAt?: string | null } | null;
  /** Referrals: when an unbooked link expires. */
  expiresAt?: string | null;
  problems?: ProblemCase[];
  freeReschedulesLeft: number;
  createdAt: string;
  events: BookingEvent[];
  /** Your safety answers, passed to the centre (D128). */
  safety?: SafetyAnswer[];
  /** "Anything the centre should know?" (a wheelchair, nervous in small spaces, an interpreter). The centre sees it. */
  note?: string | null;
  /** Your number at this centre, if you have one; saved to your account for next time. */
  centrePatientNumber?: string | null;
  /** Accepted, unpaid: when the time is released (D131). */
  payBy?: string | null;
  /** The centre needs your answer before it can go on. */
  ask?: CentreAsk | null;
  atCentreCharges?: Centre['atCentreCharges'];
}

export interface Policy {
  lateCancelPercent: number; // 10 (D92)
  lateWindowHours: number; // 24
  freeReschedulesInWindow: number; // 1
  /** Working days a refund usually takes to reach the original source. */
  refundDays: number;
  transactionFee: { percent: number; flat: number; cap: number | null };
  centreAnswerHours: number; // 24
  referralExpiryDays: number; // 30
  referralReminderDay: number; // 25 (D97)
  paymentCheckMinutes: number; // 30 (D97)
  supportReplyHours: number; // 2 working hours (D97)
  bodyPartLimits: Record<string, number>;
  /** How far ahead free times go, and how soon before a time it can still be booked today. */
  bookAheadDays: number; // 60
  sameDayCutoffMinutes: number; // 90
  /** Pay-by (D131): hours after the centre accepts, but no later than this many hours before the visit. */
  payByHours: number; // 12
  payByBeforeVisitHours: number; // 2
  /** On every receipt. null fields are hidden until finance sets them in the admin portal. */
  company: { name: string; rcNumber: string | null; address: string | null; taxNote: string | null; email: string };
}

export type ProblemKind = 'turned_away' | 'waited_long' | 'charged_twice' | 'not_as_booked' | 'report_late' | 'payment' | 'other'
  | 'not_found' // the centre couldn't find the booking
  | 'asked_to_pay' // asked to pay again or extra at the centre
  | 'marked_absent' // marked as not there, but was
  | 'not_done'; // the centre did only part, or none, of the visit (opened by ResQ, D134)

/** One report from a visit. A visit can have several (one per test or body part), ready at different times. */
export interface ReportItem {
  id: string;
  title: string;
  status: 'preliminary' | 'final' | 'amended';
  readyAt: string;
  viewedAt?: string | null;
  /** Earlier versions are kept when a report is amended; newest first. */
  versions?: { version: number; at: string; reason?: string | null }[];
  /** Image files from the scan (JPEG to view, DICOM for a doctor's viewer). */
  images?: { id: string; name: string; type: string; size: number }[];
}

export interface ProblemCase {
  id: string;
  /** null: a general question, not about one booking. */
  bookingId: string | null;
  /** Shown to the person and support: "SR-2041". */
  reference?: string;
  kind: ProblemKind;
  note?: string;
  photoName?: string;
  status: 'open' | 'with_centre' | 'resolved';
  resolution?: string | null;
  replyBy: string;
  createdAt: string;
  /** The conversation, oldest first. */
  messages?: SupportMessage[];
  /** Your rating of how it was handled, once resolved. */
  rating?: { stars: number; note?: string | null; at: string } | null;
  reopenedAt?: string | null;
}
export interface SupportMessage { id: string; at: string; from: 'you' | 'resq'; text: string; photoName?: string | null }

/** One update in the notification centre. Built from booking events, support replies and call-backs. */
export interface Notice {
  id: string;
  at: string;
  kind: 'booking' | 'payment' | 'result' | 'support' | 'callback';
  title: string;
  body: string;
  /** Where it opens, inside the portal. */
  href: string;
  read: boolean;
}

/** A message ResQ sent about a booking (text, WhatsApp or email): "Messages we sent". */
export interface SentMessage { at: string; channel: 'sms' | 'whatsapp' | 'email'; to: string; text: string }

/** A call-back from a ResQ doctor (D113), and what came of it. */
export interface Consult {
  id: string;
  status: 'waiting' | 'called' | 'missed' | 'cancelled';
  when: 'morning' | 'afternoon' | 'evening' | 'any';
  phone: string;
  concern: string;
  callBy: string;
  createdAt: string;
  /** About a result: "Talk to a ResQ doctor about this". */
  bookingId?: string | null;
  /** After the call. */
  outcome?: 'letter' | 'no_scan_needed' | 'see_your_doctor' | null;
  doctorName?: string | null;
  summary?: string | null;
  /** The request letter, ready to book with (it attaches to the booking). */
  letter?: { fileId: string; name: string; scanType: string; bodyParts: string[]; contrast?: Contrast | null } | null;
}

export interface Account {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  dob?: string;
  sex?: Sex;
  address?: Address | null;
  /** A square photo, 512 px, location data removed on the device; null shows initials. */
  photoUrl?: string | null;
  /** The phone is always verified (it is how you sign in). The email is verified once its code is entered. */
  emailVerified?: boolean;
  /** Set or change a password ("Login and security"); accounts made with a code have none. */
  hasPassword?: boolean;
  /**
   * Booking, payment, result and security messages always go by text (and email when verified); these choose the
   * rest. offers: news and offers, off until the person says yes, with the time they did (NDPA).
   */
  notifications: { reminders: boolean; whatsapp: boolean; email?: boolean; push?: boolean; offers?: boolean; offersAt?: string | null };
  /** today: emergency_contact, next_of_kin, same_as_emergency_contact */
  emergencyContact?: Contact | null;
  nextOfKin?: Contact | null;
  sameAsEmergency?: boolean;
  /** People you book for. */
  people?: SavedPerson[];
  /** Phase 5: centres you saved; places for distance; search defaults; two-step sign-in. */
  savedCentres?: string[];
  places?: SavedPlace[];
  searchPrefs?: { area?: string | null; instantOnly?: boolean; sort?: 'recommended' | 'soonest' | 'price' | 'rating' | 'nearest' | null } | null;
  twoStep?: { on: boolean; channel: 'phone' | 'email' } | null;
  /** Your patient number at each centre (by providerId), prefilled on your next booking there. */
  centreNumbers?: Record<string, string>;
}


/** One sensitive change on the account, kept for the person to see (Login and security). */
export interface AccountChange { at: string; what: 'phone' | 'email' | 'password' | 'photo' | 'name' | 'date_of_birth' | 'deleted_request' | 'export_request' | 'recovered' | 'two_step' | 'devices'; detail?: string }

/** The user record the core sign-in endpoints return today (resq-client LoginResponse.data). */
export interface CoreUser {
  id: string;
  full_name: string;
  email?: string;
  phone_number?: string;
  user_type: string;
  token?: string;
}

/**
 * What a referral link shows (D118). Until the person enters the code sent to the referral's phone (or is signed in with
 * that verified phone), only the doctor, the first name and initial, and the scan type: `locked: true`, and nothing else.
 * Unlocked, the person's details (to check and correct), the scan, the centre and time if chosen, and the expiry.
 * The doctor's clinical note and reason are never in it; the centre gets them with the booking.
 */
export interface ReferralPreview {
  token: string;
  doctorName: string;
  personLabel: string; // "Zainab Y."
  scanLabel: string; // "MRI"
  state: 'open' | 'claimed' | 'expired' | 'cancelled';
  locked: boolean;
  /** Where the code goes: "+234 803 *** 0021". */
  phoneHint: string;
  /** Unlocked only. The phone is never sent; only the doctor can change it. */
  person?: { firstName: string; lastName: string; dob?: string; sex?: Sex; email?: string } | null;
  scan?: Booking['scan'] | null;
  /** The doctor chose the centre and time (D83). */
  centre?: { name: string; area: string } | null;
  slot?: Slot | null;
  expiresAt?: string | null;
  /** Signed in with the referral's phone or email: it attaches at once. */
  matchesSignedIn?: boolean;
  /** Signed in as someone else (a forwarded link): switch account. */
  otherAccount?: boolean;
  bookingId?: string | null;
}

/** Someone close to the person, kept on the profile and asked once at the first booking (the patient app collects both today). */
export interface Contact { name: string; phone: string; relationship: string }

/** A place to search near, anywhere (D144). The server looks it up with its place provider (Google Places), so no key reaches the browser. */
export interface PlaceHit { id: string; name: string; detail: string; lat: number; lng: number }

export interface Catalog {
  scanTypes: string[];
  bodyParts: string[];
  /** Body parts that make sense per scan type (for the picker); empty = all. */
  partsByType: Record<string, string[]>;
  /** Everyday words people type, mapped to what they mean. */
  synonyms: { words: string; scanType: string; bodyPart?: string }[];
  /** Scan types where contrast is a choice (CT, MRI). */
  contrastTypes: string[];
  /** Areas with centres, for the finder's area list. */
  areas?: string[];
  /** Safety questions, kept as data and signed off clinically (O30). */
  safety?: SafetyQuestion[];
  /** new (D165): a photo for each scan type, set in the admin portal. Home's visit card, booking rows and the booking page use it. Absolute URL or a path on the portal. */
  photos?: Record<string, string>;
}

/* ───────────────────────────── 2. Endpoints ───────────────────────────── */

type Ok<T> = { success: true } & T;

export interface Endpoints {
  // Rules and lists
  'GET /policy': { res: Ok<{ policy: Policy }> }; // new, public
  'GET /catalog': { res: Ok<{ catalog: Catalog }> }; // changed (from /clinical/catalog), public

  // Discovery (no account needed)
  'GET /places': { query: { q: string; lat?: number; lng?: number }; res: Ok<{ places: PlaceHit[] }> }; // new (D144): place search, anywhere, for "Near". Proxies Google Places Autocomplete (New) and Place Details; biased to lat/lng when given.
  'GET /places/reverse': { query: { lat: number; lng: number }; res: Ok<{ place: PlaceHit | null }> }; // new (D144): a name for the device's location ("Ikeja, Lagos"), for the default.
  'GET /centres': {
    query: { q?: string; lat?: number; lng?: number; nearArea?: string; ids?: string; scanType?: string; bodyParts?: string; contrast?: Contrast; area?: string; instant?: '1'; minRating?: number; maxPrice?: number; minPrice?: number; open?: 'today' | 'tomorrow' | 'week'; sort?: 'recommended' | 'soonest' | 'price' | 'rating' | 'nearest'; page?: number; limit?: number };
    res: Ok<{ centres: Centre[]; total: number; page: number; hasMore: boolean; understood?: { scanType: string | null; bodyParts: string[]; code?: string | null; centreName?: string | null; didYouMean?: string | null }; areas: string[] }>;
  }; // changed: server-side search, no private fields. q takes everyday words, misspellings, codes and centre names (D120).
  // lat/lng: the person's location, if they chose "Use my location"; distanceKm then comes from it. Never stored.
  // sort=recommended is Best match (D121): a blend of price, distance, soonest time and rating; instant booking only breaks ties.
  'GET /centres/:id': { res: Ok<{ centre: Centre }> }; // changed
  'POST /centres/:id/reviews/:reviewId/helpful': { res: Ok<{ review: Review }> }; // today (likeReview): signed in only, toggles
  'GET /centres/:id/slots': { query: { serviceIds: string; from: string; days: number }; res: Ok<{ days: { date: string; times: string[]; closed?: string | null }[] }> }; // changed: room for every service; closed: why a day has none (a holiday). No days past policy.bookAheadDays.

  // Guests (D87): a phone code instead of an account
  // Guests (D111): no code at booking. POST /bookings without an account returns a guest pass for that booking. When an
  // account is created or signed in with a verified phone or email, guest bookings with that contact move to it.
  'GET /b/:bookingId': { query: { k: string }; res: Ok<{ booking: Booking; guestToken: string }> }; // new: the private link in the receipt

  // Uploads: a request letter (image or PDF, up to 10 MB). The file is stored privately; only the booking's centre and ResQ can open it.
  'POST /uploads': { body: { name: string; type: string; size: number; data: string }; res: Ok<{ fileId: string }> }; // new

  // A ResQ doctor calls back, free, and issues a request letter if appropriate (D113).
  'POST /consults/callback': { body: { name: string; phone: string; email?: string; concern: string; when: 'morning' | 'afternoon' | 'evening' | 'any'; bookingId?: string }; res: Ok<{ id: string; callBy: string; key: string }> }; // new; key opens the status page without an account
  // Phase 4: the call-back's life. Signed in: your own. Not signed in: ?k= from the confirmation and the text.
  'GET /consults': { res: Ok<{ consults: Consult[] }> }; // new
  'GET /consults/:id': { query: { k?: string }; res: Ok<{ consult: Consult }> }; // new
  'PUT /consults/:id': { query: { k?: string }; body: { when: Consult['when'] }; res: Ok<{ consult: Consult }> }; // new: change the time, while waiting
  'POST /consults/:id/cancel': { query: { k?: string }; res: Ok<{ consult: Consult }> }; // new
  'POST /consults/:id/again': { query: { k?: string }; res: Ok<{ consult: Consult; key: string }> }; // new: after a missed call, ask again with the same details

  // Bookings
  'POST /bookings': {
    body: { centreId: string; serviceIds: string[]; scan: Booking['scan']; slot: Slot; person: Person; forSomeoneElse: boolean; caregiver?: Booking['caregiver'];
      /** A guest booking for someone else: the guest's own details, which hold the booking and get the updates. */
      contact?: { name: string; phone: string; email?: string };
      letterFileId?: string; emergencyContact?: Contact | null; nextOfKin?: Contact | null;
      safety?: SafetyAnswer[]; note?: string; centrePatientNumber?: string;
      /** Booking for someone you saved, or saving them now. */
      personId?: string; savePerson?: { relationship?: string };
      /** The same key returns the same booking: a double tap, a retry or a second device never books twice. */
      idempotencyKey: string;
      /** Guests only: the terms and privacy notice they agreed to at booking (signed-in people agreed at sign-up). */
      consent?: Consent };
    res: Ok<{ booking: Booking; guestToken?: string }>;
  }; // changed (from POST /appointments/book): state requested or accepted; no hidden accounts
  'GET /bookings': { res: Ok<{ bookings: Booking[] }> }; // changed: owner or guest token only
  'GET /bookings/:id': { res: Ok<{ booking: Booking }> }; // changed: owner, guest token or centre only
  'POST /bookings/:id/pay': { body: { idempotencyKey: string }; res: Ok<{ checkoutUrl: string; reference: string; amount: number }> }; // changed: refuses unless accepted; the same key returns the same checkout
  'GET /payments/verify/:reference': { res: Ok<{ status: 'paid' | 'checking' | 'failed'; booking: Booking }> }; // changed: asks Paystack, never trusts the browser
  'POST /bookings/:id/reschedule': { body: { slot: Slot }; res: Ok<{ booking: Booking }> }; // new
  'GET /bookings/:id/cancel-quote': { res: Ok<{ quote: CancelQuote }> }; // new
  'POST /bookings/:id/cancel': { body: { reason?: string }; res: Ok<{ booking: Booking }> }; // new
  'GET /bookings/:id/alternatives': { res: Ok<{ centres: Centre[] }> }; // new: after a decline, no answer or centre cancellation
  'GET /bookings/:id/report': { query: { reportId?: string; version?: number }; res: Ok<{ url: string; expiresAt: string; fileName: string; text: string[]; reportId?: string; version?: number }> }; // new: signed short-lived link; reportId and version pick one report and an earlier version
  'GET /bookings/:id/images/:imageId': { res: Ok<{ url: string; expiresAt: string; fileName: string }> }; // new: signed short-lived link to an image file (D132: you download and send it yourself)
  'POST /bookings/:id/choose': { body: { centreId: string; serviceIds: string[]; slot: Slot }; res: Ok<{ booking: Booking }> }; // new: a 'to_book' referral, or a rebook after a decline or no answer
  'POST /bookings/:id/problems': { body: { kind: ProblemKind; note?: string; photoName?: string }; res: Ok<{ problem: ProblemCase }> }; // new

  // Phase 2: safe booking and honest money.
  // A discount code (D129): one per booking, service amount only. 409 with code expired, not_valid_here, used, min_spend.
  'POST /bookings/:id/discount': { body: { code: string }; res: Ok<{ booking: Booking }> }; // new
  'DELETE /bookings/:id/discount': { res: Ok<{ booking: Booking }> }; // new
  // Your answer to what the centre asked (booking.ask). price: yes approves (paid: balanceDue is set, pay it), no cancels
  // with nothing kept. time: yes takes the proposed time. partial: yes goes ahead without those services. letter: answered
  // by POST /bookings/:id/letter. No to time or partial: the booking is declined and alternatives are offered.
  'POST /bookings/:id/answer': { body: { yes: boolean }; res: Ok<{ booking: Booking }> }; // new
  'POST /bookings/:id/letter': { body: { fileId: string }; res: Ok<{ booking: Booking }> }; // new: the centre reviews again
  // Who gets updates, the note for the centre and your number there; editable until the visit.
  'PUT /bookings/:id/details': { body: { note?: string | null; caregiver?: Booking['caregiver']; centrePatientNumber?: string | null }; res: Ok<{ booking: Booking }> }; // new
  'GET /bookings/:id/receipt': { res: Ok<{ receipt: Receipt }> }; // new: paid bookings
  'POST /bookings/:id/receipt/email': { res: Ok<{ sentTo: string }> }; // new: to the verified email
  'GET /payments': { res: Ok<{ items: MoneyItem[] }> }; // new: every payment, balance and refund, newest first

  // Phase 3: reviews after a completed visit (D133). One per booking; live at once; yours to edit or remove.
  'POST /bookings/:id/review': { body: { rating: number; text?: string; privateNote?: string }; res: Ok<{ booking: Booking }> }; // new: creates or edits
  'DELETE /bookings/:id/review': { res: Ok<{ booking: Booking }> }; // new
  'POST /centres/:id/reviews/:reviewId/report': { body: { reason: 'not_true' | 'rude' | 'private_details' | 'not_a_visit' | 'other'; note?: string }; res: Ok<object> }; // new: signed in; ResQ checks it

  // Phase 4: support requests, notifications, on the day.
  'GET /support': { res: Ok<{ cases: (ProblemCase & { title: string })[] }> }; // new: every case, newest first
  'GET /support/:id': { res: Ok<{ case: ProblemCase & { title: string } }> }; // new
  'POST /support': { body: { kind: ProblemKind; note: string; photoName?: string }; res: Ok<{ case: ProblemCase }> }; // new: a question not about one booking
  'POST /support/:id/messages': { body: { text: string; photoName?: string }; res: Ok<{ case: ProblemCase }> }; // new
  'POST /support/:id/reopen': { body: { text: string }; res: Ok<{ case: ProblemCase }> }; // new: within 30 days of resolving
  'POST /support/:id/rate': { body: { stars: number; note?: string }; res: Ok<{ case: ProblemCase }> }; // new: resolved cases
  'GET /notices': { res: Ok<{ notices: Notice[]; unread: number }> }; // new: newest first, the last 90 days
  'POST /notices/read': { body: { ids?: string[]; all?: boolean }; res: Ok<{ unread: number }> }; // new
  'POST /bookings/:id/late': { body: { minutes: 15 | 30 | 60 }; res: Ok<{ booking: Booking }> }; // new: "I'm running late", on the day; the centre is told
  'GET /bookings/:id/messages': { res: Ok<{ messages: SentMessage[] }> }; // new: what ResQ sent about this booking, newest first

  // Phase 5: convenience.
  'PUT /bookings/:id/earlier': { body: { watching: boolean }; res: Ok<{ booking: Booking }> }; // new: tell me if an earlier time opens at this centre
  'POST /bookings/:id/earlier/take': { res: Ok<{ booking: Booking }> }; // new: move to the offered time while it is held
  'POST /bookings/:id/pay-link': { res: Ok<{ booking: Booking }> }; // new: someone else pays; the link lasts until payBy
  'DELETE /bookings/:id/pay-link': { res: Ok<{ booking: Booking }> }; // new
  'GET /pay-links/:token': { res: Ok<{ link: PayLinkView }> }; // new, public
  'POST /pay-links/:token/pay': { body: { name: string; email?: string; idempotencyKey: string }; res: Ok<{ checkoutUrl: string; reference: string; amount: number }> }; // new, public: refunds go back to the payer's card (D117)
  'POST /auth/me/centres/:providerId': { res: Ok<{ account: Account }> }; // new: save a centre
  'DELETE /auth/me/centres/:providerId': { res: Ok<{ account: Account }> }; // new
  'POST /auth/me/places': { body: Omit<SavedPlace, 'id'>; res: Ok<{ account: Account }> }; // new
  'DELETE /auth/me/places/:placeId': { res: Ok<{ account: Account }> }; // new
  'GET /auth/me/sessions': { res: Ok<{ sessions: SessionInfo[] }> }; // new
  'DELETE /auth/me/sessions/:sessionId': { res: Ok<{ sessions: SessionInfo[] }> }; // new: 'others' signs out every other device
  'POST /auth/me/two-step': { body: { on: boolean; channel?: 'phone' | 'email'; code?: string }; res: Ok<{ account?: Account; sentTo?: string }> }; // new: turning on needs a code (first call without code sends it)
  'POST /auth/two-step/verify': { body: { challenge: string; code: string }; res: Ok<{ token: string; data: CoreUser }> }; // new: after a password sign-in that answered twoStep
  'POST /uploads/:fileId/read': { res: Ok<{ reading: LetterReading }> }; // new: read a request letter photo; never books by itself

  // People you book for.
  'POST /auth/me/people': { body: Omit<SavedPerson, 'id'>; res: Ok<{ account: Account }> }; // new
  'PUT /auth/me/people/:personId': { body: Omit<SavedPerson, 'id'>; res: Ok<{ account: Account }> }; // new
  'DELETE /auth/me/people/:personId': { res: Ok<{ account: Account }> }; // new: past bookings keep their name

  // Referral links (D85): replaces POST /appointments/claim-referral
  // new (D118): locked preview unless signed in with the referral's verified phone, or X-Referral-Access holds a valid access.
  'GET /r/:token': { res: Ok<{ referral: ReferralPreview }> };
  'POST /r/:token/code': { res: Ok<{ sentTo: string }> }; // new: texts a code to the referral's phone only, never a typed one
  'POST /r/:token/verify': { body: { code: string }; res: Ok<{ referral: ReferralPreview; access: string }> }; // new: access lasts 30 minutes
  // new: needs access (or the matching signed-in account). Signed in: attaches. Not signed in: a guest pass for the booking.
  // person: the person's corrections; the doctor's referral keeps the original and gets a note (D114).
  'POST /r/:token/claim': { body: { access?: string; consent?: Consent; person?: { firstName: string; lastName: string; dob?: string; sex?: Sex; email?: string } }; res: Ok<{ booking: Booking; guestToken?: string }> };

  // Sign-in (D89). These are the calls the website's sign-in makes today (resq-website src/auth/clientApiRuntime.ts), with the
  // same shapes, so the portal's demo sign-in and the website behave the same. Live builds send people to the website
  // instead, which hands back to /sign-in?handoff=CODE.
  'POST /auth/otp/send': { body: { channel: 'phone' | 'email'; destination: string; purpose: 'auth' | 'reset'; role: 'Patient' }; res: Ok<{ resendAt?: number }> }; // today
  'POST /auth/otp/verify': { body: { channel: 'phone' | 'email'; destination: string; code: string; purpose: 'auth' | 'reset'; role: 'Patient' }; res: Ok<{ token?: string; data?: CoreUser; needsSetup?: boolean; setupToken?: string; resetToken?: string }> }; // today
  'POST /auth/otp/complete-setup': { body: { setupToken: string; firstName: string; lastName: string; email: string; phoneNumber: string }; res: Ok<{ token?: string; data?: CoreUser }> }; // today
  'POST /auth/portal-login': { body: { identifier: string; password: string; role: 'Patient' }; res: Ok<{ token?: string; data?: CoreUser; twoStep?: { challenge: string; channel: 'phone' | 'email'; sentTo: string } }> }; // today; twoStep (phase 5): a code follows before the token
  'POST /auth/otp/reset-password': { body: { resetToken: string; newPassword: string }; res: Ok<{ token?: string; data?: CoreUser }> }; // today
  'POST /auth/handoff/exchange': { body: { code: string }; res: Ok<{ data: CoreUser & { token: string } }> }; // today (the patient app's EXCHANGE_HANDOFF)
  'GET /auth/me': { res: Ok<{ account: Account }> }; // changed: the portal's account shape (adds reminders, dob, sex)
  'PUT /auth/me': { body: Partial<Omit<Account, 'id' | 'phone'>>; res: Ok<{ account: Account }> }; // today
  'POST /auth/logout': { body: Record<string, never>; res: Ok<object> }; // new
  'DELETE /auth/me': { body: { code: string }; res: Ok<object> }; // changed: code to confirm, records kept as the law requires
  'POST /auth/me/code': { res: Ok<{ sentTo: string }> }; // new: a code to the account's own phone (to delete the account)

  // Phase 1: identity and the account.
  // Guest bookings never move by themselves: after a verified sign-in, the portal shows them and the person says (D124).
  // Change the phone or email: a code to the NEW contact; nothing changes until it is entered (as RefByResQ D14).
  // Also verifies the current email (value = the same address).
  'POST /auth/me/contact/code': { body: { kind: 'phone' | 'email'; value: string }; res: Ok<{ sentTo: string }> }; // new
  'POST /auth/me/contact/verify': { body: { kind: 'phone' | 'email'; value: string; code: string }; res: Ok<{ account: Account }> }; // new
  'PUT /auth/me/photo': { body: { data: string }; res: Ok<{ account: Account }> }; // new: a 512 px JPEG as a data URL, re-encoded on the device
  'DELETE /auth/me/photo': { res: Ok<{ account: Account }> }; // new
  'POST /auth/me/password': { body: { current?: string; next: string }; res: Ok<{ account: Account }> }; // new: no current when there is none
  'GET /auth/me/changes': { res: Ok<{ changes: AccountChange[] }> }; // new: newest first
  'POST /auth/me/export': { res: Ok<{ readyBy: string }> }; // new: a copy of your data, sent to your verified email
  // Account recovery when the phone is lost: a code to the account's verified email, then the new phone and its code.
  'POST /auth/recover/code': { body: { email: string }; res: Ok<{ sentTo: string }> }; // new: same answer whether or not the email exists
  'POST /auth/recover/verify': { body: { email: string; code: string }; res: Ok<{ recoveryToken: string; phoneHint: string }> }; // new
  'POST /auth/recover/phone/code': { body: { recoveryToken: string; phone: string }; res: Ok<{ sentTo: string }> }; // new
  'POST /auth/recover/phone/verify': { body: { recoveryToken: string; phone: string; code: string }; res: Ok<{ token: string; data: CoreUser }> }; // new
  // The website's sign-up, prefilled for a guest (D125): the details stay on the server; the link carries a reference.
  'POST /auth/signup-intent': { body: { phone: string; firstName?: string; lastName?: string; email?: string }; res: Ok<{ ref: string; expiresAt: string }> }; // new: single use, 15 minutes
  'GET /auth/signup-intent/:ref': { res: Ok<{ phone: string; firstName?: string; lastName?: string; email?: string }> }; // new: the website reads it
  // A referral code printed on the doctor's requisition, for a lost link: opens the same locked preview (D118).
  'GET /r/code/:code': { res: Ok<{ token: string }> }; // new
}

export interface CancelQuote {
  late: boolean;
  serviceAmount: number;
  transactionFee: number;
  lateCharge: number;
  refund: number;
  /** Where the refund will go: the source that paid (D117). */
  refundTo: string | null;
  /** Inside the late window, a free reschedule is offered first (D92). */
  freeRescheduleAvailable: boolean;
  paid: boolean;
}

/* ───────────────────────────── 3. Client ───────────────────────────── */

export type EndpointKey = keyof Endpoints;
type Spec<K extends EndpointKey> = Endpoints[K];
type BodyOf<K extends EndpointKey> = Spec<K> extends { body: infer B } ? B : never;
type QueryOf<K extends EndpointKey> = Spec<K> extends { query: infer Q } ? Q : undefined;
export type ResOf<K extends EndpointKey> = Spec<K> extends { res: infer R } ? R : never;

export interface ApiError { success: false; message?: string; code?: string; [k: string]: unknown }

export class ApiFailure extends Error {
  readonly status: number;
  readonly body: ApiError | null;
  /** True when the request never reached the server (offline, DNS, CORS). */
  readonly network: boolean;
  constructor(status: number, body: ApiError | null, network = false) {
    super(body?.message ?? (network ? 'You appear to be offline.' : `Request failed (${status})`));
    this.status = status;
    this.body = body;
    this.network = network;
  }
  get code(): string | undefined {
    return this.body?.code;
  }
}

export interface ClientOptions {
  baseUrl?: string;
  getToken: () => string | null;
  /** A guest's booking token, sent as X-Guest-Token. */
  getGuestToken?: () => string | null;
  fetchImpl?: typeof fetch;
  onUnauthorized?: () => void;
}

export function createApi(opts: ClientOptions) {
  const base = (opts.baseUrl ?? '/api/v1').replace(/\/+$/, '');
  const doFetch = opts.fetchImpl ?? fetch;

  return async function api<K extends EndpointKey>(
    key: K,
    args: { params?: Record<string, string>; query?: QueryOf<K>; body?: BodyOf<K>; signal?: AbortSignal; headers?: Record<string, string> } = {},
  ): Promise<ResOf<K>> {
    const [method, rawPath] = (key as string).split(' ') as [string, string];
    let path = rawPath.replace(/:([A-Za-z]+)/g, (_, name: string) => {
      const value = args.params?.[name];
      if (value === undefined) throw new Error(`Missing path param :${name} for ${key}`);
      return encodeURIComponent(value);
    });
    if (args.query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(args.query as Record<string, unknown>)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      }
      const s = qs.toString();
      if (s) path += `?${s}`;
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = opts.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const guest = opts.getGuestToken?.();
    if (guest) headers['X-Guest-Token'] = guest;
    Object.assign(headers, args.headers ?? {});
    const hasBody = method !== 'GET' && args.body !== undefined;
    if (hasBody) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, { method, headers, body: hasBody ? JSON.stringify(args.body) : undefined, signal: args.signal });
    } catch (err) {
      if (args.signal?.aborted) throw err;
      if (err instanceof Error && err.name === 'TimeoutError') throw err;
      throw new ApiFailure(0, null, true);
    }
    const json = (await res.json().catch(() => null)) as (ResOf<K> & { success?: boolean }) | ApiError | null;
    if (!res.ok || !json || json.success === false) {
      if (res.status === 401 && token) opts.onUnauthorized?.();
      throw new ApiFailure(res.status, (json as ApiError) ?? null);
    }
    return json as ResOf<K>;
  };
}
