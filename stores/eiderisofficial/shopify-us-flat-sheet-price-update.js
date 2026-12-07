#!/usr/bin/env node

import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const MARKET_ID = 'gid://shopify/Market/103475151177';
const PRICE_LIST_ID = 'gid://shopify/PriceList/31916097865';
const PRODUCT_HANDLE = 'bamboo-flat-sheet';
const PRODUCT_NAME = 'Bamboo Flat Sheet';
const CURRENCY = 'USD';
const EXPECTED_TARGETS = 42;

const COLORS = new Set([
  'White',
  'Oat',
  'Graphite',
  'Mist',
  'Rose Clay',
  'Coastal Blue',
  'Eucalyptus',
]);

const PRICES = new Map([
  ['Twin', { before: 109, after: 99 }],
  ['Twin XL', { before: 109, after: 99 }],
  ['Full', { before: 119, after: 109 }],
  ['Queen', { before: 119, after: 109 }],
  ['King', { before: 129, after: 119 }],
  ['Cal King', { before: 129, after: 119 }],
]);

function money(amount) {
  return { amount: String(amount), currencyCode: CURRENCY };
}

async function assertMarket(shopDomain, accessToken) {
  const query = `
    query FlatSheetPriceMarket($id: ID!) {
      shop { currencyCode }
      market(id: $id) {
        id
        name
        catalogs(first: 20) {
          nodes {
            id
            title
            status
            priceList { id name currency }
          }
        }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, query, { id: MARKET_ID });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const market = result.data?.market;
  const catalog = market?.catalogs?.nodes?.find((node) => node.priceList?.id === PRICE_LIST_ID);
  if (result.data?.shop?.currencyCode !== 'GBP') {
    throw new Error(`Safety check failed: expected GBP shop currency, found ${result.data?.shop?.currencyCode}.`);
  }
  if (market?.name !== 'United States and Canada') {
    throw new Error(`Safety check failed: unexpected market ${market?.name || 'missing'}.`);
  }
  if (!catalog || catalog.status !== 'ACTIVE' || catalog.priceList.currency !== CURRENCY) {
    throw new Error('Safety check failed: active USD price list was not found in the expected market.');
  }
  return { market, catalog };
}

async function listPriceRows(shopDomain, accessToken) {
  const query = `
    query FlatSheetPriceRows($id: ID!, $after: String) {
      priceList(id: $id) {
        id
        prices(first: 250, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            price { amount currencyCode }
            compareAtPrice { amount currencyCode }
            originType
            variant {
              id
              title
              product { id title handle }
            }
          }
        }
      }
    }
  `;
  const rows = [];
  let after = null;
  do {
    const result = await shopifyGraphQL(shopDomain, accessToken, query, {
      id: PRICE_LIST_ID,
      after,
    });
    if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
    const connection = result.data?.priceList?.prices;
    if (!connection) throw new Error('Price list query returned no connection.');
    rows.push(...connection.nodes);
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);
  return rows;
}

function resolveTargets(rows, expectedState) {
  const targets = [];
  const counts = new Map();
  const variants = new Set();

  for (const row of rows) {
    if (row.variant.product.handle !== PRODUCT_HANDLE) continue;
    const [color, size] = row.variant.title.split(' / ');
    const prices = PRICES.get(size);
    if (!COLORS.has(color) || !prices) continue;
    if (variants.has(row.variant.id)) throw new Error(`Duplicate variant ${row.variant.id}.`);
    variants.add(row.variant.id);
    counts.set(size, (counts.get(size) || 0) + 1);

    const actualPrice = Number(row.price.amount);
    const expectedPrice = expectedState === 'before' ? prices.before : prices.after;
    if (
      row.originType !== 'FIXED' ||
      row.price.currencyCode !== CURRENCY ||
      actualPrice !== expectedPrice ||
      row.compareAtPrice !== null
    ) {
      throw new Error(
        `Safety check failed for ${row.variant.title}: expected FIXED ${CURRENCY} ${expectedPrice} with no compare-at; ` +
          `found ${row.originType} ${row.price.currencyCode} ${actualPrice} with compare-at ${row.compareAtPrice?.amount || 'null'}.`
      );
    }

    targets.push({
      variantId: row.variant.id,
      variant: row.variant.title,
      color,
      size,
      beforePrice: prices.before,
      afterPrice: prices.after,
      compareAtBefore: null,
      compareAtAfter: null,
    });
  }

  if (targets.length !== EXPECTED_TARGETS || variants.size !== EXPECTED_TARGETS) {
    throw new Error(
      `Safety check failed: expected ${EXPECTED_TARGETS} unique targets, found ${targets.length}/${variants.size}.`
    );
  }
  for (const size of PRICES.keys()) {
    if (counts.get(size) !== COLORS.size) {
      throw new Error(`Safety check failed: ${size} expected ${COLORS.size} colours, found ${counts.get(size) || 0}.`);
    }
  }

  return targets.sort(
    (a, b) => a.size.localeCompare(b.size) || a.color.localeCompare(b.color)
  );
}

function summarize(targets) {
  return [...PRICES].map(([size, prices]) => ({
    size,
    variants: targets.filter((target) => target.size === size).length,
    beforePrice: prices.before,
    afterPrice: prices.after,
    compareAtBefore: null,
    compareAtAfter: null,
  }));
}

async function applyTargets(shopDomain, accessToken, targets) {
  const mutation = `
    mutation ApplyFlatSheetPrices($priceListId: ID!, $prices: [PriceListPriceInput!]!) {
      priceListFixedPricesAdd(priceListId: $priceListId, prices: $prices) {
        prices {
          price { amount currencyCode }
          compareAtPrice { amount currencyCode }
          variant { id }
        }
        userErrors { field code message }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, mutation, {
    priceListId: PRICE_LIST_ID,
    prices: targets.map((target) => ({
      variantId: target.variantId,
      price: money(target.afterPrice),
      compareAtPrice: null,
    })),
  });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const payload = result.data?.priceListFixedPricesAdd;
  if (payload?.userErrors?.length) throw new Error(JSON.stringify(payload.userErrors));
  if (payload?.prices?.length !== EXPECTED_TARGETS) {
    throw new Error(
      `Mutation returned ${payload?.prices?.length || 0} prices for ${EXPECTED_TARGETS} targets.`
    );
  }
  return payload.prices.length;
}

