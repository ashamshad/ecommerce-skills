#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const GOOGLE_PUBLICATION_ID = 'gid://shopify/Publication/298330784073';
const POLAND_PUBLICATION_ID = 'gid://shopify/Publication/330530750793';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HANDLES = [
  'foldable-diatomite-dish-drying-mat',
  'glass-storage-jar-with-bamboo-lid',
  'natural-acacia-serving-board',
  'complete-matcha-tea-set-6-piece',
  'vintage-floral-hallway-runner',
  'faux-sheepskin-rug',
  'round-braided-jute-rug',
  'vintage-washable-rug',
  'chunky-knit-fringed-throw',
  'boucle-texture-winter-throw',
  'chenille-herringbone-throw',
  'teddy-fleece-throw',
  'boucle-cushion-cover',
  '3d-textured-cushion-cover',
  'fringed-cotton-linen-cushion-cover',
  'corduroy-cushion-cover-set-2-piece',
];

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  requireScopes(scope, ['write_publications']);

  const before = await loadState(account.shopDomain, accessToken);
  validateState(before, false);
  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    publication: { id: GOOGLE_PUBLICATION_ID, name: before.publication.name },
    products: before.products.map(summary),
    totals: totals(before.products),
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `home-living-google-publish-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  for (const product of before.products) {
    if (!product.googlePublished) {
      await publish(account.shopDomain, accessToken, product.id);
    }
  }

  const after = await loadState(account.shopDomain, accessToken);
  validateState(after, true);
  const report = {
    result: 'published',
    publication: { id: GOOGLE_PUBLICATION_ID, name: after.publication.name },
    products: after.products.map(summary),
    totals: totals(after.products),
    backupDir,
    note: 'Shopify publication is complete. Merchant Center ingestion and review are asynchronous.',
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function loadState(shopDomain, accessToken) {
  const publicationResult = await shopifyGraphQL(shopDomain, accessToken, `
    query GooglePublicationCheck($id: ID!) {
      publication(id: $id) { id name catalog { id title status } }
    }
  `, { id: GOOGLE_PUBLICATION_ID });
  assertGraphQL(publicationResult);
  const publication = publicationResult.data.publication;
  if (!publication) throw new Error('Google & YouTube publication was not found.');

  const products = [];
  for (const handle of HANDLES) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query GooglePublishProduct($handle: String!, $google: ID!, $poland: ID!) {
        productByHandle(handle: $handle) {
          id title handle status vendor templateSuffix tags
          googlePublished: publishedOnPublication(publicationId: $google)
          polandPublished: publishedOnPublication(publicationId: $poland)
          source: metafield(namespace: "custom", key: "source_product_url") { value }
          variants(first: 250) {
            nodes {
              id title sku inventoryPolicy
              googlePublished: publishedOnPublication(publicationId: $google)
              polandPublished: publishedOnPublication(publicationId: $poland)
            }
          }
        }
      }
    `, { handle, google: GOOGLE_PUBLICATION_ID, poland: POLAND_PUBLICATION_ID });
    assertGraphQL(result);
    if (!result.data.productByHandle) throw new Error(`Missing product: ${handle}`);
    products.push(result.data.productByHandle);
  }
  return { publication, products };
}

function validateState(state, expectGooglePublished) {
  if (state.publication.name !== 'Google & YouTube' || state.publication.catalog?.status !== 'ACTIVE') {
    throw new Error('The target publication is not the active Google & YouTube channel.');
  }
  if (state.products.length !== 16 || new Set(state.products.map((product) => product.id)).size !== 16) {
    throw new Error('Expected exactly 16 unique products.');
  }
  for (const product of state.products) {
    if (product.status !== 'ACTIVE' || product.vendor !== 'Eideris' || product.templateSuffix !== 'home-living') {
      throw new Error(`${product.handle}: product state/vendor/template mismatch.`);
    }
    if (!product.source?.value?.startsWith('https://www.sansoti.com/products/')) {
      throw new Error(`${product.handle}: missing canonical Sansoti source.`);
    }
    if (!product.polandPublished || product.variants.nodes.some((variant) => !variant.polandPublished)) {
      throw new Error(`${product.handle}: not fully published to the Poland catalogue.`);
    }
    if (product.variants.nodes.some((variant) => variant.inventoryPolicy !== 'CONTINUE')) {
      throw new Error(`${product.handle}: an expected continue-selling variant is missing.`);
    }
    if (expectGooglePublished && !product.googlePublished) {
      throw new Error(`${product.handle}: product did not publish to Google & YouTube.`);
    }
  }
  const variantCount = state.products.reduce((total, product) => total + product.variants.nodes.length, 0);
  if (variantCount !== 148) throw new Error(`Expected 148 variants, found ${variantCount}.`);
}

async function publish(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishHomeLivingToGoogle($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: [{ publicationId: GOOGLE_PUBLICATION_ID }] });
  assertGraphQL(result);
  const errors = result.data.publishablePublish.userErrors || [];
  if (errors.length) throw new Error(`Publish ${id} failed: ${JSON.stringify(errors)}`);
}

function summary(product) {
  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    variants: product.variants.nodes.length,
    googlePublished: product.googlePublished,
    polandPublished: product.polandPublished,
  };
}

function totals(products) {
  return {
    products: products.length,
    variants: products.reduce((total, product) => total + product.variants.nodes.length, 0),
    googlePublishedProducts: products.filter((product) => product.googlePublished).length,
    polandPublishedProducts: products.filter((product) => product.polandPublished).length,
  };
}

function requireScopes(scope, required) {
  const current = new Set(scope.split(',').map((item) => item.trim()));
  const missing = required.filter((item) => !current.has(item));
  if (missing.length) throw new Error(`Missing required scope(s): ${missing.join(', ')}`);
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
