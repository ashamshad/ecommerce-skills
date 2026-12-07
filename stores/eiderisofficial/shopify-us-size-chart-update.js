#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { PRODUCT_FAQS } from './product-faq-content.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2026-07';
const THEME_ID = '180457505097';
const THEME_NAME = 'Eideris Official by Aaiydh';
const PICKER_KEY = 'snippets/product-variant-picker.liquid';
const CHART_KEY = 'snippets/product-size-chart.liquid';
const TEMPLATE_SUFFIX = 'eiderisofficial-pdp';
const FAQ_NAMESPACE = 'custom';
const FAQ_KEY = 'product_faqs';

const TARGETS = {
  'bamboo-fitted-sheet': 'fitted',
  'bamboo-flat-sheet': 'flat',
  'bamboo-pillowcases-set': 'pillowcases',
  'bamboo-sheet-set': 'fitted,flat,pillowcases',
  'bamboo-duvet-cover-set': 'fitted,pillowcases',
  'bamboo-complete-duvet-cover-set': 'fitted,flat,pillowcases',
  'bamboo-mattress-topper': 'topper',
};

const FAQ_HANDLES = [
  'bamboo-fitted-sheet',
  'bamboo-sheet-set',
  'bamboo-duvet-cover-set',
  'bamboo-complete-duvet-cover-set',
];

const FAQ_BEFORE = {
  'bamboo-fitted-sheet': 'The deep-pocket fitted sheet is designed for mattresses up to 18 inches (approximately 46 cm) deep.',
  'bamboo-sheet-set': 'The deep-pocket fitted sheet is designed for mattresses up to 18 inches (approximately 46 cm) deep.',
  'bamboo-duvet-cover-set': 'The fitted sheet is designed for mattresses up to 18 inches (approximately 46 cm) deep.',
  'bamboo-complete-duvet-cover-set': 'The fitted sheet is designed for mattresses up to 18 inches (approximately 46 cm) deep.',
};

const MAPPING_BLOCK = `  {%- liquid
    assign size_chart_sections = ''
    if localization.country.iso_code == 'US'
      case product.handle
        when 'bamboo-fitted-sheet'
          assign size_chart_sections = 'fitted'
        when 'bamboo-flat-sheet'
          assign size_chart_sections = 'flat'
        when 'bamboo-pillowcases-set'
          assign size_chart_sections = 'pillowcases'
        when 'bamboo-sheet-set'
          assign size_chart_sections = 'fitted,flat,pillowcases'
        when 'bamboo-duvet-cover-set'
          assign size_chart_sections = 'fitted,pillowcases'
        when 'bamboo-complete-duvet-cover-set'
          assign size_chart_sections = 'fitted,flat,pillowcases'
        when 'bamboo-mattress-topper'
          assign size_chart_sections = 'topper'
      endcase
    endif
  -%}
`;

const OLD_BUTTON_LEGEND = '        <fieldset class="js product-form__input product-form__input--pill">\n          <legend class="form__label">{{ option.name }}</legend>\n';
const NEW_BUTTON_LEGEND = `        <fieldset class="js product-form__input product-form__input--pill">
          {%- assign normalized_option_name = option.name | downcase -%}
          {%- if size_chart_sections != blank and normalized_option_name contains 'size' -%}
            {%- assign show_size_chart = true -%}
            {%- assign size_chart_modal_id = 'SizeChart-' | append: section.id | append: '-' | append: option.position -%}
          {%- else -%}
            {%- assign show_size_chart = false -%}
          {%- endif -%}
          <legend class="form__label{% if show_size_chart %} size-chart-label-row{% endif %}">
            <span>{{ option.name }}</span>
            {%- if show_size_chart -%}
              <button
                type="button"
                class="size-chart-trigger"
                aria-haspopup="dialog"
                aria-controls="{{ size_chart_modal_id }}"
                data-size-chart-open="{{ size_chart_modal_id }}"
              >
                Size Chart
              </button>
            {%- endif -%}
          </legend>
          {%- if show_size_chart -%}
            {% render 'product-size-chart',
              modal_id: size_chart_modal_id,
              chart_sections: size_chart_sections
            %}
          {%- endif -%}
`;

