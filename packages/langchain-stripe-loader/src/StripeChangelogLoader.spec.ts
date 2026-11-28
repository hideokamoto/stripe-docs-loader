import { describe, it, expect, vi } from 'vitest';
import { _isBaseDocumentLoader } from '@langchain/core/indexing';
import { StripeChangelogDocumentLoader } from './StripeChangelogLoader';

const changelog = `# Changelog

# Endive
## 2026-11-18.endive

### Payments

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds PayPay](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect, Payments | Non-breaking | api |
| [Removes a parameter](https://docs.stripe.com/changelog/endive/2026-11-18/remove.md) | Payments | Breaking | api |

# Dahlia
## 2026-03-25.dahlia

### Billing

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Changes invoices](https://docs.stripe.com/changelog/dahlia/2026-03-25/invoices.md) | Billing | Breaking | api |
| No detail page | Billing | Non-breaking | api |
`;

const noDelay = { requestDelayMs: 0, requestJitterMs: 0 };
const silentLogger = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });

function fakeFetch(detailStatus: Record<string, number> = {}) {
  return vi.fn(async (url: string) => {
    if (url.startsWith('https://docs.stripe.com/changelog.md')) return new Response(changelog);
    const path = new URL(url).pathname;
    const status = detailStatus[path] ?? 200;
    return new Response(status === 200 ? `# Detail of ${path}\n\nBody` : 'missing', { status });
  });
}

describe('StripeChangelogDocumentLoader', () => {
  it('エントリごとに 1 つの Document を返し、メタデータを付ける', async () => {
    const fetch = fakeFetch();
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const docs = await loader.load();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(docs).toHaveLength(4);
    expect(docs[0].metadata).toEqual({
      source: 'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md',
      title: 'Adds PayPay',
      version: '2026-11-18.endive',
      date: '2026-11-18',
      release: 'Endive',
      category: 'Payments',
      affectedProducts: ['Connect', 'Payments'],
      breaking: false,
      changeType: 'api',
    });
    expect(docs[0].pageContent).toContain('# Adds PayPay');
    expect(docs[0].pageContent).toContain('- Breaking change: No');
    expect(docs[3].metadata.source).toBe('https://docs.stripe.com/changelog');
  });

  it('since / releases / breakingOnly / limit で絞り込む', async () => {
    const loader = new StripeChangelogDocumentLoader({
      fetch: fakeFetch(),
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    expect((await loader.load({ since: '2026-11-01' })).map(d => d.metadata.title)).toEqual([
      'Adds PayPay',
      'Removes a parameter',
    ]);
    expect((await loader.load({ releases: ['dahlia'] })).map(d => d.metadata.title)).toEqual([
      'Changes invoices',
      'No detail page',
    ]);
    expect((await loader.load({ breakingOnly: true })).map(d => d.metadata.title)).toEqual([
      'Removes a parameter',
      'Changes invoices',
    ]);
    expect((await loader.load({ limit: 1 })).map(d => d.metadata.title)).toEqual(['Adds PayPay']);
  });

  it('includeDetails では詳細ページの Markdown を locale 付きで逐次取得する', async () => {
    const fetch = fakeFetch();
    const sleep = vi.fn().mockResolvedValue(undefined);
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      sleep,
      rateLimit: { requestDelayMs: 1000, requestJitterMs: 0 },
      logger: silentLogger(),
    });

    const docs = await loader.load({ includeDetails: true, locale: 'ja-JP', releases: ['Endive'] });

    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      'https://docs.stripe.com/changelog.md?locale=ja-JP',
      'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md?locale=ja-JP',
      'https://docs.stripe.com/changelog/endive/2026-11-18/remove.md?locale=ja-JP',
    ]);
    expect(sleep.mock.calls.map(call => call[0])).toEqual([1000, 1000]);
    expect(docs[0].pageContent).toBe('# Detail of /changelog/endive/2026-11-18/paypay.md\n\nBody');
    expect(docs[0].metadata.detailsFetched).toBe(true);
  });

  it('詳細ページが取れない・リンクが無いエントリは表の要約にフォールバックする', async () => {
    const logger = silentLogger();
    const fetch = fakeFetch({ '/changelog/dahlia/2026-03-25/invoices.md': 404 });
    const loader = new StripeChangelogDocumentLoader({ fetch, rateLimit: noDelay, logger });

    const docs = await loader.load({ includeDetails: true, releases: ['Dahlia'] });

    expect(docs.map(d => d.metadata.detailsFetched)).toEqual([false, false]);
    expect(docs[0].pageContent).toContain('# Changes invoices');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP status: 404'));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('changelog 本体の取得に失敗したら例外にする', async () => {
    const fetch = vi.fn(async () => new Response('missing', { status: 404 }));
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    await expect(loader.load()).rejects.toThrow('Failed to fetch Stripe changelog: 404');
  });

  it('LangChain の index() から document loader として扱われる', () => {
    expect(_isBaseDocumentLoader(new StripeChangelogDocumentLoader())).toBe(true);
  });
});
