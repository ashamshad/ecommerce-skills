import test from 'node:test';
import assert from 'node:assert/strict';
import { PayPalClient } from '../lib/paypal/client.js';
import { mapCarrier, isPreShipmentNumber } from '../lib/paypal/carriers.js';
import { extractPayPalIds, matchOrders, buildTrackers } from '../lib/paypal/tracking-sync.js';

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

function mockPayPal(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const u = new URL(String(url));
    calls.push({ url: u, options });
    if (u.pathname === '/v1/oauth2/token') return jsonResponse(200, { access_token: 'tok', expires_in: 32400, scope: 'a b' });
    return handler(u, options, calls);
  };
  return { calls, client: new PayPalClient({ clientId: 'id', clientSecret: 'secret', fetchImpl, retryDelayMs: 0 }) };
}

test('client authenticates once with basic auth and caches the token', async () => {
  const { calls, client } = mockPayPal(() => jsonResponse(404, { name: 'RESOURCE_NOT_FOUND' }));
  assert.deepEqual(await client.listTrackers('ABC12345678901234'), []);
  assert.deepEqual(await client.listTrackers('ABC12345678901234'), []);
  const tokenCalls = calls.filter((c) => c.url.pathname === '/v1/oauth2/token');
  assert.equal(tokenCalls.length, 1);
  assert.equal(tokenCalls[0].options.headers.Authorization, `Basic ${Buffer.from('id:secret').toString('base64')}`);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[1].url.searchParams.get('transaction_id'), 'ABC12345678901234');
});

