#!/usr/bin/env node
// Auditable Drenn Shopify category-metafield repair. Dry run unless --apply.
import { readFile, writeFile } from 'node:fs/promises';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const reportDir = new URL('./reports/gender-age-audit/', import.meta.url);
const before = JSON.parse(await readFile(new URL('before.json', reportDir), 'utf8'));
const products = before.products;
const id = n => `gid://shopify/Product/${n}`;
const genderRefs = {
  male: 'gid://shopify/Metaobject/446954701137',
  female: 'gid://shopify/Metaobject/446954668369',
  unisex: 'gid://shopify/Metaobject/446954635601',
};
const adultRef = 'gid://shopify/Metaobject/519164723537';

// Decision order: explicit product copy/title, then product pictures; existing
// audience tags corroborate a decision where the public description is neutral.
const decisions = new Map(Object.entries({
  [id('11018332471633')]: ['male', 'Men audience tags and male-styled model image; description neutral'],
  [id('11018332864849')]: ['male', 'Men audience tags and male-styled model image; description neutral'],
  [id('11018332995921')]: ['male', 'Men audience tags and male-styled model image; description neutral'],
  [id('11125547237713')]: ['unisex', 'Description addresses all wearers; product-only images have no exclusive audience cue'],
  [id('11126863626577')]: ['unisex', 'Description addresses style-conscious adults; product-only images have no exclusive audience cue'],
  [id('11127014195537')]: ['female', 'Women fashion tag and women-styled model image; description says anyone'],
  [id('11127066558801')]: ['unisex', 'Gender-neutral description; single styled model does not establish exclusive fit'],
  [id('11127245078865')]: ['female', 'Existing Her audience tag; description and product-only images are neutral'],
  [id('11127611195729')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11127649403217')]: ['male', 'Description explicitly says men’s jacket'],
  [id('11158641606993')]: ['male', 'Product title explicitly says Men’s'],
  [id('11165444604241')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11173446418769')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11173557993809')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11173876236625')]: ['male', 'Existing MEN audience tag; description and product-only images neutral'],
  [id('11198489887057')]: ['male', 'Product title explicitly says Men’s'],
  [id('11198536745297')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11198585438545')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11198722310481')]: ['unisex', 'Gender-neutral description and product-only images'],
  [id('11200952172881')]: ['unisex', 'Adjustable cap with gender-neutral description and product-only images'],
  [id('11211441373521')]: ['female', 'Description explicitly suggests women’s looks'],
  [id('11215251800401')]: ['male', 'Product title explicitly says Men’s'],
  [id('11215311339857')]: ['female', 'Product title explicitly says Women’s'],
  [id('11231433556305')]: ['unisex', 'Description explicitly says made for men and women'],
  [id('11010042102097')]: ['unisex', 'Product title explicitly says Unisex; existing Shopify selection was Male'],
  [id('11165888840017')]: ['unisex', 'Neutral description and both MEN/Women tags; replace three selections with one Unisex value'],
  [id('11167599591761')]: ['unisex', 'Neutral description and both MEN/Women tags; replace three selections with one Unisex value'],
  [id('11205602148689')]: ['male', 'Product title explicitly says Men; replace Male + Unisex selections with one Male value'],
  [id('11264956694865')]: ['male', 'Product title and description explicitly say Men’s'],
}));

const missingGender = products.filter(p => !p.gender);
const unmapped = missingGender.filter(p => !decisions.has(p.id));
if (unmapped.length) throw new Error(`Missing decisions: ${unmapped.map(p => p.id).join(', ')}`);
const productMap = new Map(products.map(p => [p.id, p]));
for (const productId of decisions.keys()) if (!productMap.has(productId)) throw new Error(`Unknown product: ${productId}`);

