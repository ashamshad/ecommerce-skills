#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const THEME_ID = '189662101833';
const ASSET = 'snippets/product-variant-picker.liquid';
const CONDITION = "if eideris_option_name == 'colour' or eideris_option_name == 'color' or eideris_option_name == 'kolor'";
const CONDITION_LINE = /^([ \t]*)if eideris_option_name == 'colour' or eideris_option_name == 'color'(?: or eideris_option_name == 'kolor')*[ \t]*$/gm;
const PRODUCT = 'zigzag-woven-table-runner';
const ROOT = path.dirname(fileURLToPath(import.meta.url));

async function checkPage(shopDomain, locale, expectedLabel) {
  const response = await fetch(`https://${shopDomain}/${locale ? `${locale}/` : ''}products/${PRODUCT}`);
  if (!response.ok) throw new Error(`${locale || 'English'} PDP returned HTTP ${response.status}`);
  const html = await response.text();
  const picker = html.match(/<variant-selects\b[\s\S]*?<\/variant-selects>/)?.[0];
  const colourFieldset = picker?.match(/<fieldset\b[^>]*>[\s\S]*?<\/fieldset>/)?.[0];
  if (!colourFieldset?.includes(expectedLabel)) throw new Error(`${locale || 'English'} colour picker was not found`);
  return {
    locale: locale || 'en',
    swatches: colourFieldset.includes('product-form__input--swatch')
      && colourFieldset.includes('swatch-input__input')
      && colourFieldset.includes('--swatch--background: url('),
  };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain, credentials.clientId, credentials.clientSecret,
  );
  if (apply && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');

  const themeResult = await shopifyGraphQL(account.shopDomain, accessToken,
    'query { themes(first: 20) { nodes { id role processing } } }');
  if (themeResult.errors?.length) throw new Error(JSON.stringify(themeResult.errors));
  const theme = themeResult.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected main theme is unavailable');

  const current = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, ASSET);
  const matches = [...current.matchAll(CONDITION_LINE)];
  if (matches.length !== 1) throw new Error(`Expected one colour condition, found ${matches.length}`);
  const planned = current.replace(CONDITION_LINE, (_, indentation) => `${indentation}${CONDITION}`);
  const beforePages = await Promise.all([
    checkPage(account.shopDomain, '', 'Colour:'),
    checkPage(account.shopDomain, 'pl', 'Kolor:'),
  ]);
  console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'DRY RUN', asset: ASSET,
    themeId: THEME_ID, changed: planned !== current, beforePages }, null, 2));
  if (!apply) return;

  if (planned !== current) {
    const backupDir = path.join(ROOT, 'backups', `polish-colour-swatches-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(path.join(backupDir, 'product-variant-picker.before.liquid'), current);
    writeFileSync(path.join(backupDir, 'product-variant-picker.planned.liquid'), planned);
    await putThemeAsset(account.shopDomain, accessToken, THEME_ID, ASSET, planned);
    console.log(JSON.stringify({ backupDir }));
  }
  let themeVerified = false;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const verified = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, ASSET);
    const verifiedMatches = [...verified.matchAll(CONDITION_LINE)];
    if (verifiedMatches.length === 1 && verifiedMatches[0][0].trim() === CONDITION) {
      themeVerified = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  if (!themeVerified) throw new Error('Theme asset does not contain the localized colour condition');
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const pages = await Promise.all([
      checkPage(account.shopDomain, '', 'Colour:'),
      checkPage(account.shopDomain, 'pl', 'Kolor:'),
    ]);
    if (pages.every((page) => page.swatches)) {
      console.log(JSON.stringify({ verified: pages }, null, 2));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
  }
  throw new Error('Public product pages did not both render image swatches');
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
