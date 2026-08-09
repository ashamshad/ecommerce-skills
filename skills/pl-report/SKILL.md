---
name: pl-report
description: Use when the user wants a weekly P&L CSV for a store — one row per week, combining real Shopify sales/COGS with Google Ads spend into gross margin, gross profit, blended ROAS, CAC, and a net-profit estimate — for any store configured in this repo, for any date range. Trigger phrases like "make a P&L CSV", "weekly P&L sheet", "export the numbers to a spreadsheet".
---

This skill runs a read-only Node.js script that combines the sibling
`shopify-sales-report` and `google-ads-report` scripts, one week at a time,
into a single CSV file on disk. It never calls either API directly — it
always shells out to those two scripts, so their data model (and any bug
fixes made there) stays the single source of truth.

## Before invoking

Read `../../stores/<store>/context.md` (repo-root `stores/<store>/context.md`)
first — niche, markets, currency quirks, and the dated Learnings log. Same
convention as every other skill in this repo.

If either sibling script would error (missing scope, pending Basic Access,
missing refresh token), that error surfaces here too — follow that script's
own SKILL.md guidance rather than retrying.

## Invoking the script

```
node <this-skill-dir>/scripts/pl-report.js --store <store> --start <YYYY-MM-DD> --end <YYYY-MM-DD> [--exclude-order <name-or-id> ...] [--out <path>]
```

- `--store` / `--start` / `--end`: same resolution rules as the sibling skills — map casual store references to the exact `config/accounts.json` key, resolve relative date phrases yourself before calling the script.
- The range is split into **complete 7-day weeks** starting from `--start`. Any trailing days that don't fill a full week are skipped, not padded into a short row — `meta.skippedTrailingDays`/`skippedTrailingRange` in the script's own output tells you what was left out (e.g. "today" when `--end` is the current date).
- `--exclude-order` (repeatable): forwarded straight through to `sales-report.js` — use it for a real order that shouldn't count toward the store's numbers (e.g. the owner testing their own checkout). Accepts an order name (`1031` or `#1031`) or raw GID. A week with its only order excluded correctly shows 0 orders / 0 revenue / 0 COGS, not a divide-by-zero artifact — ad spend for that week still counts, so a real "spent money, sold nothing (net of the excluded order)" week is visible rather than hidden.
- `--out`: file path for the CSV. Defaults to `stores/<store>/reports/pl-weekly_<start>_<end>.csv` in this repo.

## Reading the output

On success, the script prints one JSON object to stdout (not the CSV itself):
```
{ "meta": { "store", "currency", "weeksWritten", "firstWeekStart", "lastWeekEnd", "outputPath", "skippedTrailingDays", "skippedTrailingRange" } }
```
The CSV itself is at `meta.outputPath` — read it back with the Read tool to show the user a preview before treating the task as done; don't assume the numbers are right just because the script exited 0.

On failure (including a Shopify/Ads currency mismatch, which this script refuses to combine without an explicit FX step), it prints `{"error": "...", "details"?: ...}` to stderr and exits non-zero.

### CSV columns

One row per week: `week_start`, `week_end`, `gross_sales`, `discounts`, `refunds`, `net_sales`, `cogs`, `gross_profit`, `gross_margin_pct`, `orders`, `aov`, `new_customers`, `returning_customers`, `ad_spend`, `impressions`, `clicks`, `ctr_pct`, `avg_cpc`, `ads_conversions`, `ads_conv_value`, `ads_reported_roas`, `blended_roas` (`net_sales / ad_spend`), `cac` (`ad_spend / new_customers`, `N/A` when zero new customers), `net_profit_est` (`gross_profit - ad_spend` — still not full net, Shopify payment fees/other opex aren't in this data), `net_margin_pct`, and a free-text `notes` column (incomplete cost coverage, manually-excluded orders). A final `TOTAL` row sums/reconciles the whole range.

Percentage columns are plain numbers meaning percent (`62.37` = 62.37%), not fractions — spreadsheet-friendly.

**Currency**: both Shopify and Google Ads happen to bill `eiderisofficial` in GBP, so this script's numbers need no conversion for that store — but it still reads `meta.currency` from each sibling script and refuses to proceed if they ever differ, rather than silently mixing currencies for a future store where they don't match.

## Presenting to the user

This produces real numbers the user may act on financially — don't just say "done." Read the CSV back and show it (as a table or the raw CSV block) before considering the task finished, and call out anything that looks like an outlier week (e.g. a near-zero-revenue week, a manually excluded order) rather than letting it pass silently in a wall of numbers.

## Building on the store's knowledge

If a run surfaces something durable (a margin trend, a week that needed an `--exclude-order`, a recurring anomaly), propose a dated Learnings log bullet in `stores/<store>/context.md`, same as the sibling skills.
