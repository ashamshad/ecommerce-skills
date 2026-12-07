#!/usr/bin/env node

import { OAuth2Client } from 'google-auth-library';
import { getCredentials } from '../../lib/config.js';

const ACCOUNT_ID = '5688144758';
const ACCOUNT = `accounts/${ACCOUNT_ID}`;
const PRIMARY_SOURCE_ID = '10586456097';
const PRIMARY_SOURCE = `${ACCOUNT}/dataSources/${PRIMARY_SOURCE_ID}`;
const FEED_LABEL = 'USD_103475151177';
const CONTENT_LANGUAGE = 'en';
const SOURCE_DISPLAY_NAME = 'Eideris – US size exclusions';
const APPLY = process.argv.includes('--apply');

const WRONG_MARKET_SIZES = new Set(['Single', 'Double', 'Super King']);
const PRODUCT_RULES = new Map([
  ['10254386987337', { name: 'Complete Bedding Set', sizes: WRONG_MARKET_SIZES }],
  ['10190912356681', { name: 'Duvet Cover Set', sizes: WRONG_MARKET_SIZES }],
  ['10190883520841', { name: 'Duvet Cover', sizes: WRONG_MARKET_SIZES }],
  ['10231676830025', { name: 'Fitted Sheet', sizes: WRONG_MARKET_SIZES }],
  ['10231870488905', { name: 'Flat Sheet', sizes: WRONG_MARKET_SIZES }],
  [
    '9827091317065',
    {
      name: 'Sheet Set',
      sizes: new Set([
        'Single',
        'Double',
        'Super King',
        'Enkel',
        'Dubbel',
        'Queensize',
        'Kingsize',
      ]),
    },
  ],
  ['10254442725705', { name: 'Mattress Topper', sizes: WRONG_MARKET_SIZES }],
]);

const LEGACY_TOPPER_EXCLUSIONS = new Set([
  'shopify_GB_10254442725705_54722108457289', // Twin
  'shopify_GB_10254442725705_54722108522825', // Full
  'shopify_GB_10254442725705_54722108555593', // Queen
  'shopify_GB_10254442725705_54722108588361', // King
  'shopify_GB_10254442725705_54722108621129', // California King
  'shopify_GB_10254442725705_54722108686665', // Double
  'shopify_GB_10254442725705_54722108719433', // Super King
]);

const LEGACY_TOPPER_KEEP = 'shopify_GB_10254442725705_54722108490057'; // Twin XL converter

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function productIdFromOfferId(offerId) {
  return /^shopify_[^_]+_([^_]+)_([^_]+)$/.exec(offerId || '')?.[1];
}

function sizeFromProduct(product) {
  return (
    product.productAttributes?.size ||
    product.productAttributes?.title?.split(' / ').at(-1)?.trim()
  );
}

async function merchantFetch(accessToken, url, options = {}, retry = 0) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    if (retry < 5 && [429, 500, 502, 503, 504].includes(response.status)) {
      await sleep(1000 * 2 ** retry);
      return merchantFetch(accessToken, url, options, retry + 1);
    }
    throw new Error(`${options.method || 'GET'} ${url} failed (${response.status}): ${text}`);
  }
  return body;
}

