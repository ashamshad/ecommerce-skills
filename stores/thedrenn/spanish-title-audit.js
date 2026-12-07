#!/usr/bin/env node
// Read-only snapshot of the Drenn catalog and its Spanish product translations.
import { mkdir, writeFile } from 'node:fs/promises';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const store = 'thedrenn';
const out = new URL('./reports/spanish-title-audit/', import.meta.url);
const shop = getAccount(store, 'shopify').shopDomain;
const credentials = getCredentials('shopify', store);
const { accessToken, scope } = await getShopifyAccessToken(shop, credentials.clientId, credentials.clientSecret);
const query = `query Catalog($after: String) {
  products(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id title handle status productType vendor tags descriptionHtml
      options { name values }
      variants(first: 10) { nodes { id title selectedOptions { name value } } }
    }
  }
}`;
const items = [];
let after = null;
do {
  const result = await shopifyGraphQL(shop, accessToken, query, { after });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  items.push(...result.data.products.nodes);
  after = result.data.products.pageInfo.hasNextPage ? result.data.products.pageInfo.endCursor : null;
} while (after);

const translated = new Map();
if (scope.split(',').includes('read_translations')) {
  const tq = `query Translations($ids: [ID!]!) {
    translatableResourcesByIds(first: 100, resourceIds: $ids) {
      nodes { resourceId translations(locale: "es") { key value outdated market { id name } } }
    }
  }`;
  for (let i = 0; i < items.length; i += 100) {
    const result = await shopifyGraphQL(shop, accessToken, tq, { ids: items.slice(i, i + 100).map(p => p.id) });
    if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
    for (const resource of result.data.translatableResourcesByIds.nodes) translated.set(resource.resourceId, resource.translations);
  }
}

const snapshot = {
  capturedAt: new Date().toISOString(),
  store,
  translationAccess: scope.split(',').includes('read_translations'),
  productCount: items.length,
  products: items.map(p => ({ ...p, spanishTranslations: translated.get(p.id) ?? [] })),
};
await mkdir(out, { recursive: true });
await writeFile(new URL('shopify-catalog.json', out), JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify({ capturedAt: snapshot.capturedAt, productCount: items.length,
  translationAccess: snapshot.translationAccess,
  status: Object.fromEntries(Object.entries(Object.groupBy(items, p => p.status)).map(([status, products]) => [status, products.length])),
  spanishTitleCount: snapshot.products.filter(p => p.spanishTranslations.some(t => t.key === 'title')).length,
  output: new URL('shopify-catalog.json', out).pathname }, null, 2));
