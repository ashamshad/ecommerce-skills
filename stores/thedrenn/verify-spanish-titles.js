#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseCsv } from '../../lib/csv.js';

const base = new URL('./reports/spanish-title-audit/', import.meta.url);
const [header, ...records] = parseCsv(await readFile(new URL('title-review.csv', base), 'utf8'));
const rows = records.map(record => Object.fromEntries(header.map((key, i) => [key, record[i]])));
const results = [];
let index = 0;
async function worker() {
  while (index < rows.length) {
    const row = rows[index++];
    const url = `${row.productUrl}.js`;
    try {
      let response;
      for (let attempt = 0; attempt < 4; attempt++) {
        response = await fetch(url, { headers: { Accept: 'application/json' } });
        if (response.status !== 429) break;
        await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const product = await response.json();
      results.push({ url: row.productUrl, expected: row.proposedSpanishTitle,
        observed: product.title, match: product.title === row.proposedSpanishTitle });
    } catch (error) {
      results.push({ url: row.productUrl, expected: row.proposedSpanishTitle,
        error: error.message, match: false });
    }
  }
}
await Promise.all(Array.from({ length: 2 }, worker));
results.sort((a, b) => a.url.localeCompare(b.url));
const report = { checkedAt: new Date().toISOString(), total: rows.length,
  matched: results.filter(r => r.match).length, mismatches: results.filter(r => !r.match) };
const path = new URL('storefront-verification.json', base);
await writeFile(path, JSON.stringify({ ...report, results }, null, 2));
console.log(JSON.stringify({ total: report.total, matched: report.matched,
  mismatches: report.mismatches, output: path.pathname }));
if (report.mismatches.length) process.exitCode = 1;