const plan = [];
for (const p of products) {
  const currentGender = p.gender?.references?.nodes?.map(n => n.handle) ?? [];
  const currentAge = p.age?.references?.nodes?.map(n => n.handle) ?? [];
  const genderDecision = decisions.get(p.id);
  if (genderDecision && (currentGender.length !== 1 || currentGender[0] !== genderDecision[0])) {
    plan.push({ productId: p.id, title: p.title, handle: p.handle, field: 'gender',
      before: currentGender, after: genderDecision[0], evidence: genderDecision[1],
      compareDigest: p.gender?.compareDigest ?? null,
      input: { ownerId: p.id, namespace: 'shopify', key: 'target-gender',
        type: 'list.metaobject_reference', value: JSON.stringify([genderRefs[genderDecision[0]]]),
        compareDigest: p.gender?.compareDigest ?? null } });
  }
  if (!p.age) {
    plan.push({ productId: p.id, title: p.title, handle: p.handle, field: 'age_group',
      before: currentAge, after: 'adults', evidence: 'Store owner confirmed all products are adults; no kids products',
      compareDigest: null,
      input: { ownerId: p.id, namespace: 'shopify', key: 'age-group',
        type: 'list.metaobject_reference', value: JSON.stringify([adultRef]), compareDigest: null } });
  }
}
const printable = plan.map(({ input, compareDigest, ...row }) => row);
await writeFile(new URL('plan.json', reportDir), JSON.stringify({ capturedAt: before.capturedAt,
  genderChanges: plan.filter(x => x.field === 'gender').length,
  ageChanges: plan.filter(x => x.field === 'age_group').length,
  changes: printable }, null, 2));
const csv = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
const columns = ['productId', 'title', 'handle', 'field', 'before', 'after', 'evidence'];
await writeFile(new URL('plan.csv', reportDir), [columns.join(','), ...printable.map(row =>
  columns.map(key => csv(Array.isArray(row[key]) ? row[key].join('|') : row[key])).join(','))].join('\n') + '\n');

const apply = process.argv.includes('--apply');
const pilotArg = process.argv.find(arg => arg.startsWith('--pilot='));
const pilot = pilotArg?.slice('--pilot='.length);
const excludeArg = process.argv.find(arg => arg.startsWith('--exclude='));
const exclude = excludeArg?.slice('--exclude='.length);
const changes = plan.filter(row => (!pilot || row.productId.endsWith(`/${pilot}`)) &&
  (!exclude || !row.productId.endsWith(`/${exclude}`)));
const startArg = process.argv.find(arg => arg.startsWith('--start='));
const start = startArg ? Number(startArg.slice('--start='.length)) : 0;
if (!Number.isInteger(start) || start < 0 || start > changes.length) throw new Error('Invalid --start');
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', pilot: pilot ?? null, exclude: exclude ?? null,
  start,
  products: new Set(changes.map(x => x.productId)).size,
  genderChanges: changes.filter(x => x.field === 'gender').length,
  ageChanges: changes.filter(x => x.field === 'age_group').length,
  plan: new URL('plan.csv', reportDir).pathname }, null, 2));
if (!apply) process.exit(0);

const shop = getAccount('thedrenn', 'shopify').shopDomain;
const credentials = getCredentials('shopify', 'thedrenn');
const { accessToken } = await getShopifyAccessToken(shop, credentials.clientId, credentials.clientSecret);
const mutation = `mutation SetMetafields($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { owner { ... on Product { id } } namespace key value }
    userErrors { field message code }
  }
}`;
const results = [];
for (let offset = start; offset < changes.length; offset += 20) {
  const batch = changes.slice(offset, offset + 20);
  const response = await shopifyGraphQL(shop, accessToken, mutation,
    { metafields: batch.map(row => row.input) });
  const errors = [...(response.errors ?? []), ...(response.data?.metafieldsSet?.userErrors ?? [])];
  results.push({ offset, count: batch.length, errors, updated: response.data?.metafieldsSet?.metafields?.length ?? 0 });
  if (errors.length || results.at(-1).updated !== batch.length) {
    for (let i = 0; i < batch.length; i++) {
      const single = await shopifyGraphQL(shop, accessToken, mutation,
        { metafields: [batch[i].input] });
      const singleErrors = [...(single.errors ?? []), ...(single.data?.metafieldsSet?.userErrors ?? [])];
      results.push({ offset: offset + i, productId: batch[i].productId, field: batch[i].field,
        count: 1, errors: singleErrors, updated: single.data?.metafieldsSet?.metafields?.length ?? 0 });
    }
  }
}
await writeFile(new URL(pilot ? `apply-pilot-${pilot}.json` : start ? `apply-from-${start}.json` : 'apply.json', reportDir),
  JSON.stringify({ appliedAt: new Date().toISOString(), results }, null, 2));
console.log(JSON.stringify({ results }, null, 2));
if (results.some(x => x.count === 1 && (x.errors.length || x.updated !== 1))) process.exitCode = 1;
