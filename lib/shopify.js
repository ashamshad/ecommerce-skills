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
    throw new Error(`Failed to get Shopify access token: ${resp.status} ${await resp.text()}`);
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

  const throttle = json.extensions?.cost?.throttleStatus;
  const queryCost = json.extensions?.cost?.actualQueryCost ?? 0;
  if (throttle && throttle.currentlyAvailable < queryCost * 2) {
    await sleep(1000);
  }

  return json;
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
