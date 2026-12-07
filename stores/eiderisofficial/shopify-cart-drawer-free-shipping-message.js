#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2025-10';
const THEME_ID = '189662101833';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DRAWER_ASSET = 'snippets/cart-drawer.liquid';
const EN_LOCALE_ASSET = 'locales/en.default.json';
const PL_LOCALE_ASSET = 'locales/pl.json';
const MARKER = 'Eideris cart free-shipping reassurance';

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  if (!scope.split(',').map((item) => item.trim()).includes('write_themes')) {
    throw new Error('Missing required write_themes scope.');
  }
  await assertMainTheme(account.shopDomain, accessToken);

  const before = Object.fromEntries(await Promise.all(
    [DRAWER_ASSET, EN_LOCALE_ASSET, PL_LOCALE_ASSET].map(async (key) => [key, await getAsset(account.shopDomain, accessToken, key)]),
  ));
  const planned = {
    [DRAWER_ASSET]: patchDrawer(before[DRAWER_ASSET]),
    [EN_LOCALE_ASSET]: patchLocale(before[EN_LOCALE_ASSET], 'Free shipping - fully tracked'),
    [PL_LOCALE_ASSET]: patchLocale(before[PL_LOCALE_ASSET], 'Darmowa dostawa - pełne śledzenie przesyłki'),
  };
  const changed = Object.keys(planned).filter((key) => planned[key] !== before[key]);
  validate(planned);
  console.log(JSON.stringify({
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    themeId: THEME_ID,
    placement: 'Immediately above the cart drawer Checkout button',
    englishMessage: 'Free shipping - fully tracked',
    changedAssets: changed,
  }, null, 2));
  if (!APPLY) return;

  const backupDir = backup(before, planned);
  for (const key of changed) await putAsset(account.shopDomain, accessToken, key, planned[key]);
  for (const key of Object.keys(planned)) await waitForAsset(account.shopDomain, accessToken, key, planned[key]);

  const storefront = await verifyStorefront();
  const report = { backupDir, changedAssets: changed, storefront };
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

function patchDrawer(value) {
  if (value.includes(MARKER)) {
    const currentSize = '    font-size: 14px;';
    const desiredSize = '    font-size: 15px;';
    if (value.includes(desiredSize)) return value;
    if (!value.includes(currentSize)) throw new Error('Existing cart reassurance font size was not recognised.');
    return value.replace(currentSize, desiredSize);
  }
  const styleAnchor = `  .drawer__inner {\n    background-color: #FDF8E8 !important;\n  }`;
  const styleReplacement = `${styleAnchor}\n\n  /* ${MARKER} */\n  .eideris-cart-shipping-message {\n    background: #f6ede4;\n    border: 1px solid rgba(80, 47, 28, 0.12);\n    border-radius: 6px;\n    color: #502f1c;\n    font-size: 14px;\n    font-weight: 600;\n    line-height: 1.3;\n    margin: 0 0 12px;\n    padding: 10px 12px;\n    text-align: center;\n    white-space: nowrap;\n  }`;
  if (!value.includes(styleAnchor)) throw new Error('Expected cart drawer style anchor was not found.');
  value = value.replace(styleAnchor, styleReplacement.replace('font-size: 14px;', 'font-size: 15px;'));

  const placementAnchor = `\n        <!-- CTAs -->\n\n        <div class="cart__ctas"`;
  const placementReplacement = `\n        <p class="eideris-cart-shipping-message">{{ 'sections.cart.free_shipping_tracked' | t }}</p>\n\n        <!-- CTAs -->\n\n        <div class="cart__ctas"`;
  if (!value.includes(placementAnchor)) throw new Error('Expected cart drawer CTA anchor was not found.');
  return value.replace(placementAnchor, placementReplacement);
}

