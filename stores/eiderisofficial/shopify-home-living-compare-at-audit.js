#!/usr/bin/env node
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const account = getAccount('eiderisofficial', 'shopify');
const credentials = getCredentials('shopify', 'eiderisofficial');
const { accessToken } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
async function query(q, variables = {}) {
  const result = await shopifyGraphQL(account.shopDomain, accessToken, q, variables);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}
const products = [];
let after = null;
do {
  const data = await query(`query HomeLivingAudit($after: String) {
    collectionByHandle(handle: "home-living") {
      id title products(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id handle title status vendor templateSuffix tags
          variantsCount { count }
          variants(first: 250) { pageInfo { hasNextPage } nodes { id title price compareAtPrice } }
        }
      }
    }
  }`, { after });
  if (!data.collectionByHandle) throw new Error('Home & Living collection missing');
  const connection = data.collectionByHandle.products;
  if (connection.nodes.some((p) => p.variants.pageInfo.hasNextPage)) throw new Error('Variant pagination required');
  products.push(...connection.nodes);
  after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
} while (after);
const marketData = await query(`query HomeLivingMarketAudit {
  shop { currencyCode }
  markets(first: 50) { nodes { id name catalogs(first: 20) { nodes { id title status priceList { id name currency } } } } }
}`);
const priceLists = [...new Map(marketData.markets.nodes.flatMap((market) => market.catalogs.nodes.filter((c) => c.priceList).map((c) => [c.priceList.id, { market: market.name, ...c.priceList }]))).values()];
const variantIds = new Set(products.flatMap((p) => p.variants.nodes.map((v) => v.id)));
const homeLivingVariantIds = new Set(products.filter((p) => p.templateSuffix === 'home-living').flatMap((p) => p.variants.nodes.map((v) => v.id)));
const priceListStats = [];
for (const list of priceLists) {
  const rows = [];
  let cursor = null;
  do {
    const data = await query(`query HomeLivingPriceListAudit($id: ID!, $after: String) {
      priceList(id: $id) { prices(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { originType price { amount currencyCode } compareAtPrice { amount currencyCode } variant { id } }
      } }
    }`, { id: list.id, after: cursor });
    const connection = data.priceList?.prices;
    if (!connection) throw new Error(`Price list ${list.id} missing`);
    rows.push(...connection.nodes.filter((row) => row.variant?.id && variantIds.has(row.variant.id)));
    cursor = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (cursor);
  priceListStats.push({ ...list, homeLivingRows: rows.length,
    fixedRows: rows.filter((row) => row.originType === 'FIXED').length,
    compareAtRows: rows.filter((row) => row.compareAtPrice).length,
    homeLivingFixedRows: rows.filter((row) => homeLivingVariantIds.has(row.variant.id) && row.originType === 'FIXED').length,
    samples: rows.slice(0, 3) });
}
const variants = products.flatMap((p) => p.variants.nodes);
console.log(JSON.stringify({ currency: marketData.shop.currencyCode, products: products.length, variants: variants.length,
  statusCounts: Object.fromEntries([...new Set(products.map((p) => p.status))].map((s) => [s, products.filter((p) => p.status === s).length])),
  templateCounts: Object.fromEntries([...new Set(products.map((p) => p.templateSuffix))].map((t) => [t, products.filter((p) => p.templateSuffix === t).length])),
  existingCompareAtVariants: variants.filter((v) => v.compareAtPrice).length,
  homeLivingTemplateProducts: products.filter((p) => p.templateSuffix === 'home-living').length,
  homeLivingTemplateVariants: products.filter((p) => p.templateSuffix === 'home-living').reduce((n, p) => n + p.variantsCount.count, 0),
  homeLivingExistingCompareAt: products.filter((p) => p.templateSuffix === 'home-living').flatMap((p) => p.variants.nodes).filter((v) => v.compareAtPrice).length,
  newlyImported20: products.filter((p) => p.tags.includes('CJ Mapping Required')).length,
  priceLists: priceListStats.map(({ market, id, currency, homeLivingRows, fixedRows, homeLivingFixedRows, compareAtRows }) => ({ market, id, currency, homeLivingRows, fixedRows, homeLivingFixedRows, compareAtRows })) }, null, 2));
