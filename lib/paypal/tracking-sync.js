// Pure planning logic for syncing Shopify fulfillment tracking to PayPal.
// No network calls here, so it's fully unit-testable.
import { mapCarrier, isPreShipmentNumber } from './carriers.js';

const PAYPAL_TXN_ID = /^[A-Z0-9]{17,19}$/;
const SKIP_FINANCIAL = new Set(['REFUNDED', 'VOIDED', 'EXPIRED', 'PENDING', 'AUTHORIZED']);

// Every plausible PayPal transaction/capture ID on an order's successful PayPal
// payment transactions: the authorization code plus any *transaction id* /
// *capture id* keys inside the gateway receipt.
export function extractPayPalIds(order) {
  const ids = new Set();
  for (const tx of order.transactions || []) {
    if (!/paypal/i.test(tx.gateway || '')) continue;
    if (tx.status !== 'SUCCESS' || !['SALE', 'CAPTURE'].includes(tx.kind)) continue;
    if (PAYPAL_TXN_ID.test(tx.authorizationCode || '')) ids.add(tx.authorizationCode);
    let receipt = tx.receiptJson;
    if (typeof receipt === 'string') {
      try { receipt = JSON.parse(receipt); } catch { receipt = null; }
    }
    collectIds(receipt, ids);
  }
  return [...ids];
}

function collectIds(node, ids, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return;
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string' && /transaction_?id|capture_?id/i.test(key) && PAYPAL_TXN_ID.test(value)) {
      ids.add(value);
    } else if (value && typeof value === 'object') {
      collectIds(value, ids, depth + 1);
    }
  }
}

export function isPayPalOrder(order) {
  return (order.paymentGatewayNames || []).some((g) => /paypal/i.test(g)) ||
    (order.transactions || []).some((t) => /paypal/i.test(t.gateway || ''));
}

// Matches Shopify PayPal orders to transactions that exist in this PayPal account.
// Returns { matched: [{order, transactionId}], skipped: [{order, reason}] }.
export function matchOrders(orders, paypalTransactions) {
  const accountTxnIds = new Set(
    paypalTransactions.map((t) => t.transaction_info?.transaction_id).filter(Boolean)
  );
  const matched = [];
  const skipped = [];
  for (const order of orders) {
    if (order.test) { skipped.push({ order, reason: 'test order' }); continue; }
    if (!isPayPalOrder(order)) continue; // not our concern, don't report
    if (order.cancelledAt) { skipped.push({ order, reason: 'cancelled' }); continue; }
    if (SKIP_FINANCIAL.has(order.displayFinancialStatus)) {
      skipped.push({ order, reason: `financial status ${order.displayFinancialStatus}` });
      continue;
    }
    const candidates = extractPayPalIds(order);
    if (!candidates.length) {
      skipped.push({ order, reason: 'no PayPal transaction ID found on the Shopify order' });
      continue;
    }
    const inAccount = candidates.filter((id) => accountTxnIds.has(id));
    if (!inAccount.length) {
      skipped.push({
        order,
        reason: `PayPal transaction ${candidates.join('/')} not confirmed as a payment in this PayPal account (other account, permission denied, or <3h old)`,
      });
      continue;
    }
    matched.push({ order, transactionId: inAccount[0] });
  }
  return { matched, skipped };
}

