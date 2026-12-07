// Works out each variant's cost from CJ and plans writing it to Shopify's "Cost per item".
// Cost = CJ's current product price + CJ's shipping (Ordinary S, else EQ Ordinary) as this
// account is charged + CJ's order fee, converted to the shop's currency at today's ECB rate.
//
// Step 1 (reads Shopify and CJ only):
//   node scripts/cj-cogs.js plan --store thedrenn --country GB
// Step 2 (after approval; writes only Cost per item):
//   node scripts/cj-cogs.js apply --plan stores/<store>/cogs/<date>/cogs-plan.json --approve <code>
//
// Variants are matched through orders: each CJ order carries the store's order number, and the
// Shopify order says which variant was sold. A sold variant's CJ product gives the rest of that
// product's colours and sizes. Anything that doesn't match exactly is listed, not guessed.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import '../lib/config.js';
import { CjClient } from '../lib/cj/client.js';
import { estimateCost, learnAliases, learnSizeShift, linksFromOrders, matchVariant, pickShipping, variantCost, DEFAULT_SHIPPING_SHARE, DEFAULT_ORDER_FEE_USD } from '../lib/cj/cogs.js';
import { connect } from '../lib/product-copy/shopify.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    store: { type: 'string' }, country: { type: 'string', default: 'GB' }, plan: { type: 'string' }, approve: { type: 'string' },
    'cogs-plan': { type: 'string' }, links: { type: 'string' }, out: { type: 'string' },
  },
});
const fail = (m) => { console.error(m); process.exit(1); };
async function gql(session, query, variables) {
  const r = await session.graphql(query, variables);
  if (r.errors?.length) throw new Error(r.errors.map((e) => e.message).join(' ').slice(0, 300));
  return r.data;
}
const approvalCode = (plan) => createHash('sha256').update(JSON.stringify({ domain: plan.domain, rows: plan.rows.map((r) => [r.variantId, r.inventoryItemId, r.before, r.cost.total]) })).digest('hex').slice(0, 12);

if (positionals[0] === 'plan') await makePlan();
else if (positionals[0] === 'copy-costs') await copyCosts();
else if (positionals[0] === 'apply') await applyPlan();
else fail('Use "plan" or "apply".');

