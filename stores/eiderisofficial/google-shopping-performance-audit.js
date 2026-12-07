#!/usr/bin/env node

// Read-only Google Ads audit for the active Eideris US Shopping/PMax campaign.
// Usage: node google-shopping-performance-audit.js \
//   --start YYYY-MM-DD --end YYYY-MM-DD \
//   --compare-start YYYY-MM-DD --compare-end YYYY-MM-DD

import { parseArgs } from 'node:util';
import { GoogleAdsApi, enums } from 'google-ads-api';
import { getAccount, getCredentials } from '../../lib/config.js';

const CAMPAIGN_ID = '23996159652';

function productId(itemId) {
  return /^shopify_[^_]+_([^_]+)_/.exec(itemId || '')?.[1] || 'unknown';
}

function round(value, digits = 2) {
  const scale = 10 ** digits;
  return Math.round(Number(value || 0) * scale) / scale;
}

function summarize(map) {
  return [...map.values()]
    .map((row) => ({
      ...row,
      cost: round(row.cost),
      value: round(row.value),
      ctr: row.impressions ? round((100 * row.clicks) / row.impressions) : 0,
      cpc: row.clicks ? round(row.cost / row.clicks) : 0,
      roas: row.cost ? round(row.value / row.cost) : 0,
    }))
    .sort((a, b) => b.cost - a.cost);
}

async function productPerformance(customer, start, end) {
  const rows = await customer.query(`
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
  `);

  const products = new Map();
  for (const row of rows) {
    const id = productId(row.segments?.product_item_id);
    const metrics = row.metrics || {};
    const current = products.get(id) || {
      productId: id,
      title: row.segments?.product_title || 'Unknown',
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
    products.set(id, current);
  }
  return summarize(products);
}

async function devicePerformance(customer, start, end) {
  const rows = await customer.query(`
    SELECT
      campaign.id,
      segments.device,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions,
      metrics.conversions_value
    FROM campaign
    WHERE segments.date BETWEEN '${start}' AND '${end}'
      AND campaign.id = ${CAMPAIGN_ID}
  `);

  const devices = new Map();
  for (const row of rows) {
    const key = enums.Device?.[row.segments?.device] || String(row.segments?.device);
    const metrics = row.metrics || {};
    const current = devices.get(key) || {
      device: key,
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
    devices.set(key, current);
  }
  return summarize(devices);
}

async function campaignConfiguration(customer) {
  const rows = await customer.query(`
    SELECT
      campaign.id,
      campaign.name,
      campaign.status,
      campaign.bidding_strategy_type,
      campaign.maximize_conversion_value.target_roas,
      campaign_budget.amount_micros,
      campaign_budget.status
    FROM campaign
    WHERE campaign.id = ${CAMPAIGN_ID}
  `);
  return rows.map((row) => ({
    campaignId: String(row.campaign?.id),
    name: row.campaign?.name,
    status: enums.CampaignStatus?.[row.campaign?.status] || row.campaign?.status,
    biddingStrategy:
      enums.BiddingStrategyType?.[row.campaign?.bidding_strategy_type] ||
      row.campaign?.bidding_strategy_type,
    targetRoas: row.campaign?.maximize_conversion_value?.target_roas ?? null,
    dailyBudget: round(Number(row.campaign_budget?.amount_micros || 0) / 1e6),
    budgetStatus:
      enums.BudgetStatus?.[row.campaign_budget?.status] || row.campaign_budget?.status,
  }));
}

async function assetGroups(customer) {
  const groups = await customer.query(`
    SELECT campaign.id, asset_group.id, asset_group.name, asset_group.status
    FROM asset_group
    WHERE campaign.id = ${CAMPAIGN_ID}
  `);
  const assets = await customer.query(`
    SELECT campaign.id, asset_group.id, asset_group_asset.field_type, asset_group_asset.status
    FROM asset_group_asset
    WHERE campaign.id = ${CAMPAIGN_ID}
  `);
  const signals = await customer.query(`
    SELECT campaign.id, asset_group.id, asset_group_signal.audience.audience,
      asset_group_signal.search_theme.text
    FROM asset_group_signal
    WHERE campaign.id = ${CAMPAIGN_ID}
  `);

  return groups.map((row) => {
    const id = String(row.asset_group?.id);
    const groupAssets = assets.filter((item) => String(item.asset_group?.id) === id);
    const groupSignals = signals.filter((item) => String(item.asset_group?.id) === id);
    const assetCounts = {};
    for (const item of groupAssets) {
      const status =
        enums.AssetLinkStatus?.[item.asset_group_asset?.status] ||
        String(item.asset_group_asset?.status);
      if (status !== 'ENABLED') continue;
      const type = enums.AssetFieldType?.[item.asset_group_asset?.field_type] || String(item.asset_group_asset?.field_type);
      assetCounts[type] = (assetCounts[type] || 0) + 1;
    }
    return {
      id,
      name: row.asset_group?.name,
      status: enums.AssetGroupStatus?.[row.asset_group?.status] || row.asset_group?.status,
      assetCounts,
      audienceSignals: groupSignals.filter((item) => item.asset_group_signal?.audience?.audience).length,
      searchThemes: groupSignals
        .map((item) => item.asset_group_signal?.search_theme?.text)
        .filter(Boolean),
    };
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      start: { type: 'string' },
      end: { type: 'string' },
      'compare-start': { type: 'string' },
      'compare-end': { type: 'string' },
    },
  });
  if (!values.start || !values.end || !values['compare-start'] || !values['compare-end']) {
    throw new Error('Provide --start, --end, --compare-start and --compare-end.');
  }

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

  const [currentProducts, previousProducts, currentDevices, previousDevices, config, groups] =
    await Promise.all([
      productPerformance(customer, values.start, values.end),
      productPerformance(customer, values['compare-start'], values['compare-end']),
      devicePerformance(customer, values.start, values.end),
      devicePerformance(customer, values['compare-start'], values['compare-end']),
      campaignConfiguration(customer),
      assetGroups(customer),
    ]);

  console.log(JSON.stringify({
    ranges: {
      current: [values.start, values.end],
      previous: [values['compare-start'], values['compare-end']],
    },
    campaign: config,
    assetGroups: groups,
    current: { products: currentProducts, devices: currentDevices },
    previous: { products: previousProducts, devices: previousDevices },
  }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error.message, details: error.errors || null }));
  process.exit(1);
});
