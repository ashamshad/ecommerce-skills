#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const STORE_KEY = 'eiderisofficial';
const STORE = getAccount(STORE_KEY, 'shopify');
const CREDENTIALS = getCredentials('shopify', 'eiderisofficial');
const HERE = path.dirname(fileURLToPath(import.meta.url));

const PRODUCT_PLANS = {
  'bamboo-comforter': {
    sizes: [
      ['140 × 200 cm', 'Full'],
      ['160 × 200 cm', 'Queen'],
      ['180 × 200 cm', 'King'],
      ['200 × 220 cm', 'Cal King'],
    ],
  },
  'bamboo-duvet-cover': {
    sizes: [
      ['140 × 200 cm', 'Single'],
      ['160 × 200 cm', 'Double'],
      ['180 × 200 cm', 'Queen'],
      ['200 × 220 cm', 'Super King'],
    ],
  },
  'bamboo-fitted-sheet': {
    sizes: [
      ['90 × 200 cm', 'Single'],
      ['140 × 200 cm', 'Double'],
      ['160 × 200 cm', 'Queensize'],
      ['180 × 200 cm', 'Kingsize'],
    ],
  },
  'bamboo-flat-sheet': {
    sizes: [
      ['160 × 240 cm', 'Single'],
      ['220 × 260 cm', 'Super King'],
    ],
  },
  'bamboo-mattress-protector': {
    sizes: [
      ['90 × 200 cm', 'Twin'],
      ['140 × 200 cm', 'Full'],
      ['160 × 200 cm', 'Queen'],
      ['180 × 200 cm', 'King'],
    ],
  },
  'bamboo-mattress-topper': {
    sizes: [
      ['90 × 200 cm', 'Single'],
      ['140 × 200 cm', 'Double'],
      ['160 × 200 cm', 'Queen'],
      ['180 × 200 cm', 'King'],
    ],
  },
  'bamboo-memory-foam-pillow': {
    sharedVariantDimensions: '55 × 35 cm',
    sizes: [],
  },
  'bamboo-pillowcases-set': {
    sizes: [['70 × 80 cm', 'Standard']],
    packQuantity: 2,
  },
};

const TARGETS = Object.fromEntries(
  Object.entries(PRODUCT_PLANS).map(([handle, plan]) => [handle, plan.sizes.map(([size]) => size)]),
);

const POLISH_SIZE_METAOBJECTS = {
  '90 × 200 cm': { handle: 'pl-90-x-200-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/19407' },
  '140 × 200 cm': { handle: 'pl-140-x-200-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/19408' },
  '160 × 200 cm': { handle: 'pl-160-x-200-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/8527' },
  '180 × 200 cm': { handle: 'pl-180-x-200-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/8526' },
  '200 × 220 cm': { handle: 'pl-200-x-220-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/8526' },
  '160 × 240 cm': { handle: 'pl-160-x-240-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/8527' },
  '220 × 260 cm': { handle: 'pl-220-x-260-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/8526' },
  '70 × 80 cm': { handle: 'pl-70-x-80-cm', taxonomyReference: 'gid://shopify/TaxonomyValue/19409' },
};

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

async function loadPublications(accessToken) {
  const data = await gql(accessToken, `
    query MarketPublications {
      publications(first: 100, catalogType: MARKET) {
        nodes { id name catalog { id title status priceList { id currency parent { adjustment { type value } } } } }
      }
    }
  `);
  return data.publications.nodes;
}

async function loadMarkets(accessToken) {
  const data = await gql(accessToken, `
    query BeddingMarkets {
      markets(first: 100) {
        nodes {
          id name handle type status
          regions(first: 250) {
            nodes {
              id name
              ... on MarketRegionCountry { code }
            }
          }
          catalogs(first: 20) { nodes { id title status } }
        }
      }
    }
  `);
  return data.markets.nodes;
}

