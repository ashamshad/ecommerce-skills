#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const REFRESH = process.argv.includes('--refresh');
const API_VERSION = '2026-07';
const THEME_ID = '180457505097';
const THEME_NAME = 'Eideris Official by Aaiydh';
const TEMPLATE_SUFFIX = 'home-living';
const PRODUCT_HANDLE = 'boucle-cushion-cover';
const PRICE = '49.95';

const ASSETS = {
  'sections/eideris-home-living-highlights.liquid': buildHighlightsSection(),
  'sections/eideris-home-living-benefits.liquid': buildBenefitsSection(),
  'sections/eideris-home-living-style-quality.liquid': buildStyleQualitySection(),
  'sections/eideris-home-living-recommendations-header.liquid': buildRecommendationsHeaderSection(),
  'sections/eideris-home-living-faq.liquid': buildHomeLivingFaqSection(),
  'sections/eideris-home-living-packed-care.liquid': buildPackedCareSection(),
  'sections/eideris-home-living-service-assurances.liquid': buildServiceAssurancesSection(),
  'sections/eideris-home-living-order-confidence.liquid': buildConfidenceSection(),
  [`templates/product.${TEMPLATE_SUFFIX}.json`]: JSON.stringify(buildTemplate(), null, 2),
};

const COLOURS = [
  ['White', 'WHITE'],
  ['Beige', 'BEIGE'],
  ['Light Camel', 'LIGHT-CAMEL'],
  ['Dark Brown', 'DARK-BROWN'],
  ['Light Grey', 'LIGHT-GREY'],
  ['Anthracite', 'ANTHRACITE'],
  ['Rust Orange', 'RUST-ORANGE'],
  ['Brick Red', 'BRICK-RED'],
  ['Grey Green', 'GREY-GREEN'],
  ['Green', 'GREEN'],
  ['Black', 'BLACK'],
];

const EXPECTED_SOURCE_COLOURS = [
  'Wit', 'Beige', 'Licht Camel', 'Donkerbruin', 'Lichtgrijs', 'Antraciet',
  'Roest Oranje', 'Baksteenrood', 'Grijsgroen', 'Groen', 'Zwart',
];

const METAFIELD_DEFINITIONS = [
  ['PDP profile', 'pdp_profile', 'single_line_text_field', 'Selects the adaptable Eideris PDP content profile.'],
  ['Home & Living highlights', 'home_living_highlights', 'json', 'Highlight cards for Home & Living product pages.'],
  ['Home & Living specifications', 'home_living_specifications', 'json', 'Label and value specification rows for Home & Living products.'],
  ['Home & Living details', 'home_living_details', 'json', 'Expandable detail rows for Home & Living products.'],
  ['Home & Living benefits', 'home_living_benefits', 'json', 'Benefit cards for Home & Living product pages.'],
  ['Home & Living style and quality', 'home_living_style_quality', 'json', 'Two adaptable icon cards shown below the primary product section.'],
  ['Home & Living description images', 'home_living_description_images', 'json', 'Ordered image URLs and alt text rendered explicitly inside the Description panel.'],
  ['Home & Living packed with care', 'home_living_packed_with_care', 'json', 'Adaptable image, heading and fulfilment reassurance items for the Packed with Care section.'],
];

const RICH_TEXT = {
  why: richText('A simple way to add softness and depth to a sofa, armchair or bed. The tactile bouclé surface brings warmth without making the room feel busy.'),
  included: richText('One 45 × 45 cm cushion cover. Cushion insert is not included.'),
  care: richText('Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Reshape while damp and line dry. Do not iron the bouclé surface.'),
};

const PRODUCT_METAFIELDS = [
  mf('pdp_profile', 'single_line_text_field', 'home-living'),
  mf('product_features_one', 'single_line_text_field', 'Tactile bouclé texture'),
  mf('product_features_two', 'single_line_text_field', 'Standard 45 × 45 cm size'),
  mf('product_features_three', 'single_line_text_field', 'Cover only – insert not included'),
  mf('short_title', 'single_line_text_field', 'Bouclé Cushion Cover'),
  mf('collection_title', 'single_line_text_field', 'Cushion Covers'),
  mf('material', 'single_line_text_field', '100% polyester bouclé fabric'),
  mf('why_you_ll_love_it', 'rich_text_field', RICH_TEXT.why),
  mf('what_s_included', 'rich_text_field', RICH_TEXT.included),
  mf('care', 'rich_text_field', RICH_TEXT.care),
  mf('home_living_highlights', 'json', JSON.stringify([
    { title: 'Feel the luxurious bouclé texture' },
    { title: 'Timeless minimalist design' },
    { title: 'Soft and comfortable finish' },
    { title: 'Versatile 45 × 45 cm size' },
  ])),
  mf('home_living_specifications', 'json', JSON.stringify([
    { label: 'Product type', value: 'Cushion cover' },
    { label: 'Dimensions', value: '45 × 45 cm' },
    { label: 'Material', value: '100% polyester bouclé fabric' },
    { label: 'Closure', value: 'Concealed zip' },
    { label: 'What is included', value: 'One cushion cover; insert not included' },
    { label: 'Colours', value: '11 colour options' },
  ])),
  mf('home_living_details', 'json', JSON.stringify([
    { title: 'Care', text: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Reshape while damp and line dry. Do not iron the bouclé surface.' },
    { title: 'What’s included', text: 'One 45 × 45 cm cushion cover. Cushion insert is not included.' },
  ])),
  mf('home_living_benefits', 'json', JSON.stringify([
    { title: 'Texture without visual clutter', text: 'Bouclé makes a room feel warmer and more layered while the single-colour finish keeps the look calm.' },
    { title: 'Designed to layer', text: 'Pair matching covers for symmetry, or mix tonal shades to build an easy, collected arrangement.' },
  ])),
  mf('home_living_style_quality', 'json', JSON.stringify([
    { title: 'Suits Every Interior', text: 'Timeless shapes that adapt to your space, not the other way around.', icon: 'https://cdn.shopify.com/s/files/1/0942/1032/6856/files/THOMLER_250_x_250_px_1.gif?v=1783113962' },
    { title: 'Quality, Made to Last', text: 'Tested and selected to stay beautiful for years.', icon: 'https://cdn.shopify.com/s/files/1/1060/5327/1890/files/shield_1.gif?v=1774002693' },
  ])),
  mf('home_living_description_images', 'json', JSON.stringify([
    { url: 'https://cdn.shopify.com/s/files/1/0962/8270/6249/files/hf_20260914_151707_a191a343-ad23-4e8a-bacd-a93bd9a89330.png?v=1791214921&width=800', alt: '45 × 45 cm bouclé cushion cover styled against a sofa arm' },
    { url: 'https://cdn.shopify.com/s/files/1/0962/8270/6249/files/2_650cbb0c-6744-43a6-acec-07b50512a3ac.jpg?v=1791214916&width=800', alt: 'Bouclé cushion covers shown in multiple colours' },
  ])),
  mf('home_living_packed_with_care', 'json', JSON.stringify({
    label: 'Your order',
    title: 'Packed with Care',
    image: 'https://cdn.shopify.com/s/files/1/0962/8270/6249/files/eideris-packed-with-care-lifestyle.png?v=1791315382',
    image_alt: 'Woman carefully packing a cream home textile into an Eideris order box',
    items: [
      { icon: 'box', title: 'Protected packaging', text: 'Every product is carefully packed to help it arrive safely.' },
      { icon: 'clock', title: 'Track & trace', text: 'You will receive tracking details as soon as your order is on its way.' },
      { icon: 'check', title: 'Straightforward support', text: 'If something is not right, contact us and we will help resolve it.' },
    ],
  })),
  mf('product_faqs', 'json', JSON.stringify([
    { question: 'Does this include a cushion insert?', answer: 'No. This listing is for one cushion cover only; the inner cushion is not included.' },
    { question: 'What size insert should I use?', answer: 'Use a 45 × 45 cm insert for a relaxed finish or a 50 × 50 cm feather insert for a fuller look.' },
    { question: 'How can I style the different colours?', answer: 'Use matching pairs for a clean look, or combine a neutral with an earthy or darker shade for more depth.' },
    { question: 'What is the material and how should I wash it?', answer: 'The cover is made from 100% polyester bouclé fabric. Machine wash at 30°C on a gentle cycle, reshape while damp and line dry.' },
    { question: 'Can I return it?', answer: 'Eligible returns may be requested within 30 days of delivery. Please review the Eideris returns policy for the full conditions.' },
  ])),
];

const DESCRIPTION = [
  '<h2>45 × 45 cm Cushion Cover: An Easy Way to Complete Your Sofa</h2>',
  '<p>A room can feel unfinished even when everything is in its place. Often, what is missing is texture. This <strong>45 × 45 cm bouclé cushion cover</strong> adds softness, depth and warmth without asking you to replace the furniture you already love. Its looped surface catches the light beautifully, while the familiar square size works comfortably on sofas, armchairs and beds.</p>',
  '<h2>Why Choose a 45 × 45 cm Bouclé Cushion Cover?</h2>',
  '<ul><li><strong>Familiar 45 × 45 cm size:</strong> designed for the cushion inserts commonly used on sofas and beds</li><li><strong>Looped bouclé texture:</strong> brings dimension to smooth upholstery, even when you choose a single colour</li><li><strong>Soft, relaxed feel:</strong> comfortable enough for everyday lounging rather than purely decorative styling</li><li><strong>Cover only:</strong> reuse an insert you already own or choose the firmness that suits you</li><li><strong>Quiet, timeless design:</strong> easy to place in modern, Scandinavian and classic interiors</li><li><strong>Eleven colours:</strong> choose from pale neutrals, warm accents and deeper grounding shades</li></ul>',
  '<h2>For Sofas, Armchairs, Beds and Reading Chairs</h2>',
  '<p>Style two or three covers in neighbouring tones for a calm arrangement, or place one bouclé cushion beside a smoother fabric for contrast. On a bed, the square format works well in front of standard pillows; on an armchair, it can provide a comfortable layer behind your back. This listing is for the cover only, so keep a suitable insert ready or order one separately.</p>',
].join('');

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );

  await assertTheme(account.shopDomain, accessToken);
  assertScopes(scope);
  const source = await fetchSourceProduct();
  const media = source.images
    .filter((url) => !url.includes('Paris_Dinnerware_Collection'))
    .map((url, index) => ({
      originalSource: normalizeImageUrl(url),
      alt: `Bouclé cushion cover in an Eideris home setting — image ${index + 1}`,
      mediaContentType: 'IMAGE',
    }));
  if (media.length !== 17) throw new Error(`Expected 17 relevant source images, found ${media.length}.`);

  const currentAssets = {};
  for (const key of Object.keys(ASSETS)) {
    currentAssets[key] = await readThemeAsset(account.shopDomain, accessToken, key, true);
    if (currentAssets[key] !== null && !assetsEquivalent(key, currentAssets[key], ASSETS[key]) && !REFRESH) {
      throw new Error(`${key} already exists with different content; refusing to overwrite it.`);
    }
  }

  const existing = await findProduct(account.shopDomain, accessToken);
  if (existing && (existing.status !== 'DRAFT' || existing.templateSuffix !== TEMPLATE_SUFFIX)) {
    throw new Error(`A non-matching product already exists at handle ${PRODUCT_HANDLE}: ${JSON.stringify(existing)}`);
  }

  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    refreshExistingDraft: REFRESH,
    shop: account.shopDomain,
    theme: `${THEME_NAME} (${THEME_ID})`,
    themeAssetsToCreate: Object.keys(ASSETS),
    product: {
      title: 'Bouclé Cushion Cover – 45 × 45 cm',
      handle: PRODUCT_HANDLE,
      status: 'DRAFT',
      templateSuffix: TEMPLATE_SUFFIX,
      price: PRICE,
      variants: COLOURS.map(([name, sku]) => ({ name, sku: `EID-TEST-BOUCLE-${sku}` })),
      relevantSourceImages: media.length,
      excludedSourceImages: source.images.length - media.length,
      publicationAction: 'none',
      inventory: 'tracked; deny overselling; no inventory level assigned because the app lacks read_locations/write_inventory',
    },
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) {
    console.log(`\nDry run complete. Re-run with --apply${REFRESH ? ' --refresh' : ''} to perform this exact plan.`);
    return;
  }

  const backupDir = backupState(currentAssets, source);
  console.log(`Backup manifest: ${backupDir}`);

  const definitions = await ensureMetafieldDefinitions(account.shopDomain, accessToken);
  console.log(`Metafield definitions: ${definitions.created} created, ${definitions.existing} already present.`);

  for (const [key, value] of Object.entries(ASSETS)) {
    if (currentAssets[key] !== null && assetsEquivalent(key, currentAssets[key], value)) {
      console.log(`Theme asset unchanged: ${key}`);
    } else {
      await putThemeAsset(account.shopDomain, accessToken, key, value);
      console.log(`Theme asset created: ${key}`);
    }
  }

  if (existing && REFRESH) {
    await refreshProduct(account.shopDomain, accessToken, existing.id);
    console.log(`Existing draft product content and metafields refreshed: ${existing.id}`);
  } else if (existing) {
    console.log(`Matching draft product already exists; resuming at verification: ${existing.id}`);
  } else {
    const product = await createProduct(account.shopDomain, accessToken, media);
    await configureVariants(account.shopDomain, accessToken, product.id);
  }
  const verified = await verify(account.shopDomain, accessToken);
  console.log('\nVERIFIED RESULT');
  console.log(JSON.stringify(verified, null, 2));
}

