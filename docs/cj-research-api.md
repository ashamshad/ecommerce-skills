# CJ research API

Read-only CJ catalogue research and landed-cost quotes for any configured Shopify store. The CJ client, price model, matching rules and Shopify catalogue adapter are separate modules in `lib/cj/`, so new research workflows can reuse them.

## Setup

Set `CJ_API_KEY` in `.env`. Shopify stores use their existing `config/accounts.json` entry and store-specific credentials. `CJ_RESEARCH_API_TOKEN` protects HTTP endpoints when set; it is required if binding outside loopback. Keep the service behind a trusted network or reverse proxy with HTTPS for remote use.

```sh
npm run cj:api
```

The default binding is `127.0.0.1:8787`. Routes are versioned and store-scoped:

| Route | Purpose |
| --- | --- |
| `GET /health` | Service health |
| `GET /v1/cj/image-search?url=https%3A%2F%2F...` | Reverse-search CJ using a public product image; store-independent and used by the Chrome extension |
| `GET /v1/stores/{store}/catalog?collection=home-living&sourceHost=www.sansoti.com` | Read the store's selected Shopify products and variants |
| `GET /v1/stores/{store}/cj/search?q=...&size=20&page=1` | Search CJ listing candidates |
| `GET /v1/stores/{store}/cj/image-search?url=https%3A%2F%2F...` | Reverse-search CJ using a public product image; CJ account Level 3 required |
| `GET /v1/stores/{store}/cj/product/{cjSkuOrPid}` | CJ product and variant listing prices |
| `GET /v1/stores/{store}/cj/quote/{cjVariantSku}?destination=PL&origin=CN&service=CJPacket%20Ordinary&currency=PLN&multiplier=3` | Shipping, estimated landed cost and optional model price for one unit |

The `store` key must exist in `config/accounts.json`. CJ credentials are currently shared; a per-store CJ account can be added later without changing routes. The API has no Shopify write route.

CJ's image endpoint returns HTTP 200 with business code `401` for accounts without image-search access. The API maps that to HTTP 403 with a clear message. This endpoint accepts a public HTTPS image URL and returns CJ product summaries; it does not verify variant compatibility. The current CJ key returned this Level 3 access error on 17 October 2026, but succeeded in a live test on 6 November 2026.

## Full store audit

```sh
npm run cj:audit -- --store eiderisofficial --collection home-living \
  --source-host www.sansoti.com --destination PL \
  --output stores/eiderisofficial/reports/cj-price-audit-2026-10-17
```

The auditor selects live Shopify products by the `custom.source_product_url` metafield, then searches CJ for each. It writes `products.csv` for every product, `suggestions.csv` for matched variants, and `audit.json` with the full evidence. `checkpoint.json` allows a run to resume after interruption; entries are reused only when the variant prices and options, FX date and six-hour freshness window still match. Delete that file to force fresh quotes. A store-specific `stores/{store}/cj-confirmed-mappings.json` can hold verified Shopify-variant-to-CJ-SKU links; keep evidence with every link.

Generate an image-based review page from the audit JSON:

```sh
node scripts/cj-audit-review.js stores/eiderisofficial/reports/cj-price-audit-2026-10-17/audit.json
```

Title search produces *candidates*, not confirmed matches. A suggested variant from title/options alone is marked `title_and_options` and needs photo, material, pack-size and fulfilment review before use. Confirmed links are marked `confirmed`. Missing or ambiguous variants receive no price suggestion. The report never writes Shopify prices.

The illustrative target is **3 × (CJ variant listing price + one-unit shipping estimate)**. The result is converted with the ECB's dated EUR reference rates and rounded *up* to a .95 GBP or .99 PLN ending. The audit flags a material price difference at 10%. This multiple yields a 66.7% gross margin against those two costs before VAT, payment fees, ads, returns, packaging, and other expenses. CJ freight may change with destination address, product availability, warehouse, selected service and order composition. Review competitor prices and contribution margin before changing a selling price. The audit does not calculate or change compare-at prices. Poland may have fixed Shopify price-list rows, so base GBP changes alone would not update Poland.

Run focused tests with `npm run test:cj`.
