/**
 * Parser and fetcher for the Stripe API changelog (https://docs.stripe.com/changelog.md).
 *
 * The Markdown is organised as:
 *   # <release>            (e.g. `# Endive`, or a year such as `# 2024` for older entries)
 *   ## <version>           (e.g. `## 2026-11-18.endive`, `## 2026-11-18.preview`, `## 2011-06-21`)
 *   ### <category>         (e.g. `### Payments`; localised when `?locale=` is set)
 *   | Title | Affected Products | Breaking change? | Category |
 *   | [title](url) | Connect, Payments | Breaking / Non-breaking | api |
 */

import { fetchWithRetry, type FetchLike, type RateLimitOptions, type SleepFn } from './http';

export const STRIPE_CHANGELOG_URL = 'https://docs.stripe.com/changelog.md';

export interface StripeChangelogEntry {
  /** Release the version belongs to (e.g. `Endive`, or `2024` for year-grouped entries). */
  release?: string;
  /** Version heading as written (e.g. `2026-11-18.endive`). */
  version: string;
  /** `YYYY-MM-DD` taken from the version, or an empty string when the version has no date. */
  date: string;
  /** Section heading inside the version (e.g. `Payments`). */
  category?: string;
  title: string;
  /** Absolute URL of the entry's detail page (Markdown), or an empty string when the row has no link. */
  link: string;
  affectedProducts: string[];
  isBreakingChange: boolean;
  /** Value of the `Category` column (e.g. `api`, `stripejs`). */
  changeType?: string;
}

export interface StripeChangelogVersion {
  release?: string;
  version: string;
  date: string;
  entries: StripeChangelogEntry[];
}

const HEADING = /^(#{1,3})\s+(.+)$/;

function absoluteLink(link: string, baseUrl: string): string {
  try {
    return new URL(link, baseUrl).toString();
  } catch {
    return link;
  }
}

/**
 * Parse the changelog Markdown into versions, newest first (the order of the document).
 * Versions without any entries are omitted.
 *
 * @param markdown Changelog Markdown
 * @param baseUrl Base used to resolve relative links (defaults to https://docs.stripe.com/)
 */
export function parseStripeChangelog(
  markdown: string,
  baseUrl: string = 'https://docs.stripe.com/'
): StripeChangelogVersion[] {
  const lines = markdown.split(/\r\n?|\n/);
  // The first level-1 heading is the document title ("Changelog" / "変更ログ").
  const titleIndex = lines.findIndex(line => line.match(HEADING)?.[1] === '#');
  const versions: StripeChangelogVersion[] = [];
  let release: string | undefined;
  let current: StripeChangelogVersion | undefined;
  let category: string | undefined;

  for (const [index, line] of lines.entries()) {
    const heading = line.match(HEADING);
    if (heading) {
      const [, level, text] = heading;
      const name = text.trim();
      if (level === '###') {
        category = name;
      } else if (level === '##') {
        const date = name.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
        current = { release, version: name, date, entries: [] };
        versions.push(current);
        category = undefined;
      } else if (index !== titleIndex) {
        release = name;
        current = undefined;
      }
      continue;
    }

    const row = line.trim();
    if (!current || !row.startsWith('|') || !row.endsWith('|')) {
      continue;
    }
    const cells = row
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map(cell => cell.trim());
    const isHeader = cells[0].toLowerCase() === 'title';
    const isSeparator = cells.every(cell => /^:?-+:?$/.test(cell));
    if (cells.length < 3 || isHeader || isSeparator) {
      continue;
    }

    const [titleCell, productsCell, breakingCell, typeCell] = cells;
    const linkMatch = titleCell.match(/\[([^\]]+)\]\(([^)]+)\)/);
    const title = (linkMatch ? linkMatch[1] : titleCell).trim().replace(/\\\|/g, '|');
    if (!title) {
      continue;
    }
    const link = linkMatch ? linkMatch[2].trim() : '';
    current.entries.push({
      release: current.release,
      version: current.version,
      date: current.date,
      category,
      title,
      link: link ? absoluteLink(link, baseUrl) : '',
      affectedProducts: productsCell
        .split(',')
        .map(product => product.trim())
        .filter(product => product.length > 0),
      isBreakingChange: breakingCell.toLowerCase().replace(/\s+/g, '') === 'breaking',
      changeType: typeCell || undefined,
    });
  }

  return versions.filter(version => version.entries.length > 0);
}

export interface FetchStripeChangelogOptions {
  /** Locale for the changelog (e.g. `ja-JP`). Omitted: the default (English) changelog. */
  locale?: string;
  /** Changelog URL. Defaults to https://docs.stripe.com/changelog.md */
  url?: string;
  rateLimit?: Partial<RateLimitOptions>;
  fetch?: FetchLike;
  sleep?: SleepFn;
}

export function stripeChangelogUrl(
  options: Pick<FetchStripeChangelogOptions, 'locale' | 'url'> = {}
): string {
  const url = new URL(options.url ?? STRIPE_CHANGELOG_URL);
  if (options.locale) {
    url.searchParams.set('locale', options.locale);
  }
  return url.toString();
}

/**
 * Fetch and parse the Stripe API changelog (one request, retried on 429 / 5xx).
 * Throws when the final response is not 2xx.
 */
export async function fetchStripeChangelog(
  options: FetchStripeChangelogOptions = {}
): Promise<StripeChangelogVersion[]> {
  const url = stripeChangelogUrl(options);
  const response = await fetchWithRetry(url, undefined, {
    rateLimit: options.rateLimit,
    fetch: options.fetch,
    sleep: options.sleep,
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Stripe changelog: ${response.status} ${response.statusText}`);
  }
  return parseStripeChangelog(await response.text(), url);
}
