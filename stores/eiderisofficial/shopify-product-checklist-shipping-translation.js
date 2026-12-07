#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const THEME_ID = '189662101833';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SECTION = 'sections/main-product.liquid';
const EN = 'locales/en.default.json';
const PL = 'locales/pl.json';
const KEY = 'free_shipping_fully_tracked_checklist';
const ENGLISH = 'Free shipping — fully tracked';
const PREVIOUS_POLISH = 'Darmowa dostawa — przesyłka z pełnym śledzeniem';
const POLISH = 'Darmowa dostawa ze śledzeniem';
const MARKER = 'Eideris translated product checklist shipping';
const RENDER = `{% if block.settings.text == '<p>${ENGLISH}</p>' %}\n                            <p>{{ 'products.product.${KEY}' | t }}</p>\n                          {% else %}\n                            {{ block.settings.text }}\n                          {% endif %}`;

function patchSection(source) {
  if (source.includes(MARKER)) return source;
  const start = source.indexOf("{% when 'checklist' %}");
  if (start < 0) throw new Error('Product checklist renderer was not found');
  const end = source.indexOf('{% when ', start + 1);
  if (end < 0) throw new Error('Product checklist renderer boundary was not found');
  const block = source.slice(start, end);
  const target = '{{ block.settings.text }}';
  if (block.split(target).length !== 2) throw new Error('Expected one checklist text render');
  return source.slice(0, start) + block.replace(target,
    `{%- comment -%} ${MARKER} {%- endcomment -%}\n                          ${RENDER}`) + source.slice(end);
}

function patchLocale(source, translated) {
  const json = JSON.parse(source);
  if (json.products?.product?.[KEY] === translated) return source;
  if (json.products?.product?.[KEY]) {
    if (translated !== POLISH || json.products.product[KEY] !== PREVIOUS_POLISH) {
      throw new Error(`Unexpected existing translation for ${KEY}`);
    }
    const old = `"${KEY}": ${JSON.stringify(PREVIOUS_POLISH)}`;
    if (source.split(old).length !== 2) throw new Error('Expected previous Polish translation was not found');
    const planned = source.replace(old, `"${KEY}": ${JSON.stringify(POLISH)}`);
    if (JSON.parse(planned).products.product[KEY] !== POLISH) throw new Error('Locale patch validation failed');
    return planned;
  }
  const anchor = '"products": {\n    "product": {';
  if (source.split(anchor).length !== 2) throw new Error('Expected product locale object was not found');
  const planned = source.replace(anchor, `${anchor}\n      "${KEY}": ${JSON.stringify(translated)},`);
  if (JSON.parse(planned).products.product[KEY] !== translated) throw new Error('Locale patch validation failed');
  return planned;
}

async function checkPage(shopDomain, locale, expected) {
  const url = `https://${shopDomain}/${locale ? `${locale}/` : ''}products/zigzag-woven-table-runner`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${locale || 'en'} PDP returned HTTP ${response.status}`);
  const html = await response.text();
  const checklist = html.match(/<ul class="eideris-checklist">[\s\S]*?<\/ul>/g) || [];
  return { locale: locale || 'en', translated: checklist.some((item) => item.includes(`<p>${expected}</p>`)),
    untranslated: checklist.some((item) => item.includes(`<p>${ENGLISH}</p>`)),
    liquidErrors: /Liquid error/i.test(html) };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (apply && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');
  const result = await shopifyGraphQL(account.shopDomain, accessToken,
    'query { themes(first: 20) { nodes { id role processing } } }');
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const theme = result.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected main theme is unavailable');

  const keys = [SECTION, EN, PL];
  const before = Object.fromEntries(await Promise.all(keys.map(async (key) =>
    [key, await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key)])));
  const planned = {
    [SECTION]: patchSection(before[SECTION]),
    [EN]: patchLocale(before[EN], ENGLISH),
    [PL]: patchLocale(before[PL], POLISH),
  };
  const changed = keys.filter((key) => planned[key] !== before[key]);
  const beforePages = await Promise.all([
    checkPage(account.shopDomain, '', ENGLISH),
    checkPage(account.shopDomain, 'pl', POLISH),
  ]);
  console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'DRY RUN', changed, beforePages }, null, 2));
  if (!apply) return;

  if (changed.length) {
    const backupDir = path.join(ROOT, 'backups', `product-checklist-shipping-translation-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    mkdirSync(backupDir, { recursive: true });
    for (const key of changed) {
      const name = key.replaceAll('/', '__');
      writeFileSync(path.join(backupDir, `${name}.before`), before[key]);
      writeFileSync(path.join(backupDir, `${name}.planned`), planned[key]);
      await putThemeAsset(account.shopDomain, accessToken, THEME_ID, key, planned[key]);
    }
    console.log(JSON.stringify({ backupDir }));
  }
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const pages = await Promise.all([
      checkPage(account.shopDomain, '', ENGLISH),
      checkPage(account.shopDomain, 'pl', POLISH),
    ]);
    if (pages[0].translated && pages[1].translated && !pages[1].untranslated
      && pages.every((page) => !page.liquidErrors)) {
      console.log(JSON.stringify({ verified: pages }, null, 2));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
  }
  throw new Error('Product checklist translation was not visible on both storefronts');
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
