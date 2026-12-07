# tooshinyforya.com

Reference context for this store — read this before analyzing or advising on any data pulled by the skills in this repo, so recommendations are grounded in the actual niche/business rather than generic ecommerce advice.

## Niche

Fountain pens and writing accessories, confirmed by the current storefront and Shopify orders.

## Markets

Google Ads: US only (account 196-612-8901, billed in USD). Meta: US plus a separate EU/UK/CA/Nordics catalog ad set (ad account 816711721838138, billed in EUR).

## Product lines

Fountain pens, rollerball and ballpoint pens, ink and cartridges, and pen sets. Confirmed from Shopify orders in the 90 days ending 2026-11-07.

## Brand / positioning

_TBD_

## Competitors

_TBD_

## Seasonality

_TBD_

## Learnings log

Dated, append-only notes. Add a bullet whenever a data pull or analysis surfaces something durable worth remembering — not every number, just patterns, decisions, or open questions. Newest first.

- **2026-12-06 — Weekly Google Ads review (29 Nov–5 Dec); Silver Gold Levitation pen excluded.**
  - **Results:** $141.82 spent, 5 purchases, $243.76, ROAS 1.72, so at the ~1.67 break-even. Since the 24 Nov filter rebuild (25 Nov–5 Dec): $218.29, 8 purchases, ROAS 1.51. Before the rebuild (11–24 Nov) ROAS was 0.66. All 5 conversions match Shopify orders (#51947, #51951, #51985, #51986, #51992). #51994 came from a free listing.
  - **Google is not where the store's sales come from:** Meta paid brought 44 of 60 orders last week, Google ads 5.
  - **Products:** Google buyers are gift and novelty shoppers (Levitation stainless, 4-in-1 Multifunction, Gravity Sensor, Feather Dip + Wax Seal kit, Kaco Retro; average order ~$40). The Shopify best-sellers get almost no Google exposure: Black Forest Titanium ~300 impressions and 0 clicks in 11 days, with Vatallus, Picasso, Atlantis and the Black Forest Rollerball under 70 each. Signature pens got ~$9 in 11 days. Spend is spread over ~200 products.
  - **Impression share:** 27%, with 73% lost to rank and 0% to budget, so a bigger budget would mostly buy more of the long tail. Mobile is 78% of spend (ROAS 1.40 vs desktop 1.97 since the rebuild).
  - **Decision:** no budget increase for now. Proposed but not approved yet: a separate best-sellers feed-only campaign at $10/day, paused by 20 Dec if ROAS is below 1.2. Keep max conversion value with no target ROAS until ~15–20 conversions a month, then try target ROAS ~170%.
  - **Change made 2026-12-06 (owner-approved, via API):** excluded the 3 variants of "Magnetic Levitation Silver Gold Multi-Functional Office Signature Pen" ($24, 22 clicks, 0 sales in 30 days) under the Pens (982) node of Asset Group 1. To roll back, remove listing-group filters `6772021338~15667801464`, `~15678017918` and `~15678017921`. The Stainless Steel Levitation pen stays included.
  - **API access:** query this account without `login_customer_id` (it is not under the MCC). The shared refresh token was renewed by the owner on 2026-12-06 after an `invalid_grant`.
- **2026-11-30 — Google Ads conversions are real purchases.**
  - **What "Conversions" counts:** only the "Wetracked - Google" purchase action (primary, counts every purchase). These are secondary and only show in "All conversions": GA4 purchase, GA4 page_view/view_item, the Google Shopping App events, and ATC (WeTrack).
  - **All conversions is mostly page views:** thousands a week. Ignore it for performance.
  - **Bidding is effectively purchase-only:** the campaign's goal list includes page view, add to cart and begin checkout, but none of those categories has a primary action. No change needed.
  - **All 11 Google-reported purchases (11–29 Nov) match real Shopify orders.** Shopify strips click IDs from landing pages, and ad and free-listing orders both show `google/product_sync/sag_organic`. So match them on product and value via `shopping_performance_view`. Google-tagged orders that Ads doesn't credit (#51814, #51865, #51901, #51957) are likely free listings.
  - **11–24 Nov:** $286.60 spent, 6 purchases, $190.41, ROAS 0.66.
  - **25–29 Nov (after the 24 Nov filter rebuild):** $97.12 spent, 5 purchases, $185.75, ROAS 1.91. That's above the ~1.67 break-even, but it's only 5 orders and includes the Black Friday weekend. Keep the 15 Dec review.
- **2026-11-29 — Signature pen photo clean-up (TS nib on every photo).** The status, the 44 photos still to replace, and the Codex + upload method are in `images/signature-pens/README.md`. 6 photos have been replaced live (Hero, Aurora Steel, Black Forest).
- **2026-11-24 — Google Ads audit of PMAX_Feed_Pens; product filter rebuilt.**
  - **Account access:** Too Shiny's Ads account (196-612-8901) is *not* under the MCC. `campaign-report.js` always sends the MCC as `login_customer_id`, so it fails for this store. Query it directly without a login customer ID, or link it under the MCC. The owner's Gmail was upgraded from Read only to Standard on 2026-11-24. The Ads admins are support@tooshinyforya.com and an ecomvest.io (agency) user, so coordinate with the agency before editing.
  - **Results, 11–24 Nov (feed-only PMax, $20/day, maximise conversion value with no target ROAS, limited by budget):** $279 spent, 6 orders, $190 in sales, so ROAS 0.68. That's a $46.50 cost per order against a $32 average ad order. About 78% of spend went to mobile (ROAS 0.56). Google conversions tie out with Shopify: 6 orders / ~$203 credited to `google/product_sync`. The only primary conversion action is "Wetracked - Google"; the large "all conversions" number is page views. The store was flat at ~$5k per fortnight, about 70% from Meta paid on last click and only about 4% from Google. Earlier Google campaigns (2025–May 2026) spent ~$1,380 for ~$430 in sales.
  - **Root cause:** the listing-group filter used product type = "fountain pens" / "ballpoint pens". Shopify product types are a mess: 71 different values across 396 active products, 110 blank, 83 "Home", and many long "Office Supplies > …" strings. So only 55 of ~240 pen products could show, and almost none of the actual best-sellers.
  - **Change made 2026-11-24 (via API, approved by owner):** the filter now uses Google product category. Office Supplies › … › Pens & Pencils › **Pens** is included, minus 7 holder/case/refill variants. Multifunction pens (retired category 6067) are included. Named items are included for 3 feather pen sets (in Pen & Pencil Sets), the Twisted Glass Dip Pen and Micron Needle Pen Set (in retired category 2591), and 2 Starry Sky glass dip pen variants (Google files them under Craft Paint, Ink & Glaze). Result: ~242 pen products eligible. The rollback definition is in `../tmp/tooshiny_pmax_pens_filter_ROLLBACK_2026-11-24.json` and the per-pen table in `../tmp/tooshiny_pmax_pens_filter_before_after.csv` (paths relative to the repo's parent folder).
  - **Decision rule:** re-review around **2026-12-15**. If Google-reported ROAS is still below ~1.2, pause; if it's above breakeven, raise the budget 20–30% a week. Gross margin is still unknown (no cost-per-item in Shopify), so breakeven ROAS isn't set yet; ask the owner.
  - **Open items:**
    - (1) ~~Switch location targeting to "presence"~~ **Done 2026-11-24.** The positive location option changed from Presence or interest to Presence. Only ~2% of spend ($6.28, 0 conversions) had come from interest-only matches.
    - (2) Shopify product-type cleanup, down to ~8 values. None of the 54 smart collections use product type, so collections are safe. Not done yet, pending a Meta check.
    - (3) The Meta product set "Nebula Premium Retractable Fount…", used by the biggest Meta ad set (Premium Retractable_Advantage+, €2,166 and 103 purchases in the last 30 days), has an unknown filter. The owner's login shows "No access" on catalog TooShinyForYa (707385201315759). Check whether it filters on product type before the cleanup. The other active Meta ad sets use "All Products" or no catalog.
    - (4) Pens missing from the Google feed: Nebula SmoothScribe, Nebula Viridian, Navy Blue & Gold Executive Ballpoint, Kawaii Sakura Gel Pen Set, and the "Buy 5 pens at the price of 4" bundle.
    - (5) 5 Enchanted Quill variants are categorised only as "Office Supplies"; 1 SteelGuard "Tactical" variant is flagged under Google's weapons policy; 27 of 80 "Bestsellers" collection products are Drafts.
    - (6) The Meta "TSG - US - Catalog (CBO)" active ad set targets CA/EU/UK/Nordics, not the US, despite its name.
    - (7) There was a pre-existing unpublished Meta draft at the time of the check.
