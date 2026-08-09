---
name: shopify-sales-report
description: Use when the user asks about Shopify store sales/order performance — gross/net sales, discounts, refunds, average order value, new vs returning customers, top products by revenue, and (where cost-per-item is populated) real gross profit/margin — for any store configured in this repo, for any date range.
---

This skill runs a read-only Node.js script that queries the Shopify Admin GraphQL API for order data. It never writes to or modifies the store.

## Before invoking

Read `../../stores/<store>/context.md` (relative to this skill's directory, i.e. the repo-root `stores/<store>/context.md`) first, if it exists — it has the store's niche, product lines, markets, and a dated learnings log from prior analyses. Ground your interpretation of product names / discount patterns in it instead of giving generic ecommerce commentary.

If the script fails with a message about a missing `read_orders` scope, don't retry — tell the user their Shopify custom app needs that scope added (Partner/Admin Dashboard → App → Configuration → Admin API access scopes → `read_orders`), then saved, and stop there. `read_customers` is optional — without it, `customerDataAvailable` is `false` and new-vs-returning breakdown is unavailable, but sales totals still work fine; mention this once rather than treating it as an error.

## Invoking the script

```
node <this-skill-dir>/scripts/sales-report.js --store <store> --start <YYYY-MM-DD> --end <YYYY-MM-DD> [--top-products <n>] [--exclude-order <name-or-id> ...]
```

- `--store`: map the user's casual reference to the exact key used in `config/accounts.json` (e.g. `eiderisofficial`, `tooshinyforya`). Ask for clarification only if genuinely ambiguous.
- `--start` / `--end`: resolve relative phrases ("last 30 days", "this month", "since the campaign launched") into explicit ISO dates yourself — the script does no date-phrase parsing. Use the current date from context to anchor relative ranges. Date filtering is by calendar day in the shop's own timezone (Shopify's `created_at` search granularity), same caveat as the Google Ads skill's day-level filtering.
- `--top-products` (default `10`): how many top-by-revenue products to return.
- `--exclude-order` (repeatable): drop a specific real order from every total — for personal/test purchases that aren't flagged by Shopify's own `test` order attribute (e.g. the storeowner buying from their own live store to check checkout). Accepts the order name with or without `#` (e.g. `1031` or `#1031`) or the raw GID. Excluded orders are reported separately under `meta.manuallyExcluded` (`count`/`value`), never silently dropped.

## Reading the output

On success, the script prints one JSON object to stdout:
```
{ "meta": { "store", "shopDomain", "dateRange", "currency", "grossSales", "discounts", "refunds", "netSales", "orderCount", "aov", "cancelled": {"count","value"}, "testOrdersExcluded", "manuallyExcluded": {"count","value"}, "customerDataAvailable", "newCustomerOrders", "returningCustomerOrders", "costDataAvailable", "costedUnits", "uncostedUnits", "totalCogs", "grossProfit", "grossMarginPct", "rowCount" }, "rows": [ { "title", "quantity", "revenue" }, ... ] }
```

- `netSales` already accounts for refunds/edits (Shopify's "current" totals) — use it, not `grossSales`, as the real revenue figure. `refunds` is `grossSales - netSales`, reported separately so refund rate is visible.
- `newCustomerOrders` / `returningCustomerOrders` are `null` when `customerDataAvailable` is `false` (missing `read_customers` scope) — don't report a 0% repeat rate in that case, say the breakdown isn't available.
- `totalCogs` / `grossProfit` / `grossMarginPct` are `null` unless `costDataAvailable` is `true` — which requires **every unit sold in the period** to have a variant with cost-per-item set (`uncostedUnits === 0`). A partial cost catalog deliberately does not produce a partial/understated margin figure; if `costDataAvailable` is `false`, check `costedUnits`/`uncostedUnits` to see how much coverage is missing, and either fall back to the manual-estimate approach below or point the user at `shopify-cogs-import` to fill the gap. Cost is read from `InventoryItem.unitCost` at query time — it reflects current cost, not necessarily the cost that was accurate on the actual order date (no cost-history tracking), which matters if per-item cost has changed materially since. Also note: COGS is **not** adjusted for refunds/exchanges (no refund line-item data is pulled) — if `refunds` is non-trivial for the period, `grossProfit` may be slightly overstated.
- `rows` (top products by revenue) reflects only products with line items in the date range, sorted descending.

**Currency**: `meta.currency` is the shop's own currency — never assume USD, and never directly compare it to a Google Ads account's `meta.currency` without converting (see the `google-ads-report` skill's currency note — the same mismatch risk applies here, e.g. eiderisofficial's Ads account bills in GBP while its Shopify currency may differ).

On failure, the script prints `{"error": "...", "details"?: ...}` to stderr and exits non-zero.

Never dump the raw JSON to the user. Instead:
1. Lead with `netSales`, `orderCount`, `aov`, and the new-vs-returning split (if available) for the period.
2. If `costDataAvailable` is `true`, lead with the **real** `grossProfit`/`grossMarginPct` instead of a revenue-only read — this is actual measured margin, not an estimate, and is the more honest number to put first.
3. Call out refund rate (`refunds / grossSales`) if it's notably high — that's a real signal (product/quality/expectation-mismatch issues), not just noise.
4. Mention top 3-5 products by revenue if the user's question is product-related, otherwise keep it to the summary.

**Profit vs. revenue**: when `costDataAvailable` is `true` (e.g. `eiderisofficial`, cost-per-item populated for all 469 variants on 2026-07-27 via the `shopify-cogs-import` skill — source `stores/eiderisofficial/cogs.csv`, USD→GBP at an approximate spot rate, see that store's learnings log for the exact rate/date), you have **real gross profit/margin** — use it directly, no need to ask the user for margin data. When `costDataAvailable` is `false` (cost-per-item not populated, or only partially), fall back to asking for current gross margin % or COGS, the same manual-reconciliation approach used in `stores/eiderisofficial/context.md`'s learnings log — and say plainly that the number is an estimate, not measured. Either way, this is still **gross** profit — it doesn't subtract ad spend, Shopify fees, or other opex, so it isn't a full net-profit verdict on its own (see `growth-review`, which combines it with ad spend).

## Building on the store's knowledge

If this analysis surfaced something durable — an unusually high refund rate, a repeat-purchase pattern, a product mix shift — propose adding a dated bullet to that store's `Learnings log` in `stores/<store>/context.md` (newest entry first) and add it if the user agrees. Don't log routine numbers that will just be re-pulled next time.
