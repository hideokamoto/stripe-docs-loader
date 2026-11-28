import { type StripeChangelogEntry } from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { Document } from '@langchain/core/documents';
import { type StripeLoaderOptions } from './options';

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
  /**
   * @param options Loader options, or a boolean to enable debug logging
   */
  constructor(options?: boolean | StripeLoaderOptions) {
    super();
  }

  /**
   * Fetches the changelog and returns the entries that match the filters (newest first).
   */
  async fetchEntries(options: StripeChangelogLoadOptions = {}): Promise<StripeChangelogEntry[]> {
    throw new Error('not implemented');
  }

  /**
   * Loads changelog entries as LangChain documents.
   * When `includeDetails` is true and a detail page cannot be fetched, the entry falls back
   * to the changelog row summary (and `metadata.detailsFetched` is false).
   */
  async load(options: StripeChangelogLoadOptions = {}): Promise<Document[]> {
    throw new Error('not implemented');
  }
}