async function listAll(accessToken, endpoint, collectionKey) {
  const results = [];
  let pageToken;
  do {
    const url = new URL(endpoint);
    url.searchParams.set('pageSize', '1000');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await merchantFetch(accessToken, url);
    results.push(...(page[collectionKey] || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return results;
}

async function getAccessToken() {
  const credentials = getCredentials('googleAds');
  const oauth = new OAuth2Client(credentials.clientId, credentials.clientSecret);
  oauth.setCredentials({ refresh_token: credentials.refreshToken });
  const result = await oauth.getAccessToken();
  if (!result.token) throw new Error('Google OAuth did not return an access token.');
  return result.token;
}

function resolveTargets(products) {
  const usdProducts = products.filter(
    (product) =>
      product.dataSource === PRIMARY_SOURCE &&
      product.feedLabel === FEED_LABEL &&
      product.contentLanguage === CONTENT_LANGUAGE &&
      product.productAttributes?.price?.currencyCode === 'USD'
  );

  const candidates = usdProducts.filter((product) => {
    if (LEGACY_TOPPER_EXCLUSIONS.has(product.offerId) || product.offerId === LEGACY_TOPPER_KEEP) {
      return true;
    }
    const productId = productIdFromOfferId(product.offerId);
    const rule = PRODUCT_RULES.get(productId);
    return Boolean(rule?.sizes.has(sizeFromProduct(product)));
  });

  const keep = candidates.find((product) => product.offerId === LEGACY_TOPPER_KEEP);
  const targets = candidates.filter((product) => product.offerId !== LEGACY_TOPPER_KEEP);
  const offerIds = new Set(targets.map((product) => product.offerId));

  if (!keep) throw new Error(`Safety check failed: retained Twin XL ${LEGACY_TOPPER_KEEP} was not found.`);
  if (candidates.length !== 163 || targets.length !== 162 || offerIds.size !== 162) {
    throw new Error(
      `Safety check failed: expected 163 candidates / 162 unique exclusions, found ${candidates.length} / ${targets.length} / ${offerIds.size}.`
    );
  }
  for (const legacyId of LEGACY_TOPPER_EXCLUSIONS) {
    if (!offerIds.has(legacyId)) throw new Error(`Safety check failed: legacy target missing: ${legacyId}`);
  }
  if (offerIds.has(LEGACY_TOPPER_KEEP)) {
    throw new Error('Safety check failed: the retained Twin XL converter was selected for exclusion.');
  }

  return { usdProducts, candidates, targets, keep };
}

function summarize(targets) {
  const counts = new Map();
  for (const product of targets) {
    const productId = productIdFromOfferId(product.offerId);
    const rule = PRODUCT_RULES.get(productId);
    const size = sizeFromProduct(product);
    const key = `${rule?.name || 'Unknown'} | ${size || 'Unknown'}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

async function findOrCreateSupplementalSource(accessToken) {
  const sources = await listAll(
    accessToken,
    `https://merchantapi.googleapis.com/datasources/v1/${ACCOUNT}/dataSources`,
    'dataSources'
  );
  const matches = sources.filter((source) => source.displayName === SOURCE_DISPLAY_NAME);
  if (matches.length > 1) throw new Error(`Found ${matches.length} supplemental sources named ${SOURCE_DISPLAY_NAME}.`);
  if (matches.length === 1) {
    const source = matches[0];
    if (!source.supplementalProductDataSource) {
      throw new Error(`Existing source ${source.name} is not a supplemental product data source.`);
    }
    if (
      source.fileInput ||
      source.supplementalProductDataSource.feedLabel ||
      source.supplementalProductDataSource.contentLanguage
    ) {
      throw new Error(`Existing source ${source.name} is not an unrestricted API supplemental source.`);
    }
    return { source, created: false };
  }

  const source = await merchantFetch(
    accessToken,
    `https://merchantapi.googleapis.com/datasources/v1/${ACCOUNT}/dataSources`,
    {
      method: 'POST',
      body: JSON.stringify({
        displayName: SOURCE_DISPLAY_NAME,
        // API supplemental sources must leave these source-level fields unset.
        // Each ProductInput below carries the exact USD feed label and language.
        supplementalProductDataSource: {},
      }),
    }
  );
  return { source, created: true };
}

async function linkSupplementalSource(accessToken, supplementalName) {
  const primaryUrl = `https://merchantapi.googleapis.com/datasources/v1/${PRIMARY_SOURCE}`;
  const primary = await merchantFetch(accessToken, primaryUrl);
  const current = primary.primaryProductDataSource?.defaultRule?.takeFromDataSources || [];
  const alreadyLinked = current.some((entry) => entry.supplementalDataSourceName === supplementalName);
  if (alreadyLinked) return { linked: false, rule: current };

  // Supplemental first gives its exclusion attribute priority; every other
  // product attribute still falls back to the Shopify primary source.
  const rule = [
    { supplementalDataSourceName: supplementalName },
    ...current.filter((entry) => entry.supplementalDataSourceName !== supplementalName),
  ];
  if (!rule.some((entry) => entry.self === true)) {
    throw new Error('Safety check failed: the primary source default rule does not contain self:true.');
  }

  const updateMask = encodeURIComponent('primaryProductDataSource.defaultRule');
  await merchantFetch(accessToken, `${primaryUrl}?updateMask=${updateMask}`, {
    method: 'PATCH',
    body: JSON.stringify({
      name: PRIMARY_SOURCE,
      primaryProductDataSource: { defaultRule: { takeFromDataSources: rule } },
    }),
  });
  return { linked: true, rule };
}

async function insertProductInputs(accessToken, dataSourceName, targets) {
  let nextIndex = 0;
  let completed = 0;
  const failures = [];
  const worker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= targets.length) return;
      const product = targets[index];
      try {
        const url = new URL(
          `https://merchantapi.googleapis.com/products/v1/${ACCOUNT}/productInputs:insert`
        );
        url.searchParams.set('dataSource', dataSourceName);
        await merchantFetch(accessToken, url, {
          method: 'POST',
          body: JSON.stringify({
            offerId: product.offerId,
            contentLanguage: CONTENT_LANGUAGE,
            feedLabel: FEED_LABEL,
            productAttributes: { excludedDestinations: ['SHOPPING_ADS'] },
          }),
        });
        completed += 1;
        if (completed % 25 === 0 || completed === targets.length) {
          console.log(`Inserted ${completed}/${targets.length} exclusions.`);
        }
      } catch (error) {
        failures.push({ offerId: product.offerId, error: error.message });
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, () => worker()));
  if (failures.length) {
    throw new Error(`Failed to insert ${failures.length} exclusions:\n${JSON.stringify(failures, null, 2)}`);
  }
  return completed;
}

async function main() {
  const accessToken = await getAccessToken();
  const products = await listAll(
    accessToken,
    `https://merchantapi.googleapis.com/products/v1/${ACCOUNT}/products`,
    'products'
  );
  const { usdProducts, targets, keep } = resolveTargets(products);
  const targetOfferIds = new Set(targets.map((product) => product.offerId));
  const nonUsdMatches = products.filter(
    (product) => product.feedLabel !== FEED_LABEL && targetOfferIds.has(product.offerId)
  );

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? 'apply' : 'dry-run',
        account: ACCOUNT,
        primarySource: PRIMARY_SOURCE,
        feedLabel: FEED_LABEL,
        usdProducts: usdProducts.length,
        exclusions: targets.length,
        processedShoppingAdsExclusions: targets.filter((product) =>
          product.productAttributes?.excludedDestinations?.includes('SHOPPING_ADS')
        ).length,
        nonUsdMatchingOffers: nonUsdMatches.length,
        nonUsdMatchingOffersWithShoppingAdsExclusion: nonUsdMatches.filter((product) =>
          product.productAttributes?.excludedDestinations?.includes('SHOPPING_ADS')
        ).length,
        retainedConverter: {
          offerId: keep.offerId,
          title: keep.productAttributes?.title,
          price: keep.productAttributes?.price,
          excludedDestinations: keep.productAttributes?.excludedDestinations || [],
        },
        breakdown: summarize(targets),
      },
      null,
      2
    )
  );

  if (!APPLY) {
    console.log('\nDry run only. Pass --apply to create/link the source and insert the exclusions.');
    return;
  }

  const { source, created } = await findOrCreateSupplementalSource(accessToken);
  console.log(`${created ? 'Created' : 'Reusing'} supplemental source ${source.name}.`);
  const link = await linkSupplementalSource(accessToken, source.name);
  console.log(`${link.linked ? 'Linked' : 'Already linked'} to ${PRIMARY_SOURCE}.`);
  const inserted = await insertProductInputs(accessToken, source.name, targets);

  const primary = await merchantFetch(
    accessToken,
    `https://merchantapi.googleapis.com/datasources/v1/${PRIMARY_SOURCE}`
  );
  const rule = primary.primaryProductDataSource?.defaultRule?.takeFromDataSources || [];
  if (!rule.some((entry) => entry.supplementalDataSourceName === source.name)) {
    throw new Error('Post-write verification failed: supplemental source is not linked to primary.');
  }

  console.log(
    JSON.stringify(
      {
        result: 'submitted',
        supplementalSource: source.name,
        created,
        linked: link.linked,
        productInputsInserted: inserted,
        primaryRule: rule,
        note: 'Processed-product and Google Ads eligibility updates are asynchronous.',
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
