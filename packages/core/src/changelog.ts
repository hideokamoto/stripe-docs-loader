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

function parseTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|') || trimmed.length < 2) {
    return null;
  }
  return trimmed
    .slice(1, -1)
    .split('|')
    .map(cell => cell.trim());
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell));
}

function absoluteLink(link: string, baseUrl: string): string {
  if (!link) {
    return '';
  }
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
  const versions: StripeChangelogVersion[] = [];
  if (!markdown) {
    return versions;
  }

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let release: string | undefined;
  let current: StripeChangelogVersion | undefined;
  let category: string | undefined;
  let seenFirstH1 = false;

  const flush = () => {
    if (current && current.entries.length > 0) {
      versions.push(current);
    }
    current = undefined;
  };

  for (const line of lines) {
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) {
      if (!seenFirstH1) {
        // The first level-1 heading is the document title ("Changelog" / "変更ログ").
        seenFirstH1 = true;
        continue;
      }
      flush();
      release = h1[1].trim();
      category = undefined;
      continue;
    }

    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      flush();
      const version = h2[1].trim();
      const dateMatch = version.match(/^(\d{4}-\d{2}-\d{2})/);
      current = { release, version, date: dateMatch ? dateMatch[1] : '', entries: [] };
      category = undefined;
      continue;
    }

    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      category = h3[1].trim();
      continue;
    }

    if (!current) {
      continue;
    }

    const cells = parseTableRow(line);
    if (!cells || cells.length < 3 || isSeparatorRow(cells) || cells[0].toLowerCase() === 'title') {
      continue;
    }

    const [titleCell, productsCell, breakingCell, typeCell] = cells;
    const linkMatch = titleCell.match(/\[([^\]]+)\]\(([^)]+)\)/);
    const title = (linkMatch ? linkMatch[1] : titleCell).trim();
    if (!title) {
      continue;
    }

    current.entries.push({
      release: current.release,
      version: current.version,
      date: current.date,
      category,
      title,
      link: linkMatch ? absoluteLink(linkMatch[2].trim(), baseUrl) : '',
      affectedProducts: productsCell
        .split(',')
        .map(product => product.trim())
        .filter(product => product.length > 0),
      isBreakingChange: breakingCell.toLowerCase().replace(/\s+/g, '') === 'breaking',
      changeType: typeCell ? typeCell : undefined,
    });
  }
  flush();

  return versions;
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
) {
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