function assertScopes(scope) {
  const scopes = new Set(String(scope).split(',').map((item) => item.trim()));
  for (const required of ['write_products', 'write_themes']) {
    if (!scopes.has(required)) throw new Error(`Missing required Shopify scope: ${required}`);
  }
}

async function fetchSourceProduct() {
  const response = await fetch('https://www.sansoti.com/products/kussenhoes-45x45-boucle.js');
  if (!response.ok) throw new Error(`Could not load Sansoti source product: HTTP ${response.status}`);
  const source = await response.json();
  const values = source.options?.[0]?.values || [];
  if (source.handle !== 'kussenhoes-45x45-boucle') throw new Error('Sansoti source handle changed.');
  if (JSON.stringify(values) !== JSON.stringify(EXPECTED_SOURCE_COLOURS)) {
    throw new Error(`Sansoti colour options changed: ${JSON.stringify(values)}`);
  }
  if (!Array.isArray(source.images) || source.images.length !== 18) {
    throw new Error(`Sansoti image count changed: ${source.images?.length}`);
  }
  return source;
}

function normalizeImageUrl(url) {
  if (url.startsWith('//')) return `https:${url}`;
  return url;
}

async function assertTheme(shopDomain, accessToken) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes.json`, {
    headers: { 'X-Shopify-Access-Token': accessToken },
  });
  const json = await response.json();
  const theme = json.themes?.find((item) => String(item.id) === THEME_ID);
  if (!response.ok || !theme || theme.role !== 'main' || theme.name !== THEME_NAME) {
    throw new Error(`Theme safety check failed: ${JSON.stringify(theme || json.errors || json)}`);
  }
}

async function readThemeAsset(shopDomain, accessToken, key, allowMissing = false) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  if (allowMissing && response.status === 404) return null;
  const json = await response.json();
  if (!response.ok || typeof json.asset?.value !== 'string') {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putThemeAsset(shopDomain, accessToken, key, value) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await response.json();
  if (!response.ok || json.asset?.key !== key) {
    throw new Error(`Could not create ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}

function backupState(currentAssets, source) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `home-living-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'before-assets.json'), JSON.stringify(currentAssets, null, 2));
  writeFileSync(path.join(directory, 'sansoti-source.json'), JSON.stringify(source, null, 2));
  writeFileSync(path.join(directory, 'planned-assets.json'), JSON.stringify(ASSETS, null, 2));
  return directory;
}

async function findProduct(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ExistingHomeLivingProduct($query: String!) {
      products(first: 10, query: $query) { nodes { id title handle status templateSuffix } }
    }
  `, { query: `handle:${PRODUCT_HANDLE}` });
  assertGraphQL(result);
  return result.data.products.nodes.find((item) => item.handle === PRODUCT_HANDLE) || null;
}

