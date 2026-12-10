// Pure rules for copying products from one Shopify store to another as Drafts.
// Nothing here talks to Shopify, so every rule can be tested on its own.
import { createHash } from 'node:crypto';
import { convertSizeChart } from './size-chart.js';

const HANDLE = /^[a-z0-9][a-z0-9-]*$/;
const MAX_VARIANTS = 100;
const MAX_FILES = 100;

/** Returns the product handle from a product link or a bare handle. */
export function productHandle(input) {
  const text = String(input ?? '').trim();
  let handle = text;
  if (/^https?:\/\//i.test(text)) {
    const url = new URL(text);
    const match = /\/products\/([^/]+?)(?:\.js|\.json)?\/?$/.exec(url.pathname);
    if (!match) throw new Error(`Not a product link: ${text}`);
    handle = decodeURIComponent(match[1]);
  }
  handle = handle.toLowerCase();
  if (!HANDLE.test(handle)) throw new Error(`Not a valid product handle: ${text}`);
  return handle;
}

/** Converts a price and rounds it to the nearest whole amount minus 0.05, e.g. 69.79 → 69.95. */
export function convertPrice(amount, rate) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`Can't convert the price "${amount}".`);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error(`The exchange rate "${rate}" isn't valid.`);
  return (Math.max(1, Math.round(value * rate)) - 0.05).toFixed(2);
}

/**
 * Applies an owner's override to a planned copy: a new title, web address or description, and
 * option names and values, such as a translation ({ "Farbe": { "name": "Color", "values":
 * { "Schwarz": "Black" } } }). Variants are renamed with their options.
 */
export function applyOverride(copy, override) {
  const input = copy.input;
  if (override.title) input.title = override.title;
  if (override.handle) input.handle = productHandle(override.handle);
  if (override.descriptionHtml) input.descriptionHtml = override.descriptionHtml;
  for (const [from, change] of Object.entries(override.options ?? {})) {
    const option = input.productOptions.find((o) => o.name === from);
    if (!option) throw new Error(`${copy.handle}: no option "${from}" to rename.`);
    const to = change.name ?? from;
    const values = change.values ?? {};
    const missing = option.values.filter((v) => !values[v.name] && Object.keys(values).length > 0);
    if (missing.length) throw new Error(`${copy.handle}: no new name for ${from} ${missing.map((v) => v.name).join(', ')}.`);
    const renamed = option.values.map((v) => values[v.name] ?? v.name);
    if (new Set(renamed).size !== renamed.length) throw new Error(`${copy.handle}: two ${from} values would get the same name.`);
    option.name = to;
    option.values = option.values.map((v) => ({ name: values[v.name] ?? v.name }));
    for (const variant of input.variants) {
      for (const value of variant.optionValues) {
        if (value.optionName !== from) continue;
        value.optionName = to;
        value.name = values[value.name] ?? value.name;
      }
    }
  }
  const names = input.productOptions.map((o) => o.name);
  if (new Set(names).size !== names.length) throw new Error(`${copy.handle}: two options would have the same name.`);
  copy.title = input.title;
  copy.warnings.push(`Changed for the target: ${override.reason ?? 'as asked'}`);
  return copy;
}

/** The same price, unconverted and unrounded, as Shopify writes it. */
export function keptPrice(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`The price "${amount}" isn't valid.`);
  return value.toFixed(2);
}

/**
 * A compare-at ("was") price that keeps the source's discount, based on the new price.
 * Returns null if the source has no real discount.
 */
export function proportionalCompareAt(newPrice, price, compareAtPrice) {
  const was = Number(compareAtPrice);
  const now = Number(price);
  if (!(was > now) || !(now > 0)) return null;
  const value = Math.round((Number(newPrice) * was) / now);
  return (Math.max(Math.ceil(Number(newPrice)) + 1, value) - 0.05).toFixed(2);
}

const COLOUR_NAME = /^(multi[- ]?)?colou?rs?$/i;
const SIZE_NAME = /^((shoe|us|uk|eu) )?sizes?$/i;

/**
 * Renames colour and size options to the target store's names, such as Colour → Color.
 * Other options keep their names. If two options would get the same name, nothing is renamed.
 */
