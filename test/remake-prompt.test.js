import test from 'node:test';
import assert from 'node:assert/strict';
import { remakeFixes, remakePrompt } from '../lib/photo-replace/remake-prompt.js';

const problem = (type, message = 'x') => ({ type, message });

test('product-only photos get the light grey background and BLANK19 framing', () => {
  const f = remakeFixes({ problems: [problem('background'), problem('zoom'), problem('size')], productOnly: true, several: true });
  assert.equal(f.lowRes, true);
  assert.equal(f.reframe, true);
  assert.match(f.fixes[0], /plain, even light grey background, exactly #ececec/);
  assert.match(f.fixes[1], /Frame the products as one group in the centre, with the longest side filling about 84%/);
  assert.match(f.fixes[1], /Show every product whole/);
});

test('model photos get a studio backdrop, close-ups are not reframed', () => {
  const model = remakeFixes({ problems: [problem('background'), problem('zoom')], productOnly: false });
  assert.match(model.fixes[0], /studio backdrop/);
  assert.match(model.fixes[1], /the person wearing the product/);
  const detail = remakeFixes({ problems: [problem('background'), problem('zoom')], productOnly: true, detail: true });
  assert.equal(detail.reframe, false);
  assert.equal(detail.fixes.length, 1);
  assert.match(detail.fixes[0], /isn't the product/);
});

test('removes stickers over faces with an invented face, other icons, text and brands', () => {
  const f = remakeFixes({ problems: [problem('icon', "A heart sticker covers the model's face."), problem('icon', 'Fire icon.'), problem('text', 'Captions.'), problem('brand', 'Nike socks.'), problem('collage')], note: 'Centre it.' });
  assert.match(f.fixes[0], /invented adult/);
  assert.match(f.fixes[1], /added on top of the photo: Fire icon\./);
  assert.match(f.fixes[2], /Remove this text, which isn't part of the product: Captions\./);
  assert.match(f.fixes[3], /Remove this branding: Nike socks\./);
  assert.match(f.fixes[4], /same layout/);
  assert.equal(f.fixes[5], 'Centre it.');
});

test('a fixed photo is allowed to change, and references are described', () => {
  const item = { title: 'Jeans', lowRes: false, reframe: false, newBackground: true, fixes: ['Do X.'], references: [{ file: 'r.jpg', description: 'a T-shirt.' }] };
  const text = remakePrompt(item);
  assert.match(text, /edit the first attached photo/);
  assert.match(text, /Attached image 2 is a T-shirt\./);
  assert.match(text, /Change the background only as described below/);
  assert.match(text, /- Apart from the fixes below, keep the product exactly the same/);
  assert.match(text, /- Do X\./);
  assert.doesNotMatch(text, /sharp and high-resolution/);
  const legacy = remakePrompt({ title: 'Jeans', overlay: 'a fire icon' });
  assert.match(legacy, /^Use your built-in image tool to edit the attached photo/);
  assert.match(legacy, /- Keep the product exactly the same/);
  assert.match(legacy, /low-resolution photo/);
});
