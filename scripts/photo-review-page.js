// Builds review.html for a photo-replacements folder: each original next to its remake, with
// Approve and Reject choices and a button that copies the decisions to paste back to Claude.
//
//   node scripts/photo-review-page.js stores/<store>/photo-replacements/<folder>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const folder = path.resolve(process.argv[2] ?? '');
const items = JSON.parse(fs.readFileSync(path.join(folder, 'items.json'), 'utf8'));
const results = fs.existsSync(path.join(folder, 'results.json'))
  ? JSON.parse(fs.readFileSync(path.join(folder, 'results.json'), 'utf8')) : {};
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const name = (n) => String(n).padStart(2, '0');

function size(file) {
  try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
    const [w, h] = [/pixelWidth: (\d+)/, /pixelHeight: (\d+)/].map((re) => Number(re.exec(out)?.[1]));
    return { w, h };
  } catch { return null; }
}

const LABELS = { wrong: 'Wrong product', icon: 'Icon or sticker', text: 'Supplier text', brand: 'Brand or label', collage: 'Collage', background: 'Background', zoom: 'Zoom', size: 'Low resolution' };

function changes(item) {
  if (item.fixes) {
    return [
      ...(item.problems ?? []).filter((p) => p.type !== 'size').map((p) => `${LABELS[p.type] ?? p.type}: ${p.message}`),
      ...(item.lowRes ? ['Made sharp and high-resolution.'] : []),
      ...(item.references?.length ? [`Used a reference: ${item.references.map((r) => r.description).join(' ')}`] : []),
      item.variantLinks ? `Linked to ${item.variantLinks} variants. The links will be kept.` : null,
    ].filter(Boolean);
  }
  return [
    item.overlay ? `Removed ${item.overlay.split('. ')[0]}.` : null,
    item.face ? 'New invented model. Pose, clothes and crop kept.' : null,
    item.collage ? 'Every view or panel kept.' : null,
    item.variantLinks ? `Linked to ${item.variantLinks} variants. The links will be kept.` : null,
  ].filter(Boolean);
}

