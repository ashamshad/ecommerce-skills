// Pure rules for swapping product photos for approved replacements. Nothing here talks to
// Shopify, so each rule can be tested on its own.
import { createHash } from 'node:crypto';

/**
 * Plans one product's swaps. Each new photo takes its old photo's place, alt text and variant
 * links. The old photo is only taken off the product, so it stays in Shopify Files.
 * @param product { id, handle, title, media: [{ id, alt }], variants: [{ id, mediaId }] }
 * @param swaps [{ mediaId, file, sha256, n }]
 */
export function planProduct(product, swaps) {
  const mediaIds = product.media.map((m) => m.id);
  const photos = swaps.map((swap) => {
    const index = mediaIds.indexOf(swap.mediaId);
    if (index === -1) throw new Error(`${product.handle}: photo ${swap.n} is no longer on the product.`);
    return {
      n: swap.n,
      oldMediaId: swap.mediaId,
      position: index + 1,
      alt: product.media[index].alt ?? '',
      file: swap.file,
      sha256: swap.sha256,
      variantIds: product.variants.filter((v) => v.mediaId === swap.mediaId).map((v) => v.id),
    };
  });
  if (new Set(photos.map((p) => p.oldMediaId)).size !== photos.length) {
    throw new Error(`${product.handle}: the same photo is replaced twice.`);
  }
  return {
    productId: product.id,
    handle: product.handle,
    title: product.title,
    before: {
      mediaIds,
      alts: Object.fromEntries(product.media.map((m) => [m.id, m.alt ?? ''])),
      variantMedia: Object.fromEntries(product.variants.map((v) => [v.id, v.mediaId ?? null])),
    },
    photos: photos.sort((a, b) => a.position - b.position),
  };
}

/** The photo order after the swaps: each new photo where its old one was. */
export function finalOrder(plan, newIds) {
  const byOld = new Map(plan.photos.map((p) => [p.oldMediaId, newIds[p.oldMediaId]]));
  return plan.before.mediaIds.map((id) => byOld.get(id) ?? id);
}

/** While swapping, each new photo sits just before its old one, so nothing moves twice. */
export function interimOrder(plan, newIds) {
  const byOld = new Map(plan.photos.map((p) => [p.oldMediaId, newIds[p.oldMediaId]]));
  return plan.before.mediaIds.flatMap((id) => (byOld.has(id) ? [byOld.get(id), id] : [id]));
}

/** What changed on the product since the plan was made. Empty means it's safe to start. */
export function changedSincePlan(plan, current) {
  const differences = [];
  const ids = current.media.map((m) => m.id);
  if (JSON.stringify(ids) !== JSON.stringify(plan.before.mediaIds)) differences.push('The photos or their order changed.');
  for (const m of current.media) {
    if (m.id in plan.before.alts && (m.alt ?? '') !== plan.before.alts[m.id]) differences.push('Some alt text changed.');
  }
  for (const v of current.variants) {
    if (plan.before.variantMedia[v.id] !== (v.mediaId ?? null)) differences.push('A variant\'s photo changed.');
  }
  return [...new Set(differences)];
}

/** Checks the product after the swaps. Empty means it matches the plan exactly. */
export function checkSwapped(plan, current, newIds) {
  const differences = [];
  const ids = current.media.map((m) => m.id);
  if (JSON.stringify(ids) !== JSON.stringify(finalOrder(plan, newIds))) differences.push('The photo order isn\'t as planned.');
  for (const photo of plan.photos) {
    const added = current.media.find((m) => m.id === newIds[photo.oldMediaId]);
    if (!added) differences.push(`The new photo ${photo.n} isn't on the product.`);
    else if ((added.alt ?? '') !== photo.alt) differences.push(`The new photo ${photo.n} has different alt text.`);
    for (const variantId of photo.variantIds) {
      const variant = current.variants.find((v) => v.id === variantId);
      if (variant?.mediaId !== newIds[photo.oldMediaId]) differences.push(`A variant isn't linked to new photo ${photo.n}.`);
    }
  }
  return differences;
}

/** A short code for one exact plan, including the files' contents. */
export function approvalCode(plan) {
  const exact = { store: plan.store, products: plan.products.map(({ productId, before, photos }) => ({ productId, before, photos })) };
  return createHash('sha256').update(JSON.stringify(exact)).digest('hex').slice(0, 12);
}

/** Shopify uploads files through Google Cloud Storage. Matches the Hub's check. */
export function isUploadAddress(address) {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return protocol === 'https:' && !port && !username && !password
    && (hostname === 'storage.googleapis.com'
      || /^shopify[a-z0-9-]*\.storage\.googleapis\.com$/.test(hostname)
      || /^([a-z0-9-]+\.)+(shopify|shopifycloud)\.com$/.test(hostname));
}