export function optionNameMap(options, names = {}) {
  const map = new Map(options.map((option) => {
    const { name } = option;
    if (names.colour && COLOUR_NAME.test(name)) return [name, names.colour];
    if (names.size && SIZE_NAME.test(name)) return [name, names.size];
    return [name, name];
  }));
  const targets = [...map.values()];
  if (new Set(targets).size !== targets.length) return new Map(options.map(({ name }) => [name, name]));
  return map;
}

/** A copy has no stock, so it only stops selling where the source is really out of stock. */
export function outOfStock(variant) {
  return variant.inventoryPolicy === 'DENY' && Boolean(variant.inventoryItem?.tracked) && Number(variant.inventoryQuantity ?? 0) <= 0;
}

export function inventoryPolicyFor(variant, continueSelling) {
  if (continueSelling) return outOfStock(variant) ? 'DENY' : 'CONTINUE';
  return variant.inventoryPolicy === 'CONTINUE' ? 'CONTINUE' : 'DENY';
}

/**
 * Checks a size conversion, such as UK 7 → US 7.5, for one option's values.
 * Every value must be converted, and no two values can become the same size.
 */
export function checkSizeValues(values, sizeValues, label) {
  const missing = values.filter((value) => !sizeValues[value]);
  if (missing.length > 0) throw new Error(`${label}: no US size for ${missing.join(', ')}.`);
  const converted = values.map((value) => sizeValues[value]);
  const repeated = converted.filter((value, index) => converted.indexOf(value) !== index);
  if (repeated.length > 0) throw new Error(`${label}: two sizes would both become ${[...new Set(repeated)].join(', ')}.`);
}

const isSizeOption = (name, rename) => SIZE_NAME.test(name) || SIZE_NAME.test(rename.get(name) ?? '');

/**
 * Builds the exact productSet input for one source product.
 * The copy is always a Draft, isn't added to any sales channel and records where it came from.
 */
