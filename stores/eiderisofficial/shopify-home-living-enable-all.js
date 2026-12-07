#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ONLINE_STORE = 'gid://shopify/Publication/291506258249';
const GOOGLE = 'gid://shopify/Publication/298330784073';
const POLAND = 'gid://shopify/Publication/330530750793';
const BLOCKING_TAGS = ['DATA-INCOMPLETE', 'PL Electrical Compliance Review Required'];
const REQUIRED_METAFIELDS = [
  'pdp_profile', 'product_features_one', 'product_features_two', 'product_features_three',
  'short_title', 'collection_title', 'material', 'why_you_ll_love_it', 'what_s_included',
  'care', 'home_living_highlights', 'home_living_specifications', 'home_living_details',
  'home_living_benefits', 'product_faqs', 'home_living_style_quality',
  'home_living_description_images', 'home_living_packed_with_care', 'source_product_url',
];
const LEGACY_NO_SOURCE = new Set([
  'chic-woven-decorative-throw-blanket',
  'cozy-luxury-cotton-blanket-elegant-boho-jacquard-sofa-blanket-bedspread',
  'lightweight-summer-throw-breathable-versatile-for-sofa-bed-travel',
  'chenille-sofa-cushion-cover-soft-solid-color-design-elegant-decoration-for-living-room-bedroom',
  'plush-cushion-cover-with-nub-texture-ultra-soft-for-sofa-bed',
  'non-slip-quick-drying-bath-mat-ultra-absorbent-design',
  'geprgte-rutschfeste-badmatte-mit-memory-schaum-komfort-karnz',
  'luxe-quality-stripped-cotton-towel',
  'cotton-linen-tablecloth-with-a-daisy-pattern',
  'landlicher-wasserdichter-dekorativer-duschvorhang',
]);
const LEAF_COLLECTIONS = new Map([
  ['cushion-covers', ['home-living', 'home-textiles', 'cushion-covers']],
  ['throws-blankets', ['home-living', 'home-textiles', 'throws-blankets']],
  ['towels', ['home-living', 'bathroom', 'towels']],
  ['bath-mats', ['home-living', 'bathroom', 'bath-mats']],
  ['shower-curtains', ['home-living', 'bathroom', 'shower-curtains']],
  ['rugs', ['home-living', 'rugs']],
  ['table-linen', ['home-living', 'kitchen-dining', 'table-linen']],
  ['tableware-serveware', ['home-living', 'kitchen-dining', 'tableware-serveware']],
  ['drinkware-barware', ['home-living', 'kitchen-dining', 'drinkware-barware']],
  ['cutlery', ['home-living', 'kitchen-dining', 'cutlery']],
  ['cookware-food-prep', ['home-living', 'kitchen-dining', 'cookware-food-prep']],
  ['kitchen-storage-organisation', ['home-living', 'kitchen-dining', 'kitchen-storage-organisation']],
  ['kitchen-mats-textiles', ['home-living', 'kitchen-dining', 'kitchen-mats-textiles']],
]);

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  requireScopes(scope, ['write_products', 'write_publications']);

  const census = await loadCensus(account.shopDomain, accessToken);
  const candidates = census.filter((product) => product.status === 'DRAFT' && !hasBlockingTag(product));
  const blocked = census.filter((product) => product.status !== 'ACTIVE' && !candidates.includes(product));
  const enabledCensus = census.filter((product) => product.status !== 'ARCHIVED');
  const enabledDetails = await mapLimit(enabledCensus, 1, (product) => loadProduct(account.shopDomain, accessToken, product.handle));
  const details = enabledDetails.filter((product) => product.status === 'DRAFT');
  validate(details);
  for (const product of enabledDetails) buildRelevantTags(product);
  const sourceChecks = await mapLimit(details.filter((product) => !LEGACY_NO_SOURCE.has(product.handle)), 4, verifySource);
  const plan = buildPlan(census, details, enabledDetails, blocked, sourceChecks);
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `home-living-enable-all-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify({ census, enabledDetails, sourceChecks }, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  await mapLimit(enabledDetails, 5, async (product) => {
    await updateProduct(account.shopDomain, accessToken, product, buildRelevantTags(product));
    if (product.status === 'DRAFT') {
      await publishResource(account.shopDomain, accessToken, product.id, [ONLINE_STORE, GOOGLE, POLAND]);
      for (const variant of product.variants.nodes.filter((item) => !item.polandPublished)) {
        await publishResource(account.shopDomain, accessToken, variant.id, [POLAND]);
      }
    }
  });
  await mapLimit(census.filter((product) => product.status === 'ARCHIVED'), 3, (product) =>
    updateArchivedTags(account.shopDomain, accessToken, product));

  const afterCensus = await loadCensus(account.shopDomain, accessToken);
  const after = await mapLimit(enabledDetails, 1, (product) => loadProduct(account.shopDomain, accessToken, product.handle));
  validateAfter(after);
  if (afterCensus.some((product) => product.tags.includes('CJ Mapping Required'))) {
    throw new Error('A Home & Living product still carries CJ Mapping Required.');
  }
  const report = {
    result: 'published',
    activatedProducts: details.length,
    activatedVariants: details.reduce((total, product) => total + product.variants.nodes.length, 0),
    taggedEnabledProducts: after.length,
    cjMappingTagsRemoved: census.length,
    homeLivingStatusAfter: statusSummary(afterCensus),
    excluded: blocked.map(excludedSummary),
    backupDir,
    note: 'Merchant Center ingestion and review remain asynchronous.',
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify({ census: afterCensus, products: after }, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function loadCensus(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query HomeLivingEnableCensus($online: ID!, $google: ID!, $poland: ID!) {
      products(first: 250) {
        nodes {
          id title handle status vendor templateSuffix tags
          variantsCount { count }
          onlinePublished: publishedOnPublication(publicationId: $online)
          googlePublished: publishedOnPublication(publicationId: $google)
          polandPublished: publishedOnPublication(publicationId: $poland)
          collections(first: 20) { nodes { title handle } }
        }
      }
    }
  `, { online: ONLINE_STORE, google: GOOGLE, poland: POLAND });
  assertGraphQL(result);
  return result.data.products.nodes.filter((product) => product.templateSuffix === 'home-living');
}

