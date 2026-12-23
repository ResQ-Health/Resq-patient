import { ApiFailure } from '../contract/portal';

/** What a screen needs to show a problem: a short title, one plain sentence, and whether retrying can help. */
export interface ProblemView {
  title: string;
  detail: string;
  retryable: boolean;
  /** Epoch ms when they can try again (locks and cooldowns). */
  until?: number;
  /** The server's error code, when there is one (for example 'open_items'). */
  code?: string;
}

export class ShapeError extends Error {
  readonly endpoint: string;
  constructor(endpoint: string) {
    super(`Unexpected response from ${endpoint}`);
    this.endpoint = endpoint;
  }
}

export class TimeoutError extends Error {
  constructor() {
    super('The request took too long.');
    this.name = 'TimeoutError';
  }
}

/**
 * Turns any thrown value into words for people: what happened and what to do next (charter 2.5). Never shows server stack traces,
 * raw messages from 5xx responses, or anything that could contain another person's data.
 */
export function describeProblem(err: unknown): ProblemView {
  const v = describe(err);
  return err instanceof ApiFailure && err.code ? { ...v, code: err.code } : v;
}

function describe(err: unknown): ProblemView {
  if (err instanceof TimeoutError) {
    return { title: 'This is taking a while', detail: 'Your connection may be slow. Nothing is lost; try again.', retryable: true };
  }
  if (err instanceof ShapeError) {
    return { title: 'Something went wrong on our side', detail: 'Please try again shortly. If it keeps happening, we are here to help.', retryable: true };
  }
  if (err instanceof ApiFailure) {
    if (err.network) return { title: "You're offline", detail: 'Check your connection. Nothing was sent, and what you entered is kept.', retryable: true };
    const code = err.code;
    if (code === 'locked' || code === 'pwlocked') return { title: 'Too many tries', detail: 'To keep your account safe, please wait a little before trying again.', retryable: false, until: err.body?.until as number | undefined };
    if (code === 'cooldown') return { title: 'Please wait a moment', detail: 'You can ask for a new code shortly.', retryable: false, until: err.body?.until as number | undefined };
    switch (err.status) {
      case 400:
      case 409:
        // 4xx messages are written for people by the server and describe their own input
        return { title: "Let's check that again", detail: safeServerMessage(err.message), retryable: false };
      case 401:
        return { title: 'Please sign in again', detail: 'For your safety, your session ended. Sign in to carry on where you left off.', retryable: false };
      case 403:
        return { title: 'This belongs to another account', detail: 'Switch accounts to continue.', retryable: false };
      case 404:
        return { title: "We couldn't find that", detail: 'The link may be old or mistyped. Your bookings are on the Bookings page.', retryable: false };
      case 429:
        return { title: 'Please wait a moment', detail: 'Try again in a minute.', retryable: true, until: err.body?.until as number | undefined };
      case 503:
        return { title: 'ResQ is busy right now', detail: 'Please try again shortly.', retryable: true };
      default:
        return { title: 'Something went wrong on our side', detail: 'Please try again shortly. If it keeps happening, we are here to help.', retryable: true };
    }
  }
  return { title: 'Something went wrong', detail: 'Please try again.', retryable: true };
}

/** Keeps server text short and plain; falls back to a generic line if it looks technical. */
export function safeServerMessage(message: string | undefined): string {
  const m = (message ?? '').trim();
  if (!m || m.length > 160 || /error|exception|stack|mongo|undefined|null|\bat \w+\.|<|>/i.test(m)) {
    return 'Some details were not accepted.';
  }
  return m;
}
