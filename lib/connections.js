// Client for the Norvello connections service, which holds the store logins on the server.
// Agents there have a token instead of logins: see norvello-commerce docs/connections.md.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export class ConnectionsError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ConnectionsError';
    this.status = status;
  }
}

/**
 * Where this machine's agent token is kept: NORVELLO_CONNECTIONS_CONFIG, or
 * ~/.config/norvello/connections.json. Returns null if there isn't one, so the skills use .env.
 */
export function readConnectionsConfig({ env = process.env, home = homedir(), readFile = readFileSync } = {}) {
  const file = env.NORVELLO_CONNECTIONS_CONFIG || path.join(home, '.config', 'norvello', 'connections.json');
  let text;
  try {
    text = readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const config = JSON.parse(text);
  if (typeof config.url !== 'string' || typeof config.token !== 'string' || !config.token) {
    throw new Error(`${file} needs "url" and "token".`);
  }
  return { url: config.url.replace(/\/+$/, ''), token: config.token };
}

export class ConnectionsClient {
  constructor({ url, token }, { fetch = globalThis.fetch } = {}) {
    this.url = url;
    this.token = token;
    this.fetch = fetch;
  }

  /** The stores this agent can use: [{ id, shopify, shopifyDomain?, googleAds }]. */
  async stores() {
    return (await this.request('GET', '/v1/stores')).stores;
  }

  /** Shopify's answer as it is, including `errors` and `extensions`. Only queries are allowed. */
  shopifyQuery(store, query, variables = {}) {
    return this.request('POST', `/v1/shopify/${encodeURIComponent(store)}/graphql`, { query, variables });
  }

  /** Google Ads rows, in the REST API's camelCase shape. */
  async googleAdsSearch(store, query) {
    return (await this.request('POST', `/v1/google-ads/${encodeURIComponent(store)}/search`, { query })).rows;
  }

  /**
   * The store's CJ Dropshipping orders, created on or after `since` (YYYY-MM-DD) when given:
   * [{ orderNumber, cjOrderId, status, createdAt, paidAt?, currency, productAmount,
   * shippingAmount, totalAmount }]. No customer names, addresses or phone numbers. CJ's list is
   * read page by page at about one a second, so this can take a few minutes.
   */
  async cjOrders(store, since) {
    const query = since ? `?since=${encodeURIComponent(since)}` : '';
    return (await this.request('GET', `/v1/cj/${encodeURIComponent(store)}/orders${query}`, undefined, 300_000)).orders;
  }

  /**
   * The store's CJ orders for one Shopify order name, such as #DR1133 (the # is optional), each
   * with its shipping method, tracking number and product lines: [{ ...cjOrders' fields,
   * shippingMethod?, trackingNumber?, lines: [{ cjLineId, shopifyLineItemId?, quantity, unitPrice,
   * vid, sku?, variant?, variantName?, productId? }] }]. `variant` is CJ's colour and size, such as Black-M.
   */
  async cjOrder(store, orderNumber) {
    const name = String(orderNumber).trim().replace(/^#/, '');
    return (await this.request('GET', `/v1/cj/${encodeURIComponent(store)}/orders/${encodeURIComponent(name)}`, undefined, 300_000)).orders;
  }

  /**
   * Proposes changes for a person to approve in the Hub: { summary, changes: [{ id, field, value }] }.
   * Returns { proposal, unchanged }; the proposal has the before values read from the store and a reviewUrl.
   */
  propose(store, { summary, changes }) {
    return this.request('POST', '/v1/proposals', { store, summary, changes });
  }

  /** One of this agent's proposals, with its status and each change's result. */
  async proposal(id) {
    return (await this.request('GET', `/v1/proposals/${encodeURIComponent(id)}`)).proposal;
  }

  async request(method, route, body, timeoutMs = 120_000) {
    const response = await this.fetch(this.url + route, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ConnectionsError(response.status, json.error || `The connections service answered ${response.status}.`);
    }
    return json;
  }
}

let cached;
/** This machine's client, or null when the skills should use .env instead. */
export function defaultConnections() {
  if (cached === undefined) {
    const config = readConnectionsConfig();
    cached = config ? new ConnectionsClient(config) : null;
  }
  return cached;
}
