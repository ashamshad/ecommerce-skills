#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2026-07';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SHIPPING_BLOCK_ID = 'feature_shipping';
const SHIPPING_TEXT = '<p>Free shipping — fully tracked</p>';
const CHECK_ICON = 'shopify://shop_images/Simple-check.svg';
const ASSET_KEYS = [
  'sections/main-product.liquid',
  'templates/product.home-living.json',
  'templates/product.eiderisofficial-pdp.json',
  'templates/product.eideris-pdp-template.json',
];
const PUBLIC_CHECKS = [
  {
    handle: 'boucle-cushion-cover',
    expected: ['Tactile bouclé texture', 'Free shipping — fully tracked', 'Standard 45 × 45 cm size'],
  },
  {
    handle: 'bamboo-towel-set',
    expectedShipping: true,
  },
  {
    handle: 'bamboo-women-pajamas-shorts-set',
    expected: ['Cooling & Breathable', 'Free shipping — fully tracked', 'Moisture-Wicking Fabric'],
  },
  {
    handle: 'bamboo-sheet-set',
    expectedShipping: false,
  },
];

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  requireScopes(scope, ['write_themes']);

  const before = await loadState(account.shopDomain, accessToken);
  validateBefore(before);
  const desiredAssets = buildDesiredAssets(before.assets);
  const coverage = summarizeCoverage(before.products);
  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    liveTheme: { id: before.theme.id, name: before.theme.name },
    checkpointOrder: [
      'Product feature one',
      'Free shipping — fully tracked',
      'Product feature two',
      'Product feature three',
    ],
    coverage,
    bambooBedding: 'unchanged and explicitly suppressed',
    productMetafields: 'unchanged',
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `non-bedding-shipping-checkpoint-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'desired-assets.json'), JSON.stringify(desiredAssets, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  for (const key of ASSET_KEYS) {
    await putAsset(account.shopDomain, accessToken, before.theme.id, key, desiredAssets[key]);
  }

  const after = await loadState(account.shopDomain, accessToken);
  verifyAssets(after.assets, desiredAssets);
  const publicVerification = await verifyPublic();
  const report = {
    result: 'updated and verified',
    checkpoint: 'Free shipping — fully tracked',
    position: 2,
    affectedActiveProducts: coverage.affectedActiveProducts,
    affectedProductsIncludingDraftAndArchived: coverage.affectedProductsIncludingDraftAndArchived,
    excludedActiveBambooBeddingProducts: coverage.excludedActiveBambooBeddingProducts,
    publicVerification,
    backupDir,
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function loadState(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query NonBeddingShippingCheckpointState {
      themes(first: 20) { nodes { id name role processing } }
      products(first: 250) {
        nodes {
          id title handle status templateSuffix
          collections(first: 20) { nodes { handle } }
          featureOne: metafield(namespace: "custom", key: "product_features_one") { value }
          featureTwo: metafield(namespace: "custom", key: "product_features_two") { value }
          featureThree: metafield(namespace: "custom", key: "product_features_three") { value }
        }
      }
    }
  `);
  assertGraphQL(result);
  const theme = result.data.themes.nodes.find((item) => item.role === 'MAIN');
  if (!theme || theme.processing) throw new Error('A ready MAIN theme was not found.');
  const assets = {};
  for (const key of ASSET_KEYS) assets[key] = await readAsset(shopDomain, accessToken, theme.id, key);
  return { theme, products: result.data.products.nodes, assets };
}

function validateBefore(state) {
  const supported = new Set(['home-living', 'eiderisofficial-pdp', 'eideris-pdp-template']);
  const activeNonBedding = state.products.filter((product) =>
    product.status === 'ACTIVE' &&
    supported.has(product.templateSuffix) &&
    !product.collections.nodes.some((item) => item.handle === 'bamboo-bedding'));
  const missingFeatures = activeNonBedding.filter((product) =>
    !product.featureOne?.value || !product.featureTwo?.value || !product.featureThree?.value);
  if (missingFeatures.length) {
    throw new Error(`Active non-bedding products missing feature metafields: ${missingFeatures.map((item) => item.handle).join(', ')}`);
  }
  if (!state.assets['sections/main-product.liquid'].includes("{% when 'checklist' %}")) {
    throw new Error('Checklist renderer was not found in main-product.liquid.');
  }
}

