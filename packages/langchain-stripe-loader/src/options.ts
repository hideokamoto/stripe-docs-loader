import {
  ConsoleLogger,
  resolveRateLimit,
  type FetchLike,
  type Logger,
  type RateLimitOptions,
  type SleepFn,
} from 'stripe-loaders-core';

/**
 * Options shared by the Stripe document loaders.
 */
export interface StripeLoaderOptions {
  /** Enables debug logging on the default logger. */
  debug?: boolean;
  /** Custom logger. Defaults to a console logger (`log` / `warn` only when `debug` is true). */
  logger?: Logger;
  /**
   * Rate limiting and retry settings. Requests are always sent one at a time;
   * defaults to a 1s (±250ms) delay between requests and 3 retries on 429 / 5xx.
   */
  rateLimit?: Partial<RateLimitOptions>;
  /** Custom fetch implementation (defaults to the global fetch). */
  fetch?: FetchLike;
  /** Custom sleep implementation, mainly for tests. */
  sleep?: SleepFn;
}

export interface ResolvedLoaderOptions {
  debug: boolean;
  logger: Logger;
  rateLimit: RateLimitOptions;
  fetch?: FetchLike;
  sleep?: SleepFn;
}

/**
 * Accepts the legacy `debug` boolean or an options object.
 */
export function resolveLoaderOptions(
  options?: boolean | StripeLoaderOptions
): ResolvedLoaderOptions {
  const opts: StripeLoaderOptions =
    typeof options === 'boolean' ? { debug: options } : (options ?? {});
  const debug = opts.debug ?? false;
  return {
    debug,
    logger: opts.logger ?? new ConsoleLogger(debug),
    rateLimit: resolveRateLimit(opts.rateLimit),
    fetch: opts.fetch,
    sleep: opts.sleep,
  };
}