async function loadProduct(accessToken, handle, publicationIds) {
  const data = await gql(accessToken, `
    query PolishBeddingProduct(
      $query: String!
      $us: ID!
      $eu: ID!
      $uk: ID!
      $se: ID!
      $pl: ID!
    ) {
      products(first: 1, query: $query) {
        nodes {
          id handle title status options {
            id name position
            linkedMetafield { namespace key }
            optionValues { id name linkedMetafieldValue }
          }
          variants(first: 250) {
            nodes {
              id title sku price compareAtPrice taxable inventoryPolicy inventoryQuantity
              selectedOptions { name value }
              inventoryItem {
                id tracked requiresShipping
                measurement { weight { unit value } }
              }
              publishedUS: publishedOnPublication(publicationId: $us)
              publishedEU: publishedOnPublication(publicationId: $eu)
              publishedUK: publishedOnPublication(publicationId: $uk)
              publishedSE: publishedOnPublication(publicationId: $se)
              publishedPL: publishedOnPublication(publicationId: $pl)
              metafields(first: 20, namespace: "custom") { nodes { namespace key type value } }
              resourcePublicationsV2(first: 100) { nodes { publication { id name } } }
            }
          }
        }
      }
    }
  `, { query: `handle:${handle}`, ...publicationIds });
  const product = data.products.nodes[0];
  if (!product) throw new Error(`Missing product: ${handle}`);
  return product;
}

function summarizeProduct(product) {
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    status: product.status,
    options: product.options.map((option) => ({
      id: option.id,
      name: option.name,
      position: option.position,
      linkedMetafield: option.linkedMetafield,
      optionValues: option.optionValues,
      values: option.optionValues.map((value) => value.name),
    })),
    variants: product.variants.nodes.map((variant) => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      taxable: variant.taxable,
      inventoryPolicy: variant.inventoryPolicy,
      inventoryQuantity: variant.inventoryQuantity,
      inventoryItem: variant.inventoryItem,
      selectedOptions: variant.selectedOptions,
      marketPublishing: {
        US: variant.publishedUS,
        EU: variant.publishedEU,
        UK: variant.publishedUK,
        SE: variant.publishedSE,
        PL: variant.publishedPL,
      },
      metafields: variant.metafields.nodes,
      publications: variant.resourcePublicationsV2.nodes.map((node) => ({
        id: node.publication.id,
        name: node.publication.name,
      })),
    })),
  };
}

async function audit(accessToken) {
  const publications = await loadPublications(accessToken);
  const markets = await loadMarkets(accessToken);
  const publicationIdByTitle = Object.fromEntries(
    publications.map((publication) => [publication.catalog.title, publication.id]),
  );
  const publicationIds = {
    us: publicationIdByTitle['Eideris US'],
    eu: publicationIdByTitle.Europe,
    uk: publicationIdByTitle['United Kingdom'],
    se: publicationIdByTitle.Sweden,
    pl: publicationIdByTitle.Poland,
  };
  if (Object.values(publicationIds).some((id) => !id)) {
    throw new Error(`Missing required market publication: ${JSON.stringify(publicationIds)}`);
  }
  const products = [];
  for (const handle of Object.keys(TARGETS)) {
    products.push(summarizeProduct(await loadProduct(accessToken, handle, publicationIds)));
  }
  const linkedBeddingSizeIds = [...new Set(products.flatMap((product) =>
    product.options
      .filter((option) => option.linkedMetafield?.key === 'bedding-size')
      .flatMap((option) => option.optionValues.map((value) => value.linkedMetafieldValue).filter(Boolean)),
  ))];
  let linkedBeddingSizes = [];
  if (linkedBeddingSizeIds.length) {
    const linked = await gql(accessToken, `
      query LinkedBeddingSizes($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Metaobject { id type handle displayName fields { key value } }
        }
      }
    `, { ids: linkedBeddingSizeIds });
    linkedBeddingSizes = linked.nodes.filter(Boolean);
  }
  return {
    capturedAt: new Date().toISOString(),
    mode: APPLY ? 'apply' : 'dry-run',
    publications,
    markets,
    publicationIds,
    targets: TARGETS,
    products,
    linkedBeddingSizes,
  };
}

