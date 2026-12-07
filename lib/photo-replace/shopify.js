// Shopify reads and writes for swapping product photos. Each takes a session from
// lib/product-copy/shopify.js connect().
import { isUploadAddress } from './plan.js';

export class UnknownResultError extends Error {}

async function call(session, query, variables, what) {
  let result;
  try {
    result = await session.graphql(query, variables);
  } catch (error) {
    throw new UnknownResultError(`Shopify didn't reply to ${what}: ${error.message.slice(0, 200)}`);
  }
  if (result.errors?.length) throw new UnknownResultError(`${what}: ${result.errors.map((e) => e.message).join(' ').slice(0, 300)}`);
  return result.data;
}

function rejectOn(errors, what) {
  if (errors?.length) {
    const error = new Error(`Shopify rejected ${what}: ${errors.map((e) => e.message).join(' ').slice(0, 300)}`);
    error.rejected = true;
    throw error;
  }
}

export async function readProductMedia(session, productId) {
  const data = await call(session, `query Media($id: ID!) {
    product(id: $id) {
      id handle title
      media(first: 100) { nodes { id alt status mediaContentType } }
      variants(first: 100) { nodes { id media(first: 1) { nodes { id } } } }
    }
  }`, { id: productId }, 'reading the product');
  const product = data.product;
  if (!product) throw new Error(`${productId} wasn't found.`);
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    media: product.media.nodes.map(({ id, alt, status, mediaContentType }) => ({ id, alt: alt ?? '', status, type: mediaContentType })),
    variants: product.variants.nodes.map((v) => ({ id: v.id, mediaId: v.media.nodes[0]?.id ?? null })),
  };
}

/** Sends files to Shopify's temporary storage. The product doesn't change. */
export async function stageUploads(session, files) {
  const data = await call(session, `mutation Stage($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { message } }
  }`, {
    input: files.map(({ body, filename }) => ({
      resource: 'IMAGE', httpMethod: 'POST', filename, mimeType: 'image/png', fileSize: String(body.length),
    })),
  }, 'preparing uploads');
  rejectOn(data.stagedUploadsCreate.userErrors, 'the uploads');
  const targets = data.stagedUploadsCreate.stagedTargets ?? [];
  if (targets.length !== files.length) throw new Error('Shopify didn\'t prepare every upload.');
  const sources = [];
  for (const [index, { body, filename }] of files.entries()) {
    const { url, resourceUrl, parameters } = targets[index];
    if (!url || !resourceUrl || !isUploadAddress(url)) throw new Error('Shopify returned an unexpected upload address.');
    const form = new FormData();
    for (const p of parameters) form.append(p.name, p.value);
    form.append('file', new Blob([new Uint8Array(body)], { type: 'image/png' }), filename);
    const response = await fetch(url, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`${filename} couldn't be uploaded (HTTP ${response.status}).`);
    sources.push(resourceUrl);
  }
  return sources;
}

/** Adds photos to the end of the product. Throws UnknownResultError if Shopify didn't say. */
export async function addMedia(session, productId, photos) {
  const data = await call(session, `mutation Add($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
    productUpdate(product: $product, media: $media) { userErrors { message } }
  }`, {
    product: { id: productId },
    media: photos.map(({ source, alt }) => ({ originalSource: source, alt, mediaContentType: 'IMAGE' })),
  }, 'adding the photos');
  rejectOn(data.productUpdate?.userErrors, 'the new photos');
  if (!data.productUpdate) throw new UnknownResultError('Shopify didn\'t say whether the photos were added.');
}

export async function linkVariants(session, productId, links) {
  if (links.length === 0) return;
  const data = await call(session, `mutation Link($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { message } }
  }`, { id: productId, variants: links.map(({ variantId, mediaId }) => ({ id: variantId, mediaId })) }, 'linking variants');
  rejectOn(data.productVariantsBulkUpdate.userErrors, 'the variant links');
}

export async function orderMedia(session, productId, mediaIds) {
  const data = await call(session, `mutation Order($id: ID!, $moves: [MoveInput!]!) {
    productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { message } }
  }`, { id: productId, moves: mediaIds.map((id, index) => ({ id, newPosition: String(index) })) }, 'ordering the photos');
  rejectOn(data.productReorderMedia.mediaUserErrors, 'the photo order');
}

/** Takes photos off the product. They stay in Shopify Files. */
export async function detachMedia(session, productId, mediaIds) {
  if (mediaIds.length === 0) return;
  const data = await call(session, `mutation Detach($files: [FileUpdateInput!]!) {
    fileUpdate(files: $files) { userErrors { message } }
  }`, { files: mediaIds.map((id) => ({ id, referencesToRemove: [productId] })) }, 'removing the old photos');
  rejectOn(data.fileUpdate.userErrors, 'removing the old photos');
}
