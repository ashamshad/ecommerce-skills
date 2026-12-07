#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const COLLECTION_HANDLE = 'home-living';
const TEMPLATE_SUFFIX = 'home-living';
const EXPECTED_PRODUCTS = 134;
const EXPECTED_VARIANTS = 917;

function compareAt(price) {
  const cents = Math.round(Number(price) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error(`Invalid price ${price}`);
  return (Math.round(cents / 0.75) / 100).toFixed(2);
}

async function gql(domain, token, query, variables = {}) {
  const result = await shopifyGraphQL(domain, token, query, variables);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}

async function loadProducts(domain, token) {
  const products = [];
  let after = null;
  do {
    const data = await gql(domain, token, `
      query HomeLivingCompareAtCensus($after: String) {
        collectionByHandle(handle: "home-living") {
          id products(first: 100, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id handle title status vendor templateSuffix
              variantsCount { count }
              variants(first: 250) {
                pageInfo { hasNextPage }
                nodes { id title price compareAtPrice }
              }
            }
          }
        }
      }
    `, { after });
    if (!data.collectionByHandle) throw new Error('Home & Living collection not found');
    const connection = data.collectionByHandle.products;
    if (connection.nodes.some((product) => product.variants.pageInfo.hasNextPage || product.variants.nodes.length !== product.variantsCount.count)) {
      throw new Error('Variant pagination or count mismatch');
    }
    products.push(...connection.nodes);
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);
  return products.filter((product) => product.templateSuffix === TEMPLATE_SUFFIX);
}

function validate(products) {
  if (products.length !== EXPECTED_PRODUCTS || products.reduce((count, product) => count + product.variants.nodes.length, 0) !== EXPECTED_VARIANTS) {
    throw new Error('Home & Living product or variant count changed since the audit');
  }
  if (products.some((product) => product.vendor !== 'Eideris' || !['ACTIVE', 'ARCHIVED'].includes(product.status))) {
    throw new Error('Unexpected Home & Living vendor or status');
  }
  const ids = products.flatMap((product) => product.variants.nodes.map((variant) => variant.id));
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate variant ID in Home & Living collection');
}

async function updateProduct(domain, token, product, variants) {
  const data = await gql(domain, token, `
    mutation SetHomeLivingCompareAt($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { field message }
      }
    }
  `, { productId: product.id, variants: variants.map((variant) => ({ id: variant.id, compareAtPrice: variant.compareAtAfter })) });
  if (data.productVariantsBulkUpdate.userErrors.length) throw new Error(`${product.handle}: ${JSON.stringify(data.productVariantsBulkUpdate.userErrors)}`);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (!scope.split(',').includes('write_products')) throw new Error('Missing write_products scope');
  const before = await loadProducts(account.shopDomain, accessToken);
  validate(before);
  const plan = before.map((product) => ({
    id: product.id, handle: product.handle, status: product.status,
    variants: product.variants.nodes.map((variant) => ({
      id: variant.id, title: variant.title, price: variant.price,
      compareAtBefore: variant.compareAtPrice, compareAtAfter: compareAt(variant.price),
    })),
  }));
  const toChange = plan.reduce((count, product) => count + product.variants.filter((variant) => Number(variant.compareAtBefore) !== Number(variant.compareAtAfter)).length, 0);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', collection: COLLECTION_HANDLE,
    products: plan.length, variants: EXPECTED_VARIANTS, variantsToChange: toChange,
    archivedProducts: plan.filter((product) => product.status === 'ARCHIVED').length,
    example: plan[0]?.variants[0] }, null, 2));
  if (!APPLY) return;

  const backupDir = path.join(ROOT, 'backups', `home-living-25-compare-at-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  let changed = 0;
  for (const product of plan) {
    const variants = product.variants.filter((variant) => Number(variant.compareAtBefore) !== Number(variant.compareAtAfter));
    if (variants.length) await updateProduct(account.shopDomain, accessToken, product, variants);
    changed += variants.length;
    console.log(`Applied ${product.handle}: ${variants.length}/${product.variants.length} variants`);
  }
  const after = await loadProducts(account.shopDomain, accessToken);
  validate(after);
  const afterById = new Map(after.map((product) => [product.id, product]));
  for (const product of plan) {
    const updated = afterById.get(product.id);
    if (!updated || updated.status !== product.status || updated.handle !== product.handle) throw new Error(`${product.handle}: product identity or status changed`);
    const variantsById = new Map(updated.variants.nodes.map((variant) => [variant.id, variant]));
    for (const variant of product.variants) {
      const actual = variantsById.get(variant.id);
      if (!actual || actual.price !== variant.price || Number(actual.compareAtPrice) !== Number(variant.compareAtAfter)) {
        throw new Error(`${product.handle}/${variant.title}: compare-at or selling-price verification failed`);
      }
    }
  }
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(JSON.stringify({ verifiedProducts: after.length, verifiedVariants: EXPECTED_VARIANTS, changedVariants: changed, backupDir }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
