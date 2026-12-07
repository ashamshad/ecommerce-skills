// Usage: node campaign-report.js --store <configured-store-with-googleAds> --start YYYY-MM-DD --end YYYY-MM-DD [--level account|campaign|ad_group|keyword]
import { parseArgs } from 'node:util';
import { openGoogleAds } from '../../../lib/google-ads.js';
import { emitSuccess, emitError } from '../../../lib/output.js';
import { shapeRow } from './rows.js';
import { validateDateRange } from '../../../lib/dates.js';

const LEVELS = ['account', 'campaign', 'ad_group', 'keyword'];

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
  const ads = await openGoogleAds(values.store);
  const rawRows = await ads.search(buildQuery(values.level, start, end));
  const rows = rawRows.map((row) => shapeRow(values.level, row));
  const currency = rawRows[0]?.customer?.currencyCode ?? null;

  emitSuccess(
    {
      store: values.store,
      customerId: ads.customerId ?? rawRows[0]?.customer?.id ?? null,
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
