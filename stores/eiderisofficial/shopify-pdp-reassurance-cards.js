#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const THEME_ID = '189662101833';
const SECTION = 'sections/main-product.liquid';
const TEMPLATE = 'templates/product.home-living.json';
const MARKER = 'Eideris Home & Living reassurance cards';
const SOURCE_LABELS = ['<p>Free Shipping</p>', '<p>30-Day Returns</p>'];
const NEW_LABELS = ['<p>Free delivery</p>', '<p>30-day returns</p>'];
const POLISH_LABELS = ['<p>Darmowa dostawa</p>', '<p>30 dni na zwrot</p>'];
const URLS = [
  'https://eiderisofficial.com/products/zigzag-woven-table-runner?country=GB',
  'https://eiderisofficial.com/pl/products/zigzag-woven-table-runner?country=PL',
];

const STYLE = `/* ${MARKER} */
{% if template.suffix == 'home-living' %}
  #MainProduct-{{ section.id }} .eideris-info-list {
    gap: 12px;
  }
  #MainProduct-{{ section.id }} .eideris-info-item {
    align-items: center;
    border: 1px solid #dfcbb8;
    border-radius: 8px;
    color: #502f1c;
    gap: 10px;
    justify-content: center;
    min-height: 68px;
    min-width: 0;
    padding: 12px 14px;
  }
  #MainProduct-{{ section.id }} .eideris-info-icon {
    display: block;
    height: 30px;
    margin: 0;
    object-fit: contain;
    width: 30px;
  }
  #MainProduct-{{ section.id }} .eideris-info-text p {
    color: #502f1c;
    font-family: var(--font-body-family);
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
    text-align: center;
  }
  @media (max-width: 768px) {
    #MainProduct-{{ section.id }} .eideris-info-list {
      gap: 8px;
    }
    #MainProduct-{{ section.id }} .eideris-info-item {
      flex: 1 1 0;
      flex-direction: column;
      gap: 6px;
      min-height: 88px;
      padding: 10px 5px;
    }
    #MainProduct-{{ section.id }} .eideris-info-icon {
      height: 28px;
      width: 28px;
    }
    #MainProduct-{{ section.id }} .eideris-info-text p {
      font-size: 14px;
      line-height: 1.2;
    }
  }
{% endif %}
`;

function replaceOnce(source, before, after, label) {
  if (source.split(before).length !== 2) throw new Error(`Expected one ${label} anchor`);
  return source.replace(before, after);
}

function patchSection(source) {
  if (source.includes(MARKER)) return source;
  return replaceOnce(source, '\n</style>', `\n${STYLE}\n</style>`, 'style close');
}

