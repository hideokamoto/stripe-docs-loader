import { describe, it, expect, vi } from 'vitest';
import { fetchStripeChangelog, parseStripeChangelog, stripeChangelogUrl } from './changelog';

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

  it('相対リンクは baseUrl（既定は https://docs.stripe.com/）を基準に絶対 URL にする', () => {
    const markdown = `## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Root relative](/changelog/endive/2026-11-18/root.md) | Payments | Breaking | api |
| [Path relative](changelog/endive/2026-11-18/path.md) | Payments | Breaking | api |
`;
    const links = (base?: string) =>
      parseStripeChangelog(markdown, base)[0].entries.map(entry => entry.link);

    expect(links()).toEqual([
      'https://docs.stripe.com/changelog/endive/2026-11-18/root.md',
      'https://docs.stripe.com/changelog/endive/2026-11-18/path.md',
    ]);
    expect(links('https://example.test/docs/changelog.md?locale=ja-JP')).toEqual([
      'https://example.test/changelog/endive/2026-11-18/root.md',
      'https://example.test/docs/changelog/endive/2026-11-18/path.md',
    ]);
  });

  it('リンクの無い行は、セルの文字列をタイトルにしてリンクを空文字にする', () => {
    const markdown = `## 2011-06-21

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Errors now produce exceptions | All products | Breaking | api |
| [Link target is blank]( ) | All products | Breaking | api |
`;

    expect(
      parseStripeChangelog(markdown)[0].entries.map(({ title, link }) => ({ title, link }))
    ).toEqual([
      { title: 'Errors now produce exceptions', link: '' },
      { title: 'Link target is blank', link: '' },
    ]);
  });

  it('URL として読めないリンクは書かれたまま残す', () => {
    const markdown = `## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Broken link](https://exa mple.com/broken.md) | Payments | Breaking | api |
`;

    expect(parseStripeChangelog(markdown)[0].entries[0].link).toBe(
      'https://exa mple.com/broken.md'
    );
  });

  it('### 見出しをカテゴリとして後続の行に付け、次のバージョンでは引き継がない', () => {
    const markdown = `## 2026-11-18.endive

### Connect and Accounts v2

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds PayPay](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect | Non-breaking | api |

### Payments

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Removes a parameter](https://docs.stripe.com/changelog/endive/2026-11-18/remove.md) | Payments | Breaking | api |

## 2026-10-28.preview

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds an appearance option](https://docs.stripe.com/changelog/endive/2026-10-28/appearance.md) | Elements | Non-breaking | stripejs |
`;

    expect(
      parseStripeChangelog(markdown).flatMap(version =>
        version.entries.map(({ title, category }) => ({ title, category }))
      )
    ).toEqual([
      { title: 'Adds PayPay', category: 'Connect and Accounts v2' },
      { title: 'Removes a parameter', category: 'Payments' },
      { title: 'Adds an appearance option', category: undefined },
    ]);
  });

  it('# 見出しをリリースとしてバージョンとエントリに付ける（年で区切られた古いエントリも）', () => {
    const markdown = `# Changelog

Keep track of changes and upgrades to the Stripe API.

# Endive
[Learn what's changing in Endive](https://docs.stripe.com/changelog/endive.md)
## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Adds PayPay](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect | Non-breaking | api |

# 2011
## 2011-06-21

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Errors now produce exceptions | All products | Breaking | api |
`;

    expect(
      parseStripeChangelog(markdown).map(version => ({
        release: version.release,
        version: version.version,
        entryReleases: version.entries.map(entry => entry.release),
      }))
    ).toEqual([
      { release: 'Endive', version: '2026-11-18.endive', entryReleases: ['Endive'] },
      { release: '2011', version: '2011-06-21', entryReleases: ['2011'] },
    ]);
  });

  it('最初の # 見出しは文書タイトルなので、どの言語でもリリースにしない', () => {
    const markdown = `# 変更ログ

Stripe API の変更点とアップグレードを追跡します。

## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [PayPay に対応](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect | Non-breaking | api |
`;

    const [version] = parseStripeChangelog(markdown);
    expect(version.release).toBeUndefined();
    expect(version.entries[0].release).toBeUndefined();
  });

  it('文書タイトルの見出しはバージョンを区切らない（区切るのはリリースの見出しだけ）', () => {
    const markdown = `## 2026-11-18.preview

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Before the title | Payments | Breaking | api |

# Changelog

| After the title | Payments | Breaking | api |
`;

    expect(
      parseStripeChangelog(markdown).map(version => ({
        version: version.version,
        titles: version.entries.map(entry => entry.title),
      }))
    ).toEqual([{ version: '2026-11-18.preview', titles: ['Before the title', 'After the title'] }]);
  });

  it('バージョンの外にある表の行は読まない', () => {
    const markdown = `# Changelog

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Before any version | Payments | Breaking | api |

# Endive
## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Inside a version | Payments | Breaking | api |

# Dahlia

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Between a release and its first version | Billing | Breaking | api |

## 2026-03-25.dahlia

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Inside another version | Billing | Breaking | api |
`;

    expect(
      parseStripeChangelog(markdown).map(version => ({
        version: version.version,
        titles: version.entries.map(entry => entry.title),
      }))
    ).toEqual([
      { version: '2026-11-18.endive', titles: ['Inside a version'] },
      { version: '2026-03-25.dahlia', titles: ['Inside another version'] },
    ]);
  });

  it('エントリの無いバージョンは結果に含めない', () => {
    const markdown = `# Changelog

# Endive
## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Removes a parameter | Payments | Breaking | api |

## 2026-11-18.preview

## 2026-10-28.preview

Preview text only.
`;

    expect(parseStripeChangelog(markdown).map(version => version.version)).toEqual([
      '2026-11-18.endive',
    ]);
    expect(parseStripeChangelog('# Changelog\n\n## 2026-01-01\n\ntext only')).toEqual([]);
  });

  it('バージョン見出しの先頭の YYYY-MM-DD を日付にし、日付が無ければ空文字にする', () => {
    const table = `| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Some change | Payments | Breaking | api |`;
    const markdown = ['2026-11-18.preview', '2011-06-21', 'Unreleased changes']
      .map(version => `## ${version}\n\n${table}\n`)
      .join('\n');

    expect(parseStripeChangelog(markdown).map(({ version, date }) => ({ version, date }))).toEqual([
      { version: '2026-11-18.preview', date: '2026-11-18' },
      { version: '2011-06-21', date: '2011-06-21' },
      { version: 'Unreleased changes', date: '' },
    ]);
  });

  it('見出しの末尾の空白はリリース・バージョン・カテゴリに含めない', () => {
    const markdown = [
      '# Changelog',
      '# Endive  ',
      '## 2026-11-18.endive \t',
      '### Payments  ',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      '| Removes a parameter | Payments | Breaking | api |',
    ].join('\n');

    const [{ release, version, category }] = parseStripeChangelog(markdown)[0].entries;
    expect({ release, version, category }).toEqual({
      release: 'Endive',
      version: '2026-11-18.endive',
      category: 'Payments',
    });
  });

  it('Breaking 列は大文字小文字と空白を無視して判定する', () => {
    const cells = ['Breaking', 'BREAKING', 'Break ing', 'Non-breaking', 'NON-BREAKING'];
    const markdown = [
      '## 2026-11-18.endive',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      ...cells.map(cell => `| ${cell} | Payments | ${cell} | api |`),
    ].join('\n');

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.isBreakingChange)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it('Category 列が無い・空の行は変更種別を持たない', () => {
    const markdown = `## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| With a change type | Payments | Breaking | stripejs |
| Empty change type | Payments | Breaking |  |

## 2017-01-27

| Title | Affected Products | Breaking change? |
| --- | --- | --- |
| Three column table | Payments | Breaking |
`;

    expect(
      parseStripeChangelog(markdown).flatMap(version =>
        version.entries.map(({ title, changeType }) => ({ title, changeType }))
      )
    ).toEqual([
      { title: 'With a change type', changeType: 'stripejs' },
      { title: 'Empty change type', changeType: undefined },
      { title: 'Three column table', changeType: undefined },
    ]);
  });

  it('Affected Products 列をカンマで分け、空の項目は除く', () => {
    const markdown = `## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| Several products | Connect,Payments ,  Billing | Breaking | api |
| Trailing comma | Terminal, | Breaking | api |
| No products |  | Breaking | api |
`;

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.affectedProducts)).toEqual([
      ['Connect', 'Payments', 'Billing'],
      ['Terminal'],
      [],
    ]);
  });

  it('表の見出し行と区切り行は、大文字小文字や揃え記号があってもエントリにしない', () => {
    const markdown = `## 2026-11-18.endive

| title | affected products | breaking change? | category |
| :--- | :---: | ---: | --- |
| Removes a parameter | Payments | Breaking | api |
`;

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.title)).toEqual([
      'Removes a parameter',
    ]);
  });

  it('前後の空白を除いて | で始まり | で終わる行だけを表の行として読む', () => {
    const markdown = [
      '## 2026-11-18.endive',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      '  | Indented row | Payments | Breaking | api |  ',
      '| Row without the closing pipe | Payments | Breaking | api',
    ].join('\n');

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.title)).toEqual([
      'Indented row',
    ]);
  });

  it('列が 3 つに満たない行とタイトルの空の行はエントリにしない', () => {
    const markdown = [
      '## 2026-11-18.endive',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      '|',
      '| Two | columns |',
      '|  | Payments | Breaking | api |',
      '| Removes a parameter | Payments | Breaking | api |',
    ].join('\n');

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.title)).toEqual([
      'Removes a parameter',
    ]);
  });

  it('リンク文字列の前後の空白はタイトルに含めず、空白だけならエントリにしない', () => {
    const markdown = [
      '## 2026-11-18.endive',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      '| [ Adds PayPay ](https://docs.stripe.com/changelog/endive/2026-11-18/paypay.md) | Connect | Non-breaking | api |',
      '| [ ](https://docs.stripe.com/changelog/endive/2026-11-18/blank.md) | Connect | Non-breaking | api |',
    ].join('\n');

    expect(parseStripeChangelog(markdown)[0].entries.map(entry => entry.title)).toEqual([
      'Adds PayPay',
    ]);
  });

  it('CRLF や CR だけの改行でも LF と同じ結果になる', () => {
    const markdown = `# Changelog

# Endive
## 2026-11-18.endive

### Payments

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Removes a parameter](https://docs.stripe.com/changelog/endive/2026-11-18/remove.md) | Payments | Breaking | api |
`;
    const expected = parseStripeChangelog(markdown);

    expect(expected).toHaveLength(1);
    expect(parseStripeChangelog(markdown.replace(/\n/g, '\r\n'))).toEqual(expected);
    expect(parseStripeChangelog(markdown.replace(/\n/g, '\r'))).toEqual(expected);
  });

  it('セル内のエスケープされた \\| は列の区切りにせず、タイトルでは | に戻す', () => {
    const markdown = [
      '# Changelog',
      '## 2026-11-18.endive',
      '| Title | Affected Products | Breaking change? | Category |',
      '| --- | --- | --- | --- |',
      '| [A \\| B](/changelog/a-b.md) | Payments | Breaking | api |',
    ].join('\n');

    const [version] = parseStripeChangelog(markdown);

    expect(version.entries[0]).toMatchObject({
      title: 'A | B',
      link: 'https://docs.stripe.com/changelog/a-b.md',
      affectedProducts: ['Payments'],
      isBreakingChange: true,
      changeType: 'api',
    });
  });
});

