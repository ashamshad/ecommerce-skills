---
name: google-ads-report
description: Use when the user asks about Google Ads performance for a configured store, including eiderisofficial.com, thedrenn.com, and tooshinyforya.com — spend, impressions, clicks, conversions, ROAS, CTR, CPC — at account, campaign, ad group, or keyword level, for any date range.
---

This skill runs a read-only Node.js script that queries the Google Ads API (via GAQL) for campaign performance data. It never writes to or modifies a live campaign.

## Before invoking

Read `../../stores/<store>/context.md` (relative to this skill's directory, i.e. the repo-root `stores/<store>/context.md`) first, if it exists. It has the store's niche, product lines, markets, and a dated learnings log from prior analyses — use it to ground your interpretation of the numbers (e.g. don't call a campaign name generic if the context file already explains what it targets) instead of giving generic ecommerce commentary.

If the script fails with a message about missing `.env` values or a missing refresh token, don't retry — tell the user to complete one-time setup (see `README.md` at the repo root: Google Cloud OAuth client + developer token + `scripts/auth/get-refresh-token.js`) and stop there.

If the error message mentions the developer token being on "Test account" access (rather than Basic/Standard), explain to the user that their Basic Access application with Google is likely still pending review — this is expected and not a bug, and the request should be retried later.

## Invoking the script

```
node <this-skill-dir>/scripts/campaign-report.js --store <store> --start <YYYY-MM-DD> --end <YYYY-MM-DD> --level <account|campaign|ad_group|keyword>
```

- `--store`: map the user's casual reference to the matching key in `config/accounts.json` (for example, `eiderisofficial` or `thedrenn`). Ask for clarification only if genuinely ambiguous.
- `--start` / `--end`: resolve relative phrases ("last 30 days", "this month", "Q2", "yesterday") into explicit ISO dates yourself before calling the script — the script only accepts explicit dates, it does no date-phrase parsing. Use the current date from context to anchor relative ranges.
- `--level`: default to `campaign` unless the user asks for account-level totals, or ad-group/keyword granularity. Keyword-level queries return more rows and take longer — only use it when asked.

## Reading the output

On success, the script prints one JSON object to stdout:
```
{ "meta": { "store", "customerId", "level", "dateRange", "currency", "rowCount" }, "rows": [...] }
```
Each row includes `impressions`, `clicks`, `cost`, `conversions`, `conversionsValue`, `ctr`, `avgCpc`, `roas` (null when cost is 0), plus identifying fields for the chosen level (e.g. `campaignName` at campaign level, `keyword`/`matchType` at keyword level).

**Currency**: `meta.currency` is the Google Ads account's own billing currency (an ISO code like `GBP` or `USD`) — cost/revenue figures are in that currency, never assume USD. Always state the currency explicitly when presenting numbers. If the user gives you figures in a different currency (e.g. a Shopify P&L in USD while the Ads account bills in GBP), convert before comparing — don't silently mix currencies. eiderisofficial's Google Ads account bills in GBP (see `stores/eiderisofficial/context.md`).

**Conversion reporting lag**: conversions can take up to ~1-3 days to fully post (click-through attribution windows + processing delay) — the most recent 1-3 days of any date range, especially the current day, will under-report real conversions/value. Never conclude a campaign is "underperforming" or "under-attributing" from a range that includes today or yesterday without flagging that those days aren't settled yet; re-check after the lag window clears before treating a recent-day dip as real.

On failure, the script prints `{"error": "...", "details"?: ...}` to stderr and exits non-zero.

Never dump the raw JSON to the user. Instead:
1. Present a compact table of the most relevant rows (e.g. sorted by spend, which the script already does).
2. Summarize: total spend, total conversions, blended ROAS, and call out standout performers or underperformers (e.g. high spend + low ROAS, unusually high CTR/CPC).
3. If the user asked a comparative or diagnostic question ("what's underperforming", "where should I cut spend"), lead with the answer, not the raw numbers.

## Building on the store's knowledge

If this analysis surfaced something durable — a pattern, a decision the user made, an open question worth revisiting, a new product line/market showing up in campaign names — propose adding a dated bullet to that store's `Learnings log` in `stores/<store>/context.md` (newest entry first) and add it if the user agrees. Don't log routine numbers that will just be re-pulled next time; only log what's worth remembering the next time this store's ads are analyzed. This is how the store's context file grows into a real knowledge base over time instead of staying a one-time snapshot.
