import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectionsClient, ConnectionsError, readConnectionsConfig } from '../lib/connections.js';
import { DirectGoogleAds, managerFor, openGoogleAds } from '../lib/google-ads.js';
import { assertReadOnly } from '../lib/read-only-graphql.js';
import { openShopify } from '../lib/shopify.js';
import { shapeRow } from '../skills/google-ads-report/scripts/rows.js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fakeFetch(...responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request to ${url}`);
    return next;
  };
  return { fetch, calls };
}

test('readConnectionsConfig finds the token file, or returns null without one', () => {
  const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });
  assert.equal(readConnectionsConfig({ env: {}, home: '/h', readFile: () => { throw missing(); } }), null);

  let read;
  const config = readConnectionsConfig({
    env: {},
    home: '/home/claude',
    readFile: (file) => {
      read = file;
      return JSON.stringify({ url: 'http://127.0.0.1:3100/', token: 'nvc_x' });
    },
  });
  assert.equal(read, '/home/claude/.config/norvello/connections.json');
  assert.deepEqual(config, { url: 'http://127.0.0.1:3100', token: 'nvc_x' });

  readConnectionsConfig({ env: { NORVELLO_CONNECTIONS_CONFIG: '/x.json' }, readFile: (file) => {
    read = file;
    return '{"url":"http://a","token":"t"}';
  } });
  assert.equal(read, '/x.json');
  assert.throws(() => readConnectionsConfig({ env: {}, readFile: () => '{"url":"http://a"}' }), /needs "url" and "token"/);
});

test('ConnectionsClient sends the token and explains refusals', async () => {
  const { fetch, calls } = fakeFetch(
    json({ stores: [{ id: 'thedrenn', shopify: true }] }),
    json({ data: { shop: { name: 'X' } } }),
    json({ rows: [{ a: 1 }] }),
    json({ error: 'Only queries are allowed here.' }, 403)
  );
  const client = new ConnectionsClient({ url: 'http://svc', token: 'nvc_t' }, { fetch });

  assert.deepEqual(await client.stores(), [{ id: 'thedrenn', shopify: true }]);
  assert.deepEqual(await client.shopifyQuery('thedrenn', '{ shop { name } }', { a: 1 }), { data: { shop: { name: 'X' } } });
  assert.deepEqual(await client.googleAdsSearch('thedrenn', 'SELECT x FROM y'), [{ a: 1 }]);
  await assert.rejects(client.shopifyQuery('thedrenn', 'mutation { x }'), (error) => {
    assert.ok(error instanceof ConnectionsError);
    assert.equal(error.status, 403);
    assert.equal(error.message, 'Only queries are allowed here.');
    return true;
  });

  assert.equal(calls[0].url, 'http://svc/v1/stores');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer nvc_t');
  assert.equal(calls[1].url, 'http://svc/v1/shopify/thedrenn/graphql');
  assert.deepEqual(JSON.parse(calls[1].init.body), { query: '{ shop { name } }', variables: { a: 1 } });
  assert.equal(calls[2].url, 'http://svc/v1/google-ads/thedrenn/search');
});

function fakeConnections(stores) {
  const calls = [];
  return {
    calls,
    stores: async () => stores,
    shopifyQuery: async (store, query, variables) => {
      calls.push({ store, query, variables });
      return { data: { ok: true } };
    },
    googleAdsSearch: async (store, query) => {
      calls.push({ store, query });
      return [{ customer: { id: '1' } }];
    },
  };
}

