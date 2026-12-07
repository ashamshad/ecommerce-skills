#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2026-07';
const THEME_ID = '180457505097';
const THEME_NAME = 'Eideris Official by Aaiydh';
const ASSET_KEY = 'snippets/product-size-chart.liquid';

const BEFORE = `  @media screen and (max-width: 749px) {
    .size-chart-modal {
      width: calc(100% - 2rem);
      max-height: 90vh;
    }

    .size-chart-modal__header,
    .size-chart-modal__body {
      padding-left: 1.6rem;
      padding-right: 1.6rem;
    }
  }
`;

const AFTER = `  @media screen and (max-width: 749px) {
    .size-chart-modal {
      width: calc(100% - 1rem);
      max-height: calc(100vh - 1rem);
      max-height: calc(100dvh - 1rem);
      border-radius: 0.5rem;
    }

    .size-chart-modal__header {
      padding: 0.8rem 1.2rem;
    }

    .size-chart-modal__header h2 {
      font-size: 1.7rem;
    }

    .size-chart-modal__close {
      width: 2.8rem;
      height: 2.8rem;
      font-size: 2.3rem;
    }

    .size-chart-modal__body {
      padding: 0.2rem 1rem 1rem;
    }

    .size-chart-section {
      padding-top: 0.8rem;
    }

    .size-chart-section + .size-chart-section {
      margin-top: 0.8rem;
    }

    .size-chart-section h3 {
      margin-bottom: 0.5rem;
      font-size: 1.5rem;
    }

    .size-chart-table {
      width: 100%;
      min-width: 0;
      table-layout: fixed;
      font-size: 1.05rem;
      line-height: 1.15;
    }

    .size-chart-table th,
    .size-chart-table td {
      padding: 0.35rem 0.4rem;
      white-space: nowrap;
    }

    .size-chart-table th:first-child {
      width: 24%;
    }

    .size-chart-table th:nth-child(2),
    .size-chart-table th:nth-child(3) {
      width: 38%;
    }

    .size-chart-note {
      margin-top: 0.5rem;
      font-size: 1.05rem;
      line-height: 1.25;
    }
  }
`;

async function getTheme(shopDomain, accessToken) {
  const response = await fetch(`https://${shopDomain}/admin/api/${API_VERSION}/themes.json`, {
    headers: { 'X-Shopify-Access-Token': accessToken },
  });
  const json = await response.json();
  const theme = json.themes?.find((item) => String(item.id) === THEME_ID);
  if (!response.ok || theme?.role !== 'main' || theme?.name !== THEME_NAME) {
    throw new Error(`Theme safety check failed: ${JSON.stringify(theme || json.errors || json)}`);
  }
  return theme;
}

async function getAsset(shopDomain, accessToken) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(ASSET_KEY)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const json = await response.json();
  if (!response.ok || !json.asset?.value) {
    throw new Error(`Could not read ${ASSET_KEY}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putAsset(shopDomain, accessToken, value) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key: ASSET_KEY, value } }),
  });
  const json = await response.json();
  if (!response.ok || json.asset?.key !== ASSET_KEY) {
    throw new Error(`Could not update ${ASSET_KEY}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}

async function main() {
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const account = getAccount('eiderisofficial', 'shopify');
  const token = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );
  if (APPLY && !token.scope?.split(',').map((item) => item.trim()).includes('write_themes')) {
    throw new Error('Missing required scope write_themes.');
  }

  const [theme, current] = await Promise.all([
    getTheme(account.shopDomain, token.accessToken),
    getAsset(account.shopDomain, token.accessToken),
  ]);
  const alreadyApplied = current.includes('max-height: calc(100dvh - 1rem);');
  if (!alreadyApplied && !current.includes(BEFORE)) {
    throw new Error('The live mobile CSS does not match the approved before-state.');
  }
  const updated = alreadyApplied ? current : current.replace(BEFORE, AFTER);

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? 'apply' : 'dry-run',
        theme: { id: theme.id, name: theme.name, role: theme.role },
        asset: ASSET_KEY,
        desktopChanged: false,
        mobileBreakpoint: 'max-width: 749px',
        alreadyApplied,
      },
      null,
      2
    )
  );

  if (!APPLY) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDirectory = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'backups',
    `size-chart-mobile-${stamp}`
  );
  mkdirSync(backupDirectory, { recursive: true });
  writeFileSync(path.join(backupDirectory, 'product-size-chart.liquid'), current);
  if (!alreadyApplied) await putAsset(account.shopDomain, token.accessToken, updated);

  let saved = '';
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    saved = await getAsset(account.shopDomain, token.accessToken);
    if (saved.includes(AFTER)) break;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  if (!saved.includes(AFTER)) throw new Error('Post-write compact mobile CSS verification failed.');
  if (!saved.includes('font-size: 2.4rem;') || !saved.includes('min-width: 52rem;')) {
    throw new Error('Desktop size-chart styles were unexpectedly changed.');
  }

  console.log(JSON.stringify({ status: 'complete', backupDirectory }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
