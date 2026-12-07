#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CjClient } from '../lib/cj/client.js';
import { ecbRates, usdTo } from '../lib/cj/fx.js';
import { rankedCandidates, variantMatch } from '../lib/cj/matching.js';
import { landedCostUsd, recommendPrice, priceDecision } from '../lib/cj/pricing.js';
import { loadStoreCatalog, loadPriceListRows } from '../lib/cj/shopify-catalog.js';
import '../lib/config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args[i + 1];
}
const store = option('store', 'eiderisofficial');
const collection = option('collection', 'home-living');
const sourceHost = option('source-host', 'www.sansoti.com');
const destination = option('destination', 'PL').toUpperCase();
const origin = option('origin', 'CN').toUpperCase();
const preferredService = option('service', 'CJPacket Ordinary');
const outputDir = path.resolve(option('output', path.join(root, 'stores', store, 'reports', 'cj-price-audit')));
const limit = Number(option('limit', '0'));
if (!/^[a-z0-9_-]+$/.test(store) || !/^[A-Z]{2}$/.test(destination) || !/^[A-Z]{2}$/.test(origin)) throw new Error('Invalid store or country code');
if (!process.env.CJ_API_KEY) throw new Error('CJ_API_KEY missing in .env');
const cj = new CjClient({ apiKey: process.env.CJ_API_KEY });

