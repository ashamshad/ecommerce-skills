import { openShopify } from '../shopify.js';

async function query(shop, document, variables = {}) {
  const result = await shop.graphql(document, variables);
  if (result.errors?.length) throw new Error(`Shopify GraphQL: ${JSON.stringify(result.errors)}`);
  return result.data;
}

export async function loadStoreCatalog(store, { collectionHandle, sourceHost } = {}) {
  if (!/^[a-z0-9_-]+$/.test(store)) throw new Error('Invalid store key');
  if (!collectionHandle) throw new Error('collectionHandle is required');
  const shop = await openShopify(store);
  const products = [];
  let cursor = null;
  do {
    const data = await query(shop, `query CjResearchProducts($cursor: String, $handle: String!) {
      collectionByHandle(handle: $handle) {
        products(first: 100, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id handle title status templateSuffix productType tags
            sourceUrl: metafield(namespace: "custom", key: "source_product_url") { value }
            featuredMedia { ... on MediaImage { image { url } } }
            variants(first: 250) { pageInfo { hasNextPage } nodes { id title sku price compareAtPrice selectedOptions { name value } } }
          }
        }
      }
    }`, { cursor, handle: collectionHandle });
    const connection = data.collectionByHandle?.products;
    if (!connection) throw new Error(`Collection ${collectionHandle} not found in ${store}`);
    if (connection.nodes.some((p) => p.variants.pageInfo.hasNextPage)) throw new Error('Product with >250 variants needs pagination');
    products.push(...connection.nodes);
    cursor = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (cursor);
  const selected = sourceHost ? products.filter((p) => {
    try { return new URL(p.sourceUrl?.value).hostname === sourceHost; } catch { return false; }
  }) : products;
  const marketData = await query(shop, `query CjResearchMarkets {
    shop { currencyCode }
    markets(first: 50) { nodes { name catalogs(first: 20) { nodes { id title priceList { id currency } } } } }
  }`);
  return { store, shopDomain: shop.domain, currency: marketData.shop.currencyCode, products: selected,
    catalogs: marketData.markets.nodes.flatMap((m) => m.catalogs.nodes.map((c) => ({ market: m.name, ...c }))),
    _shop: shop };
}

export async function loadPriceListRows(catalog, priceListId) {
  const rows = new Map();
  let cursor = null;
  do {
    const data = await query(catalog._shop, `query CjResearchPriceList($id: ID!, $cursor: String) {
      priceList(id: $id) { prices(first: 250, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { variant { id } price { amount currencyCode } compareAtPrice { amount currencyCode } originType }
      } }
    }`, { id: priceListId, cursor });
    const connection = data.priceList?.prices;
    if (!connection) throw new Error(`Shopify price list ${priceListId} unavailable`);
    for (const row of connection.nodes) if (row.variant?.id) rows.set(row.variant.id, row);
    cursor = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (cursor);
  return rows;
}
