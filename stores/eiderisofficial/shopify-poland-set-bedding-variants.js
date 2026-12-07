#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2026-07';
const THEME_ID = '180457505097';
const THEME_NAME = 'Eideris Official by Aaiydh';
const MAIN_PRODUCT_KEY = 'sections/main-product.liquid';
const SNIPPET_KEY = 'snippets/poland-set-contents.liquid';
const RENDER_LINE = "{% render 'poland-set-contents', product: product, section_id: section.id %}";
const STORE = getAccount('eiderisofficial', 'shopify');
const CREDENTIALS = getCredentials('shopify', 'eiderisofficial');
const HERE = path.dirname(fileURLToPath(import.meta.url));

const SIZE_METAOBJECT_HANDLES = {
  '90 × 200 cm': 'pl-90-x-200-cm',
  '140 × 200 cm': 'pl-140-x-200-cm',
  '160 × 200 cm': 'pl-160-x-200-cm',
  '180 × 200 cm': 'pl-180-x-200-cm',
  '200 × 220 cm': 'pl-200-x-220-cm',
};

const COMPONENTS = {
  '90 × 200 cm': { duvet: '140 × 200 cm', fitted: '90 × 200 cm', flat: '160 × 240 cm' },
  '140 × 200 cm': { duvet: '160 × 200 cm', fitted: '140 × 200 cm', flat: '220 × 260 cm' },
  '160 × 200 cm': { duvet: '180 × 200 cm', fitted: '160 × 200 cm', flat: '220 × 260 cm' },
  '180 × 200 cm': { duvet: '200 × 220 cm', fitted: '180 × 200 cm', flat: '220 × 260 cm' },
};

const DUVET_COMPONENTS = Object.fromEntries(
  Object.entries(COMPONENTS).map(([size, value]) => [size, { duvet: value.duvet, fitted: value.fitted }]),
);

const SHEET_COMPONENTS = {
  '90 × 200 cm': { fitted: '90 × 200 cm', flat: '160 × 240 cm' },
  '140 × 200 cm': { fitted: '140 × 200 cm', flat: '220 × 260 cm' },
  '160 × 200 cm': { fitted: '160 × 200 cm', flat: '220 × 260 cm' },
  '180 × 200 cm': { fitted: '180 × 200 cm', flat: '220 × 260 cm' },
};

const PRODUCT_PLANS = {
  'bamboo-sheet-set': {
    sizes: [
      ['90 × 200 cm', 'Single'],
      ['140 × 200 cm', 'Double'],
      ['160 × 200 cm', 'Queensize'],
      ['180 × 200 cm', 'Kingsize'],
    ],
    components: SHEET_COMPONENTS,
    packQuantity: 4,
    included: [
      'Includes one fitted sheet, one flat sheet and two pillowcases.',
      'Exact dimensions update when you select a size.',
    ],
  },
  'bamboo-duvet-cover-set': {
    sizes: [
      ['90 × 200 cm', 'Single'],
      ['140 × 200 cm', 'Double'],
      ['160 × 200 cm', 'Queen'],
      ['180 × 200 cm', 'Cal King'],
    ],
    components: DUVET_COMPONENTS,
    packQuantity: 4,
    included: [
      'Includes one duvet cover, one deep-pocket fitted sheet and two pillowcases.',
      'Exact dimensions update when you select a size.',
    ],
  },
  'bamboo-complete-duvet-cover-set': {
    sizes: [
      ['90 × 200 cm', 'Single'],
      ['140 × 200 cm', 'Double'],
      ['160 × 200 cm', 'Queen'],
      ['180 × 200 cm', 'Cal King'],
    ],
    components: COMPONENTS,
    packQuantity: 5,
    included: [
      'Includes one duvet cover, one deep-pocket fitted sheet, one flat sheet and two pillowcases.',
      'Exact dimensions update when you select a size.',
    ],
  },
};

