#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EXPECTED_PRODUCTS = 134;
const EXPECTED_VARIANTS = 917;
const MARKETS = {
  eu: { name: 'European Union', id: 'gid://shopify/PriceList/32022987081', currency: 'EUR' },
  poland: { name: 'Poland', id: 'gid://shopify/PriceList/32315703625', currency: 'PLN' },
  sweden: { name: 'Sweden', id: 'gid://shopify/PriceList/32258163017', currency: 'SEK' },
};

async function gql(domain, token, query, variables = {}) {
  const result = await shopifyGraphQL(domain, token, query, variables);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}

async function productCensus(domain, token) {
  const products = [];
  let after = null;
  do {
    const data = await gql(domain, token, `query HomeLivingEEACensus($after: String) {
      collectionByHandle(handle: "home-living") { products(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id handle vendor templateSuffix status variantsCount { count }
          variants(first: 250) { pageInfo { hasNextPage } nodes { id title price compareAtPrice } }
        }
      } }
    }`, { after });
    const connection = data.collectionByHandle?.products;
    if (!connection) throw new Error('Home & Living collection missing');
    if (connection.nodes.some((p) => p.variants.pageInfo.hasNextPage || p.variantsCount.count !== p.variants.nodes.length)) throw new Error('Variant pagination required');
    products.push(...connection.nodes);
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);
  const scoped = products.filter((p) => p.templateSuffix === 'home-living');
  const variants = scoped.flatMap((p) => p.variants.nodes);
  if (scoped.length !== EXPECTED_PRODUCTS || variants.length !== EXPECTED_VARIANTS ||
      scoped.some((p) => p.vendor !== 'Eideris' || !['ACTIVE', 'ARCHIVED'].includes(p.status)) ||
      new Set(variants.map((v) => v.id)).size !== EXPECTED_VARIANTS) throw new Error('Home & Living scope changed');
  return { products: scoped, variants };
}

async function contextualPrices(domain, token, ids) {
  const rows = [];
  for (let index = 0; index < ids.length; index += 40) {
    const data = await gql(domain, token, `query HomeLivingEEAPrices($ids: [ID!]!) {
      nodes(ids: $ids) { ... on ProductVariant { id
        eu: contextualPricing(context: { country: DE }) { price { amount currencyCode } compareAtPrice { amount currencyCode } }
        poland: contextualPricing(context: { country: PL }) { price { amount currencyCode } compareAtPrice { amount currencyCode } }
        sweden: contextualPricing(context: { country: SE }) { price { amount currencyCode } compareAtPrice { amount currencyCode } }
      } }
    }`, { ids: ids.slice(index, index + 40) });
    if (data.nodes.some((node) => !node?.id)) throw new Error('Contextual price query returned a missing variant');
    rows.push(...data.nodes);
  }
  return rows;
}

async function existingRows(domain, token, listId, variantIds) {
  const rows = [];
  let after = null;
  do {
    const data = await gql(domain, token, `query HomeLivingEEAExisting($id: ID!, $after: String) {
      priceList(id: $id) { prices(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { originType price { amount currencyCode } compareAtPrice { amount currencyCode } variant { id } }
      } }
    }`, { id: listId, after });
    const connection = data.priceList?.prices;
    if (!connection) throw new Error(`Missing price list ${listId}`);
    rows.push(...connection.nodes.filter((row) => variantIds.has(row.variant?.id)));
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);
  if (rows.length !== EXPECTED_VARIANTS) throw new Error(`Price list ${listId} has ${rows.length} scoped rows`);
  return rows;
}

function compareAt(amount, currency) {
  const price = Number(amount);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`Invalid ${currency} price ${amount}`);
  return currency === 'EUR' ? (Math.round(price * 100 / 0.75) / 100).toFixed(2) : String(Math.round(price / 0.75));
}