async function makePlan() {
  if (!args.store) fail('plan needs --store.');
  const day = new Date().toISOString().slice(0, 10);
  const folder = path.join(ROOT, 'stores', args.store, 'cogs', day);
  fs.mkdirSync(folder, { recursive: true });
  const cacheFile = path.join(folder, 'cj-cache.json');
  const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : { products: {}, freight: {} };
  const saveCache = () => fs.writeFileSync(cacheFile, JSON.stringify(cache));
  const cj = new CjClient({ apiKey: process.env.CJ_API_KEY });
  const shop = await connect(args.store);
  const { shop: info } = await gql(shop, '{ shop { currencyCode } }');

  const fxResponse = await fetch(`https://api.frankfurter.app/latest?from=USD&to=${info.currencyCode}`, { signal: AbortSignal.timeout(20_000) });
  const fxBody = await fxResponse.json();
  const rate = fxBody.rates?.[info.currencyCode];
  if (!(rate > 0)) fail('Couldn\'t get today\'s exchange rate.');

  console.log('Reading CJ orders…');
  const cjOrders = [];
  for (let page = 1; ; page += 1) {
    const d = await cj.request('/shopping/order/list', { params: { pageNum: page, pageSize: 100 } });
    cjOrders.push(...d.list);
    if (cjOrders.length >= d.total || d.list.length === 0) break;
  }
  console.log('Reading Shopify orders…');
  const shopOrders = new Map();
  let after = null;
  do {
    const d = await gql(shop, `query($a: String) { orders(first: 100, after: $a) { pageInfo { hasNextPage endCursor }
      nodes { name lineItems(first: 20) { nodes { quantity variant { id product { id } } } } } } }`, { a: after });
    for (const o of d.orders.nodes) shopOrders.set(o.name, o.lineItems.nodes.map((l) => ({ variantId: l.variant?.id, productId: l.variant?.product.id, quantity: l.quantity })));
    after = d.orders.pageInfo.hasNextPage ? d.orders.pageInfo.endCursor : null;
  } while (after);
  const links = linksFromOrders(cjOrders, shopOrders);
  const productIds = [...new Set([...links.values()].map((l) => l.productId))];
  console.log(`${links.size} variants linked through orders, on ${productIds.length} products.`);

  const cjProduct = async (sku) => {
    if (!cache.products[sku]) {
      const p = await cj.product(sku);
      cache.products[sku] = { pid: p.pid, name: p.productNameEn, image: p.productImage, variants: p.variants.map((v) => ({ vid: v.vid, sku: v.variantSku, variantKey: v.variantKey, price: Number(v.variantSellPrice), weight: Number(v.variantWeight) })) };
      saveCache();
    }
    return cache.products[sku];
  };
  const quote = async (pid, variant) => {
    const key = `${pid}|${variant.weight}`;
    if (!cache.freight[key]) {
      const options = await cj.freight({ vid: variant.vid, destinationCountry: args.country });
      const chosen = pickShipping(options);
      cache.freight[key] = chosen ? { service: chosen.service, quoteUsd: chosen.shippingUsd + chosen.taxUsd + chosen.clearanceUsd } : null;
      saveCache();
    }
    return cache.freight[key];
  };

  const rows = [];
  const unmatched = [];
  for (const [index, productId] of productIds.entries()) {
    const { product } = await gql(shop, `query($id: ID!) { product(id: $id) { id title handle status featuredMedia { preview { image { url } } }
      variants(first: 100) { nodes { id title selectedOptions { value } inventoryItem { id unitCost { amount currencyCode } } } } } }`, { id: productId });
    if (!product) continue;
    const linked = product.variants.nodes.filter((v) => links.has(v.id));
    const cjProducts = new Map();
    const pairs = [];
    for (const v of linked) {
      const p = await cjProduct(links.get(v.id).cjSku).catch(() => null);
      if (!p) continue;
      cjProducts.set(p.pid, p);
      const cv = p.variants.find((x) => x.sku === links.get(v.id).cjSku);
      if (cv) pairs.push({ shopValues: v.selectedOptions.map((o) => o.value), cjVariant: cv, variantId: v.id, pid: p.pid });
    }
    const shift = learnSizeShift(pairs);
    const aliases = learnAliases(pairs, shift);
    const candidates = [...cjProducts.values()].flatMap((p) => p.variants.map((v) => ({ ...v, pid: p.pid })));
    const productRows = [];
    const pending = [];
    for (const v of product.variants.nodes) {
      const sold = pairs.find((p) => p.variantId === v.id);
      const match = sold ? { variant: { ...sold.cjVariant, pid: sold.pid } } : matchVariant(v.selectedOptions.map((o) => o.value), candidates, aliases, shift);
      if (!match.variant) { pending.push({ v, reason: match.reason ?? 'CJ product not found' }); continue; }
      const freight = await quote(match.variant.pid, match.variant);
      if (!freight) { unmatched.push({ product: product.title, variant: v.title, reason: 'CJ offers neither Ordinary S nor EQ Ordinary' }); continue; }
      const cost = variantCost({ priceUsd: match.variant.price, shippingQuoteUsd: freight.quoteUsd, usdToShop: rate });
      productRows.push({
        productId: product.id, product: product.title, handle: product.handle, status: product.status, image: product.featuredMedia?.preview?.image?.url ?? null,
        variantId: v.id, variant: v.title, values: v.selectedOptions.map((o) => o.value), inventoryItemId: v.inventoryItem.id,
        before: v.inventoryItem.unitCost ? Number(v.inventoryItem.unitCost.amount) : null,
        cjSku: match.variant.sku, cjKey: match.variant.variantKey, via: sold ? 'order' : 'same CJ product', sizeShift: shift, service: freight.service, cost,
      });
    }
    // Variants of the same CJ product cost almost the same, so the rest are estimated, never lower.
    for (const { v, reason } of pending) {
      const estimate = estimateCost(v.selectedOptions.map((o) => o.value), productRows.filter((r) => r.via === 'order' || r.via === 'same CJ product'));
      if (!estimate) { unmatched.push({ product: product.title, variant: v.title, reason }); continue; }
      productRows.push({
        productId: product.id, product: product.title, handle: product.handle, status: product.status, image: product.featuredMedia?.preview?.image?.url ?? null,
        variantId: v.id, variant: v.title, values: v.selectedOptions.map((o) => o.value), inventoryItemId: v.inventoryItem.id,
        before: v.inventoryItem.unitCost ? Number(v.inventoryItem.unitCost.amount) : null,
        // The owner confirmed that colours of the same size cost the same.
        cjSku: estimate.basis === 'same size' ? estimate.from.cjSku : null,
        cjKey: estimate.basis === 'same size' ? estimate.from.cjKey : null,
        via: estimate.basis === 'same size' ? 'same size' : 'estimate',
        basis: `${estimate.basis}: ${estimate.from.variant}`, matchProblem: reason, service: estimate.from.service, cost: estimate.from.cost,
      });
    }
    rows.push(...productRows);
    if ((index + 1) % 20 === 0) console.log(`${index + 1} of ${productIds.length} products`);
  }

  const plan = {
    format: 1, createdAt: new Date().toISOString(), store: args.store, domain: shop.domain, currency: info.currencyCode, country: args.country,
    rate: { usdTo: rate, date: fxBody.date, source: 'European Central Bank, via frankfurter.app' },
    rules: { shippingShare: DEFAULT_SHIPPING_SHARE, orderFeeUsd: DEFAULT_ORDER_FEE_USD, services: ['CJPacket Ordinary S', 'CJPacket EQ Ordinary'] },
    rows, unmatched,
  };
  plan.approvalCode = approvalCode(plan);
  fs.writeFileSync(path.join(folder, 'cogs-plan.json'), JSON.stringify(plan, null, 2));
  console.log(JSON.stringify({ folder: path.relative(ROOT, folder), products: new Set(rows.map((r) => r.productId)).size, variants: rows.length, unmatched: unmatched.length, rate, code: plan.approvalCode }));
}