function patchLocale(value, message) {
  if (value.includes('"free_shipping_tracked"')) return value;
  const anchor = /("checkout"\s*:\s*"[^"]*",)/;
  if (!anchor.test(value)) throw new Error('Expected locale checkout key was not found.');
  return value.replace(anchor, `$1\n      "free_shipping_tracked": ${JSON.stringify(message)},`);
}

function validate(assets) {
  const drawer = assets[DRAWER_ASSET];
  if ((drawer.match(new RegExp(MARKER, 'g')) || []).length !== 1) throw new Error('Cart reassurance marker is not unique.');
  if ((drawer.match(/class="eideris-cart-shipping-message"/g) || []).length !== 1) throw new Error('Cart reassurance markup is not unique.');
  const messageAt = drawer.indexOf('class="eideris-cart-shipping-message"');
  const checkoutAt = drawer.indexOf('id="CartDrawer-Checkout"');
  if (messageAt < 0 || checkoutAt < 0 || messageAt > checkoutAt) throw new Error('Cart reassurance is not above Checkout.');
  for (const [key, expected] of [
    [EN_LOCALE_ASSET, 'Free shipping - fully tracked'],
    [PL_LOCALE_ASSET, 'Darmowa dostawa - pełne śledzenie przesyłki'],
  ]) {
    const json = JSON.parse(assets[key]);
    if (json.sections?.cart?.free_shipping_tracked !== expected) throw new Error(`Locale verification failed: ${key}`);
  }
}

async function assertMainTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query CartMessageTheme { themes(first: 20) { nodes { id role processing } } }
  `);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const theme = result.data.themes.nodes.find((item) => item.id === `gid://shopify/OnlineStoreTheme/${THEME_ID}`);
  if (!theme || theme.role !== 'MAIN' || theme.processing) throw new Error(`Theme ${THEME_ID} is not the ready MAIN theme.`);
}

function backup(before, planned) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(ROOT, 'backups', `cart-drawer-free-shipping-${stamp}`);
  mkdirSync(directory, { recursive: true });
  for (const key of Object.keys(before)) {
    const file = key.replaceAll('/', '__');
    writeFileSync(path.join(directory, `${file}.before`), before[key]);
    writeFileSync(path.join(directory, `${file}.planned`), planned[key]);
  }
  return directory;
}

async function getAsset(shopDomain, accessToken, key) {
  const response = await fetch(
    `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`,
    { headers: { 'X-Shopify-Access-Token': accessToken } },
  );
  if (!response.ok) throw new Error(`Theme asset read failed: ${response.status} ${key}`);
  return (await response.json()).asset.value;
}

async function putAsset(shopDomain, accessToken, key, value) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  if (!response.ok) throw new Error(`Theme asset update failed: ${response.status} ${await response.text()}`);
}

async function waitForAsset(shopDomain, accessToken, key, expected) {
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    if (await getAsset(shopDomain, accessToken, key) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  throw new Error(`Theme asset verification failed: ${key}`);
}

async function verifyStorefront() {
  const [englishResponse, polishResponse] = await Promise.all([
    fetch('https://eiderisofficial.com/products/boucle-cushion-cover'),
    fetch('https://eiderisofficial.com/pl/products/boucle-cushion-cover'),
  ]);
  if (!englishResponse.ok || !polishResponse.ok) throw new Error('Public storefront verification request failed.');
  const [english, polish] = await Promise.all([englishResponse.text(), polishResponse.text()]);
  const result = {
    englishStatus: englishResponse.status,
    englishMessage: english.includes('Free shipping - fully tracked'),
    polishStatus: polishResponse.status,
    polishMessage: polish.includes('Darmowa dostawa - pełne śledzenie przesyłki'),
    liquidErrors: /Liquid error/i.test(english) || /Liquid error/i.test(polish),
  };
  if (!result.englishMessage || !result.polishMessage || result.liquidErrors) {
    throw new Error(`Public storefront verification failed: ${JSON.stringify(result)}`);
  }
  return result;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
