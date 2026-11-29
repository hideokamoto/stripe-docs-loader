import { fetchWithRetry, RequestPacer } from 'stripe-loaders-core';
import type { ResolvedLoaderOptions } from './options';

/**
 * Sends one request with the loader's retry settings and logs it and each retry.
 * Resolves to the response body, or to null after a warning that names `page`
 * when the final status is 400 or higher. Rejects when the request still fails after the last retry.
 */
export async function fetchPage(
  requestUrl: string,
  page: string,
  { logger, rateLimit, fetch, sleep }: ResolvedLoaderOptions
): Promise<string | null> {
  logger.log(`Fetching ${requestUrl}`);
  const response = await fetchWithRetry(requestUrl, undefined, {
    rateLimit,
    fetch,
    sleep,
    onRetry: ({ attempt, waitMs, reason }) =>
      logger.warn(`Retrying ${requestUrl} (attempt ${attempt}, ${reason}) in ${waitMs}ms`),
  });
  if (response.status >= 400) {
    logger.warn(`Skipping ${page} - HTTP status: ${response.status}`);
    return null;
  }
  return response.text();
}

/**
 * Fetches the pages one at a time, in order. Each request waits the configured delay, except
 * the first one when `precededByRequest` is false. `read` turns each body into results.
 * A page whose final status is 400 or higher, whose request URL cannot be built, or whose
 * request fails, is logged and left out.
 */
export async function fetchPages<T>(
  pageUrls: readonly string[],
  toRequestUrl: (pageUrl: string) => string,
  read: (body: string, pageUrl: string) => T[],
  options: ResolvedLoaderOptions,
  { precededByRequest = false }: { precededByRequest?: boolean } = {}
): Promise<T[]> {
  const pacer = new RequestPacer(options.rateLimit, options.sleep);
  if (precededByRequest) {
    await pacer.wait();
  }
  const results: T[] = [];
  for (const pageUrl of pageUrls) {
    try {
      await pacer.wait();
      const body = await fetchPage(toRequestUrl(pageUrl), pageUrl, options);
      if (body !== null) {
        results.push(...read(body, pageUrl));
      }
    } catch (error) {
      options.logger.error(`Error fetching ${pageUrl}: ${error}`);
    }
  }
  return results;
}
