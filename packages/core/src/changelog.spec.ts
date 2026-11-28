import { describe, it, expect, vi } from 'vitest';
import { fetchStripeChangelog, parseStripeChangelog, stripeChangelogUrl } from './changelog';

const fixture = `# Changelog

Keep track of changes and upgrades to the Stripe API.

# Endive
[Learn what's changing in Endive](https://docs.stripe.com/changelog/endive.md)
## 2026-11-18.endive

### Connect and Accounts v2

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds PayPay payment method support to the Accounts v2 API](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect, Payments | Non-breaking | api |

### Payments

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Removes a legacy parameter](/changelog/endive/2026-11-18/remove-legacy.md) | Payments | Breaking | api |

## 2026-11-18.preview

## 2026-10-28.preview

### Elements

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds a new appearance option](https://docs.stripe.com/changelog/endive/2026-10-28/appearance.md) | Elements |  Non-breaking  | stripejs |

# 2011
## 2011-06-21

### Additional updates

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Errors now produce exceptions | All products | Breaking | api |
`;

describe('parseStripeChangelog', () => {
  it('バージョンごとにエントリを読み、リリース系列・カテゴリ・変更種別を付ける', () => {
    const versions = parseStripeChangelog(fixture);

    expect(versions.map(v => v.version)).toEqual([
      '2026-11-18.endive',
      '2026-10-28.preview',
      '2011-06-21',
    ]);
    expect(versions[0]).toMatchObject({ release: 'Endive', date: '2026-11-18' });
    expect(versions[0].entries).toEqual([
      {
        release: 'Endive',
        version: '2026-11-18.endive',
        date: '2026-11-18',
        category: 'Connect and Accounts v2',
        title: 'Adds PayPay payment method support to the Accounts v2 API',
        link: 'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md',
        affectedProducts: ['Connect', 'Payments'],
        isBreakingChange: false,
        changeType: 'api',
      },
      {
        release: 'Endive',
        version: '2026-11-18.endive',
        date: '2026-11-18',
        category: 'Payments',
        title: 'Removes a legacy parameter',
        link: 'https://docs.stripe.com/changelog/endive/2026-11-18/remove-legacy.md',
        affectedProducts: ['Payments'],
        isBreakingChange: true,
        changeType: 'api',
      },
    ]);
  });

  it('エントリの無いバージョンは結果に含めない', () => {
    const versions = parseStripeChangelog(fixture);
    expect(versions.find(v => v.version === '2026-11-18.preview')).toBeUndefined();
  });

  it('Breaking 列の前後の空白を無視し、変更種別の列を読む', () => {
    const [, preview] = parseStripeChangelog(fixture);
    expect(preview.entries[0]).toMatchObject({ isBreakingChange: false, changeType: 'stripejs' });
  });

  it('年で区切られた古いエントリと、リンクの無い行を読む', () => {
    const [, , old] = parseStripeChangelog(fixture);
    expect(old.entries[0]).toMatchObject({
      release: '2011',
      date: '2011-06-21',
      title: 'Errors now produce exceptions',
      link: '',
      affectedProducts: ['All products'],
      isBreakingChange: true,
    });
  });

  it('CRLF でも同じ結果になる', () => {
    expect(parseStripeChangelog(fixture.replace(/\n/g, '\r\n'))).toEqual(
      parseStripeChangelog(fixture)
    );
  });

  it('空文字列・表の無い Markdown は空配列', () => {
    expect(parseStripeChangelog('')).toEqual([]);
    expect(parseStripeChangelog('# Changelog\n\n## 2026-01-01\n\ntext only')).toEqual([]);
  });
});

describe('fetchStripeChangelog', () => {
  it('locale を付けて取得し、パースした結果を返す', async () => {
    const fetch = vi.fn(async () => new Response(fixture));

    const versions = await fetchStripeChangelog({ locale: 'ja-JP', fetch });

    expect(fetch).toHaveBeenCalledWith(
      'https://docs.stripe.com/changelog.md?locale=ja-JP',
      undefined
    );
    expect(versions).toHaveLength(3);
  });

  it('5xx は再試行し、続けば例外にする', async () => {
    const fetch = vi.fn(async () => new Response('busy', { status: 503 }));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(
      fetchStripeChangelog({ fetch, sleep, rateLimit: { maxRetries: 2, requestJitterMs: 0 } })
    ).rejects.toThrow('Failed to fetch Stripe changelog: 503');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('404 は再試行せずに例外にする', async () => {
    const fetch = vi.fn(async () => new Response('missing', { status: 404 }));

    await expect(fetchStripeChangelog({ fetch })).rejects.toThrow('404');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('stripeChangelogUrl', () => {
  it('locale が無ければ既定の URL を返す', () => {
    expect(stripeChangelogUrl()).toBe('https://docs.stripe.com/changelog.md');
  });
});
