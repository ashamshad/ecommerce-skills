// Builds the photo review: every photo of the copied products with its problems from code checks
// (size, background, zoom) and from Claude's look at each photo (icons, supplier text, brands,
// collages, wrong product), a suggested choice, and a page to choose and add notes per photo.
import { escapeHtml } from './photo-report.js';

/** BLANK19's own light grey photos fill about 84% of the frame, measured on the longer side. */
export const ZOOM_TARGET = 0.84;
const TOO_FAR = 0.72;
const TOO_CLOSE = 0.92;

export const PROBLEM_LABELS = {
  wrong: 'Wrong product',
  icon: 'Icon or sticker',
  text: 'Supplier text',
  brand: 'Brand or label',
  collage: 'Collage',
  background: 'Background',
  zoom: 'Zoom',
  size: 'Low resolution or shape',
};

const percent = (share) => `${Math.round(share * 100)}%`;

/** The zoom problem of a product-only photo, from the box around the product, or null. */
export function zoomFromBox(box) {
  if (!box) return null;
  const fill = Math.max(box.height, box.width);
  const touches = box.top <= 0.01 || box.left <= 0.01 || box.bottom >= 0.99 || box.right >= 0.99;
  if (fill < TOO_FAR) return `Further away: the product fills ${percent(fill)} of the frame; BLANK19's photos fill about ${percent(ZOOM_TARGET)}.`;
  if (touches) return 'Closer: the product touches the edge of the frame.';
  if (fill > TOO_CLOSE) return `Closer: the product fills ${percent(fill)} of the frame; BLANK19's photos fill about ${percent(ZOOM_TARGET)}.`;
  return null;
}

// Claude's zoom notes on size alone give way to the measurement when there is one. Notes about
// several items, crops or angles stay, since a box can't see those.
const SIZE_ONLY = /^(The [\w-]+ (touches|nearly touches|is smaller|is small)|Jacket and shorts stacked)/;

/**
 * @param products the copied products, in order: [{ handle, title, adminUrl, files: [url], issues: [{ position, problems }] }]
 * @param backgrounds photo-backgrounds.cjs results: [{ handle, position, verdict, mean, box }]
 * @param visual Claude's notes: [{ handle, position, kind?, wrong?, icon?, text?, brand?, collage?, background?, zoom? }]
 */
export function reviewItems(products, backgrounds, visual, target = '#ececec') {
  const key = (handle, position) => `${handle}#${position}`;
  const measured = new Map(backgrounds.map((b) => [key(b.handle, b.position), b]));
  const seen = new Map(visual.map((v) => [key(v.handle, v.position), v]));
  return products.map((product, index) => ({
    ...product,
    number: index + 1,
    photos: product.files.map((url, i) => {
      const position = i + 1;
      const m = measured.get(key(product.handle, position));
      const v = seen.get(key(product.handle, position)) ?? {};
      const detail = v.kind === 'detail';
      // Lifestyle photos (someone wearing the product) keep their background and framing. Only
      // other problems, such as logos, text or low resolution, are fixed on them.
      const worn = v.kind === 'worn';
      const problems = [];
      const add = (type, message) => { if (message) problems.push({ type, message }); };
      add('wrong', v.wrong);
      add('icon', v.icon);
      add('text', v.text);
      add('brand', v.brand);
      add('collage', v.collage);
      if (!worn && m?.verdict === 'other plain background') add('background', `Plain background isn't light grey (${target}): ${m.mean ? `#${m.mean.map((c) => c.toString(16).padStart(2, '0')).join('')}` : 'another colour'}.`);
      if (!worn) add('background', v.background);
      // Lifestyle photos keep their framing too: the box would measure the person, not a product.
      if (!worn) {
        const boxZoom = detail ? null : zoomFromBox(m?.box);
        const keepNote = v.zoom && !(m?.box && SIZE_ONLY.test(v.zoom));
        add('zoom', keepNote ? v.zoom : boxZoom);
      }
      for (const issue of product.issues.filter((x) => x.position === position)) for (const p of issue.problems) add('size', p);
      return { id: `${index + 1}-${position}`, position, url, detail, problems, suggestion: suggest(problems) };
    }),
  }));
}

/** Remove photos of another product or supplier page sections; remake other problems; keep the rest. */
export function suggest(problems) {
  const types = new Set(problems.map((p) => p.type));
  if (types.has('wrong')) return 'remove';
  if (types.has('collage') && types.has('text')) return 'remove';
  return problems.length ? 'remake' : 'keep';
}

function safeImage(url, width) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'cdn.shopify.com') return null;
    if (width) parsed.searchParams.set('width', String(width));
    return parsed.href;
  } catch {
    return null;
  }
}