export function buildProductCopy(source, {
  rate, vendor, keepCompareAt = false, continueSelling = false, optionNames = {}, sizeValues = null, sizeChart = null,
  costs = null, sourceStore, keepPrice = false,
}) {
  if (!sourceStore) throw new Error('sourceStore is required.');
  const warnings = [];
  if (source.variantsCount > MAX_VARIANTS) {
    throw new Error(`${source.handle} has ${source.variantsCount} variants; up to ${MAX_VARIANTS} are supported.`);
  }

  // Images only, in their current order. The same file object is used for variant links.
  const files = [];
  const fileByMediaId = new Map();
  for (const media of source.media) {
    if (media.mediaContentType !== 'IMAGE' || !media.image?.url) {
      warnings.push(`A ${media.mediaContentType.toLowerCase()} isn't copied. Only photos are.`);
      continue;
    }
    if (files.length >= MAX_FILES) {
      warnings.push(`Only the first ${MAX_FILES} photos are copied.`);
      break;
    }
    const file = { originalSource: media.image.url, alt: media.alt ?? '', contentType: 'IMAGE' };
    files.push(file);
    fileByMediaId.set(media.id, file);
  }
  if (source.mediaHasMore) warnings.push('The product has more photos than were read, so some are missing.');

  // Only option values that a variant uses, in the source order.
  const used = (name) => new Set(source.variants.map((v) => v.selectedOptions.find((o) => o.name === name)?.value));
  const rename = optionNameMap(source.options, optionNames);
  const renamed = [...rename].filter(([from, to]) => from !== to);
  const sizeOptions = sizeValues ? source.options.filter((option) => isSizeOption(option.name, rename)) : [];
  if (sizeValues && sizeOptions.length !== 1) throw new Error(`${source.handle}: sizes can only be converted on one size option.`);
  const sizeName = sizeOptions[0]?.name;
  const valueOf = (name, value) => (name === sizeName ? sizeValues[value] : value);
  const productOptions = [...source.options]
    .sort((a, b) => a.position - b.position)
    .map((option, index) => {
      const inUse = used(option.name);
      const values = option.values.filter((value) => inUse.has(value));
      if (values.length < option.values.length) {
        warnings.push(`${option.name}: ${option.values.length - values.length} value(s) without a variant aren't copied.`);
      }
      if (option.name === sizeName) {
        checkSizeValues(values, sizeValues, source.handle);
        warnings.push(`Sizes converted: ${values.map((value) => `${value} → ${sizeValues[value]}`).join(', ')}.`);
      } else if (values.some((value) => /^(UK|EU)\s?\d/i.test(value))) {
        warnings.push(`${option.name} uses ${values[0].slice(0, 2).toUpperCase()} sizes (${values[0]}…). They aren't converted.`);
      }
      return {
        name: rename.get(option.name),
        position: index + 1,
        values: values.map((value) => ({ name: valueOf(option.name, value) })),
      };
    });

  let droppedCompareAt = false;
  const priceRows = [];
  const variants = source.variants.map((variant) => {
    // keepPrice: the same number in the target's currency, e.g. £59.95 → $59.95.
    const price = keepPrice ? keptPrice(variant.price) : convertPrice(variant.price, rate);
    let compareAtPrice = null;
    if (variant.compareAtPrice && Number(variant.compareAtPrice) > Number(variant.price)) {
      if (keepCompareAt) {
        compareAtPrice = keepPrice
          ? keptPrice(variant.compareAtPrice)
          : proportionalCompareAt(price, variant.price, variant.compareAtPrice);
      } else droppedCompareAt = true;
    }
    priceRows.push({
      variant: variant.title,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      newPrice: price,
      newCompareAtPrice: compareAtPrice,
    });

    const item = variant.inventoryItem ?? {};
    const weight = item.measurement?.weight;
    const inventoryItem = {
      tracked: Boolean(item.tracked),
      requiresShipping: item.requiresShipping !== false,
      ...(weight?.value > 0 ? { measurement: { weight: { value: weight.value, unit: weight.unit } } } : {}),
      ...(item.countryCodeOfOrigin ? { countryCodeOfOrigin: item.countryCodeOfOrigin } : {}),
      ...(item.harmonizedSystemCode ? { harmonizedSystemCode: item.harmonizedSystemCode } : {}),
    };
    const file = fileByMediaId.get(variant.media?.[0]?.id);
    const cost = costs?.[variant.id];
    if (cost !== undefined) inventoryItem.cost = Number(cost).toFixed(2);
    return {
      optionValues: variant.selectedOptions.map(({ name, value }) => ({ optionName: rename.get(name) ?? name, name: valueOf(name, value) })),
      price,
      ...(compareAtPrice ? { compareAtPrice } : {}),
      ...(variant.sku ? { sku: variant.sku } : {}),
      ...(variant.barcode ? { barcode: variant.barcode } : {}),
      taxable: variant.taxable !== false,
      inventoryPolicy: inventoryPolicyFor(variant, continueSelling),
      inventoryItem,
      // Shopify needs the same file in both places to link it to a variant.
      ...(file ? { file } : {}),
    };
  });
  if (droppedCompareAt) warnings.push('Compare-at ("was") prices aren\'t copied.');
  if (costs) {
    const withCost = variants.filter((v) => v.inventoryItem.cost !== undefined).length;
    warnings.push(`Cost per item from CJ for ${withCost} of ${variants.length} variants.`);
  }
  if (renamed.length > 0) warnings.push(`Renamed ${renamed.map(([from, to]) => `${from} → ${to}`).join(', ')}.`);

  if (source.templateSuffix) warnings.push(`The "${source.templateSuffix}" product template isn't copied.`);
  const details = source.metafieldKeys.filter((key) => key.startsWith('shopify.'));
  if (details.length > 0) {
    warnings.push(`Category details (${details.map((key) => key.slice(8)).join(', ')}) aren't copied.`);
  }

  let { descriptionHtml } = source;
  if (sizeChart) {
    descriptionHtml = convertSizeChart(descriptionHtml, sizeChart, sizeValues ?? {});
    warnings.push('The size chart in the description is converted to US sizes.');
  }

  const seo = source.seo?.title || source.seo?.description
    ? { title: source.seo.title ?? '', description: source.seo.description ?? '' }
    : null;
  const input = {
    title: source.title,
    handle: source.handle,
    status: 'DRAFT',
    descriptionHtml,
    vendor: vendor ?? source.vendor,
    productType: source.productType,
    tags: source.tags,
    ...(source.category?.id ? { category: source.category.id } : {}),
    ...(seo ? { seo } : {}),
    files,
    productOptions,
    variants,
    metafields: [{
      namespace: 'norvello',
      key: 'copied_from',
      type: 'single_line_text_field',
      value: copiedFrom(sourceStore, source.id),
    }],
  };
  return { handle: source.handle, sourceId: source.id, title: source.title, input, priceRows, warnings };
}

