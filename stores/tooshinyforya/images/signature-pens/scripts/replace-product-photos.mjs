// Replaces product photos in place on Too Shiny (Shopify Admin API):
// uploads each new image, moves it to the old photo's position, re-points variants that used the old photo,
// then detaches the old photo from the product. The old file stays in Shopify Files, so it can be re-attached.
//
// Usage: node replace_product_photos.mjs <plan.json> <product handle>
// plan.json: [{ handle, productId, oldMediaId, position (1-based), file (relative to plan.json), filename, variantIds: [] }]
// Example: ../uploaded-2026-11-29/replacement-plan.json
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = '/Users/adil/Development/EcommerceAI/ecommerce-skills';
const { getCredentials, getAccount } = await import(`${repoRoot}/lib/config.js`);
const { getShopifyAccessToken, shopifyGraphQL } = await import(`${repoRoot}/lib/shopify.js`);

const [planFile, handle] = process.argv.slice(2);
const steps = JSON.parse(fs.readFileSync(planFile, 'utf8'))
  .filter((s) => s.handle === handle)
  .map((s) => ({ ...s, file: path.resolve(path.dirname(planFile), s.file) }));
if (!steps.length) throw new Error(`No plan entries for ${handle}`);

const { shopDomain } = getAccount('tooshinyforya', 'shopify');
const { clientId, clientSecret } = getCredentials('shopify', 'tooshinyforya');
const { accessToken } = await getShopifyAccessToken(shopDomain, clientId, clientSecret);

async function gql(query, variables) {
  const res = await shopifyGraphQL(shopDomain, accessToken, query, variables);
  const data = res.data ?? res;
  const userErrors = Object.values(data).flatMap((v) => v?.userErrors ?? v?.mediaUserErrors ?? []);
  if (res.errors || userErrors.length) throw new Error(JSON.stringify(res.errors ?? userErrors));
  return data;
}

async function stageUpload({ file, filename }) {
  const { stagedUploadsCreate } = await gql(
    `mutation($input:[StagedUploadInput!]!){stagedUploadsCreate(input:$input){
      stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}`,
    { input: [{ resource: 'IMAGE', filename, mimeType: 'image/png', httpMethod: 'POST', fileSize: String(fs.statSync(file).size) }] },
  );
  const target = stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const { name, value } of target.parameters) form.append(name, value);
  form.append('file', new Blob([fs.readFileSync(file)], { type: 'image/png' }), filename);
  const upload = await fetch(target.url, { method: 'POST', body: form });
  if (!upload.ok) throw new Error(`Staged upload failed: ${upload.status} ${await upload.text()}`);
  return target.resourceUrl;
}

async function productMedia(productId) {
  const { product } = await gql(
    `query($id:ID!){product(id:$id){media(first:50){nodes{id status alt ... on MediaImage{image{url}}}}}}`,
    { id: productId },
  );
  return product.media.nodes;
}

async function waitUntilReady(productId, mediaId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const media = (await productMedia(productId)).find((m) => m.id === mediaId);
    if (media?.status === 'READY') return;
    if (media?.status === 'FAILED') throw new Error(`Media ${mediaId} failed processing`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Media ${mediaId} not ready after 60s`);
}

const productId = steps[0].productId;
const before = await productMedia(productId);

for (const step of steps) {
  const old = before.find((m) => m.id === step.oldMediaId);
  if (before.indexOf(old) + 1 !== step.position) throw new Error(`Media at position ${step.position} is not ${step.oldMediaId}`);

  const resourceUrl = await stageUpload(step);
  const existingIds = new Set((await productMedia(productId)).map((m) => m.id));
  await gql(
    `mutation($product:ProductUpdateInput!,$media:[CreateMediaInput!]){productUpdate(product:$product,media:$media){
      product{id} userErrors{field message}}}`,
    { product: { id: productId }, media: [{ originalSource: resourceUrl, mediaContentType: 'IMAGE', alt: old.alt ?? '' }] },
  );
  const added = (await productMedia(productId)).filter((m) => !existingIds.has(m.id));
  if (added.length !== 1) throw new Error(`Expected 1 new media, found ${added.length}`);
  const newMediaId = added[0].id;
  await waitUntilReady(productId, newMediaId);

  await gql(
    `mutation($id:ID!,$moves:[MoveInput!]!){productReorderMedia(id:$id,moves:$moves){job{id} mediaUserErrors{field message}}}`,
    { id: productId, moves: [{ id: newMediaId, newPosition: String(step.position - 1) }] },
  );

  if (step.variantIds.length) {
    await gql(
      `mutation($productId:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$productId,variants:$variants){
        productVariants{id} userErrors{field message}}}`,
      { productId, variants: step.variantIds.map((id) => ({ id, mediaId: newMediaId })) },
    );
  }

  await gql(
    `mutation($files:[FileUpdateInput!]!){fileUpdate(files:$files){files{id} userErrors{field message}}}`,
    { files: [{ id: step.oldMediaId, referencesToRemove: [productId] }] },
  );
  console.log(`${handle} photo ${step.position}: ${step.oldMediaId} -> ${newMediaId}`);
}

await new Promise((r) => setTimeout(r, 3000));
const after = await productMedia(productId);
after.forEach((m, i) => console.log(i + 1, m.id, m.status, path.basename(m.image?.url?.split('?')[0] ?? '')));