async function ensureMetafieldDefinitions(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ProductDefinitions {
      metafieldDefinitions(first: 250, ownerType: PRODUCT) {
        nodes { id namespace key type { name } }
      }
    }
  `);
  assertGraphQL(result);
  const existing = new Map(result.data.metafieldDefinitions.nodes.map((item) => [`${item.namespace}.${item.key}`, item]));
  let createdCount = 0;
  let existingCount = 0;
  for (const [name, key, type, description] of METAFIELD_DEFINITIONS) {
    const current = existing.get(`custom.${key}`);
    if (current) {
      if (current.type.name !== type) throw new Error(`custom.${key} is ${current.type.name}; expected ${type}.`);
      existingCount += 1;
      continue;
    }
    const created = await shopifyGraphQL(shopDomain, accessToken, `
      mutation CreateDefinition($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id namespace key type { name } }
          userErrors { field message }
        }
      }
    `, { definition: { name, key, namespace: 'custom', ownerType: 'PRODUCT', type, description } });
    assertGraphQL(created);
    assertUserErrors(created.data.metafieldDefinitionCreate.userErrors);
    createdCount += 1;
  }
  return { created: createdCount, existing: existingCount };
}

async function createProduct(shopDomain, accessToken, media) {
  const input = {
    title: 'Bouclé Cushion Cover – 45 × 45 cm',
    handle: PRODUCT_HANDLE,
    descriptionHtml: DESCRIPTION,
    vendor: 'Eideris',
    productType: 'Cushion Covers',
    status: 'DRAFT',
    templateSuffix: TEMPLATE_SUFFIX,
    tags: ['Home & Living', 'Home Textiles', 'Cushion Covers', 'CJ Mapping Required'],
    seo: {
      title: 'Bouclé Cushion Cover – 45 × 45 cm | Eideris',
      description: 'A tactile 45 × 45 cm bouclé cushion cover in eleven versatile colours. Cushion insert not included.',
    },
    productOptions: [{ name: 'Color', position: 1, values: COLOURS.map(([name]) => ({ name })) }],
    metafields: PRODUCT_METAFIELDS,
  };
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateDraftProduct($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product {
          id title handle status templateSuffix
          variants(first: 20) { nodes { id title selectedOptions { name value } } }
          media(first: 50) { nodes { id status mediaContentType } }
        }
        userErrors { field message }
      }
    }
  `, { product: input, media });
  assertGraphQL(result);
  assertUserErrors(result.data.productCreate.userErrors);
  const product = result.data.productCreate.product;
  if (!product || product.status !== 'DRAFT' || product.templateSuffix !== TEMPLATE_SUFFIX) {
    throw new Error(`Product create verification failed: ${JSON.stringify(product)}`);
  }
  console.log(`Draft product created: ${product.id}`);
  return product;
}

async function refreshProduct(shopDomain, accessToken, productId) {
  const productResult = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RefreshDraftDescription($product: ProductUpdateInput!) {
      productUpdate(product: $product) {
        product { id status templateSuffix descriptionHtml }
        userErrors { field message }
      }
    }
  `, { product: { id: productId, descriptionHtml: DESCRIPTION, templateSuffix: TEMPLATE_SUFFIX, status: 'DRAFT' } });
  assertGraphQL(productResult);
  assertUserErrors(productResult.data.productUpdate.userErrors);

  const metafieldResult = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RefreshDraftMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id namespace key type value }
        userErrors { field message }
      }
    }
  `, {
    metafields: PRODUCT_METAFIELDS.map((item) => ({
      ownerId: productId,
      namespace: item.namespace,
      key: item.key,
      type: item.type,
      value: item.value,
    })),
  });
  assertGraphQL(metafieldResult);
  assertUserErrors(metafieldResult.data.metafieldsSet.userErrors);
}

async function configureVariants(shopDomain, accessToken, productId) {
  const initial = await loadVariants(shopDomain, accessToken, productId);
  if (initial.length !== 1) throw new Error(`Expected one initial variant, found ${initial.length}.`);
  const initialVariant = initial[0];
  const selectedColour = initialVariant.selectedOptions.find((item) => item.name === 'Color')?.value;
  const initialDefinition = COLOURS.find(([name]) => name === selectedColour);

  if (initialDefinition) {
    await bulkUpdateVariants(shopDomain, accessToken, productId, [{
      id: initialVariant.id,
      price: PRICE,
      taxable: true,
      inventoryPolicy: 'DENY',
      inventoryItem: { sku: `EID-TEST-BOUCLE-${initialDefinition[1]}`, tracked: true, requiresShipping: true },
    }]);
    const remaining = COLOURS.filter(([name]) => name !== selectedColour);
    await bulkCreateVariants(shopDomain, accessToken, productId, remaining, 'DEFAULT');
  } else {
    await bulkCreateVariants(shopDomain, accessToken, productId, COLOURS, 'REMOVE_STANDALONE_VARIANT');
  }
}

async function loadVariants(shopDomain, accessToken, productId) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query InitialVariants($id: ID!) {
      product(id: $id) { variants(first: 100) { nodes { id title selectedOptions { name value } } } }
    }
  `, { id: productId });
  assertGraphQL(result);
  return result.data.product.variants.nodes;
}

async function bulkUpdateVariants(shopDomain, accessToken, productId, variants) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateInitialVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id title }
        userErrors { field message }
      }
    }
  `, { productId, variants });
  assertGraphQL(result);
  assertUserErrors(result.data.productVariantsBulkUpdate.userErrors);
}

async function bulkCreateVariants(shopDomain, accessToken, productId, colours, strategy) {
  const variants = colours.map(([name, sku]) => ({
    optionValues: [{ optionName: 'Color', name }],
    price: PRICE,
    taxable: true,
    inventoryPolicy: 'DENY',
    inventoryItem: { sku: `EID-TEST-BOUCLE-${sku}`, tracked: true, requiresShipping: true },
  }));
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateColourVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!, $strategy: ProductVariantsBulkCreateStrategy) {
      productVariantsBulkCreate(productId: $productId, variants: $variants, strategy: $strategy) {
        productVariants { id title price inventoryPolicy inventoryItem { sku tracked requiresShipping } }
        userErrors { field message }
      }
    }
  `, { productId, variants, strategy });
  assertGraphQL(result);
  assertUserErrors(result.data.productVariantsBulkCreate.userErrors);
}

async function verify(shopDomain, accessToken) {
  for (const [key, expected] of Object.entries(ASSETS)) {
    const actual = await readThemeAsset(shopDomain, accessToken, key);
    if (!assetsEquivalent(key, actual, expected)) throw new Error(`Theme asset verification mismatch: ${key}`);
  }
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query VerifyDraft($query: String!) {
      products(first: 5, query: $query) {
        nodes {
          id title handle status templateSuffix vendor productType tags descriptionHtml
          mediaCount { count }
          variants(first: 100) {
            nodes {
              id title price inventoryPolicy
              selectedOptions { name value }
              inventoryItem { sku tracked requiresShipping }
              inventoryQuantity
            }
          }
          metafields(first: 50, namespace: "custom") { nodes { key type value } }
        }
      }
    }
  `, { query: `handle:${PRODUCT_HANDLE}` });
  assertGraphQL(result);
  const product = result.data.products.nodes.find((item) => item.handle === PRODUCT_HANDLE);
  if (!product) throw new Error('Created product was not found during verification.');
  if (product.status !== 'DRAFT') throw new Error(`Expected DRAFT, found ${product.status}.`);
  if (product.templateSuffix !== TEMPLATE_SUFFIX) throw new Error(`Expected ${TEMPLATE_SUFFIX} template, found ${product.templateSuffix}.`);
  for (const requiredDescriptionPart of [
    '45 × 45 cm Cushion Cover: An Easy Way to Complete Your Sofa',
    'Why Choose a 45 × 45 cm Bouclé Cushion Cover?',
    'For Sofas, Armchairs, Beds and Reading Chairs',
  ]) {
    if (!product.descriptionHtml.includes(requiredDescriptionPart)) {
      throw new Error(`Product description is missing: ${requiredDescriptionPart}`);
    }
  }
  if (product.variants.nodes.length !== COLOURS.length) throw new Error(`Expected ${COLOURS.length} variants, found ${product.variants.nodes.length}.`);
  const expectedNames = COLOURS.map(([name]) => name).sort();
  const actualNames = product.variants.nodes.map((variant) => variant.selectedOptions.find((item) => item.name === 'Color')?.value).sort();
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) throw new Error(`Variant colour mismatch: ${JSON.stringify(actualNames)}`);
  for (const variant of product.variants.nodes) {
    if (String(variant.price) !== PRICE || variant.inventoryPolicy !== 'DENY' || !variant.inventoryItem.tracked || !variant.inventoryItem.requiresShipping) {
      throw new Error(`Unsafe or incomplete variant state: ${JSON.stringify(variant)}`);
    }
  }
  const metafieldKeys = new Set(product.metafields.nodes.map((item) => item.key));
  for (const item of PRODUCT_METAFIELDS) {
    if (!metafieldKeys.has(item.key)) throw new Error(`Missing product metafield custom.${item.key}.`);
  }
  const metafieldsByKey = new Map(product.metafields.nodes.map((item) => [item.key, item]));
  for (const item of PRODUCT_METAFIELDS) {
    if (metafieldsByKey.get(item.key)?.value !== item.value) {
      throw new Error(`Metafield custom.${item.key} does not match the planned value.`);
    }
  }
  return {
    id: product.id,
    adminPath: `/admin/products/${product.id.split('/').pop()}`,
    title: product.title,
    handle: product.handle,
    status: product.status,
    templateSuffix: product.templateSuffix,
    publicationSafety: 'DRAFT status; no publication mutation was performed',
    mediaCount: product.mediaCount.count,
    variants: product.variants.nodes.map((variant) => ({
      colour: variant.selectedOptions.find((item) => item.name === 'Color')?.value,
      price: variant.price,
      sku: variant.inventoryItem.sku,
      tracked: variant.inventoryItem.tracked,
      inventoryPolicy: variant.inventoryPolicy,
      inventoryQuantity: variant.inventoryQuantity,
    })),
    themeAssetsVerified: Object.keys(ASSETS),
  };
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(`Shopify user errors: ${JSON.stringify(errors)}`);
}

