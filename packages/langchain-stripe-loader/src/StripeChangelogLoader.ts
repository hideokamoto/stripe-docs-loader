import {
  fetchStripeChangelog,
  fetchWithRetry,
  RequestPacer,
  type StripeChangelogEntry,
} from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
import { toMarkdownUrl } from './utils';
import {
  resolveLoaderOptions,
  type ResolvedLoaderOptions,
  type StripeLoaderOptions,
} from './options';

export interface StripeChangelogLoadOptions {
  /** Locale for the changelog and detail pages (e.g. `ja-JP`). Defaults to `en-US`. */
  locale?: string;
  /** Only entries whose version date is on or after this `YYYY-MM-DD` date. */
  since?: string;
  /** Only entries from these releases (e.g. `['Endive', 'Dahlia']`). */
  releases?: string[];
  /** Only breaking changes. */
  breakingOnly?: boolean;
  /** Maximum number of entries (newest first), applied after the other filters. */
  limit?: number;
  /**
   * Fetch each entry's detail page (Markdown) and use it as the page content.
   * One request per entry, sent one at a time with the configured delay.
   * Defaults to false (the content is the changelog row only).
   */
  includeDetails?: boolean;
}

function entryMetadata(entry: StripeChangelogEntry) {
  return {
    source: entry.link || 'https://docs.stripe.com/changelog',
    title: entry.title,
    version: entry.version,
    date: entry.date,
    release: entry.release,
    category: entry.category,
    affectedProducts: entry.affectedProducts,
    breaking: entry.isBreakingChange,
    changeType: entry.changeType,
  };
}

function entrySummary(entry: StripeChangelogEntry): string {
  const lines = [
    `# ${entry.title}`,
    '',
    `- Version: ${entry.version}`,
    entry.release ? `- Release: ${entry.release}` : undefined,
    entry.category ? `- Category: ${entry.category}` : undefined,
    `- Affected products: ${entry.affectedProducts.join(', ') || 'None'}`,
    `- Breaking change: ${entry.isBreakingChange ? 'Yes' : 'No'}`,
    entry.link ? `- Details: ${entry.link}` : undefined,
  ];
  return lines.filter((line): line is string => line !== undefined).join('\n');
}

/**
 * Document loader for the Stripe API changelog (docs.stripe.com/changelog).
 * Each changelog entry becomes one LangChain document.
 */
export class StripeChangelogDocumentLoader extends BaseDocumentLoader {
  private readonly options: ResolvedLoaderOptions;

  /**
   * @param options Loader options, or a boolean to enable debug logging
   */
  constructor(options?: boolean | StripeLoaderOptions) {
    super();
    this.options = resolveLoaderOptions(options);
  }

  /**
   * Fetches the changelog and returns the entries that match the filters (newest first).
   */
  async fetchEntries(options: StripeChangelogLoadOptions = {}): Promise<StripeChangelogEntry[]> {
    const locale = options.locale ?? 'en-US';
    this.options.logger.log(`Fetching Stripe changelog (${locale})`);
    const versions = await fetchStripeChangelog({
      locale,
      rateLimit: this.options.rateLimit,
      fetch: this.options.fetch,
      sleep: this.options.sleep,
    });

    const releases = options.releases?.map(r => r.toLowerCase());
    let entries = versions.flatMap(version => version.entries);
    if (options.since) {
      const since = options.since;
      entries = entries.filter(entry => entry.date !== '' && entry.date >= since);
    }
    if (releases) {
      entries = entries.filter(
        entry => entry.release !== undefined && releases.includes(entry.release.toLowerCase())
      );
    }
    if (options.breakingOnly) {
      entries = entries.filter(entry => entry.isBreakingChange);
    }
    if (options.limit !== undefined) {
      entries = entries.slice(0, Math.max(0, options.limit));
    }
    return entries;
  }

  private async fetchDetail(entry: StripeChangelogEntry, locale: string): Promise<string | null> {
    const { logger } = this.options;
    const url = toMarkdownUrl(entry.link, locale);
    try {
      logger.log(`Fetching ${url}`);
      const response = await fetchWithRetry(url, undefined, {
        rateLimit: this.options.rateLimit,
        fetch: this.options.fetch,
        sleep: this.options.sleep,
        onRetry: ({ attempt, waitMs, reason }) =>
          logger.warn(`Retrying ${url} (attempt ${attempt}, ${reason}) in ${waitMs}ms`),
      });
      if (response.status >= 400) {
        logger.warn(`Skipping details of ${entry.link} - HTTP status: ${response.status}`);
        return null;
      }
      return (await response.text()).trim();
    } catch (error) {
      logger.error(`Error fetching ${url}: ${error}`);
      return null;
    }
  }

  /**
   * @deprecated Use `this.load()` and `splitter.splitDocuments()` individually.
   * Kept for compatibility with LangChain's `index()` API, which only treats a
   * source as a document loader when it has both `load()` and `loadAndSplit()`.
   */
  async loadAndSplit(splitter?: BaseDocumentTransformer): Promise<Document[]> {
    if (splitter === undefined) {
      throw new Error('You must pass a text splitter to use this method.');
    }
    const docs = await this.load();
    return splitter.invoke(docs);
  }

  /**
   * Loads changelog entries as LangChain documents.
   * When `includeDetails` is true and a detail page cannot be fetched, the entry falls back
   * to the changelog row summary (and `metadata.detailsFetched` is false).
   */
  async load(options: StripeChangelogLoadOptions = {}): Promise<Document[]> {
    const locale = options.locale ?? 'en-US';
    const entries = await this.fetchEntries(options);

    if (!options.includeDetails) {
      return entries.map(
        entry => new Document({ pageContent: entrySummary(entry), metadata: entryMetadata(entry) })
      );
    }

    // The changelog request itself counts as the first request.
    const pacer = new RequestPacer(this.options.rateLimit, this.options.sleep);
    await pacer.wait();

    const documents: Document[] = [];
    for (const entry of entries) {
      let detail: string | null = null;
      if (entry.link) {
        await pacer.wait();
        detail = await this.fetchDetail(entry, locale);
      }
      documents.push(
        new Document({
          pageContent: detail ?? entrySummary(entry),
          metadata: { ...entryMetadata(entry), detailsFetched: detail !== null },
        })
      );
    }
    return documents;
  }
}
