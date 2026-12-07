#!/usr/bin/env node

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2025-10';
const THEME_ID = '189662101833';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_SUFFIX = 'home-living';
const PICKER_ASSET = 'snippets/product-variant-picker.liquid';
const OPTIONS_ASSET = 'snippets/product-variant-options.liquid';
const COLOUR_OPTION = /^(colou?r)$/i;
const PICKER_MARKER = 'Eideris Home & Living image-swatch fallback';
const OPTIONS_MARKER = 'Eideris variant-image swatch';

const BOUCLE_SOURCE_COLOURS = new Map([
  ['White', 'Wit'],
  ['Beige', 'Beige'],
  ['Light Camel', 'Licht Camel'],
  ['Dark Brown', 'Donkerbruin'],
  ['Light Grey', 'Lichtgrijs'],
  ['Anthracite', 'Antraciet'],
  ['Rust Orange', 'Roest Oranje'],
  ['Brick Red', 'Baksteenrood'],
  ['Grey Green', 'Grijsgroen'],
  ['Green', 'Groen'],
  ['Black', 'Zwart'],
]);

const COOKER_IMAGE_FILES = new Map([
  ['Green', 'spp_20240925161856_88b3c6c17256b0d8c4804b47f59bfccf_9343abb1-ffb6-4f2f-8294-99d198dc4bb8.jpg'],
  ['Red', 'spp_20240925161855_3882a2f848d48bb3d641ae5e8354de34_e6ffb5bd-dcb1-493b-bd42-7c9df3a0bcac.jpg'],
]);

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  requireScopes(scope, ['write_products', 'write_themes']);
  await assertMainTheme(account.shopDomain, accessToken);

  const [allProducts, pickerBefore, optionsBefore] = await Promise.all([
    loadProducts(account.shopDomain, accessToken),
    getThemeAsset(account.shopDomain, accessToken, PICKER_ASSET),
    getThemeAsset(account.shopDomain, accessToken, OPTIONS_ASSET),
  ]);
  const snapshots = loadLatestSnapshots();
  const products = allProducts.filter((product) => (
    product.status === 'ACTIVE'
    && product.templateSuffix === TEMPLATE_SUFFIX
    && product.sourceUrl?.value
    && product.options.some((option) => COLOUR_OPTION.test(option.name))
  ));
  const sourceCache = new Map();
  const plans = [];
  for (const product of products) {
    plans.push(await buildProductPlan(product, snapshots.get(product.handle), sourceCache));
  }
  validatePlan(plans);

  const pickerPlanned = patchPicker(pickerBefore);
  const optionsPlanned = patchOptions(optionsBefore);
  const summary = summarize(plans, pickerBefore, pickerPlanned, optionsBefore, optionsPlanned);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', ...summary }, null, 2));
  if (!APPLY) return;

  const backupDir = backup({ plans, pickerBefore, pickerPlanned, optionsBefore, optionsPlanned, summary });
  for (const plan of plans) {
    if (plan.uploads.length) {
      await uploadMissingMedia(account.shopDomain, accessToken, plan);
      await waitForMedia(account.shopDomain, accessToken, plan);
    }
    const refreshed = await loadProduct(account.shopDomain, accessToken, plan.product.id);
    const mediaByFile = new Map(refreshed.media.nodes.map((media) => [fileName(media.image?.url), media.id]));
    const mediaByAlt = new Map(refreshed.media.nodes.map((media) => [media.image?.altText, media.id]));
    const updates = plan.assignments.map((assignment) => {
      const mediaId = mediaByFile.get(assignment.imageFile)
        || mediaByAlt.get(assignment.imageAlt)
        || mediaByAlt.get(assignment.legacyImageAlt);
      if (!mediaId) throw new Error(`Missing copied media ${assignment.imageFile} on ${plan.product.title}`);
      return { id: assignment.variantId, mediaId };
    });
    await updateVariantMedia(account.shopDomain, accessToken, plan.product.id, updates);
  }

  if (pickerBefore !== pickerPlanned) await putThemeAsset(account.shopDomain, accessToken, PICKER_ASSET, pickerPlanned);
  if (optionsBefore !== optionsPlanned) await putThemeAsset(account.shopDomain, accessToken, OPTIONS_ASSET, optionsPlanned);
  await verify(account.shopDomain, accessToken, plans, pickerPlanned, optionsPlanned);

  const report = {
    backupDir,
    productsUpdated: plans.length,
    variantsLinked: plans.reduce((sum, plan) => sum + plan.assignments.length, 0),
    imagesAdded: plans.reduce((sum, plan) => sum + plan.uploads.length, 0),
    themeAssetsUpdated: [
      ...(pickerBefore !== pickerPlanned ? [PICKER_ASSET] : []),
      ...(optionsBefore !== optionsPlanned ? [OPTIONS_ASSET] : []),
    ],
  };
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