function assetsEquivalent(key, actual, expected) {
  if (!key.endsWith('.json')) return actual === expected;
  try {
    return JSON.stringify(JSON.parse(actual)) === JSON.stringify(JSON.parse(expected));
  } catch {
    return actual === expected;
  }
}

function mf(key, type, value) {
  return { namespace: 'custom', key, type, value };
}

function richText(text) {
  return JSON.stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }] });
}

function buildTemplate() {
  return {
    sections: {
      main: {
        type: 'main-product',
        blocks: {
          vendor: { type: 'text', settings: { text: '', text_style: 'uppercase' } },
          title: { type: 'title', settings: {} },
          okendo_star_rating: { type: 'shopify://apps/okendo/blocks/star-rating/bb689e69-ea70-4661-8fb7-ad24a2e23c29', settings: { product: '{{product}}' } },
          price: { type: 'price', settings: {} },
          feature_one: { type: 'checklist', settings: { text: '<p>{{ product.metafields.custom.product_features_one.value }}</p>', icon: 'shopify://shop_images/Simple-check.svg' } },
          feature_shipping: { type: 'checklist', settings: { text: '<p>Free shipping — fully tracked</p>', icon: 'shopify://shop_images/Simple-check.svg' } },
          feature_two: { type: 'checklist', settings: { text: '<p>{{ product.metafields.custom.product_features_two.value }}</p>', icon: 'shopify://shop_images/Simple-check.svg' } },
          feature_three: { type: 'checklist', settings: { text: '<p>{{ product.metafields.custom.product_features_three.value }}</p>', icon: 'shopify://shop_images/Simple-check.svg' } },
          variant_picker: { type: 'variant_picker', settings: { picker_type: 'button', swatch_shape: 'circle' } },
          quantity_selector: { type: 'quantity_selector', settings: {} },
          buy_buttons: { type: 'buy_buttons', settings: { show_dynamic_checkout: false, show_gift_card_recipient: true } },
          confidence_row: { type: 'info_row', settings: { 'info-icon-one': 'shopify://shop_images/Untitled_design_4.svg', 'info-text-one': '<p>Free Shipping</p>', 'info-icon-two': 'shopify://shop_images/Untitled_design_5.svg', 'info-text-two': '<p>30-Day Returns</p>' } },
          description_panels: { type: 'custom_liquid', settings: { custom_liquid: buildProductDetailsLiquid() } },
        },
        block_order: ['vendor', 'title', 'okendo_star_rating', 'price', 'feature_one', 'feature_shipping', 'feature_two', 'feature_three', 'variant_picker', 'quantity_selector', 'buy_buttons', 'confidence_row', 'description_panels'],
        custom_css: [
          '.product-form__input--pill input[type="radio"]:checked + label {background-color:#502f1c;}',
          '.product__title {margin-top:8px;}',
        ],
        settings: { enable_sticky_info: true, color_scheme: 'scheme-1', media_size: 'small', constrain_to_viewport: true, media_fit: 'cover', gallery_layout: 'thumbnail', mobile_thumbnails: 'hide', media_position: 'left', image_zoom: 'lightbox', hide_variants: false, enable_video_looping: false, padding_top: 0, padding_bottom: 0 },
      },
      style_quality: { type: 'eideris-home-living-style-quality', settings: { color_scheme: 'scheme-2', padding_top: 44, padding_bottom: 44 } },
      reviews: { type: 'apps', blocks: { okendo_reviews_widget: { type: 'shopify://apps/okendo/blocks/reviews-widget/bb689e69-ea70-4661-8fb7-ad24a2e23c29', settings: { product: '{{product}}', widget_type: 'reviews_widget' } } }, block_order: ['okendo_reviews_widget'], settings: { include_margins: true } },
      recommendations_header: { type: 'eideris-home-living-recommendations-header', settings: { label: 'You may also like', heading: 'Complete the look', padding_top: 56, padding_bottom: 24 } },
      related_products: { type: 'related-products', settings: { heading: '', heading_size: 'h2', products_to_show: 4, columns_desktop: 4, columns_mobile: '2', color_scheme: 'scheme-1', image_ratio: 'square', image_shape: 'default', show_secondary_image: true, show_vendor: false, show_rating: true, padding_top: 0, padding_bottom: 40 } },
      product_faqs: { type: 'eideris-home-living-faq', settings: { heading: 'Frequently Asked', heading_accent: 'Questions', group_label: 'About this product', padding_top: 64, padding_bottom: 24 } },
      packed_care: { type: 'eideris-home-living-packed-care', settings: { color_scheme: 'scheme-1', padding_top: 64, padding_bottom: 64 } },
      service_assurances: { type: 'eideris-home-living-service-assurances', settings: { padding_top: 64, padding_bottom: 64 } },
    },
    order: ['main', 'style_quality', 'reviews', 'recommendations_header', 'related_products', 'product_faqs', 'packed_care', 'service_assurances'],
  };
}

