---
'stripe-loaders-core': minor
'langchain-stripe-loader': minor
---

Add Stripe API changelog support.

- `stripe-loaders-core`: `parseStripeChangelog()` and `fetchStripeChangelog()` read https://docs.stripe.com/changelog.md (optionally with `locale`) into versions and entries: `release`, `version`, `date`, `category`, `title`, `link`, `affectedProducts`, `isBreakingChange`, and `changeType`.
- `langchain-stripe-loader`: `StripeChangelogDocumentLoader` returns one document per entry, with `since`, `releases`, `breakingOnly`, and `limit` filters. With `includeDetails: true`, it fetches each entry's Markdown detail page one at a time (with the usual delay and retries) and falls back to the row summary when a page cannot be fetched.