function normalized(value) {
  return String(value).trim().toLowerCase();
}

function sizeOption(product) {
  return product.options.find((option) => /size/i.test(option.name));
}

function optionMap(variant) {
  return Object.fromEntries(variant.selectedOptions.map((option) => [option.name, option.value]));
}

function optionKey(product, values) {
  return product.options.map((option) => values[option.name] || '').join('\u0000');
}

function skuPart(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/×/g, 'X')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase();
}

function buildSku(product, values) {
  const productPart = product.handle
    .replace(/^bamboo-/, '')
    .split('-')
    .map((part) => part.slice(0, 4))
    .join('')
    .toUpperCase();
  const variantPart = product.options.map((option) => skuPart(values[option.name])).join('-');
  return `EID-PL-${productPart}-${variantPart}`.slice(0, 250);
}

function sourceVariantFor(product, sourceSize, nonSizeValues) {
  const size = sizeOption(product);
  return product.variants.find((variant) => {
    const values = optionMap(variant);
    if (normalized(values[size.name]) !== normalized(sourceSize)) return false;
    return Object.entries(nonSizeValues).every(([name, value]) => values[name] === value);
  });
}

function uniqueNonSizeCombinations(product) {
  const size = sizeOption(product);
  const combinations = new Map();
  for (const variant of product.variants) {
    const values = optionMap(variant);
    const nonSizeValues = Object.fromEntries(
      product.options.filter((option) => option.name !== size.name).map((option) => [option.name, values[option.name]]),
    );
    combinations.set(optionKey({ options: product.options.filter((option) => option.name !== size.name) }, nonSizeValues), nonSizeValues);
  }
  return [...combinations.values()];
}

function desiredVariants(product, plan) {
  const size = sizeOption(product);
  if (!size) return [];
  const combinations = uniqueNonSizeCombinations(product);
  const variants = [];
  for (const [targetSize, sourceSize] of plan.sizes) {
    for (const nonSizeValues of combinations) {
      const source = sourceVariantFor(product, sourceSize, nonSizeValues);
      if (!source) {
        throw new Error(`${product.handle}: missing source ${sourceSize} for ${JSON.stringify(nonSizeValues)}`);
      }
      const values = { ...nonSizeValues, [size.name]: targetSize };
      variants.push({
        targetSize,
        sourceSize,
        values,
        source,
        key: optionKey(product, values),
      });
    }
  }
  return variants;
}

function createInput(product, desired, plan) {
  const metafields = [
    { namespace: 'custom', key: 'finished_dimensions', type: 'single_line_text_field', value: desired.targetSize },
    { namespace: 'custom', key: 'market_code', type: 'single_line_text_field', value: 'PL' },
  ];
  if (plan.packQuantity) {
    metafields.push({ namespace: 'custom', key: 'pack_quantity', type: 'number_integer', value: String(plan.packQuantity) });
  }
  return {
    optionValues: product.options.map((option) => {
      const name = desired.values[option.name];
      if (!option.linkedMetafield) return { optionName: option.name, name };
      const optionValue = option.optionValues.find((value) => value.name === name);
      if (!optionValue?.linkedMetafieldValue) {
        throw new Error(`${product.handle}: missing linked option value ${option.name}=${name}`);
      }
      return { optionId: option.id, id: optionValue.id };
    }),
    price: desired.source.price,
    compareAtPrice: desired.source.compareAtPrice,
    taxable: desired.source.taxable,
    inventoryPolicy: 'DENY',
    inventoryItem: {
      sku: buildSku(product, desired.values),
      tracked: true,
      requiresShipping: desired.source.inventoryItem.requiresShipping,
    },
    metafields,
  };
}

