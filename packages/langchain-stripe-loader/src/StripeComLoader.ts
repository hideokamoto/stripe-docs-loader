import { SitemapProcessor } from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
import { NodeHtmlMarkdown } from 'node-html-markdown';
import { fetchPages } from './fetch-pages';
import { extractBodyFromHTML, parseHtmlDocument } from './utils';
import {
  resolveLoaderOptions,
  type ResolvedLoaderOptions,
  type StripeLoaderOptions,
} from './options';

/**
 * Document loader for Stripe.com website content
 * Extracts content from Stripe.com pages and converts it to LangChain documents
 */
export class StripeComDocumentLoader extends BaseDocumentLoader {
  private readonly options: ResolvedLoaderOptions;

  /**
   * @param options Loader options, or a boolean to enable debug logging (legacy signature)
   */
  constructor(options?: boolean | StripeLoaderOptions) {
    super();
    this.options = resolveLoaderOptions(options);
  }

  /**
   * Fetches URLs from the Stripe.com sitemap
   * @param {string} resource Optional resource path to filter URLs
   * @returns {Promise<string[]>} Array of URLs from the sitemap
   */
  protected async fetchURLsFromSitemap(resource?: string) {
    return new SitemapProcessor(this.options).fetchAndProcessSitemapIndex(
      'https://stripe.com/sitemap/sitemap.xml',
      ['https://stripe.com/', resource].filter(Boolean).join('')
    );
  }

  /**
   * @deprecated Use `this.load()` and `splitter.splitDocuments()` individually.
   * Loads the documents and splits them using the given document transformer.
   * Kept for compatibility with LangChain's `index()` API, which only treats a
   * source as a document loader when it has both `load()` and `loadAndSplit()`.
   * `@langchain/core` 1.x no longer provides this method on BaseDocumentLoader.
   * @param splitter The document transformer (e.g. a text splitter) to apply
   * @returns {Promise<Document[]>} The loaded and split documents
   */
  async loadAndSplit(splitter?: BaseDocumentTransformer): Promise<Document[]> {
    if (splitter === undefined) {
      throw new Error('You must pass a text splitter to use this method.');
    }
    const docs = await this.load();
    return splitter.invoke(docs);
  }

  /**
   * Loads documents from Stripe.com
   * @param {Object} options Loading options
   * @param {string} options.resource Optional resource path to filter URLs
   * @param {string} options.locale Optional locale for the content (defaults to 'en-US')
   * @param {string[]} options.urls Optional list of specific URLs to load
   * @returns {Promise<Document[]>} Array of LangChain documents
   */
  async load(options?: {
    resource?: string;
    locale?: string;
    urls?: string[];
  }): Promise<Document[]> {
    const { resource, urls } = options ?? {};
    const locale = options?.locale ?? 'en-US';
    const pageUrls = urls || (await this.fetchURLsFromSitemap(resource));
    const articles = await fetchPages(
      pageUrls,
      pageUrl => `${pageUrl}?locale=${locale}`,
      (html, source) => {
        const { title, description } = parseHtmlDocument(html);
        return extractBodyFromHTML(html, this.options.logger).map(content => ({
          content,
          metadata: { source, title, description },
        }));
      },
      this.options,
      { precededByRequest: !urls }
    );
    const nhm = new NodeHtmlMarkdown();
    return articles.map(
      ({ content, metadata }) => new Document({ pageContent: nhm.translate(content), metadata })
    );
  }
}
