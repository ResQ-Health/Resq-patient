// What the connected server can do. In demo mode everything is on; in live builds each group turns on
// when its endpoints ship (see the portal backend handoff).
import { env } from './env';

const on = (flag: string | undefined) => env.dataMode === 'mock' || flag === '1';

export const features = {
  /** Referral links with a code check (D85): GET /r/:token and friends. */
  referralLinks: on(import.meta.env.VITE_REFERRAL_LINKS),
  /** Reschedule, cancel quote, refunds and rebooking. */
  manage: on(import.meta.env.VITE_MANAGE_API),
  /** Report files on bookings. */
  results: on(import.meta.env.VITE_RESULTS_API),
  /** Report a problem. */
  problems: on(import.meta.env.VITE_PROBLEMS_API),
} as const;
