#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const STORE = 'eiderisofficial';
const TEMPLATE_SUFFIX = 'home-living';
const METAFIELD_NAMESPACE = 'custom';
const METAFIELD_KEY = 'home_living_packed_with_care';
const IMAGE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'images', 'eideris-packed-with-care-v2.png');
const IMAGE_FILENAME = 'eideris-packed-with-care-lifestyle.png';
const IMAGE_ALT = 'Woman carefully packing a cream home textile into an Eideris order box';

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors, action) {
  if (errors?.length) throw new Error(`${action}: ${JSON.stringify(errors)}`);
}

async function listProducts(shopDomain, accessToken) {
  const products = [];
  let after = null;
  do {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query PackedCareProducts($after: String) {
        products(first: 100, after: $after, sortKey: ID) {
          nodes {
            id title handle status templateSuffix
            metafield(namespace: "${METAFIELD_NAMESPACE}", key: "${METAFIELD_KEY}") {
              id type value
            }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `, { after });
    assertGraphQL(result);
    products.push(...result.data.products.nodes);
    after = result.data.products.pageInfo.hasNextPage ? result.data.products.pageInfo.endCursor : null;
  } while (after);
  return products.filter((product) => product.templateSuffix === TEMPLATE_SUFFIX && product.metafield?.value);
}

function parsePackedCare(product) {
  let value;
  try {
    value = JSON.parse(product.metafield.value);
  } catch (error) {
    throw new Error(`Invalid ${METAFIELD_KEY} JSON on ${product.handle}: ${error.message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Unexpected ${METAFIELD_KEY} value on ${product.handle}`);
  }
  return value;
}

async function findExistingFile(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ExistingPackedCareFile($query: String!) {
      files(first: 20, query: $query) {
        nodes {
          ... on MediaImage { id fileStatus image { url } }
        }
      }
    }
  `, { query: `filename:${IMAGE_FILENAME}` });
  assertGraphQL(result);
  return result.data.files.nodes.find((file) => file.fileStatus === 'READY' && file.image?.url) || null;
}

async function createStagedUpload(shopDomain, accessToken, bytes) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation StagePackedCareImage($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }
  `, { input: [{ filename: IMAGE_FILENAME, mimeType: 'image/png', resource: 'FILE', httpMethod: 'POST', fileSize: String(bytes.length) }] });
  assertGraphQL(result);
  assertUserErrors(result.data.stagedUploadsCreate.userErrors, 'stagedUploadsCreate');
  const target = result.data.stagedUploadsCreate.stagedTargets[0];
  if (!target) throw new Error('Shopify did not return a staged upload target');

  const form = new FormData();
  for (const parameter of target.parameters) form.append(parameter.name, parameter.value);
  form.append('file', new Blob([bytes], { type: 'image/png' }), IMAGE_FILENAME);
  const response = await fetch(target.url, { method: 'POST', body: form });
  if (!response.ok) throw new Error(`Staged upload failed: HTTP ${response.status} ${await response.text()}`);
  return target.resourceUrl;
}

async function createShopifyFile(shopDomain, accessToken, resourceUrl) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreatePackedCareFile($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { ... on MediaImage { id fileStatus image { url } } }
        userErrors { field message }
      }
    }
  `, { files: [{ alt: IMAGE_ALT, contentType: 'IMAGE', originalSource: resourceUrl }] });
  assertGraphQL(result);
  assertUserErrors(result.data.fileCreate.userErrors, 'fileCreate');
  const file = result.data.fileCreate.files[0];
  if (!file?.id) throw new Error('Shopify did not create the image file');
  return file;
}

async function waitForFile(shopDomain, accessToken, fileId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query PackedCareFile($id: ID!) {
        node(id: $id) { ... on MediaImage { id fileStatus image { url } } }
      }
    `, { id: fileId });
    assertGraphQL(result);
    const file = result.data.node;
    if (file?.fileStatus === 'READY' && file.image?.url) return file;
    if (file?.fileStatus === 'FAILED') throw new Error(`Shopify file processing failed for ${fileId}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`Timed out waiting for Shopify file ${fileId}`);
}

async function uploadImage(shopDomain, accessToken) {
  const existing = await findExistingFile(shopDomain, accessToken);
  if (existing) return existing;
  const bytes = readFileSync(IMAGE_PATH);
  const resourceUrl = await createStagedUpload(shopDomain, accessToken, bytes);
  const created = await createShopifyFile(shopDomain, accessToken, resourceUrl);
  return waitForFile(shopDomain, accessToken, created.id);
}

async function setMetafields(shopDomain, accessToken, inputs) {
  for (let index = 0; index < inputs.length; index += 25) {
    const batch = inputs.slice(index, index + 25);
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation ReplacePackedCareImages($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id ownerType namespace key type value }
          userErrors { field message code }
        }
      }
    `, { metafields: batch });
    assertGraphQL(result);
    assertUserErrors(result.data.metafieldsSet.userErrors, 'metafieldsSet');
  }
}

function backupPath() {
  const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  return path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `packed-care-image-${timestamp}`);
}

async function main() {
  const account = getAccount(STORE, 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const products = await listProducts(account.shopDomain, accessToken);
  const parsed = products.map((product) => ({ product, packedCare: parsePackedCare(product) }));
  const beforeUrls = [...new Set(parsed.map(({ packedCare }) => packedCare.image).filter(Boolean))];
  const backupDir = backupPath();
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-products.json'), `${JSON.stringify(products, null, 2)}\n`);
  writeFileSync(path.join(backupDir, 'plan.json'), `${JSON.stringify({
    apply: APPLY,
    imagePath: IMAGE_PATH,
    imageFilename: IMAGE_FILENAME,
    imageAlt: IMAGE_ALT,
    templateSuffix: TEMPLATE_SUFFIX,
    productCount: products.length,
    statuses: Object.fromEntries([...new Set(products.map((product) => product.status))].map((status) => [status, products.filter((product) => product.status === status).length])),
    beforeUrls,
  }, null, 2)}\n`);

  if (!APPLY) {
    console.log(JSON.stringify({ mode: 'dry-run', productCount: products.length, beforeUrls, backupDir, scope }, null, 2));
    return;
  }

  const shopifyFile = await uploadImage(account.shopDomain, accessToken);
  const updates = parsed.map(({ product, packedCare }) => ({
    ownerId: product.id,
    namespace: METAFIELD_NAMESPACE,
    key: METAFIELD_KEY,
    type: product.metafield.type,
    value: JSON.stringify({ ...packedCare, image: shopifyFile.image.url, image_alt: IMAGE_ALT }),
  }));
  await setMetafields(account.shopDomain, accessToken, updates);

  const afterProducts = await listProducts(account.shopDomain, accessToken);
  const failures = afterProducts.filter((product) => {
    const value = parsePackedCare(product);
    return value.image !== shopifyFile.image.url || value.image_alt !== IMAGE_ALT;
  });
  writeFileSync(path.join(backupDir, 'after-products.json'), `${JSON.stringify(afterProducts, null, 2)}\n`);
  if (afterProducts.length !== products.length || failures.length) {
    throw new Error(`Verification failed: before=${products.length}, after=${afterProducts.length}, mismatches=${failures.length}`);
  }

  console.log(JSON.stringify({
    mode: 'applied',
    productCount: products.length,
    statuses: Object.fromEntries([...new Set(products.map((product) => product.status))].map((status) => [status, products.filter((product) => product.status === status).length])),
    shopifyFileId: shopifyFile.id,
    shopifyImageUrl: shopifyFile.image.url,
    verified: afterProducts.length,
    backupDir,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