describe('stripeChangelogUrl', () => {
  it('locale があれば locale パラメータを付け、無ければ既定の URL を返す', () => {
    expect(stripeChangelogUrl()).toBe('https://docs.stripe.com/changelog.md');
    expect(stripeChangelogUrl({ locale: 'ja-JP' })).toBe(
      'https://docs.stripe.com/changelog.md?locale=ja-JP'
    );
  });
});

describe('fetchStripeChangelog', () => {
  const changelog = `# Changelog

# Endive
## 2026-11-18.endive

| Title | Affected Products | Breaking change? | Category |
| --- | --- | --- | --- |
| [Removes a parameter](/changelog/endive/2026-11-18/remove.md) | Payments | Breaking | api |
`;

  it('locale 付きの changelog を取得し、パースしたバージョンを返す', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(changelog));

    const versions = await fetchStripeChangelog({ locale: 'ja-JP', fetch });

    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      'https://docs.stripe.com/changelog.md?locale=ja-JP',
    ]);
    expect(versions.map(version => version.version)).toEqual(['2026-11-18.endive']);
    expect(versions[0].entries[0].title).toBe('Removes a parameter');
  });

  it('url を指定するとその URL を取得し、相対リンクをその URL 基準で解決する', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(changelog));

    const versions = await fetchStripeChangelog({
      url: 'https://example.test/docs/changelog.md',
      locale: 'ja-JP',
      fetch,
    });

    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      'https://example.test/docs/changelog.md?locale=ja-JP',
    ]);
    expect(versions[0].entries[0].link).toBe(
      'https://example.test/changelog/endive/2026-11-18/remove.md'
    );
  });

  it('404 は再試行せずに例外にする', async () => {
    const fetch = vi.fn(
      async (_url: string) => new Response('missing', { status: 404, statusText: 'Not Found' })
    );

    await expect(fetchStripeChangelog({ fetch })).rejects.toThrow(
      'Failed to fetch Stripe changelog: 404 Not Found'
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('5xx は rateLimit の回数まで注入した sleep で待って再試行し、続けば例外にする', async () => {
    const fetch = vi.fn(async (_url: string) => new Response('busy', { status: 503 }));
    const sleep = vi.fn(async (_ms: number) => {});

    await expect(
      fetchStripeChangelog({ fetch, sleep, rateLimit: { maxRetries: 2, requestJitterMs: 0 } })
    ).rejects.toThrow('Failed to fetch Stripe changelog: 503');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});
