// Brings the plain light grey background of every remade photo in a folder to one exact colour,
// with a tone curve on the light tones (see lib/photo-replace/background-levels.js). Photos that
// aren't on plain light grey (scenes, white, close-ups, tinted) are left alone and listed.
// The originals are kept in after-before-levels/. Needs Playwright (run with NODE_PATH set).
//   node scripts/match-background.cjs <photo-replacements folder> [#ececec]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const LIB = path.join(__dirname, '..', 'lib', 'photo-replace', 'background-levels.js');

(async () => {
  const [dir, targetHex = '#ececec'] = process.argv.slice(2);
  if (!dir) { console.error('Needs the photo-replacements folder.'); process.exit(1); }
  const after = path.join(dir, 'after');
  const backup = path.join(dir, 'after-before-levels');
  fs.mkdirSync(backup, { recursive: true });
  const report = [];

  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  // The library is plain functions, so the page runs the same code the tests check.
  await page.addScriptTag({ content: fs.readFileSync(LIB, 'utf8').replace(/^export /gm, '') });
  for (const name of fs.readdirSync(after).filter((f) => f.endsWith('.png')).sort()) {
    // Always start from the untouched photo, so running twice gives the same result.
    const kept = path.join(backup, name);
    const original = fs.existsSync(kept) ? kept : path.join(after, name);
    const src = `data:image/png;base64,${fs.readFileSync(original).toString('base64')}`;
    const result = await page.evaluate(async ({ src, targetHex }) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const image = ctx.getImageData(0, 0, c.width, c.height);
      const measured = measureBackground(borderPixels(image.data, c.width, c.height));
      if (!isPlainLightGrey(measured)) return { changed: false, ...measured };
      const target = hexToRgb(targetHex);
      applyCurves(image.data, measured.median.map((from, i) => channelCurve(from, target[i])));
      ctx.putImageData(image, 0, 0);
      // Read back what the canvas will save, so the check is on the real result.
      const saved = c.toDataURL('image/png');
      const check = new Image(); check.src = saved; await check.decode();
      const c2 = document.createElement('canvas'); c2.width = c.width; c2.height = c.height;
      const ctx2 = c2.getContext('2d'); ctx2.drawImage(check, 0, 0);
      const now = measureBackground(borderPixels(ctx2.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
      return { changed: true, before: measured.median, after: now.median, png: saved.split(',')[1] };
    }, { src, targetHex });
    if (result.changed) {
      if (original !== kept) fs.copyFileSync(original, kept);
      fs.writeFileSync(path.join(after, name), Buffer.from(result.png, 'base64'));
      delete result.png;
    }
    report.push({ name, ...result });
  }
  await browser.close();
  fs.writeFileSync(path.join(dir, 'background-levels.json'), JSON.stringify({ target: targetHex, photos: report }, null, 2));
  const changed = report.filter((r) => r.changed);
  const want = targetHex.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
  const off = changed.filter((r) => r.after.some((v, i) => v !== want[i]));
  console.log(`${changed.length} photos moved to ${targetHex}; ${report.length - changed.length} left alone.${off.length ? ` Not exact: ${off.map((r) => `${r.name} ${r.after}`).join(', ')}.` : ''}`);
})();
