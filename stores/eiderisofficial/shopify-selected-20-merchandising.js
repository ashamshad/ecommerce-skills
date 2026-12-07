#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { SELECTED_20_TAGS, SELECTED_20_SEO } from './sansoti-selected-20-merchandising.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SELECTION = path.resolve(ROOT, '../../../research/eideris/sansoti-home-living-selected-20-2026-10-15.json');

async function loadProduct(domain, token, id) {
  const result = await shopifyGraphQL(domain, token, `
    query SelectedMerchandisingProduct($id: ID!) {
      product(id: $id) {
        id handle title status vendor templateSuffix tags
        seo { title description }
        metafield(namespace: "custom", key: "source_product_url") { value }
      }
    }
  `, { id });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  if (!result.data.product) throw new Error(`Missing product ${id}`);
  return result.data.product;
}

function validate(product, selected) {
  if (product.id !== selected.shopifyProductId || product.handle !== selected.shopifyHandle ||
      product.title !== selected.workingTitle || product.vendor !== 'Eideris' ||
      product.templateSuffix !== 'home-living' || product.status !== 'ACTIVE' ||
      product.metafield?.value !== selected.sourceUrl) {
    throw new Error(`${selected.shopifyHandle}: identity, publication state or source differs from approved import`);
  }
  if (!product.tags.includes('CJ Mapping Required')) throw new Error(`${product.handle}: CJ Mapping Required tag is missing`);
}

function buildPlan(product) {
  const extra = SELECTED_20_TAGS[product.handle];
  if (!extra?.length) throw new Error(`${product.handle}: no curated tags`);
  const tags = [...new Set([...product.tags, ...extra])].sort((a, b) => a.localeCompare(b));
  const seoDescription = SELECTED_20_SEO[product.handle] || product.seo?.description;
  if (!seoDescription || seoDescription.length > 160) throw new Error(`${product.handle}: SEO description is missing or too long`);
  return {
    id: product.id, handle: product.handle,
    addedTags: tags.filter((tag) => !product.tags.includes(tag)),
    tags, seoDescription,
    seoChanged: seoDescription !== product.seo?.description,
  };
}

async function updateProduct(domain, token, planned) {
  const product = { id: planned.id, tags: planned.tags };
  if (planned.seoChanged) product.seo = { title: planned.seoTitle, description: planned.seoDescription };
  const result = await shopifyGraphQL(domain, token, `
    mutation UpdateSelectedMerchandising($product: ProductUpdateInput!) {
      productUpdate(product: $product) { userErrors { field message } }
    }
  `, { product });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  if (result.data.productUpdate.userErrors?.length) throw new Error(JSON.stringify(result.data.productUpdate.userErrors));
}

async function main() {
  const selection = JSON.parse(readFileSync(SELECTION, 'utf8'));
  if (selection.selection.length !== 20 ||
      selection.selection.some((item) => !item.shopifyProductId || !item.sourceUrl) ||
      new Set(selection.selection.map((item) => item.shopifyHandle)).size !== 20 ||
      Object.keys(SELECTED_20_TAGS).length !== 20) {
    throw new Error('Expected the exact verified 20-product selection and 20 curated tag sets');
  }
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (!scope.split(',').includes('write_products')) throw new Error('Missing write_products scope');

  const before = [];
  for (const item of selection.selection) {
    const product = await loadProduct(account.shopDomain, accessToken, item.shopifyProductId);
    validate(product, item);
    before.push(product);
  }
  const plan = before.map((product) => ({ ...buildPlan(product), seoTitle: product.seo?.title }));
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', products: plan.length,
    newTags: plan.reduce((sum, item) => sum + item.addedTags.length, 0),
    seoDescriptionsToUpdate: plan.filter((item) => item.seoChanged).length,
    plan: plan.map(({ handle, addedTags, seoChanged, seoDescription }) => ({ handle, addedTags, seoChanged, ...(seoChanged ? { seoDescription } : {}) })) }, null, 2));
  if (!APPLY) return;

  const backupDir = path.join(ROOT, 'backups', `selected-20-merchandising-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));
  for (const planned of plan) {
    if (planned.addedTags.length || planned.seoChanged) await updateProduct(account.shopDomain, accessToken, planned);
    console.log(`Updated ${planned.handle}: +${planned.addedTags.length} tags${planned.seoChanged ? ', SEO description' : ''}`);
  }
  const after = [];
  for (let index = 0; index < selection.selection.length; index += 1) {
    const item = selection.selection[index];
    const product = await loadProduct(account.shopDomain, accessToken, item.shopifyProductId);
    validate(product, item);
    const planned = plan[index];
    if (JSON.stringify([...product.tags].sort()) !== JSON.stringify([...planned.tags].sort()) ||
        product.seo?.description !== planned.seoDescription || product.seo?.title !== planned.seoTitle) {
      throw new Error(`${product.handle}: post-update merchandising verification failed`);
    }
    after.push(product);
  }
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(JSON.stringify({ verified: `${after.length}/20`, cjMappingRequiredPreserved: true,
    seoDescriptionsUpdated: plan.filter((item) => item.seoChanged).length, backupDir }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
