// Usage: node pl-report.js --store <store> --start YYYY-MM-DD --end YYYY-MM-DD
//   [--exclude-order <name-or-id> ...] [--out <path>]
//
// Buckets the date range into complete 7-day weeks (any trailing partial week
// is skipped, not padded), calls the sibling shopify-sales-report and
// google-ads-report scripts per week, and writes one combined P&L CSV row per
// week plus a TOTAL row. Never re-implements either API call — always shells
// out to the sibling scripts so their data model stays the single source of
// truth.
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDateRange } from '../../../lib/dates.js';
import { serializeCsv } from '../../../lib/csv.js';
import { emitError } from '../../../lib/output.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '../../..');
const SALES_SCRIPT = join(REPO_ROOT, 'skills/shopify-sales-report/scripts/sales-report.js');
const ADS_SCRIPT = join(REPO_ROOT, 'skills/google-ads-report/scripts/campaign-report.js');

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetweenInclusive(start, end) {
  return Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}

function weekBuckets(start, end) {
  const buckets = [];
  let cursor = start;
  while (true) {
    const weekEnd = addDays(cursor, 6);
    if (weekEnd > end) break;
    buckets.push({ start: cursor, end: weekEnd });
    cursor = addDays(cursor, 7);
  }
  return { buckets, remainderStart: cursor };
}

function runScript(scriptPath, args) {
  // Reuse the exact Node binary that launched this report. On machines with
  // multiple Node installations, a bare `node` may resolve to an older binary
  // that cannot run the ESM-based sibling reports.
  const out = execFileSync(process.execPath, [scriptPath, ...args], { encoding: 'utf8' });
  return JSON.parse(out);
}

function round2(n) {
  return n == null ? null : Math.round(n * 100) / 100;
}

// Fraction (e.g. 0.6236) -> percent, 2dp (62.36).
function pct(n) {
  return n == null ? null : Math.round(n * 10000) / 100;
}

function blank(v) {
  return v == null ? '' : v;
}

const HEADER = [
  'week_start', 'week_end',
  'gross_sales', 'discounts', 'refunds', 'net_sales',
  'cogs', 'gross_profit', 'gross_margin_pct',
  'orders', 'aov', 'new_customers', 'returning_customers',
  'ad_spend', 'impressions', 'clicks', 'ctr_pct', 'avg_cpc',
  'ads_conversions', 'ads_conv_value', 'ads_reported_roas', 'blended_roas',
  'cac', 'net_profit_est', 'net_margin_pct', 'notes',
];

