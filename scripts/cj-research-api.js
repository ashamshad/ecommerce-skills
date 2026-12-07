#!/usr/bin/env node
import http from 'node:http';
import { CjClient } from '../lib/cj/client.js';
import { landedCostUsd, recommendPrice } from '../lib/cj/pricing.js';
import { ecbRates, usdTo } from '../lib/cj/fx.js';
import { loadStoreCatalog } from '../lib/cj/shopify-catalog.js';
import { getAccount } from '../lib/config.js';

const port = Number(process.env.CJ_RESEARCH_PORT || 8787);
const host = process.env.CJ_RESEARCH_HOST || '127.0.0.1';
const apiToken = process.env.CJ_RESEARCH_API_TOKEN;
if (!process.env.CJ_API_KEY) throw new Error('CJ_API_KEY is required in .env');
if (host !== '127.0.0.1' && host !== '::1' && !apiToken) throw new Error('CJ_RESEARCH_API_TOKEN required for non-loopback binding');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
const cj = new CjClient({ apiKey: process.env.CJ_API_KEY });
let fxCache;
async function currentFx() {
  if (!fxCache || Date.now() - fxCache.loadedAt > 6 * 60 * 60 * 1000) fxCache = { ...(await ecbRates()), loadedAt: Date.now() };
  return fxCache;
}

function reply(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  try {
    if (apiToken && req.headers.authorization !== `Bearer ${apiToken}`) return reply(res, 401, { error: 'Unauthorized' });
    if (req.method !== 'GET') return reply(res, 405, { error: 'Method not allowed' });
    const url = new URL(req.url, `http://${req.headers.host || host}`);
    const parts = url.pathname.split('/').filter(Boolean);
    if (url.pathname === '/health') return reply(res, 200, { ok: true, service: 'cj-research', version: 1 });
    if (url.pathname === '/v1/cj/image-search') {
      const imageUrl = url.searchParams.get('url');
      if (!imageUrl) return reply(res, 400, { error: 'Public image url is required' });
      try { return reply(res, 200, { imageUrl, products: await cj.searchByImage(imageUrl) }); }
      catch (error) {
        if (error.code === 401) return reply(res, 403, { error: 'CJ image search requires account Level 3 or above', cjCode: 401 });
        throw error;
      }
    }
    if (parts[0] !== 'v1' || parts[1] !== 'stores' || !parts[2]) return reply(res, 404, { error: 'Route not found' });
    const store = parts[2];
    if (!/^[a-z0-9_-]+$/.test(store)) return reply(res, 400, { error: 'Invalid store key' });
    getAccount(store, 'shopify');
    if (parts[3] === 'catalog' && parts.length === 4) {
      const collection = url.searchParams.get('collection');
      const sourceHost = url.searchParams.get('sourceHost') || undefined;
      if (!collection || !/^[a-z0-9-]+$/.test(collection)) return reply(res, 400, { error: 'Valid collection is required' });
      const catalog = await loadStoreCatalog(store, { collectionHandle: collection, sourceHost });
      return reply(res, 200, { store, currency: catalog.currency, products: catalog.products.map((p) => ({
        id: p.id, handle: p.handle, title: p.title, status: p.status, sourceUrl: p.sourceUrl?.value,
        imageUrl: p.featuredMedia?.image?.url,
        variants: p.variants.nodes.map((v) => ({ id: v.id, title: v.title, sku: v.sku,
          price: Number(v.price), compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null,
          selectedOptions: v.selectedOptions })),
      })) });
    }
    if (parts[3] === 'cj' && parts[4] === 'search' && parts.length === 5) {
      const keyword = url.searchParams.get('q');
      if (!keyword) return reply(res, 400, { error: 'q is required' });
      return reply(res, 200, { store, query: keyword, ...(await cj.search(keyword, {
        size: Number(url.searchParams.get('size') || 20), page: Number(url.searchParams.get('page') || 1),
      })) });
    }
    if (parts[3] === 'cj' && parts[4] === 'image-search' && parts.length === 5) {
      const imageUrl = url.searchParams.get('url');
      if (!imageUrl) return reply(res, 400, { error: 'Public image url is required' });
      try { return reply(res, 200, { store, imageUrl, products: await cj.searchByImage(imageUrl) }); }
      catch (error) {
        if (error.code === 401) return reply(res, 403, { error: 'CJ image search requires account Level 3 or above', cjCode: 401 });
        throw error;
      }
    }
    if (parts[3] === 'cj' && parts[4] === 'product' && parts[5] && parts.length === 6) {
      const product = await cj.product(parts[5]);
      return reply(res, 200, { store, product: {
        id: product.pid, sku: product.productSku, title: product.productNameEn,
        imageUrl: product.bigImage,
        variants: (product.variants || []).map((v) => ({ id: v.vid, sku: v.variantSku,
          options: v.variantKey, productPriceUsd: Number(v.variantSellPrice), weightGrams: Number(v.variantWeight) })),
      } });
    }
    if (parts[3] === 'cj' && parts[4] === 'quote' && parts[5] && parts.length === 6) {
      const destination = url.searchParams.get('destination')?.toUpperCase();
      const origin = (url.searchParams.get('origin') || 'CN').toUpperCase();
      const service = url.searchParams.get('service');
      const currency = url.searchParams.get('currency')?.toUpperCase();
      const multiplier = Number(url.searchParams.get('multiplier') || 3);
      if (!/^[A-Z]{2}$/.test(destination || '') || !/^[A-Z]{2}$/.test(origin)) return reply(res, 400, { error: 'ISO destination and origin required' });
      if (currency && !/^[A-Z]{3}$/.test(currency)) return reply(res, 400, { error: 'Invalid currency' });
      if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 20) return reply(res, 400, { error: 'Invalid multiplier' });
      const product = await cj.product(parts[5]);
      const variant = (product.variants || []).find((v) => v.variantSku === parts[5] || v.vid === parts[5]);
      if (!variant) return reply(res, 404, { error: 'CJ variant not found' });
      const options = await cj.freight({ vid: variant.vid, destinationCountry: destination, originCountry: origin });
      const fx = currency ? await currentFx() : null;
      const exchangeRate = currency ? usdTo(currency, fx) : null;
      return reply(res, 200, { store, variantSku: variant.variantSku, productPriceUsd: Number(variant.variantSellPrice),
        destination, origin, quoteType: 'estimate',
        ...(currency ? { priceModel: { currency, multiplier, fxDate: fx.date, usdToCurrency: exchangeRate, fxSource: fx.source } } : {}),
        options: options.filter((o) => !service || o.service === service).map((o) => {
          const landedUsd = landedCostUsd(Number(variant.variantSellPrice), o.shippingUsd);
          return { ...o, landedCostUsd: landedUsd,
            ...(currency ? { suggestedPrice: recommendPrice({ landedUsd, usdToCurrency: exchangeRate,
              multiplier, charmEnding: currency === 'PLN' ? 0.99 : 0.95 }) } : {}) };
        }) });
    }
    return reply(res, 404, { error: 'Route not found' });
  } catch (error) {
    const status = error.status === 429 ? 429 : error.status >= 500 ? 502 : /required|invalid|must be/i.test(error.message) ? 400 : 502;
    return reply(res, status, { error: error.message.replace(/CJ-Access-Token|apiKey/gi, '[redacted]') });
  }
});
server.listen(port, host, () => console.log(`CJ research API listening on http://${host}:${port}`));
