# ecommerce-skills

Claude Code skills for marketing/ecommerce optimization across configured stores, including Eideris, TheDrenn, and Too Shiny For Ya.

Each skill lives under `skills/<name>/` (a `SKILL.md` + `scripts/`) and is made available to Claude Code by symlinking it into `~/.claude/skills/<name>`. Shared credential loading, output formatting, and date-range helpers live in `lib/` and are reused by every skill. Each store's business/niche context lives in `stores/<store>/context.md` and is reused by every skill too.

## Skills

- `skills/google-ads-report` — Google Ads campaign/ad group/keyword performance (spend, impressions, clicks, conversions, ROAS, CTR, CPC).
- `skills/shopify-sales-report` — Shopify order/sales performance (gross/net sales, discounts, refunds, AOV, new vs returning customers, top products by revenue).
- `skills/growth-review` — no script of its own; orchestrates the two skills above for the same period and gives an honest, cross-channel marketing/ecommerce verdict (blended ROAS reconciled against Ads-reported ROAS, blended CAC, week-over-week trend, ranked next actions). Start here when the ask is "how's my store/campaign actually doing," not a single-metric pull.
- `skills/pl-report` — combines the two skills above into a weekly P&L **CSV file** (one row per week: gross/net sales, COGS, gross profit/margin, ad spend, blended and Ads-reported ROAS, CAC, net-profit estimate). Supports `--exclude-order` for real orders that shouldn't count (e.g. the storeowner testing their own checkout).
- `skills/shopify-cogs-import` — the one write skill in this repo outside of publishing state: imports a per-variant COGS CSV into Shopify's cost-per-item field (dry run by default, requires explicit `--apply` and an explicit `--fx-rate`). `eiderisofficial` has this populated as of 2026-07-27; `shopify-sales-report` doesn't use it yet (still revenue-only) — see that skill's SKILL.md.
- `skills/okendo-social-proof-import` — fetches a store's Shopify catalog and generates one Okendo review-import CSV per product, sized/rated for social proof (average > 4.5, not all 5-star). Requires the sibling `okendo-csv-reviews-generator` package to be built.

## One-time setup (first machine / first provider)

1. `npm install`
2. Copy `.env.example` to `.env` and `config/accounts.example.json` to `config/accounts.json`, then fill in real values.
3. Google Cloud Console: create/select a project, enable the "Google Ads API", and create an OAuth 2.0 Client ID of type **Desktop app** → put its client ID/secret in `.env`.
4. Google Ads UI (Tools & Settings > API Center): generate a developer token → put it in `.env`.
5. Run `node skills/google-ads-report/scripts/auth/get-refresh-token.js` once, follow the printed URL, and paste the resulting refresh token into `.env`.
6. Fill in the real Google Ads customer ID for at least one store (and the shared MCC `login_customer_id`, if applicable) in `config/accounts.json` / `.env`.
7. Symlink the skill so Claude Code can see it: `ln -s "$(pwd)/skills/google-ads-report" ~/.claude/skills/google-ads-report`.

Steps 3–5 are per Google login, not per store — if all your stores' ad accounts sit under one Google login/MCC, you only do this once, ever. New provider (GA4, Meta Ads, etc.) means repeating the credential-gathering step for that provider only.

**Shopify** (for `okendo-social-proof-import`, `shopify-sales-report`, `growth-review`): add `shopify.shopDomain` to `config/accounts.json` and set `SHOPIFY_<STORE_KEY>_CLIENT_ID` / `SHOPIFY_<STORE_KEY>_CLIENT_SECRET` in `.env`, uppercasing the store key and replacing punctuation with underscores. For example, TheDrenn uses `SHOPIFY_THEDRENN_CLIENT_ID` and `SHOPIFY_THEDRENN_CLIENT_SECRET`. If existing variables use a shorter name, set `shopify.credentialPrefix` in the account entry; Too Shiny For Ya uses `TOOSHINY` for `SHOPIFY_TOOSHINY_CLIENT_ID` and `SHOPIFY_TOOSHINY_CLIENT_SECRET`. These are the client credentials for that store's Shopify custom app. The original `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` remain supported for `eiderisofficial` only. The Okendo skill also requires the sibling `../okendo-csv-reviews-generator` package to be built (`npm run build` there).

Release an app version with the required scopes and install that app on the exact `.myshopify.com` shop in `config/accounts.json`. Creating the app and adding credentials to `.env` alone does not install it. The client credentials grant used here requires the app and shop to be in the same Shopify organization.

**Shopify Admin API access scopes** — set in Partner/Admin Dashboard → your app → Configuration → Admin API access scopes:
- `read_orders` — required for `shopify-sales-report`/`growth-review` (order revenue, discounts, refunds, line items). Already granted for eiderisofficial's app as of 2026-07-26 (verified live: `read_customers,write_metaobjects,read_orders,write_products,write_publications`).
- `read_customers` — optional; enables new-vs-returning customer breakdown. Already granted for eiderisofficial. Without it, `shopify-sales-report` still reports sales totals but flags `customerDataAvailable: false`.

## Store access for agents

Skills open stores through `lib/shopify.js` (`openShopify`) and `lib/google-ads.js` (`openGoogleAds`). They work the same way on every machine:

