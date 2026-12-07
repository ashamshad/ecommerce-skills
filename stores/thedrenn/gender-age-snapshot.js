#!/usr/bin/env node
// Read-only Shopify snapshot for the Drenn gender and age-group audit.
import { mkdir, writeFile } from 'node:fs/promises';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const shop = getAccount('thedrenn', 'shopify').shopDomain;
const credentials = getCredentials('shopify', 'thedrenn');
const { accessToken } = await getShopifyAccessToken(shop, credentials.clientId, credentials.clientSecret);
const query = `query Products($after: String) {
  products(first: 100, after: $after, query: "status:active") {
    pageInfo { hasNextPage endCursor }
    nodes {
      id title handle status productType tags descriptionHtml
      images(first: 4) { nodes { url altText } }
      gender: metafield(namespace: "shopify", key: "target-gender") {
        id type value compareDigest references(first: 5) { nodes { ... on Metaobject { id handle fields { key value } } } }
      }
      age: metafield(namespace: "shopify", key: "age-group") {
        id type value compareDigest references(first: 5) { nodes { ... on Metaobject { id handle fields { key value } } } }
      }
    }
  }
}`;
const products = [];
let after = null;
do {
  const result = await shopifyGraphQL(shop, accessToken, query, { after });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  products.push(...result.data.products.nodes);
  after = result.data.products.pageInfo.hasNextPage ? result.data.products.pageInfo.endCursor : null;
} while (after);

const snapshot = { capturedAt: new Date().toISOString(), shop, products };
const outputDir = new URL('./reports/gender-age-audit/', import.meta.url);
await mkdir(outputDir, { recursive: true });
const target = new URL(process.argv[2] || `snapshot-${snapshot.capturedAt.replaceAll(':', '-')}.json`, outputDir);
await writeFile(target, JSON.stringify(snapshot, null, 2));
const missingGender = products.filter(p => !p.gender);
const missingAge = products.filter(p => !p.age);
console.log(JSON.stringify({ capturedAt: snapshot.capturedAt, activeProducts: products.length,
  missingGender: missingGender.length, missingAge: missingAge.length,
  output: target.pathname }, null, 2));
