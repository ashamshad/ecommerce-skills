import { getAccount, getCredentials } from './config.js';
import { defaultConnections } from './connections.js';
import { assertReadOnly } from './read-only-graphql.js';

const API_VERSION = '2026-07';

export async function getShopifyAccessToken(shopDomain, clientId, clientSecret) {
  const resp = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    const reason = body.match(/Oauth error [a-z_]+/i)?.[0] || body.slice(0, 300);
    throw new Error(`Failed to get Shopify access token: ${resp.status} ${reason}`);
  }
  const { access_token, scope } = await resp.json();
  return { accessToken: access_token, scope };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Throws on transport/HTTP errors. GraphQL-level `errors` are returned on the
// result (not thrown) so callers can decide whether a partial error (e.g. a
// field denied by a missing scope) is fatal or something to degrade gracefully from.
export async function shopifyGraphQL(shopDomain, accessToken, query, variables = {}) {
  const resp = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!resp.ok) {
    throw new Error(`Shopify API HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = await resp.json();
  await pauseIfThrottled(json);
  return json;
}

// Waits a moment when Shopify's query budget is nearly used up.
async function pauseIfThrottled(json) {
  const throttle = json.extensions?.cost?.throttleStatus;
  const queryCost = json.extensions?.cost?.actualQueryCost ?? 0;
  if (throttle && throttle.currentlyAvailable < queryCost * 2) {
    await sleep(1000);
  }
}

/**
 * Opens a store's Shopify Admin API as a session: { store, domain, graphql(query, variables) }.
 * `graphql` returns Shopify's JSON, with `errors` left for the caller to handle.
 *
 * With a connections token on this machine (the server), requests go through the connections
 * service and only queries are allowed. Otherwise they use the store's app from .env, and
 * `readOnly: true` refuses anything but queries.
 */
export async function openShopify(store, { connections = defaultConnections(), readOnly = false } = {}) {
  if (connections) {
    const entry = (await connections.stores()).find((candidate) => candidate.id === store);
    if (!entry?.shopify) throw new Error(`${store} isn't available through the connections service.`);
    return {
      store,
      domain: entry.shopifyDomain ?? null,
      readOnly: true,
      graphql: async (query, variables = {}) => {
        const json = await connections.shopifyQuery(store, query, variables);
        await pauseIfThrottled(json);
        return json;
      },
    };
  }
  const domain = getAccount(store, 'shopify').shopDomain;
  const { clientId, clientSecret } = getCredentials('shopify', store);
  const { accessToken } = await getShopifyAccessToken(domain, clientId, clientSecret);
  return {
    store,
    domain,
    readOnly,
    graphql: async (query, variables = {}) => {
      if (readOnly) assertReadOnly(query);
      return shopifyGraphQL(domain, accessToken, query, variables);
    },
  };
}

// True if every GraphQL error in `errors` is an ACCESS_DENIED for the given field
// path segment (e.g. "customer") — i.e. the request would succeed if that field
// were dropped, rather than failing for an unrelated reason.
export function isAccessDeniedFor(errors, fieldName) {
  if (!errors || errors.length === 0) return false;
  return errors.every(
    (e) => e.extensions?.code === 'ACCESS_DENIED' && e.path?.includes(fieldName)
  );
}
