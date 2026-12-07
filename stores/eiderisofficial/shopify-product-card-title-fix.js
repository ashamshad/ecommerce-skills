#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2025-10';
const THEME_ID = '189662101833';
const ASSET_KEY = 'snippets/card-product.liquid';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OLD_BLOCK = `    assign display_title = card_product.metafields.custom.collection_title
    if display_title == blank
      assign display_title = card_product.title
    endif`;
const NEW_BLOCK = '    assign display_title = card_product.title';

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

  await assertLiveTheme(account.shopDomain, accessToken);
  const before = await getAsset(account.shopDomain, accessToken);
  const alreadyFixed = before.includes(NEW_BLOCK) && !before.includes(OLD_BLOCK);
  if (!alreadyFixed && !before.includes(OLD_BLOCK)) {
    throw new Error('The expected product-card title block was not found; refusing an unsafe rewrite.');
  }
  const planned = alreadyFixed ? before : before.replace(OLD_BLOCK, NEW_BLOCK);
  validate(planned);

  console.log(JSON.stringify({
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    themeId: THEME_ID,
    asset: ASSET_KEY,
    alreadyFixed,
    before: 'custom.collection_title, falling back to product.title',
    after: 'product.title',
  }, null, 2));
  if (!APPLY) return;
  if (alreadyFixed) {
    const storefront = await verifyStorefront();
    console.log(JSON.stringify({ themeId: THEME_ID, asset: ASSET_KEY, alreadyFixed: true, storefront }, null, 2));
    return;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `product-card-title-fix-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'card-product.before.liquid'), before);
  writeFileSync(path.join(backupDir, 'card-product.planned.liquid'), planned);

  await putAsset(account.shopDomain, accessToken, planned);
  const after = await waitForAsset(account.shopDomain, accessToken, planned);
  if (after !== planned) throw new Error('The live theme asset did not match the planned content after upload.');
  validate(after);
  writeFileSync(path.join(backupDir, 'card-product.after.liquid'), after);

  const storefront = await verifyStorefront();
  const report = { themeId: THEME_ID, asset: ASSET_KEY, backupDir, storefront };
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function assertLiveTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ProductCardThemeCheck {
      themes(first: 20) { nodes { id name role processing } }
    }
  `);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const theme = result.data.themes.nodes.find((item) => item.id === `gid://shopify/OnlineStoreTheme/${THEME_ID}`);
  if (!theme || theme.role !== 'MAIN' || theme.processing) {
    throw new Error(`Theme ${THEME_ID} is not the ready MAIN theme.`);
  }
}

async function getAsset(shopDomain, accessToken) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(ASSET_KEY)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  if (!response.ok) throw new Error(`Asset read failed: ${response.status} ${await response.text()}`);
  return (await response.json()).asset.value;
}

async function putAsset(shopDomain, accessToken, value) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key: ASSET_KEY, value } }),
  });
  if (!response.ok) throw new Error(`Asset update failed: ${response.status} ${await response.text()}`);
}

async function waitForAsset(shopDomain, accessToken, expected) {
  let current = '';
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    current = await getAsset(shopDomain, accessToken);
    if (current === expected) return current;
    await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  return current;
}

function validate(value) {
  if (value.includes('card_product.metafields.custom.collection_title')) {
    throw new Error('The card snippet still reads custom.collection_title.');
  }
  const assignments = value.match(/assign display_title = card_product\.title/g) || [];
  if (assignments.length !== 1) throw new Error(`Expected one product-title assignment, found ${assignments.length}.`);
  for (const use of ['{{ display_title | escape }}', '<h3>{{ display_title | escape }}</h3>']) {
    if (!value.includes(use)) throw new Error(`Missing expected display_title rendering: ${use}`);
  }
}

async function verifyStorefront() {
  const response = await fetch(`https://eiderisofficial.com/collections/home-textiles?card_title_verify=${Date.now()}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Eideris product-card verification)' },
  });
  if (!response.ok) throw new Error(`Public Home Textiles verification failed: ${response.status}`);
  const html = await response.text();
  const expectations = [
    ['chunky-knit-fringed-throw', 'Chunky Knit Fringed Throw'],
    ['boucle-texture-winter-throw', 'Bouclé-Texture Winter Throw'],
    ['boucle-cushion-cover', 'Bouclé Cushion Cover – 45 × 45 cm'],
  ];
  for (const [handle, title] of expectations) {
    const links = [...html.matchAll(new RegExp(`<a[^>]+href=["'](?:https:\\/\\/eiderisofficial\\.com)?\\/products\\/${handle}["'][^>]*>([\\s\\S]*?)<\\/a>`, 'g'))];
    if (!links.some((match) => stripHtml(match[1]) === title)) {
      throw new Error(`${handle}: public card did not render the product title ${JSON.stringify(title)}.`);
    }
  }
  return { url: 'https://eiderisofficial.com/collections/home-textiles', verifiedTitles: expectations.map(([, title]) => title) };
}

function stripHtml(value) {
  return value.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