const SIZE_CHART_SNIPPET = `{% comment %}
  US-only product size chart modal. The caller controls market and product scope.

  Accepts:
  - modal_id: unique dialog ID
  - chart_sections: comma-separated fitted, flat, pillowcases, or topper sections
{% endcomment %}

<dialog id="{{ modal_id }}" class="size-chart-modal" aria-labelledby="{{ modal_id }}-title">
  <div class="size-chart-modal__inner">
    <div class="size-chart-modal__header">
      <h2 id="{{ modal_id }}-title">Size Chart</h2>
      <button
        type="button"
        class="size-chart-modal__close"
        aria-label="Close size chart"
        data-size-chart-close
      >
        &times;
      </button>
    </div>

    <div class="size-chart-modal__body">
      {%- if chart_sections contains 'fitted' -%}
        <section class="size-chart-section" aria-labelledby="{{ modal_id }}-fitted">
          <h3 id="{{ modal_id }}-fitted">Fitted Sheet</h3>
          <div class="size-chart-table-wrap">
            <table class="size-chart-table">
              <thead><tr><th scope="col">Size</th><th scope="col">Inches</th><th scope="col">Centimetres</th></tr></thead>
              <tbody>
                <tr><th scope="row">Twin</th><td>39″ × 75″ × 18″</td><td>99 × 191 × 46 cm</td></tr>
                <tr><th scope="row">Full</th><td>54″ × 75″ × 18″</td><td>137 × 191 × 46 cm</td></tr>
                <tr><th scope="row">Queen</th><td>60″ × 80″ × 18″</td><td>152 × 203 × 46 cm</td></tr>
                <tr><th scope="row">King</th><td>78″ × 80″ × 18″</td><td>198 × 203 × 46 cm</td></tr>
                <tr><th scope="row">Cal King</th><td>72″ × 84″ × 18″</td><td>183 × 213 × 46 cm</td></tr>
              </tbody>
            </table>
          </div>
          <p class="size-chart-note">Fitted sheets are designed for deep-pocket mattresses up to 18″ deep and can stretch to fit mattresses up to 20″ deep.</p>
        </section>
      {%- endif -%}

      {%- if chart_sections contains 'topper' -%}
        <section class="size-chart-section" aria-labelledby="{{ modal_id }}-topper">
          <h3 id="{{ modal_id }}-topper">Mattress Topper</h3>
          <div class="size-chart-table-wrap">
            <table class="size-chart-table">
              <thead><tr><th scope="col">Size</th><th scope="col">Inches</th><th scope="col">Centimetres</th></tr></thead>
              <tbody>
                <tr><th scope="row">Twin</th><td>39″ × 75″ × 18″</td><td>99 × 191 × 46 cm</td></tr>
                <tr><th scope="row">Full</th><td>54″ × 75″ × 18″</td><td>137 × 191 × 46 cm</td></tr>
                <tr><th scope="row">Queen</th><td>60″ × 80″ × 18″</td><td>152 × 203 × 46 cm</td></tr>
                <tr><th scope="row">King</th><td>78″ × 80″ × 18″</td><td>198 × 203 × 46 cm</td></tr>
                <tr><th scope="row">Cal King</th><td>72″ × 84″ × 18″</td><td>183 × 213 × 46 cm</td></tr>
              </tbody>
            </table>
          </div>
          <p class="size-chart-note">The depth measurement indicates compatible mattress depth, not topper thickness. The topper is designed for mattresses up to 18″ deep and can stretch to fit mattresses up to 20″ deep.</p>
        </section>
      {%- endif -%}

      {%- if chart_sections contains 'flat' -%}
        <section class="size-chart-section" aria-labelledby="{{ modal_id }}-flat">
          <h3 id="{{ modal_id }}-flat">Flat Sheet</h3>
          <div class="size-chart-table-wrap">
            <table class="size-chart-table">
              <thead><tr><th scope="col">Size</th><th scope="col">Inches</th><th scope="col">Centimetres</th></tr></thead>
              <tbody>
                <tr><th scope="row">Twin</th><td>74″ × 110″</td><td>187 × 279 cm</td></tr>
                <tr><th scope="row">Full</th><td>92″ × 105″</td><td>234 × 267 cm</td></tr>
                <tr><th scope="row">Queen</th><td>96″ × 110″</td><td>243 × 279 cm</td></tr>
                <tr><th scope="row">King</th><td>110″ × 114″</td><td>279 × 289 cm</td></tr>
                <tr><th scope="row">Cal King</th><td>110″ × 114″</td><td>279 × 289 cm</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      {%- endif -%}

      {%- if chart_sections contains 'pillowcases' -%}
        <section class="size-chart-section" aria-labelledby="{{ modal_id }}-pillowcases">
          <h3 id="{{ modal_id }}-pillowcases">Pillowcases</h3>
          <div class="size-chart-table-wrap">
            <table class="size-chart-table">
              <thead><tr><th scope="col">Size</th><th scope="col">Inches</th><th scope="col">Centimetres</th></tr></thead>
              <tbody>
                <tr><th scope="row">Standard</th><td>20″ × 31″</td><td>51 × 81 cm</td></tr>
                <tr><th scope="row">King Size</th><td>20″ × 38″</td><td>51 × 96 cm</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      {%- endif -%}
    </div>
  </div>
</dialog>

<script>
  (() => {
    const dialog = document.getElementById('{{ modal_id }}');
    const openButton = document.querySelector('[data-size-chart-open="{{ modal_id }}"]');
    if (!dialog || !openButton || dialog.dataset.initialized === 'true') return;
    dialog.dataset.initialized = 'true';

    const closeDialog = () => {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    };

    openButton.addEventListener('click', () => {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
    dialog.querySelector('[data-size-chart-close]').addEventListener('click', closeDialog);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog();
    });
  })();
</script>

<style>
  .size-chart-label-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1.6rem;
    width: 100%;
  }

  .size-chart-trigger {
    appearance: none;
    border: 0;
    border-bottom: 1px solid currentColor;
    border-radius: 0;
    background: transparent;
    color: rgb(var(--color-foreground));
    cursor: pointer;
    font: inherit;
    line-height: 1.2;
    padding: 0 0 0.15rem;
  }

  .size-chart-trigger:hover,
  .size-chart-trigger:focus-visible {
    border-bottom-width: 2px;
  }

  .size-chart-trigger:focus-visible,
  .size-chart-modal__close:focus-visible {
    outline: 0.2rem solid rgba(var(--color-foreground), 0.65);
    outline-offset: 0.3rem;
  }

  .size-chart-modal {
    width: min(72rem, calc(100% - 3.2rem));
    max-height: min(85vh, 78rem);
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 0.8rem;
    background: rgb(var(--color-background));
    color: rgb(var(--color-foreground));
    box-shadow: 0 2rem 6rem rgba(0, 0, 0, 0.25);
  }

  .size-chart-modal::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  .size-chart-modal__inner {
    max-height: inherit;
    overflow-y: auto;
  }

  .size-chart-modal__header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2rem;
    padding: 2rem 2.4rem;
    border-bottom: 1px solid rgba(var(--color-foreground), 0.15);
    background: rgb(var(--color-background));
  }

  .size-chart-modal__header h2 {
    margin: 0;
    font-size: 2.4rem;
  }

  .size-chart-modal__close {
    width: 4rem;
    height: 4rem;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 3rem;
    line-height: 1;
  }

  .size-chart-modal__body {
    padding: 0.4rem 2.4rem 2.4rem;
  }

  .size-chart-section {
    padding-top: 2rem;
  }

  .size-chart-section + .size-chart-section {
    margin-top: 2rem;
    border-top: 1px solid rgba(var(--color-foreground), 0.15);
  }

  .size-chart-section h3 {
    margin: 0 0 1.2rem;
    font-size: 2rem;
  }

  .size-chart-table-wrap {
    overflow-x: auto;
  }

  .size-chart-table {
    width: 100%;
    min-width: 52rem;
    border-collapse: collapse;
    font-size: 1.5rem;
  }

  .size-chart-table th,
  .size-chart-table td {
    padding: 1rem 1.2rem;
    border-bottom: 1px solid rgba(var(--color-foreground), 0.12);
    text-align: left;
    white-space: nowrap;
  }

  .size-chart-table thead th {
    background: rgba(var(--color-foreground), 0.05);
    font-weight: 600;
  }

  .size-chart-note {
    margin: 1.2rem 0 0;
    font-size: 1.35rem;
    line-height: 1.5;
  }

  @media screen and (max-width: 749px) {
    .size-chart-modal {
      width: calc(100% - 1rem);
      max-height: calc(100vh - 1rem);
      max-height: calc(100dvh - 1rem);
      border-radius: 0.5rem;
    }

    .size-chart-modal__header {
      padding: 0.8rem 1.2rem;
    }

    .size-chart-modal__header h2 {
      font-size: 1.7rem;
    }

    .size-chart-modal__close {
      width: 2.8rem;
      height: 2.8rem;
      font-size: 2.3rem;
    }

    .size-chart-modal__body {
      padding: 0.2rem 1rem 1rem;
    }

    .size-chart-section {
      padding-top: 0.8rem;
    }

    .size-chart-section + .size-chart-section {
      margin-top: 0.8rem;
    }

    .size-chart-section h3 {
      margin-bottom: 0.5rem;
      font-size: 1.5rem;
    }

    .size-chart-table {
      width: 100%;
      min-width: 0;
      table-layout: fixed;
      font-size: 1.05rem;
      line-height: 1.15;
    }

    .size-chart-table th,
    .size-chart-table td {
      padding: 0.35rem 0.4rem;
      white-space: nowrap;
    }

    .size-chart-table th:first-child {
      width: 24%;
    }

    .size-chart-table th:nth-child(2),
    .size-chart-table th:nth-child(3) {
      width: 38%;
    }

    .size-chart-note {
      margin-top: 0.5rem;
      font-size: 1.05rem;
      line-height: 1.25;
    }
  }
</style>
`;

