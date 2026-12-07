#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const input = process.argv[2];
if (!input) throw new Error('Usage: node scripts/cj-audit-review.js path/to/audit.json');
const audit = JSON.parse(await readFile(input, 'utf8'));
const escape = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const products = [...audit.products].sort((a, b) => (b.candidates[0]?.titleScore || 0) - (a.candidates[0]?.titleScore || 0));
const cards = products.map((p) => `<article class="card">
  <header><span class="index">${escape(p.status)}</span><h2><a href="https://${escape(audit.shopDomain)}/products/${escape(p.handle)}" target="_blank" rel="noopener">${escape(p.title)}</a></h2><p>${escape(p.variantCount)} Shopify variants · ${escape(p.variantRows.length)} priced</p></header>
  <div class="comparison"><div class="shop"><strong>Shopify</strong>${p.shopifyImageUrl ? `<img loading="lazy" src="${escape(p.shopifyImageUrl)}" alt="Shopify product">` : '<span>No image</span>'}</div>
  ${(p.candidates || []).slice(0, 3).map((c) => `<div class="candidate"><strong>CJ candidate · ${Math.round(c.titleScore * 100)}% title overlap</strong><img loading="lazy" src="${escape(c.imageUrl)}" alt="CJ candidate"><p>${escape(c.title)}</p><small>${escape(c.sku)}</small></div>`).join('')}</div>
  <p class="source">Sansoti source: <a href="${escape(p.sourceUrl)}" target="_blank" rel="noopener">${escape(p.sourceUrl)}</a></p>
  ${p.variantRows.length ? `<details><summary>Quoted variants</summary><pre>${escape(JSON.stringify(p.variantRows.map((v) => ({ variant: v.variant, cjSku: v.cjVariantSku, landedUsd: v.landedUsd, currentGbp: v.currentGbp, proposedGbp: v.proposedGbp, currentPln: v.currentPln, proposedPln: v.proposedPln, basis: v.matchBasis })), null, 2))}</pre></details>` : ''}
</article>`).join('\n');
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CJ candidate review — ${escape(audit.store)}</title>
<style>body{font:16px/1.45 system-ui,sans-serif;margin:0;background:#f5f4f0;color:#242321}main{max-width:1300px;margin:auto;padding:28px}h1{font-size:2rem;margin-bottom:8px}.note{background:#fff3d7;border:1px solid #ecd79e;padding:14px;border-radius:8px}.card{background:white;border:1px solid #dedbd3;border-radius:12px;margin:22px 0;padding:18px;box-shadow:0 2px 7px #0000000a}.card header p{color:#666;margin:3px 0 12px}.card h2{margin:5px 0;font-size:1.2rem}.index{font-size:.75rem;text-transform:uppercase;letter-spacing:.08em;color:#805a2b}.comparison{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.comparison>div{border:1px solid #eee;padding:10px;border-radius:8px;min-width:0}.comparison img{width:100%;height:190px;object-fit:contain;background:#fafafa;display:block;margin:8px 0}.comparison p{margin:5px 0}.source{overflow-wrap:anywhere;font-size:.85rem;color:#666}a{color:#5a3b1c}pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:750px){.comparison{grid-template-columns:repeat(2,minmax(0,1fr))}.comparison img{height:130px}}</style>
<main><h1>CJ candidate review · ${escape(audit.store)}</h1><p>${escape(audit.generatedAt)} · ${escape(audit.counts.products)} products · ${escape(audit.counts.variants)} variants</p>
<p class="note"><strong>Search results are not verified product matches.</strong> Compare product shape, material, size, pack count and colour before adding a confirmed SKU mapping or changing a Shopify price. A title overlap percentage is only a text score.</p>${cards}</main></html>`;
const output = path.join(path.dirname(input), 'candidate-review.html');
await writeFile(output, html);
console.log(output);
