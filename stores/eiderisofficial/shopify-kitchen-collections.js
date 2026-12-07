#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ONLINE_STORE_PUBLICATION_ID = 'gid://shopify/Publication/291506258249';
const COLLECTIONS = [
  ['Tableware & Serveware', 'tableware-serveware', 'Dinnerware, bowls, serving boards and presentation pieces for everyday meals and relaxed gatherings.'],
  ['Drinkware & Barware', 'drinkware-barware', 'Coffee, tea and barware selected for considered everyday rituals and easy entertaining.'],
  ['Cutlery', 'cutlery', 'Coordinated cutlery sets for everyday dining and more considered table settings.'],
  ['Cookware & Food Prep', 'cookware-food-prep', 'Substantial cookware and preparation pieces for practical, enjoyable home cooking.'],
  ['Kitchen Storage & Organisation', 'kitchen-storage-organisation', 'Considered storage and drying solutions that help keep kitchen spaces calm and organised.'],
  ['Kitchen Mats & Textiles', 'kitchen-mats-textiles', 'Practical mats and textiles selected to protect surfaces and bring warmth to everyday kitchen spaces.'],
].map(([title, handle, description]) => ({ title, handle, descriptionHtml: `<p>${description}</p>` }));

function assertResult(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

async function loadCollections(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query KitchenCollections {
      collections(first: 100) { nodes { id title handle descriptionHtml sortOrder } }
    }
  `);
  assertResult(result);
  return result.data.collections.nodes;
}

async function createCollection(shopDomain, accessToken, spec) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateKitchenCollection($input: CollectionInput!) {
      collectionCreate(input: $input) {
        collection { id title handle descriptionHtml sortOrder }
        userErrors { field message }
      }
    }
  `, { input: { ...spec, sortOrder: 'CREATED_DESC' } });
  assertResult(result);
  assertUserErrors(result.data.collectionCreate.userErrors);
  return result.data.collectionCreate.collection;
}

async function publishCollection(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishKitchenCollection($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: [{ publicationId: ONLINE_STORE_PUBLICATION_ID }] });
  assertResult(result);
  assertUserErrors(result.data.publishablePublish.userErrors);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const token = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const before = await loadCollections(account.shopDomain, token.accessToken);
  const plan = COLLECTIONS.map((spec) => ({ ...spec, action: before.some((item) => item.handle === spec.handle) ? 'keep existing' : 'create and publish' }));
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', collections: plan }, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `kitchen-collections-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  for (const spec of COLLECTIONS) {
    if (before.some((item) => item.handle === spec.handle)) continue;
    const collection = await createCollection(account.shopDomain, token.accessToken, spec);
    await publishCollection(account.shopDomain, token.accessToken, collection.id);
    console.log(`Created: ${spec.title}`);
  }

  const after = await loadCollections(account.shopDomain, token.accessToken);
  for (const spec of COLLECTIONS) {
    const collection = after.find((item) => item.handle === spec.handle);
    if (!collection || collection.title !== spec.title || collection.descriptionHtml !== spec.descriptionHtml || collection.sortOrder !== 'CREATED_DESC') {
      throw new Error(`Collection verification failed: ${spec.title}`);
    }
  }
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(`Verified: ${COLLECTIONS.length}/${COLLECTIONS.length} kitchen collections created and published. Backup: ${backupDir}`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
