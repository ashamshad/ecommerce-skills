#!/usr/bin/env node

import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const MARKET_ID = 'gid://shopify/Market/103475151177';
const PRICE_LIST_ID = 'gid://shopify/PriceList/31916097865';
const CURRENCY = 'USD';
const EXPECTED_TARGETS = 256;
const BATCH_SIZE = 100;

const COLORS = new Set([
  'White',
  'Oat',
  'Graphite',
  'Mist',
  'Rose Clay',
  'Coastal Blue',
  'Eucalyptus',
]);

const RULES = new Map([
  [
    'bamboo-sheet-set',
    {
      name: 'Bamboo Sheet Set',
      prices: { Twin: 159, 'Twin XL': 159, Full: 179, Queen: 179, King: 199, 'Cal King': 199 },
    },
  ],
  [
    'bamboo-fitted-sheet',
    {
      name: 'Bamboo Fitted Sheet',
      prices: { Twin: 79, 'Twin XL': 79, Full: 89, Queen: 89, King: 99, 'Cal King': 99 },
    },
  ],
  [
    'bamboo-flat-sheet',
    {
      name: 'Bamboo Flat Sheet',
      prices: { Twin: 109, 'Twin XL': 109, Full: 119, Queen: 119, King: 129, 'Cal King': 129 },
    },
  ],
  [
    'bamboo-duvet-cover',
    {
      name: 'Bamboo Duvet Cover',
      prices: { Twin: 119, 'Twin XL': 119, Full: 129, Queen: 129, King: 149, 'Cal King': 149 },
    },
  ],
  [
    'bamboo-duvet-cover-set',
    {
      name: 'Bamboo Duvet Cover Set',
      prices: { Twin: 179, 'Twin XL': 179, Full: 199, Queen: 199, King: 229, 'Cal King': 229 },
    },
  ],
  [
    'bamboo-complete-duvet-cover-set',
    {
      name: 'Complete Bamboo Bedding Set',
      prices: { Twin: 249, 'Twin XL': 249, Full: 279, Queen: 279, King: 319, 'Cal King': 319 },
    },
  ],
  [
    'bamboo-comforter',
    {
      name: 'Bamboo Comforter',
      prices: { Full: 299, Queen: 299, King: 319, 'Cal King': 319 },
      comforter: true,
    },
  ],
]);

function money(amount) {
  return { amount: String(amount), currencyCode: CURRENCY };
}

