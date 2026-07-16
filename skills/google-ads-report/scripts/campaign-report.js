// Usage: node campaign-report.js --store <eiderisofficial|tooshinyforya> --start YYYY-MM-DD --end YYYY-MM-DD [--level account|campaign|ad_group|keyword]
import { parseArgs } from 'node:util';
import { GoogleAdsApi, enums } from 'google-ads-api';
import { getCredentials, getAccount } from '../../../lib/config.js';
import { microsToCurrency, safeDivide, emitSuccess, emitError } from '../../../lib/output.js';
import { validateDateRange } from '../../../lib/dates.js';

const LEVELS = ['account', 'campaign', 'ad_group', 'keyword'];

function digitsOnly(id) {
  return id ? String(id).replace(/[^0-9]/g, '') : undefined;
}

function buildQuery(level, start, end) {
  const metrics = `metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value, metrics.ctr, metrics.average_cpc`;
  const dateFilter = `segments.date BETWEEN '${start}' AND '${end}'`;

  switch (level) {
    case 'account':
      return `SELECT customer.id, customer.descriptive_name, customer.currency_code, ${metrics}
              FROM customer
              WHERE ${dateFilter}`;
    case 'campaign':
      return `SELECT campaign.id, campaign.name, campaign.status, customer.currency_code, ${metrics}
              FROM campaign
              WHERE ${dateFilter} AND campaign.status != 'REMOVED'
              ORDER BY metrics.cost_micros DESC`;
    case 'ad_group':
      return `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name, ad_group.status, customer.currency_code, ${metrics}
              FROM ad_group
              WHERE ${dateFilter} AND ad_group.status != 'REMOVED'
              ORDER BY metrics.cost_micros DESC`;
    case 'keyword':
      return `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name,
                     ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, customer.currency_code, ${metrics}
              FROM keyword_view
              WHERE ${dateFilter}
              ORDER BY metrics.cost_micros DESC`;
    default:
      throw new Error(`Unknown level "${level}"`);
  }
}

function shapeRow(level, row) {
  const cost = microsToCurrency(row.metrics.cost_micros);
  const conversionsValue = row.metrics.conversions_value ?? 0;
  const base = {
    impressions: row.metrics.impressions ?? 0,
    clicks: row.metrics.clicks ?? 0,
    cost,
    conversions: row.metrics.conversions ?? 0,
    conversionsValue,
    ctr: row.metrics.ctr ?? null,
    avgCpc: microsToCurrency(row.metrics.average_cpc),
    roas: safeDivide(conversionsValue, cost),
  };

  if (level === 'account') {
    return { customerId: row.customer.id, name: row.customer.descriptive_name, ...base };
  }
  if (level === 'campaign') {
    return {
      campaignId: row.campaign.id,
      campaignName: row.campaign.name,
      status: enums.CampaignStatus[row.campaign.status],
      ...base,
    };
  }
  if (level === 'ad_group') {
    return {
      campaignId: row.campaign.id,
      campaignName: row.campaign.name,
      adGroupId: row.ad_group.id,
      adGroupName: row.ad_group.name,
      status: enums.AdGroupStatus[row.ad_group.status],
      ...base,
    };
  }
  // keyword
  return {
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    adGroupId: row.ad_group.id,
    adGroupName: row.ad_group.name,
    keyword: row.ad_group_criterion.keyword.text,
    matchType: enums.KeywordMatchType[row.ad_group_criterion.keyword.match_type],
    ...base,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      level: { type: 'string', default: 'campaign' },
    },
  });

  if (!values.store || !values.start || !values.end) {
    emitError('Missing required arguments: --store, --start, --end are all required.');
    return;
  }
  if (!LEVELS.includes(values.level)) {
    emitError(`Invalid --level "${values.level}" — must be one of: ${LEVELS.join(', ')}`);
    return;
  }

  const { start, end } = validateDateRange(values.start, values.end);
  const credentials = getCredentials('googleAds');
  const account = getAccount(values.store, 'googleAds');

  const client = new GoogleAdsApi({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    developer_token: credentials.developerToken,
  });

  const customer = client.Customer({
    customer_id: digitsOnly(account.customerId),
    login_customer_id: digitsOnly(credentials.loginCustomerId),
    refresh_token: credentials.refreshToken,
  });

  const query = buildQuery(values.level, start, end);
  const rawRows = await customer.query(query);
  const rows = rawRows.map((row) => shapeRow(values.level, row));
  const currency = rawRows[0]?.customer?.currency_code ?? null;

  emitSuccess(
    {
      store: values.store,
      customerId: account.customerId,
      level: values.level,
      dateRange: { start, end },
      currency,
      rowCount: rows.length,
    },
    rows
  );
}

main().catch((err) => {
  emitError(err.message, err.errors ?? undefined);
});
