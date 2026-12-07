import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../../../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../../../../lib/shopify.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const statePath = path.join(dir, 'shopify-update-state.json');
const backupPath = path.join(dir, 'shopify-backup-2026-11-20.json');
const productId = 'gid://shopify/Product/15621766086980';
const handle = 'magnetic-levitation-silver-gold-multi-functional-office-signature-pen';
const productUrl = `https://www.tooshinyforya.com/products/${handle}`;
const images = [
  ['01-black-hero.jpg', 'Black magnetic levitation signature pen with matching orbital base on charcoal stone'],
  ['02-gold-hero.jpg', 'Gold magnetic levitation signature pen with matching orbital base on charcoal stone'],
  ['03-silver-hero.jpg', 'Silver magnetic levitation signature pen with matching orbital base on charcoal stone'],
  ['04-desk-scene.jpg', 'Black magnetic levitation signature pen on a dark walnut desk'],
  ['05-base-detail.jpg', 'Close-up of magnetic levitation pen and orbital base contact point'],
  ['06-all-finishes.jpg', 'Black, gold and silver magnetic levitation pens with matching bases'],
  ['07-measurements.jpg', 'Magnetic levitation pen dimensions: 150 mm length, 12 mm diameter, 77 mm base diameter and 45 mm base height'],
];
const alt = (file) => `TSFY premium pen 2026 | ${images.find(([name]) => name === file)[1]}`;
const expectedOrder = [0, 5, 3, 4, 6, 1, 2].map((i) => images[i][0]);
const account = getAccount('tooshinyforya', 'shopify');
const credentials = getCredentials('shopify', 'tooshinyforya');
const { accessToken } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);