function buildProductDetailsLiquid() {
  return `{% assign highlight_boxes = product.metafields.custom.home_living_highlights.value %}
{% assign specifications = product.metafields.custom.home_living_specifications.value %}
{% assign product_details = product.metafields.custom.home_living_details.value %}
{% assign description_images = product.metafields.custom.home_living_description_images.value %}
{% assign first_description_image = description_images | first %}
{% assign description_parts = product.description | split: '</p>' %}
<div class="eideris-product-panels">
  <details class="eideris-product-panel" open>
    <summary><span>Description</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
    <div class="eideris-panel-content rte">
      {% for description_part in description_parts %}
        {{ description_part }}{% unless forloop.last %}</p>{% endunless %}
        {% if forloop.first and first_description_image != blank %}
          <figure class="eideris-description-image">
            <img src="{{ first_description_image.url | escape }}" alt="{{ first_description_image.alt | escape }}" width="800" height="800" loading="eager" decoding="async">
          </figure>
        {% endif %}
      {% endfor %}
      {% for image in description_images offset: 1 %}
        <figure class="eideris-description-image">
          <img src="{{ image.url | escape }}" alt="{{ image.alt | escape }}" width="800" height="800" loading="lazy" decoding="async">
        </figure>
      {% endfor %}
      {% if highlight_boxes != blank %}
        <div class="eideris-highlight-boxes">
          {% for item in highlight_boxes %}
            <div class="eideris-highlight-box">
              <span class="eideris-highlight-check" aria-hidden="true">✓</span>
              <p>{{ item.title | escape }}</p>
            </div>
          {% endfor %}
        </div>
      {% endif %}
    </div>
  </details>
  {% if specifications != blank %}
    <details class="eideris-product-panel">
      <summary><span>Specifications</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
      <div class="eideris-panel-content">
        <dl class="eideris-panel-specs">
          {% for item in specifications %}<div><dt>{{ item.label | escape }}</dt><dd>{{ item.value | escape }}</dd></div>{% endfor %}
        </dl>
      </div>
    </details>
  {% endif %}
  {% if product_details != blank %}
    {% for item in product_details %}
      {% unless item.title == 'Shipping & returns' or item.title == 'Shipping and returns' %}
        <details class="eideris-product-panel">
          <summary><span>{{ item.title | escape }}</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
          <div class="eideris-panel-content rte"><p>{{ item.text | escape }}</p></div>
        </details>
      {% endunless %}
    {% endfor %}
  {% endif %}
  {% comment %} Eideris Home & Living policy dropdowns 2026-10-15 {% endcomment %}
  {% assign delivery_location = localization.country.name %}
  {% case localization.country.iso_code %}
    {% when 'GB' %}{% assign delivery_location = 'the UK' %}
    {% when 'US' %}{% assign delivery_location = 'the United States' %}
    {% when 'NL' %}{% assign delivery_location = 'the Netherlands' %}
    {% when 'PL' %}{% assign delivery_location = 'Poland' %}
  {% endcase %}
  <details class="eideris-product-panel">
    <summary><span>Shipping &amp; Delivery</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
    <div class="eideris-panel-content rte">
      <p>Free delivery across {{ delivery_location | escape }} — always, with no minimum spend.</p>
      <p>Your order is carefully packaged and fully tracked, so you know exactly when your parcel will arrive.</p>
    </div>
  </details>
  <details class="eideris-product-panel">
    <summary><span>Returns &amp; Warranty</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
    <div class="eideris-panel-content rte">
      <p>Not completely satisfied? You have 30 days to return your purchase.</p>
      <p>We also offer a one-year warranty for manufacturing defects — giving you confidence in your purchase.</p>
      <ol class="eideris-return-steps">
        <li><span class="eideris-return-step-num" aria-hidden="true">1</span><span class="eideris-return-step-copy"><strong>Register your return</strong> Email info@eiderisofficial.com with your order number and reason for returning. We will provide the return instructions and address.</span></li>
        <li><span class="eideris-return-step-num" aria-hidden="true">2</span><span class="eideris-return-step-copy"><strong>Send your item back</strong> Pack the item securely and send it to the return address we provide. For a change-of-mind return, you pay the return postage.</span></li>
        <li><span class="eideris-return-step-num" aria-hidden="true">3</span><span class="eideris-return-step-copy"><strong>Receive your refund</strong> Once we receive and check an eligible return, we will process your refund within 5 business days. Your bank may take longer to show the payment.</span></li>
      </ol>
      <p>For a suspected manufacturing defect, contact us before returning the item. Your legal consumer rights are unaffected by the one-year warranty.</p>
    </div>
  </details>
</div>
<style>
  #shopify-section-{{ section.id }} .page-width{max-width:none;padding-left:0;padding-right:0}
  #shopify-section-{{ section.id }} .breadcrumb{display:none}
  #shopify-section-{{ section.id }} .product{column-gap:0!important;row-gap:0!important}
  #shopify-section-{{ section.id }} .product__media-wrapper{margin:0!important;padding:0!important;overflow:hidden}
  #shopify-section-{{ section.id }} .product__media-list,#shopify-section-{{ section.id }} .product__media-item{margin-top:0!important;padding:0!important}
  #shopify-section-{{ section.id }} .product__media-list{gap:0!important;margin-left:0!important;margin-right:0!important}
  #shopify-section-{{ section.id }} .product-media-container{border:0!important;border-radius:0!important}
  #shopify-section-{{ section.id }} .product__media-item:first-child .product__media{overflow:hidden}
  #shopify-section-{{ section.id }} .product__media-item:first-child .product__media img{transform:scale(1.2);transform-origin:center center}
  #shopify-section-{{ section.id }} .product__info-wrapper{padding:4rem 5rem 0!important}
  .eideris-product-panels{border-top:1px solid rgba(80,47,28,.18);margin-top:2.4rem}
  .eideris-product-panel{border-bottom:1px solid rgba(80,47,28,.18)}
  .eideris-product-panel summary{align-items:center;color:#502f1c;cursor:pointer;display:flex;font-weight:600;justify-content:space-between;list-style:none;padding:1.8rem 0}
  .eideris-product-panel>summary>span:first-child{font-size:1.5rem;font-weight:600;letter-spacing:.04em;line-height:1.3;text-transform:uppercase}
  .eideris-product-panel summary::-webkit-details-marker{display:none}
  .eideris-panel-icon{font-size:2rem;font-weight:400;line-height:1;transition:transform .2s ease}
  .eideris-product-panel[open] .eideris-panel-icon{transform:rotate(45deg)}
  .eideris-panel-content{padding:0 0 1.8rem}
  .eideris-panel-content.rte h2{color:#502f1c;font-size:1.9rem;line-height:1.3;margin:2.4rem 0 1rem}
  .eideris-panel-content.rte h2:first-child{margin-top:.6rem}
  /* Eideris Returns & Warranty numbered circles */
  .eideris-product-panels .eideris-return-steps{display:grid;gap:16px;list-style:none;margin:16px 0 0;padding:0}
  .eideris-product-panels .eideris-return-steps li{align-items:start;display:grid;gap:12px;grid-template-columns:32px minmax(0,1fr);margin:0;padding:0}
  .eideris-product-panels .eideris-return-step-num{align-items:center;background:#502f1c;border-radius:50%;color:#fff;display:flex;flex:none;font-size:15px;font-weight:600;height:32px;justify-content:center;line-height:1;width:32px}
  .eideris-product-panels .eideris-return-step-copy{display:block;line-height:1.5;min-width:0;padding-top:3px}
  .eideris-product-panels .eideris-return-step-copy strong{color:#502f1c;display:block;font-weight:600;margin-bottom:4px}
  .eideris-description-image{display:block;margin:0 0 2.4rem;width:100%}
  .eideris-panel-content.rte img{background:#f6f2ed;border:0;border-radius:0;display:block;height:auto;margin:1.6rem 0 2.8rem!important;max-width:none!important;min-height:12rem;object-fit:cover;opacity:1!important;visibility:visible!important;width:100%!important}
  .eideris-highlight-boxes{display:grid;gap:1rem;grid-template-columns:repeat(2,minmax(0,1fr));margin-top:2.4rem}
  .eideris-highlight-box{align-items:center;background:#f6ede4;border:1px solid rgba(80,47,28,.1);border-radius:.8rem;display:flex;gap:1rem;min-height:6.4rem;padding:1.3rem 1.4rem}
  .eideris-highlight-box p{color:#502f1c;font-size:1.4rem;font-weight:600;line-height:1.35;margin:0}
  .eideris-highlight-check{align-items:center;background:#502f1c;border-radius:50%;color:#fff;display:inline-flex;flex:0 0 2.2rem;font-size:1.3rem;height:2.2rem;justify-content:center;width:2.2rem}
  .eideris-panel-specs{margin:0}
  .eideris-panel-specs div{display:grid;gap:1rem;grid-template-columns:minmax(10rem,.75fr) 1.25fr;padding:.9rem 0}
  .eideris-panel-specs dt{color:#502f1c;font-weight:600}.eideris-panel-specs dd{margin:0}
  @media(max-width:989px){#shopify-section-{{ section.id }} .product__info-wrapper{padding:2rem 1.5rem 0!important}.eideris-panel-content.rte h2{font-size:1.7rem}}
  @media(max-width:749px){.eideris-highlight-box{gap:.7rem;min-height:7rem;padding:1rem}.eideris-highlight-box p{font-size:1.25rem}.eideris-highlight-check{flex-basis:1.9rem;font-size:1.1rem;height:1.9rem;width:1.9rem}}
</style>`;
}

function buildHighlightsSection() {
  return `{% assign highlights = product.metafields.custom.home_living_highlights.value %}
{% assign specifications = product.metafields.custom.home_living_specifications.value %}
{% assign details = product.metafields.custom.home_living_details.value %}
{% if highlights != blank or specifications != blank or details != blank %}
  <section class="ehl ehl--highlights color-{{ section.settings.color_scheme }} gradient">
    <div class="page-width section-{{ section.id }}-padding">
      {% if section.settings.heading != blank %}<h2 class="ehl__heading">{{ section.settings.heading | escape }}</h2>{% endif %}
      {% if highlights != blank %}
        <div class="ehl__highlight-grid">
          {% for item in highlights %}
            <article class="ehl__highlight-card">
              {% if item.eyebrow != blank %}<p class="ehl__eyebrow">{{ item.eyebrow | escape }}</p>{% endif %}
              <h3>{{ item.title | escape }}</h3>
              <p>{{ item.text | escape }}</p>
            </article>
          {% endfor %}
        </div>
      {% endif %}
      <div class="ehl__information-grid">
        {% if specifications != blank %}
          <div>
            <h2>{{ section.settings.specifications_heading | escape }}</h2>
            <dl class="ehl__specifications">
              {% for item in specifications %}<div><dt>{{ item.label | escape }}</dt><dd>{{ item.value | escape }}</dd></div>{% endfor %}
            </dl>
          </div>
        {% endif %}
        {% if details != blank %}
          <div>
            <h2>{{ section.settings.details_heading | escape }}</h2>
            <div class="ehl__details">
              {% for item in details %}
                <details{% if forloop.first %} open{% endif %}>
                  <summary>{{ item.title | escape }}<span aria-hidden="true">+</span></summary>
                  <div><p>{{ item.text | escape }}</p></div>
                </details>
              {% endfor %}
            </div>
          </div>
        {% endif %}
      </div>
    </div>
  </section>
{% endif %}

{% style %}
  .section-{{ section.id }}-padding { padding-top: {{ section.settings.padding_top | times: 0.75 | round: 0 }}px; padding-bottom: {{ section.settings.padding_bottom | times: 0.75 | round: 0 }}px; }
  #shopify-section-{{ section.id }} .ehl__heading { color:#502f1c; margin:0 0 2.4rem; max-width:72rem; }
  #shopify-section-{{ section.id }} .ehl__highlight-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:1.6rem; }
  #shopify-section-{{ section.id }} .ehl__highlight-card { background:rgba(255,255,255,.64); border:1px solid rgba(80,47,28,.12); border-radius:1.2rem; padding:2.2rem; }
  #shopify-section-{{ section.id }} .ehl__highlight-card h3 { color:#502f1c; font-size:1.8rem; margin:.5rem 0 .8rem; }
  #shopify-section-{{ section.id }} .ehl__highlight-card p:last-child { margin:0; }
  #shopify-section-{{ section.id }} .ehl__eyebrow { color:#76543f; font-size:1.1rem; font-weight:700; letter-spacing:.14em; margin:0; text-transform:uppercase; }
  #shopify-section-{{ section.id }} .ehl__information-grid { display:grid; grid-template-columns:1fr 1fr; gap:clamp(3rem,7vw,9rem); margin-top:5rem; }
  #shopify-section-{{ section.id }} .ehl__information-grid h2 { color:#502f1c; font-size:2.6rem; }
  #shopify-section-{{ section.id }} .ehl__specifications { margin:0; }
  #shopify-section-{{ section.id }} .ehl__specifications div { display:grid; grid-template-columns:minmax(11rem,.7fr) 1.3fr; gap:1.5rem; border-bottom:1px solid rgba(80,47,28,.16); padding:1.2rem 0; }
  #shopify-section-{{ section.id }} .ehl__specifications dt { color:#502f1c; font-weight:600; }
  #shopify-section-{{ section.id }} .ehl__specifications dd { margin:0; }
  #shopify-section-{{ section.id }} .ehl__details details { border-bottom:1px solid rgba(80,47,28,.16); }
  #shopify-section-{{ section.id }} .ehl__details summary { align-items:center; color:#502f1c; cursor:pointer; display:flex; font-weight:600; justify-content:space-between; list-style:none; padding:1.3rem 0; }
  #shopify-section-{{ section.id }} .ehl__details summary::-webkit-details-marker { display:none; }
  #shopify-section-{{ section.id }} .ehl__details details[open] summary span { transform:rotate(45deg); }
  #shopify-section-{{ section.id }} .ehl__details p { margin:.2rem 0 1.5rem; }
  @media screen and (min-width:750px) { .section-{{ section.id }}-padding { padding-top:{{ section.settings.padding_top }}px; padding-bottom:{{ section.settings.padding_bottom }}px; } }
  @media screen and (max-width:989px) { #shopify-section-{{ section.id }} .ehl__highlight-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  @media screen and (max-width:749px) { #shopify-section-{{ section.id }} .ehl__highlight-grid, #shopify-section-{{ section.id }} .ehl__information-grid { grid-template-columns:1fr; } #shopify-section-{{ section.id }} .ehl__information-grid { margin-top:3.6rem; } }
{% endstyle %}

{% schema %}
{"name":"Home living highlights","tag":"section","class":"section","settings":[{"type":"text","id":"heading","label":"Heading","default":"Made for considered everyday spaces"},{"type":"text","id":"specifications_heading","label":"Specifications heading","default":"Product specifications"},{"type":"text","id":"details_heading","label":"Details heading","default":"Good to know"},{"type":"color_scheme","id":"color_scheme","label":"Color scheme","default":"scheme-2"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":52},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":52}],"presets":[{"name":"Home living highlights"}]}
{% endschema %}`;
}