function buildDesiredAssets(assets) {
  const desired = { ...assets };
  desired['sections/main-product.liquid'] = addConditionalRenderer(assets['sections/main-product.liquid']);
  desired['templates/product.home-living.json'] = addShippingBlock(
    assets['templates/product.home-living.json'],
    'feature_one',
    true,
  );
  desired['templates/product.eiderisofficial-pdp.json'] = addShippingBlock(
    assets['templates/product.eiderisofficial-pdp.json'],
    'checklist_fChkxe',
    true,
  );
  desired['templates/product.eideris-pdp-template.json'] = addApparelChecklist(
    assets['templates/product.eideris-pdp-template.json'],
  );
  return desired;
}

function addConditionalRenderer(source) {
  if (source.includes('hide_non_bedding_shipping_checkpoint')) return source;
  const current = `{% when 'checklist' %}
              <ul class="eideris-checklist">
                    <li class="eideris-check-item fade-in">
                      {% if block.settings.icon %}
                        <img src="{{ block.settings.icon | image_url: width: 24 }}" alt="check icon" class="eideris-check-icon" loading="lazy">
                      {% endif %}
                      <div class="eideris-check-text">
                        {{ block.settings.text }}
                      </div>
                    </li>
              </ul>`;
  const replacement = `{% when 'checklist' %}
              {% liquid
                assign hide_non_bedding_shipping_checkpoint = false
                if block.id == '${SHIPPING_BLOCK_ID}'
                  for product_collection in product.collections
                    if product_collection.handle == 'bamboo-bedding'
                      assign hide_non_bedding_shipping_checkpoint = true
                      break
                    endif
                  endfor
                endif
              %}
              {% unless hide_non_bedding_shipping_checkpoint %}
                <ul class="eideris-checklist">
                      <li class="eideris-check-item fade-in">
                        {% if block.settings.icon %}
                          <img src="{{ block.settings.icon | image_url: width: 24 }}" alt="check icon" class="eideris-check-icon" loading="lazy">
                        {% endif %}
                        <div class="eideris-check-text">
                          {{ block.settings.text }}
                        </div>
                      </li>
                </ul>
              {% endunless %}`;
  if (!source.includes(current)) throw new Error('Exact checklist renderer changed; refusing broad theme replacement.');
  return source.replace(current, replacement);
}

function addShippingBlock(raw, firstFeatureId, requireThreeExisting) {
  const template = JSON.parse(raw);
  const main = template.sections?.main;
  if (!main?.blocks || !Array.isArray(main.block_order)) throw new Error('Malformed product template.');
  if (requireThreeExisting) {
    const checklistCount = Object.values(main.blocks).filter((block) => block.type === 'checklist' && block.settings?.text?.includes('product_features_')).length;
    if (checklistCount !== 3) throw new Error(`Expected three product-feature checklist blocks, found ${checklistCount}.`);
  }
  main.blocks[SHIPPING_BLOCK_ID] = {
    type: 'checklist',
    settings: { text: SHIPPING_TEXT, icon: CHECK_ICON },
  };
  main.block_order = main.block_order.filter((id) => id !== SHIPPING_BLOCK_ID);
  const index = main.block_order.indexOf(firstFeatureId);
  if (index < 0) throw new Error(`First feature block not found: ${firstFeatureId}`);
  main.block_order.splice(index + 1, 0, SHIPPING_BLOCK_ID);
  return JSON.stringify(template, null, 2);
}

function addApparelChecklist(raw) {
  const template = JSON.parse(raw);
  const main = template.sections?.main;
  if (!main?.blocks || !Array.isArray(main.block_order)) throw new Error('Malformed apparel product template.');
  const featureBlocks = [
    ['feature_one', 'product_features_one'],
    [SHIPPING_BLOCK_ID, null],
    ['feature_two', 'product_features_two'],
    ['feature_three', 'product_features_three'],
  ];
  for (const [id, metafieldKey] of featureBlocks) {
    main.blocks[id] = {
      type: 'checklist',
      settings: {
        text: metafieldKey ? `<p>{{ product.metafields.custom.${metafieldKey}.value }}</p>` : SHIPPING_TEXT,
        icon: CHECK_ICON,
      },
    };
  }
  const featureIds = featureBlocks.map(([id]) => id);
  main.block_order = main.block_order.filter((id) => !featureIds.includes(id));
  const priceIndex = main.block_order.indexOf('price');
  if (priceIndex < 0) throw new Error('Price block not found in apparel template.');
  main.block_order.splice(priceIndex + 1, 0, ...featureIds);
  return JSON.stringify(template, null, 2);
}

