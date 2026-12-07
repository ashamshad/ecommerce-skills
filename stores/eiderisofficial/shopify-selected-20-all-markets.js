#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const NEXT_20 = process.argv.includes('--next-20');
const SELECTION = NEXT_20
  ? path.join(ROOT, 'sansoti-next-20-selection.json')
  : path.resolve(ROOT, '../../../research/eideris/sansoti-home-living-selected-20-2026-10-15.json');
const PUBLICATIONS = {
  online: 'gid://shopify/Publication/291506258249',
  us: 'gid://shopify/Publication/312730714441',
  eu: 'gid://shopify/Publication/315593064777',
  uk: 'gid://shopify/Publication/318585995593',
  sweden: 'gid://shopify/Publication/323556409673',
  poland: 'gid://shopify/Publication/330530750793',
};
const REGIONAL_CATALOGS = ['us', 'eu', 'uk', 'sweden', 'poland'];
const REQUIRED_FIELDS = [
  'pdp_profile', 'product_features_one', 'product_features_two', 'product_features_three',
  'short_title', 'collection_title', 'material', 'why_you_ll_love_it', 'what_s_included',
  'care', 'home_living_highlights', 'home_living_specifications', 'home_living_details',
  'home_living_benefits', 'product_faqs', 'home_living_style_quality',
  'home_living_description_images', 'home_living_packed_with_care', 'source_product_url',
];

function assertResult(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors, label) {
  if (errors?.length) throw new Error(`${label}: ${JSON.stringify(errors)}`);
}

function publicationFields() {
  return Object.keys(PUBLICATIONS).map((key) => `${key}: publishedOnPublication(publicationId: $${key})`).join('\n');
}

async function loadProduct(shopDomain, token, id) {
  const result = await shopifyGraphQL(shopDomain, token, `
    query SelectedProduct($id: ID!, ${Object.keys(PUBLICATIONS).map((key) => `$${key}: ID!`).join(', ')}) {
      product(id: $id) {
        id handle title status vendor templateSuffix tags descriptionHtml
        ${publicationFields()}
        collections(first: 30) { nodes { handle } }
        media(first: 50) { nodes { ... on MediaImage { status image { url } } } }
        metafields(first: 100, namespace: "custom") { nodes { key value } }
        variantsCount { count }
        variants(first: 250) { nodes {
          id price inventoryPolicy inventoryQuantity inventoryItem { tracked }
          ${publicationFields()}
        } }
      }
    }
  `, { id, ...PUBLICATIONS });
  assertResult(result);
  if (!result.data.product) throw new Error(`Missing Shopify product ${id}`);
  return result.data.product;
}

function validate(product, selected) {
  if (product.handle !== selected.shopifyHandle || product.title !== selected.workingTitle || product.vendor !== 'Eideris' || product.templateSuffix !== 'home-living') {
    throw new Error(`${selected.shopifyHandle}: identity or template differs from approved import`);
  }
  if (!['DRAFT', 'ACTIVE'].includes(product.status)) throw new Error(`${product.handle}: product is archived`);
  if (product.tags.some((tag) => ['DATA-INCOMPLETE', 'PL Electrical Compliance Review Required'].includes(tag))) {
    throw new Error(`${product.handle}: blocking workflow tag`);
  }
  const actualCollections = product.collections.nodes.map((node) => node.handle).sort();
  if (JSON.stringify(actualCollections) !== JSON.stringify([...selected.requiredCollectionHandles].sort())) {
    throw new Error(`${product.handle}: collection membership differs from import`);
  }
  const fields = new Map(product.metafields.nodes.map((field) => [field.key, field.value]));
  const missing = REQUIRED_FIELDS.filter((key) => !String(fields.get(key) || '').trim());
  if (missing.length) throw new Error(`${product.handle}: missing PDP fields ${missing.join(', ')}`);
  if (fields.get('source_product_url') !== selected.sourceUrl) throw new Error(`${product.handle}: source does not match approved import`);
  if (!product.media.nodes.length || product.media.nodes.some((item) => item.status !== 'READY' || !item.image?.url)) {
    throw new Error(`${product.handle}: media is incomplete`);
  }
  if (product.variantsCount.count !== selected.sourceVariantCount || product.variants.nodes.length !== selected.sourceVariantCount) {
    throw new Error(`${product.handle}: variant count differs from approved import`);
  }
  if (product.variants.nodes.some((variant) => Number(variant.price) <= 0 || !variant.inventoryItem.tracked)) {
    throw new Error(`${product.handle}: price or inventory tracking is invalid`);
  }
  if (product.variants.nodes.some((variant) => !['DENY', 'CONTINUE'].includes(variant.inventoryPolicy) || variant.inventoryQuantity !== 0)) {
    throw new Error(`${product.handle}: unexpected inventory settings`);
  }
  const text = [product.descriptionHtml, ...product.metafields.nodes.filter((field) => field.key !== 'source_product_url').map((field) => field.value)].join(' ');
  if (/\b(todo|tbc|unknown|placeholder|confirm before|supplier)\b/i.test(text)) throw new Error(`${product.handle}: ambiguous customer-facing copy`);
}