test('openShopify uses the connections service when there is one', async () => {
  const connections = fakeConnections([{ id: 'thedrenn', shopify: true, shopifyDomain: 'd.myshopify.com', googleAds: false }]);
  const shop = await openShopify('thedrenn', { connections });
  assert.equal(shop.domain, 'd.myshopify.com');
  assert.equal(shop.readOnly, true);
  assert.deepEqual(await shop.graphql('{ shop { name } }', { a: 1 }), { data: { ok: true } });
  assert.deepEqual(connections.calls, [{ store: 'thedrenn', query: '{ shop { name } }', variables: { a: 1 } }]);

  await assert.rejects(openShopify('blank19', { connections }), /blank19 isn't available through the connections service/);
});

test('openGoogleAds uses the connections service when there is one', async () => {
  const connections = fakeConnections([{ id: 'thedrenn', shopify: true, googleAds: true }, { id: 'zyvio', googleAds: false }]);
  const ads = await openGoogleAds('thedrenn', { connections });
  assert.deepEqual(await ads.search('SELECT customer.id FROM customer'), [{ customer: { id: '1' } }]);
  await assert.rejects(openGoogleAds('zyvio', { connections }), /Google Ads isn't available/);
});

test('assertReadOnly allows queries and refuses changes', () => {
  assert.doesNotThrow(() => assertReadOnly('query A { shop { ...F } } fragment F on Shop { name }'));
  assert.doesNotThrow(() => assertReadOnly('# mutation\n{ products(query: "mutation") { nodes { id } } }'));
  assert.throws(() => assertReadOnly('mutation { productDelete(input: {id: "1"}) { deletedProductId } }'), /Only queries/);
  assert.throws(() => assertReadOnly('query A { a } mutation B { b }'), /Only queries/);
  assert.throws(() => assertReadOnly('{ broken'), /isn't valid GraphQL/);
});

test('managerFor lets a store use its own manager account, or none', () => {
  assert.equal(managerFor({ customerId: '1' }, '506-671-2897'), '5066712897');
  assert.equal(managerFor({ customerId: '1', loginCustomerId: null }, '5066712897'), undefined);
  assert.equal(managerFor({ customerId: '1', loginCustomerId: '111-222-3333' }, '5066712897'), '1112223333');
  assert.equal(managerFor({ customerId: '1' }, undefined), undefined);
});

test('DirectGoogleAds gets one access token per run and returns every row', async () => {
  const { fetch, calls } = fakeFetch(
    json({ access_token: 'access', expires_in: 3599 }),
    json([{ results: [{ a: 1 }, { a: 2 }] }, { results: [{ a: 3 }] }, { fieldMask: 'a' }]),
    json([])
  );
  const ads = new DirectGoogleAds(
    { credentials: { clientId: 'c', clientSecret: 's', developerToken: 'd', refreshToken: 'r' }, customerId: '1234567890' },
    { fetch }
  );
  assert.deepEqual(await ads.search('SELECT a FROM b'), [{ a: 1 }, { a: 2 }, { a: 3 }]);
  assert.deepEqual(await ads.search('SELECT a FROM b'), []);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, 'https://googleads.googleapis.com/v24/customers/1234567890/googleAds:searchStream');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer access');
  assert.equal(calls[1].init.headers['developer-token'], 'd');
  assert.equal(calls[1].init.headers['login-customer-id'], undefined);
});

test("DirectGoogleAds passes on Google's explanation of a failure", async () => {
  const { fetch } = fakeFetch(
    json({ access_token: 'access', expires_in: 3599 }),
    json([{ error: { message: 'The caller does not have permission' } }], 403)
  );
  const ads = new DirectGoogleAds(
    { credentials: { clientId: 'c', clientSecret: 's', developerToken: 'd', refreshToken: 'r' }, customerId: '1', loginCustomerId: '2' },
    { fetch }
  );
  await assert.rejects(ads.search('SELECT a FROM b'), /Google Ads answered 403: The caller does not have permission/);
});

test('shapeRow reads the REST shape, with int64 values as strings', () => {
  const metrics = {
    impressions: '1000',
    clicks: '50',
    costMicros: '25000000',
    conversions: 2,
    conversionsValue: 100,
    ctr: 0.05,
    averageCpc: 500000,
  };
  assert.deepEqual(shapeRow('campaign', { campaign: { id: '9', name: 'Search', status: 'ENABLED' }, metrics }), {
    campaignId: '9',
    campaignName: 'Search',
    status: 'ENABLED',
    impressions: 1000,
    clicks: 50,
    cost: 25,
    conversions: 2,
    conversionsValue: 100,
    ctr: 0.05,
    avgCpc: 0.5,
    roas: 4,
  });
  const keyword = shapeRow('keyword', {
    campaign: { id: '1', name: 'C' },
    adGroup: { id: '2', name: 'G' },
    adGroupCriterion: { keyword: { text: 'linen shirt', matchType: 'PHRASE' } },
    metrics: {},
  });
  assert.equal(keyword.matchType, 'PHRASE');
  assert.equal(keyword.cost, 0);
  assert.equal(keyword.avgCpc, null);
  assert.equal(keyword.roas, null);
});

test('ConnectionsClient proposes changes and reads a proposal back', async () => {
  const proposal = { id: '00000000-0000-4000-8000-000000000001', status: 'pending' };
  const { fetch, calls } = fakeFetch(
    json({ proposal, unchanged: 1 }, 201),
    json({ proposal: { ...proposal, status: 'applied' } }),
    json({ error: 'Change 1: Price: must be an amount, such as 24.99.' }, 400)
  );
  const client = new ConnectionsClient({ url: 'http://svc', token: 'nvc_t' }, { fetch });
  const changes = [{ id: 'gid://shopify/ProductVariant/1', field: 'variant.price', value: '24' }];

  assert.deepEqual(await client.propose('thedrenn', { summary: 'Raise the price', changes }), { proposal, unchanged: 1 });
  assert.equal(calls[0].url, 'http://svc/v1/proposals');
  assert.deepEqual(JSON.parse(calls[0].init.body), { store: 'thedrenn', summary: 'Raise the price', changes });
  assert.equal((await client.proposal(proposal.id)).status, 'applied');
  assert.equal(calls[1].url, `http://svc/v1/proposals/${proposal.id}`);
  await assert.rejects(client.propose('thedrenn', { summary: 'x', changes }), /must be an amount/);
});