function buildStyleQualitySection() {
  return `{% assign value_cards = product.metafields.custom.home_living_style_quality.value %}
{% if value_cards != blank %}
  <section class="ehl-style-quality color-{{ section.settings.color_scheme }} gradient" aria-label="Product style and quality benefits">
    <div class="page-width section-{{ section.id }}-padding">
      <div class="ehl-style-quality__grid" role="list">
        {% for item in value_cards limit: 2 %}
          <article class="ehl-style-quality__item" role="listitem">
            {% if item.icon != blank %}
              <div class="ehl-style-quality__icon-wrap">
                <img class="ehl-style-quality__icon" src="{{ item.icon | escape }}" alt="" loading="lazy" width="44" height="44">
              </div>
            {% endif %}
            <h2>{{ item.title | escape }}</h2>
            <p>{{ item.text | escape }}</p>
          </article>
        {% endfor %}
      </div>
    </div>
  </section>
{% endif %}
{% style %}
  .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px;padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px}
  #shopify-section-{{ section.id }} .ehl-style-quality__grid{align-items:start;display:grid;gap:2rem;grid-template-columns:repeat(2,minmax(0,1fr));margin:0 auto;max-width:120rem}
  #shopify-section-{{ section.id }} .ehl-style-quality__item{align-items:center;display:flex;flex-direction:column;gap:1rem;text-align:center}
  #shopify-section-{{ section.id }} .ehl-style-quality__icon-wrap{align-items:center;background:#fff;border:1.5px solid rgba(80,47,28,.22);border-radius:50%;display:flex;height:7.2rem;justify-content:center;overflow:hidden;width:7.2rem}
  #shopify-section-{{ section.id }} .ehl-style-quality__icon{border-radius:0;height:4.4rem;object-fit:contain;width:4.4rem}
  #shopify-section-{{ section.id }} h2{color:#502f1c;font-size:1.9rem;font-weight:650;line-height:1.25;margin:0;max-width:none;white-space:nowrap}
  #shopify-section-{{ section.id }} p{font-size:1.3rem;line-height:1.5;margin:0;max-width:28ch;opacity:.76}
  @media screen and (min-width:750px){.section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top }}px;padding-bottom:{{ section.settings.padding_bottom }}px}#shopify-section-{{ section.id }} .ehl-style-quality__grid{gap:2.4rem}}
  @media screen and (max-width:749px){#shopify-section-{{ section.id }} .ehl-style-quality__grid{gap:1rem}#shopify-section-{{ section.id }} h2{font-size:clamp(1.05rem,3.35vw,1.7rem)}#shopify-section-{{ section.id }} p{font-size:1.2rem}}
{% endstyle %}
{% schema %}
{"name":"Home living style quality","tag":"section","class":"section","settings":[{"type":"color_scheme","id":"color_scheme","label":"Color scheme","default":"scheme-2"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":44},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":44}],"presets":[{"name":"Home living style quality"}]}
{% endschema %}`;
}

function buildRecommendationsHeaderSection() {
  return `<section class="ehl-recommendations-heading">
  <div class="page-width section-{{ section.id }}-padding">
    {% if section.settings.label != blank %}<span>{{ section.settings.label | escape }}</span>{% endif %}
    {% if section.settings.heading != blank %}<h2>{{ section.settings.heading | escape }}</h2>{% endif %}
  </div>
</section>
{% style %}
  .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px;padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px;text-align:center}
  #shopify-section-{{ section.id }} span{color:#9b7658;display:block;font-size:1.1rem;font-weight:500;letter-spacing:.14em;margin:0 0 1.2rem;text-transform:uppercase}
  #shopify-section-{{ section.id }} h2{color:#502f1c;font-size:clamp(2.8rem,3vw,3.6rem);font-weight:600;letter-spacing:-.01em;line-height:1.2;margin:0}
  @media screen and (min-width:750px){.section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top }}px;padding-bottom:{{ section.settings.padding_bottom }}px}}
{% endstyle %}
{% schema %}
{"name":"Recommendations heading","tag":"section","class":"section","settings":[{"type":"text","id":"label","label":"Label","default":"Customers also bought"},{"type":"text","id":"heading","label":"Heading","default":"Often chosen together"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":56},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":24}],"presets":[{"name":"Recommendations heading"}]}
{% endschema %}`;
}

