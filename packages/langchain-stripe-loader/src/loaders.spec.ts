import { describe, it, expect, vi } from 'vitest';
import type { Logger } from 'stripe-loaders-core';
import { StripeComDocumentLoader } from './StripeComLoader';
import { StripeDocsDocumentLoader } from './StripeDocsLoader';
import { parseMarkdownDocument, toMarkdownUrl } from './utils';

const noDelay = { requestDelayMs: 0, requestJitterMs: 0 };

function html(title: string, body: string) {
  return `<html><head><title>${title}</title><meta name="description" content="${title} description"></head><body>${body}</body></html>`;
}

function silentLogger(): Logger & { log: any; warn: any; error: any } {
  return { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe('StripeComDocumentLoader', () => {
  const indexXml = `<?xml version="1.0"?><sitemapindex>
    <sitemap><loc>https://stripe.com/sitemap/partition-0.xml</loc></sitemap>
  </sitemapindex>`;
  const pages = ['https://stripe.com/a', 'https://stripe.com/b', 'https://stripe.com/c'];
  const sitemapXml = `<urlset>${pages.map(u => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;

  it('sitemap の全 URL を読み込む（先頭 2 件に切り詰めない）', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/sitemap/sitemap.xml')) return new Response(indexXml);
      if (url.endsWith('partition-0.xml')) return new Response(sitemapXml);
      const path = new URL(url).pathname;
      return new Response(html(path, `<h1>Page ${path}</h1>`));
    });
    const loader = new StripeComDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const docs = await loader.load();

    expect(docs.map(d => d.metadata.source)).toEqual(pages);
  });

  it('400 以上のページはスキップする', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.startsWith('https://stripe.com/missing')
        ? new Response(html('Not Found', '<h1>404</h1>'), { status: 404 })
        : new Response(html('OK', '<h1>Hello</h1>'))
    );
    const logger = silentLogger();
    const loader = new StripeComDocumentLoader({ fetch, rateLimit: noDelay, logger });

    const docs = await loader.load({
      urls: ['https://stripe.com/ok', 'https://stripe.com/missing'],
    });

    expect(docs.map(d => d.metadata.source)).toEqual(['https://stripe.com/ok']);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP status: 404'));
  });

  it('取得に失敗したページはスキップして続ける', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValue(new Response(html('OK', '<h1>Hello</h1>')));
    const logger = silentLogger();
    const loader = new StripeComDocumentLoader({
      fetch,
      rateLimit: { ...noDelay, maxRetries: 0 },
      logger,
    });

    const docs = await loader.load({ urls: ['https://stripe.com/x', 'https://stripe.com/y'] });

    expect(docs.map(d => d.metadata.source)).toEqual(['https://stripe.com/y']);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('network down'));
  });
});

describe('StripeDocsDocumentLoader format', () => {
  const markdown = `# 決済画面の構築

Checkout Sessions API を使用し、決済画面を作成します。

## ウェブサイトで決済を受け付ける

本文
`;

  it('format: markdown では <page>.md を取得し、そのまま pageContent にする', async () => {
    const fetch = vi.fn(async () => new Response(markdown));
    const loader = new StripeDocsDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const docs = await loader.load({
      urls: ['https://docs.stripe.com/payments/checkout'],
      locale: 'ja-JP',
      format: 'markdown',
    });

    expect(fetch).toHaveBeenCalledWith(
      'https://docs.stripe.com/payments/checkout.md?locale=ja-JP',
      undefined
    );
    expect(docs).toHaveLength(1);
    expect(docs[0].pageContent).toBe(markdown.trim());
    expect(docs[0].metadata).toEqual({
      source: 'https://docs.stripe.com/payments/checkout',
      title: '決済画面の構築',
      description: 'Checkout Sessions API を使用し、決済画面を作成します。',
    });
  });

  it('コンストラクタの format が既定値になり、load の format で上書きできる', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.includes('.md')
        ? new Response(markdown)
        : new Response(html('HTML Page', '<article><p>HTML body</p></article>'))
    );
    const loader = new StripeDocsDocumentLoader({
      fetch,
      format: 'markdown',
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const md = await loader.load({ urls: ['https://docs.stripe.com/a'] });
    const fromHtml = await loader.load({ urls: ['https://docs.stripe.com/a'], format: 'html' });

    expect(md[0].metadata.title).toBe('決済画面の構築');
    expect(fromHtml[0].metadata.title).toBe('HTML Page');
    expect(fromHtml[0].pageContent).toContain('HTML body');
  });

  it('format を指定しなければ従来どおり HTML を取得する', async () => {
    const fetch = vi.fn(
      async () => new Response(html('HTML Page', '<article><p>HTML body</p></article>'))
    );
    const loader = new StripeDocsDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    await loader.load({ urls: ['https://docs.stripe.com/a'] });

    expect(fetch).toHaveBeenCalledWith('https://docs.stripe.com/a?locale=en-US', undefined);
  });

  it('ページの間で requestDelayMs だけ待つ', async () => {
    const fetch = vi.fn(async () => new Response(markdown));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const loader = new StripeDocsDocumentLoader({
      fetch,
      sleep,
      rateLimit: { requestDelayMs: 1000, requestJitterMs: 0 },
      logger: silentLogger(),
    });

    await loader.load({
      urls: ['https://docs.stripe.com/a', 'https://docs.stripe.com/b', 'https://docs.stripe.com/c'],
      format: 'markdown',
    });

    expect(sleep.mock.calls.map(call => call[0])).toEqual([1000, 1000]);
  });
});

describe('logger', () => {
  it('注入した logger にログが出て、console には出ない', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const logger = silentLogger();
    const fetch = vi.fn(async () => new Response(html('OK', '<article>x</article>')));
    const loader = new StripeDocsDocumentLoader({ fetch, rateLimit: noDelay, logger });

    await loader.load({ urls: ['https://docs.stripe.com/a'] });

    expect(logger.log).toHaveBeenCalledWith('Fetching https://docs.stripe.com/a?locale=en-US');
    expect(consoleLog).not.toHaveBeenCalled();
    consoleLog.mockRestore();
  });

  it('既定の logger は console.log を使い、debug が true のときだけ出す', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetch = vi.fn(async () => new Response(html('OK', '<article>x</article>')));

    await new StripeDocsDocumentLoader({ fetch, rateLimit: noDelay }).load({
      urls: ['https://docs.stripe.com/a'],
    });
    expect(consoleLog).not.toHaveBeenCalled();

    await new StripeDocsDocumentLoader({ fetch, rateLimit: noDelay, debug: true }).load({
      urls: ['https://docs.stripe.com/a'],
    });
    expect(consoleLog).toHaveBeenCalledWith('Fetching https://docs.stripe.com/a?locale=en-US');
    consoleLog.mockRestore();
  });

  it('従来の boolean 引数（debug）も受け付ける', () => {
    expect(() => new StripeDocsDocumentLoader(true)).not.toThrow();
    expect(() => new StripeComDocumentLoader(false)).not.toThrow();
  });
});

describe('toMarkdownUrl', () => {
  it('パスの末尾に .md を付け、locale を設定する', () => {
    expect(toMarkdownUrl('https://docs.stripe.com/payments/checkout', 'ja-JP')).toBe(
      'https://docs.stripe.com/payments/checkout.md?locale=ja-JP'
    );
  });

  it('末尾のスラッシュ・既存のクエリ・フラグメントを扱う', () => {
    expect(toMarkdownUrl('https://docs.stripe.com/payments/?foo=1#x', 'en-US')).toBe(
      'https://docs.stripe.com/payments.md?foo=1&locale=en-US'
    );
  });

  it('すでに .md の URL には二重に付けない', () => {
    expect(toMarkdownUrl('https://docs.stripe.com/a.md', 'en-US')).toBe(
      'https://docs.stripe.com/a.md?locale=en-US'
    );
  });
});

describe('parseMarkdownDocument', () => {
  it('最初の H1 をタイトル、その後の最初の段落を説明にする', () => {
    expect(parseMarkdownDocument('# Title\n\nFirst line\ncontinues.\n\nSecond paragraph')).toEqual({
      title: 'Title',
      description: 'First line continues.',
    });
  });

  it('見出しやリストを説明として扱わない', () => {
    expect(parseMarkdownDocument('# Title\n\n## Section\n\n- item\n\nReal paragraph')).toEqual({
      title: 'Title',
      description: 'Real paragraph',
    });
  });

  it('H1 が無い・空文字列のときは既定値を返す', () => {
    expect(parseMarkdownDocument('no heading here')).toEqual({
      title: 'Unknown',
      description: 'No description',
    });
    expect(parseMarkdownDocument('')).toEqual({ title: 'Unknown', description: 'No description' });
  });
});