async function loadBeddingSizeMetaobjects(accessToken) {
  const entries = [];
  let cursor = null;
  do {
    const data = await gql(accessToken, `
      query BeddingSizeMetaobjects($cursor: String) {
        metaobjects(type: "shopify--bedding-size", first: 100, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes { id type handle displayName fields { key value } }
        }
      }
    `, { cursor });
    entries.push(...data.metaobjects.nodes);
    cursor = data.metaobjects.pageInfo.hasNextPage ? data.metaobjects.pageInfo.endCursor : null;
  } while (cursor);
  return entries;
}

async function createBeddingSizeMetaobject(accessToken, label, spec) {
  const data = await gql(accessToken, `
    mutation CreateBeddingSizeMetaobject($metaobject: MetaobjectCreateInput!) {
      metaobjectCreate(metaobject: $metaobject) {
        metaobject { id type handle displayName fields { key value } }
        userErrors { field message code }
      }
    }
  `, {
    metaobject: {
      type: 'shopify--bedding-size',
      handle: spec.handle,
      fields: [
        { key: 'label', value: label },
        { key: 'taxonomy_reference', value: spec.taxonomyReference },
      ],
    },
  });
  assertUserErrors(data.metaobjectCreate.userErrors);
  return data.metaobjectCreate.metaobject;
}

async function ensurePolishBeddingSizeMetaobjects(accessToken) {
  const existing = await loadBeddingSizeMetaobjects(accessToken);
  const byHandle = new Map(existing.map((entry) => [entry.handle, entry]));
  const byLabel = new Map(existing.map((entry) => [entry.displayName, entry]));
  const result = {};
  for (const [label, spec] of Object.entries(POLISH_SIZE_METAOBJECTS)) {
    let entry = byHandle.get(spec.handle) || byLabel.get(label);
    if (!entry) {
      entry = await createBeddingSizeMetaobject(accessToken, label, spec);
      console.log(`Created linked bedding-size value: ${label}`);
    }
    result[label] = entry.id;
  }
  return result;
}

async function ensureLinkedSizeOptionValues(accessToken, product, targetSizes, metaobjectIds) {
  const option = sizeOption(product);
  if (!option?.linkedMetafield) return product;
  const currentIds = new Set(option.optionValues.map((value) => value.linkedMetafieldValue).filter(Boolean));
  const valuesToAdd = targetSizes
    .map((size) => metaobjectIds[size])
    .filter((id) => id && !currentIds.has(id))
    .map((linkedMetafieldValue) => ({ linkedMetafieldValue }));
  if (valuesToAdd.length) {
    const data = await gql(accessToken, `
      mutation AddLinkedSizeValues(
        $productId: ID!
        $option: OptionUpdateInput!
        $optionValuesToAdd: [OptionValueCreateInput!]
      ) {
        productOptionUpdate(
          productId: $productId
          option: $option
          optionValuesToAdd: $optionValuesToAdd
          variantStrategy: LEAVE_AS_IS
        ) {
          product { id }
          userErrors { field message code }
        }
      }
    `, {
      productId: product.id,
      option: { id: option.id },
      optionValuesToAdd: valuesToAdd,
    });
    assertUserErrors(data.productOptionUpdate.userErrors);
  }
  return product;
}

async function createVariants(accessToken, product, inputs) {
  if (!inputs.length) return [];
  const data = await gql(accessToken, `
    mutation CreatePolishVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkCreate(productId: $productId, variants: $variants, strategy: DEFAULT) {
        productVariants { id title sku selectedOptions { name value } }
        userErrors { field message }
      }
    }
  `, { productId: product.id, variants: inputs });
  assertUserErrors(data.productVariantsBulkCreate.userErrors);
  return data.productVariantsBulkCreate.productVariants;
}

