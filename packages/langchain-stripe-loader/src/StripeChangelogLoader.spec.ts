import { describe, it, expect, vi } from 'vitest';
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
});
