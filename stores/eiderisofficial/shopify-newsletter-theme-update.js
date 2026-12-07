#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const THEME_ID = '180457505097';
const BLOCK_KEY = 'blocks/aa-advacne-sign-up.liquid';
const FOOTER_KEY = 'sections/footer-group.json';

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  if (!String(scope).split(',').map((item) => item.trim()).includes('write_themes')) {
    throw new Error('Missing required Shopify scope: write_themes');
  }

  const beforeBlock = await readAsset(account.shopDomain, accessToken, BLOCK_KEY);
  const beforeFooter = await readAsset(account.shopDomain, accessToken, FOOTER_KEY);
  const afterBlock = updateBlock(beforeBlock);
  const afterFooter = updateFooter(beforeFooter);

  console.log(JSON.stringify({
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    shop: account.shopDomain,
    themeId: THEME_ID,
    assets: [BLOCK_KEY, FOOTER_KEY],
    palette: {
      background: '#f8f4ee',
      primaryBrown: '#502f1c',
      hoverBrown: '#3d2416',
      inputBackground: '#ffffff',
    },
    typography: 'Shopify theme heading and body font variables',
  }, null, 2));

  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `newsletter-theme-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-block.liquid'), beforeBlock);
  writeFileSync(path.join(backupDir, 'before-footer-group.json'), beforeFooter);
  writeFileSync(path.join(backupDir, 'planned-block.liquid'), afterBlock);
  writeFileSync(path.join(backupDir, 'planned-footer-group.json'), afterFooter);
  console.log(`Backup: ${backupDir}`);

  if (beforeBlock !== afterBlock) await putAsset(account.shopDomain, accessToken, BLOCK_KEY, afterBlock);
  if (beforeFooter !== afterFooter) await putAsset(account.shopDomain, accessToken, FOOTER_KEY, afterFooter);

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const verifiedBlock = await readAsset(account.shopDomain, accessToken, BLOCK_KEY);
    const verifiedFooter = await readAsset(account.shopDomain, accessToken, FOOTER_KEY);
    if (verifiedBlock === afterBlock && equivalentJson(verifiedFooter, afterFooter)) {
      console.log('Verified: newsletter palette and typography are live.');
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Shopify did not return the updated newsletter assets during verification.');
}

function updateBlock(source) {
  let result = source;
  result = replaceOnce(result,
    `  .aa-advanced-signup__container-{{ aa_gen_id }} {\n    background: {{ block.settings.background_color }};`,
    `  .aa-advanced-signup__container-{{ aa_gen_id }} {\n    background: {{ block.settings.background_color }};\n    color: {{ block.settings.text_color }};\n    font-family: var(--font-body-family);\n    font-style: var(--font-body-style);\n    font-weight: var(--font-body-weight);`,
  );
  result = replaceOnce(result,
    `  .aa-advanced-signup__heading-{{ aa_gen_id }} {\n    color: {{ block.settings.heading_color }};\n    font-size: {{ block.settings.heading_size }}px;`,
    `  .aa-advanced-signup__heading-{{ aa_gen_id }} {\n    color: {{ block.settings.heading_color }};\n    font-family: var(--font-heading-family);\n    font-size: {{ block.settings.heading_size }}px;\n    font-style: var(--font-heading-style);\n    font-weight: 600;\n    letter-spacing: -0.01em;`,
  );
  result = replaceOnce(result,
    `  .aa-advanced-signup__subheading-{{ aa_gen_id }} {\n    color: {{ block.settings.text_color }};`,
    `  .aa-advanced-signup__subheading-{{ aa_gen_id }} {\n    color: {{ block.settings.text_color }};\n    font-family: var(--font-body-family);`,
  );
  result = replaceOnce(result,
    `    font-size: {{ block.settings.input_font_size }}px;\n    box-sizing: border-box;`,
    `    font-family: var(--font-body-family);\n    font-size: {{ block.settings.input_font_size }}px;\n    box-sizing: border-box;`,
  );
  result = replaceOnce(result,
    `    font-size: {{ block.settings.button_font_size }}px;\n    font-weight: 600;`,
    `    font-family: var(--font-body-family);\n    font-size: {{ block.settings.button_font_size }}px;\n    font-weight: 600;`,
  );
  return result;
}

function updateFooter(source) {
  const footer = JSON.parse(source);
  const wrapper = footer.sections?.['1784915253a810846f'];
  const block = wrapper?.blocks?.aa_advacne_sign_up_HtqLEK;
  if (block?.type !== 'aa-advacne-sign-up') throw new Error('Newsletter block structure changed; refusing to edit.');
  Object.assign(block.settings, {
    background_color: '#f8f4ee',
    heading_color: '#502f1c',
    text_color: '#502f1c',
    icon_color: '#502f1c',
    link_color: '#502f1c',
    input_background: '#ffffff',
    input_text_color: '#502f1c',
    input_placeholder_color: '#7d6658',
    input_border_color: '#9b7658',
    input_focus_color: '#502f1c',
    button_background: '#502f1c',
    button_hover_background: '#3d2416',
    button_text_color: '#ffffff',
  });
  return JSON.stringify(footer, null, 2);
}

function replaceOnce(source, search, replacement) {
  const count = source.split(search).length - 1;
  if (count === 0 && source.includes(replacement)) return source;
  if (count !== 1) throw new Error(`Expected one newsletter CSS match, found ${count}.`);
  return source.replace(search, replacement);
}

function equivalentJson(a, b) {
  return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
}

async function readAsset(shopDomain, accessToken, key) {
  return readThemeAsset(shopDomain, accessToken, THEME_ID, key);
}

async function putAsset(shopDomain, accessToken, key, value) {
  return putThemeAsset(shopDomain, accessToken, THEME_ID, key, value);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