async function gql(query, variables = {}) {
  const result = await shopifyGraphQL(account.shopDomain, accessToken, query, variables);
  if (result.errors?.length) throw new Error(`GraphQL: ${JSON.stringify(result.errors)}`);
  return result.data;
}
function assertNoErrors(payload) {
  if (payload.userErrors?.length) throw new Error(`Shopify mutation: ${JSON.stringify(payload.userErrors)}`);
  return payload;
}
async function product() {
  const { productByHandle: p } = await gql(`query($handle:String!){productByHandle(handle:$handle){id title handle status media(first:50){nodes{id alt mediaContentType status preview{status} ... on MediaImage{image{url width height}}}} variants(first:20){nodes{id title media(first:10){nodes{id}} image{id url}}}}}`, { handle });
  if (!p || p.id !== productId || p.status !== 'ACTIVE') throw new Error('Unexpected product or status; stopping.');
  return p;
}
async function saveState(state) { await writeFile(statePath, JSON.stringify(state, null, 2) + '\n'); }
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let state;
try { state = JSON.parse(await readFile(statePath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; state = {}; }

let p = await product();
if (!state.backupSaved) {
  const storefront = await fetch(`${productUrl}.js`).then(async (r) => r.ok ? r.json() : { httpStatus: r.status });
  if (p.media.nodes.length !== 10 || p.media.nodes.some((m) => m.alt?.startsWith('TSFY premium pen 2026 |'))) throw new Error('Gallery differs from expected 10 originals; stopping.');
  await writeFile(backupPath, JSON.stringify({ backedUpAt: new Date().toISOString(), product: p, storefront }, null, 2) + '\n');
  state.backupSaved = true;
  state.originalMediaIds = p.media.nodes.map((m) => m.id);
  await saveState(state);
  console.log('Saved original gallery and variant backup.');
}

// Use a fresh staged target for each file, then attach all seven to the product.
if (!state.added) {
  const staged = assertNoErrors((await gql(`mutation($input:[StagedUploadInput!]!){stagedUploadsCreate(input:$input){stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}`, {
    input: await Promise.all(images.map(async ([file]) => ({ resource: 'PRODUCT_IMAGE', filename: file, mimeType: 'image/jpeg', httpMethod: 'POST', fileSize: String((await stat(path.join(dir, 'final', file))).size) }))),
  })).stagedUploadsCreate).stagedTargets;
  if (staged.length !== images.length) throw new Error('Not all staged upload targets were returned.');
  for (let i = 0; i < images.length; i++) {
    const [file] = images[i], target = staged[i];
    const form = new FormData();
    for (const parameter of target.parameters) form.append(parameter.name, parameter.value);
    form.append('file', new Blob([await readFile(path.join(dir, 'final', file))], { type: 'image/jpeg' }), file);
    const uploaded = await fetch(target.url, { method: 'POST', body: form });
    if (!uploaded.ok) throw new Error(`Staged upload failed for ${file}: HTTP ${uploaded.status} ${(await uploaded.text()).slice(0, 250)}`);
    console.log(`Uploaded ${file} to Shopify staging.`);
  }
  const response = assertNoErrors((await gql(`mutation($product:ProductUpdateInput!,$media:[CreateMediaInput!]){productUpdate(product:$product,media:$media){product{id} userErrors{field message}}}`, {
    product: { id: productId }, media: images.map(([file], i) => ({ originalSource: staged[i].resourceUrl, alt: alt(file), mediaContentType: 'IMAGE' })),
  })).productUpdate);
  if (response.product?.id !== productId) throw new Error('Product update did not return expected ID.');
  state.added = true;
  await saveState(state);
  console.log('Attached seven premium images to the product.');
}

for (let attempt = 0; attempt < 30; attempt++) {
  p = await product();
  const newMedia = p.media.nodes.filter((m) => m.alt?.startsWith('TSFY premium pen 2026 |'));
  if (newMedia.length === 7 && newMedia.every((m) => m.status === 'READY')) break;
  if (attempt === 29) throw new Error(`New media still processing: ${JSON.stringify(newMedia.map((m) => [m.alt, m.status]))}`);
  await delay(2000);
}
const newIds = Object.fromEntries(images.map(([file]) => {
  const matches = p.media.nodes.filter((m) => m.alt === alt(file));
  if (matches.length !== 1) throw new Error(`Expected exactly one new media for ${file}; got ${matches.length}.`);
  return [file, matches[0].id];
}));
state.newMediaIds = newIds;
await saveState(state);

if (!state.variantsUpdated) {
  const variants = [
    ['Black', '01-black-hero.jpg'], ['Gold', '02-gold-hero.jpg'], ['Silver', '03-silver-hero.jpg'],
  ].map(([title, file]) => {
    const variant = p.variants.nodes.find((v) => v.title.toLowerCase() === title.toLowerCase());
    if (!variant) throw new Error(`Missing variant ${title}.`);
    return { id: variant.id, mediaId: newIds[file] };
  });
  const response = assertNoErrors((await gql(`mutation($productId:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$productId,variants:$variants){productVariants{id media(first:10){nodes{id}} image{id}} userErrors{field message}}}`, { productId, variants })).productVariantsBulkUpdate);
  if (response.productVariants?.length !== 3) throw new Error('Did not update all three variants.');
  state.variantsUpdated = true;
  await saveState(state);
  console.log('Assigned colour-matched hero images to the three variants.');
}

if (!state.originalsDetached) {
  const response = assertNoErrors((await gql(`mutation($files:[FileUpdateInput!]!){fileUpdate(files:$files){files{id} userErrors{field message code}}}`, {
    files: state.originalMediaIds.map((id) => ({ id, referencesToRemove: [productId] })),
  })).fileUpdate);
  if (response.files?.length !== state.originalMediaIds.length) throw new Error('Shopify did not return all original file updates.');
  state.originalsDetached = true;
  await saveState(state);
  console.log('Detached original images from the product; retained them in Shopify Files.');
}

if (!state.reorderRequested) {
  p = await product();
  const actual = p.media.nodes.map((m) => m.id);
  if (actual.some((id) => state.originalMediaIds.includes(id))) throw new Error('Original media still appears in product gallery; stopping before reorder.');
  if (actual.length !== 7) throw new Error(`Expected 7 media after detach, got ${actual.length}.`);
  const moves = expectedOrder.map((file, newPosition) => ({ id: newIds[file], newPosition: String(newPosition) }));
  const response = assertNoErrors((await gql(`mutation($id:ID!,$moves:[MoveInput!]!){productReorderMedia(id:$id,moves:$moves){job{id done} userErrors{field message}}}`, { id: productId, moves })).productReorderMedia);
  state.reorderRequested = true;
  state.reorderJobId = response.job?.id;
  await saveState(state);
  console.log('Requested premium gallery order.');
}

for (let attempt = 0; attempt < 30; attempt++) {
  p = await product();
  if (p.media.nodes.map((m) => m.id).join(',') === expectedOrder.map((file) => newIds[file]).join(',')) break;
  if (attempt === 29) throw new Error(`Gallery order did not settle: ${JSON.stringify(p.media.nodes.map((m) => m.alt))}`);
  await delay(2000);
}
const variantHero = { Black: '01-black-hero.jpg', Gold: '02-gold-hero.jpg', Silver: '03-silver-hero.jpg' };
for (const v of p.variants.nodes) {
  const file = variantHero[v.title];
  if (!file || v.media.nodes[0]?.id !== newIds[file] || !v.image?.url.includes(file)) throw new Error(`Variant ${v.title} is not mapped to expected image.`);
}
const publicProduct = await fetch(`${productUrl}.js`).then((r) => r.json());
if (publicProduct.images?.length !== 7) throw new Error(`Storefront has ${publicProduct.images?.length} images, expected 7.`);
state.verifiedAt = new Date().toISOString();
await saveState(state);
console.log(JSON.stringify({ productUrl, gallery: p.media.nodes.map((m) => m.alt), variants: p.variants.nodes.map((v) => ({ title: v.title, imageId: v.image?.id })), publicImageCount: publicProduct.images.length, verifiedAt: state.verifiedAt }, null, 2));