function requireScopes(scope, required) {
  const scopes = new Set(scope.split(',').map((item) => item.trim()));
  for (const item of required) if (!scopes.has(item)) throw new Error(`Missing required Shopify scope: ${item}`);
}

async function assertMainTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ColourSwatchThemeCheck { themes(first: 20) { nodes { id name role processing } } }
  `);
  assertGraphQL(result);
  const theme = result.data.themes.nodes.find((item) => item.id === `gid://shopify/OnlineStoreTheme/${THEME_ID}`);
  if (!theme || theme.role !== 'MAIN' || theme.processing) throw new Error(`Theme ${THEME_ID} is not the ready MAIN theme.`);
}

async function loadProducts(shopDomain, accessToken) {
  const products = [];
  let after = null;
  do {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query ColourSwatchProducts($after: String) {
        products(first: 100, after: $after, sortKey: TITLE) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id title handle status templateSuffix
            options { name values }
            variants(first: 250) {
              nodes { id title selectedOptions { name value } image { id url altText } }
            }
            media(first: 100) { nodes { ... on MediaImage { id status image { url altText } } } }
            sourceUrl: metafield(namespace: "custom", key: "source_product_url") { value }
          }
        }
      }
    `, { after });
    assertGraphQL(result);
    products.push(...result.data.products.nodes);
    after = result.data.products.pageInfo.hasNextPage ? result.data.products.pageInfo.endCursor : null;
  } while (after);
  return products;
}

async function loadProduct(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ColourSwatchProduct($id: ID!) {
      product(id: $id) {
        id title handle status templateSuffix options { name values }
        variants(first: 250) { nodes { id title selectedOptions { name value } image { id url altText } } }
        media(first: 100) { nodes { ... on MediaImage { id status image { url altText } } } }
        sourceUrl: metafield(namespace: "custom", key: "source_product_url") { value }
      }
    }
  `, { id });
  assertGraphQL(result);
  return result.data.product;
}

function loadLatestSnapshots() {
  const backupsRoot = path.join(ROOT, 'backups');
  const directories = readdirSync(backupsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('sansoti-batch-import-'))
    .map((entry) => entry.name)
    .sort();
  const records = new Map();
  for (const directory of directories) {
    const file = path.join(backupsRoot, directory, 'source-snapshot.json');
    let snapshot;
    try {
      snapshot = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const record of snapshot) records.set(record.spec.handle, record);
  }
  return records;
}

async function buildProductPlan(product, snapshot, sourceCache) {
  let desired;
  if (snapshot) desired = assignmentsFromSnapshot(product, snapshot);
  else if (product.handle === 'boucle-cushion-cover') desired = await boucleAssignments(product, sourceCache);
  else throw new Error(`No import-time source snapshot for ${product.handle}`);

  if (product.handle === 'compact-pressure-cooker-3-5-litre') {
    desired = cookerAssignments(product, snapshot);
  }
  if (desired.length !== product.variants.nodes.length) {
    throw new Error(`Could not resolve every variant on ${product.title}: ${desired.length}/${product.variants.nodes.length}`);
  }

  const currentMedia = new Map(product.media.nodes.map((media) => [fileName(media.image?.url), media]));
  const currentMediaByAlt = new Map(product.media.nodes.map((media) => [media.image?.altText, media]));
  const uploadsByFile = new Map();
  for (const assignment of desired) {
    assignment.imageAlt = `${product.title} – ${assignment.variantTitle}`;
    assignment.legacyImageAlt = `${product.title} – ${assignment.colour}`;
    const alreadyCopied = currentMedia.has(assignment.imageFile)
      || currentMediaByAlt.has(assignment.imageAlt)
      || currentMediaByAlt.has(assignment.legacyImageAlt);
    if (!alreadyCopied && !uploadsByFile.has(assignment.imageFile)) {
      uploadsByFile.set(assignment.imageFile, {
        imageFile: assignment.imageFile,
        originalSource: assignment.imageUrl,
        alt: assignment.imageAlt,
        mediaContentType: 'IMAGE',
      });
    }
  }
  return { product, assignments: desired, uploads: [...uploadsByFile.values()] };
}

