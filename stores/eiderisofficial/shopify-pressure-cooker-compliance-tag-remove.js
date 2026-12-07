#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const HANDLE = 'compact-pressure-cooker-3-5-litre';
const EXPECTED_TITLE = 'Compact Pressure Cooker – 3.5 L';
const TAG = 'PL Compliance Review Required';
const ONLINE_STORE = 'gid://shopify/Publication/291506258249';
const GOOGLE = 'gid://shopify/Publication/298330784073';
const POLAND = 'gid://shopify/Publication/330530750793';
const ROOT = path.dirname(fileURLToPath(import.meta.url));

async function loadProduct(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query PressureCookerComplianceTag($handle: String!, $online: ID!, $google: ID!, $poland: ID!) {
      productByHandle(handle: $handle) {
        id title handle status vendor templateSuffix productType tags descriptionHtml
        onlinePublished: publishedOnPublication(publicationId: $online)
        googlePublished: publishedOnPublication(publicationId: $google)
        polandPublished: publishedOnPublication(publicationId: $poland)
        collections(first: 20) { nodes { id title handle } }
        metafields(first: 100, namespace: "custom") { nodes { id key type value } }
        media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
        variants(first: 250) {
          nodes {
            id title sku price compareAtPrice inventoryPolicy inventoryQuantity
            selectedOptions { name value }
          }
        }
      }
    }
  `, { handle: HANDLE, online: ONLINE_STORE, google: GOOGLE, poland: POLAND });
  assertGraphQL(result);
  if (!result.data.productByHandle) throw new Error(`Product not found: ${HANDLE}`);
  return result.data.productByHandle;
}

function validateBefore(product) {
  if (product.handle !== HANDLE || product.title !== EXPECTED_TITLE) throw new Error('Target identity mismatch.');
  if (product.vendor !== 'Eideris' || product.templateSuffix !== 'home-living') throw new Error('Vendor/template mismatch.');
  if (product.status !== 'ACTIVE') throw new Error(`Expected ACTIVE, found ${product.status}.`);
  if (!product.onlinePublished || !product.googlePublished || !product.polandPublished) {
    throw new Error('Expected product to be published to Online Store, Google, and Poland.');
  }
}

function withoutTag(product) {
  return product.tags.filter((tag) => tag !== TAG);
}

function invariantSnapshot(product) {
  const { tags, ...unchanged } = product;
  return unchanged;
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

async function updateTags(shopDomain, accessToken, productId, tags) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RemovePressureCookerComplianceTag($product: ProductUpdateInput!) {
      productUpdate(product: $product) { product { id handle tags } userErrors { field message } }
    }
  `, { product: { id: productId, tags } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  if (!scope.split(',').map((item) => item.trim()).includes('write_products')) {
    throw new Error('Missing write_products scope.');
  }

  const before = await loadProduct(account.shopDomain, accessToken);
  validateBefore(before);
  const desiredTags = withoutTag(before);
  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    product: { title: before.title, handle: before.handle, id: before.id },
    tagChange: { before: before.tags, after: desiredTags },
    otherProductData: 'unchanged',
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `pressure-cooker-compliance-tag-remove-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  if (before.tags.includes(TAG)) await updateTags(account.shopDomain, accessToken, before.id, desiredTags);
  const after = await loadProduct(account.shopDomain, accessToken);
  validateBefore(after);
  if (after.tags.includes(TAG)) throw new Error(`Tag was not removed: ${TAG}`);
  if (JSON.stringify(after.tags) !== JSON.stringify(desiredTags)) throw new Error('Unexpected tag change.');
  if (JSON.stringify(invariantSnapshot(after)) !== JSON.stringify(invariantSnapshot(before))) {
    throw new Error('A non-tag product field changed unexpectedly.');
  }

  const report = {
    result: before.tags.includes(TAG) ? 'removed' : 'already absent',
    product: { title: after.title, handle: after.handle, status: after.status },
    tags: after.tags,
    publications: {
      onlineStore: after.onlinePublished,
      googleAndYouTube: after.googlePublished,
      polandCatalogue: after.polandPublished,
    },
    backupDir,
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