/**
 * Costs for copies in another store, shipped to another country. Uses the CJ variants found for
 * the source store's variants, but only exact matches and the same size in another colour.
 *   node scripts/cj-cogs.js copy-costs --cogs-plan stores/<source>/cogs/<date>/cogs-plan.json --links <links.txt> --country US --out costs.json
 */
async function copyCosts() {
  if (!args['cogs-plan'] || !args.links || !args.out) fail('copy-costs needs --cogs-plan, --links and --out.');
  const { productHandle } = await import('../lib/product-copy/plan.js');
  const source = JSON.parse(fs.readFileSync(args['cogs-plan'], 'utf8'));
  const handles = new Set(fs.readFileSync(args.links, 'utf8').split(/\s+/).filter(Boolean).map(productHandle));
  const rows = source.rows.filter((r) => handles.has(r.handle) && r.via !== 'estimate' && r.cjSku);
  const cj = new CjClient({ apiKey: process.env.CJ_API_KEY });
  const products = new Map();
  const freight = new Map();
  const costs = {};
  const details = [];
  const missing = [];
  for (const row of rows) {
    if (!products.has(row.cjSku)) products.set(row.cjSku, await cj.product(row.cjSku).catch(() => null));
    const product = products.get(row.cjSku);
    const variant = product?.variants?.find((v) => v.variantSku === row.cjSku);
    if (!variant) { missing.push(`${row.product}: ${row.variant} (CJ variant ${row.cjSku} not found)`); continue; }
    const key = `${product.pid}|${variant.variantWeight}`;
    if (!freight.has(key)) freight.set(key, pickShipping(await cj.freight({ vid: variant.vid, destinationCountry: args.country })));
    const ship = freight.get(key);
    if (!ship) { missing.push(`${row.product}: ${row.variant} (no Ordinary S or EQ Ordinary to ${args.country})`); continue; }
    const cost = variantCost({ priceUsd: Number(variant.variantSellPrice), shippingQuoteUsd: ship.shippingUsd + ship.taxUsd + ship.clearanceUsd, usdToShop: 1 });
    costs[row.variantId] = cost.totalUsd;
    details.push({ product: row.product, handle: row.handle, variant: row.variant, via: row.via, cjSku: row.cjSku, cjKey: variant.variantKey, service: ship.service, ...cost });
  }
  const out = { createdAt: new Date().toISOString(), country: args.country, currency: 'USD', rules: { shippingShare: DEFAULT_SHIPPING_SHARE, orderFeeUsd: DEFAULT_ORDER_FEE_USD }, costs, details, missing };
  fs.writeFileSync(args.out, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ variants: Object.keys(costs).length, missing: missing.length, services: details.reduce((a, d) => ({ ...a, [d.service]: (a[d.service] ?? 0) + 1 }), {}) }));
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (approvalCode(plan) !== plan.approvalCode || plan.approvalCode !== args.approve) fail('This plan has changed or the code doesn\'t match.');
  const shop = await connect(plan.store);
  if (shop.domain !== plan.domain) fail('The store has changed since the plan was made.');
  const resultsFile = path.join(path.dirname(planFile), 'cogs-results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const byProduct = new Map();
  for (const row of plan.rows) byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row]);
  for (const [productId, rows] of byProduct) {
    if (results[productId]?.status === 'done') continue;
    const { product } = await gql(shop, `query($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id inventoryItem { unitCost { amount } } } } } }`, { id: productId });
    const now = new Map(product.variants.nodes.map((v) => [v.id, v.inventoryItem.unitCost ? Number(v.inventoryItem.unitCost.amount) : null]));
    // A cost someone changed after the plan is left alone.
    const send = rows.filter((r) => now.has(r.variantId) && now.get(r.variantId) === r.before);
    const skipped = rows.length - send.length;
    if (send.length) {
      const d = await gql(shop, `mutation($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { message } } }`,
      { id: productId, variants: send.map((r) => ({ id: r.variantId, inventoryItem: { cost: r.cost.total } })) });
      if (d.productVariantsBulkUpdate.userErrors.length) {
        results[productId] = { status: 'failed', error: d.productVariantsBulkUpdate.userErrors.map((e) => e.message).join(' ') };
        fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
        continue;
      }
    }
    const after = await gql(shop, `query($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id inventoryItem { unitCost { amount } } } } } }`, { id: productId });
    const got = new Map(after.product.variants.nodes.map((v) => [v.id, v.inventoryItem.unitCost ? Number(v.inventoryItem.unitCost.amount) : null]));
    const wrong = send.filter((r) => got.get(r.variantId) !== r.cost.total).length;
    results[productId] = { status: 'done', written: send.length - wrong, wrong, skipped };
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  }
  const all = Object.values(results);
  console.log(JSON.stringify({ products: all.length, written: all.reduce((s, r) => s + (r.written ?? 0), 0), wrong: all.reduce((s, r) => s + (r.wrong ?? 0), 0), skipped: all.reduce((s, r) => s + (r.skipped ?? 0), 0), failed: all.filter((r) => r.status === 'failed').length }));
}