async function setVariantPublications(accessToken, variantId, publicationIds, publish) {
  if (!publicationIds.length) return;
  const operation = publish ? 'publishablePublish' : 'publishableUnpublish';
  const data = await gql(accessToken, `
    mutation SetVariantPublications($id: ID!, $input: [PublicationInput!]!) {
      ${operation}(id: $id, input: $input) {
        publishable { ... on ProductVariant { id } }
        userErrors { field message }
      }
    }
  `, { id: variantId, input: publicationIds.map((publicationId) => ({ publicationId })) });
  assertUserErrors(data[operation].userErrors);
}

async function setVariantMetafields(accessToken, variantId, metafields) {
  const data = await gql(accessToken, `
    mutation SetVariantMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id namespace key type value }
        userErrors { field message code }
      }
    }
  `, { metafields: metafields.map((metafield) => ({ ownerId: variantId, ...metafield })) });
  assertUserErrors(data.metafieldsSet.userErrors);
}

function buildPlan(state) {
  const plans = [];
  for (const product of state.products) {
    const config = PRODUCT_PLANS[product.handle];
    if (config.sharedVariantDimensions) {
      plans.push({
        handle: product.handle,
        productId: product.id,
        sharedVariant: product.variants[0],
        create: [],
        desiredCount: 1,
        legacyPolandVariantIds: [],
      });
      continue;
    }
    const desired = desiredVariants(product, config);
    const currentByKey = new Map(product.variants.map((variant) => [optionKey(product, optionMap(variant)), variant]));
    const existingDesired = desired.filter((item) => currentByKey.has(item.key));
    const create = desired.filter((item) => !currentByKey.has(item.key));
    const desiredIds = new Set(existingDesired.map((item) => currentByKey.get(item.key).id));
    const legacyPolandVariantIds = product.variants
      .filter((variant) => variant.marketPublishing.PL && !desiredIds.has(variant.id))
      .map((variant) => variant.id);
    plans.push({
      handle: product.handle,
      productId: product.id,
      product,
      config,
      desired,
      create,
      existingDesired,
      desiredCount: desired.length,
      legacyPolandVariantIds,
    });
  }
  return plans;
}

function summarizePlan(plans) {
  return plans.map((plan) => ({
    handle: plan.handle,
    desiredPolandVariants: plan.desiredCount,
    create: plan.create.length,
    existingDesired: plan.existingDesired?.length || 0,
    unpublishLegacyFromPoland: plan.legacyPolandVariantIds.length,
    sharedVariantDimensions: PRODUCT_PLANS[plan.handle].sharedVariantDimensions || null,
  }));
}

async function applyPlan(accessToken, state, plans) {
  const nonPolandPublications = ['us', 'eu', 'uk', 'se'].map((key) => state.publicationIds[key]);
  const metricSizeMetaobjectIds = await ensurePolishBeddingSizeMetaobjects(accessToken);
  const report = [];
  for (const plan of plans) {
    if (plan.sharedVariant) {
      await setVariantMetafields(accessToken, plan.sharedVariant.id, [
        {
          namespace: 'custom',
          key: 'finished_dimensions',
          type: 'single_line_text_field',
          value: PRODUCT_PLANS[plan.handle].sharedVariantDimensions,
        },
      ]);
      report.push({ handle: plan.handle, created: 0, sharedVariantUpdated: plan.sharedVariant.id });
      continue;
    }

    await ensureLinkedSizeOptionValues(
      accessToken,
      plan.product,
      plan.config.sizes.map(([size]) => size),
      metricSizeMetaobjectIds,
    );
    const productWithMetricOptions = summarizeProduct(
      await loadProduct(accessToken, plan.handle, state.publicationIds),
    );
    const inputs = plan.create.map((desired) => createInput(productWithMetricOptions, desired, plan.config));
    const created = await createVariants(accessToken, productWithMetricOptions, inputs);
    const refreshed = summarizeProduct(await loadProduct(accessToken, plan.handle, state.publicationIds));
    const refreshedByKey = new Map(refreshed.variants.map((variant) => [optionKey(refreshed, optionMap(variant)), variant]));
    const desiredVariantIds = plan.desired.map((desired) => {
      const variant = refreshedByKey.get(desired.key);
      if (!variant) throw new Error(`${plan.handle}: created variant not found for ${desired.key}`);
      return variant.id;
    });

    for (const variantId of desiredVariantIds) {
      await setVariantPublications(accessToken, variantId, nonPolandPublications, false);
      await setVariantPublications(accessToken, variantId, [state.publicationIds.pl], true);
    }
    for (const variantId of plan.legacyPolandVariantIds) {
      await setVariantPublications(accessToken, variantId, [state.publicationIds.pl], false);
    }
    report.push({
      handle: plan.handle,
      created: created.length,
      desiredVariantIds,
      unpublishedLegacyFromPoland: plan.legacyPolandVariantIds.length,
    });
    console.log(`${plan.handle}: created ${created.length}; Poland ${desiredVariantIds.length}; removed legacy ${plan.legacyPolandVariantIds.length}`);
  }
  return report;
}