const CHOICES = [['keep', 'Keep'], ['remake', 'Remake'], ['remove', 'Remove']];

/** One page with every photo, a choice and a note each, and a button that copies the decisions. */
export function reviewPageHtml(items, { title, storageKey }) {
  const total = items.reduce((n, p) => n + p.photos.length, 0);
  const flagged = items.reduce((n, p) => n + p.photos.filter((ph) => ph.problems.length).length, 0);
  const counts = {};
  for (const p of items) for (const ph of p.photos) for (const t of new Set(ph.problems.map((x) => x.type))) counts[t] = (counts[t] ?? 0) + 1;
  const filters = Object.entries(PROBLEM_LABELS).filter(([t]) => counts[t])
    .map(([t, label]) => `<button type="button" data-filter="${t}">${escapeHtml(label)} (${counts[t]})</button>`).join('');

  const sections = items.map((p) => `
<section class="product" data-product="${p.number}">
  <h2>${p.number}. ${escapeHtml(p.title)}</h2>
  <p class="meta">${p.photos.length} photos${p.adminUrl ? ` · <a href="${escapeHtml(p.adminUrl)}" target="_blank" rel="noopener">Open in Shopify</a>` : ''}</p>
  <div class="grid">${p.photos.map((ph) => {
    const small = safeImage(ph.url, 360);
    const full = safeImage(ph.url);
    const types = [...new Set(ph.problems.map((x) => x.type))].join(' ');
    return `
    <figure class="photo${ph.problems.length ? ' flagged' : ''}" data-id="${ph.id}" data-types="${types}">
      <div class="img">${small ? `<a href="${escapeHtml(full)}" target="_blank" rel="noopener"><img src="${escapeHtml(small)}" alt="Photo ${ph.id}" loading="lazy"></a>` : '<span>No preview</span>'}
        <span class="tag">${ph.id}</span></div>
      <figcaption>
        ${ph.problems.length ? `<ul>${ph.problems.map((x) => `<li><strong>${escapeHtml(PROBLEM_LABELS[x.type])}:</strong> ${escapeHtml(x.message)}</li>`).join('')}</ul>`
          : `<p class="ok">${ph.detail ? 'Close-up. ' : ''}No problems found.</p>`}
        <label class="choice">Choice
          <select data-default="${ph.suggestion}" aria-label="Choice for photo ${ph.id}">
            ${CHOICES.map(([value, label]) => `<option value="${value}"${value === ph.suggestion ? ' selected' : ''}>${label}${value === ph.suggestion ? ' (suggested)' : ''}</option>`).join('')}
          </select></label>
        <textarea rows="2" placeholder="Note for this photo (optional)" aria-label="Note for photo ${ph.id}"></textarea>
      </figcaption>
    </figure>`;
  }).join('')}
  </div>
</section>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://cdn.shopify.com; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 15px/1.45 system-ui, sans-serif; margin: 0 auto; max-width: 1280px; padding: 0 24px 96px; color: #1c1c1c; }
  header.top { position: sticky; top: 0; background: #fff; border-bottom: 1px solid #ddd; padding: 12px 0; z-index: 2; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .meta { color: #666; margin: 4px 0 12px; }
  .bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .bar button { font: inherit; font-size: 13px; padding: 4px 10px; border: 1px solid #bbb; border-radius: 14px; background: #f6f6f6; cursor: pointer; }
  .bar button[aria-pressed="true"] { background: #1c1c1c; color: #fff; border-color: #1c1c1c; }
  .bar .copy { margin-left: auto; background: #0b57d0; color: #fff; border-color: #0b57d0; border-radius: 6px; padding: 6px 14px; }
  section.product { border-top: 1px solid #ddd; padding: 16px 0; }
  h2 { font-size: 17px; margin: 0; }
  .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  figure { margin: 0; border: 1px solid #e3e3e3; border-radius: 8px; padding: 8px; }
  figure.flagged { border-color: #e0a100; }
  .img { position: relative; }
  .img img, .img span:not(.tag) { width: 100%; aspect-ratio: 1; object-fit: contain; background: #f3f3f3; border-radius: 6px; display: block; }
  .tag { position: absolute; top: 6px; left: 6px; background: #ffe600; font-weight: 700; font-size: 12px; padding: 1px 6px; border-radius: 4px; }
  figcaption { font-size: 13px; margin-top: 6px; }
  figcaption ul { margin: 0 0 6px; padding-left: 18px; }
  .ok { color: #2b7a2b; margin: 0 0 6px; }
  .choice { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
  select, textarea { font: inherit; font-size: 13px; width: 100%; box-sizing: border-box; }
  .hidden { display: none; }
  #status { font-size: 13px; color: #2b7a2b; }
</style>
</head>
<body>
<header class="top">
  <h1>${escapeHtml(title)}</h1>
  <p class="meta">${total} photos on ${items.length} products. ${flagged} have something to check; the rest show "No problems found".
  Each photo has a suggested choice: Remake fixes what's listed (light grey #ececec background, the same zoom, no icons, supplier text or other brands);
  Remove takes the photo off the product. Your choices and notes are saved in this browser as you go.</p>
  <div class="bar">
    <button type="button" data-filter="all" aria-pressed="true">All photos</button>
    <button type="button" data-filter="flagged">Something to check (${flagged})</button>
    ${filters}
    <button type="button" class="copy" id="copy">Copy my choices</button>
    <span id="status" role="status"></span>
  </div>
</header>
${sections}
<script>
(() => {
  const KEY = ${JSON.stringify(storageKey)};
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  const photos = [...document.querySelectorAll('figure.photo')];
  for (const f of photos) {
    const s = saved[f.dataset.id];
    if (!s) continue;
    if (s.choice) f.querySelector('select').value = s.choice;
    if (s.note) f.querySelector('textarea').value = s.note;
  }
  const save = () => {
    const out = {};
    for (const f of photos) {
      const choice = f.querySelector('select').value;
      const note = f.querySelector('textarea').value.trim();
      if (choice !== f.querySelector('select').dataset.default || note) out[f.dataset.id] = { choice, note };
    }
    localStorage.setItem(KEY, JSON.stringify(out));
  };
  document.addEventListener('change', save);
  document.addEventListener('input', save);
  document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const f = b.dataset.filter;
    for (const p of photos) {
      const types = p.dataset.types.split(' ').filter(Boolean);
      const show = f === 'all' || (f === 'flagged' ? types.length > 0 : types.includes(f));
      p.classList.toggle('hidden', !show);
    }
    document.querySelectorAll('section.product').forEach((s) => s.classList.toggle('hidden', !s.querySelector('figure.photo:not(.hidden)')));
  }));
  document.getElementById('copy').addEventListener('click', async () => {
    const lines = { remake: [], remove: [], keep: [] };
    const notes = [];
    for (const f of photos) {
      const choice = f.querySelector('select').value;
      lines[choice].push(f.dataset.id);
      const note = f.querySelector('textarea').value.trim();
      if (note) notes.push(f.dataset.id + ': ' + note.replace(/\\s+/g, ' '));
    }
    const text = ['photo choices', 'remake: ' + (lines.remake.join(', ') || 'none'), 'remove: ' + (lines.remove.join(', ') || 'none'),
      'keep: ' + lines.keep.length + ' photos', ...(notes.length ? ['notes:', ...notes] : [])].join('\\n');
    try { await navigator.clipboard.writeText(text); document.getElementById('status').textContent = 'Copied. Paste it into Claude.'; }
    catch { prompt('Copy this and paste it into Claude:', text); }
  });
})();
</script>
</body>
</html>
`;
}
