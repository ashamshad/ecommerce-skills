import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewItems, reviewPageHtml, suggest, zoomFromBox } from '../lib/product-copy/photo-review.js';

const box = (top, bottom, left, right) => ({ top, bottom, left, right, height: bottom - top, width: right - left });

test('judges zoom from the box around the product', () => {
  assert.equal(zoomFromBox(box(0.08, 0.92, 0.2, 0.8)), null);
  assert.match(zoomFromBox(box(0.2, 0.8, 0.25, 0.75)), /^Further away: the product fills 60%/);
  assert.match(zoomFromBox(box(0, 0.9, 0.1, 0.9)), /touches the edge/);
  assert.match(zoomFromBox(box(0.02, 0.97, 0.1, 0.9)), /^Closer: the product fills 95%/);
  assert.equal(zoomFromBox(null), null);
});

test('suggests removing other products and supplier pages, remaking other problems', () => {
  assert.equal(suggest([{ type: 'wrong' }]), 'remove');
  assert.equal(suggest([{ type: 'collage' }, { type: 'text' }]), 'remove');
  assert.equal(suggest([{ type: 'collage' }]), 'remake');
  assert.equal(suggest([]), 'keep');
});

test('combines code checks with Claude notes, preferring the measurement for size-only zoom notes', () => {
  const products = [{ handle: 'tee', title: 'Tee', files: ['https://cdn.shopify.com/1.jpg', 'https://cdn.shopify.com/2.jpg', 'https://cdn.shopify.com/3.jpg'],
    issues: [{ position: 3, problems: ['Low resolution: 600 × 600px.'] }] }];
  const backgrounds = [
    { handle: 'tee', position: 1, verdict: 'other plain background', mean: [255, 255, 255], box: box(0.1, 0.9, 0.2, 0.8) },
    { handle: 'tee', position: 2, verdict: 'light grey', mean: [236, 236, 236], box: box(0.25, 0.75, 0.3, 0.7) },
    { handle: 'tee', position: 3, verdict: 'scene' },
  ];
  const visual = [
    { handle: 'tee', position: 1, zoom: 'The T-shirt touches the edges, closer than the BLANK19 framing.', icon: 'Fire icon.' },
    { handle: 'tee', position: 2, kind: 'detail' },
  ];
  const [item] = reviewItems(products, backgrounds, visual);
  const [one, two, three] = item.photos;
  assert.deepEqual(one.problems.map((p) => p.type), ['icon', 'background']);
  assert.equal(one.id, '1-1');
  assert.equal(one.suggestion, 'remake');
  assert.deepEqual(two.problems, []);
  assert.equal(two.detail, true);
  assert.equal(two.suggestion, 'keep');
  assert.deepEqual(three.problems.map((p) => p.type), ['size']);

  const html = reviewPageHtml([{ ...item, title: '<b>Tee</b>' }, { ...item, number: 2, title: 'Bad', photos: [{ ...one, url: 'https://evil.example.com/x.jpg' }] }],
    { title: 'Review', storageKey: 'k' });
  assert.ok(html.includes('&lt;b&gt;Tee&lt;/b&gt;'));
  assert.ok(!html.includes('evil.example.com'));
  assert.ok(html.includes('<option value="remake" selected>Remake (suggested)</option>'));
  assert.ok(html.includes('4 photos on 2 products. 3 have something to check'));
});

test('lifestyle photos keep their background and framing, but their other problems stay', () => {
  const products = [{ handle: 'h', title: 'T', files: ['a', 'b'], issues: [] }];
  const backgrounds = [
    { handle: 'h', position: 1, verdict: 'other plain background', mean: [255, 255, 255], box: { top: 0, bottom: 1, left: 0.3, right: 0.7, height: 1, width: 0.4 } },
    { handle: 'h', position: 2, verdict: 'other plain background', mean: [255, 255, 255] },
  ];
  const visual = [
    { handle: 'h', position: 1, kind: 'worn', background: 'On a street.', brand: 'Adidas shoes.' },
    { handle: 'h', position: 2, kind: 'product', background: 'On a floor.' },
  ];
  const [worn, product] = reviewItems(products, backgrounds, visual)[0].photos;
  assert.deepEqual(worn.problems.map((p) => p.type), ['brand']);
  assert.deepEqual(product.problems.map((p) => p.type), ['background', 'background']);
});
