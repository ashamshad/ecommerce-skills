// PayPal REST client: OAuth (client credentials), Transaction Search, and the
// Add Tracking API. Used to push Shopify fulfillment tracking numbers to PayPal
// so PayPal-paid orders keep seller protection and don't get payout holds.
//
// Tracking is added by PayPal *transaction (capture) ID* via
// POST /v1/shipping/trackers-batch. PayPal marks that endpoint "legacy" in
// favour of POST /v2/checkout/orders/{id}/track, but v2 needs the PayPal order
// ID, which Shopify's PayPal gateway doesn't reliably expose. The v1 batch
// endpoint works for every sale. addOrderTracking() is here for orders that do
// have a v2 order ID.

const BASE_URLS = {
  live: 'https://api-m.paypal.com',
  sandbox: 'https://api-m.sandbox.paypal.com',
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SEARCH_DAYS = 31; // Transaction Search hard limit per request.
const MAX_BATCH = 20; // trackers-batch accepts 1–20 trackers.

export class PayPalApiError extends Error {
  constructor(message, { status, name, debugId, details } = {}) {
    super(message);
    this.name = 'PayPalApiError';
    this.status = status;
    this.errorName = name;
    this.debugId = debugId;
    this.details = details;
  }
}

export class PayPalClient {
  constructor({ clientId, clientSecret, environment = 'live', fetchImpl = fetch, retryDelayMs = 1000 } = {}) {
    if (!clientId || !clientSecret) throw new Error('PayPal clientId and clientSecret are required');
    if (!BASE_URLS[environment]) throw new Error(`PayPal environment must be "live" or "sandbox", got "${environment}"`);
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.environment = environment;
    this.baseUrl = BASE_URLS[environment];
    this.fetch = fetchImpl;
    this.retryDelayMs = retryDelayMs;
    this.token = null;
    this.tokenExpiresAt = 0;
    this.scopes = [];
  }

  async accessToken() {
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const response = await this.fetch(`${this.baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) {
      throw new PayPalApiError(
        `PayPal auth failed (${response.status}): ${body.error_description || body.error || 'no access token'}` +
          (response.status === 401 ? ` — check the client ID/secret are from the ${this.environment} app` : ''),
        { status: response.status, name: body.error }
      );
    }
    this.token = body.access_token;
    // Refresh a minute early; tokens normally last ~9 hours.
    this.tokenExpiresAt = Date.now() + Math.max(0, (Number(body.expires_in) || 3600) - 60) * 1000;
    this.scopes = String(body.scope || '').split(' ').filter(Boolean);
    return this.token;
  }

  async request(path, { method = 'GET', params, body, allow404 = false } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    let refreshedToken = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const token = await this.accessToken();
      let response;
      try {
        response = await this.fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(30000),
        });
      } catch (error) {
        if (attempt === 3) throw new PayPalApiError(`PayPal request failed: ${error.message}`);
        await pause(this.retryDelayMs * 2 ** attempt);
        continue;
      }
      if (response.status === 401 && !refreshedToken) {
        refreshedToken = true;
        this.token = null;
        continue;
      }
      if ((response.status === 429 || response.status >= 500) && attempt < 3) {
        await pause(this.retryDelayMs * 2 ** attempt);
        continue;
      }
      if (response.status === 204) return null;
      const text = await response.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
      if (response.status === 404 && allow404) return null;
      if (!response.ok) {
        const detail = json?.details?.map((d) => d.description || d.issue).filter(Boolean).join('; ');
        throw new PayPalApiError(
          `PayPal ${method} ${path} → ${response.status} ${json?.name || ''}: ${json?.message || text.slice(0, 300)}` +
            (detail ? ` (${detail})` : ''),
          { status: response.status, name: json?.name, debugId: json?.debug_id, details: json?.details }
        );
      }
      return json;
    }
    throw new PayPalApiError('PayPal request retries exhausted');
  }

  // All transactions between two dates, split into ≤31-day windows and paged.
  // The account's REST app needs the "Transaction Search" feature enabled.
  // New transactions can take up to 3 hours to show up.
  async searchTransactions({ start, end, fields = 'transaction_info,payer_info', pageSize = 500 }) {
    const startMs = new Date(start).getTime();
    const endMs = new Date(end).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) {
      throw new Error('searchTransactions needs a valid start <= end');
    }
    const results = [];
    for (let windowStart = startMs; windowStart <= endMs; windowStart += MAX_SEARCH_DAYS * DAY_MS) {
      const windowEnd = Math.min(endMs, windowStart + MAX_SEARCH_DAYS * DAY_MS - 1000);
      for (let page = 1; ; page += 1) {
        const data = await this.request('/v1/reporting/transactions', {
          params: {
            start_date: toPayPalTime(windowStart),
            end_date: toPayPalTime(windowEnd),
            fields,
            page_size: pageSize,
            page,
          },
        });
        results.push(...(data?.transaction_details || []));
        if (!data?.total_pages || page >= data.total_pages) break;
      }
    }
    return results;
  }

  // A single captured payment, or null if it doesn't exist *in this account*
  // (PayPal returns 404 for captures owned by another merchant). Uses the
  // payments scope, so it works when Transaction Search isn't available.
  async getCapture(captureId) {
    if (!/^[A-Za-z0-9]{1,50}$/.test(captureId || '')) throw new Error(`Invalid capture ID "${captureId}"`);
    try {
      return await this.request(`/v2/payments/captures/${captureId}`, { allow404: true });
    } catch (error) {
      // PayPal also answers 401/403 NOT_AUTHORIZED / PERMISSION_DENIED for a
      // capture this app may not see — i.e. not confirmed as this account's.
      if ((error.status === 401 || error.status === 403) && /NOT_AUTHORIZED|PERMISSION_DENIED/.test(error.errorName || '')) return null;
      throw error;
    }
  }

  // Trackers already attached to a transaction. Returns [] when PayPal has none
  // (PayPal answers 404 RESOURCE_NOT_FOUND in that case).
  async listTrackers(transactionId) {
    if (!transactionId) throw new Error('transactionId required');
    const data = await this.request('/v1/shipping/trackers', {
      params: { transaction_id: transactionId },
      allow404: true,
    });
    if (!data) return [];
    if (Array.isArray(data.trackers)) return data.trackers;
    if (Array.isArray(data)) return data;
    return data.transaction_id ? [data] : [];
  }

  // Adds trackers in batches of 20. Returns every accepted tracker and every
  // per-tracker error PayPal reports, so a partial failure is visible.
  async addTrackers(trackers) {
    for (const t of trackers) validateTracker(t);
    const added = [];
    const errors = [];
    for (let i = 0; i < trackers.length; i += MAX_BATCH) {
      const batch = trackers.slice(i, i + MAX_BATCH);
      const data = await this.request('/v1/shipping/trackers-batch', { method: 'POST', body: { trackers: batch } });
      added.push(...(data?.tracker_identifiers || []));
      errors.push(...(data?.errors || []));
    }
    return { added, errors };
  }

  // Orders v2 alternative: needs the PayPal order ID and its capture ID.
  async addOrderTracking(orderId, { captureId, trackingNumber, carrier, carrierNameOther, notifyPayer = false }) {
    if (!orderId || !captureId || !trackingNumber || !carrier) {
      throw new Error('orderId, captureId, trackingNumber and carrier are required');
    }
    return this.request(`/v2/checkout/orders/${encodeURIComponent(orderId)}/track`, {
      method: 'POST',
      body: {
        capture_id: captureId,
        tracking_number: trackingNumber,
        carrier,
        ...(carrier === 'OTHER' ? { carrier_name_other: carrierNameOther } : {}),
        notify_payer: notifyPayer,
      },
    });
  }
}

function validateTracker(t) {
  if (!t.transaction_id || !/^[A-Za-z0-9]{1,50}$/.test(t.transaction_id)) {
    throw new Error(`Invalid PayPal transaction_id "${t.transaction_id}"`);
  }
  if (!t.status) throw new Error(`Tracker for ${t.transaction_id} is missing status`);
  if (t.tracking_number && !t.carrier) throw new Error(`Tracker ${t.tracking_number} needs a carrier`);
  if (t.carrier === 'OTHER' && !t.carrier_name_other) {
    throw new Error(`Tracker ${t.tracking_number} uses carrier OTHER without carrier_name_other`);
  }
}

// PayPal wants RFC3339 with seconds and no milliseconds, e.g. 2026-11-01T00:00:00Z.
function toPayPalTime(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
