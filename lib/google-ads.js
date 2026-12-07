// Google Ads reporting for one store: openGoogleAds(store) -> { store, customerId, search(gaql) }.
// Rows use the REST API's shape (camelCase fields, enum names, int64 values as strings),
// whether they come from the connections service or straight from Google.
import { getAccount, getCredentials } from './config.js';
import { defaultConnections } from './connections.js';

export const GOOGLE_ADS_API_VERSION = 'v24';

const digitsOnly = (id) => (id ? String(id).replace(/[^0-9]/g, '') : undefined);

/**
 * The manager account to send for a store. A store's own `googleAds.loginCustomerId` wins;
 * null means its account isn't under a manager account (Too Shiny's isn't).
 */
export function managerFor(account, sharedLoginCustomerId) {
  if (account.loginCustomerId === null) return undefined;
  return digitsOnly(account.loginCustomerId ?? sharedLoginCustomerId);
}

async function googleError(response) {
  const text = await response.text();
  try {
    const body = JSON.parse(text);
    return (Array.isArray(body) ? body[0] : body)?.error?.message ?? text.slice(0, 300);
  } catch {
    return text.slice(0, 300);
  }
}

/** Uses the Google Ads login in .env. */
export class DirectGoogleAds {
  constructor({ credentials, customerId, loginCustomerId }, { fetch = globalThis.fetch } = {}) {
    this.credentials = credentials;
    this.customerId = customerId;
    this.loginCustomerId = loginCustomerId;
    this.fetch = fetch;
    this.accessToken = null;
  }

  async search(query) {
    const response = await this.fetch(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${this.customerId}/googleAds:searchStream`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await this.token()}`,
          'developer-token': this.credentials.developerToken,
          ...(this.loginCustomerId ? { 'login-customer-id': this.loginCustomerId } : {}),
        },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(120_000),
      }
    );
    if (!response.ok) throw new Error(`Google Ads answered ${response.status}: ${await googleError(response)}`);
    return (await response.json()).flatMap((batch) => batch.results ?? []);
  }

  async token() {
    if (this.accessToken) return this.accessToken;
    const response = await this.fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        refresh_token: this.credentials.refreshToken,
      }).toString(),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(
        `Google didn't accept the Ads login (${response.status}). Run skills/google-ads-report/scripts/auth/get-refresh-token.js and update GOOGLE_ADS_REFRESH_TOKEN.`
      );
    }
    // A report finishes well within the token's hour, so one token per run is enough.
    this.accessToken = (await response.json()).access_token;
    return this.accessToken;
  }
}

/**
 * Opens a store's Google Ads account for reports. Uses the connections service when this
 * machine has a token for it, and the .env login otherwise.
 */
export async function openGoogleAds(store, { connections = defaultConnections(), fetch } = {}) {
  if (connections) {
    const entry = (await connections.stores()).find((candidate) => candidate.id === store);
    if (!entry?.googleAds) throw new Error(`${store}'s Google Ads isn't available through the connections service.`);
    return { store, customerId: null, search: (query) => connections.googleAdsSearch(store, query) };
  }
  const account = getAccount(store, 'googleAds');
  const credentials = getCredentials('googleAds');
  const client = new DirectGoogleAds(
    {
      credentials,
      customerId: digitsOnly(account.customerId),
      loginCustomerId: managerFor(account, credentials.loginCustomerId),
    },
    { fetch }
  );
  return { store, customerId: account.customerId, search: (query) => client.search(query) };
}
