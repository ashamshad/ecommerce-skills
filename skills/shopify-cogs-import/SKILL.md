---
name: shopify-cogs-import
description: Use when the user has a per-variant COGS/cost CSV and wants it written into Shopify's cost-per-item field (InventoryItem.unitCost) for a store, so other skills (shopify-sales-report, growth-review) can eventually compute real margin/profit instead of revenue-only figures.
---

This skill runs a Node.js script that reads a COGS CSV, matches each row against the store's real Shopify variants, and — **only when explicitly asked to apply** — writes cost-per-item to Shopify via `productVariantsBulkUpdate`. This is the one skill in this repo that writes store data outside of publishing state; treat it with the same care as the `update-variants-publishing` app.

## Required CSV shape

Columns: `product_name, variant, cogs_usd` (a `cogs_source` column is fine to keep for the user's own reference but isn't read). One row per **variant**, not per product — Shopify's cost-per-item lives on the variant's `InventoryItem`, and different sizes/colors can have different costs.

`variant` should match Shopify's variant title convention as closely as possible:
- Single-option products (e.g. a color-only product): just the option value (`"White"`).
- Multi-option products: the script matches on **any segment** of Shopify's `"Option / Option"` variant title (order isn't consistent across products in this store — most are `"Color / Size"`, but at least one, the Comforter, is `"Size / Material"`). For bedding-style products where cost only varies by size, put one row per size (not per color) — the script applies that cost to every color-variant of that size.

## Before invoking

1. **Currency**: the CSV's cost column is almost certainly in a different currency than the shop's own currency (`shopify-sales-report`'s `meta.currency` for that store). The script requires an explicit `--fx-rate` — never invent or assume one. Ask the user what rate they want (their own accounting/bank rate is preferable to a live spot rate, since this becomes their recorded COGS); if they explicitly want a quick directional pass, look up a current approximate spot rate and clearly label it as such, with its source and date.
2. **Coverage gaps**: before running, it's worth a quick product-count sanity check — if the CSV covers fewer products than the store actually has, some Shopify products will end up with no cost set. Surface this to the user rather than silently leaving gaps.

## Invoking the script

Always run a dry run first — never pass `--apply` without having shown the user the dry-run summary and gotten explicit go-ahead, this writes to production Shopify data.

```
node <this-skill-dir>/scripts/import-cogs.js --store <store> --fx-rate <number> [--csv <path>]
node <this-skill-dir>/scripts/import-cogs.js --store <store> --fx-rate <number> --apply
```

- `--csv` defaults to `stores/<store>/cogs.csv` (repo root) if omitted.
- `--fx-rate`: required, no default — see "Before invoking" above.
- `--apply`: omit for a dry run (default); pass it only after the user has reviewed the dry run and confirmed.

If the script fails mentioning a missing write scope, tell the user their Shopify custom app needs `write_products` (and possibly `write_inventory` — the exact scope needed can shift between Shopify API versions) added in Partner/Admin Dashboard → App → Configuration → Admin API access scopes.

## Reading the output

```
{ "meta": { "store", "shopDomain", "csvPath", "fxRate", "mode": "dry-run"|"apply", ... }, "rows": [...] }
```

Dry run `meta` includes `totalShopifyVariants`, `matchedCount`, `changedCount`, `unmatchedShopifyVariants` (Shopify variants with no CSV match — these will keep whatever cost they currently have), and `unmatchedCsvRows` (CSV rows that never matched anything — usually a naming mismatch worth asking the user about rather than guessing). `rows` is the full matched list with `oldCost`/`newCost` per variant.

**Any unmatched entry on either side should be resolved with the user before applying** — a naming mismatch (e.g. a CSV color name that doesn't match Shopify's actual variant name) is a real data question, not something to fuzzy-match or silently skip.

Apply-mode `meta` includes `updatedCount` and `errorCount`; `rows` holds only the per-product errors (empty array on full success). After applying, spot-check a couple of variants directly (a plain read-only GraphQL query against `inventoryItem.unitCost`) rather than trusting the mutation response alone.

## Building on the store's knowledge

After a successful import, propose a dated learnings-log entry in `stores/<store>/context.md` recording: the FX rate used and whether it was a spot rate or the user's own rate, the CSV's source/date, and any naming corrections made along the way (so the next person matching this CSV against Shopify doesn't rediscover the same mismatch). This is also the natural point to flag to the user that `shopify-sales-report` doesn't yet use this cost data — ask if they want that built next.
