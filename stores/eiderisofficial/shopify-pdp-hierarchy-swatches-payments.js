#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const THEME_ID = '189662101833';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SECTION = 'sections/main-product.liquid';
const HOME_LIVING = 'templates/product.home-living.json';
const PAYMENT_SNIPPET = 'snippets/eideris-pdp-payment-methods.liquid';
const STYLE_MARKER = 'Eideris PDP visual hierarchy and square image swatches';
const PAYMENT_MARKER = 'Eideris enabled payment methods below ATC';
const PREVIOUS_POLISH_PAYMENT_ORDER = 'visa,master,american_express,maestro,discover,jcb,unionpay,apple_pay,google_pay,paypal,klarna,shopify_pay,blik,przelewy24';
const POLISH_PAYMENT_ORDER = 'blik,przelewy24,visa,master,american_express,maestro,discover,jcb,unionpay,apple_pay,google_pay,paypal,klarna,shopify_pay';

const PAYMENT_LIQUID = `{%- liquid
  assign eideris_payment_types = 'visa,master,american_express,maestro,discover,jcb,unionpay,apple_pay,google_pay,paypal,klarna,shopify_pay' | split: ','
  if localization.country.iso_code == 'PL'
    assign eideris_payment_types = '${POLISH_PAYMENT_ORDER}' | split: ','
  endif
-%}
<div class="eideris-pdp-payments" role="group" aria-label="{% if localization.language.iso_code == 'pl' %}Metody płatności{% else %}Payment methods{% endif %}">
  <ul class="eideris-pdp-payments__list" role="list">
    {%- for payment_type in eideris_payment_types -%}
      {%- if shop.enabled_payment_types contains payment_type -%}
        <li class="eideris-pdp-payments__item">{{ payment_type | payment_type_svg_tag: class: 'eideris-pdp-payments__icon' }}</li>
      {%- endif -%}
    {%- endfor -%}
  </ul>
</div>
`;

const STYLE = `    /* ${STYLE_MARKER} */
    #MainProduct-{{ section.id }} .product__info-container .product__title {
      margin-bottom: 0.8rem;
    }

    #MainProduct-{{ section.id }} .product__info-container .product__title h1 {
      color: #502f1c;
      font-size: clamp(2.8rem, 2.7vw, 3.6rem);
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.18;
    }

    #price-{{ section.id }} {
      background: #f8f4ef;
      border-radius: 0.6rem;
      display: inline-block;
      margin: 0.4rem 0 1rem;
      max-width: 100%;
      padding: 0.7rem 1.2rem;
    }

    #price-{{ section.id }} .price--large {
      color: #502f1c;
      font-family: var(--font-body-family);
      font-size: 2.2rem;
      font-weight: 700;
      letter-spacing: 0;
      line-height: 1.25;
    }

    #price-{{ section.id }} .price--on-sale .price-item--regular {
      color: rgba(80, 47, 28, 0.66);
      font-size: 1.5rem;
      font-weight: 400;
    }

    #MainProduct-{{ section.id }} .eideris-pdp-payments {
      margin: 1.2rem 0 1.8rem;
    }

    #MainProduct-{{ section.id }} .eideris-pdp-payments__list {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 0.8rem;
      justify-content: center;
      list-style: none;
      margin: 0;
      padding: 0;
    }

    #MainProduct-{{ section.id }} .eideris-pdp-payments__item,
    #MainProduct-{{ section.id }} .eideris-pdp-payments__icon {
      display: block;
      height: 2.4rem;
      width: 3.8rem;
    }

    {% if template.suffix == 'home-living' %}
      #MainProduct-{{ section.id }} .product-form__input--swatch .swatch-input__input + .swatch-input__label {
        --swatch-input--size: 5.6rem;
        margin: 0.8rem 1rem 0.5rem 0;
      }
    {% endif %}

`;

function replaceOnce(source, before, after, label) {
  if (source.split(before).length !== 2) throw new Error(`Expected one ${label} anchor`);
  return source.replace(before, after);
}

function patchSection(source) {
  let result = source;
  if (!result.includes(STYLE_MARKER)) {
    result = replaceOnce(result, '    /* === MOBILE: Keep full-width edge-to-edge view === */',
      `${STYLE}    /* === MOBILE: Keep full-width edge-to-edge view === */`, 'PDP style');
  }
  const brokenMobileRule = `      /* Mobile: slightly smaller product title and tighter line-height */
      .product__title,
      .product__title h1 {
        font-size: px;       /* adjust up/down if needed */
        line-height: 1.15;
        margin-bottom: 0.5rem;
      }`;
  const fixedMobileRule = `      /* Keep long product names readable on mobile. */
      #MainProduct-{{ section.id }} .product__info-container .product__title h1 {
        font-size: 2.8rem;
        line-height: 1.18;
      }`;
  if (result.includes(brokenMobileRule)) result = replaceOnce(result, brokenMobileRule, fixedMobileRule, 'mobile title');
  else if (!result.includes(fixedMobileRule)) throw new Error('Unknown mobile title rule');

  if (!result.includes(PAYMENT_MARKER)) {
    result = replaceOnce(result, `                </div>
              {%- when 'rating' -%}`,
      `                </div>
                {%- comment -%} ${PAYMENT_MARKER} {%- endcomment -%}
                {% render 'eideris-pdp-payment-methods' %}
              {%- when 'rating' -%}`, 'payment placement');
  }
  return result;
}