async function activate(shopDomain, token, product) {
  if (product.status === 'ACTIVE') return;
  const result = await shopifyGraphQL(shopDomain, token, `
    mutation ActivateSelectedProduct($product: ProductUpdateInput!) {
      productUpdate(product: $product) { userErrors { field message } }
    }
  `, { product: { id: product.id, status: 'ACTIVE' } });
  assertResult(result);
  assertUserErrors(result.data.productUpdate.userErrors, `${product.handle} activation`);
}

async function allowZeroStockOrders(shopDomain, token, product) {
  const variants = product.variants.nodes.filter((variant) => variant.inventoryPolicy !== 'CONTINUE').map((variant) => ({ id: variant.id, inventoryPolicy: 'CONTINUE' }));
  if (!variants.length) return;
  const result = await shopifyGraphQL(shopDomain, token, `
    mutation AllowSelectedVariants($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { field message } }
    }
  `, { id: product.id, variants });
  assertResult(result);
  assertUserErrors(result.data.productVariantsBulkUpdate.userErrors, `${product.handle} inventory policy`);
}

async function publish(shopDomain, token, id, publicationIds) {
  if (!publicationIds.length) return;
  const result = await shopifyGraphQL(shopDomain, token, `
    mutation PublishSelectedProduct($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: publicationIds.map((publicationId) => ({ publicationId })) });
  assertResult(result);
  assertUserErrors(result.data.publishablePublish.userErrors, `${id} publication`);
}

function verifyAfter(product, selected) {
  validate(product, selected);
  if (product.status !== 'ACTIVE') throw new Error(`${product.handle}: remains non-active`);
  for (const key of Object.keys(PUBLICATIONS)) {
    if (!product[key] || product.variants.nodes.some((variant) => !variant[key])) {
      throw new Error(`${product.handle}: unavailable in ${key} publication`);
    }
  }
  if (product.variants.nodes.some((variant) => variant.inventoryPolicy !== 'CONTINUE' || variant.inventoryQuantity !== 0)) {
    throw new Error(`${product.handle}: zero-stock continue-selling policy missing`);
  }
}

async function main() {
  const selection = JSON.parse(readFileSync(SELECTION, 'utf8'));
  if (selection.selection.length !== 20 || !selection.selection.every((item) => item.shopifyProductId && item.sourceUrl)) {
    throw new Error('Expected the exact verified 20-product import manifest');
  }
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  for (const required of ['write_products', 'write_publications']) if (!scope.split(',').includes(required)) throw new Error(`Missing ${required} scope`);
  const products = [];
  for (const item of selection.selection) {
    const product = await loadProduct(account.shopDomain, accessToken, item.shopifyProductId);
    validate(product, item);
    products.push(product);
  }
  const plan = products.map((product) => ({
    handle: product.handle, status: product.status, variants: product.variants.nodes.length,
    variantsToAllowAtZeroStock: product.variants.nodes.filter((variant) => variant.inventoryPolicy !== 'CONTINUE').length,
    publishTo: Object.keys(PUBLICATIONS).filter((key) => !product[key]),
    unpublishedVariants: Object.keys(PUBLICATIONS).reduce((total, key) => total + product.variants.nodes.filter((variant) => !variant[key]).length, 0),
  }));
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', count: plan.length, plan }, null, 2));
  if (!APPLY) return;
  const backupDir = path.join(ROOT, 'backups', `${NEXT_20 ? 'next-20' : 'selected-20'}-all-markets-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(products, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));
  writeFileSync(path.join(backupDir, 'selection.json'), JSON.stringify(selection, null, 2));
  for (let index = 0; index < products.length; index += 1) {
    const product = products[index];
    await allowZeroStockOrders(account.shopDomain, accessToken, product);
    await activate(account.shopDomain, accessToken, product);
    const pending = Object.keys(PUBLICATIONS).filter((key) => !product[key]).map((key) => PUBLICATIONS[key]);
    await publish(account.shopDomain, accessToken, product.id, pending);
    const latest = await loadProduct(account.shopDomain, accessToken, product.id);
    for (const key of REGIONAL_CATALOGS) {
      const variants = latest.variants.nodes.filter((variant) => !variant[key]);
      for (const variant of variants) await publish(account.shopDomain, accessToken, variant.id, [PUBLICATIONS[key]]);
    }
    console.log(`Enabled ${index + 1}/20: ${product.handle}`);
  }
  const after = [];
  for (const item of selection.selection) {
    const product = await loadProduct(account.shopDomain, accessToken, item.shopifyProductId);
    verifyAfter(product, item);
    after.push(product);
  }
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(JSON.stringify({ verified: `${after.length}/20 active and published across all configured market catalogs`, variants: after.reduce((sum, product) => sum + product.variants.nodes.length, 0), backupDir }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
