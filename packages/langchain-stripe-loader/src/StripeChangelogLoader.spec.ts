import { describe, it, expect, vi } from 'vitest';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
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
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith('https://docs.stripe.com/changelog.md')) return new Response(changelog);
    const path = new URL(url).pathname;
    const status = detailStatus[path] ?? 200;
    return new Response(status === 200 ? `# Detail of ${path}\n\nBody\n` : 'missing', { status });
  });
}

describe('StripeChangelogDocumentLoader', () => {
  it('fetchEntries はすべてのバージョンのエントリを changelog の順に返す', async () => {
    const loader = new StripeChangelogDocumentLoader({
      fetch: fakeFetch(),
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const entries = await loader.fetchEntries();

    expect(entries.map(entry => [entry.version, entry.title])).toEqual([
      ['2026-11-18.endive', 'Adds PayPay'],
      ['2026-11-18.endive', 'Removes a parameter'],
      ['2026-03-25.dahlia', 'Changes invoices'],
      ['2026-03-25.dahlia', 'No detail page'],
    ]);
  });

  it('既定では en-US の changelog を、locale を指定するとその言語の changelog を取得する', async () => {
    const fetch = fakeFetch();
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    await loader.fetchEntries();
    await loader.fetchEntries({ locale: 'ja-JP' });

    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      'https://docs.stripe.com/changelog.md?locale=en-US',
      'https://docs.stripe.com/changelog.md?locale=ja-JP',
    ]);
  });

  it('changelog の再試行にもローダーの rateLimit と sleep を使う', async () => {
    const responses = [new Response('busy', { status: 503 }), new Response(changelog)];
    const fetch = vi.fn(async (_url: string) => responses.shift()!);
    const sleep = vi.fn(async (_ms: number) => {});
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      sleep,
      rateLimit: { ...noDelay, maxRetries: 1, backoffBaseMs: 10 },
      logger: silentLogger(),
    });

    const entries = await loader.fetchEntries();

    expect(entries).toHaveLength(4);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep.mock.calls).toEqual([[10]]);
  });

  it('changelog 本体の取得に失敗したら load は例外にする', async () => {
    const fetch = vi.fn(async (_url: string) => new Response('missing', { status: 404 }));
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    await expect(loader.load()).rejects.toThrow('Failed to fetch Stripe changelog: 404');
  });

  it('load はエントリごとに表の行の要約とメタデータを持つ Document を返す', async () => {
    const fetch = fakeFetch();
    const loader = new StripeChangelogDocumentLoader({
      fetch,
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const docs = await loader.load();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(docs.map(doc => doc.metadata.title)).toEqual([
      'Adds PayPay',
      'Removes a parameter',
      'Changes invoices',
      'No detail page',
    ]);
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
    expect(docs[0].pageContent).toBe(
      [
        '# Adds PayPay',
        '',
        '- Version: 2026-11-18.endive',
        '- Release: Endive',
        '- Category: Payments',
        '- Affected products: Connect, Payments',
        '- Breaking change: No',
        '- Details: https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md',
      ].join('\n')
    );
    expect(docs[1].pageContent).toContain('- Breaking change: Yes');
  });

  it('リンクの無いエントリは source を changelog のページにし、要約に Details を書かない', async () => {
    const loader = new StripeChangelogDocumentLoader({
      fetch: fakeFetch(),
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const doc = (await loader.load()).find(doc => doc.metadata.title === 'No detail page')!;

    expect(doc.metadata.source).toBe('https://docs.stripe.com/changelog');
    expect(doc.pageContent).toBe(
      [
        '# No detail page',
        '',
        '- Version: 2026-03-25.dahlia',
        '- Release: Dahlia',
        '- Category: Billing',
        '- Affected products: Billing',
        '- Breaking change: No',
      ].join('\n')
    );
  });

  it('リリース・カテゴリ・影響製品の無いエントリは、要約でその行を省くか None と書く', async () => {
    const bare = `# Changelog

## 2026-01-01

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Bare entry](https://docs.stripe.com/changelog/bare.md) |  | Breaking | api |
`;
    const loader = new StripeChangelogDocumentLoader({
      fetch: vi.fn(async (_url: string) => new Response(bare)),
      rateLimit: noDelay,
      logger: silentLogger(),
    });

    const [doc] = await loader.load();

    expect(doc.pageContent).toBe(
      [
        '# Bare entry',
        '',
        '- Version: 2026-01-01',
        '- Affected products: None',
        '- Breaking change: Yes',
        '- Details: https://docs.stripe.com/changelog/bare.md',
      ].join('\n')
    );
  });

  describe('絞り込み', () => {
    const titles = async (options: Parameters<StripeChangelogDocumentLoader['load']>[0]) => {
      const loader = new StripeChangelogDocumentLoader({
        fetch: fakeFetch(),
        rateLimit: noDelay,
        logger: silentLogger(),
      });
      return (await loader.load(options)).map(doc => doc.metadata.title);
    };

    it('since はその日付以降のバージョンのエントリだけを返す（当日を含む）', async () => {
      expect(await titles({ since: '2026-11-01' })).toEqual(['Adds PayPay', 'Removes a parameter']);
      expect(await titles({ since: '2026-03-25' })).toEqual([
        'Adds PayPay',
        'Removes a parameter',
        'Changes invoices',
        'No detail page',
      ]);
      expect(await titles({ since: '2026-11-19' })).toEqual([]);
    });

    it('since を指定すると日付の無いバージョンのエントリは返さない', async () => {
      const undated = `# Changelog

## Unreleased

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Undated entry | Payments | Breaking | api |
`;
      const loader = new StripeChangelogDocumentLoader({
        fetch: vi.fn(async (_url: string) => new Response(undated)),
        rateLimit: noDelay,
        logger: silentLogger(),
      });

      expect(await loader.load()).toHaveLength(1);
      expect(await loader.load({ since: '2000-01-01' })).toEqual([]);
    });

    it('releases は大文字小文字を区別せずにリリース名で絞り、空配列なら何も返さない', async () => {
      expect(await titles({ releases: ['dahlia'] })).toEqual([
        'Changes invoices',
        'No detail page',
      ]);
      expect(await titles({ releases: ['ENDIVE', 'Dahlia'] })).toEqual([
        'Adds PayPay',
        'Removes a parameter',
        'Changes invoices',
        'No detail page',
      ]);
      expect(await titles({ releases: [] })).toEqual([]);
    });

    it('breakingOnly は破壊的変更のエントリだけを返す', async () => {
      expect(await titles({ breakingOnly: true })).toEqual([
        'Removes a parameter',
        'Changes invoices',
      ]);
    });

    it('limit はほかの絞り込みの後に先頭から N 件を返し、0 以下なら何も返さない', async () => {
      expect(await titles({ limit: 1 })).toEqual(['Adds PayPay']);
      expect(await titles({ breakingOnly: true, limit: 1 })).toEqual(['Removes a parameter']);
      expect(await titles({ limit: 0 })).toEqual([]);
      expect(await titles({ limit: -1 })).toEqual([]);
    });
  });

  describe('includeDetails', () => {
    it('各エントリの詳細ページの Markdown を locale 付きで取得して本文にする', async () => {
      const fetch = fakeFetch();
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        rateLimit: noDelay,
        logger: silentLogger(),
      });

      const docs = await loader.load({
        includeDetails: true,
        locale: 'ja-JP',
        releases: ['Endive'],
      });

      expect(fetch.mock.calls.map(call => call[0])).toEqual([
        'https://docs.stripe.com/changelog.md?locale=ja-JP',
        'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md?locale=ja-JP',
        'https://docs.stripe.com/changelog/endive/2026-11-18/remove.md?locale=ja-JP',
      ]);
      expect(docs.map(doc => doc.pageContent)).toEqual([
        '# Detail of /changelog/endive/2026-11-18/paypay.md\n\nBody',
        '# Detail of /changelog/endive/2026-11-18/remove.md\n\nBody',
      ]);
      expect(docs[0].metadata).toMatchObject({
        source: 'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md',
        title: 'Adds PayPay',
        detailsFetched: true,
      });
    });

    it('詳細ページの前ごとに requestDelayMs だけ待ち、changelog の前には待たない', async () => {
      const events: string[] = [];
      const detailFetch = fakeFetch();
      const fetch = vi.fn(async (url: string) => {
        events.push(`fetch ${new URL(url).pathname}`);
        return detailFetch(url);
      });
      const sleep = vi.fn(async (ms: number) => {
        events.push(`sleep ${ms}`);
      });
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        sleep,
        rateLimit: { requestDelayMs: 1000, requestJitterMs: 0 },
        logger: silentLogger(),
      });

      await loader.load({ includeDetails: true, releases: ['Endive'] });

      expect(events).toEqual([
        'fetch /changelog.md',
        'sleep 1000',
        'fetch /changelog/endive/2026-11-18/paypay.md',
        'sleep 1000',
        'fetch /changelog/endive/2026-11-18/remove.md',
      ]);
    });

    it('リンクの無いエントリは詳細を取得せず待たずに、表の要約を本文にする', async () => {
      const fetch = fakeFetch();
      const sleep = vi.fn(async (_ms: number) => {});
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        sleep,
        rateLimit: { requestDelayMs: 1000, requestJitterMs: 0 },
        logger: silentLogger(),
      });

      const docs = await loader.load({ includeDetails: true, releases: ['Dahlia'] });

      expect(fetch.mock.calls.map(call => call[0])).toEqual([
        'https://docs.stripe.com/changelog.md?locale=en-US',
        'https://docs.stripe.com/changelog/dahlia/2026-03-25/invoices.md?locale=en-US',
      ]);
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(docs[1].metadata).toMatchObject({ title: 'No detail page', detailsFetched: false });
      expect(docs[1].pageContent).toContain('# No detail page');
      expect(docs[1].pageContent).toContain('- Breaking change: No');
    });

    it('詳細ページが 400 以上を返したら警告を出し、表の要約にフォールバックする', async () => {
      const logger = silentLogger();
      const loader = new StripeChangelogDocumentLoader({
        fetch: fakeFetch({ '/changelog/dahlia/2026-03-25/invoices.md': 404 }),
        rateLimit: noDelay,
        logger,
      });

      const docs = await loader.load({ includeDetails: true, releases: ['Dahlia'] });

      expect(docs[0].metadata).toMatchObject({ title: 'Changes invoices', detailsFetched: false });
      expect(docs[0].pageContent).toContain('# Changes invoices');
      expect(docs[0].pageContent).toContain('- Breaking change: Yes');
      expect(logger.warn).toHaveBeenCalledWith(
        'Skipping details of https://docs.stripe.com/changelog/dahlia/2026-03-25/invoices.md - HTTP status: 404'
      );
    });

    it('詳細ページの 5xx は rateLimit に従って警告を出して再試行する', async () => {
      const logger = silentLogger();
      const detailFetch = fakeFetch();
      let failed = false;
      const fetch = vi.fn(async (url: string) => {
        if (url.includes('/paypay.md') && !failed) {
          failed = true;
          return new Response('busy', { status: 503 });
        }
        return detailFetch(url);
      });
      const sleep = vi.fn(async (_ms: number) => {});
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        sleep,
        rateLimit: { ...noDelay, maxRetries: 1, backoffBaseMs: 10 },
        logger,
      });

      const docs = await loader.load({ includeDetails: true, limit: 1 });

      expect(docs[0].metadata.detailsFetched).toBe(true);
      expect(docs[0].pageContent).toBe(
        '# Detail of /changelog/endive/2026-11-18/paypay.md\n\nBody'
      );
      expect(logger.warn).toHaveBeenCalledWith(
        'Retrying https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md?locale=en-US (attempt 1, HTTP 503) in 10ms'
      );
      expect(sleep.mock.calls).toEqual([[10]]);
    });

    it('詳細ページの取得で例外が出たらエラーを記録し、表の要約にフォールバックして続ける', async () => {
      const logger = silentLogger();
      const detailFetch = fakeFetch();
      const fetch = vi.fn(async (url: string) => {
        if (url.includes('/paypay.md')) throw new TypeError('network down');
        return detailFetch(url);
      });
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        rateLimit: { ...noDelay, maxRetries: 0 },
        logger,
      });

      const docs = await loader.load({ includeDetails: true, releases: ['Endive'] });

      expect(docs.map(doc => doc.metadata.detailsFetched)).toEqual([false, true]);
      expect(docs[0].pageContent).toContain('# Adds PayPay');
      expect(logger.error).toHaveBeenCalledWith(
        'Error fetching https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md?locale=en-US: TypeError: network down'
      );
    });

    it('送るリクエストごとに logger.log へ記録する', async () => {
      const logger = silentLogger();
      const loader = new StripeChangelogDocumentLoader({
        fetch: fakeFetch(),
        rateLimit: noDelay,
        logger,
      });

      await loader.load({ includeDetails: true, locale: 'ja-JP', releases: ['Endive'] });

      expect(logger.log.mock.calls).toEqual([
        ['Fetching Stripe changelog (ja-JP)'],
        ['Fetching https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md?locale=ja-JP'],
        ['Fetching https://docs.stripe.com/changelog/endive/2026-11-18/remove.md?locale=ja-JP'],
      ]);
    });
  });

  describe('includeDetails の異常系', () => {
    const withBadLink = `# Changelog

# Endive
## 2026-11-18.endive

### Payments

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Broken link](http://[bad) | Payments | Breaking | api |
| [Adds PayPay](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Payments | Non-breaking | api |
`;

    it('URL として読めないリンクのエントリは要約にフォールバックし、残りのエントリも読む', async () => {
      const logger = silentLogger();
      const fetch = vi.fn(async (url: string) =>
        url.startsWith('https://docs.stripe.com/changelog.md')
          ? new Response(withBadLink)
          : new Response('# PayPay detail\n')
      );
      const loader = new StripeChangelogDocumentLoader({ fetch, rateLimit: noDelay, logger });

      const docs = await loader.load({ includeDetails: true });

      expect(docs.map(d => [d.metadata.title, d.metadata.detailsFetched])).toEqual([
        ['Broken link', false],
        ['Adds PayPay', true],
      ]);
      expect(docs[0].pageContent).toContain('# Broken link');
      expect(docs[1].pageContent).toBe('# PayPay detail');
      expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it('詳細ページの本文が空なら要約にフォールバックする', async () => {
      const fetch = vi.fn(async (url: string) =>
        url.startsWith('https://docs.stripe.com/changelog.md')
          ? new Response(changelog)
          : new Response('  \n\n  ')
      );
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        rateLimit: noDelay,
        logger: silentLogger(),
      });

      const docs = await loader.load({ includeDetails: true, limit: 1 });

      expect(docs[0].metadata.detailsFetched).toBe(false);
      expect(docs[0].pageContent).toContain('# Adds PayPay');
    });
  });

  describe('LangChain との互換', () => {
    class ParagraphSplitter extends BaseDocumentTransformer {
      lc_namespace = ['test'];

      async transformDocuments(documents: Document[]): Promise<Document[]> {
        return documents.flatMap(doc =>
          doc.pageContent
            .split('\n\n')
            .map(pageContent => new Document({ pageContent, metadata: doc.metadata }))
        );
      }
    }

    it('index() から document loader として扱われ、loadAndSplit は load の結果を分割する', async () => {
      const loader = new StripeChangelogDocumentLoader({
        fetch: fakeFetch(),
        rateLimit: noDelay,
        logger: silentLogger(),
      });

      expect(_isBaseDocumentLoader(loader)).toBe(true);
      const chunks = await loader.loadAndSplit(new ParagraphSplitter());
      expect(chunks).toHaveLength(8);
      expect(chunks[0].pageContent).toBe('# Adds PayPay');
      expect(chunks[1].pageContent).toMatch(/^- Version: 2026-11-18\.endive\n/);
    });

    it('splitter を渡さない loadAndSplit は取得せずに例外にする', async () => {
      const fetch = fakeFetch();
      const loader = new StripeChangelogDocumentLoader({
        fetch,
        rateLimit: noDelay,
        logger: silentLogger(),
      });

      await expect(loader.loadAndSplit()).rejects.toThrow(
        'You must pass a text splitter to use this method.'
      );
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
