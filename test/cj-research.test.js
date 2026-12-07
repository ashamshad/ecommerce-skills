import test from 'node:test';
import assert from 'node:assert/strict';
import { CjClient } from '../lib/cj/client.js';
import { landedCostUsd, recommendPrice, priceDecision } from '../lib/cj/pricing.js';
import { titleScore, variantMatch } from '../lib/cj/matching.js';

test('3x landed pricing rounds up to a charm price and flags material changes', () => {
  assert.equal(landedCostUsd(2.08, 8.23), 10.31);
  const proposed = recommendPrice({ landedUsd: 10.31, usdToCurrency: 0.7498889185 });
  assert.equal(proposed, 23.95);
  assert.deepEqual(priceDecision(64.95, proposed), { action: 'lower', changePct: -63.1 });
  assert.throws(() => landedCostUsd(2, -1));
});

test('variant matching rejects wrong dimensions and packs', () => {
  assert.deepEqual(variantMatch({ title: 'Brown / 40 × 60 cm' }, { variantKey: 'Brown-50x80cm-1PC' }),
    { matched: false, reason: 'different size' });
  assert.equal(variantMatch({ title: 'Brown / 40 × 60 cm' }, { variantKey: 'Brown-40x60cm-1PC' }).matched, true);
  assert.equal(variantMatch({ title: '30 × 50 cm / Dark Pink' }, { variantKey: 'Dark skin tone' }).matched, false);
  assert.equal(variantMatch({ title: 'Brown / 40 × 60 cm' }, { variantKey: 'Blue-40x60cm-1PC' }).matched, false);
  assert.ok(titleScore('Cotton Muslin Throw', 'Cotton Muslin Blanket Throw') > 0.8);
});

test('CJ client reads listing and freight with a paced authenticated request', async () => {
  const seen = [];
  const mockFetch = async (url, options) => {
    seen.push({ url: String(url), options });
    const data = String(url).includes('/authentication/') ? { accessToken: 'secret' }
      : String(url).includes('/product/query') ? { pid: 'p1', variants: [{ vid: 'v1', variantSku: 'CJTEST', variantSellPrice: 2.08 }] }
        : [{ logisticName: 'CJPacket Ordinary', totalPostageFee: 8.23, logisticAging: '4-9' }];
    return { ok: true, status: 200, json: async () => ({ code: 200, result: true, data }) };
  };
  const client = new CjClient({ apiKey: 'test-key', fetchImpl: mockFetch, minIntervalMs: 0 });
  const product = await client.product('CJTEST');
  const freight = await client.freight({ vid: product.variants[0].vid, destinationCountry: 'PL' });
  assert.equal(product.variants[0].variantSellPrice, 2.08);
  assert.equal(freight[0].shippingUsd, 8.23);
  assert.equal(seen.length, 3);
  assert.ok(seen[1].url.includes('variantSku=CJTEST'));
  assert.equal(JSON.parse(seen[2].options.body).endCountryCode, 'PL');
  assert.equal(seen[1].options.headers['CJ-Access-Token'], 'secret');
});

test('CJ image search sends a public URL and preserves account-tier denial', async () => {
  const calls = [];
  const mockFetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const result = String(url).includes('/authentication/')
      ? { code: 200, result: true, data: { accessToken: 'token' } }
      : { code: 401, result: false, message: 'Unauthorized', data: null };
    return { ok: true, status: 200, json: async () => result };
  };
  const client = new CjClient({ apiKey: 'test-key', fetchImpl: mockFetch, minIntervalMs: 0 });
  await assert.rejects(client.searchByImage('https://cdn.shopify.com/test.jpg'), (error) => error.code === 401);
  assert.equal(JSON.parse(calls[1].options.body).imageUrl, 'https://cdn.shopify.com/test.jpg');
  await assert.rejects(client.searchByImage('http://127.0.0.1/test.jpg'), /public HTTPS/);
});