function verifyAfter(state) {
  for (const product of state.products) {
    const config = PRODUCT_PLANS[product.handle];
    if (config.sharedVariantDimensions) {
      if (!product.variants[0]?.marketPublishing.PL) throw new Error(`${product.handle}: shared variant is not published in Poland`);
      continue;
    }
    const wantedSizes = new Set(config.sizes.map(([size]) => size));
    const size = sizeOption(product);
    const polish = product.variants.filter((variant) => variant.marketPublishing.PL);
    if (polish.length === 0) throw new Error(`${product.handle}: no Polish variants published`);
    if (polish.length !== config.sizes.length * uniqueNonSizeCombinations(product).length) {
      throw new Error(`${product.handle}: expected ${config.sizes.length * uniqueNonSizeCombinations(product).length} Polish variants, got ${polish.length}`);
    }
    for (const variant of product.variants) {
      const variantSize = optionMap(variant)[size.name];
      if (variant.marketPublishing.PL !== wantedSizes.has(variantSize)) {
        throw new Error(`${product.handle}: incorrect Poland publication for ${variant.title}`);
      }
      if (wantedSizes.has(variantSize)) {
        for (const market of ['US', 'EU', 'UK', 'SE']) {
          if (variant.marketPublishing[market]) {
            throw new Error(`${product.handle}: Polish variant leaked into ${market}: ${variant.title}`);
          }
        }
      }
    }
  }
}

async function main() {
  const { accessToken, scope } = await getShopifyAccessToken(
    STORE.shopDomain,
    CREDENTIALS.clientId,
    CREDENTIALS.clientSecret,
  );
  const state = await audit(accessToken);
  const plans = buildPlan(state);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(HERE, 'backups', `poland-single-bedding-variants-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), `${JSON.stringify(state, null, 2)}\n`);
  writeFileSync(path.join(backupDir, 'plan.json'), `${JSON.stringify(summarizePlan(plans), null, 2)}\n`);
  console.log(JSON.stringify({
    mode: state.mode,
    scope,
    backupDir,
    publications: state.publications,
    plan: summarizePlan(plans),
    products: state.products.map((product) => ({
      handle: product.handle,
      options: product.options,
      variantCount: product.variants.length,
      sampleVariants: product.variants.slice(0, 5),
    })),
  }, null, 2));
  if (!APPLY) return;

  const report = await applyPlan(accessToken, state, plans);
  writeFileSync(path.join(backupDir, 'apply-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  const after = await audit(accessToken);
  verifyAfter(after);
  writeFileSync(path.join(backupDir, 'after-state.json'), `${JSON.stringify(after, null, 2)}\n`);
  console.log(JSON.stringify({ verified: true, backupDir, report }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
