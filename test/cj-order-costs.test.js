import test from 'node:test';
import assert from 'node:assert/strict';
import { orderCosts, orderCostsMarkdown, orderDetailsMarkdown } from '../lib/cj/order-costs.js';
import { ConnectionsClient } from '../lib/connections.js';

const order = (n, paidAt, product, shipping, total, createdAt = paidAt ?? '2026-11-20T10:00:00Z') => ({
  orderNumber: `#DR${n}`, cjOrderId: `CJ${n}`, status: 'SHIPPED', createdAt, ...(paidAt ? { paidAt } : {}),
  currency: 'USD', productAmount: product, shippingAmount: shipping, totalAmount: total,
});

test('orderCosts sums paid orders by the month paid, within the range, and counts unpaid apart', () => {
  const summary = orderCosts([
    order(1, '2026-10-31T23:00:00Z', 10, 5, 15.5),
    order(2, '2026-11-01T08:00:00Z', 12.1, 4.2, 16.3),
    order(3, '2026-11-15T08:00:00Z', 7.9, 3.3, 11.2),
    order(4, '2026-12-02T08:00:00Z', 20, 6, 26),
    order(5, null, 9, 3, 12),
  ], { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(summary.currency, 'USD');
  assert.deepEqual(summary.rows, [{ month: '2026-11', orders: 2, product: 20, shipping: 7.5, total: 27.5 }]);
  assert.deepEqual(summary.totals, { orders: 2, product: 20, shipping: 7.5, total: 27.5 });
  assert.deepEqual(summary.unpaid.map((o) => o.orderNumber), ['#DR5']);
  const md = orderCostsMarkdown('thedrenn', summary);
  assert.match(md, /\| 2026-11 \| 2 \| 20\.00 \| 7\.50 \| 27\.50 \|/);
  assert.match(md, /Not paid yet, so not counted: 1 order\(s\) \(#DR5\)/);
});

test('ConnectionsClient.cjOrders asks for the store\'s orders since a day, with the token', async () => {
  const calls = [];
  const client = new ConnectionsClient({ url: 'http://127.0.0.1:3100', token: 't' }, {
    fetch: async (url, init) => {
      calls.push([url, init.method, init.headers.Authorization]);
      return new Response(JSON.stringify({ orders: [order(1, '2026-11-01T08:00:00Z', 1, 1, 2)] }), { status: 200 });
    },
  });
  const orders = await client.cjOrders('thedrenn', '2026-11-01');
  assert.equal(orders.length, 1);
  assert.deepEqual(calls, [['http://127.0.0.1:3100/v1/cj/thedrenn/orders?since=2026-11-01', 'GET', 'Bearer t']]);

  const refused = new ConnectionsClient({ url: 'http://x', token: 't' }, {
    fetch: async () => new Response(JSON.stringify({ error: 'Not allowed.' }), { status: 403 }),
  });
  await assert.rejects(refused.cjOrders('thedrenn'), (error) => error.status === 403 && error.message === 'Not allowed.');
});

test('cjOrder asks for one order by name without its #, and the details read as a table', async () => {
  const urls = [];
  const lines = [{ cjLineId: 'L1', shopifyLineItemId: '218', quantity: 1, unitPrice: 9.93, vid: 'V1', sku: 'CJMY1', variant: 'Black-M', variantName: 'Sweater Black M' },
    { cjLineId: 'L2', quantity: 1, unitPrice: 2, vid: 'V2' }];
  const client = new ConnectionsClient({ url: 'http://x', token: 't' }, {
    fetch: async (url) => { urls.push(url); return new Response(JSON.stringify({ orders: [{ ...order(1133, '2026-11-16 05:36:48', 9.93, 3, 13), shippingMethod: 'YunExpress', trackingNumber: 'YT1', lines }] }), { status: 200 }); },
  });
  const details = await client.cjOrder('thedrenn', '#DR1133');
  assert.deepEqual(urls, ['http://x/v1/cj/thedrenn/orders/DR1133']);
  const md = orderDetailsMarkdown('thedrenn', details);
  assert.match(md, /Shipped by YunExpress, tracking YT1\./);
  assert.match(md, /\| Black-M \| CJMY1 \| Sweater Black M \| 1 \| 9\.93 \| 218 \|/);
  assert.match(md, /\| \(CJ no longer has it\) \| – \| – \| 1 \| 2\.00 \| entered by hand \|/);
});