function buildHomeLivingFaqSection() {
  return `{% assign product_faqs = product.metafields.custom.product_faqs.value %}
{% case localization.country.iso_code %}
  {% when 'GB' %}{% assign delivery_location = 'the UK' %}
  {% when 'US' %}{% assign delivery_location = 'the US' %}
  {% when 'NL' %}{% assign delivery_location = 'the Netherlands' %}
  {% when 'AE' %}{% assign delivery_location = 'the UAE' %}
  {% else %}{% assign delivery_location = localization.country.name %}
{% endcase %}
{% if product_faqs != blank %}
  <section class="ehl-faq" aria-label="Frequently asked questions">
    <div class="section-{{ section.id }}-padding">
      <h2>{{ section.settings.heading | escape }}{% if section.settings.heading_accent != blank %} <em>{{ section.settings.heading_accent | escape }}</em>{% endif %}</h2>
      {% if section.settings.group_label != blank %}<p class="ehl-faq__group-label ehl-faq__group-label--first">{{ section.settings.group_label | escape }}</p>{% endif %}
      <div class="ehl-faq__list">
        {% for faq in product_faqs %}
          <details{% if forloop.first %} open{% endif %}>
            <summary>{{ faq.question | escape }}<span class="ehl-faq__icon" aria-hidden="true"></span></summary>
            <div class="ehl-faq__answer">{{ faq.answer | escape | newline_to_br }}</div>
          </details>
        {% endfor %}
        <p class="ehl-faq__group-label">About your order</p>
        <details>
          <summary>What are the shipping costs and delivery times?<span class="ehl-faq__icon" aria-hidden="true"></span></summary>
          <div class="ehl-faq__answer">Delivery is always free across {{ delivery_location | escape }}, with no minimum order. Order today and we'll dispatch within 1 to 3 days — fully tracked, so you know exactly when your parcel will arrive.</div>
        </details>
        <details>
          <summary>How can I track my order?<span class="ehl-faq__icon" aria-hidden="true"></span></summary>
          <div class="ehl-faq__answer">You will receive a tracking link by email after dispatch. Please allow up to 24 hours for the carrier's tracking information to update.</div>
        </details>
        <details>
          <summary>How do returns work at Eideris?<span class="ehl-faq__icon" aria-hidden="true"></span></summary>
          <div class="ehl-faq__answer">You have 30 days to change your mind. Register your return, we'll send instructions, send it back and you'll receive your refund. No hassle.</div>
        </details>
        <details>
          <summary>What if my order arrives damaged or incorrect?<span class="ehl-faq__icon" aria-hidden="true"></span></summary>
          <div class="ehl-faq__answer">Contact Eideris support within 7 days of delivery with your order number and clear photos of the issue. We will review it and arrange an appropriate replacement or refund.</div>
        </details>
      </div>
    </div>
  </section>
{% endif %}
{% style %}
  #shopify-section-{{ section.id }}{border-top:1px solid rgba(155,118,88,.22)}
  #shopify-section-{{ section.id }} .ehl-faq{box-sizing:border-box;color:#502f1c;margin:0 auto;max-width:90rem;padding:0 1.6rem}
  #shopify-section-{{ section.id }} .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px;padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px}
  #shopify-section-{{ section.id }} h2{color:#502f1c;font-family:var(--font-heading-family);font-size:2.4rem;font-style:var(--font-heading-style);font-weight:600;letter-spacing:-.01em;line-height:1.2;margin:0 0 2.4rem;text-align:left}
  #shopify-section-{{ section.id }} h2 em{color:#9b7658;font-family:var(--font-heading-family);font-style:italic;font-weight:500}
  #shopify-section-{{ section.id }} .ehl-faq__group-label{color:#502f1c;font-family:var(--font-heading-family);font-size:1.2rem;font-weight:700;letter-spacing:.13em;line-height:1.3;margin:3.2rem 0 .8rem;text-transform:uppercase}
  #shopify-section-{{ section.id }} .ehl-faq__group-label--first{margin-top:0}
  #shopify-section-{{ section.id }} details{border-top:1px solid rgba(155,118,88,.3)}
  #shopify-section-{{ section.id }} details:last-child{border-bottom:1px solid rgba(155,118,88,.3)}
  #shopify-section-{{ section.id }} summary{align-items:flex-start;color:rgba(80,47,28,.78);cursor:pointer;display:flex;font-size:1.5rem;font-weight:500;gap:1.6rem;justify-content:space-between;list-style:none;padding:1.8rem 0}
  #shopify-section-{{ section.id }} summary::-webkit-details-marker{display:none}
  #shopify-section-{{ section.id }} .ehl-faq__icon{flex:0 0 1.4rem;height:1.4rem;margin-top:.4rem;position:relative;width:1.4rem}
  #shopify-section-{{ section.id }} .ehl-faq__icon:before,#shopify-section-{{ section.id }} .ehl-faq__icon:after{background:#502f1c;content:"";position:absolute;transition:opacity .2s ease,background .2s ease}
  #shopify-section-{{ section.id }} .ehl-faq__icon:before{height:1px;left:0;right:0;top:50%;transform:translateY(-50%)}
  #shopify-section-{{ section.id }} .ehl-faq__icon:after{bottom:0;left:50%;top:0;transform:translateX(-50%);width:1px}
  #shopify-section-{{ section.id }} details[open] .ehl-faq__icon:before,#shopify-section-{{ section.id }} details[open] .ehl-faq__icon:after{background:#9b7658}
  #shopify-section-{{ section.id }} details[open] .ehl-faq__icon:after{opacity:0}
  #shopify-section-{{ section.id }} .ehl-faq__answer{color:rgba(80,47,28,.72);font-size:1.4rem;line-height:1.7;max-width:80ch;padding:0 0 1.8rem}
  @media screen and (min-width:750px){#shopify-section-{{ section.id }} .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top }}px;padding-bottom:{{ section.settings.padding_bottom }}px}}
{% endstyle %}
{% schema %}
{"name":"Home living FAQ","tag":"section","class":"section","settings":[{"type":"text","id":"heading","label":"Heading","default":"Frequently Asked"},{"type":"text","id":"heading_accent","label":"Accent word","default":"Questions"},{"type":"text","id":"group_label","label":"Group label","default":"About this product"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":64},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":24}],"presets":[{"name":"Home living FAQ"}]}
{% endschema %}`;
}

function buildPackedCareSection() {
  return `{% assign packed_care = product.metafields.custom.home_living_packed_with_care.value %}
{% if packed_care != blank %}
  <section class="ehl-packed-care color-{{ section.settings.color_scheme }} gradient" aria-label="Packing and delivery">
    <div class="page-width section-{{ section.id }}-padding">
      <div class="ehl-packed-care__grid">
        {% if packed_care.image != blank %}
          <img class="ehl-packed-care__image" src="{{ packed_care.image | escape }}" alt="{{ packed_care.image_alt | escape }}" loading="lazy" decoding="async" width="1000" height="1000">
        {% endif %}
        <div class="ehl-packed-care__content">
          {% if packed_care.label != blank %}<span class="ehl-packed-care__label">{{ packed_care.label | escape }}</span>{% endif %}
          {% if packed_care.title != blank %}<h2>{{ packed_care.title | escape }}</h2>{% endif %}
          {% if packed_care.items != blank %}
            <ul class="ehl-packed-care__items" role="list">
              {% for item in packed_care.items %}
                <li class="ehl-packed-care__item">
                  <span class="ehl-packed-care__icon" aria-hidden="true">
                    {% case item.icon %}
                      {% when 'box' %}<svg viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="15"/><path d="M16 3H8L6 7h12l-2-4z"/></svg>
                      {% when 'clock' %}<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                      {% else %}<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                    {% endcase %}
                  </span>
                  <span><strong>{{ item.title | escape }}</strong><p>{{ item.text | escape }}</p></span>
                </li>
              {% endfor %}
            </ul>
          {% endif %}
        </div>
      </div>
    </div>
  </section>
{% endif %}
{% style %}
  .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px;padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px}
  #shopify-section-{{ section.id }} .ehl-packed-care__grid{align-items:center;display:grid;gap:4rem;grid-template-columns:1fr 1fr}
  #shopify-section-{{ section.id }} .ehl-packed-care__image{display:block;height:auto;object-fit:cover;width:100%}
  #shopify-section-{{ section.id }} .ehl-packed-care__label{color:rgba(80,47,28,.58);display:block;font-size:1.1rem;font-weight:600;letter-spacing:.14em;margin:0 0 2rem;text-transform:uppercase}
  #shopify-section-{{ section.id }} h2{color:#502f1c;font-size:clamp(2.8rem,3vw,3.8rem);font-weight:600;line-height:1.2;margin:0 0 3.2rem}
  #shopify-section-{{ section.id }} .ehl-packed-care__items{display:flex;flex-direction:column;gap:2.8rem;list-style:none;margin:0;padding:0}
  #shopify-section-{{ section.id }} .ehl-packed-care__item{align-items:flex-start;display:flex;gap:2rem}
  #shopify-section-{{ section.id }} .ehl-packed-care__icon{align-items:center;border:2px solid rgba(155,118,88,.45);display:flex;flex:0 0 4rem;height:4rem;justify-content:center}
  #shopify-section-{{ section.id }} .ehl-packed-care__icon svg{fill:none;height:1.8rem;stroke:#8a6246;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.5;width:1.8rem}
  #shopify-section-{{ section.id }} strong{color:#502f1c;display:block;font-size:1.6rem;font-weight:600;margin:0 0 .6rem}
  #shopify-section-{{ section.id }} p{font-size:1.5rem;line-height:1.6;margin:0;opacity:.72}
  @media screen and (min-width:750px){.section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top }}px;padding-bottom:{{ section.settings.padding_bottom }}px}}
  @media screen and (max-width:968px){#shopify-section-{{ section.id }} .ehl-packed-care__grid{grid-template-columns:1fr;gap:4rem}}
{% endstyle %}
{% schema %}
{"name":"Packed with care","tag":"section","class":"section","settings":[{"type":"color_scheme","id":"color_scheme","label":"Color scheme","default":"scheme-1"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":64},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":64}],"presets":[{"name":"Packed with care"}]}
{% endschema %}`;
}