const VARIANT_DEFINITIONS = [
  ['Market Code', 'market_code', 'single_line_text_field', 'Market-specific variant identifier, such as PL.'],
  ['Duvet Cover Size', 'duvet_cover_size', 'single_line_text_field', 'Finished duvet-cover dimensions for a set variant.'],
  ['Fitted Sheet Size', 'fitted_sheet_size', 'single_line_text_field', 'Finished fitted-sheet dimensions for a set variant.'],
  ['Flat Sheet Size', 'flat_sheet_size', 'single_line_text_field', 'Finished flat-sheet dimensions for a set variant.'],
  ['Pillowcase Size', 'pillowcase_size', 'single_line_text_field', 'Finished size of each pillowcase in a set variant.'],
  ['Pillowcase Quantity', 'pillowcase_quantity', 'number_integer', 'Number of pillowcases included in a set variant.'],
  ['Pack Quantity', 'pack_quantity', 'number_integer', 'Total number of textile pieces included in a set variant.'],
];

const SNIPPET = `{% comment %}
  Poland-only dynamic component dimensions for Bamboo Bedding set products.
  Values are stored on the selected PRODUCTVARIANT metafields.
{% endcomment %}

{%- liquid
  assign is_poland_set = false
  if localization.country.iso_code == 'PL'
    case product.handle
      when 'bamboo-sheet-set', 'bamboo-duvet-cover-set', 'bamboo-complete-duvet-cover-set'
        assign is_poland_set = true
    endcase
  endif
-%}

{%- if is_poland_set -%}
  <script type="application/json" id="PolandSetContentsData-{{ section_id }}">
    [
      {%- for variant in product.variants -%}
        {
          "id": {{ variant.id | append: '' | json }},
          "market": {{ variant.metafields.custom.market_code.value | json }},
          "duvet": {{ variant.metafields.custom.duvet_cover_size.value | json }},
          "fitted": {{ variant.metafields.custom.fitted_sheet_size.value | json }},
          "flat": {{ variant.metafields.custom.flat_sheet_size.value | json }},
          "pillowcase": {{ variant.metafields.custom.pillowcase_size.value | json }},
          "pillowcaseQuantity": {{ variant.metafields.custom.pillowcase_quantity.value | default: 0 | json }},
          "packQuantity": {{ variant.metafields.custom.pack_quantity.value | default: 0 | json }}
        }{% unless forloop.last %},{% endunless %}
      {%- endfor -%}
    ]
  </script>
  <script>
    (() => {
      const sectionId = {{ section_id | json }};
      const dataNode = document.getElementById('PolandSetContentsData-' + sectionId);
      const content = document.getElementById('ProductAccordion-collapsible_tab_i4A8Vm-' + sectionId);
      if (!dataNode || !content || dataNode.dataset.initialized === 'true') return;
      dataNode.dataset.initialized = 'true';

      const variants = JSON.parse(dataNode.textContent).filter((variant) => variant.market === 'PL');
      const byId = new Map(variants.map((variant) => [String(variant.id), variant]));
      const fallback = content.innerHTML;

      const escapeHtml = (value) => String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');

      const selectedVariantId = () => {
        const form = document.querySelector('form[id^="product-form-' + sectionId + '"]');
        return form?.querySelector('[name="id"]')?.value || new URLSearchParams(location.search).get('variant');
      };

      const render = () => {
        const variant = byId.get(String(selectedVariantId()));
        if (!variant) {
          content.innerHTML = fallback;
          return;
        }
        const rows = [];
        if (variant.duvet) rows.push('1 × Duvet Cover — ' + escapeHtml(variant.duvet));
        if (variant.fitted) rows.push('1 × Fitted Sheet — ' + escapeHtml(variant.fitted));
        if (variant.flat) rows.push('1 × Flat Sheet — ' + escapeHtml(variant.flat));
        if (variant.pillowcase) {
          rows.push(escapeHtml(variant.pillowcaseQuantity || 2) + ' × Pillowcases — ' + escapeHtml(variant.pillowcase) + ' each');
        }
        content.innerHTML = '<div class="metafield-rich_text_field"><ul>'
          + rows.map((row) => '<li>' + row + '</li>').join('')
          + '</ul></div>';
      };

      render();
      document.addEventListener('change', (event) => {
        if (event.target.closest('#ProductInfo-' + sectionId)) window.setTimeout(render, 75);
      });
      document.addEventListener('variant:change', () => window.setTimeout(render, 0));
    })();
  </script>
{%- endif -%}
`;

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

