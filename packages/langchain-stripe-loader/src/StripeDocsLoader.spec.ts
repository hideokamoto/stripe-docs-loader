import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StripeDocsDocumentLoader } from './StripeDocsLoader';

// モックの作成
vi.mock('stripe-loaders-core', async importOriginal => ({
  ...(await importOriginal<typeof import('stripe-loaders-core')>()),
  SitemapProcessor: vi.fn().mockImplementation(() => ({
    fetchAndProcessSitemap: vi
      .fn()
      .mockResolvedValue([
        'https://docs.stripe.com/connect/accounts',
        'https://docs.stripe.com/docs/connect',
        'https://docs.stripe.com/billing',
        'https://docs.stripe.com/get-started/account',
      ]),
  })),
}));

vi.mock('./utils', async importOriginal => ({
  ...(await importOriginal<typeof import('./utils')>()),
  extractArticleFromHTML: vi.fn().mockReturnValue(['<p>Test content</p>']),
}));

// fetchのモック
global.fetch = vi.fn().mockImplementation(url =>
  Promise.resolve({
    status: 200,
    text: () =>
      Promise.resolve(`
      <html>
        <head>
          <title>Test Page</title>
          <meta name="description" content="Test description">
        </head>
        <body>
          <article>Test content</article>
        </body>
      </html>
    `),
  })
);

describe('StripeDocsDocumentLoader', () => {
  let loader: StripeDocsDocumentLoader;

  beforeEach(() => {
    vi.clearAllMocks();
    loader = new StripeDocsDocumentLoader({ rateLimit: { requestDelayMs: 0, requestJitterMs: 0 } });
  });

  describe('load', () => {
    it.each([
      [{ resource: 'connect' }, ['https://docs.stripe.com/connect/accounts?locale=ja']],
      [
        { excludeResources: ['billing', 'get-started/account'] },
        [
          'https://docs.stripe.com/connect/accounts?locale=ja',
          'https://docs.stripe.com/docs/connect?locale=ja',
        ],
      ],
    ])('sitemap の URL を %o で絞り込んでから取得する', async (filters, requested) => {
      await loader.load({ locale: 'ja', ...filters });

      expect(vi.mocked(global.fetch).mock.calls.map(call => call[0])).toEqual(requested);
    });

    it('リソースとロケールを指定してドキュメントを読み込む', async () => {
      const documents = await loader.load({
        locale: 'ja',
        resource: 'connect',
      });

      // 結果の検証
      expect(documents.length).toBeGreaterThan(0);
      expect(documents[0].metadata.source).toBeDefined();
      expect(documents[0].metadata.title).toBe('Test Page');
      expect(documents[0].metadata.description).toBe('Test description');
    });

    it('URLを直接指定してドキュメントを読み込む', async () => {
      const documents = await loader.load({
        locale: 'ja',
        urls: ['https://docs.stripe.com/custom/url'],
      });

      // 結果の検証
      expect(documents.length).toBeGreaterThan(0);
      expect(documents[0].metadata.source).toBe('https://docs.stripe.com/custom/url');
    });
  });
});
