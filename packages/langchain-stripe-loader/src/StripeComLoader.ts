import { SitemapProcessor, fetchWithRetry, RequestPacer } from 'stripe-loaders-core';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
import { NodeHtmlMarkdown } from 'node-html-markdown';
import { extractBodyFromHTML } from './utils';
import {
  resolveLoaderOptions,
  type ResolvedLoaderOptions,
  type StripeLoaderOptions,
} from './options';

/**
 * Interface representing a Stripe documentation article
 */
type StripeDocsArticle = {
  url: string;
  content: string;
  title: string;
  description: string;
};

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
    return new SitemapProcessor({
      debug: this.options.debug,
      logger: this.options.logger,
      rateLimit: this.options.rateLimit,
      fetch: this.options.fetch,
      sleep: this.options.sleep,
    }).fetchAndProcessSitemapIndex(
      'https://stripe.com/sitemap/sitemap.xml',
      ['https://stripe.com/', resource].filter(Boolean).join('')
    );
  }

  /**
   * Fetches article content from a list of URLs
   * @param {string[]} urls Array of URLs to fetch content from
   * @param {string} locale Locale for the content
   * @returns {Promise<StripeDocsArticle[]>} Array of article objects
   */
  private async fetchArticlesFromURLs(
    urls: string[],
    locale: string
  ): Promise<StripeDocsArticle[]> {
    const { logger } = this.options;
    const pacer = new RequestPacer(this.options.rateLimit, this.options.sleep);
    const articles: StripeDocsArticle[] = [];

    for (const pageUrl of urls) {
      const requestUrl = `${pageUrl}?locale=${locale}`;
      try {
        await pacer.wait();
        logger.log(`Fetching ${requestUrl}`);
        const response = await fetchWithRetry(requestUrl, undefined, {
          rateLimit: this.options.rateLimit,
          fetch: this.options.fetch,
          sleep: this.options.sleep,
          onRetry: ({ attempt, waitMs, reason }) =>
            logger.warn(`Retrying ${requestUrl} (attempt ${attempt}, ${reason}) in ${waitMs}ms`),
        });

        // Skip if HTTP status code is 400 or higher
        if (response.status >= 400) {
          logger.warn(`Skipping ${pageUrl} - HTTP status: ${response.status}`);
          continue;
        }

        const html = await response.text();
        const rawArticles = extractBodyFromHTML(html, logger);
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/);
        const descMatch = html.match(/<meta[^>]*name="description"[^>]*content="([^"]+)"[^>]*>/);

        const title = titleMatch ? titleMatch[1].trim() : 'Unknown';
        const description = descMatch ? descMatch[1].trim() : 'No description';
        articles.push(
          ...rawArticles.map(content => ({ url: pageUrl, content, title, description }))
        );
      } catch (error) {
        logger.error(`Error fetching ${pageUrl}: ${error}`);
        continue;
      }
    }
    return articles;
  }

  /**
   * Fetches articles from the sitemap
   * @param {string} resource Optional resource path to filter URLs
   * @param {string} locale Locale for the content
   * @returns {Promise<StripeDocsArticle[]>} Array of article objects
   */
  private async fetchArticlesFromSitemap(
    resource: string | undefined,
    locale: string
  ): Promise<StripeDocsArticle[]> {
    const documentUrls = await this.fetchURLsFromSitemap(resource);
    return this.fetchArticlesFromURLs(documentUrls, locale);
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
    const articles = urls
      ? await this.fetchArticlesFromURLs(urls, locale)
      : await this.fetchArticlesFromSitemap(resource, locale);

    // Use NodeHtmlMarkdown to convert HTML to Markdown
    const nhm = new NodeHtmlMarkdown();

    return articles.map(
      article =>
        new Document({
          pageContent: nhm.translate(article.content),
          metadata: {
            source: article.url,
            title: article.title,
            description: article.description,
          },
        })
    );
  }
}
