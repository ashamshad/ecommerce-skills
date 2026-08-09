---
name: growth-review
description: Use when the user wants an honest, cross-channel assessment of how a store is actually doing — combining Google Ads performance with real Shopify sales — and wants concrete advice on what to do next, for any store configured in this repo. Trigger phrases like "how's my store doing", "review my ads", "is this campaign working", "should I keep spending on this", "give me the honest truth about my numbers".
---

This skill does not run its own script. It orchestrates the two underlying data-source skills — `google-ads-report` and `shopify-sales-report` — for the same date range, then reasons across both as a marketing/ecommerce expert would: cross-checking ad-reported performance against what actually happened in the store, and giving a direct, unhedged verdict. Neither underlying script writes to anything; this skill is purely analytical.

This is the place to add cross-channel judgment logic. If either underlying skill's data model changes, update this file's assumptions accordingly rather than duplicating fetch logic here — this skill should only ever call the sibling scripts, never re-implement API calls.

## Step 1 — Ground yourself in the store

Read `../../stores/<store>/context.md` (repo-root `stores/<store>/context.md`) before pulling anything. It has the niche, markets, currency quirks, and — critically — a dated **Learnings log** of prior findings (bugs already fixed, patterns already identified, open questions). Don't re-discover something already logged; build on it.

If `config/accounts.json` has no `googleAds` or no `shopify` entry for this store, or `.env` is missing that provider's credentials, stop and tell the user exactly what's missing (see each sibling skill's own SKILL.md for the precise setup steps) rather than attempting a partial analysis silently.

## Step 2 — Resolve the date range(s)

Resolve the user's phrasing ("3 weeks", "since launch", "this month") into explicit ISO dates, anchored on the current date from context. Then split the full range into **weekly buckets** (or the largest sensible sub-period if the range is short) in addition to the full-range totals — a single aggregate number hides whether things are improving, flat, or getting worse, and "how's my campaign doing N weeks in" is fundamentally a trend question, not a snapshot question.

## Step 3 — Pull both data sources for every bucket (full range + each sub-period)

```
node <repo-root>/skills/google-ads-report/scripts/campaign-report.js --store <store> --start <s> --end <e> --level campaign
node <repo-root>/skills/shopify-sales-report/scripts/sales-report.js --store <store> --start <s> --end <e>
```

Use `--level account` from the Ads script instead of `campaign` when the user only cares about total spend, not per-campaign detail. Follow each sibling skill's own error-handling guidance verbatim (missing refresh token, pending Basic Access, missing `read_orders` scope, etc.) — don't retry past those, surface the fix needed and stop.

## Step 4 — Cross-analyze (this is the actual value of this skill)

1. **Currency**: `google-ads-report`'s `meta.currency` (Ads billing currency) and `shopify-sales-report`'s `meta.currency` (shop currency) are frequently *not* the same — never add or compare them raw. Convert one to the other using a stated approximate FX rate (say plainly that it's approximate, e.g. "using ~1.27 USD/GBP") rather than silently assuming parity or refusing to compare at all.

2. **Blended vs. Ads-reported ROAS — report both, and reconcile the gap**:
   - *Ads-reported ROAS* = `conversionsValue / cost` from `campaign-report.js` — this is what the Ads platform claims, and it can be inflated by duplicate/overlapping conversion actions, generous attribution windows, or view-through credit (a real, previously-confirmed failure mode for this toolkit — see `stores/eiderisofficial/context.md`'s learnings log, where "2.73x ROAS" was actually 1.37x after removing a duplicate conversion action).
   - *Blended store ROAS* = `netSales / cost` (Shopify's actual net sales for the same period, from `sales-report.js`, over ad spend) — closer to ground truth, but includes organic/direct/email/other-channel sales too, so it overstates the campaign's own contribution when organic revenue is a meaningful share.
   - If the two diverge by more than ~20-30%, say so explicitly and explain which direction the bias likely runs (Ads-reported higher → probably attribution/duplication inflation; blended much higher than Ads-reported → organic sales are doing most of the work, not the campaign).

3. **Blended CAC**: `cost / newCustomerOrders` when `shopify-sales-report`'s `customerDataAvailable` is `true`; otherwise fall back to `cost / orderCount` as a weaker proxy and label it clearly as "per-order," not "per-new-customer" — don't quietly conflate the two.

4. **Trend across the weekly buckets**: is spend, order volume, and net sales trending up, flat, or down week over week? A campaign can look "fine" in aggregate while every week since week 1 has produced fewer conversions than the last — call that out plainly rather than averaging it away. **Caveat the most recent bucket** if it includes today or yesterday: Ads conversions take up to ~1-3 days to fully post (see `google-ads-report`'s SKILL.md), so an apparent Ads-vs-Shopify under-attribution gap in the newest bucket is very likely reporting lag, not a real gap — don't conclude "organic/unattributed" from it without re-checking after the lag window clears.

5. **Refund rate and repeat-purchase rate** (from `sales-report.js`) are health signals independent of the ad platform entirely — a rising refund rate or an all-new-customer, zero-repeat pattern says something about the product/offer/checkout, not the ad targeting, and shouldn't be diagnosed as an ads problem.

6. **Real profit read when cost data is available**: `sales-report.js` now reports `grossProfit`/`grossMarginPct` directly whenever `costDataAvailable` is `true` (e.g. `eiderisofficial`, cost-per-item populated 2026-07-27 — see its learnings log). When that's the case, compute a real net estimate for the period: `netProfitEstimate = grossProfit - cost` (ad spend) — still not a full P&L (Shopify payment fees and other opex aren't included, so this slightly overstates true net), but it's measured COGS, not a borrowed ratio. State it as gross-profit-minus-ad-spend, not final net profit. When `costDataAvailable` is `false` for the store/period in question, fall back to asking for current gross margin % or COGS — same manual-reconciliation approach used in `stores/eiderisofficial/context.md`'s learnings log — and say clearly that estimate is directional, not measured.

## Step 5 — Deliver the verdict like a marketing/ecommerce expert, not a report generator

The user explicitly wants honesty over comfort. Structure the response as:

1. **Bottom line** — one or two sentences, no hedging. If it's not working, say it's not working. If it's break-even, say break-even, don't round it up to "promising."
2. **What's actually working** — specific, not generic ("desktop conversion rate is fine, mobile is the problem" beats "the campaign is performing well").
3. **What's not working / what's concerning** — the trend, the ROAS reconciliation, refund/repeat signals, whatever the numbers actually show, even if it contradicts what the ad platform's dashboard implies.
4. **Ranked next actions**, ordered by impact-to-effort, same style as prior entries in the store's learnings log — concrete and falsifiable (e.g. "add a Customer Match audience signal" not "improve targeting"), not a generic checklist.

Don't present raw JSON from either script. Numbers belong inline in the narrative above, with currency always stated.

## Step 6 — Build on the store's knowledge

If this review surfaced something durable (a real trend, a reconciled discrepancy, a decision the user made, an open question), propose a dated bullet for that store's `Learnings log` in `stores/<store>/context.md` (newest entry first), same convention as the sibling skills. This is what lets the next review start from where this one left off instead of re-deriving the same findings.

## Adding a new store to this skill

Nothing in this skill is store-specific. Once `config/accounts.json` has both a `googleAds` and a `shopify` entry for a new store, `.env` has the shared Google Ads and Shopify credentials, and `stores/<newstore>/context.md` exists (see the repo README's "Adding a new store" section), this skill works for it with no code changes — just pass `--store <newstore>`.
