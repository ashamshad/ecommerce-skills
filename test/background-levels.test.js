import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCurves, borderPixels, channelCurve, hexToRgb, isPlainLightGrey, measureBackground } from '../lib/photo-replace/background-levels.js';

test('the curve moves the background exactly and leaves dark tones alone', () => {
  const t = channelCurve(232, 236);
  assert.equal(t[232], 236);
  assert.equal(t[255], 255);
  for (const v of [0, 40, 100, 160]) assert.equal(t[v], v);
  for (let v = 1; v < 256; v++) assert.ok(t[v] >= t[v - 1], 'never reverses tones');
  assert.equal(channelCurve(241, 236)[241], 236, 'also darkens a background that is too light');
});

test('the curve refuses backgrounds it cannot move safely', () => {
  assert.throws(() => channelCurve(150, 236));
  assert.throws(() => channelCurve(255, 236));
});

test('the background is read from the border, even when the product touches an edge', () => {
  const w = 10, h = 10, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([232, 232, 232, 255], i);
  for (let x = 0; x < 3; x++) data.set([20, 20, 20, 255], (2 * w + x) * 4); // product on the top row of the ring
  const measured = measureBackground(borderPixels(data, w, h));
  assert.deepEqual(measured.median, [232, 232, 232]);
  assert.ok(isPlainLightGrey(measured));
  assert.ok(!isPlainLightGrey({ median: [254, 254, 254], even: 1 }), 'white is left alone');
  assert.ok(!isPlainLightGrey({ median: [232, 232, 232], even: 0.5 }), 'a scene is left alone');
  assert.ok(!isPlainLightGrey({ median: [241, 239, 247], even: 1 }), 'a tinted background is left alone');
});

test('curves apply per channel and keep alpha', () => {
  const data = new Uint8ClampedArray([232, 232, 232, 255, 10, 200, 240, 128]);
  const tables = [0, 1, 2].map(() => channelCurve(232, 236));
  applyCurves(data, tables);
  assert.deepEqual([...data.slice(0, 4)], [236, 236, 236, 255]);
  assert.equal(data[4], 10);
  assert.equal(data[7], 128);
  assert.deepEqual(hexToRgb('#ececec'), [236, 236, 236]);
});
