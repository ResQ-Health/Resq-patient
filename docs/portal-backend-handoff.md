# ResQ patient portal: backend handoff

What the core API must do for the new patient portal, phases 0 to 5. The portal's typed contract is `src/contract/portal.ts`; every endpoint below is in it with the exact shapes. The demo server in `src/api/mock/server.ts` behaves the way the real server should, so it can be read as a working reference. The numbers in brackets (D92, O41) are entries in the decisions log.

The portal turns each group on with a build setting as soon as its endpoints ship: `VITE_REFERRAL_LINKS`, `VITE_MANAGE_API`, `VITE_RESULTS_API`, `VITE_PROBLEMS_API`.

## 1. Fix first (security)

These exist today and must be fixed before the portal goes live.

| Today | Problem | Fix |
|---|---|---|
| `PUT /appointments/:id/confirm-payment`, `POST /payments/confirm-appointment` | Anyone can mark any booking paid without paying. The centre is told and its earnings count it. | Delete both. A booking becomes paid only from the Paystack webhook, or from a server-side verify that matches reference, amount and currency. |
| `PUT /appointments/:id/auto-confirm` | Public. | Centre or ResQ staff only. |
| `GET /appointments/:id`, receipt routes | No ownership check. | Owner, guest token for that booking, or the booking's centre only. |
| `GET /providers/all` | Public, returns bank details, work email, admin details. | Return the public centre fields in section 3 only. |
| `POST /appointments/claim-referral` | No contact check, overwrites the patient, falls back to a fixed centre and service, treats Confirmed as paid. | Replaced by the referral link endpoints in section 6. |
| `initializePayment` | Accepts pending bookings. | Refuse unless the booking is `accepted` (D91). |
| Guest booking | Makes a hidden account with a random password. | Guest bookings carry a guest token (section 5). No hidden accounts (D87). |
| `AuthContext.tsx` dev login | Real people's details and tokens in the client. | Remove from the old app; rotate those tokens. |

## 2. One booking record, one lifecycle (D90)

The portal, RefByResQ and the provider workspace read the same booking. States:

`to_book` → `requested` → `accepted` → `paid` → `checked_in` → `scanned` → `report_ready`

