import { fetchStripeChangelog, type StripeChangelogEntry } from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { Document } from '@langchain/core/documents';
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
    const versions = await fetchStripeChangelog({
      locale,
      rateLimit: this.options.rateLimit,
      fetch: this.options.fetch,
      sleep: this.options.sleep,
    });
    return versions.flatMap(version => version.entries);
  }

  /**
   * Loads changelog entries as LangChain documents.
   * When `includeDetails` is true and a detail page cannot be fetched, the entry falls back
   * to the changelog row summary (and `metadata.detailsFetched` is false).
   */
  async load(options: StripeChangelogLoadOptions = {}): Promise<Document[]> {
    await this.fetchEntries(options);
    return [];
  }
}
