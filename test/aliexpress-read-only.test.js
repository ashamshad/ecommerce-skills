import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { AliExpressReadOnlyClient, feedProducts, signRequest } from '../lib/aliexpress/read-only-client.js';

test('signs sorted TOP parameters with HMAC-SHA256', () => {
  const params = { z: '9', a: '1', sign: 'ignored' };
  assert.equal(signRequest(params, 'secret'), createHmac('sha256', 'secret').update('a1z9').digest('hex').toUpperCase());
});

test('only read-only methods are callable and UK feed request is signed', async () => {
  let request;
  const client = new AliExpressReadOnlyClient({
    appKey: 'test-key', appSecret: 'test-secret', session: 'test-session',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api-sg.aliexpress.com/sync');
      request = Object.fromEntries(init.body);
      return { ok: true, json: async () => ({ aliexpress_ds_recommend_feed_get_response: { result: { products: { integer: [{ product_id: 123, product_title: 'Boots' }] } } } }) };
    },
  });
  const result = await client.bestsellerFeed({ categoryId: 200000345 });
  assert.equal(request.country, 'GB');
  assert.equal(request.target_currency, 'GBP');
  assert.equal(request.feed_name, 'DS_Sports-Clothing&Shoes');
  assert.equal(request.sort, 'volumeDesc');
  assert.equal(request.category_id, '200000345');
  assert.equal(request.sign, signRequest(request, 'test-secret'));
  assert.equal(feedProducts(result)[0].product_title, 'Boots');
  assert.equal(feedProducts({ result: { products: { traffic_product_d_t_o: [{ product_title: 'Trainers' }] } } })[0].product_title, 'Trainers');
  await assert.rejects(client.request('aliexpress.trade.buy.placeorder', {}), /not allowed/);
});

test('surface authorization errors without dumping the signed request', async () => {
  const client = new AliExpressReadOnlyClient({
    appKey: 'test-key', appSecret: 'test-secret', session: 'test-session',
    fetchImpl: async () => ({ ok: true, json: async () => ({ error_response: { code: 27, sub_code: 'isv.permission-denied' } }) }),
  });
  await assert.rejects(client.bestsellerFeed(), /AliExpress API 27: isv.permission-denied/);
});

test('surfaces the transport error code without exposing signed parameters', async () => {
  const client = new AliExpressReadOnlyClient({
    appKey: 'test-key', appSecret: 'test-secret', session: 'test-session',
    fetchImpl: async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); },
  });
  await assert.rejects(client.bestsellerFeed(), error => {
    assert.equal(error.message, 'AliExpress API connection failed (ENOTFOUND)');
    return true;
  });
});
