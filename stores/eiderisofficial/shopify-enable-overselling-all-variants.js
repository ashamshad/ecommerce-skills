#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const STORE = getAccount('eiderisofficial', 'shopify');
const CREDENTIALS = getCredentials('shopify', 'eiderisofficial');
const HERE = path.dirname(fileURLToPath(import.meta.url));

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors, null, 2));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors, null, 2));
}

async function gql(accessToken, query, variables = {}) {
  const result = await shopifyGraphQL(STORE.shopDomain, accessToken, query, variables);
  assertGraphQL(result);
  return result.data;
}

async function loadAllVariants(accessToken) {
  const variants = [];
  let cursor = null;
  do {
    const data = await gql(accessToken, `
      query AllProductVariantPolicies($after: String) {
        productVariants(first: 250, after: $after) {
          nodes {
            id
            title
            sku
            inventoryPolicy
            inventoryQuantity
            inventoryItem { id tracked }
            product { id title handle status }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `, { after: cursor });
    variants.push(...data.productVariants.nodes);
    cursor = data.productVariants.pageInfo.hasNextPage
      ? data.productVariants.pageInfo.endCursor
      : null;
  } while (cursor);
  return variants;
}

function summarize(variants) {
  const products = new Map();
  const policies = { DENY: 0, CONTINUE: 0 };
  const statuses = { ACTIVE: new Set(), DRAFT: new Set(), ARCHIVED: new Set() };
  for (const variant of variants) {
    products.set(variant.product.id, variant.product);
    policies[variant.inventoryPolicy] = (policies[variant.inventoryPolicy] || 0) + 1;
    if (!statuses[variant.product.status]) statuses[variant.product.status] = new Set();
    statuses[variant.product.status].add(variant.product.id);
  }
  return {
    products: products.size,
    variants: variants.length,
    policies,
    productsByStatus: Object.fromEntries(
      Object.entries(statuses).map(([status, ids]) => [status, ids.size]),
    ),
  };
}

async function updateVariants(accessToken, variants) {
  const byProduct = new Map();
  for (const variant of variants) {
    if (!byProduct.has(variant.product.id)) byProduct.set(variant.product.id, []);
    byProduct.get(variant.product.id).push(variant);
  }

  let updated = 0;
  for (const [productId, productVariants] of byProduct) {
    for (let offset = 0; offset < productVariants.length; offset += 250) {
      const batch = productVariants.slice(offset, offset + 250);
      const data = await gql(accessToken, `
        mutation EnableVariantOverselling($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            productVariants { id inventoryPolicy }
            userErrors { field message code }
          }
        }
      `, {
        productId,
        variants: batch.map((variant) => ({ id: variant.id, inventoryPolicy: 'CONTINUE' })),
      });
      assertUserErrors(data.productVariantsBulkUpdate.userErrors);
      if (data.productVariantsBulkUpdate.productVariants.length !== batch.length) {
        throw new Error(`Shopify returned an incomplete update for ${productId}.`);
      }
      updated += batch.length;
    }
  }
  return updated;
}

async function main() {
  const { accessToken } = await getShopifyAccessToken(
    STORE.shopDomain,
    CREDENTIALS.clientId,
    CREDENTIALS.clientSecret,
  );
  const before = await loadAllVariants(accessToken);
  if (!before.length) throw new Error('No product variants were returned; refusing to continue.');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(HERE, 'backups', `all-variants-continue-selling-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), `${JSON.stringify(before, null, 2)}\n`);

  const pending = before.filter((variant) => variant.inventoryPolicy !== 'CONTINUE');
  console.log(JSON.stringify({
    mode: APPLY ? 'apply' : 'dry-run',
    backupDir,
    before: summarize(before),
    variantsToUpdate: pending.length,
    unchangedVariants: before.length - pending.length,
  }, null, 2));
  if (!APPLY) return;

  const updated = await updateVariants(accessToken, pending);
  const after = await loadAllVariants(accessToken);
  writeFileSync(path.join(backupDir, 'after-state.json'), `${JSON.stringify(after, null, 2)}\n`);

  const beforeIds = new Set(before.map((variant) => variant.id));
  const afterIds = new Set(after.map((variant) => variant.id));
  const missing = [...beforeIds].filter((id) => !afterIds.has(id));
  const added = [...afterIds].filter((id) => !beforeIds.has(id));
  const failures = after.filter((variant) => variant.inventoryPolicy !== 'CONTINUE');
  if (missing.length || added.length || failures.length) {
    throw new Error(JSON.stringify({
      message: 'Post-update verification failed.',
      missingVariantIds: missing,
      addedVariantIds: added,
      nonContinueVariants: failures.map((variant) => ({
        id: variant.id,
        product: variant.product.title,
        policy: variant.inventoryPolicy,
      })),
    }, null, 2));
  }

  console.log(JSON.stringify({
    verified: true,
    backupDir,
    updated,
    after: summarize(after),
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
