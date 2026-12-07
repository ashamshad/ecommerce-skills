// Pure rules for connecting copied products' options (Color, Size) to Shopify's category
// entries (metaobjects such as shopify--color-pattern), the way the source products are.
import { createHash } from 'node:crypto';

const KEEP_FIELDS = new Set(['label', 'color', 'taxonomy_reference', 'color_taxonomy_reference', 'pattern_taxonomy_reference']);
export const entryKey = (type, label) => `${type}|${label.trim().toLowerCase()}`;

/** The fields to copy to a new entry. Images aren't copied, and empty fields are left out. */
export function entryFields(fields) {
  return fields.filter((f) => KEEP_FIELDS.has(f.key) && f.value !== null && f.value !== '').map(({ key, value }) => ({ key, value }));
}

/**
 * Plans one product's links.
 * @param target the copy: { id, handle, title, options: [{ id, name, position, linkedMetafield, optionValues: [{ id, name }] }] }
 * @param source the original: { options: [{ name, position, linkedMetafield, optionValues: [{ name, entry }] }] }
 *   where entry is { type, label, fields }
 * @param sizeMap converted sizes for this product, e.g. { "UK 5": "US 6" }, and usEntry(label) → entry
 */
export function planLinks(target, source, { sizeMap = null, usEntry = null } = {}) {
  const issues = [];
  const options = [];
  const byPosition = [...source.options].sort((a, b) => a.position - b.position);
  for (const option of [...target.options].sort((a, b) => a.position - b.position)) {
    if (option.linkedMetafield) continue;
    const from = byPosition[option.position - 1];
    if (!from?.linkedMetafield) {
      issues.push(`${option.name} isn't connected on the source product either.`);
      continue;
    }
    const reverse = sizeMap ? Object.fromEntries(Object.entries(sizeMap).map(([uk, us]) => [us, uk])) : null;
    const values = [];
    for (const value of option.optionValues) {
      const converted = reverse && reverse[value.name];
      let entry;
      if (converted && usEntry) entry = usEntry(value.name);
      else entry = from.optionValues.find((v) => v.name === value.name)?.entry;
      if (!entry) {
        issues.push(`${option.name} ${value.name} has no matching entry.`);
        values.length = 0;
        break;
      }
      values.push({ valueId: value.id, name: value.name, entry: entryKey(entry.type, entry.label), label: entry.label });
    }
    if (values.length !== option.optionValues.length) continue;
    // A connected value takes its entry's name, so names must match to stay the same.
    const renamed = values.filter((v) => v.label !== v.name);
    if (renamed.length) {
      issues.push(`${option.name} values would be renamed (${renamed.map((v) => `${v.name} → ${v.label}`).join(', ')}), so it isn't connected.`);
      continue;
    }
    options.push({ optionId: option.id, name: option.name, metafield: from.linkedMetafield, values });
  }
  return { productId: target.id, handle: target.handle, title: target.title, options, issues };
}

/**
 * Decides which entries already exist in the target store and which need creating.
 * existing: [{ id, type, label }]; needed: Map(entryKey → { type, label, fields })
 */
export function resolveEntries(needed, existing) {
  const have = new Map(existing.map((e) => [entryKey(e.type, e.label), e.id]));
  const reuse = {};
  const create = [];
  for (const [key, entry] of needed) {
    if (have.has(key)) reuse[key] = have.get(key);
    else create.push({ key, type: entry.type, label: entry.label, handle: handleFor(entry.label), fields: entryFields(entry.fields) });
  }
  return { reuse, create };
}

export function handleFor(label) {
  return label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'value';
}

/** Lists what isn't connected as planned. Empty means the product matches the plan. */
export function checkLinked(productPlan, current, ids) {
  const differences = [];
  for (const planned of productPlan.options) {
    const option = current.options.find((o) => o.id === planned.optionId);
    if (!option) { differences.push(`${planned.name} is missing.`); continue; }
    if (option.linkedMetafield?.key !== planned.metafield.key) differences.push(`${planned.name} isn't connected.`);
    for (const value of planned.values) {
      const now = option.optionValues.find((v) => v.id === value.valueId);
      if (now?.linkedMetafieldValue !== ids[value.entry]) differences.push(`${planned.name} ${value.name} isn't connected to the right entry.`);
      if (now?.name !== value.name) differences.push(`${planned.name} ${value.name} was renamed to ${now?.name}.`);
    }
  }
  return differences;
}

export function approvalCode(plan) {
  const exact = { store: plan.store, create: plan.create, reuse: plan.reuse, products: plan.products.map(({ productId, options }) => ({ productId, options })) };
  return createHash('sha256').update(JSON.stringify(exact)).digest('hex').slice(0, 12);
}