async function themeAsset(accessToken, key, optional = false) {
  const url = `https://${STORE.shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  if (optional && response.status === 404) return null;
  const raw = await response.text();
  const json = raw ? JSON.parse(raw) : {};
  if (!response.ok || typeof json.asset?.value !== 'string') {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putThemeAsset(accessToken, key, value) {
  const url = `https://${STORE.shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await response.json();
  if (!response.ok || json.asset?.key !== key) {
    throw new Error(`Could not update ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}

async function assertTheme(accessToken) {
  const url = `https://${STORE.shopDomain}/admin/api/${API_VERSION}/themes.json`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const json = await response.json();
  const theme = json.themes?.find((item) => String(item.id) === THEME_ID);
  if (!response.ok || theme?.role !== 'main' || theme?.name !== THEME_NAME) {
    throw new Error(`Theme safety check failed: ${JSON.stringify(theme || json.errors || json)}`);
  }
  return theme;
}

async function loadPublications(accessToken) {
  const data = await gql(accessToken, `query { publications(first: 100, catalogType: MARKET) { nodes { id name catalog { id title status } } } }`);
  const byTitle = Object.fromEntries(data.publications.nodes.map((entry) => [entry.catalog.title, entry.id]));
  const ids = {
    us: byTitle['Eideris US'], eu: byTitle.Europe, uk: byTitle['United Kingdom'],
    se: byTitle.Sweden, pl: byTitle.Poland,
  };
  if (Object.values(ids).some((id) => !id)) throw new Error(`Missing market publication: ${JSON.stringify(ids)}`);
  return { publications: data.publications.nodes, ids };
}

async function loadProduct(accessToken, handle, publicationIds) {
  const data = await gql(accessToken, `
    query SetProduct($query: String!, $us: ID!, $eu: ID!, $uk: ID!, $se: ID!, $pl: ID!) {
      products(first: 1, query: $query) {
        nodes {
          id handle title status templateSuffix
          included: metafield(namespace: "custom", key: "what_s_included") { id type value }
          options { id name position linkedMetafield { namespace key } optionValues { id name linkedMetafieldValue } }
          variants(first: 250) {
            nodes {
              id title sku price compareAtPrice taxable inventoryPolicy inventoryQuantity
              selectedOptions { name value }
              inventoryItem { id tracked requiresShipping measurement { weight { unit value } } }
              publishedUS: publishedOnPublication(publicationId: $us)
              publishedEU: publishedOnPublication(publicationId: $eu)
              publishedUK: publishedOnPublication(publicationId: $uk)
              publishedSE: publishedOnPublication(publicationId: $se)
              publishedPL: publishedOnPublication(publicationId: $pl)
              metafields(first: 30, namespace: "custom") { nodes { namespace key type value } }
            }
          }
        }
      }
    }
  `, { query: `handle:${handle}`, ...publicationIds });
  const product = data.products.nodes[0];
  if (!product) throw new Error(`Missing product ${handle}`);
  if (product.status !== 'ACTIVE' || product.templateSuffix !== 'eiderisofficial-pdp') {
    throw new Error(`${handle}: unexpected status or template.`);
  }
  product.variants = product.variants.nodes;
  return product;
}

async function audit(accessToken) {
  const publicationState = await loadPublications(accessToken);
  const products = [];
  for (const handle of Object.keys(PRODUCT_PLANS)) {
    products.push(await loadProduct(accessToken, handle, publicationState.ids));
  }
  const theme = await assertTheme(accessToken);
  const mainProduct = await themeAsset(accessToken, MAIN_PRODUCT_KEY);
  const snippet = await themeAsset(accessToken, SNIPPET_KEY, true);
  return {
    capturedAt: new Date().toISOString(), publications: publicationState.publications,
    publicationIds: publicationState.ids, products, theme, mainProduct, snippet,
  };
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

function nonSizeCombinations(product) {
  const size = sizeOption(product);
  const combinations = new Map();
  for (const variant of product.variants) {
    const values = optionMap(variant);
    const nonSize = Object.fromEntries(product.options.filter((option) => option.name !== size.name).map((option) => [option.name, values[option.name]]));
    combinations.set(optionKey({ options: product.options.filter((option) => option.name !== size.name) }, nonSize), nonSize);
  }
  return [...combinations.values()];
}

function sourceVariant(product, sourceSize, nonSize) {
  const size = sizeOption(product);
  return product.variants.find((variant) => {
    const values = optionMap(variant);
    return values[size.name] === sourceSize && Object.entries(nonSize).every(([name, value]) => values[name] === value);
  });
}

function desiredVariants(product) {
  const plan = PRODUCT_PLANS[product.handle];
  const size = sizeOption(product);
  if (!size) throw new Error(`${product.handle}: size option missing.`);
  const combinations = nonSizeCombinations(product);
  if (combinations.length !== 7) throw new Error(`${product.handle}: expected seven colour combinations, got ${combinations.length}.`);
  return plan.sizes.flatMap(([targetSize, sourceSize]) => combinations.map((nonSize) => {
    const source = sourceVariant(product, sourceSize, nonSize);
    if (!source) throw new Error(`${product.handle}: missing ${sourceSize} source for ${JSON.stringify(nonSize)}.`);
    const values = { ...nonSize, [size.name]: targetSize };
    return { targetSize, sourceSize, source, values, key: optionKey(product, values), components: plan.components[targetSize] };
  }));
}

function skuPart(value) {
  return String(value).normalize('NFKD').replace(/×/g, 'X').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase();
}

function sku(product, values) {
  const productPart = product.handle.replace(/^bamboo-/, '').split('-').map((part) => part.slice(0, 4)).join('').toUpperCase();
  return `EID-PL-${productPart}-${product.options.map((option) => skuPart(values[option.name])).join('-')}`.slice(0, 250);
}

function variantMetafields(plan, desired) {
  const fields = [
    { namespace: 'custom', key: 'market_code', type: 'single_line_text_field', value: 'PL' },
    { namespace: 'custom', key: 'fitted_sheet_size', type: 'single_line_text_field', value: desired.components.fitted },
    { namespace: 'custom', key: 'pillowcase_size', type: 'single_line_text_field', value: '70 × 80 cm' },
    { namespace: 'custom', key: 'pillowcase_quantity', type: 'number_integer', value: '2' },
    { namespace: 'custom', key: 'pack_quantity', type: 'number_integer', value: String(plan.packQuantity) },
  ];
  if (desired.components.duvet) fields.push({ namespace: 'custom', key: 'duvet_cover_size', type: 'single_line_text_field', value: desired.components.duvet });
  if (desired.components.flat) fields.push({ namespace: 'custom', key: 'flat_sheet_size', type: 'single_line_text_field', value: desired.components.flat });
  return fields;
}

function createInput(product, desired) {
  const plan = PRODUCT_PLANS[product.handle];
  return {
    optionValues: product.options.map((option) => {
      const name = desired.values[option.name];
      if (!option.linkedMetafield) return { optionName: option.name, name };
      const value = option.optionValues.find((entry) => entry.name === name);
      if (!value?.linkedMetafieldValue) throw new Error(`${product.handle}: linked value missing for ${name}.`);
      return { optionId: option.id, id: value.id };
    }),
    price: desired.source.price,
    compareAtPrice: desired.source.compareAtPrice,
    taxable: desired.source.taxable,
    inventoryPolicy: 'CONTINUE',
    inventoryItem: { sku: sku(product, desired.values), tracked: true, requiresShipping: desired.source.inventoryItem.requiresShipping },
    metafields: variantMetafields(plan, desired),
  };
}

function buildPlans(state) {
  return state.products.map((product) => {
    const desired = desiredVariants(product);
    const current = new Map(product.variants.map((variant) => [optionKey(product, optionMap(variant)), variant]));
    const existingDesired = desired.filter((item) => current.has(item.key));
    const create = desired.filter((item) => !current.has(item.key));
    const desiredIds = new Set(existingDesired.map((item) => current.get(item.key).id));
    const legacy = product.variants.filter((variant) => variant.publishedPL && !desiredIds.has(variant.id));
    return { product, desired, create, existingDesired, legacy };
  });
}

function richText(paragraphs) {
  return JSON.stringify({ type: 'root', children: paragraphs.map((value) => ({ type: 'paragraph', children: [{ type: 'text', value }] })) });
}

async function loadSizeMetaobjects(accessToken) {
  const data = await gql(accessToken, `query { metaobjects(type: "shopify--bedding-size", first: 100) { nodes { id handle displayName } } }`);
  const byHandle = new Map(data.metaobjects.nodes.map((entry) => [entry.handle, entry]));
  const result = {};
  for (const [label, handle] of Object.entries(SIZE_METAOBJECT_HANDLES)) {
    const entry = byHandle.get(handle);
    if (!entry || entry.displayName !== label) throw new Error(`Missing linked bedding-size metaobject ${label}.`);
    result[label] = entry.id;
  }
  return result;
}

async function ensureSizeValues(accessToken, product, metaobjectIds) {
  const option = sizeOption(product);
  if (!option?.linkedMetafield) throw new Error(`${product.handle}: size option is not taxonomy-linked.`);
  const required = PRODUCT_PLANS[product.handle].sizes.map(([size]) => size);
  const currentIds = new Set(option.optionValues.map((value) => value.linkedMetafieldValue));
  const additions = required.filter((size) => !currentIds.has(metaobjectIds[size])).map((size) => ({ linkedMetafieldValue: metaobjectIds[size] }));
  if (!additions.length) return;
  const data = await gql(accessToken, `
    mutation($productId: ID!, $option: OptionUpdateInput!, $values: [OptionValueCreateInput!]) {
      productOptionUpdate(productId: $productId, option: $option, optionValuesToAdd: $values, variantStrategy: LEAVE_AS_IS) {
        product { id } userErrors { field message code }
      }
    }
  `, { productId: product.id, option: { id: option.id }, values: additions });
  assertUserErrors(data.productOptionUpdate.userErrors);
}

async function reorderMetricSizeValues(accessToken, product) {
  const targetOrder = PRODUCT_PLANS[product.handle].sizes.map(([size]) => size);
  const targetSet = new Set(targetOrder);
  const options = [...product.options].sort((a, b) => a.position - b.position).map((option) => {
    if (option.id !== sizeOption(product).id) return { id: option.id };
    const ordered = [
      ...option.optionValues.filter((value) => !targetSet.has(value.name)),
      ...targetOrder.map((name) => option.optionValues.find((value) => value.name === name)).filter(Boolean),
    ];
    if (ordered.length !== option.optionValues.length) throw new Error(`${product.handle}: incomplete option-value reorder.`);
    return { id: option.id, values: ordered.map((value) => ({ id: value.id })) };
  });
  const data = await gql(accessToken, `
    mutation($productId: ID!, $options: [OptionReorderInput!]!) {
      productOptionsReorder(productId: $productId, options: $options) {
        product { id }
        userErrors { field message code }
      }
    }
  `, { productId: product.id, options });
  assertUserErrors(data.productOptionsReorder.userErrors);
}

async function ensureDefinitions(accessToken) {
  const data = await gql(accessToken, `query { metafieldDefinitions(first: 250, ownerType: PRODUCTVARIANT) { nodes { id namespace key type { name } } } }`);
  const existing = new Map(data.metafieldDefinitions.nodes.map((entry) => [`${entry.namespace}.${entry.key}`, entry]));
  const report = [];
  for (const [name, key, type, description] of VARIANT_DEFINITIONS) {
    const current = existing.get(`custom.${key}`);
    if (current) {
      if (current.type.name !== type) throw new Error(`custom.${key} has type ${current.type.name}, expected ${type}.`);
      report.push({ key, created: false });
      continue;
    }
    const created = await gql(accessToken, `
      mutation($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id namespace key type { name } }
          userErrors { field message code }
        }
      }
    `, { definition: { name, namespace: 'custom', key, type, description, ownerType: 'PRODUCTVARIANT' } });
    assertUserErrors(created.metafieldDefinitionCreate.userErrors);
    report.push({ key, created: true });
  }
  return report;
}

async function createVariants(accessToken, product, inputs) {
  if (!inputs.length) return [];
  const data = await gql(accessToken, `
    mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkCreate(productId: $productId, variants: $variants, strategy: DEFAULT) {
        productVariants { id title sku } userErrors { field message code }
      }
    }
  `, { productId: product.id, variants: inputs });
  assertUserErrors(data.productVariantsBulkCreate.userErrors);
  return data.productVariantsBulkCreate.productVariants;
}

async function updateVariantCommercials(accessToken, productId, updates) {
  if (!updates.length) return;
  const data = await gql(accessToken, `
    mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id price compareAtPrice taxable inventoryPolicy }
        userErrors { field message code }
      }
    }
  `, { productId, variants: updates });
  assertUserErrors(data.productVariantsBulkUpdate.userErrors);
  if (data.productVariantsBulkUpdate.productVariants.length !== updates.length) {
    throw new Error(`Incomplete commercial update for ${productId}.`);
  }
}

async function deleteVariants(accessToken, productId, variantIds) {
  if (!variantIds.length) return;
  const data = await gql(accessToken, `
    mutation($productId: ID!, $variantIds: [ID!]!) {
      productVariantsBulkDelete(productId: $productId, variantsIds: $variantIds) {
        product { id }
        userErrors { field message code }
      }
    }
  `, { productId, variantIds });
  assertUserErrors(data.productVariantsBulkDelete.userErrors);
}

async function setMetafields(accessToken, ownerId, metafields) {
  const data = await gql(accessToken, `
    mutation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) { metafields { id key value } userErrors { field message code } }
    }
  `, { metafields: metafields.map((field) => ({ ownerId, ...field })) });
  assertUserErrors(data.metafieldsSet.userErrors);
}

async function deleteMetafields(accessToken, ownerIds, keys) {
  const metafields = ownerIds.flatMap((ownerId) => keys.map((key) => ({ ownerId, namespace: 'custom', key })));
  if (!metafields.length) return;
  const data = await gql(accessToken, `
    mutation($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) {
        deletedMetafields { ownerId namespace key }
        userErrors { field message }
      }
    }
  `, { metafields });
  assertUserErrors(data.metafieldsDelete.userErrors);
}

async function setPublications(accessToken, id, publicationIds, publish) {
  if (!publicationIds.length) return;
  const operation = publish ? 'publishablePublish' : 'publishableUnpublish';
  const data = await gql(accessToken, `
    mutation($id: ID!, $input: [PublicationInput!]!) {
      ${operation}(id: $id, input: $input) { publishable { ... on ProductVariant { id } } userErrors { field message } }
    }
  `, { id, input: publicationIds.map((publicationId) => ({ publicationId })) });
  assertUserErrors(data[operation].userErrors);
}

function updatedMainProduct(current) {
  if (current.includes(RENDER_LINE)) return current;
  const marker = '{% schema %}';
  const index = current.indexOf(marker);
  if (index < 0 || current.indexOf(marker, index + marker.length) >= 0) throw new Error('Unexpected main-product schema structure.');
  return `${current.slice(0, index)}${RENDER_LINE}\n\n${current.slice(index)}`;
}

async function applyPlan(accessToken, state, plans) {
  const definitionReport = await ensureDefinitions(accessToken);
  const sizeMetaobjects = await loadSizeMetaobjects(accessToken);
  const nonPolandPublications = ['us', 'eu', 'uk', 'se'].map((key) => state.publicationIds[key]);
  const report = [];

  await putThemeAsset(accessToken, SNIPPET_KEY, SNIPPET);
  await putThemeAsset(accessToken, MAIN_PRODUCT_KEY, updatedMainProduct(state.mainProduct));

  for (const originalPlan of plans) {
    await ensureSizeValues(accessToken, originalPlan.product, sizeMetaobjects);
    const product = await loadProduct(accessToken, originalPlan.product.handle, state.publicationIds);
    const desired = desiredVariants(product);
    const current = new Map(product.variants.map((variant) => [optionKey(product, optionMap(variant)), variant]));
    const toCreate = desired.filter((item) => !current.has(item.key));
    const created = await createVariants(accessToken, product, toCreate.map((item) => createInput(product, item)));
    const refreshed = await loadProduct(accessToken, product.handle, state.publicationIds);
    const refreshedByKey = new Map(refreshed.variants.map((variant) => [optionKey(refreshed, optionMap(variant)), variant]));
    const desiredIds = new Set();

    await updateVariantCommercials(accessToken, refreshed.id, desired.map((item) => {
      const variant = refreshedByKey.get(item.key);
      if (!variant) throw new Error(`${product.handle}: desired variant missing before commercial update.`);
      return {
        id: variant.id,
        price: item.source.price,
        compareAtPrice: item.source.compareAtPrice,
        taxable: item.source.taxable,
        inventoryPolicy: 'CONTINUE',
      };
    }));

    for (const item of desired) {
      const variant = refreshedByKey.get(item.key);
      if (!variant) throw new Error(`${product.handle}: desired variant not found after creation.`);
      desiredIds.add(variant.id);
      if (!toCreate.some((createdItem) => createdItem.key === item.key)) {
        await setMetafields(accessToken, variant.id, variantMetafields(PRODUCT_PLANS[product.handle], item));
      }
      await setPublications(accessToken, variant.id, nonPolandPublications, false);
      await setPublications(accessToken, variant.id, [state.publicationIds.pl], true);
    }
    if (product.handle === 'bamboo-duvet-cover-set') {
      await deleteMetafields(accessToken, [...desiredIds], ['flat_sheet_size']);
    }

    const legacy = refreshed.variants.filter((variant) => variant.publishedPL && !desiredIds.has(variant.id));
    for (const variant of legacy) await setPublications(accessToken, variant.id, [state.publicationIds.pl], false);
    const obsoletePolandVariants = legacy.filter((variant) => {
      const fields = metafieldMap(variant);
      return fields.market_code === 'PL' && variant.sku?.startsWith('EID-PL-');
    });
    await deleteVariants(accessToken, refreshed.id, obsoletePolandVariants.map((variant) => variant.id));
    await reorderMetricSizeValues(
      accessToken,
      await loadProduct(accessToken, product.handle, state.publicationIds),
    );

    await setMetafields(accessToken, refreshed.id, [{
      namespace: 'custom', key: 'what_s_included', type: 'rich_text_field',
      value: richText(PRODUCT_PLANS[product.handle].included),
    }]);
    report.push({
      handle: product.handle,
      created: created.length,
      polishVariants: desiredIds.size,
      legacyUnpublished: legacy.length,
      obsoletePolandVariantsDeleted: obsoletePolandVariants.length,
    });
    console.log(`${product.handle}: created ${created.length}; Poland ${desiredIds.size}; removed legacy ${legacy.length}; deleted obsolete ${obsoletePolandVariants.length}`);
  }
  return { definitionReport, products: report };
}

function metafieldMap(variant) {
  return Object.fromEntries(variant.metafields.nodes.map((field) => [field.key, field.value]));
}

function verifyAfter(state) {
  if (!state.mainProduct.includes(RENDER_LINE) || state.snippet !== SNIPPET) throw new Error('Theme verification failed.');
  for (const product of state.products) {
    const plan = PRODUCT_PLANS[product.handle];
    if (product.included?.value !== richText(plan.included)) throw new Error(`${product.handle}: fallback included copy mismatch.`);
    const wantedSizes = new Set(plan.sizes.map(([size]) => size));
    const metricOrder = sizeOption(product).optionValues.filter((value) => wantedSizes.has(value.name)).map((value) => value.name);
    const expectedOrder = plan.sizes.map(([size]) => size);
    if (JSON.stringify(metricOrder) !== JSON.stringify(expectedOrder)) throw new Error(`${product.handle}: metric size order mismatch.`);
    const polish = product.variants.filter((variant) => variant.publishedPL);
    if (polish.length !== 28) throw new Error(`${product.handle}: expected 28 Polish variants, got ${polish.length}.`);
    for (const variant of product.variants) {
      const size = optionMap(variant)[sizeOption(product).name];
      const shouldBePolish = wantedSizes.has(size);
      if (variant.publishedPL !== shouldBePolish) throw new Error(`${product.handle}: bad Poland publication for ${variant.title}.`);
      if (!shouldBePolish) continue;
      if (variant.inventoryPolicy !== 'CONTINUE') throw new Error(`${product.handle}: ${variant.title} is not CONTINUE.`);
      for (const market of ['publishedUS', 'publishedEU', 'publishedUK', 'publishedSE']) {
        if (variant[market]) throw new Error(`${product.handle}: ${variant.title} leaked into ${market}.`);
      }
      const fields = metafieldMap(variant);
      const expected = plan.components[size];
      if (fields.market_code !== 'PL' || fields.fitted_sheet_size !== expected.fitted || fields.pillowcase_size !== '70 × 80 cm' || fields.pillowcase_quantity !== '2' || fields.pack_quantity !== String(plan.packQuantity)) {
        throw new Error(`${product.handle}: core metafield mismatch for ${variant.title}.`);
      }
      if ((expected.duvet || null) !== (fields.duvet_cover_size || null) || (expected.flat || null) !== (fields.flat_sheet_size || null)) {
        throw new Error(`${product.handle}: component metafield mismatch for ${variant.title}.`);
      }
    }
  }
}

function summarizePlans(plans) {
  return plans.map(({ product, desired, create, existingDesired, legacy }) => ({
    handle: product.handle, currentVariants: product.variants.length, desiredPolandVariants: desired.length,
    create: create.length, existingDesired: existingDesired.length, unpublishLegacyFromPoland: legacy.length,
    productIncludedBefore: product.included?.value || null,
    productIncludedAfter: richText(PRODUCT_PLANS[product.handle].included),
  }));
}

async function storefrontVerify() {
  const results = [];
  for (const [handle, plan] of Object.entries(PRODUCT_PLANS)) {
    const response = await fetch(`https://eiderisofficial.com/products/${handle}?country=PL&_=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } });
    const html = await response.text();
    const jsonResponse = await fetch(`https://eiderisofficial.com/products/${handle}.js?country=PL&_=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } });
    const product = jsonResponse.ok ? await jsonResponse.json() : null;
    results.push({
      handle, pageStatus: response.status, jsonStatus: jsonResponse.status,
      variants: product?.variants.length || 0,
      hasDynamicData: html.includes('PolandSetContentsData-'),
      hasFallbackCopy: html.includes(plan.included[0]),
      allAvailable: product?.variants.every((variant) => variant.available) || false,
    });
  }
  const failures = results.filter((item) => item.pageStatus !== 200 || item.jsonStatus !== 200 || item.variants !== 28 || !item.hasDynamicData || !item.hasFallbackCopy || !item.allAvailable);
  if (failures.length) throw new Error(`Storefront verification failed: ${JSON.stringify(failures)}`);
  return results;
}

async function main() {
  const { accessToken, scope } = await getShopifyAccessToken(STORE.shopDomain, CREDENTIALS.clientId, CREDENTIALS.clientSecret);
  const scopes = new Set(scope?.split(',').map((value) => value.trim()) || []);
  for (const required of ['write_products', 'write_publications', 'write_metaobjects', 'write_themes']) {
    if (APPLY && !scopes.has(required)) throw new Error(`Missing required scope ${required}.`);
  }
  const state = await audit(accessToken);
  const plans = buildPlans(state);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(HERE, 'backups', `poland-set-bedding-variants-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  const backupState = { ...state, mainProduct: undefined, snippet: undefined };
  writeFileSync(path.join(backupDir, 'before-state.json'), `${JSON.stringify(backupState, null, 2)}\n`);
  writeFileSync(path.join(backupDir, 'main-product.liquid'), state.mainProduct);
  if (state.snippet !== null) writeFileSync(path.join(backupDir, 'poland-set-contents.liquid'), state.snippet);
  writeFileSync(path.join(backupDir, 'plan.json'), `${JSON.stringify(summarizePlans(plans), null, 2)}\n`);
  console.log(JSON.stringify({ mode: APPLY ? 'apply' : 'dry-run', scope, backupDir, theme: state.theme, plan: summarizePlans(plans) }, null, 2));
  if (!APPLY) return;

  const report = await applyPlan(accessToken, state, plans);
  writeFileSync(path.join(backupDir, 'apply-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  const after = await audit(accessToken);
  verifyAfter(after);
  const storefront = await storefrontVerify();
  writeFileSync(path.join(backupDir, 'after-state.json'), `${JSON.stringify({ ...after, mainProduct: undefined, snippet: undefined, storefront }, null, 2)}\n`);
  console.log(JSON.stringify({ verified: true, backupDir, report, storefront }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
