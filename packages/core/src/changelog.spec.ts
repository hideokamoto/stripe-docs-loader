import { describe, it, expect } from 'vitest';
import { parseStripeChangelog } from './changelog';

describe('parseStripeChangelog', () => {
  it('空文字列は空配列', () => {
    expect(parseStripeChangelog('')).toEqual([]);
  });

  it('バージョンの表の行をエントリとして読む', () => {
    const markdown = `# Changelog

## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds PayPay payment method support](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect, Payments | Non-breaking | api |
| [Removes a legacy parameter](https://docs.stripe.com/changelog/endive/2026-11-18/remove-legacy.md) | Payments | Breaking | stripejs |
`;

    expect(parseStripeChangelog(markdown)).toEqual([
      {
        version: '2026-11-18.endive',
        date: '2026-11-18',
        entries: [
          {
            version: '2026-11-18.endive',
            date: '2026-11-18',
            title: 'Adds PayPay payment method support',
            link: 'https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md',
            affectedProducts: ['Connect', 'Payments'],
            isBreakingChange: false,
            changeType: 'api',
          },
          {
            version: '2026-11-18.endive',
            date: '2026-11-18',
            title: 'Removes a legacy parameter',
            link: 'https://docs.stripe.com/changelog/endive/2026-11-18/remove-legacy.md',
            affectedProducts: ['Payments'],
            isBreakingChange: true,
            changeType: 'stripejs',
          },
        ],
      },
    ]);
  });
});
