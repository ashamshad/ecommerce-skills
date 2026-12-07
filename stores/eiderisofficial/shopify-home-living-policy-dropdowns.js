#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const THEME_ID = '189662101833';
const KEY = 'templates/product.home-living.json';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MARKER = 'Eideris Home & Living policy dropdowns 2026-10-15';

const OLD_DETAILS = `  {% if product_details != blank %}
    {% for item in product_details %}
      <details class="eideris-product-panel">
        <summary><span>{{ item.title | escape }}</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
        <div class="eideris-panel-content rte"><p>{{ item.text | escape }}</p></div>
      </details>
    {% endfor %}
  {% endif %}`;

const NEW_DETAILS = `  {% if product_details != blank %}
    {% for item in product_details %}
      {% unless item.title == 'Shipping & returns' or item.title == 'Shipping and returns' %}
        <details class="eideris-product-panel">
          <summary><span>{{ item.title | escape }}</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
          <div class="eideris-panel-content rte"><p>{{ item.text | escape }}</p></div>
        </details>
      {% endunless %}
    {% endfor %}
  {% endif %}
  {% comment %} ${MARKER} {% endcomment %}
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
      <p>Changed your mind? Request a return within 30 days of delivery. Items returned because you have changed your mind must be unused, unwashed and complete; return postage is your responsibility.</p>
      <p>To start a return, email <a href="mailto:info@eiderisofficial.com">info@eiderisofficial.com</a> with your order number. We will send you the return instructions and address. If your item is damaged, incorrect or develops a manufacturing fault, contact us so we can put it right under our Product Guarantee and your applicable consumer rights.</p>
    </div>
  </details>`;

function patchTemplate(value) {
  const template = JSON.parse(value);
  const block = template.sections?.main?.blocks?.description_panels;
  if (block?.type !== 'custom_liquid' || typeof block.settings?.custom_liquid !== 'string') {
    throw new Error('Home & Living description panel block was not found');
  }
  const current = block.settings.custom_liquid;
  if (current.includes(MARKER)) {
    if (!current.includes(NEW_DETAILS)) throw new Error('Existing policy dropdown marker has unexpected content');
    return value;
  }
  if (!current.includes(OLD_DETAILS)) throw new Error('Expected current dropdown loop was not found');
  block.settings.custom_liquid = current.replace(OLD_DETAILS, NEW_DETAILS);
  return JSON.stringify(template, null, 2);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (APPLY && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');
  const result = await shopifyGraphQL(account.shopDomain, accessToken,
    'query { themes(first: 20) { nodes { id role processing } } }');
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const theme = result.data?.themes?.nodes?.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected active Eideris theme is unavailable');

  const before = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY);
  const planned = patchTemplate(before);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', themeId: THEME_ID,
    key: KEY, changed: before !== planned, marker: MARKER }, null, 2));
  if (!APPLY || before === planned) return;

  const backupDir = path.join(ROOT, 'backups', `home-living-policy-dropdowns-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'product.home-living.before.json'), before);
  writeFileSync(path.join(backupDir, 'product.home-living.planned.json'), planned);
  await putThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY, planned);
  const actual = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY);
  if (JSON.stringify(JSON.parse(actual)) !== JSON.stringify(JSON.parse(planned))) {
    throw new Error('Live theme template differs from planned template');
  }
  console.log(JSON.stringify({ verified: true, backupDir }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
