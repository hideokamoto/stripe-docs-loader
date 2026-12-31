# langchain-stripe-loader

## 0.4.0

### Minor Changes

- 6507d9e: Drop support for end-of-life Node.js versions. Both packages now require Node.js `^22.0.0 || ^24.0.0 || >=26.0.0`.

### Patch Changes

- Updated dependencies [6507d9e]
  - stripe-loaders-core@0.4.0

## 0.3.1

### Patch Changes

- 7c4173f: - `StripeDocsDocumentLoader` with `format: 'markdown'`: a `urls` entry that is not a valid URL no longer makes `load()` reject. The page is logged and skipped, as the HTML format already did.
  - `StripeDocsDocumentLoader` and `StripeComDocumentLoader`: when the page URLs come from the sitemap, the configured delay is now also applied before the first page, so the sitemap request and the first page request are no longer sent back to back.

## 0.3.0

### Minor Changes

- 876fb8c: Add Stripe API changelog support.

  - `stripe-loaders-core`: `parseStripeChangelog()` and `fetchStripeChangelog()` read https://docs.stripe.com/changelog.md (optionally with `locale`) into versions and entries: `release`, `version`, `date`, `category`, `title`, `link`, `affectedProducts`, `isBreakingChange`, and `changeType`.
  - `langchain-stripe-loader`: `StripeChangelogDocumentLoader` returns one document per entry, with `since`, `releases`, `breakingOnly`, and `limit` filters. With `includeDetails: true`, it fetches each entry's Markdown detail page one at a time (with the usual delay and retries) and falls back to the row summary when a page cannot be fetched.

### Patch Changes

- Updated dependencies [876fb8c]
  - stripe-loaders-core@0.3.0

## 0.2.0

### Minor Changes

- f524f74: Respectful fetching, Markdown loading, and logger injection.

  - Fix: `StripeComDocumentLoader` loaded only the first two URLs of the sitemap. It now loads every URL (use `resource` to narrow the set), and skips pages that return HTTP 400 or higher instead of indexing the error page.
  - New: `StripeDocsDocumentLoader` accepts `format: 'markdown'` (constructor or `load()`) to fetch the Markdown version that docs.stripe.com serves at `<page>.md`. The default stays `'html'`.
  - New: requests are sent one at a time with a 1s (±250ms) delay between them, and HTTP 429 / 5xx responses and network errors are retried up to 3 times with exponential backoff that honours `Retry-After`. Configure it with the `rateLimit` option; `stripe-loaders-core` exports `fetchWithRetry`, `RequestPacer`, and the related helpers.
  - New: loaders accept `logger` (and `fetch` / `sleep` for tests). The default logger is `console`; `log` and `warn` are printed only when `debug` is true. Previously "Fetching ..." lines were always printed.
  - Fix: `baseUrl` is escaped before it is used in the sitemap regular expression, so `.` no longer matches any character.
  - The legacy `new StripeDocsDocumentLoader(true)` debug signature still works.
  - Packaging: build with tsup and ship separate type declarations for ESM (`index.d.ts`) and CommonJS (`index.d.cts`), so the types resolve under `node16` / `nodenext` from both `import` and `require` (checked with `@arethetypeswrong/cli` and `publint`). Dependencies are no longer bundled into `dist`. The entry files are now `dist/index.js` / `dist/index.cjs`; import through the package name, which goes through `exports`.

### Patch Changes

- Updated dependencies [f524f74]
  - stripe-loaders-core@0.2.0
