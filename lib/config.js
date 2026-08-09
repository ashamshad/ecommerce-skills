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
  shopify: ['SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET'],
};

export function getCredentials(provider) {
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

  if (provider === 'shopify') {
    // Single custom-app credential pair shared across stores, matching how
    // update-variants-publishing is set up today. If a second store gets its
    // own Shopify custom app, this will need per-store env vars instead.
    return {
      clientId: process.env.SHOPIFY_CLIENT_ID,
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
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
  return providerConfig;
}