async function themeAsset(shopDomain, accessToken, key, required = true) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const body = await response.text();
  const json = body ? JSON.parse(body) : {};
  if (response.status === 404 && !required) return null;
  if (!response.ok || !json.asset?.value) {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putThemeAsset(shopDomain, accessToken, key, value) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await response.json();
  if (!response.ok || json.asset?.key !== key) {
    throw new Error(`Could not update ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset;
}

async function assertTheme(shopDomain, accessToken) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes.json`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const json = await response.json();
  const theme = json.themes?.find((item) => String(item.id) === THEME_ID);
  if (!response.ok || theme?.role !== 'main' || theme?.name !== THEME_NAME) {
    throw new Error(`Theme safety check failed: ${JSON.stringify(theme || json.errors || json)}`);
  }
  return theme;
}

function buildPicker(current) {
  if (current.includes("assign size_chart_sections = ''") || current.includes("render 'product-size-chart'")) {
    throw new Error('The live variant picker already contains size-chart code.');
  }
  const unlessMarker = '{%- unless product.has_only_default_variant -%}\n';
  if (!current.includes(unlessMarker)) throw new Error('Variant-picker insertion marker was not found.');
  const withMapping = current.replace(unlessMarker, `${unlessMarker}${MAPPING_BLOCK}`);
  if (!withMapping.includes(OLD_BUTTON_LEGEND)) {
    throw new Error('Expected button-picker legend markup was not found.');
  }
  const result = withMapping.replace(OLD_BUTTON_LEGEND, NEW_BUTTON_LEGEND);
  if (result === current) throw new Error('Variant picker did not change.');
  return result;
}

async function getProducts(shopDomain, accessToken) {
  const query = `
    query SizeChartProducts {
      products(first: 100) {
        nodes {
          id title handle status templateSuffix
          faq: metafield(namespace: "${FAQ_NAMESPACE}", key: "${FAQ_KEY}") { type value }
        }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, query);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const byHandle = new Map(result.data.products.nodes.map((product) => [product.handle, product]));
  for (const handle of Object.keys(TARGETS)) {
    const product = byHandle.get(handle);
    if (!product || product.status !== 'ACTIVE' || product.templateSuffix !== TEMPLATE_SUFFIX) {
      throw new Error(`Target product failed safety checks: ${handle}`);
    }
  }
  for (const handle of FAQ_HANDLES) {
    const product = byHandle.get(handle);
    const current = JSON.parse(product.faq?.value || 'null');
    const oldAnswer = FAQ_BEFORE[handle];
    const expectedAfter = PRODUCT_FAQS[handle];
    const hasBefore = current?.some((faq) => faq.answer === oldAnswer);
    const alreadyAfter = product.faq?.value === JSON.stringify(expectedAfter);
    if (!hasBefore && !alreadyAfter) {
      throw new Error(`FAQ before-state failed for ${handle}.`);
    }
  }
  return byHandle;
}

async function setFaqMetafields(shopDomain, accessToken, products) {
  const mutation = `
    mutation UpdateSizeChartFaqs($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id value }
        userErrors { field code message }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, mutation, {
    metafields: FAQ_HANDLES.map((handle) => ({
      ownerId: products.get(handle).id,
      namespace: FAQ_NAMESPACE,
      key: FAQ_KEY,
      type: 'json',
      value: JSON.stringify(PRODUCT_FAQS[handle]),
    })),
  });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const payload = result.data.metafieldsSet;
  if (payload.userErrors?.length) throw new Error(JSON.stringify(payload.userErrors));
  if (payload.metafields.length !== FAQ_HANDLES.length) {
    throw new Error(`Expected ${FAQ_HANDLES.length} FAQ updates, received ${payload.metafields.length}.`);
  }
}

function backup(picker, chart, products) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `size-chart-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'product-variant-picker.liquid'), picker);
  writeFileSync(path.join(directory, 'product-size-chart.before.txt'), chart || 'ASSET DID NOT EXIST\n');
  writeFileSync(
    path.join(directory, 'faq-before.json'),
    JSON.stringify(
      Object.fromEntries(FAQ_HANDLES.map((handle) => [handle, JSON.parse(products.get(handle).faq.value)])),
      null,
      2
    )
  );
  return directory;
}

async function main() {
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const account = getAccount('eiderisofficial', 'shopify');
  const token = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );
  const scopes = new Set(token.scope?.split(',').map((value) => value.trim()) || []);
  for (const scope of ['write_themes', 'write_products']) {
    if (APPLY && !scopes.has(scope)) throw new Error(`Missing required scope ${scope}.`);
  }

  const theme = await assertTheme(account.shopDomain, token.accessToken);
  const [picker, existingChart, products] = await Promise.all([
    themeAsset(account.shopDomain, token.accessToken, PICKER_KEY),
    themeAsset(account.shopDomain, token.accessToken, CHART_KEY, false),
    getProducts(account.shopDomain, token.accessToken),
  ]);
  const pickerIsUpdated =
    picker.includes("if localization.country.iso_code == 'US'") &&
    picker.includes("render 'product-size-chart'");
  const chartIsUpdated =
    existingChart?.includes('Size Chart') && existingChart.includes('39″ × 75″ × 18″');
  if (existingChart !== null && !chartIsUpdated) {
    throw new Error(`${CHART_KEY} exists with unexpected content.`);
  }
  const updatedPicker = pickerIsUpdated ? picker : buildPicker(picker);

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? 'apply' : 'dry-run',
        theme: { id: theme.id, name: theme.name, role: theme.role },
        marketVisibility: 'US only',
        triggerLabel: 'Size Chart',
        products: Object.entries(TARGETS).map(([handle, sections]) => ({ handle, sections })),
        themeAssets: { update: PICKER_KEY, create: CHART_KEY },
        faqUpdates: FAQ_HANDLES,
        feedFieldsChanged: [],
      },
      null,
      2
    )
  );

  if (!APPLY) {
    console.log('\nDry run only. Pass --apply to make the approved update.');
    return;
  }

  const backupDirectory = backup(picker, existingChart, products);
  await setFaqMetafields(account.shopDomain, token.accessToken, products);
  const writeResults = [];
  if (!chartIsUpdated) {
    writeResults.push(await putThemeAsset(account.shopDomain, token.accessToken, CHART_KEY, SIZE_CHART_SNIPPET));
  }
  if (!pickerIsUpdated) {
    writeResults.push(await putThemeAsset(account.shopDomain, token.accessToken, PICKER_KEY, updatedPicker));
  }

  let savedPicker = '';
  let savedChart = '';
  let savedProducts;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    [savedPicker, savedChart, savedProducts] = await Promise.all([
      themeAsset(account.shopDomain, token.accessToken, PICKER_KEY),
      themeAsset(account.shopDomain, token.accessToken, CHART_KEY),
      getProducts(account.shopDomain, token.accessToken),
    ]);
    if (
      savedPicker.includes("if localization.country.iso_code == 'US'") &&
      savedPicker.includes("render 'product-size-chart'")
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  if (!savedPicker.includes("if localization.country.iso_code == 'US'") || !savedPicker.includes("render 'product-size-chart'")) {
    throw new Error('Post-write variant-picker verification failed.');
  }
  if (!savedChart.includes('Size Chart') || !savedChart.includes('39″ × 75″ × 18″')) {
    throw new Error('Post-write size-chart snippet verification failed.');
  }
  for (const handle of FAQ_HANDLES) {
    if (savedProducts.get(handle).faq?.value !== JSON.stringify(PRODUCT_FAQS[handle])) {
      throw new Error(`Post-write FAQ verification failed for ${handle}.`);
    }
  }

  console.log(
    JSON.stringify(
      {
        status: 'complete',
        backupDirectory,
        writeResults: writeResults.map(({ key, updated_at, checksum }) => ({ key, updated_at, checksum })),
        verifiedThemeAssets: [PICKER_KEY, CHART_KEY],
        verifiedFaqs: FAQ_HANDLES.length,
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