function buildBenefitsSection() {
  return `{% assign benefits = product.metafields.custom.home_living_benefits.value %}
{% if benefits != blank %}
  <section class="ehl-benefits color-{{ section.settings.color_scheme }} gradient">
    <div class="page-width section-{{ section.id }}-padding">
      {% if section.settings.heading != blank %}<h2>{{ section.settings.heading | escape }}</h2>{% endif %}
      <div class="ehl-benefits__grid">
        {% for item in benefits %}<article><span aria-hidden="true">0{{ forloop.index }}</span><h3>{{ item.title | escape }}</h3><p>{{ item.text | escape }}</p></article>{% endfor %}
      </div>
    </div>
  </section>
{% endif %}
{% style %}
  .section-{{ section.id }}-padding { padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px; padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px; }
  #shopify-section-{{ section.id }} h2 { color:#502f1c; margin:0 0 2.4rem; }
  #shopify-section-{{ section.id }} .ehl-benefits__grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2rem; }
  #shopify-section-{{ section.id }} article { border-top:1px solid rgba(80,47,28,.26); padding:2.5rem 0 1rem; }
  #shopify-section-{{ section.id }} article span { color:#8b6d5a; font-size:1.2rem; letter-spacing:.12em; }
  #shopify-section-{{ section.id }} h3 { color:#502f1c; font-size:2.2rem; margin:1.2rem 0 .8rem; }
  #shopify-section-{{ section.id }} article p { margin:0; max-width:55rem; }
  @media screen and (min-width:750px) { .section-{{ section.id }}-padding { padding-top:{{ section.settings.padding_top }}px; padding-bottom:{{ section.settings.padding_bottom }}px; } }
  @media screen and (max-width:749px) { #shopify-section-{{ section.id }} .ehl-benefits__grid { grid-template-columns:1fr; } }
{% endstyle %}
{% schema %}
{"name":"Home living benefits","tag":"section","class":"section","settings":[{"type":"text","id":"heading","label":"Heading","default":"Small change, softer room"},{"type":"color_scheme","id":"color_scheme","label":"Color scheme","default":"scheme-1"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":52},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":52}],"presets":[{"name":"Home living benefits"}]}
{% endschema %}`;
}

function buildServiceAssurancesSection() {
  return `<section class="ehl-service-assurances" aria-label="Delivery, support and secure checkout">
  <div class="page-width section-{{ section.id }}-padding">
    <div class="ehl-service-assurances__wrap">
      <div class="ehl-service-assurances__grid">
        <article class="ehl-service-assurances__item">
          <svg class="ehl-service-assurances__icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M5 12h25v23H5zM30 20h7l6 7v8H30zM11 39a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm25 0a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM30 27h13"/></svg>
          <h2>Free Delivery</h2>
          <p>Always free delivery on <strong>every order</strong>, with fully tracked shipping from dispatch to your door.</p>
        </article>
        <article class="ehl-service-assurances__item">
          <svg class="ehl-service-assurances__icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M9 29v-5a15 15 0 0 1 30 0v5M9 27H5v10h8V27H9Zm30 0h4v10h-8V27h4ZM35 39c-3 3-6 4-11 4"/></svg>
          <h2>Need Help?</h2>
          <p>Our team is here to help before and after your order.</p>
          <a href="{{ routes.root_url }}pages/contact">Contact Us</a>
        </article>
        <article class="ehl-service-assurances__item">
          <svg class="ehl-service-assurances__icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M7 13h34v24H7zM7 20h34M13 31h9M32 28l3 3 6-7"/></svg>
          <h2>Secure Checkout</h2>
          <p>Pay securely using cards, digital wallets and available local payment methods.</p>
        </article>
      </div>
    </div>
  </div>
</section>
{% style %}
  .section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px;padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px}
  #shopify-section-{{ section.id }} .ehl-service-assurances{background:#fff;color:#502f1c}
  #shopify-section-{{ section.id }} .ehl-service-assurances__wrap{border-top:1px solid rgba(155,118,88,.32);padding-top:4rem}
  #shopify-section-{{ section.id }} .ehl-service-assurances__grid{align-items:start;display:grid;gap:4.8rem;grid-template-columns:repeat(3,minmax(0,1fr));text-align:center}
  #shopify-section-{{ section.id }} .ehl-service-assurances__item{padding:0}
  #shopify-section-{{ section.id }} .ehl-service-assurances__icon{display:block;fill:none;height:4rem;margin:0 auto 1.6rem;opacity:.9;stroke:#502f1c;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.5;width:4rem}
  #shopify-section-{{ section.id }} h2{color:#502f1c;font-family:var(--font-heading-family);font-size:1.3rem;font-style:var(--font-heading-style);font-weight:700;letter-spacing:.08em;line-height:1.3;margin:0 0 1.2rem;text-transform:uppercase}
  #shopify-section-{{ section.id }} p{color:rgba(80,47,28,.72);font-family:var(--font-body-family);font-size:1.4rem;line-height:1.6;margin:0 auto;max-width:28rem}
  #shopify-section-{{ section.id }} strong{color:#502f1c;font-weight:600}
  #shopify-section-{{ section.id }} a{align-items:center;border:1px solid #502f1c;color:#502f1c;display:inline-flex;font-family:var(--font-body-family);font-size:1.4rem;font-weight:600;justify-content:center;margin-top:1.6rem;min-height:4.4rem;padding:1.1rem 2.8rem;text-decoration:none;transition:background .2s ease,color .2s ease}
  #shopify-section-{{ section.id }} a:hover{background:#502f1c;color:#f8f4ee}
  @media screen and (min-width:750px){.section-{{ section.id }}-padding{padding-top:{{ section.settings.padding_top }}px;padding-bottom:{{ section.settings.padding_bottom }}px}}
  @media screen and (max-width:900px){#shopify-section-{{ section.id }} .ehl-service-assurances__wrap{padding-top:3.2rem}#shopify-section-{{ section.id }} .ehl-service-assurances__grid{gap:3.2rem;grid-template-columns:1fr}#shopify-section-{{ section.id }} p{max-width:36rem}}
{% endstyle %}
{% schema %}
{"name":"Service assurances","tag":"section","class":"section","settings":[{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":64},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":64}],"presets":[{"name":"Service assurances"}]}
{% endschema %}`;
}

function buildConfidenceSection() {
  return `<section class="ehl-confidence color-{{ section.settings.color_scheme }} gradient">
  <div class="page-width section-{{ section.id }}-padding">
    {% if section.settings.heading != blank %}<h2>{{ section.settings.heading | escape }}</h2>{% endif %}
    <div class="ehl-confidence__grid">
      <article><span aria-hidden="true">01</span><h3>{{ section.settings.shipping_title | escape }}</h3><p>{{ section.settings.shipping_text | escape }}</p></article>
      <article><span aria-hidden="true">02</span><h3>{{ section.settings.returns_title | escape }}</h3><p>{{ section.settings.returns_text | escape }}</p></article>
      <article><span aria-hidden="true">03</span><h3>{{ section.settings.support_title | escape }}</h3><p>{{ section.settings.support_text | escape }}</p></article>
    </div>
  </div>
</section>
{% style %}
  .section-{{ section.id }}-padding { padding-top:{{ section.settings.padding_top | times:0.75 | round:0 }}px; padding-bottom:{{ section.settings.padding_bottom | times:0.75 | round:0 }}px; }
  #shopify-section-{{ section.id }} h2 { color:#502f1c; margin:0 0 2.2rem; text-align:center; }
  #shopify-section-{{ section.id }} .ehl-confidence__grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1.6rem; }
  #shopify-section-{{ section.id }} article { text-align:center; padding:1.8rem; }
  #shopify-section-{{ section.id }} article span { color:#8b6d5a; font-size:1.1rem; letter-spacing:.14em; }
  #shopify-section-{{ section.id }} h3 { color:#502f1c; font-size:1.8rem; margin:.7rem 0; }
  #shopify-section-{{ section.id }} article p { margin:0 auto; max-width:34rem; }
  @media screen and (min-width:750px) { .section-{{ section.id }}-padding { padding-top:{{ section.settings.padding_top }}px; padding-bottom:{{ section.settings.padding_bottom }}px; } }
  @media screen and (max-width:749px) { #shopify-section-{{ section.id }} .ehl-confidence__grid { grid-template-columns:1fr; } }
{% endstyle %}
{% schema %}
{"name":"Home living confidence","tag":"section","class":"section","settings":[{"type":"text","id":"heading","label":"Heading","default":"Order with confidence"},{"type":"text","id":"shipping_title","label":"Shipping title","default":"Free shipping"},{"type":"textarea","id":"shipping_text","label":"Shipping text","default":"Enjoy free shipping on your Eideris order."},{"type":"text","id":"returns_title","label":"Returns title","default":"30-day returns"},{"type":"textarea","id":"returns_text","label":"Returns text","default":"Eligible returns can be requested within 30 days of delivery."},{"type":"text","id":"support_title","label":"Support title","default":"Here to help"},{"type":"textarea","id":"support_text","label":"Support text","default":"Questions before or after ordering? Our support team is ready to help."},{"type":"color_scheme","id":"color_scheme","label":"Color scheme","default":"scheme-2"},{"type":"range","id":"padding_top","min":0,"max":100,"step":4,"unit":"px","label":"Top padding","default":44},{"type":"range","id":"padding_bottom","min":0,"max":100,"step":4,"unit":"px","label":"Bottom padding","default":44}],"presets":[{"name":"Home living confidence"}]}
{% endschema %}`;
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