Side states: `declined`, `no_answer`, `released` (not paid by the pay-by time, D131), `cancelled_by_person`, `cancelled_by_centre`, `not_done` (the centre couldn't do the visit, D134), `no_show`, `expired`.

Rules:
- Instant centres (`auto_confirm_appointments`) go straight to `accepted`. Others stay `requested` until the centre answers (D91). Today's `isAutoApprove = false` in appointmentController must read the centre's setting.
- No payment before `accepted`, for every booking, however it was made (D91).
- A `requested` booking the centre has not answered within `policy.centreAnswerHours` becomes `no_answer`. Nothing was paid.
- On `accepted`, set `payBy` (section 7). An unpaid booking past `payBy` becomes `released`; a payment still being checked holds it until it settles.
- A `to_book` referral becomes `expired` after `policy.referralExpiryDays` (D82). Send a reminder on `policy.referralReminderDay` (D97).
- `checked_in`, `scanned`, `not_done` and `no_show` come from the centre's system (Rego). Section 10.
- Every change adds a `BookingEvent` (type, time, who, note). Screens show these; notifications fire from them.

## 3. Rules and lists

- `GET /policy` (new, public). Every business rule comes from here and is set in the internal admin portal (D93): late window, late-cancel percent, free reschedules in the window, `refundDays`, transaction fee (percent, flat, cap), centre answer hours, referral expiry and reminder day, payment check minutes, support reply hours, body-part limits per scan type, `bookAheadDays` and `sameDayCutoffMinutes` (the booking window), `payByHours` and `payByBeforeVisitHours` (D131), and `company` (name, RC number, address, tax note, email) for receipts. Today's values: 24 h, 10%, 1, 7 working days, 1.5% + ₦100 capped at ₦2,000, 24 h, 30 days, day 25, 30 min, 2 working hours, 60 days, 90 minutes, 12 h, 2 h. The company's RC number, address and tax note are not set yet; receipts hide them until finance sets them.
- `GET /catalog` (changed from `/clinical/catalog`, public). Scan types, body parts per type, synonyms (everyday words mapped to a scan type and body part), `contrastTypes`, `areas`, and `safety`: the safety questions, each with when it applies (scan types, contrast only, sex, age). The questions are data, so a clinician can change them without an app release (O30).
- `GET /centres` (changed, public). The marketplace, open to everyone signed in or not. Server-side search:
  - `q` is free text: everyday words, misspellings ("mamogram"), procedure codes (CPT) and centre names (D120). Answer `understood` with what was understood, `centreName` when the words named a centre, and `didYouMean` for a corrected spelling.
  - `scanType`, `bodyParts` (several, one visit), `contrast` (leave it out for "not sure").
  - `lat` and `lng`, from "Use my location" or a place chosen under Near (D144), anywhere. Use them for `distanceKm` and the nearest sort. Never store the device's location.
  - Filters: `area`, `minPrice`/`maxPrice` (the visit total), `minRating`, `open` (`today`, `tomorrow`, `week`), `instant=1`.
  - Sorts: `recommended` is Best match (D121, D127): 30% price, 25% distance, 25% soonest time, 20% rating; instant booking only breaks ties. Also soonest, price, rating, nearest.
  - Returns only centres that can do every body part in one visit, with `services` cut to the ones the visit uses.
- `GET /centres/:id` (changed, public). Everything the patient app's provider page shows today, plus:
  - `closures`: days the centre is shut, with the reason (public holidays, maintenance).
  - `atCentreCharges`: anything paid at the centre rather than through ResQ (a film, a CD, consumables), with the amount. Shown before booking: no hidden charges.
  - Per service: `includes` (what a package or panel contains) and `preparation` (how to get ready, signed off clinically, O24).
  - `reviews[]` include reviews from visits through ResQ (section 11), with `mine` for the signed-in person's own.
- `GET /centres/:id/slots?serviceIds=&from=&days=`. Times come from working hours, leave room for every service in the visit, skip taken times and `closures`, start at least `policy.sameDayCutoffMinutes` from now, and stop at `policy.bookAheadDays`. A closed day comes back with `closed` set to the reason, and no times.

## 4. Bookings

- `POST /bookings`: centre, service ids, scan, slot, person, `forSomeoneElse`, `idempotencyKey`, and optionally: caregiver, `letterFileId`, `emergencyContact` and `nextOfKin`, `safety` (answers), `note` (for the centre), `centrePatientNumber`, `personId` or `savePerson` (people you book for), `contact` (a guest booking for someone else) and `consent` (guests). Re-check the slot; on a clash answer 409 `slot_unavailable`. Returns state `requested` or `accepted`.
- One booking per action: the same `idempotencyKey` returns the booking it already made, so a double tap, a retry or a second device never books twice.
- Safety answers (D128): optional, `yes`, `no` or `not_sure` per question. They go to the centre with the booking and change nothing else; the centre screens again at check-in.
- Note for the centre: up to 500 characters (a wheelchair, nervous in small spaces, an interpreter). The centre sees it before the visit.
- Your patient ID at the centre (if you've been there before): saved on the booking and in `account.centreNumbers[providerId]`, and prefilled next time.
- Booking for someone else (D122): the booking belongs to the account that made it, and `bookedBy` names that account. Their reports come to that account, tagged with the person's name. `savePerson` adds them to `account.people`, unless the same name and date of birth is already there.
- Booking for yourself needs you to be 18 or over (D123). Each centre's `minAge` is still checked.
- Charges paid at the centre are copied to the booking as `atCentreCharges`; `preparation` is the centre's notes plus each service's; `bring` always includes a photo ID.
- Request letter (D113): `POST /uploads` takes a photo or PDF up to 10 MB and returns a `fileId`. Store it privately; only the booking's centre and ResQ staff can open it.
- `GET /bookings`, `GET /bookings/:id`: owner or guest token only.
- `PUT /bookings/:id/details`: change the note, who gets updates (`caregiver`: one family member who gets the same texts and can't change anything), and your patient ID at the centre. Open until the visit.
- `POST /bookings/:id/choose`: for `to_book`, `declined`, `no_answer` or `released`, sets centre, services and slot on the same booking. When the doctor chose the centre (`centreLocked`), only the time can change (D83).
- `GET /bookings/:id/alternatives`: three centres that can do the same visit, soonest first (D97).
- `POST /bookings/:id/reschedule`: instant centres change at once; request centres hold it in `pendingSlot` until they accept. Inside the late window on a paid booking, one free change, then refuse with `no_free_reschedule`.

### 4a. When the centre asks you something first

A centre can ask one thing before it accepts. It sets `booking.ask`, and the portal shows the choice. A price change is not asked (D147): see the note under the table.

| `ask.kind` | When | Your answer (`POST /bookings/:id/answer` with `{ yes }`) |
|---|---|---|
| `time` | The centre can't do the time and offers another. | Yes takes it and accepts; no declines, and alternatives are shown. |
| `partial` | The centre can't do one of several services. Carries `unavailable`. | Yes removes those services, recalculates the total and accepts; no declines. |
| `letter` | The centre needs a doctor's request letter. | `POST /bookings/:id/letter` with a `fileId` from `/uploads`; the centre reviews again. Or the person asks a ResQ doctor to call (section 6a). |

While `ask` is open, refuse `pay` and `reschedule` with 409 `ask_open`.

Prices (D147): a centre may change the price of an unpaid booking (for example "not sure" contrast confirmed as needed). Update `services` and `money` on the booking; the person pays whatever the price is at checkout, with nothing to approve. Once paid, the price is settled. The `price` kind of `ask` and `money.balanceDue` are no longer used by the portal.

## 5. Guests (D111, D119, D149, D125)

No code at booking. The code comes only when the person creates an account, which is the one check that the phone is theirs.

- `POST /bookings` with no account: a phone is required (the person's, or `contact.phone` when booking for someone else), and `consent` (the terms and privacy versions and time; 400 `consent_needed` without it). Create the booking owned by that phone and return `guestToken`. Mark it `guest: true`.
- The portal sends the pass as `X-Guest-Token`. With a pass, a guest can read the booking, pay, answer what the centre asks, get the receipt and reminders, see alternatives, and report a problem. Responses leave out `referral.reason` and any clinical note.
- A guest cannot, until they have an account: see results or image files, cancel, ask for a refund, or change the time. Refuse with 403 `account_needed`.
- The receipt link: `/b/:bookingId?k=KEY`, a random key per booking. `GET /b/:bookingId?k=` returns the booking and a pass. Once the booking is in an account, answer 409 `in_account`.
- Moving into an account (D149, replaces D124): when someone signs in or creates an account with a verified phone number, move every guest or referral booking made with that number into the account, on the server, at once. Nothing to confirm; `GET` and `POST /auth/me/found` are gone. Match by phone number only. After sign-up from a booking the portal opens Home, which leads with that booking.
- Account creation is the website's sign-up, prefilled through a short-lived reference (D125): `POST /auth/signup-intent` stores phone, name and email and returns `ref`, single use, 15 minutes. The portal sends the person to the website's `/sign-in?ref=…`; the website calls `GET /auth/signup-intent/:ref` and prefills. No personal details in the link.

## 6. Referral links (D118, D114)

- `GET /r/:token`: locked until verified. It shows only the doctor's name, the person's first name and initial, the scan type, the state and where the code goes (`phoneHint`). Signed in with the referral's verified phone: unlocked at once. Sent the header `X-Referral-Access` with a valid access: unlocked.
- `POST /r/:token/code` texts a code to the referral's phone, never to one the person types. `POST /r/:token/verify` with the code returns the unlocked referral and `access`, valid 30 minutes.
- Unlocked: the person's details (to check and correct), the scan with body parts and contrast, the centre and time if the doctor chose them, the expiry. Never the clinical note; the centre gets it with the booking.
- `POST /r/:token/claim` with `access` (or signed in and matching), `person` (the details as checked) and `consent` (guests). Signed in as someone else: 403 `other_account`.
- `GET /r/code/:code`: the referral code printed on the doctor's requisition (REF-…), for a lost link; returns the token, and the same locked preview follows.
- Corrections (D114): save on the booking and profile, keep the doctor's original, set `booking.corrections`, and tell the doctor and centre. The referral is never overwritten.

## 6a. Talk to a ResQ doctor (D113)

`POST /consults/callback` with name, phone, optional email, what's going on, and the best time. Free. A ResQ doctor calls back and, if a scan or test is right, sends a request letter or referral. Not for emergencies.

## 7. Payments (D91, D92, D97, D117, D129, D131)

- No ResQ credit (D117): no balance, no wallet. Refunds go back to the source that paid, whoever paid it.
- `POST /bookings/:id/pay` with `{ idempotencyKey }`. Refuse unless `accepted`, the slot is ahead, no payment is being checked and no `ask` is open. The same key returns the same checkout. Returns the Paystack checkout URL, the reference and the amount.
- Pay-by (D131): on accept, `payBy` = acceptance + `policy.payByHours`, but no later than `policy.payByBeforeVisitHours` before the visit (and at least 15 minutes after acceptance). Remind once, 2 hours before; then `released`.
- Discount codes (D129): `POST /bookings/:id/discount` with `{ code }`, one per booking, before paying. It lowers the service amount only, never the transaction fee. Refuse with a plain sentence and a code: `not_found`, `expired`, `not_valid_here` (wrong scan or centre), `min_spend`, `used` (single use per person). `DELETE /bookings/:id/discount` removes it. Codes and their rules come from the admin portal. The demo has WELCOME10, RESQ2000, LAB50 and OLD2025 (expired).
- Paystack returns to `/pay/:id?reference=`. `GET /payments/verify/:reference` asks Paystack. Never trust the browser. The webhook is the source of truth; while unclear, `money.payment = 'checking'` for up to `policy.paymentCheckMinutes`.
- Record how it was paid on `money.paid`: `method` (card, bank transfer, USSD), `source` as the person recognises it ("Card ending 4081", "Bank account (GTBank)"), reference and amount. A balance payment goes in `money.extraPayments`.
- The transaction fee is always the person's, shown as its own line, and never refunded except for a duplicate payment (D92, D97).
- Card disputes (chargebacks): when Paystack reports one, set `money.dispute` (`open`, `openedAt`; then `closed` with `outcome`). ResQ answers it with the booking's details. While open, refuse `reschedule` and `cancel` with 409 `disputed`.
- `GET /bookings/:id/receipt` (paid bookings): the booking and `policy.company`. `POST /bookings/:id/receipt/email` sends it to the verified email.
- `GET /payments`: every payment, balance and refund for the account, newest first, with status (`paid`, `checking`, `failed`, `initiated`, `processing`, `refunded`, `unsuccessful`, `disputed`) and source.

## 8. Cancelling and refunds (D92, D94, D117)

- `GET /bookings/:id/cancel-quote` returns what would come back and `refundTo`. `POST /bookings/:id/cancel` with `{ reason }` does it.
- Paid, 24 h or more before: the service amount back. Within 24 h: 10% kept, unless they use their free change instead.
- `booking.refund`: amount, `to` (the source), reason, `lateCharge`, `expectedBy` (`policy.refundDays`), and status `initiated` → `processing` → `refunded`, or `unsuccessful`, which support settles another way (`note` says how).
- Centre cancels after payment: the service amount back, `cancelled_by_centre`, alternatives shown (D94).

## 9. People and the account (phase 1 and 2)

- Account fields: photo (`PUT`/`DELETE /auth/me/photo`, a 512 px JPEG re-encoded on the device), `emailVerified`, `hasPassword`, `address.country`, notifications (`reminders`, `whatsapp`, `email`, `push`, `offers` with `offersAt`: off until the person says yes, NDPA), `people`, `centreNumbers`.
- Contact changes: `POST /auth/me/contact/code` and `/verify` send a code to the new phone or email; nothing changes until it is entered. The same verifies the current email. 409 when the contact belongs to another account.
- `POST /auth/me/password`, `GET /auth/me/changes` (recent sensitive changes), (asking for a copy of your data is removed from the portal, D150; `POST /auth/me/export` is not called).
- Lost phone: `POST /auth/recover/code` and `/verify` (code to the account's verified email; the same answer whether or not the email exists), then `/auth/recover/phone/code` and `/verify` for the new phone, which signs in.
- People you book for: `POST /auth/me/people`, `PUT` and `DELETE /auth/me/people/:personId` (up to 20). Removing someone keeps their past bookings.
- `DELETE /auth/me` needs a code from `POST /auth/me/code`; refuse with 409 `open_items` while a paid visit or a refund is open. Keep what the law requires.
- The portal signs out after 15 minutes without use (a setting on the device, on by default).

## 10. The visit (phase 3, from Rego)

The centre's system sends what happens on the day. The booking shows it at once.

- `checked_in`: set `visit.checkedInAt`.
- Done: `scanned`, `visit.completedAt`, `visit.outcome = 'completed'`, `reportsExpected` (one per service done) and `report.expectedBy` from the turnaround.
- Done in part: `scanned` with `visit.outcome = 'partly_completed'` and `visit.notDone` (the services not done), plus the centre's note.
- Not done: `not_done`, `visit.outcome = 'not_performed'`, the centre's note.
- Missed: `no_show`. No refund (D92).
- In part or not done, nothing is refunded automatically (D134): open a support case on the booking (`problems[]`, kind `not_done`) and let support decide the refund with the centre. A person marked missed who was there reports `marked_absent`, which opens the same kind of case.
- Problems people can report on the day: `turned_away`, `not_found` (the centre couldn't find the booking), `asked_to_pay` (asked to pay again or extra), `waited_long`, `not_as_booked`, `charged_twice`, `payment`, `other`.
- The check-in pass is the booking reference in a QR code (`RESQ:` followed by the reference), made in the portal. Rego should accept the reference typed or scanned. The reminders should carry it.

## 11. Results and reviews (phase 3)

- A visit can have several reports (`reports[]`), one per test or body part, arriving at different times. `reportsExpected` says how many in all; the state becomes `report_ready` when the first arrives.
- Each report has `status` (`preliminary`, `final`, `amended`), `readyAt`, `viewedAt`, and `versions` when amended (newest first, with the reason). An amended report keeps every earlier version.
- `GET /bookings/:id/report?reportId=&version=` returns a signed link that expires in 15 minutes, the file name and the text for on-screen reading. Set that report's `viewedAt`; the visit counts as seen once every arrived report is opened.
- Images: `reports[].images` (JPEG to view, DICOM for a doctor's viewer). `GET /bookings/:id/images/:imageId` returns a signed link that expires in 15 minutes.
- Sharing (D132): download only. No share links to build.
- `collect`: what to pick up at the centre (films, a CD, a printed report), where, the hours, from when, and `collectedAt` once handed over.
- A report past `expectedBy` shows "Taking longer than expected" with a way to tell support (`report_late`).
- Reviews (D133): `POST /bookings/:id/review` with a rating (1 to 5), optional text (600 characters) and an optional private note to ResQ (never shown). Only after a completed visit, one per booking, signed in. Live at once on the centre's page as first name and initial; the person can edit it (same call) or remove it (`DELETE`). `POST /centres/:id/reviews/:reviewId/report` with a reason, signed in; ResQ takes down what breaks the rules. Centres can't remove reviews.

## 12. Report a problem (D95)

`POST /bookings/:id/problems` with kind, note and an optional photo. Set `replyBy` from `policy.supportReplyHours` in working hours. ResQ owns the answer and keeps the person updated on the booking.

## 12a. Support requests (phase 4, D136)

- Every case has a `reference` (SR-…) and `messages` (oldest first; from `you` or `resq`, text and an optional photo). A case can be about a booking (`bookingId`) or a general question (`bookingId: null`, `POST /support`).
- `GET /support` lists the account's cases, newest activity first, each with a `title`. `GET /support/:id` returns one.
- `POST /support/:id/messages` adds a reply (refused on a resolved case with `resolved`) and resets `replyBy`. `POST /support/:id/reopen` with a message, within 30 days of resolving. `POST /support/:id/rate` with 1 to 5 stars, resolved cases only.
- ResQ's replies come from the support tool and are texted too (section 15). Statuses: `open`, `with_centre`, `resolved` with `resolution`.

## 12b. Updates and messages (phase 4)

- `GET /notices`: the account's updates from the last 90 days, newest first, each with a title, a line, where it opens and whether it is read, plus `unread`. They come from booking events (not the person's own actions, except a payment received), support replies, and call-backs. `POST /notices/read` with `ids`, or `all: true`.
- `GET /bookings/:id/messages`: every text, WhatsApp and email ResQ sent about the booking, newest first, with channel, recipient and text. The send log the notification service keeps is the source.
- `POST /bookings/:id/late` with 15, 30 or 60 minutes: on the day, from 3 hours before the time to an hour after; refuse otherwise with `not_today`. Set `booking.late`, add the event, and tell the centre (Rego and a text).

## 12c. Calls with a ResQ doctor (phase 4)

- `POST /consults/callback` stores the request and returns `id`, `callBy` and a `key`. Signed in, it belongs to the account; otherwise the key in the confirmation and the text opens it (`?k=`). Optional `bookingId` when the person asks about a result.
- `GET /consults` (signed in), `GET /consults/:id`, `PUT /consults/:id` to change the time (while `waiting`), `POST /consults/:id/cancel`, and `POST /consults/:id/again` after a missed or cancelled call (returns a new key).
- After the call, the doctor's tool sets `status: called` with `outcome` (`letter`, `no_scan_needed`, `see_your_doctor`), `doctorName`, a short `summary`, and for a letter `letter` (`fileId`, name, scan type, body parts, contrast). A missed call sets `missed`. The person books with the letter: the portal carries `letterFileId` into `POST /bookings`, so it attaches like an uploaded letter.

## 12d. Convenience (phase 5, D135, D136)

- Earlier times: `PUT /bookings/:id/earlier` with `{ watching }`. When an earlier free time opens at the same centre, hold it for 30 minutes, set `booking.earlier.offer` (`slot`, `holdUntil`), and tell the person. `POST /bookings/:id/earlier/take` moves the booking (refuse with `gone` once the hold ends).
- Saved centres: `POST` and `DELETE /auth/me/centres/:providerId` keep `account.savedCentres`. "Your centres" also includes centres the person has been to.
- `GET /centres` takes `ids` (for compare, up to three, and for "Your centres") and `nearArea` (distance from a saved place's area).
- Saved places: `POST /auth/me/places` (label, area, optional street, `lat` and `lng` from place search) and `DELETE /auth/me/places/:placeId`, up to 10. Any city (D144).
- Saved search defaults are in the backlog (D145). Recent searches and a half-finished booking stay on the device; nothing to store.
- Devices: `GET /auth/me/sessions` lists signed-in devices (device, place, last seen, this one). `DELETE /auth/me/sessions/:sessionId` signs one out; `others` signs out every other device. Log it in the account's changes.
- Two-step sign-in: `POST /auth/me/two-step` with `{ on: true, channel }` sends a code; again with the code turns it on; `{ on: false }` turns it off. When on, `POST /auth/portal-login` answers `twoStep` (`challenge`, `channel`, `sentTo`) instead of a token, and `POST /auth/two-step/verify` with the challenge and code returns the token. The website's password sign-in needs the same step.
- Someone else pays: `POST /bookings/:id/pay-link` (signed in, `accepted`, unpaid) makes a link valid until `payBy` (the portal no longer offers to stop it, D150). `GET /pay-links/:token` (public) shows the scan, centre, time, the person's first name and initial, who asked, the amount and the state; nothing clinical. `POST /pay-links/:token/pay` with the payer's name, optional email and `idempotencyKey` starts Paystack. On success set `booking.paidBy`, and the payer's card is the source any refund goes to (D117).
- Reading a request letter: `POST /uploads/:fileId/read` returns what the letter asks for (scan type, body parts, contrast, doctor) and whether the reader is sure. It never books or changes anything; the person confirms first. Reading needs a clinical check of accuracy before launch.

## 12e. Look and feel (design phases, D137 to D166)

The redesign changes how the portal looks and how Home adapts. It adds two endpoints for places (below); everything else leans on fields some servers may not fill yet.

- Centre photos: every centre card, the centre page and the booking page lead with the centre's photo. Send `images.cover` on each centre in `GET /centres` (not only on `GET /centres/:providerId`), and on `booking.centre` where it is easy. Until a centre has a photo, the portal shows a stand-in room photo that stays the same for that centre.
- Visit photos (D165), new: `GET /catalog` returns `photos`, one photo per scan type (an absolute URL, or a path on the portal), set by ResQ in the admin portal. Home's visit card, the booking rows and the booking page use it. Until a scan type has one, the portal uses the photo that ships with it (`public/site`). The drawn icons for kinds of scan ship with the app (`src/ui/MedIcon.tsx`); nothing to serve.
- Referral flow look (D166): after the code, the portal adds `rf=1` to the addresses of choosing a centre, the time and paying, so those steps keep the referral page's look. Nothing for the server.
- Home picks its state from data it already reads: no bookings at all (first visit), nothing active (Book again, from the last completed booking), or the one card that matters now (D99). "Centres near you" is `GET /centres` with `nearArea` from the account's area, three results; each needs `nextSlot` and `distanceKm`.
- "Get ready for your first visit" reads `account.dob`, `sex`, `emergencyContact`, `address.area` and `places`. Each is optional and saved with `PUT /auth/me` (or the places endpoint), as today.
- The booking guide (`/guide`) shows rules from `GET /policy`: `payByHours`, `lateWindowHours`, `lateCancelPercent`, `refundDays`. It writes no clinical preparation; the booking shows what its centre sends (O24).
- "Other ways to start" opens the finder at the referral code (`/find?start=referral`) or the letter reader (`/find?start=letter`), both already in the contract.
- Places, anywhere (D144), new: `GET /places?q=&lat=&lng=` returns up to 8 places (`id`, `name`, `detail` such as "Lagos, Nigeria", `lat`, `lng`) for what the person types, biased to `lat`/`lng` when sent. `GET /places/reverse?lat=&lng=` returns a short name for the device's location. Answer both from Google Places Autocomplete (New) and Place Details on the server, with a session token per search so it is billed per session; keep the key on the server. Cache popular answers. The portal then sends the place's `lat` and `lng` to `GET /centres`, which ranks by distance from them (no city limit; a far place still lists every centre that can do the visit, nearest first).
- Saved places carry `lat` and `lng` (`POST /auth/me/places`); `area` holds the place's name and `city` its town.
- `centrePatientNumber` is the person's patient ID at that centre (the label says "Your patient ID at …"). The field name stays.
- Names (D148): every name the portal asks for is a first and a last name. Until the API takes `firstName` and `lastName` for contacts, the caregiver, guest contact, call-backs and pay-link payers, the portal sends them joined in `name`. Best: accept both fields everywhere a name is stored.
- Location (D152): `/api/geo` (a Netlify function, `netlify/functions/geo.mjs`) now returns `country`, `city`, `region`, `lat` and `lng` from Netlify's IP lookup, rounded to about 1 km. The portal uses it when the device's location is off, labelled approximate. Nothing is stored. `netlify.toml` now allows location for the portal itself (`geolocation=(self)`); keep that in any other hosting.
- Soonest times on the centre page now come from `GET /centres/:id/slots` with the chosen visit's `serviceIds`, so they match the booking page exactly (before, the centre's first service was used and an end-of-day time could vanish). `soon` on `GET /centres/:providerId` is no longer read.
- Removed from the portal (D150): the "You've been here" tag, the free-text search field (website links with words or a code still work through `q`), stopping a pay link, and asking for a data copy.
- Not needed yet (D145): `account.searchPrefs` (no longer set by the portal), service descriptions on the centre page, and `reportsExpected` (results in parts) until the provider workspace sends it.

## 13. Sign-in and the website

| Where | What happens | What to set |
|---|---|---|
| Website "Log in" and "Get started" | The website's sign-in runs the phone, email, Google and password steps and "Set up your account". | Nothing new. |
| After sign-in | The website calls `POST /v1/auth/handoff/create` with `target_role: patient` and sends the person to the portal's `/sign-in?handoff=CODE`. | Set the website's `VITE_CLIENT_APP_URL` to the portal's address when the portal replaces resq-client. |
| The portal receives it | `/sign-in?handoff=CODE` calls `POST /v1/auth/handoff/exchange`, keeps the token, loads `GET /auth/me`, then opens the page the person was on. | `handoff/exchange` returns the user with its token, as it does for resq-client today. |
| Portal "Log in" | Sends the person to the website's `/sign-in`. | Nothing. |
| Website search and centre links | `/search?service=&body=&location=` and `/search/provider/:providerId` open the portal's search and centre page. | `GET /centres` accepts `area`; the catalogue uses the website's names. |
| Guest creates an account | The portal sends the person to the website's `/sign-in?ref=…` (D125). | New on the website: read `GET /auth/signup-intent/:ref`, show "Create your account" with that number locked, and prefill name and email. |
| Lost phone | The website's sign-in links to the portal's `/recover`. | Nothing beyond section 9. |

`GET /auth/me` returns the portal's account (section 9). `POST /auth/logout` revokes the token.

## 14. Events and monitoring

- `POST /events`: product events for the charter's measures (search, booking, payment, results), sent only after the person accepts analytics cookies. No personal details in them.
- `POST /telemetry/errors`: errors from the portal, scrubbed of personal details on the device.
- A planned outage answers 503 to every call; the portal shows a calm banner until it clears.

## 15. Notifications (D90)

Send by text (and WhatsApp or email when turned on) for: centre answered, something the centre asks (time, part unavailable, letter), payment needed and the pay-by reminder, time released, payment received, visit reminders the day before and 2 hours before with what to do and the check-in pass (D97), time changed, centre cancelled with the refund, refund status, checked in, visit not done or done in part (with the case), each result as it arrives, an amended report, things to collect, referral reminder on day 25, problem answered, a card dispute opened and closed. Caregivers get the visit ones only. News and offers only with consent.

## 16. Errors

Answer 4xx with `{ success: false, message, code }`. The message is a short plain sentence for the person. Codes the portal reads: `bad_code`, `slot_unavailable`, `not_payable`, `checking`, `slot_passed`, `no_free_reschedule`, `centre_locked`, `new_booking`, `expired`, `not_owner`, `signed_out`, `account_needed`, `consent_needed`, `in_account`, `other_account`, `open_items`, `in_use`, `ask_open`, `no_ask`, `disputed`, `not_found`, `not_valid_here`, `min_spend`, `used`, `not_paid`, `no_email`, `not_yet`, `not_today`, `resolved`, `gone`.
