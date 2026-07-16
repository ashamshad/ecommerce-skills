# eiderisofficial.com (Eideris)

Reference context for this store — read this before analyzing or advising on any data pulled by the skills in this repo, so recommendations are grounded in the actual niche/business rather than generic ecommerce advice.

## Niche

Bamboo bedding — sheets, duvet covers, pillowcases, sheet sets.

## Markets

US and UK (inferred from Google Ads campaign naming, e.g. `US | Shopping | Bedding`, `UK - Shopping - All Bedding`).

## Currency

The Google Ads account (customer ID 325-421-9446) bills in **GBP**, timezone `Europe/London`. The user's own P&L tracking is in **USD**. Always convert before comparing the two — don't assume Ads figures are already USD (this caused a real, now-fixed mislabeling bug in `campaign-report.js`, which now returns `meta.currency`).

## Product lines observed

Confirmed from live Shopping/PMax product-level data (2026-07-17, 255 product variants seen): mattress toppers, fitted sheets, flat sheets, duvet covers, duvet cover sets, complete bed sets, sheet sets, pillowcase sets, towel sets, comforters — sold across multiple sizes (twin through super king/California king) and colors (e.g. Graphite, Oat, Eucalyptus, Rose Clay, Mist, Coastal Blue, White). Brand name on listings: "EiderWeave". Feed is Shopify-sourced, GB market (`shopify_gb_...` product IDs).

## Brand / positioning

_TBD — add notes on target audience, price tier, brand voice, and differentiators (e.g. the sustainability/eco angle of bamboo fabric) as they become clear from conversation or data._

## Competitors

_TBD_

## Seasonality

_TBD — bedding often has seasonal patterns (back-to-school, holiday gifting, colder-weather "sheet season"). Worth tracking once more historical data has been pulled._

## Learnings log

Dated, append-only notes. Add a bullet whenever a data pull or analysis surfaces something durable worth remembering — not every number, just patterns, decisions, or open questions. Newest first.

- **2026-07-17** — Deep-dive on `US-Catch All-Pmax-NC` (campaign ID 23996159652), live 12 days (started 2026-07-05). The reported "4 conversions / $920 / 2.73x ROAS" is inflated exactly 2x by duplicate conversion actions — "Purchase" and "Google Shopping App Purchase" both fire for the same 2 real orders (Bamboo Towel Set – Duo Oat, ~$326; Mattress Topper king, ~$134), confirmed by matching product-level values between the two actions. **Real performance: 2 conversions, ~$459.80 revenue, ~1.37x ROAS, ~$168 CPA** (vs. $336.77 spend). Bidding is Maximize Conversions with no target CPA (appropriate given the low volume — don't switch to Target ROAS/CPA until conversion volume is much higher). Budget is $25/day but actual spend hit ~$47-49 (~1.9x) on the 4 best-traffic days — likely budget-constrained on the days that matter, but hold off raising it until conversion tracking is fixed. All 255 product variants sit in one undifferentiated asset group ("Catch All - No Feed - Catch All") with no segmentation by product tier/margin. **Action items**: (1) mark one of the two duplicate conversion actions Secondary in Conversion Actions settings — highest priority, corrupted bidding signal; (2) let ~2 more weeks of clean data accumulate post-fix before revisiting budget/bidding; (3) consider splitting the catch-all asset group into 2-4 tiers by product category/margin so Google has signal on which products matter most. Open question from earlier: real breakeven ROAS/gross margin still unknown — needed to give a definitive profit verdict on this campaign.
- **2026-07-17** — Reconciled the PMax deep-dive against the user's own weekly Shopify P&L (Sales $613.66 / COGS $231 / Google Ads $270 / Shopify fees $30.68 / Net profit $81.98 / Net margin 13.36% for 05/07–12/07). Found and fixed a real bug: `campaign-report.js` wasn't reporting currency, and the account bills in **GBP** while the user's P&L is in **USD** — the raw £223.48 Ads spend for that week converts to exactly $270.00 (implied rate ~1.2081), matching the user's table and resolving what looked like a spend discrepancy. Converting the de-duplicated real revenue (£459.80 → ~$555.42) also resolves the earlier "Sales vs. Ads-attributed revenue" gap down to a normal ~$58 (organic/other channels), not a tracking gap. **Verdict using the store's own COGS/fee ratios**: week 1 alone was roughly breakeven (+$48.59 net); the full 12-day run to date (including 4 more spend days with no new conversions) is at an estimated -$88.28 net loss. Script fix: `campaign-report.js` now always includes `meta.currency` — every future analysis should state currency explicitly and never assume USD.
- **2026-07-17** — First Google Ads pull (campaign level, last 30 days): only 1 of 5 campaigns is active — `US-Catch All-Pmax-NC` (Performance Max), which is driving all recent spend/conversions (headline ROAS later found to be inflated, see entry above). The other 4 (`Sheet Set Campaign`, `Standard Search`, `US | Shopping | Bedding`, `UK - Shopping - All Bedding`) are paused with zero recent activity. Open question for the user: are these paused intentionally, or is there upside in reactivating any of them (especially the UK Shopping campaign, since there's no other UK-specific activity currently running)?
