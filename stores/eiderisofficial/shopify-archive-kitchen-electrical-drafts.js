#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const TARGETS = [
  ['multifunctional-rice-cooker-1-8-litre', 'https://www.sansoti.com/products/elektrische-rijstkoker-multifunctioneel-draagbaar'],
  ['smokeless-electric-grill-28-cm', 'https://www.sansoti.com/products/rookvrije-elektrische-grillplaat-28cm'],
  ['precision-gooseneck-kettle-0-8-litre', 'https://www.sansoti.com/products/elektrische-zwanenhals-waterkoker-rvs'],
].map(([handle, sourceUrl]) => ({ handle, sourceUrl }));

function assertResult(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

async function loadDrafts(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ElectricalDrafts {
      products(first: 250, query: "status:draft") {
        nodes {
          id title handle status templateSuffix vendor productType tags
          collections(first: 20) { nodes { id title handle } }
          variants(first: 250) { nodes { id sku inventoryQuantity inventoryPolicy inventoryItem { tracked } } }
          media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
          metafields(first: 100, namespace: "custom") { nodes { id key type value } }
        }
      }
    }
  `);
  assertResult(result);
  return result.data.products.nodes;
}

async function archiveProduct(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation ArchiveElectricalDraft($product: ProductUpdateInput!) {
      productUpdate(product: $product) { product { id handle status } userErrors { field message } }
    }
  `, { product: { id, status: 'ARCHIVED' } });
  assertResult(result);
  assertUserErrors(result.data.productUpdate.userErrors);
}

async function verify(shopDomain, accessToken, ids) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query VerifyArchivedElectricalDrafts($ids: [ID!]!) {
      nodes(ids: $ids) { ... on Product { id handle status templateSuffix } }
    }
  `, { ids });
  assertResult(result);
  for (const product of result.data.nodes) {
    if (!product || product.status !== 'ARCHIVED' || product.templateSuffix !== 'home-living') {
      throw new Error(`Archive verification failed: ${JSON.stringify(product)}`);
    }
  }
  return result.data.nodes;
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const token = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const drafts = await loadDrafts(account.shopDomain, token.accessToken);
  const products = TARGETS.map((target) => {
    const product = drafts.find((item) => item.handle === target.handle);
    if (!product) throw new Error(`Expected Draft not found: ${target.handle}`);
    const sourceUrl = product.metafields.nodes.find((item) => item.key === 'source_product_url')?.value;
    if (product.status !== 'DRAFT' || product.templateSuffix !== 'home-living' || product.vendor !== 'Eideris' || sourceUrl !== target.sourceUrl) {
      throw new Error(`Safety check failed for ${target.handle}`);
    }
    return product;
  });
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', products: products.map((item) => ({ title: item.title, handle: item.handle, action: 'archive recoverably' })) }, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `archive-kitchen-electrical-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(products, null, 2));

  for (const product of products) {
    await archiveProduct(account.shopDomain, token.accessToken, product.id);
    console.log(`Archived: ${product.title}`);
  }
  const after = await verify(account.shopDomain, token.accessToken, products.map((item) => item.id));
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(`Verified: ${after.length}/${after.length} electrical products archived. Backup: ${backupDir}`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