const optionKey = (selected, rename) =>
  selected.map(({ name, value }) => `${rename.get(name) ?? name}=${value}`).sort().join('|');

/**
 * Plans changes to a copy that already exists: compare-at prices that keep the source's discount
 * at the copy's current price, continue selling, and option names. Prices aren't changed.
 */
export function buildCopyUpdate(source, target, {
  keepCompareAt = false, continueSelling = false, optionNames = {}, sizeValues = null, sizeChart = null,
}) {
  const rename = optionNameMap(source.options, optionNames);
  const sourceByKey = new Map(source.variants.map((v) => [optionKey(v.selectedOptions, rename), v]));
  const targetRename = optionNameMap(target.options, optionNames);
  const sizeOptions = sizeValues ? target.options.filter((option) => isSizeOption(option.name, targetRename)) : [];
  if (sizeValues && sizeOptions.length !== 1) throw new Error(`${target.handle}: sizes can only be converted on one size option.`);
  const options = target.options.flatMap((option) => {
    const after = targetRename.get(option.name);
    // Values that are already converted are left alone, so a second plan changes nothing.
    const values = option.id === sizeOptions[0]?.id
      ? (option.optionValues ?? []).filter((value) => sizeValues[value.name])
        .map((value) => ({ id: value.id, before: value.name, after: sizeValues[value.name] }))
      : [];
    if (values.length > 0) {
      const kept = (option.optionValues ?? []).filter((value) => !sizeValues[value.name]).map((value) => value.name);
      checkSizeValues(values.map((value) => value.before), sizeValues, target.handle);
      const all = [...kept, ...values.map((value) => value.after)];
      if (new Set(all).size !== all.length) throw new Error(`${target.handle}: a converted size is already used.`);
    }
    return after !== option.name || values.length > 0 ? [{ id: option.id, before: option.name, after, values }] : [];
  });

  const warnings = [];
  const variants = [];
  for (const variant of target.variants) {
    const match = sourceByKey.get(optionKey(variant.selectedOptions, targetRename));
    if (!match) {
      warnings.push(`${variant.title} isn't in the source product, so it isn't changed.`);
      continue;
    }
    const change = {};
    if (keepCompareAt) {
      const compareAtPrice = proportionalCompareAt(variant.price, match.price, match.compareAtPrice);
      if (compareAtPrice && Number(compareAtPrice) !== Number(variant.compareAtPrice)) change.compareAtPrice = compareAtPrice;
    }
    if (continueSelling && variant.inventoryPolicy !== 'CONTINUE') change.inventoryPolicy = 'CONTINUE';
    if (Object.keys(change).length === 0) continue;
    variants.push({
      id: variant.id,
      title: variant.title,
      before: { price: variant.price, compareAtPrice: variant.compareAtPrice, inventoryPolicy: variant.inventoryPolicy },
      change,
    });
  }
  const converted = sizeChart ? convertSizeChart(target.descriptionHtml ?? '', sizeChart, sizeValues ?? {}) : null;
  const description = converted !== null && converted !== target.descriptionHtml
    ? { before: target.descriptionHtml, after: converted }
    : null;
  return { productId: target.id, handle: target.handle, title: target.title, options, variants, description, warnings };
}

export function copiedFrom(sourceStore, sourceId) {
  return `${sourceStore}:${sourceId}`;
}