test('transaction search splits into 31-day windows and follows pages', async () => {
  const { calls, client } = mockPayPal((u) => {
    const page = Number(u.searchParams.get('page'));
    return jsonResponse(200, {
      total_pages: 2,
      transaction_details: [{ transaction_info: { transaction_id: `${u.searchParams.get('start_date')}-${page}` } }],
    });
  });
  const txns = await client.searchTransactions({ start: '2026-09-01T00:00:00Z', end: '2026-11-10T00:00:00Z' });
  const searches = calls.filter((c) => c.url.pathname === '/v1/reporting/transactions');
  // 70 days → 3 windows × 2 pages
  assert.equal(searches.length, 6);
  assert.equal(txns.length, 6);
  for (const s of searches) {
    const span = new Date(s.url.searchParams.get('end_date')) - new Date(s.url.searchParams.get('start_date'));
    assert.ok(span <= 31 * 24 * 3600 * 1000);
    assert.match(s.url.searchParams.get('start_date'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  }
});

test('addTrackers batches by 20 and surfaces per-tracker errors', async () => {
  const { calls, client } = mockPayPal((u, options) => {
    const { trackers } = JSON.parse(options.body);
    return jsonResponse(200, {
      tracker_identifiers: trackers.slice(1).map((t) => ({ transaction_id: t.transaction_id, tracking_number: t.tracking_number })),
      errors: [{ name: 'INVALID_REQUEST', message: 'bad', details: [] }],
    });
  });
  const trackers = Array.from({ length: 25 }, (_, i) => ({
    transaction_id: `TXN${String(i).padStart(14, '0')}`, tracking_number: `T${i}`, status: 'SHIPPED', carrier: 'ROYAL_MAIL',
  }));
  const { added, errors } = await client.addTrackers(trackers);
  const posts = calls.filter((c) => c.url.pathname === '/v1/shipping/trackers-batch');
  assert.deepEqual(posts.map((p) => JSON.parse(p.options.body).trackers.length), [20, 5]);
  assert.equal(added.length, 23);
  assert.equal(errors.length, 2);
  await assert.rejects(client.addTrackers([{ transaction_id: 'X1', status: 'SHIPPED', tracking_number: 'T', carrier: 'OTHER' }]), /carrier_name_other/);
});

test('client retries 5xx and throws a descriptive error with debug id', async () => {
  let n = 0;
  const { client } = mockPayPal(() => {
    n += 1;
    return n < 4 ? jsonResponse(503, {}) : jsonResponse(400, { name: 'INVALID_REQUEST', message: 'Request is not well-formed', debug_id: 'dbg1' });
  });
  await assert.rejects(client.request('/v1/x'), (e) => e.status === 400 && e.debugId === 'dbg1' && /INVALID_REQUEST/.test(e.message));
  assert.equal(n, 4);
});

test('carrier mapping uses confirmed enums and falls back to OTHER', () => {
  assert.deepEqual(mapCarrier('Royal Mail'), { carrier: 'ROYAL_MAIL' });
  assert.deepEqual(mapCarrier('4PX'), { carrier: 'FOUR_PX_EXPRESS' });
  assert.deepEqual(mapCarrier('YunExpress'), { carrier: 'YUNEXPRESS' });
  assert.deepEqual(mapCarrier('InPost', { destinationCountry: 'PL' }), { carrier: 'INPOST_PACZKOMATY' });
  assert.deepEqual(mapCarrier('Evri'), { carrier: 'OTHER', carrier_name_other: 'Evri' });
  assert.equal(mapCarrier(''), null);
});

const paypalTx = (id, overrides = {}) => ({ kind: 'SALE', status: 'SUCCESS', gateway: 'paypal', authorizationCode: id, receiptJson: '{}', ...overrides });
const order = (name, overrides = {}) => ({
  name, test: false, cancelledAt: null, displayFinancialStatus: 'PAID', paymentGatewayNames: ['paypal'],
  shippingAddress: { countryCodeV2: 'GB' }, transactions: [], fulfillments: [], ...overrides,
});

test('extracts PayPal IDs from authorization code and nested receipt keys only', () => {
  const o = order('#1', { transactions: [
    paypalTx('AAAAAAAAAAAAAAAAA', { receiptJson: JSON.stringify({ purchase_units: [{ payments: { captures: [{ capture_id: 'BBBBBBBBBBBBBBBBB' }] } }], token: 'CCCCCCCCCCCCCCCCC' }) }),
    paypalTx('DDDDDDDDDDDDDDDDD', { status: 'FAILURE' }),
    { kind: 'SALE', status: 'SUCCESS', gateway: 'shopify_payments', authorizationCode: 'EEEEEEEEEEEEEEEEE' },
  ] });
  assert.deepEqual(extractPayPalIds(o).sort(), ['AAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBB']);
});

test('plan only covers PayPal orders confirmed in this account and missing tracking', () => {
  const fulfilled = (number, company = 'Royal Mail') => [{ status: 'SUCCESS', createdAt: '2026-11-02T10:00:00Z', trackingInfo: [{ number, company, url: `https://t/${number}` }] }];
  const orders = [
    order('#1001', { transactions: [paypalTx('TXN00000000000001')], fulfillments: fulfilled('RM1') }), // add
    order('#1002', { transactions: [paypalTx('TXN00000000000002')], fulfillments: fulfilled('RM2') }), // already on PayPal
    order('#1003', { transactions: [paypalTx('TXN00000000000003')] }), // unfulfilled
    order('#1004', { transactions: [paypalTx('TXNOTHERACCOUNT01')], fulfillments: fulfilled('RM4') }), // other account
    order('#1005', { paymentGatewayNames: ['shopify_payments'] }), // not PayPal → ignored
    order('#1006', { transactions: [paypalTx('TXN00000000000006')], displayFinancialStatus: 'REFUNDED', fulfillments: fulfilled('RM6') }),
    order('#1007', { transactions: [paypalTx('TXN00000000000007')], fulfillments: fulfilled('XX7', '') }), // no carrier
  ];
  const account = ['TXN00000000000001', 'TXN00000000000002', 'TXN00000000000003', 'TXN00000000000006', 'TXN00000000000007']
    .map((id) => ({ transaction_info: { transaction_id: id } }));
  const { matched, skipped } = matchOrders(orders, account);
  assert.deepEqual(matched.map((m) => m.order.name), ['#1001', '#1002', '#1003', '#1007']);
  assert.deepEqual(skipped.map((s) => s.order.name), ['#1004', '#1006']);

  const existing = new Map([['TXN00000000000002', [{ tracking_number: 'rm 2', status: 'SHIPPED' }]]]);
  const { toAdd, skipped: notAdded } = buildTrackers(matched, existing);
  assert.equal(toAdd.length, 1);
  assert.deepEqual(toAdd[0].tracker, {
    transaction_id: 'TXN00000000000001', tracking_number: 'RM1', status: 'SHIPPED', carrier: 'ROYAL_MAIL',
    tracking_url: 'https://t/RM1', shipment_date: '2026-11-02', notify_buyer: false,
  });
  assert.deepEqual(notAdded.map((s) => [s.order.name, s.reason.split(' ')[0]]), [
    ['#1002', 'PayPal'], ['#1003', 'not'], ['#1007', 'tracking'],
  ]);
});

test('CJ "Other" fulfillments map by number format; CJPacket numbers are treated as not shipped', () => {
  assert.deepEqual(mapCarrier('Other', { trackingNumber: 'YT2630900711042825' }), { carrier: 'YUNEXPRESS' });
  assert.deepEqual(mapCarrier('Other', { trackingNumber: 'SF6047955586423' }), { carrier: 'SF_EX' });
  assert.equal(mapCarrier('Other', { trackingNumber: 'EQKPT8613315607YQ' }), null);
  assert.equal(mapCarrier('Other'), null);
  const cj = 'https://cjpacket.com/?trackingNumber=';
  assert.equal(isPreShipmentNumber({ number: 'EQKPT8613315607YQ', company: 'Other', url: cj + 'x' }), true);
  assert.equal(isPreShipmentNumber({ number: 'HMM00293929', company: 'Other', url: cj + 'x' }), true);
  assert.equal(isPreShipmentNumber({ number: 'YT2630900711042825', company: 'Other', url: cj + 'x' }), false);
  assert.equal(isPreShipmentNumber({ number: 'SF6047955586423', company: 'Other', url: 'https://shopify.17track.net/x' }), false);
  assert.equal(isPreShipmentNumber({ number: 'RM123', company: 'Royal Mail', url: 'https://evilcjpacket.com/' }), false);
});

test('CJ trackInfo normalises status, ship date and last-mile number', async () => {
  const { CjClient } = await import('../lib/cj/client.js');
  const reply = (data) => ({ ok: true, status: 200, json: async () => ({ code: 200, result: true, data }) });
  const records = {
    EQK1: [{ trackingNumber: 'EQK1', trackingStatus: 'En Route', lastMileCarrier: 'Royal Mail', lastTrackNumber: 'GV425129375GB', routes: [
      { acceptTime: '2026-11-13 22:51:16', remark: 'Departed from Equick operation center' },
      { acceptTime: '2026-11-08 15:54:06', remark: 'Label created. Warehouse is processing this order.' },
      { acceptTime: '2026-11-13 21:11:16', remark: 'Picked up from shipper' },
    ] }],
    EQK2: [{ trackingNumber: 'EQK2', trackingStatus: 'Processing', lastMileCarrier: '', lastTrackNumber: ' Updating', routes: [
      { acceptTime: '2026-11-14 01:23:06', remark: 'Label created. Warehouse is processing this order.' },
    ] }],
    NONE: [],
  };
  const fetchImpl = async (url) => String(url).includes('/authentication/')
    ? reply({ accessToken: 't' }) : reply(records[new URL(String(url)).searchParams.get('trackNumber')]);
  const cj = new CjClient({ apiKey: 'k', fetchImpl, minIntervalMs: 0 });
  const shipped = await cj.trackInfo('EQK1');
  assert.equal(shipped.shipped, true);
  assert.equal(shipped.shippedDate, '2026-11-13');
  assert.equal(shipped.lastMileNumber, 'GV425129375GB');
  assert.equal(shipped.latestEvent.remark, 'Departed from Equick operation center');
  const pending = await cj.trackInfo('EQK2');
  assert.equal(pending.shipped, false);
  assert.equal(pending.lastMileNumber, null);
  assert.equal(await cj.trackInfo('NONE'), null);
});

test('with CJ data: shipped CJPacket uses last-mile number, Processing is skipped, YT keeps its own number', () => {
  const cjUrl = (n) => `https://cjpacket.com/?trackingNumber=${n}`;
  const ful = (number) => [{ status: 'SUCCESS', createdAt: '2026-11-08T10:00:00Z', trackingInfo: [{ number, company: 'Other', url: cjUrl(number) }] }];
  const matched = [
    { order: order('#A', { fulfillments: ful('EQKPT8613315607YQ') }), transactionId: 'TXA' },
    { order: order('#B', { fulfillments: ful('EQKPT8613373765YQ') }), transactionId: 'TXB' },
    { order: order('#C', { fulfillments: ful('YT2630900711042825') }), transactionId: 'TXC' },
    { order: order('#D', { fulfillments: ful('EQKPT0000000001YQ') }), transactionId: 'TXD' },
    { order: order('#E', { fulfillments: ful('EQKPT0000000002YQ') }), transactionId: 'TXE' },
  ];
  const cjTracking = new Map([
    ['EQKPT8613315607YQ', { status: 'En Route', shipped: true, shippedDate: '2026-11-13', lastMileCarrier: 'Royal Mail', lastMileNumber: 'GV425129375GB' }],
    ['EQKPT8613373765YQ', { status: 'Processing', shipped: false, shippedDate: null, lastMileCarrier: null, lastMileNumber: null }],
    ['YT2630900711042825', { status: 'En Route', shipped: true, shippedDate: '2026-11-05', lastMileCarrier: 'EVRI', lastMileNumber: 'H00RVA0566412784' }],
    ['EQKPT0000000001YQ', { status: 'En Route', shipped: true, shippedDate: '2026-11-12', lastMileCarrier: null, lastMileNumber: null }],
  ]);
  const existing = new Map([['TXE', []]]);
  const { toAdd, skipped } = buildTrackers(matched, existing, { cjTracking });
  assert.deepEqual(toAdd.map((t) => [t.orderName, t.tracker.tracking_number, t.tracker.carrier, t.tracker.shipment_date, t.tracker.tracking_url ?? null]), [
    ['#A', 'GV425129375GB', 'ROYAL_MAIL', '2026-11-13', null],
    ['#C', 'YT2630900711042825', 'YUNEXPRESS', '2026-11-05', cjUrl('YT2630900711042825')],
  ]);
  assert.deepEqual(skipped.map((s) => s.order.name), ['#B', '#D', '#E']);
  assert.match(skipped[0].reason, /Processing/);
  assert.match(skipped[1].reason, /no last-mile/);
  assert.match(skipped[2].reason, /CJ had no status/);
  // Last-mile number already on PayPal counts as already present.
  const again = buildTrackers(matched.slice(0, 1), new Map([['TXA', [{ tracking_number: 'GV425129375GB', status: 'SHIPPED' }]]]), { cjTracking });
  assert.equal(again.toAdd.length, 0);
  assert.match(again.skipped[0].reason, /already has/);
});