function chunks(values, size) {
  const result = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

function parseVariant(rule, title) {
  const parts = title.split(' / ');
  if (rule.comforter) {
    if (parts.length !== 2 || parts[1] !== 'Bamboo') {
      throw new Error(`Unexpected Comforter variant title: ${title}`);
    }
    return { color: null, size: parts[0] };
  }
  if (parts.length !== 2 || !COLORS.has(parts[0])) {
    return null;
  }
  return { color: parts[0], size: parts[1] };
}

async function assertMarket(shopDomain, accessToken) {
  const query = `
    query PriceUpdateMarket($id: ID!) {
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
    throw new Error('Safety check failed: expected active USD Eideris US price list was not found.');
  }
  return { market, catalog };
}

async function listPriceRows(shopDomain, accessToken) {
  const query = `
    query PriceUpdateRows($id: ID!, $after: String) {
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

function resolveTargets(rows) {
  const targets = [];
  const counts = new Map();
  const variants = new Set();

  for (const row of rows) {
    const handle = row.variant.product.handle;
    const rule = RULES.get(handle);
    if (!rule) continue;
    const parsed = parseVariant(rule, row.variant.title);
    if (!parsed || rule.prices[parsed.size] === undefined) continue;
    if (variants.has(row.variant.id)) throw new Error(`Duplicate variant ${row.variant.id}.`);
    variants.add(row.variant.id);
    const key = `${handle}|${parsed.size}`;
    counts.set(key, (counts.get(key) || 0) + 1);

    const compareAt = rule.comforter ? null : row.compareAtPrice;
    targets.push({
      handle,
      product: rule.name,
      variantId: row.variant.id,
      variant: row.variant.title,
      color: parsed.color,
      size: parsed.size,
      beforePrice: Number(row.price.amount),
      beforeCompareAt: row.compareAtPrice ? Number(row.compareAtPrice.amount) : null,
      beforeOrigin: row.originType,
      afterPrice: rule.prices[parsed.size],
      afterCompareAt: compareAt ? Number(compareAt.amount) : null,
    });
  }

  if (targets.length !== EXPECTED_TARGETS || variants.size !== EXPECTED_TARGETS) {
    throw new Error(
      `Safety check failed: expected ${EXPECTED_TARGETS} unique targets, found ${targets.length}/${variants.size}.`
    );
  }
  for (const [handle, rule] of RULES) {
    for (const size of Object.keys(rule.prices)) {
      const expected = rule.comforter ? 1 : COLORS.size;
      const actual = counts.get(`${handle}|${size}`) || 0;
      if (actual !== expected) {
        throw new Error(`Safety check failed: ${handle} ${size} expected ${expected}, found ${actual}.`);
      }
    }
  }

  return targets.sort(
    (a, b) => a.product.localeCompare(b.product) || a.size.localeCompare(b.size) || a.variant.localeCompare(b.variant)
  );
}

function summarize(targets) {
  const summary = new Map();
  for (const target of targets) {
    const key = `${target.product}|${target.size}`;
    const current = summary.get(key) || {
      product: target.product,
      size: target.size,
      variants: 0,
      beforePrices: new Set(),
      afterPrice: target.afterPrice,
      compareAtChanges: 0,
    };
    current.variants += 1;
    current.beforePrices.add(target.beforePrice);
    if (target.beforeCompareAt !== target.afterCompareAt) current.compareAtChanges += 1;
    summary.set(key, current);
  }
  return [...summary.values()].map((row) => ({
    ...row,
    beforePrices: [...row.beforePrices].sort((a, b) => a - b),
  }));
}

function mutationInput(target) {
  return {
    variantId: target.variantId,
    price: money(target.afterPrice),
    compareAtPrice: target.afterCompareAt === null ? null : money(target.afterCompareAt),
  };
}

async function applyTargets(shopDomain, accessToken, targets) {
  const mutation = `
    mutation ApplyPriceUpdates($priceListId: ID!, $prices: [PriceListPriceInput!]!) {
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
  let updated = 0;
  for (const batch of chunks(targets, BATCH_SIZE)) {
    const result = await shopifyGraphQL(shopDomain, accessToken, mutation, {
      priceListId: PRICE_LIST_ID,
      prices: batch.map(mutationInput),
    });
    if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
    const payload = result.data?.priceListFixedPricesAdd;
    if (payload?.userErrors?.length) throw new Error(JSON.stringify(payload.userErrors));
    if (payload?.prices?.length !== batch.length) {
      throw new Error(`Mutation returned ${payload?.prices?.length || 0} prices for a ${batch.length}-item batch.`);
    }
    updated += batch.length;
  }
  return updated;
}

function verify(beforeTargets, afterRows) {
  const currentById = new Map(afterRows.map((row) => [row.variant.id, row]));
  const failures = [];
  let fixed = 0;
  for (const target of beforeTargets) {
    const row = currentById.get(target.variantId);
    const actualPrice = Number(row?.price?.amount);
    const actualCompareAt = row?.compareAtPrice ? Number(row.compareAtPrice.amount) : null;
    if (row?.originType === 'FIXED') fixed += 1;
    if (
      !row ||
      row.originType !== 'FIXED' ||
      row.price.currencyCode !== CURRENCY ||
      actualPrice !== target.afterPrice ||
      actualCompareAt !== target.afterCompareAt
    ) {
      failures.push({
        variantId: target.variantId,
        variant: target.variant,
        expectedPrice: target.afterPrice,
        actualPrice,
        expectedCompareAt: target.afterCompareAt,
        actualCompareAt,
        origin: row?.originType || null,
      });
    }
  }
  return { checked: beforeTargets.length, fixed, failures };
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
  const targets = resolveTargets(beforeRows);
  const result = {
    mode: APPLY ? 'apply' : 'dry-run',
    generatedAt: new Date().toISOString(),
    market: { id: market.id, name: market.name },
    catalog: { id: catalog.id, title: catalog.title },
    priceList: catalog.priceList,
    targetCount: targets.length,
    excludedSizeGuard: ['Single', 'Double', 'Super King', 'Enkel', 'Dubbel', 'Queensize', 'Kingsize'],
    summary: summarize(targets),
    comforterCompareAtClears: targets.filter(
      (target) => target.product === 'Bamboo Comforter' && target.beforeCompareAt !== null
    ).map((target) => ({ variant: target.variant, before: target.beforeCompareAt, after: null })),
  };

  if (!APPLY) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  result.updated = await applyTargets(account.shopDomain, token.accessToken, targets);
  const afterRows = await listPriceRows(account.shopDomain, token.accessToken);
  result.verification = verify(targets, afterRows);
  if (result.updated !== EXPECTED_TARGETS || result.verification.failures.length) {
    throw new Error(`Post-update verification failed: ${JSON.stringify(result.verification)}`);
  }
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
