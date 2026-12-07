// Pure rules for working out each Shopify variant's cost from CJ: the CJ product price plus
// CJ's shipping to the customer's country and CJ's order fee, as CJ actually charges them.

/** CJ charges this share of its shipping quote on this account (measured on recent orders). */
export const DEFAULT_SHIPPING_SHARE = 0.84;
/** CJ adds this fee to many orders. It's included so the cost never comes out too low. */
export const DEFAULT_ORDER_FEE_USD = 0.2;

const SIZE_ALIASES = { XXL: '2XL', XXXL: '3XL', XXXXL: '4XL', XXXXXL: '5XL', 'ONE SIZE': 'FREE SIZE', ONESIZE: 'FREE SIZE' };
export function normalise(value) {
  // UK and US spellings of the same colour, such as "Dark Grey" and "Dark Gray".
  const text = String(value ?? '').trim().toUpperCase().replace(/\s+/g, ' ').replace(/\bGREY\b/g, 'GRAY');
  return SIZE_ALIASES[text] ?? text;
}

/** CJ keeps a variant's options in variantKey, such as "Black-2XL". */
export function cjParts(variant) {
  return String(variant.variantKey ?? '').split('-').map(normalise).filter(Boolean);
}

/**
 * Links Shopify variants to the CJ variant that was shipped for them, from orders with one item
 * on both sides. The newest order wins if a variant was shipped as more than one CJ variant.
 * cjOrders: [{ orderNum, createDate, products: [{ sku }] }]
 * shopOrders: Map(orderName → [{ variantId, productId, quantity }])
 */
export function linksFromOrders(cjOrders, shopOrders) {
  const links = new Map();
  const sorted = [...cjOrders].sort((a, b) => String(a.createDate).localeCompare(String(b.createDate)));
  for (const order of sorted) {
    const name = String(order.orderNum ?? '').startsWith('#') ? order.orderNum : `#${order.orderNum}`;
    const lines = shopOrders.get(name);
    if (!lines || lines.length !== 1 || order.products?.length !== 1) continue;
    const [line] = lines;
    if (!line.variantId) continue;
    links.set(line.variantId, { cjSku: order.products[0].sku, productId: line.productId, orderName: name });
  }
  return links;
}

export const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL', '7XL', '8XL'];
const sizeIndex = (value) => SIZE_ORDER.indexOf(normalise(value));

/** Moves a clothing size up or down, such as S → M for a shift of 1. Other values are kept. */
export function shiftSize(value, shift) {
  const index = sizeIndex(value);
  if (index === -1 || !shift) return normalise(value);
  return SIZE_ORDER[index + shift] ?? null;
}

/**
 * How many sizes up the store ships, learned from sold variants (e.g. S shipped as M is 1).
 * Only a shift seen on most sales is used; otherwise sizes are matched as they are.
 */
export function learnSizeShift(pairs) {
  const counts = new Map();
  let seen = 0;
  for (const { shopValues, cjVariant } of pairs) {
    const shop = shopValues.map(sizeIndex).find((i) => i !== -1);
    const cj = cjParts(cjVariant).map(sizeIndex).find((i) => i !== -1);
    if (shop === undefined || cj === undefined) continue;
    seen += 1;
    counts.set(cj - shop, (counts.get(cj - shop) ?? 0) + 1);
  }
  const [best, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return seen > 0 && count / seen > 0.5 ? best : 0;
}

const shifted = (values, shift) => values.map((v) => shiftSize(v, shift));

/** Learns names that differ, such as Shopify "Vintage Black" = CJ "BLACK", from known pairs. */
export function learnAliases(pairs, shift = 0) {
  const aliases = new Map();
  for (const { shopValues, cjVariant } of pairs) {
    const parts = cjParts(cjVariant);
    const values = shifted(shopValues, shift);
    const left = values.filter((v) => v && !parts.includes(v));
    const right = parts.filter((p) => !values.includes(p));
    if (left.length === 1 && right.length === 1) aliases.set(left[0], right[0]);
  }
  return aliases;
}

/**
 * Finds the CJ variant for one Shopify variant. Every Shopify option value must match one CJ part,
 * directly or through a learned alias, and only one CJ variant may match.
 */
export function matchVariant(shopValues, cjVariants, aliases, shift = 0) {
  const wanted = shifted(shopValues, shift).map((v) => aliases.get(v) ?? v);
  if (wanted.includes(null)) return { reason: 'no larger CJ size to ship' };
  const found = cjVariants.filter((cv) => {
    const parts = cjParts(cv);
    return wanted.every((w) => parts.includes(w)) && parts.length === wanted.length;
  });
  if (found.length === 1) return { variant: found[0] };
  return { reason: found.length ? `${found.length} CJ variants match` : 'no CJ variant matches' };
}

/** The cost in the shop's currency, rounded to the penny. */
export function variantCost({ priceUsd, shippingQuoteUsd, usdToShop, shippingShare = DEFAULT_SHIPPING_SHARE, feeUsd = DEFAULT_ORDER_FEE_USD }) {
  for (const n of [priceUsd, shippingQuoteUsd, usdToShop]) if (!Number.isFinite(n) || n < 0) throw new Error('Costs and rate must be non-negative numbers.');
  const shippingUsd = Math.round(shippingQuoteUsd * shippingShare * 100) / 100;
  const totalUsd = Math.round((priceUsd + shippingUsd + feeUsd) * 100) / 100;
  return { priceUsd, shippingUsd, feeUsd, totalUsd, total: Math.round(totalUsd * usdToShop * 100) / 100 };
}

/** Ordinary S when CJ offers it, otherwise EQ Ordinary. */
export function pickShipping(options, preferred = ['CJPacket Ordinary S', 'CJPacket EQ Ordinary']) {
  for (const name of preferred) {
    const found = options.find((o) => o.service === name);
    if (found) return found;
  }
  return null;
}

/**
 * Estimates a cost for a variant that couldn't be matched exactly, from the same product's
 * matched variants: the same size first, then the same colour, then the whole product. It takes
 * the highest cost in that group, so the estimate is never lower than what's known.
 * matched: [{ values: [string], cost: { total } }]
 */
export function estimateCost(values, matched) {
  if (matched.length === 0) return null;
  const has = (row, value) => row.values.map(normalise).includes(normalise(value));
  const size = values.at(-1);
  const colour = values.length > 1 ? values[0] : null;
  const groups = [
    ['same size', matched.filter((m) => has(m, size))],
    ...(colour ? [['same colour', matched.filter((m) => has(m, colour))]] : []),
    ['same product', matched],
  ];
  const [basis, rows] = groups.find(([, list]) => list.length > 0);
  const highest = rows.reduce((top, row) => (row.cost.total > top.cost.total ? row : top));
  return { basis, from: highest };
}