function assignmentsFromSnapshot(product, record) {
  const sourceById = new Map(record.source.variants.map((variant) => [String(variant.id), variant]));
  const detailByKey = new Map(record.sourceDetails.variants.map((variant) => [variant.values.join('\u0000'), variant]));
  const colourOption = product.options.find((option) => COLOUR_OPTION.test(option.name));
  return product.variants.nodes.map((variant) => {
    const values = record.sourceDetails.options.map((option) => (
      variant.selectedOptions.find((selected) => selected.name === option.name)?.value || ''
    ));
    const detail = detailByKey.get(values.join('\u0000'));
    if (!detail) throw new Error(`No saved source variant for ${product.title} / ${variant.title}`);
    const sourceVariant = sourceById.get(String(detail.sourceId));
    const imageUrl = normalizeUrl(sourceVariant?.featured_image?.src || sourceVariant?.featured_image);
    if (!imageUrl) {
      if (product.handle === 'compact-pressure-cooker-3-5-litre') return null;
      throw new Error(`No saved source image for ${product.title} / ${variant.title}`);
    }
    return {
      variantId: variant.id,
      variantTitle: variant.title,
      colour: variant.selectedOptions.find((option) => option.name === colourOption.name)?.value,
      imageUrl,
      imageFile: fileName(imageUrl),
    };
  }).filter(Boolean);
}

async function boucleAssignments(product, sourceCache) {
  const source = await getSourceProduct(product.sourceUrl.value, sourceCache);
  const sourceColourIndex = source.options.findIndex((option) => /kleur/i.test(option.name));
  if (sourceColourIndex < 0) throw new Error('Bouclé source no longer has a colour option.');
  return product.variants.nodes.map((variant) => {
    const liveColour = variant.selectedOptions.find((option) => COLOUR_OPTION.test(option.name))?.value;
    const sourceColour = BOUCLE_SOURCE_COLOURS.get(liveColour);
    const sourceVariant = source.variants.find((item) => item.options[sourceColourIndex] === sourceColour);
    const imageUrl = normalizeUrl(sourceVariant?.featured_image?.src || sourceVariant?.featured_image);
    if (!imageUrl) throw new Error(`No source image for Bouclé colour ${liveColour}`);
    return { variantId: variant.id, variantTitle: variant.title, colour: liveColour, imageUrl, imageFile: fileName(imageUrl) };
  });
}

function cookerAssignments(product, record) {
  const sourceImageByFile = new Map(record.source.images.map((image) => {
    const url = normalizeUrl(typeof image === 'string' ? image : image.src);
    return [fileName(url), url];
  }));
  return product.variants.nodes.map((variant) => {
    const colour = variant.selectedOptions.find((option) => COLOUR_OPTION.test(option.name))?.value;
    const imageFile = COOKER_IMAGE_FILES.get(colour);
    const imageUrl = sourceImageByFile.get(imageFile);
    if (!imageUrl) throw new Error(`No visually verified cooker image for ${colour}`);
    return { variantId: variant.id, variantTitle: variant.title, colour, imageUrl, imageFile };
  });
}

async function getSourceProduct(sourceUrl, cache) {
  if (cache.has(sourceUrl)) return cache.get(sourceUrl);
  const response = await fetch(`${sourceUrl}.js`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`Source product read failed: ${response.status} ${sourceUrl}`);
  const product = await response.json();
  cache.set(sourceUrl, product);
  return product;
}

function validatePlan(plans) {
  if (plans.length !== 54) throw new Error(`Expected 54 active Sansoti colour products, found ${plans.length}.`);
  const variants = plans.reduce((sum, plan) => sum + plan.assignments.length, 0);
  if (variants !== 433) throw new Error(`Expected 433 source variants, resolved ${variants}.`);
  for (const plan of plans) {
    if (new Set(plan.assignments.map((assignment) => assignment.variantId)).size !== plan.assignments.length) {
      throw new Error(`Duplicate variant assignment on ${plan.product.title}`);
    }
  }
}

function summarize(plans, pickerBefore, pickerPlanned, optionsBefore, optionsPlanned) {
  return {
    products: plans.length,
    variantsToLink: plans.reduce((sum, plan) => sum + plan.assignments.length, 0),
    imagesToCopy: plans.reduce((sum, plan) => sum + plan.uploads.length, 0),
    productsNeedingImages: plans.filter((plan) => plan.uploads.length).map((plan) => ({
      title: plan.product.title,
      images: plan.uploads.length,
    })),
    theme: {
      id: THEME_ID,
      pickerChangeRequired: pickerBefore !== pickerPlanned,
      optionsChangeRequired: optionsBefore !== optionsPlanned,
    },
  };
}

