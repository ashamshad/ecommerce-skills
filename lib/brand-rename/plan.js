// Plans replacing one brand name with another in a store's products: titles, web addresses,
// descriptions, search titles and descriptions, and photo alt text. Pure, so it can be tested.
import { createHash } from 'node:crypto';

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces the whole word `find`, in any case, with `replace` as given. */
export function replaceWord(text, find, replace) {
  if (typeof text !== 'string') return text;
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(find)}(?![\\p{L}\\p{N}])`, 'giu'), replace);
}

/** A web address uses the lower-case name, and only changes inside whole handle words. */
export function replaceInHandle(handle, find, replace) {
  const from = find.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const to = replace.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return handle.split('-').join(' ').replace(new RegExp(`\\b${escapeRegExp(from)}\\b`, 'g'), to).split(' ').join('-');
}

/** The changes for one product, or null if it doesn't mention the name. */
export function planProduct(product, find, replace) {
  const changes = [];
  const field = (name, before, after) => { if (before !== after && before != null) changes.push({ field: name, before, after }); };
  field('title', product.title, replaceWord(product.title, find, replace));
  field('handle', product.handle, replaceInHandle(product.handle, find, replace));
  field('descriptionHtml', product.descriptionHtml, replaceWord(product.descriptionHtml, find, replace));
  field('seoTitle', product.seo?.title, replaceWord(product.seo?.title, find, replace));
  field('seoDescription', product.seo?.description, replaceWord(product.seo?.description, find, replace));
  const alts = (product.media ?? [])
    .filter((m) => m.alt && replaceWord(m.alt, find, replace) !== m.alt)
    .map((m) => ({ mediaId: m.id, before: m.alt, after: replaceWord(m.alt, find, replace) }));
  if (changes.length === 0 && alts.length === 0) return null;
  return {
    productId: product.id,
    status: product.status,
    // A live product keeps its old web address working.
    redirect: product.status === 'ACTIVE' && changes.some((c) => c.field === 'handle'),
    changes,
    alts,
  };
}

export function approvalCode(plan) {
  const exact = { store: plan.store, find: plan.find, replace: plan.replace, products: plan.products };
  return createHash('sha256').update(JSON.stringify(exact)).digest('hex').slice(0, 12);
}

/** The fields that don't match the plan after the write, as readable notes. */
export function compareRenamed(planned, product) {
  const now = {
    title: product.title, handle: product.handle, descriptionHtml: product.descriptionHtml,
    seoTitle: product.seo?.title, seoDescription: product.seo?.description,
  };
  const notes = planned.changes.filter((c) => now[c.field] !== c.after).map((c) => `${c.field} is "${String(now[c.field]).slice(0, 80)}"`);
  const alts = new Map((product.media ?? []).map((m) => [m.id, m.alt]));
  for (const alt of planned.alts) if (alts.get(alt.mediaId) !== alt.after) notes.push(`alt text of ${alt.mediaId} is "${alts.get(alt.mediaId)}"`);
  return notes;
}