function computeWeekRow(bucket, sales, ads) {
  const s = sales.meta;
  const a = ads.rows[0] ?? {
    impressions: 0, clicks: 0, cost: 0, conversions: 0, conversionsValue: 0, ctr: null, avgCpc: null, roas: null,
  };

  const orders = s.orderCount;
  const netSales = s.netSales;
  // Zero orders is a real, known zero — not missing data. A partial cost
  // catalog (costDataAvailable: false) with orders > 0 is genuinely unknown,
  // so that stays null/blank rather than being reported as 0.
  const cogs = orders > 0 ? s.totalCogs : 0;
  const grossProfit = orders > 0 ? s.grossProfit : 0;
  const grossMarginPct = orders > 0 ? s.grossMarginPct : null;

  const adSpend = a.cost;
  const netProfitEst = grossProfit != null ? grossProfit - adSpend : null;
  const netMarginPct = netProfitEst != null && netSales ? netProfitEst / netSales : null;
  const blendedRoas = adSpend ? netSales / adSpend : null;
  const cac = s.newCustomerOrders ? adSpend / s.newCustomerOrders : null;

  const notes = [];
  if (orders > 0 && !s.costDataAvailable) {
    notes.push(`Cost data incomplete this week (${s.uncostedUnits} uncosted unit(s)) — COGS/margin understated.`);
  }
  if (s.manuallyExcluded?.count) {
    notes.push(`${s.manuallyExcluded.count} order(s) manually excluded (${s.manuallyExcluded.value} ${s.currency}).`);
  }

  return [
    bucket.start, bucket.end,
    round2(s.grossSales), round2(s.discounts), round2(s.refunds), round2(netSales),
    blank(round2(cogs)), blank(round2(grossProfit)), blank(pct(grossMarginPct)),
    orders, blank(round2(s.aov)), blank(s.newCustomerOrders), blank(s.returningCustomerOrders),
    round2(adSpend), a.impressions, a.clicks, blank(pct(a.ctr)), blank(round2(a.avgCpc)),
    a.conversions, round2(a.conversionsValue), blank(round2(a.roas)), blank(round2(blendedRoas)),
    cac == null ? 'N/A' : round2(cac), blank(round2(netProfitEst)), blank(pct(netMarginPct)),
    notes.join(' '),
  ];
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      'exclude-order': { type: 'string', multiple: true, default: [] },
      out: { type: 'string' },
    },
  });

  if (!values.store || !values.start || !values.end) {
    emitError('Missing required arguments: --store, --start, --end are all required.');
    return;
  }

  const { start, end } = validateDateRange(values.start, values.end);
  const { buckets, remainderStart } = weekBuckets(start, end);

  if (buckets.length === 0) {
    emitError(`Range ${start} to ${end} doesn't contain one full 7-day week.`);
    return;
  }

  const excludeArgs = values['exclude-order'].flatMap((v) => ['--exclude-order', v]);

  const rows = [];
  let currency = null;

  const totals = {
    grossSales: 0, discounts: 0, refunds: 0, netSales: 0, cogs: 0, grossProfit: 0,
    orders: 0, newCustomers: 0, returningCustomers: 0,
    adSpend: 0, impressions: 0, clicks: 0, adsConversions: 0, adsConvValue: 0,
  };

  for (const bucket of buckets) {
    const sales = runScript(SALES_SCRIPT, [
      '--store', values.store, '--start', bucket.start, '--end', bucket.end, ...excludeArgs,
    ]);
    const ads = runScript(ADS_SCRIPT, [
      '--store', values.store, '--start', bucket.start, '--end', bucket.end, '--level', 'account',
    ]);

    if (currency && sales.meta.currency !== currency) {
      emitError(`Currency changed mid-range for ${values.store} (${currency} -> ${sales.meta.currency}) — unexpected, stopping rather than mixing totals.`);
      return;
    }
    if (sales.meta.currency !== ads.meta.currency) {
      emitError(`Currency mismatch: Shopify=${sales.meta.currency}, Google Ads=${ads.meta.currency} for ${values.store} — this script doesn't do FX conversion, so it refuses to combine mismatched currencies. Convert one side first.`);
      return;
    }
    currency = sales.meta.currency;

    rows.push(computeWeekRow(bucket, sales, ads));

    const s = sales.meta;
    const a = ads.rows[0] ?? { impressions: 0, clicks: 0, cost: 0, conversions: 0, conversionsValue: 0 };
    totals.grossSales += s.grossSales;
    totals.discounts += s.discounts;
    totals.refunds += s.refunds;
    totals.netSales += s.netSales;
    totals.cogs += s.orderCount > 0 ? (s.totalCogs ?? 0) : 0;
    totals.grossProfit += s.orderCount > 0 ? (s.grossProfit ?? 0) : 0;
    totals.orders += s.orderCount;
    totals.newCustomers += s.newCustomerOrders ?? 0;
    totals.returningCustomers += s.returningCustomerOrders ?? 0;
    totals.adSpend += a.cost;
    totals.impressions += a.impressions;
    totals.clicks += a.clicks;
    totals.adsConversions += a.conversions;
    totals.adsConvValue += a.conversionsValue;
  }

  const totalGrossMarginPct = totals.netSales ? totals.grossProfit / totals.netSales : null;
  const totalNetProfitEst = totals.grossProfit - totals.adSpend;
  const totalNetMarginPct = totals.netSales ? totalNetProfitEst / totals.netSales : null;
  const totalBlendedRoas = totals.adSpend ? totals.netSales / totals.adSpend : null;
  const totalAdsRoas = totals.adSpend ? totals.adsConvValue / totals.adSpend : null;
  const totalCac = totals.newCustomers ? totals.adSpend / totals.newCustomers : null;
  const totalCtr = totals.impressions ? totals.clicks / totals.impressions : null;
  const totalAvgCpc = totals.clicks ? totals.adSpend / totals.clicks : null;
  const totalAov = totals.orders ? totals.netSales / totals.orders : null;

  rows.push([
    'TOTAL', `${buckets.length} weeks`,
    round2(totals.grossSales), round2(totals.discounts), round2(totals.refunds), round2(totals.netSales),
    round2(totals.cogs), round2(totals.grossProfit), blank(pct(totalGrossMarginPct)),
    totals.orders, blank(round2(totalAov)), totals.newCustomers, totals.returningCustomers,
    round2(totals.adSpend), totals.impressions, totals.clicks, blank(pct(totalCtr)), blank(round2(totalAvgCpc)),
    totals.adsConversions, round2(totals.adsConvValue), blank(round2(totalAdsRoas)), blank(round2(totalBlendedRoas)),
    totalCac == null ? 'N/A' : round2(totalCac), round2(totalNetProfitEst), blank(pct(totalNetMarginPct)),
    '',
  ]);

  const csv = serializeCsv([HEADER, ...rows]);
  const outPath = values.out ?? join(REPO_ROOT, 'stores', values.store, 'reports', `pl-weekly_${start}_${end}.csv`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, csv, 'utf8');

  const lastWeekEnd = buckets[buckets.length - 1].end;
  const skippedDays = remainderStart <= end ? daysBetweenInclusive(remainderStart, end) : 0;

  console.log(JSON.stringify({
    meta: {
      store: values.store,
      currency,
      weeksWritten: buckets.length,
      firstWeekStart: buckets[0].start,
      lastWeekEnd,
      outputPath: outPath,
      skippedTrailingDays: skippedDays,
      skippedTrailingRange: skippedDays > 0 ? { start: remainderStart, end } : null,
    },
  }, null, 2));
}

main().catch((err) => {
  emitError(err.message, err.errors ?? undefined);
});
