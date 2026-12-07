# Drenn: AliExpress and Temu sourcing brief

Prepared 2026-10-20. Research market: United Kingdom. The search-volume figures below are the merchant's earlier findings; they have not been refreshed. Existing-product counts are approximate title matches against the Shopify catalog snapshot captured 2026-10-18 (209 active products), so they are discovery signals rather than a full merchandising audit.

## Search queue

| Priority | Product family | Merchant's UK monthly searches | AliExpress / approved Temu search phrases | Active Drenn title matches | Why investigate |
| --- | --- | ---: | --- | ---: | --- |
| 1 | Knee-high boots | 60,500 | women's knee high boots; chunky knee high boots; flat knee high boots | 1 | Strong demand and thin range |
| 2 | Puffer jackets and gilets | 40,500 each | oversized puffer jacket; cropped puffer jacket; women's gilet; men's bodywarmer | 1 puffer; 0 gilets | Strong autumn/winter range gap |
| 3 | Quarter zips and bomber jackets | 49,500 each | oversized quarter zip; men's quarter zip sweatshirt; faux leather bomber jacket | 0 quarter zips; 2 bombers | Strong demand; test distinct silhouettes |
| 4 | Beanies and balaclavas | 33,100; 40,500 | ribbed beanie; knit balaclava; fleece balaclava | 0 each | Low ticket add-ons; watch sizing and fabric quality |
| 5 | Trainers | 135,000 | chunky trainers; retro trainers; platform trainers | 4 | Largest head term; compare styles against existing stock |
| 6 | Tracksuits | 74,000 | men's tracksuit; oversized tracksuit; women's matching tracksuit | 2 | Expand only where fabric and size charts are credible |
| 7 | Leather jackets | 60,500 | men's faux leather jacket; women's faux leather jacket; real leather jacket | 0 exact phrase | Verify material claims; avoid pricing genuine leather from faux-leather listings |
| 8 | Baggy and wide-leg jeans | 33,100; 18,100 | baggy jeans; wide leg jeans; washed baggy jeans | 2 each | Add washes/fits only if distinct from current products |
| 9 | Football shirts / vintage football shirts | 27,000; 8,100 | blank football jersey; retro football style shirt; mesh football jersey | 1 football title; 4 jersey titles | Source generic designs with original artwork; avoid club/brand counterfeits |
| 10 | Denim, varsity and quilted jackets | 27,000; 14,800; 18,100 | oversized denim jacket; varsity jacket; quilted jacket | 5 denim; 1 varsity; 2 quilted | Expand after higher-gap categories |

## Candidate evidence required before a draft import

For each distinct product, record supplier listing URL and ID, seller, as-of date, visible sold/order count and review count, rating, material, size chart, variant availability, UK delivery estimate and shipping cost, return terms, landed cost in GBP, and evidence of rights to use images/designs. Save screenshots or an authorized export for volatile sales and price figures. Treat marketplace “bestseller” labels as leads; compare actual product-level order/review data and recency. Verify the exact selected variant, since headline prices can represent a cheaper accessory or size.

Shortlist products only when they are visually on-brand, materially different from current Drenn listings, ship to the UK on acceptable terms, have a credible margin after VAT, shipping, returns and acquisition cost, and pass sample/quality review. Prefer a small draft capsule in Shopify before publishing. No product has been shortlisted or imported yet.

## Connection state and route

- An AliExpress Dropshipping app is approved with the `AliExpress-dropship` permission group Active. Its App Key, App Secret, access token, and refresh token are stored in the ignored local `.env`. The client reaches `https://api-sg.aliexpress.com/sync` using a DNS fallback when the local router fails to resolve the host. On 2026-10-21, `aliexpress.ds.feedname.get` listed 124 available feeds. The old sample name `DS bestseller` was not in that list; `DS_Sports-Clothing&Shoes` returned 6,786 total products, and the first page yielded 46 distinct products in `ali-fashion-feed-sample-2026-10-21.csv`. The earlier client also failed to parse the actual `traffic_product_d_t_o` response field; both issues are fixed. `aliexpress.ds.text.search` still returns `totalCount: 0` and unrelated `recommend` records for tested keywords, so it is not yet a dependable keyword-discovery route. No product has been shortlisted or imported. No Temu connection is available.
- The legacy Dropshipper API documents a `DS bestseller` recommendation feed that requires an authorized session. DSers supports AliExpress product discovery, import, stock and order sync. DSers also has an official MCP server with supplier keyword search, product detail and UK shipping quote tools. To use it in this AI session, DSers must be linked to Drenn **and** its MCP server must be connected to the AI client through DSers OAuth. DSers says MCP Connection is included with Advanced, Pro and Enterprise plans; Basic does not include it.
- Temu's UK terms require advance permission for commercial use of marketplace information and restrict crawling/scraping. Its official Shopify app is for listing a Shopify catalog **on Temu**. A third-party Shopify app, Cartifind, advertises Temu and AliExpress import by URL/extension, but that is a vendor claim, not confirmed Temu permission or a currently connected account. Its app listing requests broad Shopify customer, product, order and analytics access; review before installation.
- Recommended first connection: link Drenn and AliExpress in DSers, then connect DSers MCP (`https://ai.dsers.com/mcp`) to this AI client using OAuth. Verify the store is visible with the MCP `list_stores` tool before starting research. DSers does not list Temu as a supplier integration; Temu needs a separate authorized route. Then run the queue above and export product-level evidence for review.

