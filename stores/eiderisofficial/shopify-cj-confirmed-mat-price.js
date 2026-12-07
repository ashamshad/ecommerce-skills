#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const HANDLE = 'quick-dry-diatomite-bath-mat';
const VARIANT_ID = 'gid://shopify/ProductVariant/55537669144905';
const EXPECTED_TITLE = 'Brown / 40×60 cm';
const POLAND_PRICE_LIST = 'gid://shopify/PriceList/32315703625';
const UK_PRICE_LIST = 'gid://shopify/PriceList/32135151945';
const TARGET = {
  gbp: { price: '24.95', compareAtPrice: '33.27' },
  pln: { price: '129.99', compareAtPrice: '173.32' },
};

async function gql(domain, token, query, variables = {}) {
  const result = await shopifyGraphQL(domain, token, query, variables);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}

async function readState(domain, token) {
  const data = await gql(domain, token, `query ConfirmedMatPrice($handle: String!, $listId: ID!, $ukListId: ID!) {
    productByHandle(handle: $handle) {
      id handle title status variants(first: 100) {
        pageInfo { hasNextPage }
        nodes { id title price compareAtPrice
          uk: contextualPricing(context: { country: GB }) { price { amount currencyCode } compareAtPrice { amount currencyCode } }
          pl: contextualPricing(context: { country: PL }) { price { amount currencyCode } compareAtPrice { amount currencyCode } }
        }
      }
    }
    priceList(id: $listId) { id currency prices(first: 250) {
      pageInfo { hasNextPage endCursor }
      nodes { originType variant { id } price { amount currencyCode } compareAtPrice { amount currencyCode } }
    } }
    ukPriceList: priceList(id: $ukListId) { id currency prices(first: 250) {
      pageInfo { hasNextPage endCursor }
      nodes { originType variant { id } price { amount currencyCode } compareAtPrice { amount currencyCode } }
    } }
    markets(first: 50) { nodes { id name catalogs(first: 20) { nodes {
      id title status priceList { id currency }
    } } } }
  }`, { handle: HANDLE, listId: POLAND_PRICE_LIST, ukListId: UK_PRICE_LIST });
  const product = data.productByHandle;
  if (!product || product.handle !== HANDLE || product.variants.pageInfo.hasNextPage) throw new Error('Product scope changed');
  const variant = product.variants.nodes.find((v) => v.id === VARIANT_ID);
  if (!variant || variant.title !== EXPECTED_TITLE) throw new Error('Confirmed variant identity changed');
  async function findRow(list, listId, currency) {
    if (!list || list.currency !== currency) throw new Error(`${currency} price list missing or currency changed`);
    let rows = list.prices.nodes;
    let cursor = list.prices.pageInfo.hasNextPage ? list.prices.pageInfo.endCursor : null;
    while (cursor && !rows.some((r) => r.variant?.id === VARIANT_ID)) {
      const next = await gql(domain, token, `query ConfirmedMatPriceNext($id: ID!, $after: String!) {
      priceList(id: $id) { prices(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { originType variant { id } price { amount currencyCode } compareAtPrice { amount currencyCode } }
      } }
      }`, { id: listId, after: cursor });
      rows = next.priceList.prices.nodes;
      cursor = next.priceList.prices.pageInfo.hasNextPage ? next.priceList.prices.pageInfo.endCursor : null;
    }
    return rows.find((r) => r.variant?.id === VARIANT_ID) || null;
  }
  const plRow = await findRow(data.priceList, POLAND_PRICE_LIST, 'PLN');
  const ukRow = await findRow(data.ukPriceList, UK_PRICE_LIST, 'GBP');
  if (!plRow || plRow.originType !== 'FIXED') throw new Error('Expected fixed Poland variant price row missing');
  if (variant.uk.price.currencyCode !== 'GBP' || variant.pl.price.currencyCode !== 'PLN') throw new Error('Market currency changed');
  const ukMarket = data.markets.nodes.find((m) => m.name === 'United Kingdom');
  if (!ukMarket) throw new Error('United Kingdom market not found');
  if (!ukMarket.catalogs.nodes.some((c) => c.status === 'ACTIVE' && c.priceList?.id === UK_PRICE_LIST))
    throw new Error('UK price list is not active for United Kingdom');
  return { product: { id: product.id, title: product.title, status: product.status }, variant, plRow, ukRow,
    ukMarket: { id: ukMarket.id, catalogs: ukMarket.catalogs.nodes } };
}

