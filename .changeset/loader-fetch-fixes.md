---
'langchain-stripe-loader': patch
---

- `StripeDocsDocumentLoader` with `format: 'markdown'`: a `urls` entry that is not a valid URL no longer makes `load()` reject. The page is logged and skipped, as the HTML format already did.
- `StripeDocsDocumentLoader` and `StripeComDocumentLoader`: when the page URLs come from the sitemap, the configured delay is now also applied before the first page, so the sitemap request and the first page request are no longer sent back to back.
