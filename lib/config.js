import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

let accounts;
function loadAccounts() {
  if (accounts) return accounts;
  const file = path.join(repoRoot, 'config', 'accounts.json');
  try {
    accounts = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        `Missing config/accounts.json — copy config/accounts.example.json to config/accounts.json and fill in real customer IDs.`
      );
    }
    throw err;
  }
  return accounts;
}

const REQUIRED_ENV = {
  googleAds: [
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_REFRESH_TOKEN',
  ],
};

export function getCredentials(provider, store) {
  if (provider === 'shopify') {
    // Each Shopify custom app belongs to one shop. Keep the original Eideris
    // variables working, but never use them for another store by accident.
    if (!store) throw new Error('Shopify credentials require a store key');
    const account = getAccount(store, 'shopify');
    const credentialKey = account.credentialPrefix || store.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    const prefix = `SHOPIFY_${credentialKey}`;
    const clientIdKey = `${prefix}_CLIENT_ID`;
    const clientSecretKey = `${prefix}_CLIENT_SECRET`;
    const hasStoreCredentials = Boolean(process.env[clientIdKey] || process.env[clientSecretKey]);
    const useLegacy = store === 'eiderisofficial' && !hasStoreCredentials;
    const clientId = useLegacy ? process.env.SHOPIFY_CLIENT_ID : process.env[clientIdKey];
    const clientSecret = useLegacy ? process.env.SHOPIFY_CLIENT_SECRET : process.env[clientSecretKey];
    const missing = [!clientId && clientIdKey, !clientSecret && clientSecretKey].filter(Boolean);
    if (missing.length) throw new Error(`Missing required .env value(s) for ${store}: ${missing.join(', ')}`);
    return { clientId, clientSecret };
  }

  if (provider === 'paypal') {
    // A PayPal business account can sit behind more than one store, so creds are
    // keyed by the account (e.g. PAYPAL_NOVERLLO_*), not by the store.
    if (!store) throw new Error('PayPal credentials require a store key');
    const account = getAccount(store, 'paypal');
    if (!account.credentialPrefix) {
      throw new Error(`Store "${store}" needs paypal.credentialPrefix in config/accounts.json`);
    }
    const prefix = `PAYPAL_${account.credentialPrefix}`;
    const clientIdKey = `${prefix}_CLIENT_ID`;
    const clientSecretKey = `${prefix}_CLIENT_SECRET`;
    const clientId = process.env[clientIdKey];
    const clientSecret = process.env[clientSecretKey];
    const missing = [!clientId && clientIdKey, !clientSecret && clientSecretKey].filter(Boolean);
    if (missing.length) throw new Error(`Missing required .env value(s) for ${store} PayPal: ${missing.join(', ')}`);
    return { clientId, clientSecret, environment: account.environment || 'live', accountName: account.accountName };
  }

  const required = REQUIRED_ENV[provider];
  if (!required) throw new Error(`Unknown provider "${provider}"`);

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    if (provider === 'googleAds' && missing.includes('GOOGLE_ADS_REFRESH_TOKEN')) {
      throw new Error(
        `Missing GOOGLE_ADS_REFRESH_TOKEN — run skills/google-ads-report/scripts/auth/get-refresh-token.js once to mint it, then paste it into .env.`
      );
    }
    throw new Error(`Missing required .env value(s): ${missing.join(', ')}`);
  }

  if (provider === 'googleAds') {
    return {
      clientId: process.env.GOOGLE_ADS_CLIENT_ID,
      clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET,
      developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN,
      refreshToken: process.env.GOOGLE_ADS_REFRESH_TOKEN,
      loginCustomerId: process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || undefined,
    };
  }

}

export function getAccount(store, provider) {
  const all = loadAccounts();
  const storeConfig = all[store];
  if (!storeConfig) {
    const known = Object.keys(all).join(', ');
    throw new Error(`Unknown store "${store}" — known stores: ${known}`);
  }
  const providerConfig = storeConfig[provider];
  if (!providerConfig) {
    throw new Error(`Store "${store}" has no "${provider}" config in config/accounts.json`);
  }
  if (provider === 'shopify' && (!providerConfig.shopDomain || providerConfig.shopDomain.startsWith('your-'))) {
    throw new Error(`Store "${store}" needs its exact shopify.shopDomain in config/accounts.json`);
  }
  return providerConfig;
}
