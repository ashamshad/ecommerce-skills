// Usage:
//   node scripts/paypal-sync-tracking.js --store thedrenn --start YYYY-MM-DD --end YYYY-MM-DD
//   node scripts/paypal-sync-tracking.js --store thedrenn --start ... --end ... --apply --orders "#1042,#1047"
//
// Finds Shopify orders paid through PayPal, takes their fulfillment tracking
// numbers, checks which ones PayPal doesn't have yet, and (only with --apply and
// an explicit --orders list) adds them to the PayPal transaction.
//
// Dry run by default: reads Shopify + PayPal (+ CJ tracking when CJ_API_KEY is
// set) and prints the exact trackers it would add, plus every order it skipped
// and why. Nothing is written.
//
// CJ is the source of truth for whether a CJ-fulfilled order has actually left
// the warehouse: "Processing" numbers are skipped, and for shipped CJPacket
// numbers PayPal gets the last-mile carrier's number (e.g. Royal Mail GV…GB).
// Buyers are NOT emailed by PayPal unless --notify-buyer is passed.
import { parseArgs } from 'node:util';
import { getCredentials } from '../lib/config.js';
import { emitSuccess, emitError } from '../lib/output.js';
import { validateDateRange } from '../lib/dates.js';
import { openShopify, isAccessDeniedFor } from '../lib/shopify.js';
import { PayPalClient } from '../lib/paypal/client.js';
import { CjClient } from '../lib/cj/client.js';
import { matchOrders, buildTrackers, isPayPalOrder, extractPayPalIds } from '../lib/paypal/tracking-sync.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const ORDER_FIELDS = `
  id
  name
  test
  createdAt
  cancelledAt
  displayFinancialStatus
  displayFulfillmentStatus
  paymentGatewayNames
  shippingAddress { countryCodeV2 }
  transactions(first: 20) { kind status gateway authorizationCode receiptJson processedAt }
  fulfillments(first: 20) { status createdAt trackingInfo(first: 10) { number company url } }
`;

async function fetchOrders(shop, start, end) {
  let fields = ORDER_FIELDS;
  let cursor = null;
  const orders = [];
  const searchQuery = `created_at:>=${start} created_at:<=${end}T23:59:59Z`;
  while (true) {
    const json = await shop.graphql(`
      query Orders($cursor: String, $q: String!) {
        orders(first: 50, after: $cursor, query: $q, sortKey: CREATED_AT) {
          pageInfo { hasNextPage endCursor }
          nodes { ${fields} }
        }
      }`, { cursor, q: searchQuery });
    if (json.errors) {
      // Shipping country is only used to pick InPost UK vs PL; drop it if the
      // app lacks protected-customer-data access rather than failing.
      if (!orders.length && fields.includes('shippingAddress') && isAccessDeniedFor(json.errors, 'shippingAddress')) {
        fields = fields.replace('shippingAddress { countryCodeV2 }', '');
        continue;
      }
      throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    }
    orders.push(...json.data.orders.nodes);
    if (!json.data.orders.pageInfo.hasNextPage) break;
    cursor = json.data.orders.pageInfo.endCursor;
  }
  return orders;
}

function parseOrderList(value) {
  return new Set(String(value || '').split(',').map((s) => s.trim().replace(/^#/, '')).filter(Boolean).map((s) => `#${s}`));
}