const rows = items.map((item) => {
  const after = path.join(folder, 'after', `${name(item.n)}.png`);
  const done = fs.existsSync(after);
  const dims = done ? size(after) : null;
  const notes = changes(item);
  return `
<section id="p${item.n}" data-n="${item.n}">
  <header>
    <h2>${item.n}. ${esc(item.title)}${item.id ? ` <span class="id">photo ${esc(item.id)}</span>` : ''}</h2>
    <p class="meta">Photo ${item.position} of ${item.of}</p>
  </header>
  <div class="pair">
    <figure><a href="before/${name(item.n)}.jpg" target="_blank"><img src="before/${name(item.n)}.jpg" alt="Original photo ${item.n}" loading="lazy"></a>
      <figcaption>Before${item.width ? ` · ${item.width} × ${item.height}px` : ''}</figcaption></figure>
    <figure>${done
      ? `<a href="after/${name(item.n)}.png" target="_blank"><img src="after/${name(item.n)}.png" alt="New photo ${item.n}" loading="lazy"></a>
      <figcaption>After · ${dims ? `${dims.w} × ${dims.h}px` : ''}</figcaption>`
      : `<div class="missing">Not created${results[item.n]?.error ? `: ${esc(results[item.n].error)}` : ''}</div>`}</figure>
  </div>
  ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
  ${item.review ? `<p class="check"><strong>Claude's check:</strong> ${esc(item.review)}</p>` : ''}
  ${done ? `<div class="choice" role="radiogroup" aria-label="Decision for photo ${item.n}">
    <label><input type="radio" name="d${item.n}" value="approve"> Approve</label>
    <label><input type="radio" name="d${item.n}" value="reject"> Reject</label>
    <input type="text" class="note" placeholder="Note (optional), e.g. logo changed" aria-label="Note for photo ${item.n}">
  </div>` : ''}
</section>`;
});

const removals = fs.existsSync(path.join(folder, 'removals.json')) ? JSON.parse(fs.readFileSync(path.join(folder, 'removals.json'), 'utf8')) : [];
// Shopify's image CDN, or the same CDN on a shop's own address (photos of public pages).
const cdn = (url) => {
  try {
    const u = new URL(url);
    const shopify = u.protocol === 'https:' && (u.hostname === 'cdn.shopify.com' || u.pathname.startsWith('/cdn/shop/'));
    return shopify ? (u.searchParams.set('width', '360'), u.href) : null;
  } catch { return null; }
};
// The removal previews' own shop addresses, so the page loads only those.
const imageSources = [...new Set(['https://cdn.shopify.com', ...removals.map((r) => cdn(r.url)).filter(Boolean).map((u) => new URL(u).origin)])].join(' ');
const removalHtml = removals.length ? `
<section class="removals">
  <h2>Photos to take off (${removals.length})</h2>
  <p class="meta">You chose Remove for these. They'll be taken off their products in the same swap and stay in Shopify Files.</p>
  <div class="grid">${removals.map((r) => `<figure>${cdn(r.url) ? `<img src="${esc(cdn(r.url))}" alt="Photo ${esc(r.id)}" loading="lazy">` : ''}<figcaption>Photo ${esc(r.id)} · ${esc(r.title)}</figcaption></figure>`).join('')}</div>
</section>` : '';

const created = items.filter((i) => fs.existsSync(path.join(folder, 'after', `${name(i.n)}.png`))).length;
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: ${imageSources}; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Photo replacements to review</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 1200px; padding: 24px 24px 140px; color: #1c1c1c; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  .meta { color: #666; margin: 0; }
  section { border-top: 1px solid #ddd; padding: 20px 0; }
  section.approve { background: #f1faf3; } section.reject { background: #fdf2f2; }
  h2 { font-size: 17px; margin: 0; }
  .id { background: #ffe600; font-size: 12px; padding: 1px 6px; border-radius: 4px; margin-left: 6px; vertical-align: middle; }
  .removals .grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
  .removals img { max-height: 200px; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 12px; }
  figure { margin: 0; }
  img, .missing { width: 100%; max-height: 520px; object-fit: contain; background: #f3f3f3; border-radius: 6px; display: block; }
  .missing { height: 300px; display: grid; place-items: center; color: #a33; padding: 12px; box-sizing: border-box; }
  figcaption { font-size: 13px; color: #555; margin-top: 4px; }
  .notes { margin: 10px 0 0; padding-left: 20px; font-size: 14px; }
  .check { margin: 8px 0 0; padding: 6px 10px; background: #fff7e0; border-radius: 6px; font-size: 14px; }
  .choice { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; margin-top: 10px; }
  .note { flex: 1; min-width: 220px; padding: 6px 8px; font: inherit; }
  .bar { position: fixed; left: 0; right: 0; bottom: 0; background: #fff; border-top: 1px solid #ccc; padding: 12px 24px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  button { font: inherit; padding: 8px 14px; border-radius: 6px; border: 1px solid #888; background: #fff; cursor: pointer; }
  button.primary { background: #1c1c1c; color: #fff; border-color: #1c1c1c; }
  textarea { width: 100%; height: 60px; font: 13px monospace; }
  @media (max-width: 700px) { .pair { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<h1>Photo replacements to review</h1>
<p class="meta">${created} of ${items.length} photos on BLANK19's copied products were remade with Codex${items.some((i) => i.fixes) ? ', with the fixes listed under each' : ''}. Nothing has been changed in Shopify.
Click a photo to open it at full size. Check prints, logos, lettering, stitching, colours and hands.</p>
${rows.join('\n')}
${removalHtml}
<div class="bar">
  <span id="count"></span>
  <button type="button" id="all">Approve all not chosen</button>
  <button type="button" class="primary" id="copy">Copy my decisions</button>
  <textarea id="out" readonly aria-label="Your decisions" hidden></textarea>
</div>
<script>
  const sections = [...document.querySelectorAll('section[data-n]')];
  const choice = (s) => s.querySelector('input[type=radio]:checked')?.value;
  function update() {
    let a = 0, r = 0, open = 0;
    for (const s of sections) {
      const c = choice(s); s.className = c || '';
      if (!s.querySelector('input[type=radio]')) continue;
      if (c === 'approve') a++; else if (c === 'reject') r++; else open++;
    }
    document.getElementById('count').textContent = a + ' approved · ' + r + ' rejected · ' + open + ' to choose';
  }
  document.addEventListener('change', update);
  document.getElementById('all').onclick = () => {
    for (const s of sections) if (!choice(s)) { const i = s.querySelector('input[value=approve]'); if (i) i.checked = true; }
    update();
  };
  document.getElementById('copy').onclick = async () => {
    const list = (v) => sections.filter((s) => choice(s) === v).map((s) => s.dataset.n);
    const notes = sections.map((s) => [s.dataset.n, s.querySelector('.note')?.value.trim()]).filter(([, t]) => t)
      .map(([n, t]) => n + ': ' + t);
    const text = ['approve photos ' + (list('approve').join(', ') || 'none'), 'reject photos ' + (list('reject').join(', ') || 'none'),
      ...(notes.length ? ['notes: ' + notes.join('; ')] : [])].join('\\n');
    const out = document.getElementById('out'); out.hidden = false; out.value = text;
    try { await navigator.clipboard.writeText(text); document.getElementById('copy').textContent = 'Copied'; } catch { out.select(); }
  };
  update();
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(folder, 'review.html'), html);
console.log(`review.html: ${created} of ${items.length} photos`);
