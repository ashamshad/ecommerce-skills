// Builds review.html for a CJ cost plan: every product and variant with its new Cost per item.
//   node scripts/cogs-review-page.js stores/<store>/cogs/<date>/cogs-plan.json
import fs from 'node:fs';
import path from 'node:path';

const planFile = path.resolve(process.argv[2] ?? '');
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const gbp = (n) => (n === null || n === undefined ? '–' : `£${Number(n).toFixed(2)}`);
const usd = (n) => `$${Number(n).toFixed(2)}`;
const safeImage = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'cdn.shopify.com' ? (u.searchParams.set('width', '160'), u.href) : null; } catch { return null; } };
const HOW = { order: 'Exact (from an order)', 'same CJ product': 'Exact (same CJ product)', 'same size': 'Same size, another colour', estimate: 'Estimated' };

const products = new Map();
for (const row of plan.rows) products.set(row.productId, [...(products.get(row.productId) ?? []), row]);
const exact = plan.rows.filter((r) => r.via !== 'estimate').length;
const sameSize = plan.rows.filter((r) => r.via === 'same size').length;
const sections = [...products.values()].map((rows) => {
  const first = rows[0];
  const img = safeImage(first.image);
  const costs = rows.map((r) => r.cost.total);
  const estimated = rows.filter((r) => r.via === 'estimate').length;
  return `<details><summary>${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}<span><strong>${esc(first.product)}</strong><br>
    ${rows.length} variants · ${gbp(Math.min(...costs))}${Math.min(...costs) !== Math.max(...costs) ? `–${gbp(Math.max(...costs))}` : ''}${estimated ? ` · <em>${estimated} estimated</em>` : ''}</span></summary>
  <table><thead><tr><th>Variant</th><th>How</th><th>CJ variant</th><th>Product</th><th>Shipping</th><th>Fee</th><th>Total (USD)</th><th>Cost now</th><th>New cost</th></tr></thead><tbody>
  ${rows.map((r) => `<tr class="${r.via === 'estimate' ? 'est' : ''}"><td>${esc(r.variant)}</td><td>${esc(HOW[r.via])}${r.basis ? `<br><small>${esc(r.basis)}</small>` : ''}</td>
    <td>${esc(r.cjKey ?? '–')}</td><td>${usd(r.cost.priceUsd)}</td><td>${usd(r.cost.shippingUsd)}</td><td>${usd(r.cost.feeUsd)}</td><td>${usd(r.cost.totalUsd)}</td>
    <td>${gbp(r.before)}</td><td><strong>${gbp(r.cost.total)}</strong></td></tr>`).join('')}
  </tbody></table></details>`;
});
const unmatched = plan.unmatched.length ? `<h2>No cost set (${plan.unmatched.length})</h2><ul>${plan.unmatched.map((u) => `<li>${esc(u.product)}: ${esc(u.variant)} (${esc(u.reason)})</li>`).join('')}</ul>` : '';
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://cdn.shopify.com; style-src 'unsafe-inline'">
<title>Cost per item from CJ: ${esc(plan.store)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:1200px;margin:0 auto;padding:24px;color:#1c1c1c}h1{font-size:22px;margin:0 0 6px}
.meta{color:#555}details{border-top:1px solid #ddd;padding:8px 0}summary{display:flex;gap:12px;align-items:center;cursor:pointer}summary img{width:56px;height:56px;object-fit:cover;border-radius:6px}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13px}th,td{border-bottom:1px solid #eee;padding:4px 6px;text-align:left}th{background:#f6f6f6}tr.est td{background:#fffaf0}small{color:#777}</style></head><body>
<h1>Cost per item from CJ: ${esc(plan.store)}</h1>
<p class="meta">${plan.rows.length} variants on ${products.size} products · ${exact - sameSize} exact, ${sameSize} from the same size in another colour, ${plan.rows.length - exact} estimated (shaded) · Approval code <code>${esc(plan.approvalCode)}</code></p>
<p class="meta">Cost = CJ's current product price + CJ shipping to ${esc(plan.country)} (Ordinary S, else EQ Ordinary) at ${Math.round(plan.rules.shippingShare * 100)}% of CJ's quote, as this account is charged + CJ's $${plan.rules.orderFeeUsd.toFixed(2)} order fee.
Converted at $1 = £${plan.rate.usdTo} (${esc(plan.rate.date)}, ${esc(plan.rate.source)}). Colours of the same size cost the same, so a colour that hasn't sold uses the same size in another colour. Estimated variants have no matched variant of the same size, so they use the highest cost of the same colour, else of the whole product.</p>
${sections.join('\n')}
${unmatched}
</body></html>`;
fs.writeFileSync(path.join(path.dirname(planFile), 'review.html'), html);
console.log('review.html written');