function matches(actual, target) {
  return Number(actual?.price?.amount) === Number(target.price) &&
    Number(actual?.compareAtPrice?.amount) === Number(target.compareAtPrice);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (!scope.split(',').includes('write_products')) throw new Error('Missing write_products scope');
  const before = await readState(account.shopDomain, accessToken);
  const plan = { mode: APPLY ? 'APPLY' : 'DRY RUN', handle: HANDLE, variantId: VARIANT_ID,
    title: before.variant.title, before: {
      base: { price: before.variant.price, compareAtPrice: before.variant.compareAtPrice },
      uk: before.variant.uk, pl: before.variant.pl, polandFixed: before.plRow, ukRow: before.ukRow,
      ukMarket: before.ukMarket,
    }, target: TARGET };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const backupDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups',
    `cj-confirmed-mat-price-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(plan, null, 2));

  if (Number(before.variant.price) !== Number(TARGET.gbp.price) ||
      Number(before.variant.compareAtPrice) !== Number(TARGET.gbp.compareAtPrice)) {
    const data = await gql(account.shopDomain, accessToken, `mutation UpdateConfirmedMatBase($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { field message } }
    }`, { id: before.product.id, variants: [{ id: VARIANT_ID, price: TARGET.gbp.price,
      compareAtPrice: TARGET.gbp.compareAtPrice }] });
    if (data.productVariantsBulkUpdate.userErrors.length) throw new Error(JSON.stringify(data.productVariantsBulkUpdate.userErrors));
  }
  if (!matches(before.plRow, TARGET.pln)) {
    const data = await gql(account.shopDomain, accessToken, `mutation UpdateConfirmedMatPoland($id: ID!, $prices: [PriceListPriceInput!]!) {
      priceListFixedPricesAdd(priceListId: $id, prices: $prices) { userErrors { field code message } }
    }`, { id: POLAND_PRICE_LIST, prices: [{ variantId: VARIANT_ID,
      price: { amount: TARGET.pln.price, currencyCode: 'PLN' },
      compareAtPrice: { amount: TARGET.pln.compareAtPrice, currencyCode: 'PLN' } }] });
    if (data.priceListFixedPricesAdd.userErrors.length) throw new Error(JSON.stringify(data.priceListFixedPricesAdd.userErrors));
  }
  if (!matches(before.ukRow, TARGET.gbp)) {
    const data = await gql(account.shopDomain, accessToken, `mutation UpdateConfirmedMatUK($id: ID!, $prices: [PriceListPriceInput!]!) {
      priceListFixedPricesAdd(priceListId: $id, prices: $prices) { userErrors { field code message } }
    }`, { id: UK_PRICE_LIST, prices: [{ variantId: VARIANT_ID,
      price: { amount: TARGET.gbp.price, currencyCode: 'GBP' },
      compareAtPrice: { amount: TARGET.gbp.compareAtPrice, currencyCode: 'GBP' } }] });
    if (data.priceListFixedPricesAdd.userErrors.length) throw new Error(JSON.stringify(data.priceListFixedPricesAdd.userErrors));
  }

  const after = await readState(account.shopDomain, accessToken);
  if (Number(after.variant.price) !== Number(TARGET.gbp.price) ||
      Number(after.variant.compareAtPrice) !== Number(TARGET.gbp.compareAtPrice) ||
      !matches(after.variant.uk, TARGET.gbp) || !matches(after.ukRow, TARGET.gbp) ||
      after.ukRow.originType !== 'FIXED' || !matches(after.plRow, TARGET.pln) ||
      !matches(after.variant.pl, TARGET.pln)) throw new Error('Price verification failed');
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(JSON.stringify({ verified: true, backupDir, uk: after.variant.uk, pl: after.variant.pl }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
