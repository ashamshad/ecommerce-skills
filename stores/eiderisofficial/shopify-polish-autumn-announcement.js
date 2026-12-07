#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RESOURCE_ID = 'gid://shopify/OnlineStoreThemeSectionGroup/header-group?theme_id=189662101833';
const SOURCE = 'Save Up To 15% - Free Shipping';
const OLD = 'Oszczędź do 15% – Darmowa dostawa';
const NEW = 'Przytulna jesień 🍂 Darmowa dostawa';
const PRODUCT_URL = 'https://eiderisofficial.com/pl/products/zigzag-woven-table-runner?country=PL&currency=PLN';

async function readTranslation(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query PolishAnnouncementTranslation($id: ID!) {
      translatableResource(resourceId: $id) {
        resourceId
        translatableContent { key value digest }
        translations(locale: "pl") { key value market { id name } }
      }
    }
  `, { id: RESOURCE_ID });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const resource = result.data.translatableResource;
  if (resource?.resourceId !== RESOURCE_ID) throw new Error('Expected live announcement section group was not found');
  const content = resource.translatableContent.filter((item) => item.value === SOURCE);
  if (content.length !== 1 || !content[0].key.includes('announcement-bar-0.text')) {
    throw new Error(`Expected one announcement text field, found ${content.length}`);
  }
  const translations = resource.translations.filter((item) => item.key === content[0].key && !item.market);
  if (translations.length !== 1) throw new Error(`Expected one unscoped Polish translation, found ${translations.length}`);
  return { content: content[0], translation: translations[0] };
}

async function checkPage(url, expected, absent) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Storefront returned HTTP ${response.status}: ${url}`);
  const html = await response.text();
  const announcement = html.match(/<div[^>]*class="announcement-bar"[\s\S]*?<\/div>/)?.[0];
  if (!announcement) throw new Error(`Announcement bar was not found: ${url}`);
  return { expected: announcement.includes(expected), oldAbsent: !announcement.includes(absent),
    liquidErrors: /Liquid error/i.test(html) };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (apply && !scope.split(',').includes('write_translations')) throw new Error('Missing write_translations scope');
  const before = await readTranslation(account.shopDomain, accessToken);
  if (![OLD, NEW].includes(before.translation.value)) {
    throw new Error(`Unexpected current Polish announcement: ${before.translation.value}`);
  }
  const changed = before.translation.value !== NEW;
  console.log(JSON.stringify({ mode: apply ? 'APPLY' : 'DRY RUN', changed,
    previous: before.translation.value, planned: NEW }, null, 2));
  if (!apply) return;

  if (changed) {
    const backupDir = path.join(ROOT, 'backups', `polish-autumn-announcement-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(path.join(backupDir, 'before.json'), JSON.stringify(before, null, 2));
    const result = await shopifyGraphQL(account.shopDomain, accessToken, `
      mutation SetPolishAnnouncement($id: ID!, $translations: [TranslationInput!]!) {
        translationsRegister(resourceId: $id, translations: $translations) {
          userErrors { field message }
          translations { key locale value market { id name } }
        }
      }
    `, { id: RESOURCE_ID, translations: [{ key: before.content.key, locale: 'pl',
      value: NEW, translatableContentDigest: before.content.digest }] });
    if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
    const update = result.data.translationsRegister;
    if (update.userErrors?.length || update.translations?.[0]?.value !== NEW) {
      throw new Error(JSON.stringify(update));
    }
    writeFileSync(path.join(backupDir, 'after-mutation.json'), JSON.stringify(update, null, 2));
    console.log(JSON.stringify({ backupDir }));
  }

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const [stored, polish, english] = await Promise.all([
      readTranslation(account.shopDomain, accessToken),
      checkPage(PRODUCT_URL, NEW, OLD),
      checkPage('https://eiderisofficial.com/products/zigzag-woven-table-runner', SOURCE, NEW),
    ]);
    if (stored.translation.value === NEW && polish.expected && polish.oldAbsent
      && english.expected && english.oldAbsent && !polish.liquidErrors && !english.liquidErrors) {
      console.log(JSON.stringify({ verified: { polish, english } }, null, 2));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  throw new Error('Live announcement verification did not complete');
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
