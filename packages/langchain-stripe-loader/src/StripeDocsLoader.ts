import { SitemapProcessor } from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
import { NodeHtmlMarkdown } from 'node-html-markdown';
import { fetchPages } from './fetch-pages';
import {
  extractArticleFromHTML,
  parseHtmlDocument,
  parseMarkdownDocument,
  toMarkdownUrl,
} from './utils';
import { filterUrls } from './url-filter';
import {
  resolveLoaderOptions,
  type ResolvedLoaderOptions,
  type StripeLoaderOptions,
} from './options';

/**
 * How page content is fetched from docs.stripe.com.
 * - `html`: fetch the HTML page and convert the extracted article to Markdown (default).
 * - `markdown`: fetch the Markdown version that docs.stripe.com serves at `<page>.md`.
 */
export type StripeDocsContentFormat = 'html' | 'markdown';

export interface StripeDocsLoaderOptions extends StripeLoaderOptions {
  /** Default content format for `load()`. Defaults to `html`. */
  format?: StripeDocsContentFormat;
}

export interface StripeDocsLoadOptions {
  /** Locale for the content. Defaults to `en-US`. */
  locale?: string;
  /** Load only these URLs instead of the sitemap. */
  urls?: string[];
  /** Resource path to include (e.g. `connect`). */
  resource?: string;
  /** Resource paths to exclude. */
  excludeResources?: string[];
  /** Content format. Overrides the constructor option. */
  format?: StripeDocsContentFormat;
}

/**
 * Document loader for Stripe Docs website content
 * Extracts content from docs.stripe.com pages and converts it to LangChain documents
 */
export class StripeDocsDocumentLoader extends BaseDocumentLoader {
  private readonly options: ResolvedLoaderOptions;
  private readonly format: StripeDocsContentFormat;

  /**
   * @param options Loader options, or a boolean to enable debug logging (legacy signature)
   */
  constructor(options?: boolean | StripeDocsLoaderOptions) {
    super();
    this.options = resolveLoaderOptions(options);
    this.format = (typeof options === 'object' && options.format) || 'html';
  }

  /**
   * Fetches URLs from the Stripe Docs sitemap
   * @returns {Promise<string[]>} Array of URLs from the sitemap
   */
  protected async fetchURLsFromSitemap() {
    return new SitemapProcessor(this.options).fetchAndProcessSitemap(
      'https://docs.stripe.com/sitemap.xml'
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
   * Loads documents from Stripe Docs
   * @returns {Promise<Document[]>} Array of LangChain documents
   */
  async load(options?: StripeDocsLoadOptions): Promise<Document[]> {
    const { urls, resource, excludeResources } = options ?? {};
    const locale = options?.locale ?? 'en-US';
    const format = options?.format ?? this.format;
    const documentUrls =
      urls || filterUrls(await this.fetchURLsFromSitemap(), resource, excludeResources);

    if (format === 'markdown') {
      return fetchPages(
        documentUrls,
        docsUrl => toMarkdownUrl(docsUrl, locale),
        (markdown, source) => [
          new Document({
            pageContent: markdown.trim(),
            metadata: { source, ...parseMarkdownDocument(markdown) },
          }),
        ],
        this.options,
        { precededByRequest: !urls }
      );
    }

    const articles = await fetchPages(
      documentUrls,
      docsUrl => `${docsUrl}?locale=${locale}`,
      (html, source) => {
        const { title, description } = parseHtmlDocument(html);
        return extractArticleFromHTML(html, this.options.logger).map(content => ({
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