async function loadProduct(shopDomain, accessToken, handle) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
    query HomeLivingEnableProduct($handle: String!, $online: ID!, $google: ID!, $poland: ID!) {
      productByHandle(handle: $handle) {
        id title handle status vendor templateSuffix tags descriptionHtml
        onlinePublished: publishedOnPublication(publicationId: $online)
        googlePublished: publishedOnPublication(publicationId: $google)
        polandPublished: publishedOnPublication(publicationId: $poland)
        variantsCount { count }
        collections(first: 20) { nodes { id title handle } }
        media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
        metafields(first: 100, namespace: "custom") { nodes { id key type value } }
        variants(first: 250) {
          nodes {
            id title sku price inventoryPolicy inventoryQuantity
            googlePublished: publishedOnPublication(publicationId: $google)
            polandPublished: publishedOnPublication(publicationId: $poland)
          }
        }
      }
    }
    `, { handle, online: ONLINE_STORE, google: GOOGLE, poland: POLAND });
    const throttled = result.errors?.some((error) => error.extensions?.code === 'THROTTLED');
    if (throttled) {
      await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
      continue;
    }
    assertGraphQL(result);
    if (!result.data.productByHandle) throw new Error(`Missing product: ${handle}`);
    return result.data.productByHandle;
  }
  throw new Error(`${handle}: exhausted Shopify throttle retries.`);
}

function validate(products) {
  if (![0, 95].includes(products.length)) throw new Error(`Expected either 95 initial Drafts or 0 on an idempotent rerun, found ${products.length}.`);
  for (const product of products) {
    if (product.status !== 'DRAFT' || product.vendor !== 'Eideris' || product.templateSuffix !== 'home-living') {
      throw new Error(`${product.handle}: status/vendor/template mismatch.`);
    }
    if (hasBlockingTag(product)) throw new Error(`${product.handle}: blocking workflow tag.`);
    const leaves = product.collections.nodes.map((item) => item.handle).filter((handle) => LEAF_COLLECTIONS.has(handle));
    if (leaves.length !== 1) throw new Error(`${product.handle}: expected one supported leaf collection, found ${leaves.join(', ') || 'none'}.`);
    const memberships = new Set(product.collections.nodes.map((item) => item.handle));
    for (const handle of LEAF_COLLECTIONS.get(leaves[0])) {
      if (!memberships.has(handle)) throw new Error(`${product.handle}: missing collection ${handle}.`);
    }
    const fields = new Map(product.metafields.nodes.map((item) => [item.key, item.value]));
    const required = LEGACY_NO_SOURCE.has(product.handle)
      ? REQUIRED_METAFIELDS.filter((key) => key !== 'source_product_url')
      : REQUIRED_METAFIELDS;
    const missing = required.filter((key) => !String(fields.get(key) || '').trim());
    if (missing.length) throw new Error(`${product.handle}: missing metafields ${missing.join(', ')}.`);
    if (product.media.nodes.filter((item) => item.status === 'READY').length < 1) {
      throw new Error(`${product.handle}: no ready product image.`);
    }
    if (!product.variants.nodes.length || product.variantsCount.count !== product.variants.nodes.length) {
      throw new Error(`${product.handle}: variant read/count mismatch.`);
    }
    if (product.variants.nodes.some((variant) => Number(variant.price) <= 0 || variant.inventoryPolicy !== 'CONTINUE')) {
      throw new Error(`${product.handle}: invalid price or continue-selling policy.`);
    }
    const customerText = [...fields.entries()].filter(([key]) => key !== 'source_product_url').map(([, value]) => value).join(' ');
    if (/\b(todo|tbc|unknown|placeholder|confirm before|supplier)\b/i.test(`${product.descriptionHtml} ${customerText}`)) {
      throw new Error(`${product.handle}: ambiguous customer-facing text.`);
    }
  }
}

async function verifySource(product) {
  const source = product.metafields.nodes.find((item) => item.key === 'source_product_url')?.value;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(`${source}.js`);
    if (response.ok) {
      const body = await response.json();
      if (!body.handle || !body.variants?.length || !body.images?.length) throw new Error(`${product.handle}: incomplete live source.`);
      return { handle: product.handle, source, sourceHandle: body.handle, variants: body.variants.length, images: body.images.length, available: body.available };
    }
    if (response.status !== 429 || attempt === 5) throw new Error(`${product.handle}: source returned ${response.status}.`);
    await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
  }
  throw new Error(`${product.handle}: source verification exhausted retries.`);
}

function buildPlan(census, products, enabledProducts, blocked, sourceChecks) {
  const before = statusSummary(census);
  const collectionCounts = {};
  for (const product of products) {
    const leaf = product.collections.nodes.map((item) => item.handle).find((handle) => LEAF_COLLECTIONS.has(handle));
    const title = product.collections.nodes.find((item) => item.handle === leaf)?.title || leaf;
    collectionCounts[title] = (collectionCounts[title] || 0) + 1;
  }
  return {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    before,
    changes: {
      products: products.length,
      variants: products.reduce((total, product) => total + product.variants.nodes.length, 0),
      status: 'DRAFT → ACTIVE',
      onlineStore: 'unpublished → published',
      googleAndYouTube: 'unpublished → published',
      polandCatalogue: 'unpublished → published',
      inventoryPolicy: 'unchanged: CONTINUE',
      cjMappingTag: 'removed from every Home & Living product',
      prices: 'unchanged: imported working prices',
      tags: {
        cjMappingRequired: `removed from ${census.length}/${census.length} Home & Living products`,
        enabledProducts: `${enabledProducts.length} receive evidence-based category, room, use, material, feature and style tags`,
        unsupportedPromotionalClaims: 'none added',
      },
      byLeafCollection: Object.fromEntries(Object.entries(collectionCounts).sort(([a], [b]) => a.localeCompare(b))),
    },
    after: {
      active: before.active + products.length,
      draft: before.draft - products.length,
      archived: before.archived,
      onlinePublished: before.onlinePublished + products.length,
      googlePublished: before.googlePublished + products.length,
      polandPublished: before.polandPublished + products.length,
    },
    excluded: blocked.map(excludedSummary),
    validation: {
      completeProducts: products.length,
      liveSansotiSources: sourceChecks.length,
      legacyProductsWithoutRecordedSource: products.filter((product) => LEGACY_NO_SOURCE.has(product.handle)).length,
    },
  };
}

function statusSummary(products) {
  return {
    total: products.length,
    active: products.filter((item) => item.status === 'ACTIVE').length,
    draft: products.filter((item) => item.status === 'DRAFT').length,
    archived: products.filter((item) => item.status === 'ARCHIVED').length,
    onlinePublished: products.filter((item) => item.onlinePublished).length,
    googlePublished: products.filter((item) => item.googlePublished).length,
    polandPublished: products.filter((item) => item.polandPublished).length,
  };
}

function validateAfter(products) {
  for (const product of products) {
    if (product.status !== 'ACTIVE' || !product.onlinePublished || !product.googlePublished || !product.polandPublished) {
      throw new Error(`${product.handle}: post-publish verification failed.`);
    }
    if (product.variants.nodes.some((variant) => !variant.polandPublished)) {
      throw new Error(`${product.handle}: a variant is missing from Poland.`);
    }
    if (product.tags.includes('CJ Mapping Required')) throw new Error(`${product.handle}: CJ workflow tag remains.`);
    if (!product.tags.some((tag) => tag.startsWith('Room: ')) || !product.tags.some((tag) => tag.startsWith('Use: '))) {
      throw new Error(`${product.handle}: relevant room/use tags are missing.`);
    }
  }
}

function buildRelevantTags(product) {
  const generatedPrefixes = ['Room: ', 'Use: ', 'Material: ', 'Feature: ', 'Style: ', 'Season: ', 'Format: '];
  const tags = new Set(product.tags.filter((tag) => tag !== 'CJ Mapping Required' && !generatedPrefixes.some((prefix) => tag.startsWith(prefix))));
  const collections = new Set(product.collections.nodes.map((item) => item.handle));
  const leaf = [...collections].find((handle) => LEAF_COLLECTIONS.has(handle));
  const roomByLeaf = {
    'cushion-covers': 'Room: Living Room & Bedroom',
    'throws-blankets': 'Room: Living Room & Bedroom',
    rugs: 'Room: Living Room & Bedroom',
    towels: 'Room: Bathroom',
    'bath-mats': 'Room: Bathroom',
    'shower-curtains': 'Room: Bathroom',
    'table-linen': 'Room: Kitchen & Dining',
    'tableware-serveware': 'Room: Kitchen & Dining',
    'drinkware-barware': 'Room: Kitchen & Dining',
    cutlery: 'Room: Kitchen & Dining',
    'cookware-food-prep': 'Room: Kitchen & Dining',
    'kitchen-storage-organisation': 'Room: Kitchen & Dining',
    'kitchen-mats-textiles': 'Room: Kitchen & Dining',
  };
  const useByLeaf = {
    'cushion-covers': 'Use: Sofa & Bed',
    'throws-blankets': 'Use: Sofa & Bed',
    rugs: 'Use: Floor Covering',
    towels: 'Use: Bath & Hand',
    'bath-mats': 'Use: Bathroom Floor',
    'shower-curtains': 'Use: Shower & Bath',
    'table-linen': 'Use: Dining Table',
    'tableware-serveware': 'Use: Serving & Dining',
    'drinkware-barware': 'Use: Drinks & Entertaining',
    cutlery: 'Use: Dining & Serving',
    'cookware-food-prep': 'Use: Cooking & Food Prep',
    'kitchen-storage-organisation': 'Use: Kitchen Storage',
    'kitchen-mats-textiles': 'Use: Kitchen Worktop & Sink',
  };
  if (!leaf || !roomByLeaf[leaf] || !useByLeaf[leaf]) throw new Error(`${product.handle}: cannot derive relevant tags.`);
  tags.add(roomByLeaf[leaf]);
  tags.add(useByLeaf[leaf]);

  const fields = new Map(product.metafields.nodes.map((item) => [item.key, item.value]));
  const title = product.title.toLowerCase();
  const materialText = String(fields.get('material') || '').toLowerCase();
  const featureText = [
    title,
    fields.get('product_features_one'), fields.get('product_features_two'), fields.get('product_features_three'),
    fields.get('home_living_highlights'), fields.get('home_living_specifications'), fields.get('care'),
  ].filter(Boolean).join(' ').toLowerCase();
  const styleText = `${title} ${product.descriptionHtml || ''} ${fields.get('home_living_highlights') || ''}`.toLowerCase();
  const materialRules = [
    [/\bbamboo\b/, 'Material: Bamboo'], [/\bcotton\b/, 'Material: Cotton'], [/\blinen\b/, 'Material: Linen'],
    [/\bpolyester\b/, 'Material: Polyester'], [/\bwool\b/, 'Material: Wool'], [/\bglass\b/, 'Material: Glass'],
    [/\bceramic\b/, 'Material: Ceramic'], [/\bacacia\b/, 'Material: Acacia Wood'], [/\brubberwood\b/, 'Material: Rubberwood'],
    [/\bstainless steel\b/, 'Material: Stainless Steel'], [/\baluminium\b|\baluminum\b/, 'Material: Aluminium'],
    [/\btitanium\b/, 'Material: Titanium'], [/\bporcelain\b/, 'Material: Porcelain'], [/\bbone china\b/, 'Material: Bone China'],
    [/\bjute\b/, 'Material: Jute'], [/\bchenille\b/, 'Material: Chenille'],
    [/\bboucl[ée]\b/, 'Material: Bouclé'], [/\bfleece\b/, 'Material: Fleece'], [/\bcorduroy\b/, 'Material: Corduroy'],
    [/\bmicrofibre\b|\bmicrofiber\b/, 'Material: Microfibre'], [/\bdiatom/, 'Material: Diatomite'],
  ];
  const featureRules = [
    [/machine washable|machine wash (?:cold|at|on)|wash in (?:a )?machine/, 'Feature: Machine Washable'], [/non-slip|antislip/, 'Feature: Non-Slip'],
    [/quick[- ]dry|quick drying/, 'Feature: Quick-Dry'], [/water-resistant|waterproof/, 'Feature: Water-Resistant'],
    [/foldable/, 'Feature: Foldable'], [/stackable/, 'Feature: Stackable'], [/dishwasher safe/, 'Feature: Dishwasher Safe'],
  ];
  const styleRules = [
    [/\bvintage\b/, 'Style: Vintage'], [/\bfloral\b|flower/, 'Style: Floral'], [/\bboho\b|bohemian/, 'Style: Boho'],
    [/\bminimal/, 'Style: Minimalist'], [/\brustic\b/, 'Style: Rustic'], [/\bstripe/, 'Style: Striped'],
    [/\btextur/, 'Style: Textured'], [/\bwoven\b|weave/, 'Style: Woven'],
  ];
  for (const [pattern, tag] of materialRules) if (pattern.test(materialText)) tags.add(tag);
  for (const [pattern, tag] of featureRules) if (pattern.test(featureText)) tags.add(tag);
  for (const [pattern, tag] of styleRules) if (pattern.test(styleText)) tags.add(tag);
  if (/\bset\b|\b[2-9][ -]?piece\b/.test(title)) tags.add('Format: Set');
  if (/\bwinter\b|\bteddy\b|\bsherpa\b/.test(title)) tags.add('Season: Autumn & Winter');
  if (/\bchristmas\b|\bfestive\b/.test(title)) tags.add('Season: Christmas');
  return [...tags].sort((a, b) => a.localeCompare(b));
}

function hasBlockingTag(product) {
  return product.tags.some((tag) => BLOCKING_TAGS.includes(tag));
}

function excludedSummary(product) {
  return {
    title: product.title,
    handle: product.handle,
    status: product.status,
    reasons: [
      ...product.tags.filter((tag) => BLOCKING_TAGS.includes(tag)),
      ...(product.status === 'ARCHIVED' && !hasBlockingTag(product) ? ['Already archived'] : []),
    ],
  };
}

async function updateProduct(shopDomain, accessToken, product, tags) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation ActivateAllHomeLiving($product: ProductUpdateInput!) {
      productUpdate(product: $product) { userErrors { field message } }
    }
  `, { product: { id: product.id, status: 'ACTIVE', tags } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors, `activate/tag ${product.id}`);
}

async function updateArchivedTags(shopDomain, accessToken, product) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RemoveArchivedWorkflowTag($product: ProductUpdateInput!) {
      productUpdate(product: $product) { userErrors { field message } }
    }
  `, { product: { id: product.id, tags: product.tags.filter((tag) => tag !== 'CJ Mapping Required') } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors, `remove archived workflow tag ${product.id}`);
}

async function publishResource(shopDomain, accessToken, id, publicationIds) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishAllHomeLiving($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: publicationIds.map((publicationId) => ({ publicationId })) });
  assertGraphQL(result);
  assertUserErrors(result.data.publishablePublish.userErrors, `publish ${id}`);
}

async function mapLimit(items, limit, mapper) {
  const output = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return output;
}

function requireScopes(scope, required) {
  const current = new Set(scope.split(',').map((item) => item.trim()));
  const missing = required.filter((item) => !current.has(item));
  if (missing.length) throw new Error(`Missing required scope(s): ${missing.join(', ')}`);
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors, label) {
  if (errors?.length) throw new Error(`${label}: ${JSON.stringify(errors)}`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
