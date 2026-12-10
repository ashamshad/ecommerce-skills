// Checks product photos' backgrounds against a target colour, using the border of each photo.
// An even border means a product-only photo; it's flagged if it isn't the target colour.
// A varied border means a scene, which is left alone. For product-only photos it also measures
// the box around the product, as shares of the photo, so the zoom can be compared. Needs Playwright (run with NODE_PATH set
// to a node_modules that has it) and only reads Shopify's image links (cdn.shopify.com, or
// /cdn/shop/ on a shop's own address).
//   node scripts/photo-backgrounds.cjs <copy plan.json> <out.json> [#ececec]
const fs = require('fs');
const { chromium } = require('playwright');
const [planFile, outFile, target = '#ececec'] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const hex = target.replace('#', '');
const want = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const results = [];
  for (const product of plan.products.filter((p) => !p.existing)) {
    for (const [index, file] of product.input.files.entries()) {
      const url = new URL(file.originalSource);
      // Shopify's image CDN, or the same CDN on a shop's own address (copies of public pages).
      const shopifyImage = url.protocol === 'https:'
        && (url.hostname === 'cdn.shopify.com' || url.pathname.startsWith('/cdn/shop/'));
      if (!shopifyImage) continue;
      url.searchParams.set('width', '300');
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!response?.ok) { results.push({ handle: product.handle, title: product.title, position: index + 1, url: file.originalSource, error: 'download failed' }); continue; }
      const data = `data:${response.headers.get('content-type')};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
      const stats = await page.evaluate(async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, c.width, c.height);
        const band = Math.max(2, Math.round(Math.min(c.width, c.height) * 0.03));
        const px = [];
        for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
          if (x < band || y < band || x >= c.width - band || y >= c.height - band) { const i = (y * c.width + x) * 4; px.push([data[i], data[i + 1], data[i + 2]]); }
        }
        const mean = [0, 1, 2].map((k) => px.reduce((s, p) => s + p[k], 0) / px.length);
        const sd = Math.sqrt(px.reduce((s, p) => s + [0, 1, 2].reduce((t, k) => t + (p[k] - mean[k]) ** 2, 0) / 3, 0) / px.length);
        // The product is every pixel clearly unlike the border colour.
        let top = c.height, bottom = -1, left = c.width, right = -1;
        for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
          const i = (y * c.width + x) * 4;
          if (Math.abs(data[i] - mean[0]) + Math.abs(data[i + 1] - mean[1]) + Math.abs(data[i + 2] - mean[2]) > 45) {
            if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x;
          }
        }
        const r2 = (v) => Math.round(v * 100) / 100;
        const box = bottom < 0 ? null : { top: r2(top / c.height), bottom: r2((bottom + 1) / c.height), left: r2(left / c.width), right: r2((right + 1) / c.width),
          height: r2((bottom + 1 - top) / c.height), width: r2((right + 1 - left) / c.width) };
        return { mean: mean.map(Math.round), sd: Math.round(sd * 10) / 10, box };
      }, data);
      const plain = stats.sd < 14;
      const distance = Math.round(Math.sqrt(stats.mean.reduce((s, v, k) => s + (v - want[k]) ** 2, 0)));
      const verdict = !plain ? 'scene' : distance <= 14 ? 'light grey' : 'other plain background';
      const { box, ...colour } = stats;
      results.push({ handle: product.handle, title: product.title, position: index + 1, url: file.originalSource, ...colour, distance, verdict, ...(plain ? { box } : {}) });
    }
  }
  await browser.close();
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
  const count = results.reduce((a, r) => ({ ...a, [r.verdict ?? r.error]: (a[r.verdict ?? r.error] ?? 0) + 1 }), {});
  console.log(JSON.stringify(count));
})();
