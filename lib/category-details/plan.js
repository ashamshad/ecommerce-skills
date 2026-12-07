// Pure rules for copying a product's category details (Shopify's shopify.* metafields, such as
// target gender, age group or fabric) from the source product to its copy. Colours and sizes
// come from the connected options, so they're left alone.
import { createHash } from 'node:crypto';
import { entryKey } from '../option-links/plan.js';

const FROM_OPTIONS = new Set(['color-pattern', 'size', 'shoe-size']);

/**
 * @param source { category, metafields: [{ key, type, value }] } with entries: Map(id → { type, label, fields })
 * @param target { id, title, category, metafields: [{ key, value }] }
 * @returns { productId, title, details: [{ key, entries: [entryKey], labels }], issues }
 */
export function planDetails(source, target, entries) {
  const issues = [];
  const details = [];
  if (source.category?.id !== target.category?.id) {
    issues.push(`The category is different (${source.category?.name ?? 'none'} → ${target.category?.name ?? 'none'}), so nothing is copied.`);
    return { productId: target.id, title: target.title, details, issues };
  }
  const has = new Set(target.metafields.filter((m) => m.value && m.value !== '[]').map((m) => m.key));
  for (const field of source.metafields) {
    if (FROM_OPTIONS.has(field.key) || has.has(field.key)) continue;
    if (field.type !== 'list.metaobject_reference') {
      issues.push(`${field.key} (${field.type}) isn't copied.`);
      continue;
    }
    const ids = JSON.parse(field.value);
    const found = ids.map((id) => entries.get(id));
    if (found.some((e) => !e?.label)) {
      issues.push(`${field.key} has an entry that couldn't be read.`);
      continue;
    }
    // Two source entries can share a name, and a list can't hold the same entry twice.
    const unique = new Map();
    for (const e of found) if (!unique.has(entryKey(e.type, e.label))) unique.set(entryKey(e.type, e.label), e.label);
    const keys = [...unique.entries()];
    details.push({ key: field.key, entries: keys.map(([key]) => key), labels: keys.map(([, name]) => name) });
  }
  return { productId: target.id, title: target.title, details, issues };
}

export function approvalCode(plan) {
  const exact = { store: plan.store, create: plan.create, reuse: plan.reuse, products: plan.products.map(({ productId, details }) => ({ productId, details })) };
  return createHash('sha256').update(JSON.stringify(exact)).digest('hex').slice(0, 12);
}

/** The planned details that the product doesn't have now. Empty means it matches the plan. */
export function checkDetails(productPlan, metafields, ids) {
  const now = new Map(metafields.map((m) => [m.key, m.value]));
  return productPlan.details
    .filter((d) => now.get(d.key) !== JSON.stringify(d.entries.map((e) => ids[e])))
    .map((d) => `${d.key} isn't set as planned.`);
}
