# Market Expansion Strategy — US CPC Question & New Markets

**Date:** 2026-08-01
**Status:** Discussion outcome ahead of marketing lead meeting — decisions pending

## The original question

Marketing lead's premise: US CPC is too high to scale, so consider shifting focus to new markets instead of increasing US budget. Signal cited: 1 sale in Finland, 1 in Italy, a few in UK (organic, no campaigns run), plus Poland flagged as a "booming ecommerce" market worth considering.

## Finding 1: the "US CPC too high" premise doesn't hold up against real data

Pulled actual account data (July 1 – Aug 1) for US-Catch All-Pmax-NC:
- Avg CPC: **£1.66** (~$2.00) — not unusually high for bamboo bedding in the US
- Conversion rate: 431 clicks → 9 conversions = **2.1%** (normal for ecommerce)
- Real CAC trend (prior 4-week analysis): £80 → £185 → £64 → £39, i.e. **improving**, not stuck

What's actually still broken: the campaign has **zero audience signals and zero search themes** configured (confirmed via API, unchanged since first flagged 2026-07-17), running on a $25/day budget. "US is hard to scale" more likely means "this campaign hasn't been given the inputs PMax needs to scale," not that the US market itself is too expensive.

**Open item**: marketing described this as a deliberate "feed only / listing groups only" PMax setup, which would explain the minimal creative assets (2 descriptions, 2 images, no video/logo). But the campaign's actual serving data shows ~13% of last month's spend (£76) went to Display Network — a true listing-groups-only campaign shouldn't serve there at all. Needs marketing to confirm in Settings whether that toggle was actually applied (it's creation-time-only, can't be changed retroactively). If it wasn't applied, the missing creative assets are a real gap worth fixing, not a moot point.

## Finding 2: UK isn't a new market — it's an abandoned one

You already have GBP billing, a GB-sourced product feed, real organic UK sales, and a fully-built `UK - Shopping - All Bedding` campaign that's been paused since before mid-July (flagged as an open question on 2026-07-17, never resolved). This is a lower-risk expansion than Finland/Italy/Poland/Germany: no translation, no new currency/payment/legal setup, proven demand already.

**Caveat found 2026-08-01**: the campaign has 66 separate product-group partitions under one ad group, not a single broad "all products" bucket. The underlying feed (`feed_label: GB`) is live and current, but some of those 66 partitions may be scoped to the old Bamboo Lyocell-era product line and could now match nothing. **Before reactivating**: review Campaigns → UK Shopping → Product groups in the UI; if partitions look product-specific/stale, simplify back to one catch-all group.

## Finding 3: new-market keyword research (Google Keyword Planner, manual UI pulls)

Real, measured US CPC (£1.66) fell inside Keyword Planner's own estimated range for "bamboo sheets" (£0.93–£4.10) — good calibration, gives real confidence in the estimates below for markets with no historical data of our own.

Core term per market (all bamboo-specific, all in GBP — no conversion needed, Keyword Planner reports in account currency):

| Market | Term | Monthly searches | Top-of-page bid |
|---|---|---|---|
| USA | bamboo sheets | 50,000 | £0.93 – £4.10 |
| UK | bamboo bedding | 5,000 | £0.36 – £1.53 |
| **Germany** | **bambus bettwäsche** | **5,000** | **£0.53 – £2.01** |
| Finland | bambulakanat | 500 | £0.40 – £1.48 |
| Poland | prześcieradła bambusowe | 500 | £0.13 – £0.45 |
| Italy | lenzuola di bambù | 500 | £0.04 – £0.61 |

**Ranking of the 4 new markets by real opportunity:**
1. **Germany** — matches UK's search volume almost exactly (10x Finland/Italy/Poland), with 94 distinct bamboo-related keyword variations covering the full product line (sheets, pillowcases, comforter, pillow). This is a genuine second UK-sized opportunity, not a small test.
2. **Poland** — 116 total keyword ideas found, decent breadth, cheapest CPC of the three smaller markets.
3. **Finland** — confirmed real (broadening the seed list surfaced volume that a too-formal initial phrasing had missed), but still small (500/mo).
4. **Italy** — thinnest data of all six markets pulled; only the core term confirmed with meaningful volume.

Full keyword CSVs and analysis: `stores/eiderisofficial/keyword-research/`. Known limitation: these are Google's forecasted top-of-page bid ranges, not live auction data — directionally trustworthy given the US calibration check, but a real pilot budget is still the only fully reliable signal.

## This week's plan

| Market | Action | Budget | Why |
|---|---|---|---|
| US | Add audience signals (see `audience-signals-recommendation.md`), no budget change | $25/day (unchanged) | Only campaign with real performance history — fix targeting before touching spend |
| UK | Review/fix the 66 listing-group partitions, then reactivate | £10-15/day (below US parity initially) | Proven market, but needs a relearning period post-pause and confirmation the fix worked before scaling to full budget |
| Germany | No ad spend — prep only: translation (Shopify Translate & Adapt or Weglot/Langify, not a bolt-on auto-translate widget), local payment methods (PayPal, Klarna, SEPA), Impressum page (legally required), Widerrufsrecht/return policy | $0 | Strongest new-market signal, but running paid traffic to an unlocalized, non-compliant, card-only storefront would waste the spend testing the wrong thing |
| Poland / Finland / Italy | Hold | $0 | Don't split attention four ways when Germany is the clear priority; revisit once Germany pilot has real data |

Net effect: total weekly spend moves from ~$175/week to roughly **$245-280/week** — a measured step up, not the ~3x jump that adding UK and Germany at full $25/day each would have caused.

## Open items carried forward

- Confirm with marketing whether "Listing groups only" was actually toggled on the US PMax campaign
- Fix/verify UK's 66 listing-group partitions before reactivating
- Push audience signals live once approved (drafted, not yet pushed)
- Customer Match list: needs privacy policy updated to disclose ad-data usage first
- Germany storefront prep: translation, PayPal/Klarna/SEPA, Impressum, Widerrufsrecht
- Get real pilot budget numbers once Germany is storefront-ready
- Google Ads API Basic Access application: submitted, pending Google's review
