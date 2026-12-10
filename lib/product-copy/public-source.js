// Reads a product from any Shopify shop's public product feed (<shop>/products/<handle>.js),
// for products the owner doesn't have an admin login for. It returns the same shape as
// readSourceProduct, so the copy is built by the same rules. Pages are untrusted: only known
// fields are read, and descriptions lose scripts, styles, frames, forms and event attributes.
import { productHandle } from './plan.js';

const USER_AGENT = 'norvello-product-copy/1.0';
const MAX_BYTES = 5 * 1024 * 1024;
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i;

/** The shop, handle and feed address for a public product link. Only https product links. */
export function publicLink(link) {
  let url;
  try {
    url = new URL(String(link).trim());
  } catch {
    throw new Error(`Not a link: ${link}`);
  }
  if (url.protocol !== 'https:') throw new Error(`Only https links are read: ${link}`);
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (PRIVATE_HOST.test(url.hostname)) throw new Error(`Not a public shop: ${link}`);
  const handle = productHandle(`${url.origin}${url.pathname}`);
  return { host, handle, feedUrl: `${url.origin}/products/${handle}.js`, pageUrl: `${url.origin}/products/${handle}` };
}

/** Product types and title words → Shopify category. The first match wins, so order matters. */
const CATEGORY_RULES = [
  [/\b(set|suit|two[- ]piece|and (joggers|pants|shorts))\b/i, 'aa-1-11', 'Outfit Sets'],
  [/\b(jorts|denim shorts)\b/i, 'aa-1-14-5', 'Shorts > Denim Shorts'],
  [/\bcargo shorts\b/i, 'aa-1-14-2', 'Shorts > Cargo Shorts'],
  [/\bshorts\b/i, 'aa-1-14', 'Shorts'],
  [/\bjeans\b/i, 'aa-1-12-4', 'Pants > Jeans'],
  [/\bcargo\b/i, 'aa-1-12-2', 'Pants > Cargo Pants'],
  [/\bsweatpants\b/i, 'aa-1-1-1-4', 'Activewear > Sweatpants'],
  [/\bjoggers?\b/i, 'aa-1-12-7', 'Pants > Joggers'],
  [/\b(pants|trousers)\b/i, 'aa-1-12', 'Pants'],
  [/\bhoodie\b/i, 'aa-1-13-13', 'Tops > Hoodies'],
  [/\b(t-shirt|tee)\b/i, 'aa-1-13-8', 'Tops > T-Shirts'],
  [/\b(henley|shirt)\b/i, 'aa-1-13-7', 'Tops > Shirts'],
  [/\bsweatshirt\b/i, 'aa-1-13-14', 'Tops > Sweatshirts'],
  [/\b(sweater|turtleneck|jumper|cardigan)\b/i, 'aa-1-13-12', 'Tops > Sweaters'],
  [/\b(jacket|coat|blazer|raincoat|parka|bomber)\b/i, 'aa-1-10-2', 'Outerwear > Coats & Jackets'],
  [/\bgloves?\b/i, 'aa-2-13', 'Gloves & Mittens'],
];

/** A Shopify category for the product, from its title and type. Null if none fits. */
export function guessCategory(title, type = '') {
  const text = `${title} ${type}`;
  const rule = CATEGORY_RULES.find(([pattern]) => pattern.test(text));
  return rule ? { id: `gid://shopify/TaxonomyCategory/${rule[1]}`, fullName: rule[2] } : null;
}

