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

async function loadMarkets(accessToken) {
  const data = await gql(accessToken, `
    query RegionMarkets {
      markets(first: 100) {
        nodes {
          id name handle type status
          currencySettings { baseCurrency { currencyCode } localCurrencies }
          regions(first: 250) {
            nodes {
              id name
              ... on MarketRegionCountry { code }
            }
          }
          catalogs(first: 20) {
            nodes {
              id title status
              priceList { id currency parent { adjustment { type value } } }
              publication { id }
            }
          }
        }
      }
    }
  `);
  return data.markets.nodes;
}

function validateBefore(markets) {
  const eu = markets.find((market) => market.handle === 'european-union');
  const pl = markets.find((market) => market.handle === 'poland');
  if (!eu || !pl) throw new Error('European Union or Poland market is missing.');
  if (eu.status !== 'ACTIVE' || pl.status !== 'ACTIVE') throw new Error('European Union and Poland markets must both be active.');
  if (!eu.regions.nodes.some((region) => region.code === 'PL')) throw new Error('Poland is not currently in the European Union market.');
  if (!pl.regions.nodes.some((region) => region.code === 'PL')) throw new Error('Dedicated Poland market does not contain Poland.');
  const polandCatalog = pl.catalogs.nodes.find((catalog) => catalog.title === 'Poland');
  if (!polandCatalog || polandCatalog.status !== 'ACTIVE' || polandCatalog.priceList?.currency !== 'PLN') {
    throw new Error('Dedicated active Poland PLN catalog is missing.');
  }
  return { eu, pl };
}

function validateAfter(markets) {
  const eu = markets.find((market) => market.handle === 'european-union');
  const pl = markets.find((market) => market.handle === 'poland');
  if (!eu || !pl) throw new Error('European Union or Poland market disappeared.');
  if (eu.status !== 'ACTIVE' || pl.status !== 'ACTIVE') throw new Error('A required market is no longer active.');
  if (eu.regions.nodes.some((region) => region.code === 'PL')) throw new Error('Poland is still in the European Union market.');
  if (!pl.regions.nodes.some((region) => region.code === 'PL')) throw new Error('Poland was removed from its dedicated market.');
  const polandCatalog = pl.catalogs.nodes.find((catalog) => catalog.title === 'Poland');
  if (!polandCatalog || polandCatalog.status !== 'ACTIVE' || polandCatalog.priceList?.currency !== 'PLN') {
    throw new Error('Dedicated active Poland PLN catalog did not survive the update.');
  }
  return { eu, pl, polandCatalog };
}

async function detachPoland(accessToken, euMarketId) {
  const data = await gql(accessToken, `
    mutation DetachPolandFromEU($id: ID!, $input: MarketUpdateInput!) {
      marketUpdate(id: $id, input: $input) {
        market { id name handle status }
        userErrors { field message code }
      }
    }
  `, {
    id: euMarketId,
    input: {
      conditions: {
        conditionsToDelete: {
          regionsCondition: {
            regions: [{ countryCode: 'PL' }],
          },
        },
      },
    },
  });
  assertUserErrors(data.marketUpdate.userErrors);
  return data.marketUpdate.market;
}

async function main() {
  const { accessToken } = await getShopifyAccessToken(
    STORE.shopDomain,
    CREDENTIALS.clientId,
    CREDENTIALS.clientSecret,
  );
  const before = await loadMarkets(accessToken);
  const { eu, pl } = validateBefore(before);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(HERE, 'backups', `poland-eu-market-detach-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), `${JSON.stringify(before, null, 2)}\n`);
  console.log(JSON.stringify({
    mode: APPLY ? 'apply' : 'dry-run',
    backupDir,
    europeanUnion: { id: eu.id, regions: eu.regions.nodes.map((region) => region.code) },
    poland: { id: pl.id, regions: pl.regions.nodes.map((region) => region.code), catalogs: pl.catalogs.nodes },
  }, null, 2));
  if (!APPLY) return;

  await detachPoland(accessToken, eu.id);
  const after = await loadMarkets(accessToken);
  const verified = validateAfter(after);
  writeFileSync(path.join(backupDir, 'after-state.json'), `${JSON.stringify(after, null, 2)}\n`);
  console.log(JSON.stringify({
    verified: true,
    backupDir,
    europeanUnionRegionCount: verified.eu.regions.nodes.length,
    polandMarket: {
      status: verified.pl.status,
      regions: verified.pl.regions.nodes.map((region) => region.code),
      catalog: verified.polandCatalog.title,
      currency: verified.polandCatalog.priceList.currency,
    },
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