// Turns matched orders + trackers already on PayPal into the trackers to add.
// existingTrackers: Map<transactionId, tracker[]>.
// cjTracking (optional): Map<normalised Shopify tracking number, CjClient.trackInfo()
// result>. When CJ knows a number, its status decides whether the order has
// shipped, and its last-mile number is used when the Shopify number has no
// PayPal carrier (e.g. EQKPT… → Royal Mail GV…GB). Numbers CJ doesn't know
// fall back to the number-format rules.
export function buildTrackers(matched, existingTrackers, { notifyBuyer = false, cjTracking = new Map() } = {}) {
  const toAdd = [];
  const skipped = [];
  for (const { order, transactionId } of matched) {
    const already = new Set(
      (existingTrackers.get(transactionId) || [])
        .filter((t) => t.status !== 'CANCELLED')
        .map((t) => normaliseNumber(t.tracking_number))
    );
    const fulfillments = (order.fulfillments || []).filter((f) => f.status !== 'CANCELLED');
    const infos = fulfillments.flatMap((f) => (f.trackingInfo || []).map((info) => ({ ...info, fulfillment: f })));
    const withNumber = infos.filter((i) => i.number?.trim());
    if (!withNumber.length) {
      skipped.push({ order, transactionId, reason: fulfillments.length ? 'fulfilled without a tracking number in Shopify' : 'not fulfilled in Shopify yet' });
      continue;
    }
    const country = order.shippingAddress?.countryCodeV2;
    const seen = new Set();
    let addedForOrder = 0;
    let alreadyOnPayPal = 0;
    for (const info of withNumber) {
      const number = info.number.trim();
      const key = normaliseNumber(number);
      if (seen.has(key)) continue;
      seen.add(key);
      const cj = cjTracking.get(key);
      const lastMileKey = cj?.lastMileNumber ? normaliseNumber(cj.lastMileNumber) : null;
      if (already.has(key) || (lastMileKey && already.has(lastMileKey))) { alreadyOnPayPal += 1; continue; }

      let chosen = null;
      let shipmentDate = info.fulfillment.createdAt?.slice(0, 10) || null;
      if (cj) {
        if (!cj.shipped) {
          skipped.push({ order, transactionId, reason: `CJ status for ${number} is "${cj.status || 'unknown'}" — not shipped yet` });
          continue;
        }
        const own = isPreShipmentNumber(info) ? null : mapCarrier(info.company, { destinationCountry: country, trackingNumber: number });
        if (own) {
          chosen = { number, carrier: own, url: info.url, source: 'shopify' };
        } else if (cj.lastMileNumber) {
          const lastMile = mapCarrier(cj.lastMileCarrier, { destinationCountry: country, trackingNumber: cj.lastMileNumber });
          if (lastMile) chosen = { number: cj.lastMileNumber, carrier: lastMile, url: null, source: `CJ last mile (${cj.lastMileCarrier})` };
        }
        if (!chosen) {
          skipped.push({ order, transactionId, reason: `CJ says ${number} has shipped ("${cj.status}") but no last-mile carrier/number is known yet` });
          continue;
        }
        if (cj.shippedDate) shipmentDate = cj.shippedDate;
      } else {
        if (isPreShipmentNumber(info)) {
          skipped.push({ order, transactionId, reason: `tracking ${number} is a CJPacket pre-shipment number and CJ had no status for it — likely not shipped yet` });
          continue;
        }
        const carrier = mapCarrier(info.company, { destinationCountry: country, trackingNumber: number });
        if (!carrier) {
          skipped.push({ order, transactionId, reason: `tracking ${number} has no identifiable carrier in Shopify ("${info.company || 'blank'}") — set the real carrier there first` });
          continue;
        }
        chosen = { number, carrier, url: info.url, source: 'shopify' };
      }

      toAdd.push({
        orderName: order.name,
        shopifyCompany: info.company || null,
        shopifyNumber: number,
        numberSource: chosen.source,
        cjStatus: cj?.status || null,
        tracker: {
          transaction_id: transactionId,
          tracking_number: chosen.number,
          status: 'SHIPPED',
          ...chosen.carrier,
          ...(chosen.url && chosen.url.length <= 250 ? { tracking_url: chosen.url } : {}),
          ...(shipmentDate ? { shipment_date: shipmentDate } : {}),
          notify_buyer: notifyBuyer,
        },
      });
      addedForOrder += 1;
    }
    if (!addedForOrder && alreadyOnPayPal) {
      skipped.push({ order, transactionId, reason: 'PayPal already has this tracking' });
    }
  }
  return { toAdd, skipped };
}

const normaliseNumber = (n) => String(n || '').replace(/\s+/g, '').toUpperCase();
