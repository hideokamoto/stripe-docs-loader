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
 * Extracts article tags and their contents from an HTML string
 * @param {string} htmlString - The HTML string to extract from
 * @param {Logger} logger - Logger for diagnostic messages
 * @returns {string[]} Array of extracted article contents
 */
export function extractArticleFromHTML(htmlString: string, logger: Logger = defaultLogger) {
  try {
    // Return empty array if input is null or undefined
    if (!htmlString) {
      logger.log('Input HTML is null or undefined');
      return [];
    }

    const articles: string[] = [];

    // 1. First, look for article tags - changed to more specific regex
    // Create a function to process one article tag
    const processArticleTags = () => {
      // Modified to match only article tags
      const articleRegex = /<article(?:\s+[^>]*)?>(.*?)<\/article>/gis;
      let articleMatch;
      let foundArticles = false;

      while ((articleMatch = articleRegex.exec(htmlString)) !== null) {
        if (articleMatch[1]) {
          articles.push(articleMatch[1].trim());
          foundArticles = true;
        }
      }

      return foundArticles;
    };

    // 2. Function to find elements with main-content
    const processMainContent = () => {
      // Limited to specific tags and more specific pattern
      const mainContentRegex =
        /<(div|section|main|article)(?:\s+[^>]*?)id=["']main-content["'](?:[^>]*?)>(.*?)<\/\1>/is;
      const mainContentMatch = mainContentRegex.exec(htmlString);

      if (mainContentMatch && mainContentMatch[2]) {
        logger.log('Found element with main-content ID');

        // Look for div tags with Content-article class
        const contentArticleRegex =
          /<div(?:\s+[^>]*?)class=["'][^"']*Content-article[^"']*["'](?:[^>]*?)>(.*?)<\/div>/is;
        const contentArticleMatch = contentArticleRegex.exec(mainContentMatch[2]);

        if (contentArticleMatch && contentArticleMatch[1]) {
          logger.log('Found content with Content-article class');
          articles.push(contentArticleMatch[1].trim());
          return true;
        }

        // Look for div tags with Document class
        const documentRegex =
          /<div(?:\s+[^>]*?)class=["'][^"']*Document[^"']*["'](?:[^>]*?)>(.*?)<\/div>/is;
        const documentMatch = documentRegex.exec(mainContentMatch[2]);

        if (documentMatch && documentMatch[1]) {
          logger.log('Found content with Document class');
          articles.push(documentMatch[1].trim());
          return true;
        }

        // Use all content within main-content
        logger.log('Using all content within main-content');
        articles.push(mainContentMatch[2].trim());
        return true;
      }

      return false;
    };

    // 3. Function to find content in body tag
    const processBody = () => {
      // Look for body tag - specific pattern
      const bodyRegex = /<body(?:\s+[^>]*?)>(.*?)<\/body>/is;
      const bodyMatch = bodyRegex.exec(htmlString);

      if (bodyMatch && bodyMatch[1]) {
        // Look for div tags with Content-article class
        const contentArticleRegex =
          /<div(?:\s+[^>]*?)class=["'][^"']*Content-article[^"']*["'](?:[^>]*?)>(.*?)<\/div>/is;
        const contentArticleMatch = contentArticleRegex.exec(bodyMatch[1]);

        if (contentArticleMatch && contentArticleMatch[1]) {
          logger.log('Found content with Content-article class in body');
          articles.push(contentArticleMatch[1].trim());
          return true;
        }

        // Look for div tags with Document class
        const documentRegex =
          /<div(?:\s+[^>]*?)class=["'][^"']*Document[^"']*["'](?:[^>]*?)>(.*?)<\/div>/is;
        const documentMatch = documentRegex.exec(bodyMatch[1]);

        if (documentMatch && documentMatch[1]) {
          logger.log('Found content with Document class in body');
          articles.push(documentMatch[1].trim());
          return true;
        }
      }

      logger.log('No specific content container found');
      return false;
    };

    // Try processing in sequence
    if (!processArticleTags()) {
      logger.log('No article tags found, trying to find main-content');
      if (!processMainContent()) {
        logger.log('No main-content found, trying to find body content');
        processBody();
      }
    }

    return articles;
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
