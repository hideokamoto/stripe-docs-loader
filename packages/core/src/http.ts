/**
 * Rate limiting and retry helpers for fetching Stripe sites.
 *
 * Requests are sent one at a time with a delay between them, and HTTP 429 / 5xx
 * responses are retried with exponential backoff (honouring `Retry-After`).
 * The defaults follow the conservative access policy used by
 * hideokamoto/stripe-docs-updates for docs.stripe.com and stripe.com.
 */

export interface RateLimitOptions {
  /** Delay between consecutive requests in milliseconds. */
  requestDelayMs: number;
  /** Random variation (±half of this value) added to each delay in milliseconds. */
  requestJitterMs: number;
  /** Number of retries after the first attempt for 429 / 5xx responses and network errors. */
  maxRetries: number;
  /** Base delay for exponential backoff in milliseconds. */
  backoffBaseMs: number;
  /** Upper bound for a single backoff delay in milliseconds. */
  backoffMaxMs: number;
}

export const DEFAULT_RATE_LIMIT: Readonly<RateLimitOptions> = Object.freeze({
  requestDelayMs: 1000,
  requestJitterMs: 500,
  maxRetries: 3,
  backoffBaseMs: 1000,
  backoffMaxMs: 30000,
});

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type SleepFn = (ms: number) => Promise<void>;

export function resolveRateLimit(options?: Partial<RateLimitOptions>): RateLimitOptions {
  return { ...DEFAULT_RATE_LIMIT, ...options };
}

export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function withJitter(baseMs: number, jitterMs: number, random: () => number = Math.random) {
  const jitter = random() * jitterMs - jitterMs / 2;
  return Math.max(0, Math.floor(baseMs + jitter));
}

export async function delayWithJitter(
  baseMs: number,
  jitterMs: number,
  sleep: SleepFn = delay
): Promise<void> {
  const ms = withJitter(baseMs, jitterMs);
  if (ms > 0) {
    await sleep(ms);
  }
}

export function calculateExponentialBackoff(attempt: number, baseMs: number, maxMs: number) {
  return Math.min(baseMs * Math.pow(2, attempt), maxMs);
}

/**
 * Parse a `Retry-After` header (seconds or HTTP date) into milliseconds.
 * Returns undefined when the header is missing, invalid, or not in the future.
 */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()) {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const ms = Number(trimmed) * 1000;
    return ms > 0 ? ms : undefined;
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) {
    return undefined;
  }
  const ms = date - now;
  return ms > 0 ? ms : undefined;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export interface FetchWithRetryOptions {
  rateLimit?: Partial<RateLimitOptions>;
  fetch?: FetchLike;
  sleep?: SleepFn;
  /** Called before each retry; useful for logging. */
  onRetry?: (info: { url: string; attempt: number; waitMs: number; reason: string }) => void;
}

/**
 * Fetch a URL, retrying 429 / 5xx responses and network errors.
 *
 * The final response is returned as-is, including non-2xx responses, so the
 * caller decides how to treat 404 and similar statuses. A network error is
 * rethrown after the last retry.
 */
export async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  options: FetchWithRetryOptions = {}
): Promise<Response> {
  const limits = resolveRateLimit(options.rateLimit);
  const doFetch: FetchLike = options.fetch ?? ((input, reqInit) => fetch(input, reqInit));
  const sleep = options.sleep ?? delay;

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await doFetch(url, init);
    } catch (error) {
      if (attempt >= limits.maxRetries) {
        throw error;
      }
      const waitMs = calculateExponentialBackoff(
        attempt,
        limits.backoffBaseMs,
        limits.backoffMaxMs
      );
      options.onRetry?.({ url, attempt: attempt + 1, waitMs, reason: String(error) });
      await delayWithJitter(waitMs, limits.requestJitterMs, sleep);
      continue;
    }

    if (!isRetryableStatus(response.status) || attempt >= limits.maxRetries) {
      return response;
    }

    const retryAfter = parseRetryAfter(response.headers?.get?.('Retry-After'));
    const waitMs = Math.min(
      retryAfter ?? calculateExponentialBackoff(attempt, limits.backoffBaseMs, limits.backoffMaxMs),
      limits.backoffMaxMs
    );
    options.onRetry?.({ url, attempt: attempt + 1, waitMs, reason: `HTTP ${response.status}` });
    await delayWithJitter(waitMs, limits.requestJitterMs, sleep);
  }
}

/**
 * Sequential request pacer: waits `requestDelayMs` (± jitter) before every
 * request except the first one.
 */
export class RequestPacer {
  private started = false;

  constructor(
    private readonly limits: RateLimitOptions,
    private readonly sleep: SleepFn = delay
  ) {}

  async wait(): Promise<void> {
    if (this.started) {
      await delayWithJitter(this.limits.requestDelayMs, this.limits.requestJitterMs, this.sleep);
    }
    this.started = true;
  }
}
