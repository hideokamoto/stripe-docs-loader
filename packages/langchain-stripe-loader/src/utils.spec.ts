import { describe, it, expect, vi } from 'vitest';
import { extractBodyFromHTML, extractArticleFromHTML } from './utils';

describe('extractBodyFromHTML', () => {
  it('正常なHTMLからbodyタグの内容を抽出できること', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>テストページ</title>
        </head>
        <body>
          <p>これはテスト本文です。</p>
        </body>
      </html>
    `;

    const result = extractBodyFromHTML(html);

    expect(result).toHaveLength(1);
    expect(result[0]).toContain('これはテスト本文です。');
  });

  it('複数のbodyタグがある場合、すべて抽出できること', () => {
    const html = `
      <body>最初の本文</body>
      <div>中間コンテンツ</div>
      <body>2番目の本文</body>
    `;

    const result = extractBodyFromHTML(html);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe('最初の本文');
    expect(result[1]).toBe('2番目の本文');
  });

  it('bodyタグが存在しない場合、空の配列を返すこと', () => {
    const html = '<div>bodyタグなし</div>';

    const result = extractBodyFromHTML(html);

    expect(result).toEqual([]);
  });

  it('属性付きのbodyタグからも内容を抽出できること', () => {
    const html = '<body class="main-content" id="page-body">属性付きbody</body>';

    const result = extractBodyFromHTML(html);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe('属性付きbody');
  });

  it('無効な入力に対してエラーを投げずに空配列を返すこと', () => {
    const result = extractBodyFromHTML(null as unknown as string);

    expect(result).toEqual([]);
  });
});

describe('extractArticleFromHTML', () => {
  it('正常なHTMLからarticleタグの内容を抽出できること', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <body>
          <article>
            <h1>記事タイトル</h1>
            <p>記事の内容</p>
          </article>
        </body>
      </html>
    `;

    const result = extractArticleFromHTML(html);

    expect(result).toHaveLength(1);
    expect(result[0]).toContain('記事タイトル');
    expect(result[0]).toContain('記事の内容');
  });

  it('複数のarticleタグがある場合、すべて抽出できること', () => {
    const html = `
      <article>最初の記事</article>
      <div>中間コンテンツ</div>
      <article>2番目の記事</article>
    `;

    const result = extractArticleFromHTML(html);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe('最初の記事');
    expect(result[1]).toBe('2番目の記事');
  });

  it('articleタグが存在しない場合、空の配列を返すこと', () => {
    const html = '<div>articleタグなし</div>';

    const result = extractArticleFromHTML(html);

    expect(result).toEqual([]);
  });

  it('属性付きのarticleタグからも内容を抽出できること', () => {
    const html = '<article class="blog-post" id="featured">属性付きarticle</article>';

    const result = extractArticleFromHTML(html);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe('属性付きarticle');
  });

  it('無効な入力に対してエラーを投げずに空配列を返すこと', () => {
    const result = extractArticleFromHTML(null as unknown as string);

    expect(result).toEqual([]);
  });
});

describe('extractArticleFromHTML の探す順序とログ', () => {
  const NO_ARTICLE = 'No article tags found, trying to find main-content';
  const NO_MAIN = 'No main-content found, trying to find body content';

  it.each([
    {
      name: 'article タグがあれば main-content を見ない',
      html: '<article> a </article><section id="main-content">m</section>',
      result: ['a'],
      logs: [],
    },
    {
      name: 'main-content の中では Content-article を Document より先に使う',
      html: '<section id="main-content"><div class="Document">doc</div><div class="Content-article"> ca </div></section>',
      result: ['ca'],
      logs: [
        NO_ARTICLE,
        'Found element with main-content ID',
        'Found content with Content-article class',
      ],
    },
    {
      name: 'main-content の中の Document を使う',
      html: '<main id="main-content"><div class="Document"> doc </div></main>',
      result: ['doc'],
      logs: [NO_ARTICLE, 'Found element with main-content ID', 'Found content with Document class'],
    },
    {
      name: 'クラス付きの div が無ければ main-content の中身をすべて使う',
      html: '<div id="main-content"> <p>all</p> </div>',
      result: ['<p>all</p>'],
      logs: [
        NO_ARTICLE,
        'Found element with main-content ID',
        'Using all content within main-content',
      ],
    },
    {
      name: 'main-content が無ければ body の中の Content-article を使う',
      html: '<body class="page"><div class="Document">doc</div><div class="Content-article"> ca </div></body>',
      result: ['ca'],
      logs: [NO_ARTICLE, NO_MAIN, 'Found content with Content-article class in body'],
    },
    {
      name: 'main-content が無ければ body の中の Document を使う',
      html: '<body class="page"><div class="Document"> doc </div></body>',
      result: ['doc'],
      logs: [NO_ARTICLE, NO_MAIN, 'Found content with Document class in body'],
    },
    {
      name: 'どれも無ければ空配列を返す',
      html: '<body class="page"><p>plain</p></body>',
      result: [],
      logs: [NO_ARTICLE, NO_MAIN, 'No specific content container found'],
    },
  ])('$name', ({ html, result, logs }) => {
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

    expect(extractArticleFromHTML(html, logger)).toEqual(result);
    expect(logger.log.mock.calls.map(call => call[0])).toEqual(logs);
  });

  it('logger.log が例外を投げても空配列を返し、logger.error に記録する', () => {
    const logger = {
      log: vi.fn(() => {
        throw new Error('log failed');
      }),
      warn: vi.fn(),
      error: vi.fn(),
    };

    expect(extractArticleFromHTML('<p>no article</p>', logger)).toEqual([]);
    expect(logger.error.mock.calls).toEqual([
      ['Error extracting article from HTML: Error: log failed'],
    ]);
  });
});