/** Removes anything in a description that could run or load something. Text and layout stay. */
export function cleanDescription(html) {
  return String(html ?? '')
    .replace(/<(script|style|iframe|object|embed|form|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|link|meta|base)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
    .trim();
}

const money = (cents) => (Number(cents) / 100).toFixed(2);
const https = (src) => (String(src).startsWith('//') ? `https:${src}` : String(src));

/** Turns a public product feed into the shape readSourceProduct returns. */
export function fromPublicFeed(feed, { host }) {
  if (!feed || typeof feed !== 'object' || !Array.isArray(feed.variants) || !feed.handle) {
    throw new Error(`${host} didn't return a product.`);
  }
  const optionNames = (feed.options ?? []).map((o) => (typeof o === 'string' ? o : o.name));
  const media = Array.isArray(feed.media) && feed.media.length
    ? feed.media.map((m) => ({
      id: `public-media:${m.id}`,
      mediaContentType: m.media_type === 'image' ? 'IMAGE' : String(m.media_type ?? 'unknown').toUpperCase(),
      alt: m.alt ?? '',
      image: m.media_type === 'image' ? { url: https(m.src), width: m.width ?? null, height: m.height ?? null } : null,
    }))
    : (feed.images ?? []).map((src, i) => ({
      id: `public-image:${i}`, mediaContentType: 'IMAGE', alt: '', image: { url: https(src), width: null, height: null },
    }));
  const description = cleanDescription(feed.description);
  const tags = Array.isArray(feed.tags) ? feed.tags : String(feed.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  return {
    id: `gid://shopify/Product/${feed.id}`,
    handle: String(feed.handle).toLowerCase(),
    title: String(feed.title ?? '').trim(),
    descriptionHtml: description,
    vendor: feed.vendor ?? '',
    productType: feed.type ?? '',
    tags,
    templateSuffix: null,
    category: guessCategory(feed.title ?? '', feed.type ?? ''),
    seo: null,
    options: optionNames.map((name, i) => ({
      name,
      position: i + 1,
      values: [...new Set(feed.variants.map((v) => v[`option${i + 1}`]).filter((v) => v != null))],
    })),
    media,
    mediaHasMore: false,
    variantsCount: feed.variants.length,
    variants: feed.variants.map((v) => ({
      id: `gid://shopify/ProductVariant/${v.id}`,
      title: v.title,
      price: money(v.price),
      compareAtPrice: v.compare_at_price ? money(v.compare_at_price) : null,
      sku: v.sku || null,
      barcode: v.barcode || null,
      taxable: v.taxable !== false,
      // The feed only says whether a variant can be bought. One that can't is copied as out of stock.
      inventoryPolicy: v.available ? 'CONTINUE' : 'DENY',
      inventoryQuantity: 0,
      selectedOptions: optionNames.map((name, i) => ({ name, value: v[`option${i + 1}`] })).filter((o) => o.value != null),
      media: v.featured_media?.id ? [{ id: `public-media:${v.featured_media.id}` }] : [],
      inventoryItem: {
        tracked: !v.available,
        requiresShipping: v.requires_shipping !== false,
        measurement: v.weight > 0 ? { weight: { value: Number(v.weight), unit: 'GRAMS' } } : null,
      },
    })),
    metafieldKeys: [],
  };
}

/** Words in the title or description that may be another shop's brand, for the plan to show. */
export function brandWarnings(product, host) {
  const brand = host.split('.')[0].replace(/-/g, ' ');
  const words = [...new Set([brand, ...String(product.vendor ?? '').toLowerCase().split(/\s+/)])]
    .filter((w) => w.length >= 4);
  const text = `${product.title} ${product.descriptionHtml.replace(/<[^>]+>/g, ' ')}`.toLowerCase();
  const found = words.filter((w) => text.includes(w));
  const links = (product.descriptionHtml.match(/<a\b/gi) ?? []).length;
  return [
    ...(found.length ? [`Mentions "${found.join('", "')}", which may be ${host}'s brand. Check the title and description.`] : []),
    ...(links ? [`The description has ${links} link(s) to check.`] : []),
  ];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads one public product. Shops limit requests, so it waits and tries again on 429,
 * using the shop's Retry-After when given.
 */
export async function readPublicProduct(link, { fetchImpl = fetch, wait = sleep, tries = 4 } = {}) {
  const { host, feedUrl } = publicLink(link);
  for (let attempt = 1; ; attempt++) {
    const response = await fetchImpl(feedUrl, {
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 429 && attempt < tries) {
      const after = Number(response.headers.get('retry-after'));
      await wait(Math.min(120, after > 0 ? after : 20 * attempt) * 1000);
      continue;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${host} answered ${response.status} for ${feedUrl}.`);
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error(`${host}'s product is too large to read.`);
    let feed;
    try {
      feed = JSON.parse(text);
    } catch {
      throw new Error(`${host} didn't return product data. It may not be a Shopify shop, or it asked for a check.`);
    }
    return { host, product: fromPublicFeed(feed, { host }) };
  }
}