## Direct read-only AliExpress client

The local prototype uses only `aliexpress.ds.feedname.get`, `aliexpress.ds.recommend.feed.get`, `aliexpress.ds.text.search`, and `aliexpress.ds.product.get`. It has no order, payment, or Shopify calls. It uses the current `api-sg` gateway and HMAC-SHA256 signatures. The `feeds` command lists available names and counts. The `feed` command defaults to `DS_Sports-Clothing&Shoes` and accepts another exact name through `--feed-name`. Its CSV includes the API's `lastest_volume` value (the field name in AliExpress's response); the exact time window for that metric is not specified in the API docs, so do not present it as monthly sales. The feed supports category IDs, not keyword search; `--match` filters returned titles locally. The text search may return generic recommendations even when `totalCount` is zero; the command refuses to write those as research results.

The Drenn app and authorization token are accepted by the current API gateway. AliExpress's [2024 platform announcement](https://developer.alibaba.com/docs/doc.htm?articleId=121124&docType=1&treeId=556) points to the current developer portal; the published Dropshipping feed reference still shows the old gateway. Keep the App Secret and session in the repository's ignored `.env` file, not in chat or committed files. Use a feed for discovery; inspect the current portal's text-search method reference before relying on keyword search:

```sh
node stores/thedrenn/aliexpress-research.js feeds

node stores/thedrenn/aliexpress-research.js feed --feed-name 'DS_Sports-Clothing&Shoes' --pages 3 --out stores/thedrenn/research/ali-sports-fashion.csv

node stores/thedrenn/aliexpress-research.js product --id 1005000000000000
```

The `.env` file needs `ALIEXPRESS_APP_KEY`, `ALIEXPRESS_APP_SECRET`, and an approved `ALIEXPRESS_SESSION`. The approved Drenn app's Authorization Information shows **OAuth2.0 Server-side**, a one-day access token, and a two-day refresh token. The local helper at `stores/thedrenn/aliexpress-authorize.js` generates an authorization URL on AliExpress's documented `api-sg` host and exchanges the code through `/auth/token/create`. It uses the registered `https://thedrenn.com/` callback: run `finish CALLBACK_URL` with the full redirected browser URL within the code's validity window. This flow was live-tested for the Drenn account on 2026-10-20. The helper stores tokens only in the ignored local `.env`. The API requests are signed in code; no browser cookies or password are used by the local client. The `--category-id` option restricts the feed when the relevant AliExpress category ID is known. Existing output files are not overwritten.

## Source links

- AliExpress new portal announcement: https://developer.alibaba.com/docs/doc.htm?articleId=121124&docType=1&treeId=556
- AliExpress application categories (seller focused): https://developer.alibaba.com/docs/doc.htm?articleId=120674&docType=1&treeId=727
- AliExpress legacy Dropshipper API: https://developer.alibaba.com/docs/api.htm?apiId=60366
- AliExpress older Affiliate API marked deprecated: https://developer.alibaba.com/docs/doc.htm?articleId=118934&docType=1&treeId=712
- DSers Shopify listing: https://apps.shopify.com/dsers
- DSers MCP setup, tools and plan limits: https://www.dsers.com/mcp-server
- Cartifind Shopify listing: https://apps.shopify.com/hff-products
- Temu UK terms: https://www.temu.com/uk/terms-of-use.html
- Temu's official Shopify app announcement: https://www.temu.com/about_temu/temu-expands-marketplace-access-shopify-businesses.html
- AliExpress bestseller feed parameters and response: https://developer.alibaba.com/docs/doc.htm?articleId=60366&docType=2&treeId=762
- AliExpress product detail API: https://developer.alibaba.com/docs/api.htm?apiId=60452
- AliExpress app key and secret: https://developer.alibaba.com/docs/doc.htm?articleId=120675&docType=1&treeId=727
- AliExpress legacy Dropshipping OAuth requirements: https://developer.alibaba.com/docs/doc.htm?articleId=108103&docType=1&treeId=502
