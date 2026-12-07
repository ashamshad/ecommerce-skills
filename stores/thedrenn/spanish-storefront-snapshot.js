#!/usr/bin/env node
// Read-only public storefront snapshot. Used when the Admin app lacks read_translations.
import { readFile, writeFile } from 'node:fs/promises';

const base = new URL('./reports/spanish-title-audit/', import.meta.url);
const source = JSON.parse(await readFile(new URL('shopify-catalog.json', base), 'utf8'));
const products = source.products.filter(p => p.status === 'ACTIVE');
const results = [];
let index = 0;
async function worker() {
  while (index < products.length) {
    const product = products[index++];
    const url = `https://thedrenn.com/es/products/${encodeURIComponent(product.handle)}.js`;
    try {
      let response;
      for (let attempt = 0; attempt < 4; attempt++) {
        response = await fetch(url, { headers: { 'Accept': 'application/json' } });
        if (response.status !== 429) break;
        await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const item = await response.json();
      results.push({ id: product.id, handle: product.handle, sourceTitle: product.title,
        spanishTitle: item.title, spanishDescription: item.description,
        sourceType: product.productType, vendor: product.vendor,
        variants: item.variants?.map(v => ({ title: v.title, options: [v.option1, v.option2, v.option3].filter(Boolean) })) ?? [],
        url: `https://thedrenn.com/es/products/${encodeURIComponent(product.handle)}` });
    } catch (error) {
      results.push({ id: product.id, handle: product.handle, sourceTitle: product.title, error: error.message, url });
    }
  }
}
await Promise.all(Array.from({ length: 2 }, worker));
results.sort((a, b) => a.sourceTitle.localeCompare(b.sourceTitle));
const snapshot = { capturedAt: new Date().toISOString(), productCount: results.length, products: results };
await writeFile(new URL('spanish-storefront.json', base), JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify({ capturedAt: snapshot.capturedAt, productCount: results.length,
  errors: results.filter(p => p.error).length, spanishTitles: results.filter(p => p.spanishTitle).length,
  output: new URL('spanish-storefront.json', base).pathname }));