/** A short code for one exact plan. Any change to what would be created changes the code. */
export function approvalCode(plan) {
  const exact = {
    target: plan.target,
    products: plan.products.map(({ input }) => input),
    // Plans made before updates existed keep the same code.
    ...(plan.updates?.length ? { updates: plan.updates } : {}),
    ...(plan.publications?.length ? { publications: plan.publications } : {}),
  };
  return createHash('sha256').update(JSON.stringify(exact)).digest('hex').slice(0, 12);
}

/** Lists what differs between a planned update and the copy as it is now. */
export function compareUpdated(update, copy, field) {
  const differences = [];
  for (const option of update.options) {
    const current = copy.options.find((item) => item.id === option.id);
    if (current?.name !== option[field]) differences.push(`Option ${option.before} is "${current?.name}", not "${option[field]}".`);
    for (const value of option.values ?? []) {
      const now = current?.optionValues?.find((item) => item.id === value.id)?.name;
      if (now !== value[field]) differences.push(`${option.before} ${value.before} is "${now}", not "${value[field]}".`);
    }
  }
  if (update.description && copy.descriptionHtml !== update.description[field]) {
    differences.push(field === 'before' ? 'The description has changed.' : "The description wasn't updated.");
  }
  for (const planned of update.variants) {
    const now = copy.variants.find((item) => item.id === planned.id);
    if (!now) {
      differences.push(`${planned.title} no longer exists.`);
      continue;
    }
    const expected = field === 'before' ? planned.before : { ...planned.before, ...planned.change };
    for (const key of ['price', 'compareAtPrice', 'inventoryPolicy']) {
      const same = key === 'inventoryPolicy'
        ? now[key] === expected[key]
        : Number(now[key] ?? 0) === Number(expected[key] ?? 0);
      if (!same) differences.push(`${planned.title}: ${key} is ${now[key] ?? 'empty'}, not ${expected[key] ?? 'empty'}.`);
    }
  }
  return differences;
}

/** Lists what differs between the approved input and the created product. */
export function compareCreated(input, created) {
  const differences = [];
  if (created.status !== 'DRAFT') differences.push(`Status is ${created.status}, not DRAFT.`);
  if (created.handle !== input.handle) differences.push(`Web address is ${created.handle}, not ${input.handle}.`);
  if (created.title !== input.title) differences.push('The title is different.');
  if (created.vendor !== input.vendor) differences.push(`Vendor is ${created.vendor}, not ${input.vendor}.`);
  if (created.variants.length !== input.variants.length) {
    differences.push(`${created.variants.length} variants were created, not ${input.variants.length}.`);
  }
  const key = (values) => values.map((v) => `${v.name}=${v.value}`).join('|');
  const createdByKey = new Map(created.variants.map((v) => [key(v.selectedOptions), v]));
  for (const variant of input.variants) {
    const values = variant.optionValues.map(({ optionName, name }) => ({ name: optionName, value: name }));
    const match = createdByKey.get(key(values));
    if (!match) {
      differences.push(`Variant ${values.map((v) => v.value).join(' / ')} is missing.`);
      continue;
    }
    if (Number(match.price) !== Number(variant.price)) {
      differences.push(`${values.map((v) => v.value).join(' / ')} costs ${match.price}, not ${variant.price}.`);
    }
    const cost = match.inventoryItem?.unitCost ? Number(match.inventoryItem.unitCost.amount) : null;
    if (variant.inventoryItem.cost !== undefined && cost !== Number(variant.inventoryItem.cost)) {
      differences.push(`${values.map((v) => v.value).join(' / ')} has the wrong cost.`);
    }
    if (match.inventoryPolicy && match.inventoryPolicy !== variant.inventoryPolicy) {
      differences.push(`${values.map((v) => v.value).join(' / ')} has the wrong out-of-stock setting.`);
    }
    const expectedCompare = variant.compareAtPrice ? Number(variant.compareAtPrice) : null;
    const actualCompare = match.compareAtPrice ? Number(match.compareAtPrice) : null;
    if (expectedCompare !== actualCompare) {
      differences.push(`${values.map((v) => v.value).join(' / ')} has the wrong compare-at price.`);
    }
  }
  if (created.mediaCount !== input.files.length) {
    differences.push(`${created.mediaCount} photos were added, not ${input.files.length}.`);
  }
  return differences;
}