function backup(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(ROOT, 'backups', `home-living-colour-swatches-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'before-products.json'), JSON.stringify(data.plans.map((plan) => plan.product), null, 2));
  writeFileSync(path.join(directory, 'plan.json'), JSON.stringify(data.plans.map((plan) => ({
    productId: plan.product.id,
    title: plan.product.title,
    handle: plan.product.handle,
    assignments: plan.assignments,
    uploads: plan.uploads,
  })), null, 2));
  writeFileSync(path.join(directory, 'product-variant-picker.before.liquid'), data.pickerBefore);
  writeFileSync(path.join(directory, 'product-variant-picker.planned.liquid'), data.pickerPlanned);
  writeFileSync(path.join(directory, 'product-variant-options.before.liquid'), data.optionsBefore);
  writeFileSync(path.join(directory, 'product-variant-options.planned.liquid'), data.optionsPlanned);
  writeFileSync(path.join(directory, 'summary.json'), JSON.stringify(data.summary, null, 2));
  return directory;
}

async function uploadMissingMedia(shopDomain, accessToken, plan) {
  for (const media of plan.uploads) {
    const response = await fetch(media.originalSource, { method: 'HEAD' });
    if (!response.ok) throw new Error(`Source image is unavailable (${response.status}): ${media.originalSource}`);
  }
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation AddColourMedia($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
      productUpdate(product: $product, media: $media) {
        product { id }
        userErrors { field message }
      }
    }
  `, {
    product: { id: plan.product.id },
    media: plan.uploads.map(({ originalSource, alt, mediaContentType }) => ({ originalSource, alt, mediaContentType })),
  });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors);
}

async function waitForMedia(shopDomain, accessToken, plan) {
  const expectedAlts = new Set(plan.uploads.map((upload) => upload.alt));
  let product;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    product = await loadProduct(shopDomain, accessToken, plan.product.id);
    const mediaByAlt = new Map(product.media.nodes.map((item) => [item.image?.altText, item]));
    if ([...expectedAlts].every((alt) => mediaByAlt.get(alt)?.status === 'READY')) return product;
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * attempt, 5000)));
  }
  throw new Error(`Media did not become ready for ${plan.product.title}`);
}

async function updateVariantMedia(shopDomain, accessToken, productId, variants) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation LinkColourVariantMedia($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id image { id url } }
        userErrors { field message }
      }
    }
  `, { productId, variants });
  assertGraphQL(result);
  assertUserErrors(result.data.productVariantsBulkUpdate.userErrors);
}

function patchPicker(source) {
  if (source.includes(PICKER_MARKER)) return source;
  const before = `        assign swatch_count = option.values | map: 'swatch' | compact | size\n        assign picker_type = block.settings.picker_type\n\n        if swatch_count > 0 and block.settings.swatch_shape != 'none'\n          if block.settings.picker_type == 'dropdown'\n            assign picker_type = 'swatch_dropdown'\n          else\n            assign picker_type = 'swatch'\n          endif\n        endif`;
  const after = `        assign swatch_count = option.values | map: 'swatch' | compact | size\n        assign picker_type = block.settings.picker_type\n        assign eideris_image_swatch_count = 0\n\n        # ${PICKER_MARKER}\n        assign eideris_option_name = option.name | downcase | strip\n        if template.suffix == 'home-living'\n          if eideris_option_name == 'colour' or eideris_option_name == 'color' or eideris_option_name == 'kolor'\n            assign eideris_image_swatch_count = product.variants | map: 'featured_media' | compact | size\n          endif\n        endif\n\n        if swatch_count > 0 and block.settings.swatch_shape != 'none'\n          if block.settings.picker_type == 'dropdown'\n            assign picker_type = 'swatch_dropdown'\n          else\n            assign picker_type = 'swatch'\n          endif\n        elsif eideris_image_swatch_count > 0 and block.settings.swatch_shape != 'none'\n          assign picker_type = 'swatch'\n        endif`;
  if (!source.includes(before)) throw new Error('Expected variant-picker decision block was not found.');
  return source.replace(before, after);
}

