#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const backupDir = process.argv[2];
if (!backupDir) throw new Error('Pass the regional compare-at backup directory');
const plan = JSON.parse(readFileSync(path.join(backupDir, 'plan.json'), 'utf8'));
const markets = {
  eu: 'gid://shopify/PriceList/32022987081',
  poland: 'gid://shopify/PriceList/32315703625',
  sweden: 'gid://shopify/PriceList/32258163017',
};
const account = getAccount('eiderisofficial', 'shopify');
const credentials = getCredentials('shopify', 'eiderisofficial');
const { accessToken } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
const report = {};
for (const [market, id] of Object.entries(markets)) {
  const expected = new Map(plan[market].map((row) => [row.id, row]));
  const found = new Map();
  let after = null;
  do {
    const result = await shopifyGraphQL(account.shopDomain, accessToken, `query VerifyHomeLivingEEARows($id: ID!, $after: String) {
      priceList(id: $id) { prices(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { originType variant { id } price { amount currencyCode } compareAtPrice { amount currencyCode } }
      } }
    }`, { id, after });
    if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
    const connection = result.data.priceList?.prices;
    if (!connection) throw new Error(`${market}: price list missing`);
    for (const row of connection.nodes) {
      if (!expected.has(row.variant?.id)) continue;
      if (found.has(row.variant.id)) throw new Error(`${market}: duplicate ${row.variant.id}`);
      found.set(row.variant.id, row);
    }
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);
  if (found.size !== expected.size) throw new Error(`${market}: only ${found.size}/${expected.size} expected variant rows found`);
  for (const [variantId, target] of expected) {
    const actual = found.get(variantId);
    if (actual.originType !== 'FIXED' || Number(actual.price.amount) !== Number(target.price) ||
        Number(actual.compareAtPrice?.amount) !== Number(target.compareAt)) {
      throw new Error(`${market}: mismatch for ${variantId}: ${JSON.stringify(actual)}`);
    }
  }
  report[market] = { verifiedFixedRows: found.size };
}
writeFileSync(path.join(backupDir, 'verification.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