function patchTemplate(source) {
  const json = JSON.parse(source);
  const picker = json.sections?.main?.blocks?.variant_picker;
  if (picker?.settings?.swatch_shape === 'square') return source;
  if (picker?.settings?.swatch_shape !== 'circle') throw new Error('Unexpected Home & Living swatch shape');
  const result = replaceOnce(source, '"swatch_shape": "circle"', '"swatch_shape": "square"', 'Home & Living swatch setting');
  if (JSON.parse(result).sections.main.blocks.variant_picker.settings.swatch_shape !== 'square') throw new Error('Invalid swatch template');
  return result;
}

function patchPaymentSnippet(source) {
  if (source === null || source === PAYMENT_LIQUID) return PAYMENT_LIQUID;
  const previous = PAYMENT_LIQUID.replace(POLISH_PAYMENT_ORDER, PREVIOUS_POLISH_PAYMENT_ORDER);
  if (source !== previous) throw new Error('Existing payment snippet differs from the known Eideris version');
  return PAYMENT_LIQUID;
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

async function checkPage(url, expectedCurrency) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`PDP HTTP ${response.status}: ${url}`);
  const html = await response.text();
  const row = html.match(/<div class="eideris-pdp-payments"[\s\S]*?<\/ul>\s*<\/div>/)?.[0] || '';
  const icons = [...row.matchAll(/aria-labelledby="pi-([^"]+)"/g)].map((match) => match[1]);
  return {
    url,
    paymentRow: Boolean(row),
    paymentIcons: icons,
    squareSwatches: /swatch-input__label--square/.test(html),
    titleStyle: html.includes(STYLE_MARKER),
    currency: html.match(/"currency":"([A-Z]{3})"/)?.[1],
    expectedCurrency,
    liquidError: /Liquid error/i.test(html),
  };
}

function pagesVerified(pages) {
  return pages.every((page) => page.paymentRow && page.paymentIcons.length >= 6 && page.titleStyle && !page.liquidError)
    && pages.slice(0, 2).every((page) => page.squareSwatches)
    && pages[1].paymentIcons[0] === 'blik'
    && pages[1].paymentIcons[1] === 'przelewy24'
    && !pages[0].paymentIcons.includes('blik');
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (APPLY && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');
  const themes = await shopifyGraphQL(account.shopDomain, accessToken, 'query { themes(first: 20) { nodes { id role processing } } }');
  assertGraphQL(themes);
  const theme = themes.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected Eideris MAIN theme is unavailable');

  const keys = [SECTION, HOME_LIVING, PAYMENT_SNIPPET];
  const before = Object.fromEntries(await Promise.all(keys.map(async (key) =>
    [key, await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key, key === PAYMENT_SNIPPET)])));
  const planned = {
    [SECTION]: patchSection(before[SECTION]),
    [HOME_LIVING]: patchTemplate(before[HOME_LIVING]),
    [PAYMENT_SNIPPET]: patchPaymentSnippet(before[PAYMENT_SNIPPET]),
  };
  const changed = keys.filter((key) => planned[key] !== before[key]);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', changed }, null, 2));
  if (!APPLY || !changed.length) return;

  const backupDir = path.join(ROOT, 'backups', `pdp-hierarchy-swatches-payments-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  for (const key of changed) {
    const basename = key.replaceAll('/', '__');
    if (before[key] !== null) writeFileSync(path.join(backupDir, `${basename}.before`), before[key]);
    writeFileSync(path.join(backupDir, `${basename}.planned`), planned[key]);
  }
  writeFileSync(path.join(backupDir, 'change-list.json'), JSON.stringify({ themeId: THEME_ID, changed }, null, 2));
  for (const key of [PAYMENT_SNIPPET, SECTION, HOME_LIVING]) {
    if (changed.includes(key)) await putThemeAsset(account.shopDomain, accessToken, THEME_ID, key, planned[key]);
  }
  for (const key of changed) {
    let verified = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const actual = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key);
      if (actual === planned[key]) { verified = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
    if (!verified) throw new Error(`Theme asset verification failed: ${key}`);
  }
  let pages;
  for (let attempt = 1; attempt <= 8; attempt++) {
    pages = await Promise.all([
      checkPage('https://eiderisofficial.com/products/zigzag-woven-table-runner?country=GB', 'GBP'),
      checkPage('https://eiderisofficial.com/pl/products/zigzag-woven-table-runner?country=PL', 'PLN'),
      checkPage('https://eiderisofficial.com/products/bamboo-sheet-set?country=GB', 'GBP'),
    ]);
    if (pagesVerified(pages)) break;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
  writeFileSync(path.join(backupDir, 'verification.json'), JSON.stringify(pages, null, 2));
  if (!pagesVerified(pages)) throw new Error('Public PDP verification failed');
  console.log(JSON.stringify({ backupDir, verified: pages }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