function patchTemplate(source) {
  const current = JSON.parse(source).sections.main.blocks.confidence_row.settings;
  if (![SOURCE_LABELS[0], NEW_LABELS[0]].includes(current['info-text-one'])
    || ![SOURCE_LABELS[1], NEW_LABELS[1]].includes(current['info-text-two'])) {
    throw new Error('Unexpected Home & Living reassurance labels');
  }
  let result = source;
  for (let i = 0; i < SOURCE_LABELS.length; i += 1) {
    if (current[`info-text-${i === 0 ? 'one' : 'two'}`] === NEW_LABELS[i]) continue;
    const oldText = i === 0 ? 'Free Shipping' : '30-Day Returns';
    const newText = i === 0 ? 'Free delivery' : '30-day returns';
    result = replaceOnce(result, oldText, newText, `label ${i + 1}`);
  }
  const settings = JSON.parse(result).sections.main.blocks.confidence_row.settings;
  if (settings['info-text-one'] !== NEW_LABELS[0] || settings['info-text-two'] !== NEW_LABELS[1]) {
    throw new Error('Reassurance settings validation failed');
  }
  return result;
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

async function getTemplateTranslations(shopDomain, accessToken) {
  const ids = [
    `gid://shopify/OnlineStoreThemeJsonTemplate/product.home-living?theme_id=${THEME_ID}`,
  ];
  for (const id of ids) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query ReassuranceTranslations($id: ID!) {
        translatableResource(resourceId: $id) {
          resourceId
          translatableContent { key value digest }
          translations(locale: "pl") { key value market { id name } }
        }
      }
    `, { id });
    assertGraphQL(result);
    const resource = result.data.translatableResource;
    if (resource) return resource;
  }
  throw new Error('Home & Living theme template translation resource not found');
}

function relevantTranslationFields(resource, expectedLabels) {
  return expectedLabels.map((label, index) => {
    const match = resource.translatableContent.filter((item) =>
      item.key.includes(`confidence_row.info-text-${index === 0 ? 'one' : 'two'}`)
      && item.value === label);
    if (match.length !== 1) throw new Error(`Expected one translatable label ${index + 1}, found ${match.length}`);
    const existing = resource.translations.filter((item) => item.key === match[0].key && !item.market);
    if (existing.length > 1) throw new Error(`Multiple Polish translations for label ${index + 1}`);
    return { ...match[0], existing: existing[0]?.value ?? null };
  });
}

async function inspectPage(url, expectedLabels) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`PDP HTTP ${response.status}: ${url}`);
  const html = await response.text();
  const row = html.match(/<div class="eideris-info-row">[\s\S]*?<\/ul>\s*<\/div>/)?.[0] || '';
  return {
    url,
    labels: [...row.matchAll(/<div class="eideris-info-text">\s*<p>([^<]+)<\/p>/g)].map((item) => item[1]),
    expected: expectedLabels.every((label) => row.includes(label)),
    style: html.includes(MARKER),
    liquidError: /Liquid error/i.test(html),
  };
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (APPLY && (!scope.split(',').includes('write_themes') || !scope.split(',').includes('write_translations'))) {
    throw new Error('Missing theme or translation write scope');
  }
  const themes = await shopifyGraphQL(account.shopDomain, accessToken, 'query { themes(first: 20) { nodes { id role processing } } }');
  assertGraphQL(themes);
  const theme = themes.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected Eideris MAIN theme is unavailable');

  const before = Object.fromEntries(await Promise.all([SECTION, TEMPLATE].map(async (key) =>
    [key, await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key)])));
  const planned = { [SECTION]: patchSection(before[SECTION]), [TEMPLATE]: patchTemplate(before[TEMPLATE]) };
  const changed = [SECTION, TEMPLATE].filter((key) => planned[key] !== before[key]);
  const translationBefore = await getTemplateTranslations(account.shopDomain, accessToken);
  const existingFields = relevantTranslationFields(translationBefore,
    JSON.parse(before[TEMPLATE]).sections.main.blocks.confidence_row.settings['info-text-one'] === NEW_LABELS[0]
      ? NEW_LABELS : SOURCE_LABELS);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', changed,
    translationResource: translationBefore.resourceId,
    translations: existingFields.map((field, i) => ({ key: field.key, source: field.value,
      previous: field.existing, planned: POLISH_LABELS[i] })) }, null, 2));
  if (!APPLY) return;

  const backupDir = path.join(ROOT, 'backups', `pdp-reassurance-cards-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  for (const key of [SECTION, TEMPLATE]) {
    const basename = key.replaceAll('/', '__');
    writeFileSync(path.join(backupDir, `${basename}.before`), before[key]);
    writeFileSync(path.join(backupDir, `${basename}.planned`), planned[key]);
  }
  writeFileSync(path.join(backupDir, 'translations.before.json'), JSON.stringify(translationBefore, null, 2));
  for (const key of changed) await putThemeAsset(account.shopDomain, accessToken, THEME_ID, key, planned[key]);
  for (const key of changed) {
    const actual = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key);
    if (actual !== planned[key]) throw new Error(`Theme asset verification failed: ${key}`);
  }

  const translationCurrent = await getTemplateTranslations(account.shopDomain, accessToken);
  const fields = relevantTranslationFields(translationCurrent, NEW_LABELS);
  const translations = fields.map((field, index) => ({ key: field.key, locale: 'pl',
    value: POLISH_LABELS[index], translatableContentDigest: field.digest }));
  if (fields.some((field, index) => field.existing !== POLISH_LABELS[index])) {
    const result = await shopifyGraphQL(account.shopDomain, accessToken, `
      mutation SetReassuranceTranslations($id: ID!, $translations: [TranslationInput!]!) {
        translationsRegister(resourceId: $id, translations: $translations) {
          userErrors { field message }
          translations { key locale value market { id name } }
        }
      }
    `, { id: translationCurrent.resourceId, translations });
    assertGraphQL(result);
    const update = result.data.translationsRegister;
    if (update.userErrors?.length) throw new Error(JSON.stringify(update.userErrors));
    writeFileSync(path.join(backupDir, 'translations.after-mutation.json'), JSON.stringify(update, null, 2));
  }

  let pages;
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    pages = await Promise.all([
      inspectPage(URLS[0], ['Free delivery', '30-day returns']),
      inspectPage(URLS[1], ['Darmowa dostawa', '30 dni na zwrot']),
    ]);
    if (pages.every((page) => page.expected && page.style && !page.liquidError)) break;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
  writeFileSync(path.join(backupDir, 'verification.json'), JSON.stringify(pages, null, 2));
  if (!pages.every((page) => page.expected && page.style && !page.liquidError)) {
    throw new Error(`Public PDP verification failed: ${JSON.stringify(pages)}`);
  }
  console.log(JSON.stringify({ backupDir, verified: pages }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
