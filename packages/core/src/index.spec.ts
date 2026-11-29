import { afterEach, describe, it, expect, vi } from 'vitest';
import { SitemapProcessor } from './index';

describe('sitemap-utils', () => {
  describe('extractUrlsFromSitemap', () => {
    it('空のXMLからは空の配列を返す', () => {
      const emptyXml = '';
      expect(new SitemapProcessor().extractUrlsFromSitemap(emptyXml)).toEqual([]);
    });

    it('URLがないXMLからは空の配列を返す', () => {
      const xmlWithoutUrls = '<url></url>';
      expect(new SitemapProcessor().extractUrlsFromSitemap(xmlWithoutUrls)).toEqual([]);
    });

    it('正しいXMLから適切にURLを抽出する', () => {
      const xml = `
        <urlset>
          <url>
            <loc>https://docs.stripe.com/page1</loc>
          </url>
          <url>
            <loc>https://docs.stripe.com/page2</loc>
          </url>
          <url>
            <loc>https://docs.stripe.com/page3</loc>
          </url>
        </urlset>
      `;

      const expected = [
        'https://docs.stripe.com/page1',
        'https://docs.stripe.com/page2',
        'https://docs.stripe.com/page3',
      ];

      expect(new SitemapProcessor().extractUrlsFromSitemap(xml)).toEqual(expected);
    });
  });

  describe('findNewUrls', () => {
    it('現在のURLリストが空の場合は空の配列を返す', () => {
      const currentUrls: string[] = [];
      const previousUrls = ['https://docs.stripe.com/page1'];

      expect(new SitemapProcessor().findNewUrls(currentUrls, previousUrls)).toEqual([]);
    });

    it('以前のURLリストが空の場合は現在のURLリスト全てを返す', () => {
      const currentUrls = ['https://docs.stripe.com/page1', 'https://docs.stripe.com/page2'];
      const previousUrls: string[] = [];

      expect(new SitemapProcessor().findNewUrls(currentUrls, previousUrls)).toEqual(currentUrls);
    });

    it('新しく追加されたURLのみを返す', () => {
      const currentUrls = [
        'https://docs.stripe.com/page1',
        'https://docs.stripe.com/page2',
        'https://docs.stripe.com/page3',
        'https://docs.stripe.com/page4',
      ];

      const previousUrls = ['https://docs.stripe.com/page1', 'https://docs.stripe.com/page2'];

      const expected = ['https://docs.stripe.com/page3', 'https://docs.stripe.com/page4'];

      expect(new SitemapProcessor().findNewUrls(currentUrls, previousUrls)).toEqual(expected);
    });
  });
});

describe('baseUrl の扱い', () => {
  it('baseUrl の . を任意の 1 文字として扱わない', () => {
    const xml = `
      <url><loc>https://docs.stripe.com/page1</loc></url>
      <url><loc>https://docsXstripeYcom/page2</loc></url>
    `;
    expect(new SitemapProcessor().extractUrlsFromSitemap(xml)).toEqual([
      'https://docs.stripe.com/page1',
    ]);
  });

  it('正規表現の特殊文字を含む baseUrl でも例外にならない', () => {
    const xml = '<url><loc>https://stripe.com/(test)/a</loc></url>';
    expect(
      new SitemapProcessor().extractUrlsFromSitemap(xml, 'https://stripe.com/(test)/')
    ).toEqual(['https://stripe.com/(test)/a']);
  });
});

describe('fetchAndProcessSitemapIndex', () => {
  const indexXml = `<?xml version="1.0"?>
    <sitemapindex>
      <sitemap><loc>https://stripe.com/sitemap/partition-0.xml</loc></sitemap>
      <sitemap><loc>https://stripe.com/sitemap/partition-1.xml</loc></sitemap>
    </sitemapindex>`;

  function sitemap(urls: string[]) {
    return `<urlset>${urls.map(u => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
  }

  it('全パーティションの URL を返し、リクエストの間で待つ', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('sitemap.xml')) return new Response(indexXml);
      if (url.endsWith('partition-0.xml'))
        return new Response(sitemap(['https://stripe.com/a', 'https://stripe.com/b']));
      return new Response(sitemap(['https://stripe.com/c']));
    });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const processor = new SitemapProcessor({
      fetch,
      sleep,
      rateLimit: { requestDelayMs: 1000, requestJitterMs: 0 },
    });

    const urls = await processor.fetchAndProcessSitemapIndex(
      'https://stripe.com/sitemap/sitemap.xml',
      'https://stripe.com/'
    );

    expect(urls).toEqual(['https://stripe.com/a', 'https://stripe.com/b', 'https://stripe.com/c']);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(call => call[0])).toEqual([1000, 1000]);
  });

  it('5xx をリトライしたうえで失敗が続けば例外にする', async () => {
    const fetch = vi.fn(async () => new Response('error', { status: 503 }));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const processor = new SitemapProcessor({
      fetch,
      sleep,
      logger,
      rateLimit: { maxRetries: 2, requestJitterMs: 0 },
    });

    await expect(
      processor.fetchAndProcessSitemap('https://docs.stripe.com/sitemap.xml')
    ).rejects.toThrow('Failed to fetch sitemap: 503');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe('ログの出し先', () => {
  const emptyIndex = '<?xml version="1.0"?><sitemapindex></sitemapindex>';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('不正な URL は logger.warn に、不正な入力は logger.error に送る', () => {
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const processor = new SitemapProcessor({ logger });

    expect(
      processor.extractSitemapUrlsFromIndex(
        '<?xml version="1.0"?><sitemapindex><loc>not a url</loc><loc>https://stripe.com/a.xml</loc></sitemapindex>'
      )
    ).toEqual(['https://stripe.com/a.xml']);
    expect(processor.extractSitemapUrlsFromIndex('')).toEqual([]);

    expect(logger.warn.mock.calls).toEqual([['Skipped invalid URL format: not a url']]);
    expect(logger.error.mock.calls).toEqual([['Invalid input: content must be a string']]);
  });

  it('logger.warn が例外を投げても空配列を返し、logger.error に記録する', () => {
    const logger = {
      log: vi.fn(),
      warn: vi.fn(() => {
        throw new Error('warn failed');
      }),
      error: vi.fn(),
    };

    expect(new SitemapProcessor({ logger }).extractSitemapUrlsFromIndex(emptyIndex)).toEqual([]);
    expect(logger.error.mock.calls).toEqual([
      ['Error extracting URLs from sitemap index: Error: warn failed'],
    ]);
  });

  it.each([
    {
      debug: true,
      logs: [
        ['Fetching sitemap index: https://stripe.com/sitemap/sitemap.xml'],
        ['Number of sitemap partitions: 0'],
      ],
    },
    { debug: false, logs: [] },
  ])('logger を渡さないとき、debug=$debug に従って console.log に出す', async ({ debug, logs }) => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetch = vi.fn(async () => new Response(emptyIndex));

    await new SitemapProcessor({ debug, fetch }).fetchAndProcessSitemapIndex(
      'https://stripe.com/sitemap/sitemap.xml'
    );

    expect(consoleLog.mock.calls).toEqual(logs);
  });
});