const summarise = (skipped) => skipped.map(({ order, transactionId, reason }) => ({
  order: order.name, ...(transactionId ? { paypalTransactionId: transactionId } : {}), reason,
}));

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      apply: { type: 'boolean', default: false },
      orders: { type: 'string' },
      'notify-buyer': { type: 'boolean', default: false },
    },
  });
  if (!values.store || !values.start || !values.end) {
    throw new Error('Usage: --store <store> --start YYYY-MM-DD --end YYYY-MM-DD [--apply --orders "#1001,#1002"] [--notify-buyer]');
  }
  const { start, end } = validateDateRange(values.start, values.end);
  const approved = parseOrderList(values.orders);
  if (values.apply && !approved.size) {
    throw new Error('--apply requires --orders "#1001,#1002" listing the exact orders approved from the dry run');
  }

  const paypalCreds = getCredentials('paypal', values.store);
  const paypal = new PayPalClient(paypalCreds);
  const shop = await openShopify(values.store);

  const orders = await fetchOrders(shop, start, end);
  const paypalOrders = orders.filter(isPayPalOrder);

  // Search a little either side: PayPal capture times can differ from Shopify's
  // order creation time. PayPal rejects future end dates, so clamp to now.
  const searchStart = new Date(new Date(`${start}T00:00:00Z`).getTime() - DAY_MS);
  const searchEnd = new Date(Math.min(Date.now() - 60_000, new Date(`${end}T23:59:59Z`).getTime() + 3 * DAY_MS));
  let paypalTransactions = [];
  let ownershipCheck = 'transaction-search';
  if (paypalOrders.length) {
    try {
      paypalTransactions = await paypal.searchTransactions({ start: searchStart, end: searchEnd });
    } catch (error) {
      if (error.status !== 403) throw error;
      // Transaction Search not granted: confirm each Shopify-side ID by looking
      // the capture up directly. PayPal only returns captures this account owns.
      ownershipCheck = 'capture-lookup (Transaction Search denied)';
      const ids = new Set(paypalOrders.flatMap(extractPayPalIds));
      for (const id of ids) {
        const capture = await paypal.getCapture(id);
        if (capture?.id) paypalTransactions.push({ transaction_info: { transaction_id: capture.id } });
      }
    }
  }

  const { matched, skipped: unmatched } = matchOrders(orders, paypalTransactions);
  const existing = new Map();
  for (const { transactionId } of matched) {
    if (!existing.has(transactionId)) existing.set(transactionId, await paypal.listTrackers(transactionId));
  }
  // CJ status for every Shopify tracking number PayPal doesn't already have.
  const cjTracking = new Map();
  const cjLookup = { used: Boolean(process.env.CJ_API_KEY), checked: 0, unknown: 0, errors: [] };
  if (cjLookup.used) {
    const cj = new CjClient({ apiKey: process.env.CJ_API_KEY });
    const norm = (n) => String(n || '').replace(/\s+/g, '').toUpperCase();
    const numbers = new Set();
    for (const { order, transactionId } of matched) {
      const onPayPal = new Set((existing.get(transactionId) || []).map((t) => norm(t.tracking_number)));
      for (const f of order.fulfillments || []) {
        for (const t of f.trackingInfo || []) if (t.number?.trim() && !onPayPal.has(norm(t.number))) numbers.add(t.number.trim());
      }
    }
    for (const number of numbers) {
      try {
        const info = await cj.trackInfo(number);
        cjLookup.checked += 1;
        if (info) cjTracking.set(norm(number), info); else cjLookup.unknown += 1;
      } catch (error) {
        cjLookup.errors.push({ number, error: error.message });
      }
    }
  }
  const { toAdd, skipped: notAdded } = buildTrackers(matched, existing, { notifyBuyer: values['notify-buyer'], cjTracking });

  const rows = toAdd.map(({ orderName, shopifyCompany, shopifyNumber, numberSource, cjStatus, tracker }) => ({
    order: orderName,
    paypalTransactionId: tracker.transaction_id,
    trackingNumber: tracker.tracking_number,
    numberSource,
    shopifyNumber,
    cjStatus,
    shopifyCarrier: shopifyCompany,
    paypalCarrier: tracker.carrier === 'OTHER' ? `OTHER (${tracker.carrier_name_other})` : tracker.carrier,
    status: tracker.status,
    shipmentDate: tracker.shipment_date || null,
    notifyBuyer: tracker.notify_buyer,
  }));
  const meta = {
    store: values.store,
    paypalAccount: paypalCreds.accountName || null,
    paypalEnvironment: paypalCreds.environment,
    period: { start, end },
    shopifyOrders: orders.length,
    paypalPaidOrders: paypalOrders.length,
    ownershipCheck,
    cjLookup: cjLookup.used ? cjLookup : 'skipped (no CJ_API_KEY) — number-format rules only',
    paypalTransactionsConfirmed: paypalTransactions.length,
    ordersMatchedToPayPal: matched.length,
    trackersMissingOnPayPal: toAdd.length,
    skipped: [...summarise(unmatched), ...summarise(notAdded)],
  };

  if (!values.apply) {
    emitSuccess({ ...meta, mode: 'dry-run', note: 'Nothing written. Re-run with --apply --orders "<approved orders>" to add these.' }, rows);
    return;
  }

  const plannedOrders = new Set(toAdd.map((t) => t.orderName));
  const notInPlan = [...approved].filter((o) => !plannedOrders.has(o));
  if (notInPlan.length) {
    throw new Error(`These --orders have nothing to add in this period (check the dry run): ${notInPlan.join(', ')}`);
  }
  const selected = toAdd.filter((t) => approved.has(t.orderName));
  const { added, errors } = await paypal.addTrackers(selected.map((t) => t.tracker));

  // Read back from PayPal so the report reflects what's actually stored.
  const verified = [];
  for (const t of selected) {
    const trackers = await paypal.listTrackers(t.tracker.transaction_id);
    const present = trackers.some((x) => String(x.tracking_number).replace(/\s+/g, '').toUpperCase() ===
      t.tracker.tracking_number.replace(/\s+/g, '').toUpperCase());
    verified.push({ order: t.orderName, paypalTransactionId: t.tracker.transaction_id, trackingNumber: t.tracker.tracking_number, onPayPal: present });
  }
  emitSuccess({
    ...meta,
    mode: 'apply',
    requested: selected.length,
    acceptedByPayPal: added.length,
    paypalErrors: errors.map((e) => ({ name: e.name, message: e.message, details: e.details, debugId: e.debug_id })),
  }, verified);
  if (errors.length || verified.some((v) => !v.onPayPal)) process.exitCode = 2;
}

main().catch((error) => emitError(error.message, error.debugId ? { paypalDebugId: error.debugId } : undefined));
