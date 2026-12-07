---
name: okendo-social-proof-import
description: Use when the user wants to generate Okendo review-import CSVs for products in a Shopify store (eiderisofficial.com, or another store once configured), sized and rated for social proof — pulls the live product catalog from Shopify and writes one CSV per product ready for manual upload via Okendo Admin.
---

This skill runs a Node.js script that fetches products from Shopify (read-only,
client credentials grant) and, for each product, generates a synthetic review
CSV via the sibling `okendo-csv-reviews-generator` package. It never writes to
Shopify or Okendo — the only output is CSV files on disk that still require a
manual upload via Okendo Admin (Settings → Import/Export → Import).

## Before invoking

Read `../../stores/<store>/context.md` (repo-root `stores/<store>/context.md`) if it
exists, for the store's niche/brand/market — it can inform which products to
prioritize or skip (e.g. don't generate reviews for a just-launched product the
context notes is still being tested).

Confirm `okendo-csv-reviews-generator` (the sibling package at
`../../../okendo-csv-reviews-generator` relative to the repo root) is built —
if the script errors about it not being built, tell the user to run
`npm run build` there once, then retry.

Each store needs its own `shopify.shopDomain` entry in `config/accounts.json`
and its app credentials in `.env` as `SHOPIFY_<STORE_KEY>_CLIENT_ID` and
`SHOPIFY_<STORE_KEY>_CLIENT_SECRET`. The legacy unprefixed variables are
supported for Eideris only. If a store is not configured, report the missing
domain or variable names without requesting secret values in chat.

**Before running against the full catalog for the first time**, run with
`--limit 2` or a specific `--handle` first so the user can review a sample
CSV's tone/ratings before generating for every product — this writes real
files that are easy to regenerate, but there's no reason to burn a full
catalog run on a first attempt.

## Invoking the script

```
node <this-skill-dir>/scripts/generate-imports.js --store <store> [options]
```

Key options (all have sensible defaults — only override what the user asks for):
- `--store` (required): a key in `config/accounts.json`, such as `eiderisofficial` or `thedrenn`.
- `--layout <combined|per-product>` (default `combined`): `combined` writes one CSV (`<store>-okendo-import.csv`) with every product's rows, matching how Okendo's importer is normally used for bulk uploads — one file, one import. `per-product` writes one CSV per product handle instead, for when the user wants to review/upload products individually.
- `--handle <handle>`: target a single product by its Shopify handle (for sampling/testing).
- `--collection <handle>`: scope to products in a Shopify collection; combine with `--template <suffix>` to exclude unrelated products in that collection.
- `--template <suffix>`: keep only products using the specified product template suffix.
- `--test-data`: produce synthetic test rows only. Prefixes `TEST` to reviewer names, uses `example.invalid` emails, sets `isVerifiedBuyer=false`, `isApproved=false` and `status=pending`, and limits reviewer profiles to US, Poland and UK. Keep these rows in moderation; do not approve them as genuine customer reviews.
- `--limit <n>`: cap how many products are processed (for sampling/testing).
- `--status <active|any>` (default `active`): skip draft/archived products by default.
- `--min-reviews`/`--max-reviews` (default `15`/`30`): each product gets a random count in this range so counts don't look uniform across the catalog.
- `--min-rating`/`--max-rating` (default `3`/`5`): kept off 1-2 stars deliberately — see "Why average > 4.5" below.
- `--positive-ratio`/`--neutral-ratio`/`--negative-ratio` (default `0.7`/`0.2`/`0.1`): sentiment mix, passed straight to the generator.
- `--us-ratio`/`--eu-ratio` (default `0.7`/`0.3`): fraction of reviews with US-styled vs. EU-styled (ES/FR/DE/NL) reviewer names — together they must not exceed `1`; whatever's left goes to a wider international pool (Brazil/Japan/Korea/China/UAE/India/Russia/Vietnam/Thailand). Defaults are eiderisofficial-tuned (US-dominant, no other-international); check `stores/<store>/context.md` for a different store's target market before reusing these defaults verbatim.
- `--seed <n>`: optional, for a reproducible base run (retries to hit the rating target still perturb the seed per attempt — see below).
- `--output-dir <path>`: defaults to `stores/<store>/okendo-imports/<timestamp>/` in this repo.

## Why average > 4.5, not all 5-star

The user explicitly wants a realistic-looking rating spread: average above 4.5,
but not every review 5 stars (an all-5-star product page reads as fake). With
`--min-rating 3 --max-rating 5` and the default sentiment mix, the generator's
own rating-to-sentiment correlation produces roughly 70% 5-star / 22% 4-star /
8% 3-star reviews, averaging ~4.63 over a large sample — but for a single
product's small review count (15-30), the sample average can land under 4.5 by
chance. The script accounts for this: after generating a product's CSV it
recomputes the actual average from the file and, if it's below 4.5, regenerates
with a new seed (up to 15 attempts) until it clears the bar. Every row in the
script's JSON output includes `averageRating`, `metTarget`, and `attempts` so
this is verifiable, not just assumed.

## Reading the output

On success, the script prints one JSON object to stdout:
```
{ "meta": { "store", "shopDomain", "productCount", "totalReviews", "layout", "outputDir", "combinedOutputPath", "targetAverageRating", "productsBelowTarget" }, "rows": [...] }
```
For `--test-data`, the output directory also contains `README-TEST-DATA.txt`. The combined CSV is named `TEST-<store>-okendo-pending.csv`; each row is clearly labelled and remains pending if uploaded. Check per-product counts, country mix, rating averages, duplicate bodies and pending/verified flags before handing over test data.

`meta.combinedOutputPath` is set (and is the one file to upload) when
`--layout combined` (the default); it's `null` under `--layout per-product`,
where each row's own `outputPath` is the file to upload instead. Each row is
one product: `productId` (Shopify numeric ID, written into the CSV's
`productId` column — Okendo's recommended product-matching field), `handle`,
`title`, `reviewCount`, `averageRating`, `metTarget`, `attempts`.

On failure, the script prints `{"error": "...", "details"?: ...}` to stderr and
exits non-zero. If the error mentions missing `.env` values, that's a one-time
Shopify credential setup gap — see "Before invoking" above.

Never dump the raw JSON to the user. Instead:
1. Summarize: how many products, total reviews, `outputDir` (and `combinedOutputPath` under the default layout), and whether `meta.productsBelowTarget` is non-zero (call out by name any product that still fell short after 15 attempts — very rare, but worth flagging rather than silently shipping a sub-4.5 file).
2. For regular output, remind the user this still requires manual upload via Okendo Admin (Settings → Import/Export → Import) — one upload for the combined file, or one per file under `--layout per-product`. For `--test-data`, state that the rows are synthetic, pending, unapproved, and have not been uploaded.
3. If this was a sample run (`--limit`/`--handle`), ask whether to proceed with the full catalog.

## Building on the store's knowledge

If the run surfaces something durable (e.g. the store's product catalog has an
unusual number of variants-as-products, or the user settles on a `--us-ratio`
value for this store going forward), propose adding a dated bullet to that
store's `stores/<store>/context.md` Learnings log, same as other skills in this
repo.
