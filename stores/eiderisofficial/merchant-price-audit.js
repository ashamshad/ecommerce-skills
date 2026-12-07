#!/usr/bin/env node

import { OAuth2Client } from 'google-auth-library';
import { GoogleAdsApi } from 'google-ads-api';
import { getAccount, getCredentials } from '../../lib/config.js';

const MERCHANT_ID = '5688144758';
const USD_FEED_LABEL = 'USD_103475151177';
const USD_PRIMARY_SOURCE = `accounts/${MERCHANT_ID}/dataSources/10586456097`;
const CAMPAIGN_ID = '23996159652';
const RECENT_START = '2026-08-31';
const RECENT_END = '2026-09-07';
const LIFETIME_START = '2026-07-05';
const LIFETIME_END = '2026-09-07';

function amount(price) {
  return price ? Number(price.amountMicros) / 1e6 : null;
}

function productId(offerId) {
  return /^shopify_[^_]+_([^_]+)_([^_]+)$/.exec(offerId || '')?.[1] || 'unknown';
}

function variantLabel(title) {
  return title?.split(' / ').at(-1)?.trim() || 'Default';
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function accessToken() {
  const credentials = getCredentials('googleAds');
  const oauth = new OAuth2Client(credentials.clientId, credentials.clientSecret);
  oauth.setCredentials({ refresh_token: credentials.refreshToken });
  const result = await oauth.getAccessToken();
  if (!result.token) throw new Error('OAuth did not return an access token.');
  return result.token;
}

async function api(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function merchantReport(token, query) {
  const results = [];
  let pageToken;
  do {
    const page = await api(
      token,
      `https://merchantapi.googleapis.com/reports/v1/accounts/${MERCHANT_ID}/reports:search`,
      {
        method: 'POST',
        body: JSON.stringify({ query, pageSize: 1000, ...(pageToken ? { pageToken } : {}) }),
      }
    );
    results.push(...(page.results || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return results;
}

async function merchantProducts(token) {
  const products = [];
  let pageToken;
  do {
    const url = new URL(
      `https://merchantapi.googleapis.com/products/v1/accounts/${MERCHANT_ID}/products`
    );
    url.searchParams.set('pageSize', '1000');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await api(token, url);
    products.push(...(page.products || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return products;
}

async function adsPerformance(start, end) {
  const credentials = getCredentials('googleAds');
  const account = getAccount('eiderisofficial', 'googleAds');
  const client = new GoogleAdsApi({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    developer_token: credentials.developerToken,
  });
  const customer = client.Customer({
    customer_id: String(account.customerId).replace(/\D/g, ''),
    login_customer_id: String(credentials.loginCustomerId).replace(/\D/g, ''),
    refresh_token: credentials.refreshToken,
  });
  const query = `
    SELECT
      campaign.id,
      segments.product_item_id,
      segments.product_title,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value
    FROM shopping_performance_view
    WHERE segments.date BETWEEN '${start}' AND '${end}'
      AND campaign.id = ${CAMPAIGN_ID}
  `;
  const rows = await customer.query(query);
  const map = new Map();
  for (const row of rows) {
    const id = row.segments?.product_item_id?.toLowerCase();
    if (!id) continue;
    const metrics = row.metrics || {};
    const current = map.get(id) || {
      title: row.segments?.product_title,
      impressions: 0,
      clicks: 0,
      cost: 0,
      conversions: 0,
      value: 0,
    };
    current.impressions += Number(metrics.impressions || 0);
    current.clicks += Number(metrics.clicks || 0);
    current.cost += Number(metrics.cost_micros || 0) / 1e6;
    current.conversions += Number(metrics.conversions || 0);
    current.value += Number(metrics.conversions_value || 0);
    map.set(id, current);
  }
  return map;
}

function totals(rows, performance) {
  const result = { impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 };
  for (const row of rows) {
    const p = performance.get(row.offerId.toLowerCase());
    if (!p) continue;
    for (const key of Object.keys(result)) result[key] += p[key] || 0;
  }
  return {
    ...result,
    cost: Number(result.cost.toFixed(2)),
    value: Number(result.value.toFixed(2)),
  };
}

function performanceByProduct(performance) {
  const groups = new Map();
  for (const [offerId, row] of performance) {
    const pid = productId(offerId);
    const current = groups.get(pid) || {
      productId: pid,
      exampleTitle: row.title,
      impressions: 0,
      clicks: 0,
      cost: 0,
      conversions: 0,
      value: 0,
    };
    for (const key of ['impressions', 'clicks', 'cost', 'conversions', 'value']) {
      current[key] += row[key] || 0;
    }
    groups.set(pid, current);
  }
  return [...groups.values()]
    .map((row) => ({ ...row, cost: Number(row.cost.toFixed(2)), value: Number(row.value.toFixed(2)) }))
    .sort((a, b) => b.cost - a.cost);
}

async function main() {
  const token = await accessToken();
  const [priceRows, products, recent, lifetime] = await Promise.all([
    merchantReport(
      token,
      `SELECT id, offer_id, suggested_price, price, effectiveness, title, brand,
        category_l1, product_type_l1, predicted_impressions_change_fraction,
        predicted_clicks_change_fraction, predicted_conversions_change_fraction
       FROM price_insights_product_view`
    ),
    merchantProducts(token),
    adsPerformance(RECENT_START, RECENT_END),
    adsPerformance(LIFETIME_START, LIFETIME_END),
  ]);

  const usdProducts = products.filter(
    (product) => product.feedLabel === USD_FEED_LABEL && product.dataSource === USD_PRIMARY_SOURCE
  );
  const byOffer = new Map(usdProducts.map((product) => [product.offerId, product]));
  const rawSuggestions = priceRows.map((row) => row.priceInsightsProductView);
  const active = rawSuggestions.filter((row) => {
    const product = byOffer.get(row.offerId);
    return product && !product.productAttributes?.excludedDestinations?.includes('SHOPPING_ADS');
  });
  const excluded = rawSuggestions.filter((row) => !active.includes(row));

  const groups = new Map();
  for (const row of active) {
    const pid = productId(row.offerId);
    const key = `${pid}|${variantLabel(row.title)}`;
    const group = groups.get(key) || { productId: pid, variant: variantLabel(row.title), rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }

  const groupSummary = [...groups.values()]
    .map((group) => {
      const current = group.rows.map((row) => amount(row.price));
      const suggested = group.rows.map((row) => amount(row.suggestedPrice));
      const effect = { HIGH: 0, MEDIUM: 0, LOW: 0 };
      for (const row of group.rows) effect[row.effectiveness] = (effect[row.effectiveness] || 0) + 1;
      const currentMedian = median(current);
      const suggestedMedian = median(suggested);
      return {
        productId: group.productId,
        exampleTitle: group.rows[0].title,
        variant: group.variant,
        suggestions: group.rows.length,
        effect,
        current: { min: Math.min(...current), median: currentMedian, max: Math.max(...current) },
        suggested: {
          min: Math.min(...suggested),
          median: suggestedMedian,
          max: Math.max(...suggested),
        },
        medianReductionPct: Number((100 * (1 - suggestedMedian / currentMedian)).toFixed(1)),
        predictedConversionLiftMedian: Number(
          median(group.rows.map((row) => row.predictedConversionsChangeFraction || 0)).toFixed(3)
        ),
        recentAds: totals(group.rows, recent),
        lifetimeAds: totals(group.rows, lifetime),
      };
    })
    .sort((a, b) => a.productId.localeCompare(b.productId) || a.variant.localeCompare(b.variant));

  const effectiveness = (rows) =>
    Object.fromEntries(
      ['HIGH', 'MEDIUM', 'LOW'].map((value) => [
        value,
        rows.filter((row) => row.effectiveness === value).length,
      ])
    );

  console.log(
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        reportRanges: {
          recent: [RECENT_START, RECENT_END],
          lifetime: [LIFETIME_START, LIFETIME_END],
        },
        counts: {
          rawUsdSuggestions: rawSuggestions.length,
          excludedFromShoppingAds: excluded.length,
          actionableAdvertisedSuggestions: active.length,
          effectiveness: effectiveness(active),
        },
        allActiveSuggestionAds: {
          recent: totals(active, recent),
          lifetime: totals(active, lifetime),
        },
        adsDiagnostics: {
          recentRows: recent.size,
          lifetimeRows: lifetime.size,
          recentSampleIds: [...recent.keys()].slice(0, 5),
          matchingActiveRecentRows: active.filter((row) => recent.has(row.offerId.toLowerCase())).length,
          matchingActiveLifetimeRows: active.filter((row) => lifetime.has(row.offerId.toLowerCase())).length,
        },
        productPerformance: {
          recent: performanceByProduct(recent),
          lifetime: performanceByProduct(lifetime),
        },
        groups: groupSummary,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error?.stack || error?.message || JSON.stringify(error, null, 2) || String(error));
  process.exitCode = 1;
});
