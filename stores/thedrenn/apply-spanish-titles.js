#!/usr/bin/env node
// Apply the reviewed Spanish product title translations. Dry run by default.
// Usage: node stores/thedrenn/apply-spanish-titles.js [--apply]
import { readFile, writeFile } from 'node:fs/promises';
import { parseCsv } from '../../lib/csv.js';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const apply = process.argv.includes('--apply');
const base = new URL('./reports/spanish-title-audit/', import.meta.url);
const csvRows = parseCsv(await readFile(new URL('title-review.csv', base), 'utf8'));
const [headers, ...records] = csvRows;
const reviewed = records.map(record => Object.fromEntries(headers.map((key, i) => [key, record[i]])));
const catalog = JSON.parse(await readFile(new URL('shopify-catalog.json', base), 'utf8'));
const catalogByTitle = new Map(catalog.products.map(product => [product.title, product]));
if (reviewed.length !== 66 || new Set(reviewed.map(row => row.sourceTitle)).size !== 66) {
  throw new Error(`Expected 66 unique reviewed products, got ${reviewed.length}`);
}

const targets = reviewed.map(row => {
  const product = catalogByTitle.get(row.sourceTitle);
  if (!product || product.status !== 'ACTIVE') throw new Error(`Missing active product: ${row.sourceTitle}`);
  if (!row.proposedSpanishTitle || row.proposedSpanishTitle.length > 150) throw new Error(`Invalid title: ${row.sourceTitle}`);
  return { id: product.id, handle: product.handle, ...row };
});
const store = 'thedrenn';
const shop = getAccount(store, 'shopify').shopDomain;
const credentials = getCredentials('shopify', store);
const { accessToken, scope } = await getShopifyAccessToken(shop, credentials.clientId, credentials.clientSecret);
if (!scope.split(',').includes('write_translations')) throw new Error('Shopify app lacks write_translations');

const query = `query TranslationState($ids: [ID!]!) {
  translatableResourcesByIds(first: 100, resourceIds: $ids) {
    nodes { resourceId translatableContent { key value digest locale }
      translations(locale: "es") { key value outdated market { id name } } }
  }
}`;
const state = new Map();
for (let i = 0; i < targets.length; i += 50) {
  const result = await shopifyGraphQL(shop, accessToken, query,
    { ids: targets.slice(i, i + 50).map(item => item.id) });
  if (result.errors?.length) throw new Error(`Translation read failed: ${JSON.stringify(result.errors)}`);
  for (const item of result.data.translatableResourcesByIds.nodes) state.set(item.resourceId, item);
}

const preflight = targets.map(target => {
  const resource = state.get(target.id);
  const content = resource?.translatableContent.find(item => item.key === 'title');
  const titleTranslations = resource?.translations.filter(item => item.key === 'title') ?? [];
  const generic = titleTranslations.find(item => item.market == null);
  const overrides = titleTranslations.filter(item => item.market != null);
  const problems = [];
  if (!content?.digest) problems.push('missing title digest');
  if (content?.value !== target.sourceTitle) problems.push('English source title changed');
  if (!generic) problems.push('missing generic Spanish title');
  if (generic && ![target.currentSpanishTitle, target.proposedSpanishTitle].includes(generic.value))
    problems.push('Spanish title changed since review');
  if (overrides.length) problems.push('market-specific Spanish title override exists');
  return { id: target.id, handle: target.handle, sourceTitle: target.sourceTitle,
    currentSpanishTitle: generic?.value ?? null, proposedSpanishTitle: target.proposedSpanishTitle,
    digest: content?.digest ?? null, overrides, problems,
    alreadyApplied: generic?.value === target.proposedSpanishTitle };
});
const blockers = preflight.filter(item => item.problems.length);
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const preflightPath = new URL(`preflight-${timestamp}.json`, base);
await writeFile(preflightPath, JSON.stringify({ capturedAt: new Date().toISOString(), store, apply,
  reviewedCount: targets.length, blockers: blockers.length, products: preflight }, null, 2));
console.log(JSON.stringify({ phase: 'preflight', reviewed: targets.length, blockers: blockers.length,
  alreadyApplied: preflight.filter(item => item.alreadyApplied).length,
  preflight: preflightPath.pathname,
  blockerDetails: blockers.map(item => ({ handle: item.handle, problems: item.problems })) }));
if (blockers.length) process.exit(2);
if (!apply) process.exit(0);

const mutation = `mutation RegisterTitle($resourceId: ID!, $translations: [TranslationInput!]!) {
  translationsRegister(resourceId: $resourceId, translations: $translations) {
    userErrors { field message }
    translations { key value market { id name } }
  }
}`;
const journalPath = new URL(`apply-${timestamp}.json`, base);
const journal = { startedAt: new Date().toISOString(), preflight: preflightPath.pathname,
  results: [] };
for (const [i, item] of preflight.entries()) {
  if (item.alreadyApplied) {
    journal.results.push({ handle: item.handle, status: 'already_applied' });
  } else {
    try {
      const result = await shopifyGraphQL(shop, accessToken, mutation, {
        resourceId: item.id,
        translations: [{ locale: 'es', key: 'title', value: item.proposedSpanishTitle,
          translatableContentDigest: item.digest }],
      });
      const payload = result.data?.translationsRegister;
      const errors = [...(result.errors ?? []), ...(payload?.userErrors ?? [])];
      if (errors.length || !payload?.translations?.some(t => t.key === 'title' && t.value === item.proposedSpanishTitle && t.market == null)) {
        journal.results.push({ handle: item.handle, status: 'error', errors });
      } else {
        journal.results.push({ handle: item.handle, status: 'applied', title: item.proposedSpanishTitle });
      }
    } catch (error) {
      journal.results.push({ handle: item.handle, status: 'error', errors: [error.message] });
    }
  }
  await writeFile(journalPath, JSON.stringify({ ...journal, updatedAt: new Date().toISOString() }, null, 2));
  if ((i + 1) % 10 === 0 || i + 1 === preflight.length) console.log(JSON.stringify({ phase: 'apply', completed: i + 1,
    applied: journal.results.filter(result => result.status === 'applied').length,
    errors: journal.results.filter(result => result.status === 'error').length }));
  if (journal.results.at(-1).status === 'error') break;
}
const errors = journal.results.filter(result => result.status === 'error');
console.log(JSON.stringify({ phase: 'complete', attempted: journal.results.length,
  applied: journal.results.filter(result => result.status === 'applied').length,
  alreadyApplied: journal.results.filter(result => result.status === 'already_applied').length,
  errors: errors.length, journal: journalPath.pathname }));
if (errors.length) process.exitCode = 1;
