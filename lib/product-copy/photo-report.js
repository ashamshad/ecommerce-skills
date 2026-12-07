// Writes the photo report as one HTML page. Product titles and photo links come from a store,
// so every value is escaped.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Only Shopify's own image links are shown, so the page never loads anything else. */
function safeImageUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'cdn.shopify.com' ? parsed.href : null;
  } catch {
    return null;
  }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function thumbnail(url) {
  const safe = safeImageUrl(url);
  if (!safe) return '<div class="missing">No preview</div>';
  const small = new URL(safe);
  small.searchParams.set('width', '240');
  return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener"><img src="${escapeHtml(small.href)}" alt="" loading="lazy"></a>`;
}

/**
 * @param {object} plan A copy plan with photoIssues on each product.
 * @param {object} results The apply results, if the copy has run, for links to the new products.
 */
export function photoReportHtml(plan, results = {}, { backgroundTarget } = {}) {
  const updated = new Map((plan.updates ?? []).map((u) => [u.handle, u]));
  // Products that were already in the target, and not copied by this tool, aren't listed.
  const listed = plan.products.filter((p) => p.photoIssues?.length && (!p.existing || updated.has(p.handle)));
  const rows = listed.map((p) => {
      const result = results[p.handle];
      const link = result?.adminUrl ?? (updated.has(p.handle) ? `https://admin.shopify.com/store/${plan.target.domain.replace(/\.myshopify\.com$/, '')}/products/${updated.get(p.handle).productId.split('/').pop()}` : null);
      const photos = p.photoIssues.map((issue) => `
        <figure>
          ${thumbnail(issue.url)}
          <figcaption><strong>Photo ${issue.position}</strong><br>${issue.problems.map(escapeHtml).join('<br>')}</figcaption>
        </figure>`).join('');
      return `
      <section>
        <h2>${escapeHtml(p.title)}</h2>
        <p class="meta">${p.photoIssues.length} of ${p.input.files.length} photos ·
          ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener">Open in ${escapeHtml(plan.target.name)}</a>` : 'Not copied yet'}</p>
        <div class="grid">${photos}</div>
      </section>`;
    });
  const total = listed.reduce((sum, p) => sum + p.photoIssues.length, 0);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://cdn.shopify.com; style-src 'unsafe-inline'">
<title>Photos to replace: ${escapeHtml(plan.source.name)} to ${escapeHtml(plan.target.name)}</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 1100px; padding: 24px; color: #1c1c1c; }
  h1 { font-size: 24px; margin-bottom: 4px; }
  section { border-top: 1px solid #ddd; padding: 16px 0; }
  h2 { font-size: 17px; margin: 0; }
  .meta { color: #666; margin: 4px 0 12px; }
  .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
  figure { margin: 0; }
  img, .missing { width: 100%; aspect-ratio: 1; object-fit: contain; background: #f3f3f3; border-radius: 6px; display: grid; place-items: center; color: #888; }
  figcaption { font-size: 13px; margin-top: 6px; }
  a { color: #0b57d0; }
</style>
</head>
<body>
<h1>Photos to replace</h1>
<p class="meta">${plural(total, 'photo')} on ${plural(rows.length, 'product')} copied from ${escapeHtml(plan.source.name)} to ${escapeHtml(plan.target.name)}.
Checked by code: size, shape and repeated files${backgroundTarget ? `, and product-only photos whose background isn't ${escapeHtml(backgroundTarget)} (photos in a scene aren't flagged)` : ''}. Blur, watermarks and supplier text aren't checked here.
Photos are numbered in their order on the product.</p>
${rows.join('\n') || '<p>No problems found.</p>'}
</body>
</html>
`;
}