function summarizeCoverage(products) {
  const supported = new Set(['home-living', 'eiderisofficial-pdp', 'eideris-pdp-template']);
  const bamboo = (product) => product.collections.nodes.some((item) => item.handle === 'bamboo-bedding');
  const affected = products.filter((product) => supported.has(product.templateSuffix) && !bamboo(product));
  const excluded = products.filter((product) => supported.has(product.templateSuffix) && bamboo(product));
  return {
    affectedActiveProducts: affected.filter((product) => product.status === 'ACTIVE').length,
    affectedProductsIncludingDraftAndArchived: affected.length,
    excludedActiveBambooBeddingProducts: excluded.filter((product) => product.status === 'ACTIVE').length,
    byTemplate: Object.fromEntries([...supported].map((suffix) => [suffix, {
      active: affected.filter((product) => product.templateSuffix === suffix && product.status === 'ACTIVE').length,
      total: affected.filter((product) => product.templateSuffix === suffix).length,
    }])),
  };
}

function verifyAssets(actual, desired) {
  for (const key of ASSET_KEYS) {
    const isJson = key.endsWith('.json');
    const actualValue = isJson ? JSON.stringify(JSON.parse(actual[key])) : actual[key];
    const desiredValue = isJson ? JSON.stringify(JSON.parse(desired[key])) : desired[key];
    if (actualValue !== desiredValue) throw new Error(`Theme asset verification failed: ${key}`);
  }
}

async function verifyPublic() {
  const results = [];
  for (const check of PUBLIC_CHECKS) {
    let body = '';
    let response;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      response = await fetch(`https://eiderisofficial.com/products/${check.handle}?_=${Date.now()}-${attempt}`);
      body = await response.text();
      const shippingPresent = body.includes(SHIPPING_TEXT);
      const shippingMatches = check.expectedShipping === undefined || shippingPresent === check.expectedShipping;
      const ordered = !check.expected || check.expected.every((marker, index) => {
        const markerIndex = body.indexOf(marker);
        const previousIndex = index === 0 ? -1 : body.indexOf(check.expected[index - 1]);
        return markerIndex >= 0 && markerIndex > previousIndex;
      });
      if (response.ok && shippingMatches && ordered) break;
      await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
    }
    const shippingPresent = body.includes(SHIPPING_TEXT);
    const ok = response.ok &&
      (check.expectedShipping === undefined || shippingPresent === check.expectedShipping) &&
      (!check.expected || check.expected.every((marker, index) => {
        const markerIndex = body.indexOf(marker);
        const previousIndex = index === 0 ? -1 : body.indexOf(check.expected[index - 1]);
        return markerIndex >= 0 && markerIndex > previousIndex;
      }));
    results.push({ handle: check.handle, status: response.status, shippingPresent, ok });
    if (!ok) throw new Error(`Public verification failed: ${check.handle}`);
  }
  return results;
}

async function readAsset(shopDomain, accessToken, themeId, key) {
  const numericThemeId = String(themeId).split('/').pop();
  const response = await fetch(
    `https://${shopDomain}/admin/api/${API_VERSION}/themes/${numericThemeId}/assets.json?asset[key]=${encodeURIComponent(key)}`,
    { headers: { 'X-Shopify-Access-Token': accessToken } },
  );
  const json = await response.json();
  if (!response.ok || typeof json.asset?.value !== 'string') {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putAsset(shopDomain, accessToken, themeId, key, value) {
  const numericThemeId = String(themeId).split('/').pop();
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes/${numericThemeId}/assets.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await response.json();
  if (!response.ok || json.asset?.key !== key) {
    throw new Error(`Could not write ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}

function requireScopes(scope, required) {
  const granted = new Set(String(scope).split(',').map((item) => item.trim()));
  const missing = required.filter((item) => !granted.has(item));
  if (missing.length) throw new Error(`Missing required scope(s): ${missing.join(', ')}`);
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