async function applyBatch(domain, token, market, rows) {
  const prices = rows.map((row) => ({
    variantId: row.id,
    price: { amount: row.price, currencyCode: market.currency },
    compareAtPrice: { amount: row.compareAt, currencyCode: market.currency },
  }));
  const data = await gql(domain, token, `mutation SetHomeLivingEEACompareAt($id: ID!, $prices: [PriceListPriceInput!]!) {
    priceListFixedPricesAdd(priceListId: $id, prices: $prices) {
      userErrors { field code message }
    }
  }`, { id: market.id, prices });
  if (data.priceListFixedPricesAdd.userErrors.length) throw new Error(`${market.name}: ${JSON.stringify(data.priceListFixedPricesAdd.userErrors)}`);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (!scope.split(',').includes('write_products')) throw new Error('Missing write_products scope');
  const census = await productCensus(account.shopDomain, accessToken);
  const ids = census.variants.map((v) => v.id);
  const variantIds = new Set(ids);
  const contexts = await contextualPrices(account.shopDomain, accessToken, ids);
  const currentRows = {};
  for (const [key, market] of Object.entries(MARKETS)) {
    currentRows[key] = await existingRows(account.shopDomain, accessToken, market.id, variantIds);
  }
  const plan = Object.fromEntries(Object.entries(MARKETS).map(([key, market]) => [key, contexts.map((variant) => {
    const price = variant[key]?.price;
    if (price?.currencyCode !== market.currency) throw new Error(`${market.name}: incorrect contextual currency`);
    return { id: variant.id, price: price.amount, compareAt: compareAt(price.amount, market.currency) };
  })]));
  for (const [key, market] of Object.entries(MARKETS)) {
    const desired = new Map(plan[key].map((row) => [row.id, row]));
    const changedSellingPrices = currentRows[key].filter((row) => row.originType === 'FIXED' &&
      Number(row.price.amount) !== Number(desired.get(row.variant.id)?.price));
    if (changedSellingPrices.length) throw new Error(`${market.name}: existing fixed selling prices differ from contextual prices`);
  }
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', products: census.products.length,
    variants: ids.length, marketRows: Object.fromEntries(Object.entries(plan).map(([key, rows]) => [key, rows.length])),
    sample: Object.fromEntries(Object.entries(plan).map(([key, rows]) => [key, rows[0]])) }, null, 2));
  if (!APPLY) return;
  const backupDir = path.join(ROOT, 'backups', `home-living-eea-25-compare-at-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify({ census: census.products, contexts, currentRows }, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));
  for (const [key, market] of Object.entries(MARKETS)) {
    for (let index = 0; index < plan[key].length; index += 100) {
      await applyBatch(account.shopDomain, accessToken, market, plan[key].slice(index, index + 100));
      console.log(`${market.name}: ${Math.min(index + 100, plan[key].length)}/${plan[key].length}`);
    }
  }
  const after = await contextualPrices(account.shopDomain, accessToken, ids);
  const afterRows = {};
  for (const [key, market] of Object.entries(MARKETS)) {
    const expected = new Map(plan[key].map((row) => [row.id, row]));
    afterRows[key] = await existingRows(account.shopDomain, accessToken, market.id, variantIds);
    for (const actual of afterRows[key]) {
      const row = expected.get(actual.variant.id);
      if (actual.originType !== 'FIXED' || Number(actual.price.amount) !== Number(row.price) ||
          Number(actual.compareAtPrice?.amount) !== Number(row.compareAt)) {
        throw new Error(`${market.name}: fixed price-list verification failed for ${actual.variant.id}`);
      }
    }
    for (const variant of after) {
      const row = expected.get(variant.id);
      if (variant[key]?.compareAtPrice &&
          (variant[key].price.currencyCode !== market.currency ||
           Number(variant[key].price.amount) !== Number(row.price) ||
           Number(variant[key].compareAtPrice.amount) !== Number(row.compareAt))) {
        throw new Error(`${market.name}: effective price verification failed for ${variant.id}`);
      }
    }
  }
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify({ contexts: after, priceListRows: afterRows }, null, 2));
  console.log(JSON.stringify({ verifiedFixedRowsPerMarket: ids.length, markets: Object.keys(MARKETS),
    unavailableContextualCompareAt: Object.fromEntries(Object.keys(MARKETS).map((key) => [key, after.filter((variant) => !variant[key]?.compareAtPrice).length])), backupDir }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
