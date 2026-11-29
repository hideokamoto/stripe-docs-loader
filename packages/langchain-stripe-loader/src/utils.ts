import { ConsoleLogger, type Logger } from 'stripe-loaders-core';

const defaultLogger: Logger = new ConsoleLogger(false);

/**
 * Extracts the body tag and its contents from an HTML string
 * @param {string} htmlString - The HTML string to extract from
 * @param {Logger} logger - Logger for diagnostic messages
 * @returns {string[]} Array of extracted body contents
 */
export function extractBodyFromHTML(htmlString: string, logger: Logger = defaultLogger) {
  try {
    if (!htmlString) {
      logger.log('Input HTML is null or undefined');
      return [];
    }

    // Use safe regular expression to extract body tags
    // Use non-greedy matching and consider nested tags
    const bodyRegex = /<body[^>]*>([\s\S]*?)<\/body>/gi;
    const matches = [];
    let match;

    while ((match = bodyRegex.exec(htmlString)) !== null) {
      if (match[1]) {
        matches.push(match[1].trim());
      }
    }

    if (matches.length === 0) {
      logger.log('No body tags found');
      return [];
    }

    return matches;
  } catch (error) {
    logger.error(`An error occurred: ${error}`);
    return [];
  }
}

/**
 * Returns the content of the first div whose class contains Content-article, else Document.
 */
function findContentDiv(html: string): { className: string; content: string } | undefined {
  for (const className of ['Content-article', 'Document']) {
    const match = new RegExp(
      String.raw`<div(?:\s+[^>]*?)class=["'][^"']*${className}[^"']*["'](?:[^>]*?)>(.*?)<\/div>`,
      'is'
    ).exec(html);
    if (match?.[1]) {
      return { className, content: match[1].trim() };
    }
  }
  return undefined;
}

/**
 * Ways to find the article of a page, tried in order. The first one that finds content wins,
 * and `miss` is logged for each one that finds nothing.
 */
const ARTICLE_STRATEGIES: { find: (html: string, logger: Logger) => string[]; miss: string }[] = [
  {
    // Every <article> element
    find: html => {
      const articleRegex = /<article(?:\s+[^>]*)?>(.*?)<\/article>/gis;
      const articles: string[] = [];
      let match;
      while ((match = articleRegex.exec(html)) !== null) {
        if (match[1]) {
          articles.push(match[1].trim());
        }
      }
      return articles;
    },
    miss: 'No article tags found, trying to find main-content',
  },
  {
    // The first div, section, main or article with id="main-content"
    find: (html, logger) => {
      const mainContentRegex =
        /<(div|section|main|article)(?:\s+[^>]*?)id=["']main-content["'](?:[^>]*?)>(.*?)<\/\1>/is;
      const match = mainContentRegex.exec(html);
      if (!match?.[2]) {
        return [];
      }
      logger.log('Found element with main-content ID');
      const div = findContentDiv(match[2]);
      if (div) {
        logger.log(`Found content with ${div.className} class`);
        return [div.content];
      }
      logger.log('Using all content within main-content');
      return [match[2].trim()];
    },
    miss: 'No main-content found, trying to find body content',
  },
  {
    // A Content-article or Document div inside <body>
    find: (html, logger) => {
      const body = /<body(?:\s+[^>]*?)>(.*?)<\/body>/is.exec(html)?.[1];
      const div = body ? findContentDiv(body) : undefined;
      if (!div) {
        return [];
      }
      logger.log(`Found content with ${div.className} class in body`);
      return [div.content];
    },
    miss: 'No specific content container found',
  },
];

/**
 * Extracts article tags and their contents from an HTML string
 * @param {string} htmlString - The HTML string to extract from
 * @param {Logger} logger - Logger for diagnostic messages
 * @returns {string[]} Array of extracted article contents
 */
export function extractArticleFromHTML(htmlString: string, logger: Logger = defaultLogger) {
  try {
    if (!htmlString) {
      logger.log('Input HTML is null or undefined');
      return [];
    }

    for (const { find, miss } of ARTICLE_STRATEGIES) {
      const articles = find(htmlString, logger);
      if (articles.length > 0) {
        return articles;
      }
      logger.log(miss);
    }
    return [];
  } catch (error) {
    logger.error(`Error extracting article from HTML: ${error}`);
    return [];
  }
}

/**
 * Builds the URL of the Markdown version of a docs.stripe.com page
 * (e.g. `https://docs.stripe.com/payments/checkout` -> `https://docs.stripe.com/payments/checkout.md?locale=ja-JP`).
 * @param {string} pageUrl - The page URL from the sitemap
 * @param {string} locale - Locale for the content
 * @returns {string} The Markdown URL
 */
export function toMarkdownUrl(pageUrl: string, locale: string): string {
  const url = new URL(pageUrl);
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('.md') ? path : `${path || ''}.md`;
  url.hash = '';
  url.searchParams.set('locale', locale);
  return url.toString();
}

/**
 * Reads the title (`<title>`) and description (`<meta name="description">`) of an HTML page.
 * @param {string} html - The HTML page
 * @returns {{ title: string; description: string }} Title and description
 */
export function parseHtmlDocument(html: string): { title: string; description: string } {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/);
  const descMatch = html.match(/<meta[^>]*name="description"[^>]*content="([^"]+)"[^>]*>/);
  return {
    title: titleMatch ? titleMatch[1].trim() : 'Unknown',
    description: descMatch ? descMatch[1].trim() : 'No description',
  };
}

/**
 * Extracts the title (first level-1 heading) and description (first paragraph after it)
 * from a Markdown document.
 * @param {string} markdown - The Markdown content
 * @returns {{ title: string; description: string }} Title and description
 */
export function parseMarkdownDocument(markdown: string): { title: string; description: string } {
  const lines = (markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let title = 'Unknown';
  let description = 'No description';
  let index = lines.findIndex(line => /^#\s+\S/.test(line));

  if (index === -1) {
    return { title, description };
  }
  title = lines[index].replace(/^#\s+/, '').trim();

  const paragraph: string[] = [];
  for (index += 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (line === '') {
      if (paragraph.length > 0) break;
      continue;
    }
    if (/^(#|```|[-*+]\s|\d+\.\s|>|\||<)/.test(line)) {
      if (paragraph.length > 0) break;
      continue;
    }
    paragraph.push(line);
  }
  if (paragraph.length > 0) {
    description = paragraph.join(' ');
  }
  return { title, description };
}