function patchOptions(source) {
  if (source.includes('Eideris Home & Living image-swatch priority')) return source;
  if (source.includes(OPTIONS_MARKER)) return source;
  const before = `    {% render 'swatch-input', id: input_id, name: input_name, value: value, swatch: value.swatch, product_form_id: product_form_id, checked: value.selected, visually_disabled: option_disabled, shape: block.settings.swatch_shape, help_text: help_text, additional_props: input_dataset %}`;
  const after = `    {%- if value.swatch != blank -%}\n      {% render 'swatch-input', id: input_id, name: input_name, value: value, swatch: value.swatch, product_form_id: product_form_id, checked: value.selected, visually_disabled: option_disabled, shape: block.settings.swatch_shape, help_text: help_text, additional_props: input_dataset %}\n    {%- else -%}\n      {%- comment -%} ${OPTIONS_MARKER} {%- endcomment -%}\n      {%- assign eideris_variant_image = blank -%}\n      {%- for eideris_variant in product.variants -%}\n        {%- case option.position -%}\n          {%- when 1 -%}{%- assign eideris_variant_value = eideris_variant.option1 -%}\n          {%- when 2 -%}{%- assign eideris_variant_value = eideris_variant.option2 -%}\n          {%- when 3 -%}{%- assign eideris_variant_value = eideris_variant.option3 -%}\n        {%- endcase -%}\n        {%- if eideris_variant_value == value.name and eideris_variant.featured_media != blank -%}\n          {%- assign eideris_variant_image = eideris_variant.featured_media.preview_image -%}\n          {%- break -%}\n        {%- endif -%}\n      {%- endfor -%}\n      <input\n        type=\"radio\"\n        id=\"{{ input_id }}\"\n        name=\"{{ input_name | escape }}\"\n        value=\"{{ value | escape }}\"\n        form=\"{{ product_form_id }}\"\n        class=\"swatch-input__input{% if option_disabled %} visually-disabled{% endif %}\"\n        {% if value.selected %}checked{% endif %}\n        {{ input_dataset }}\n      >\n      <label for=\"{{ input_id }}\" title=\"{{ value | escape }}\" class=\"swatch-input__label{% if block.settings.swatch_shape == 'square' %} swatch-input__label--square{% endif %}\">\n        <span\n          class=\"swatch{% if block.settings.swatch_shape == 'square' %} swatch--square{% endif %}{% if eideris_variant_image == blank %} swatch--unavailable{% endif %}\"\n          {% if eideris_variant_image != blank %}style=\"--swatch--background: url('{{ eideris_variant_image | image_url: width: 120 }}');\"{% endif %}\n        ><\/span>\n        {{ help_text }}\n      <\/label>\n    {%- endif -%}`;
  if (!source.includes(before)) throw new Error('Expected native swatch render was not found.');
  return source.replace(before, after);
}

async function getThemeAsset(shopDomain, accessToken, key) {
  const response = await fetch(
    `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`,
    { headers: { 'X-Shopify-Access-Token': accessToken } },
  );
  if (!response.ok) throw new Error(`Theme asset read failed: ${response.status} ${key}`);
  return (await response.json()).asset.value;
}

async function putThemeAsset(shopDomain, accessToken, key, value) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  if (!response.ok) throw new Error(`Theme asset update failed: ${response.status} ${await response.text()}`);
}

async function verify(shopDomain, accessToken, plans, pickerExpected, optionsExpected) {
  let pickerAfter = '';
  let optionsAfter = '';
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    [pickerAfter, optionsAfter] = await Promise.all([
      getThemeAsset(shopDomain, accessToken, PICKER_ASSET),
      getThemeAsset(shopDomain, accessToken, OPTIONS_ASSET),
    ]);
    if (pickerAfter === pickerExpected && optionsAfter === optionsExpected) break;
    await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  if (pickerAfter !== pickerExpected || optionsAfter !== optionsExpected) throw new Error('Live theme verification failed.');
  let linked = 0;
  for (const plan of plans) {
    const product = await loadProduct(shopDomain, accessToken, plan.product.id);
    const expectedByVariant = new Map(plan.assignments.map((item) => [item.variantId, item]));
    for (const variant of product.variants.nodes) {
      const expected = expectedByVariant.get(variant.id);
      const matches = variant.image && (
        fileName(variant.image.url) === expected.imageFile
        || variant.image.altText === expected.imageAlt
        || variant.image.altText === expected.legacyImageAlt
      );
      if (!matches) {
        throw new Error(`Variant image verification failed: ${product.title} / ${variant.title}`);
      }
      linked += 1;
    }
  }
  if (linked !== 433) throw new Error(`Expected 433 linked variants after write, found ${linked}.`);

  const response = await fetch(`https://eiderisofficial.com/products/boucle-cushion-cover?variant=55527109624137`);
  if (!response.ok) throw new Error(`Public PDP verification failed: ${response.status}`);
  const html = await response.text();
  if (!html.includes('swatch-input__input') || !html.includes('--swatch--background: url(')) {
    throw new Error('Public PDP does not contain the new image swatches.');
  }
}

function normalizeUrl(value) {
  if (!value) return null;
  return value.startsWith('//') ? `https:${value}` : value;
}

function fileName(value) {
  if (!value) return null;
  return decodeURIComponent(new URL(normalizeUrl(value)).pathname.split('/').pop());
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