- **On the server**, agents have a token in `~/.config/norvello/connections.json` and no store logins. Requests go through the Norvello connections service (see `norvello-commerce/docs/connections.md`), which only allows reads and logs every request. Scripts that change a store stop at their first change with "Only queries are allowed".
- **CJ on the server:** `node scripts/cj-orders.js --store <store> [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--json out.json]` gives a store's CJ order costs (products, shipping, total charged) by the month paid, through the connections service (needs the `cj:read` grant; no customer details). `--order DR1133` shows what CJ sent for one order: the CJ variant (colour and size), SKU, quantity, price and tracking. CJ product search and prices (`cj-cogs.js`, sourcing) still need `CJ_API_KEY` and work on the Mac only.
- **On a machine without a token** (the Mac), the logins in `.env` are used, as before.

Any agent can read store data with the `norvello` command (`bin/norvello.js`):

```sh
norvello stores
norvello shopify thedrenn '{ orders(first: 5, reverse: true) { nodes { name totalPriceSet { shopMoney { amount } } } } }'
norvello ads thedrenn "SELECT campaign.name, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_7_DAYS"
```

It only allows queries, on every machine. To change a store, an agent on the server proposes the change, and nothing changes until a person approves it on the Hub's Approvals page:

```sh
norvello propose thedrenn changes.json   # {"summary": "Why", "changes": [{"id": "gid://shopify/ProductVariant/1", "field": "variant.price", "value": "24.99"}]}
norvello proposal <id>                   # status, and each change's result once decided
```

The service reads the current values from the store itself, and the answer includes a link to review the proposal. The fields that can be proposed are listed in `norvello --help`.

Google Ads rows use the REST API's shape: camelCase fields, enum names, and int64 values (such as `costMicros`) as strings.

A store whose Ads account isn't under the shared manager account sets `"loginCustomerId": null` in its `googleAds` entry in `config/accounts.json` (Too Shiny does).

## Adding a new store

1. Add an entry to `config/accounts.json` with that store's account ID(s) per provider (e.g. `"newstore": { "shopify": { "shopDomain": "newstore.myshopify.com" } }`). Add only providers the store uses.
2. Create `stores/<newstore>/context.md` (copy the structure from `stores/eiderisofficial/context.md`) with whatever niche/brand/market info is known, marking the rest `TBD`.
3. For Shopify, add that store's app credentials to `.env` using the variable names above. If the store's ads account is under a different Google login than the existing MCC, it will need a separate refresh token — see `skills/google-ads-report/scripts/auth/get-refresh-token.js`.

## Adding a new skill (new data source)

1. Create `skills/<name>/SKILL.md` + `skills/<name>/scripts/`, following `skills/google-ads-report` as the template.
2. Reuse `lib/config.js` for credentials/account lookup, `lib/output.js` for the JSON envelope convention, `lib/dates.js` for date validation — don't reinvent these per skill.
3. Have the new `SKILL.md` read `stores/<store>/context.md` the same way, and propose learnings-log entries the same way, so all skills build the same shared knowledge base per store rather than siloed context per data source.
4. Symlink it: `ln -s "$(pwd)/skills/<name>" ~/.claude/skills/<name>`.

## Store context & niche knowledge

`stores/<store>/context.md` holds durable, human-readable business context for that store — niche, product lines, markets, brand positioning, competitors, seasonality — plus a dated **Learnings log** that skills append to when an analysis surfaces something worth remembering (a pattern, a decision, an open question). This is what keeps the toolkit's knowledge of each store's niche compounding over time instead of resetting with every conversation: read the file before analyzing that store's data, and propose an addition to the log after, rather than treating every session as a blank slate.

## Troubleshooting

### eiderisofficial — duplicate Google Ads conversion tracking

Discovered 2026-07-17: two conversion actions, **"Purchase"** and **"Google Shopping App Purchase"**, were both firing for the same real orders on the `US-Catch All-Pmax-NC` campaign, doubling reported conversions/revenue and feeding inflated signal to Maximize Conversions bidding. Full write-up in `stores/eiderisofficial/context.md`'s Learnings log.

**How to verify the fix actually landed** (a marketing manager reported fixing it, but an API check on 2026-07-17 showed no change yet — both actions still `ENABLED` with the same primary/counted status as before):

1. **Google Ads UI**: Tools & Settings (wrench icon) → Measurement → Conversions. Find "Purchase" and "Google Shopping App Purchase" — one of them should now show as **Paused/Removed**, or show as **not counted in "Conversions"** (Secondary). If both still show as active and counted, the fix hasn't taken effect at the account level.
2. **Ask what was actually changed and where** — if it was a website/tag-level fix (e.g. removing a duplicate tracking snippet) rather than an Ads-side settings change, step 1 won't show anything different; it'll only show up in the next real order's data.
3. **The real proof**: the next actual order. Ask Claude to pull the conversion-action breakdown for that order's date — a genuine fix means the order shows up as **one** conversion (from one action), not duplicated across both.

## PayPal tracking sync

`scripts/paypal-sync-tracking.js` (client in `lib/paypal/`) adds Shopify fulfillment tracking numbers to the matching PayPal transactions for stores with a `paypal` entry in `config/accounts.json` (TheDrenn → Noverllo Commerce). It only touches transactions confirmed to exist in that PayPal account, skips tracking PayPal already has, uses CJ's tracking status (when `CJ_API_KEY` is set) to skip orders still "Processing" at CJ and to send the last-mile carrier's number for shipped CJPacket parcels, and is a dry run unless given `--apply --orders "#1001,#1002"`. Creds: `PAYPAL_<credentialPrefix>_CLIENT_ID` / `_CLIENT_SECRET` in `.env`; the PayPal app needs the "Transaction search" feature enabled.

```
node scripts/paypal-sync-tracking.js --store thedrenn --start 2026-09-01 --end 2026-11-15
node scripts/paypal-sync-tracking.js --store thedrenn --start 2026-09-01 --end 2026-11-15 --apply --orders "#1042,#1047"
```