function csvEscape(value) {
  const text = value == null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
function csv(rows) { return rows.map((row) => row.map(csvEscape).join(',')).join('\n') + '\n'; }
function money(n) { return n == null ? '' : Number(n).toFixed(2); }

async function main() {
  await mkdir(outputDir, { recursive: true });
  const catalog = await loadStoreCatalog(store, { collectionHandle: collection, sourceHost });
  const fx = await ecbRates();
  const plCatalog = catalog.catalogs.find((c) => c.market.toLowerCase() === 'poland' && c.priceList?.currency === 'PLN');
  const plPrices = plCatalog ? await loadPriceListRows(catalog, plCatalog.priceList.id) : new Map();
  let confirmed = {};
  try { confirmed = JSON.parse(await readFile(path.join(root, 'stores', store, 'cj-confirmed-mappings.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const products = limit > 0 ? catalog.products.slice(0, limit) : catalog.products;
  const results = [];
  const allVariantRows = [];
  const checkpointPath = path.join(outputDir, 'checkpoint.json');
  let checkpoint = {};
  try { checkpoint = JSON.parse(await readFile(checkpointPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (let index = 0; index < products.length; index += 1) {
    const product = products[index];
    const cached = checkpoint[product.id];
    const priceSignature = JSON.stringify(product.variants.nodes.map((v) => [v.id, v.title, v.price,
      plPrices.get(v.id)?.price?.amount]));
    if (cached?.title === product.title && cached?.variantCount === product.variants.nodes.length
      && cached?.priceSignature === priceSignature && cached?.fxDate === fx.date
      && cached?.status !== 'error' && Date.now() - Date.parse(cached.checkedAt) < 6 * 60 * 60 * 1000) {
      cached.shopifyImageUrl = product.featuredMedia?.image?.url || null;
      results.push(cached);
      allVariantRows.push(...(cached.variantRows || []));
      continue;
    }
    const entry = { id: product.id, handle: product.handle, title: product.title,
      priceSignature, fxDate: fx.date, checkedAt: new Date().toISOString(),
      shopifyImageUrl: product.featuredMedia?.image?.url || null,
      sourceUrl: product.sourceUrl?.value, variantCount: product.variants.nodes.length,
      status: 'unmatched', candidates: [], variantRows: [], errors: [] };
    try {
      const direct = confirmed[product.handle] || {};
      const knownSkus = [...new Set(Object.values(direct).map((x) => x.cjVariantSku))];
      const search = await cj.search(product.title, { size: 20 });
      entry.candidates = rankedCandidates(product.title, search.products).slice(0, 5)
        .map(({ id, sku, title, imageUrl, titleScore }) => ({ id, sku, title, imageUrl, titleScore }));
      const selected = entry.candidates[0];
      const strongCandidate = selected && selected.titleScore >= 0.78 &&
        (!entry.candidates[1] || selected.titleScore - entry.candidates[1].titleScore >= 0.12);
      const cjProducts = new Map();
      for (const sku of knownSkus) {
        const listing = await cj.product(sku);
        cjProducts.set(listing.pid, { listing, basis: 'confirmed' });
      }
      if (strongCandidate && !cjProducts.has(selected.id)) {
        const listing = await cj.product(selected.id);
        cjProducts.set(listing.pid, { listing, basis: 'title_candidate' });
      }
      for (const variant of product.variants.nodes) {
        const mapping = direct[variant.id];
        const matches = [];
        for (const { listing, basis } of cjProducts.values()) {
          for (const cjVariant of listing.variants || []) {
            if (mapping && cjVariant.variantSku === mapping.cjVariantSku) {
              matches.push({ cjVariant, listing, basis: 'confirmed', evidence: mapping.evidence });
            } else if (!mapping && basis === 'title_candidate' && variantMatch(variant, cjVariant).matched) {
              matches.push({ cjVariant, listing, basis: 'title_and_options', evidence: 'Title and option text only; image/material not verified' });
            }
          }
        }
        if (matches.length !== 1) continue;
        const match = matches[0];
        const productUsd = Number(match.cjVariant.variantSellPrice);
        if (!Number.isFinite(productUsd) || productUsd <= 0) continue;
        const shippingOptions = await cj.freight({ vid: match.cjVariant.vid, destinationCountry: destination, originCountry: origin });
        const quote = shippingOptions.find((x) => x.service === preferredService)
          || shippingOptions.filter((x) => Number(x.deliveryDays?.split('-')[1]) <= 20).sort((a, b) => a.shippingUsd - b.shippingUsd)[0]
          || shippingOptions.sort((a, b) => a.shippingUsd - b.shippingUsd)[0];
        if (!quote) continue;
        const landedUsd = landedCostUsd(productUsd, quote.shippingUsd);
        const currentGbp = Number(variant.price);
        const proposedGbp = recommendPrice({ landedUsd, usdToCurrency: usdTo(catalog.currency, fx) });
        const plRow = plPrices.get(variant.id);
        const currentPln = plRow ? Number(plRow.price.amount) : null;
        const proposedPln = recommendPrice({ landedUsd, usdToCurrency: usdTo('PLN', fx), charmEnding: 0.99 });
        const row = { handle: product.handle, product: product.title, variantId: variant.id, variant: variant.title,
          cjProductId: match.listing.pid, cjProduct: match.listing.productNameEn,
          cjVariantSku: match.cjVariant.variantSku, cjVariant: match.cjVariant.variantKey,
          matchBasis: match.basis, evidence: match.evidence, productUsd, shippingUsd: quote.shippingUsd,
          shippingService: quote.service, shippingDays: quote.deliveryDays, landedUsd,
          currentGbp, proposedGbp, gbpDecision: priceDecision(currentGbp, proposedGbp),
          currentPln, proposedPln, plnDecision: currentPln ? priceDecision(currentPln, proposedPln) : null,
          plnPriceOrigin: plRow?.originType || null };
        entry.variantRows.push(row);
      }
      entry.status = entry.variantRows.some((v) => v.matchBasis === 'confirmed') ? 'partly_confirmed'
        : entry.variantRows.length ? 'candidate_needs_review' : entry.candidates.length ? 'candidates_only' : 'unmatched';
    } catch (error) {
      entry.status = 'error'; entry.errors.push(error.message);
    }
    checkpoint[product.id] = entry;
    results.push(entry);
    allVariantRows.push(...entry.variantRows);
    await writeFile(checkpointPath, JSON.stringify(checkpoint, null, 2));
    console.log(`${index + 1}/${products.length} ${product.handle}: ${entry.status}, ${entry.variantRows.length} priced variants`);
  }
  const output = { generatedAt: new Date().toISOString(), store, shopDomain: catalog.shopDomain,
    collection, sourceHost, destination, origin,
    fx: { date: fx.date, source: fx.source, usdToGbp: usdTo('GBP', fx), usdToPln: usdTo('PLN', fx) },
    pricing: { multipleOfLandedCost: 3, materialChangeThresholdPct: 10,
      warning: 'CJ freight is an estimate. Tax, payment fees, ad spend, returns and market competitiveness are not included. Candidate matches require manual verification.' },
    counts: { products: products.length, variants: products.reduce((n, p) => n + p.variants.nodes.length, 0),
      pricedVariants: allVariantRows.length, confirmedVariants: allVariantRows.filter((x) => x.matchBasis === 'confirmed').length,
      candidateVariants: allVariantRows.filter((x) => x.matchBasis !== 'confirmed').length,
      productsWithCandidates: results.filter((x) => x.candidates.length).length,
      productsWithPricedVariants: results.filter((x) => x.variantRows.length).length }, products: results };
  await writeFile(path.join(outputDir, 'audit.json'), JSON.stringify(output, null, 2));
  const fields = ['handle', 'product', 'variantId', 'variant', 'cjProductId', 'cjProduct', 'cjVariantSku', 'cjVariant',
    'matchBasis', 'evidence', 'productUsd', 'shippingUsd', 'shippingService', 'shippingDays', 'landedUsd',
    'currentGbp', 'proposedGbp', 'gbpAction', 'gbpChangePct', 'currentPln', 'proposedPln', 'plnAction', 'plnChangePct', 'plnPriceOrigin'];
  await writeFile(path.join(outputDir, 'suggestions.csv'), csv([fields, ...allVariantRows.map((r) => [
    r.handle, r.product, r.variantId, r.variant, r.cjProductId, r.cjProduct, r.cjVariantSku, r.cjVariant,
    r.matchBasis, r.evidence, money(r.productUsd), money(r.shippingUsd), r.shippingService, r.shippingDays,
    money(r.landedUsd), money(r.currentGbp), money(r.proposedGbp), r.gbpDecision.action, r.gbpDecision.changePct,
    money(r.currentPln), money(r.proposedPln), r.plnDecision?.action, r.plnDecision?.changePct, r.plnPriceOrigin,
  ])]));
  const summaryFields = ['handle', 'title', 'status', 'variantCount', 'pricedVariants', 'bestCjTitle', 'bestCjSku', 'bestTitleScore', 'errors'];
  await writeFile(path.join(outputDir, 'products.csv'), csv([summaryFields, ...results.map((p) => [
    p.handle, p.title, p.status, p.variantCount, p.variantRows.length, p.candidates[0]?.title,
    p.candidates[0]?.sku, p.candidates[0]?.titleScore, p.errors.join('; '),
  ])]));
  console.log(JSON.stringify({ outputDir, counts: output.counts, fx: output.fx }, null, 2));
}

await main();