async function main() {
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const account = getAccount('eiderisofficial', 'shopify');
  const token = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );
  const scope = token.scope?.split(',').map((value) => value.trim()) || [];
  if (APPLY && !scope.includes('write_products')) {
    throw new Error('Safety check failed: Shopify token is missing write_products.');
  }
  const { market, catalog } = await assertMarket(account.shopDomain, token.accessToken);
  const beforeRows = await listPriceRows(account.shopDomain, token.accessToken);
  const targets = resolveTargets(beforeRows, APPLY ? 'before' : 'before');

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? 'apply' : 'dry-run',
        market: { id: market.id, name: market.name },
        priceList: catalog.priceList,
        product: PRODUCT_NAME,
        targetCount: targets.length,
        excludedSizes: ['Single', 'Double', 'Super King', 'Enkel', 'Dubbel', 'Queensize', 'Kingsize'],
        summary: summarize(targets),
      },
      null,
      2
    )
  );

  if (!APPLY) {
    console.log('\nDry run only. Pass --apply to update the approved prices.');
    return;
  }

  const updated = await applyTargets(account.shopDomain, token.accessToken, targets);
  const afterRows = await listPriceRows(account.shopDomain, token.accessToken);
  const verified = resolveTargets(afterRows, 'after');
  console.log(
    JSON.stringify(
      {
        result: 'updated-and-verified',
        updated,
        verified: verified.length,
        failures: 0,
        summary: summarize(verified),
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error?.stack || error?.message || JSON.stringify(error, null, 2) || String(error));
  process.exitCode = 1;
});
