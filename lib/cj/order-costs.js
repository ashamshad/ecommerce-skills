// Sums a store's CJ order costs by the month they were paid. Orders come from the connections
// service (ConnectionsClient.cjOrders), already without customer details. Unpaid orders aren't
// costs yet, so they're counted apart. Nothing here talks to CJ, so it can be tested alone.

const round = (n) => Math.round(n * 100) / 100;

/**
 * @param orders [{ orderNumber, status, createdAt, paidAt?, currency, productAmount, shippingAmount, totalAmount }]
 * @param range { from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD' }, on the day paid, both included
 */
export function orderCosts(orders, { from, to } = {}) {
  const inRange = (day) => (!from || day >= from) && (!to || day <= to);
  const months = new Map();
  const unpaid = [];
  const currencies = new Set();
  for (const order of orders) {
    if (!order.paidAt) {
      unpaid.push(order);
      continue;
    }
    const day = order.paidAt.slice(0, 10);
    if (!inRange(day)) continue;
    currencies.add(order.currency || 'USD');
    const month = day.slice(0, 7);
    const row = months.get(month) ?? { month, orders: 0, product: 0, shipping: 0, total: 0 };
    row.orders += 1;
    row.product += order.productAmount;
    row.shipping += order.shippingAmount;
    row.total += order.totalAmount;
    months.set(month, row);
  }
  const rows = [...months.values()].sort((a, b) => a.month.localeCompare(b.month))
    .map((r) => ({ ...r, product: round(r.product), shipping: round(r.shipping), total: round(r.total) }));
  const sum = (key) => round(rows.reduce((n, r) => n + r[key], 0));
  return {
    currency: currencies.size === 1 ? [...currencies][0] : [...currencies].join('/') || 'USD',
    rows,
    totals: { orders: rows.reduce((n, r) => n + r.orders, 0), product: sum('product'), shipping: sum('shipping'), total: sum('total') },
    unpaid: unpaid.filter((o) => inRange(o.createdAt.slice(0, 10))),
  };
}

/** A Markdown table of the summary. */
export function orderCostsMarkdown(store, summary) {
  const money = (n) => n.toFixed(2);
  const { currency, rows, totals, unpaid } = summary;
  return [
    `# CJ order costs for ${store} (${currency}, by the month paid)`,
    '',
    '| Month | Orders | Products | Shipping | Total charged |',
    '|---|---:|---:|---:|---:|',
    ...rows.map((r) => `| ${r.month} | ${r.orders} | ${money(r.product)} | ${money(r.shipping)} | ${money(r.total)} |`),
    `| **All** | **${totals.orders}** | **${money(totals.product)}** | **${money(totals.shipping)}** | **${money(totals.total)}** |`,
    '',
    '"Total charged" is what CJ charged in all, including fees and taxes, so it can be more than products plus shipping.',
    unpaid.length ? `Not paid yet, so not counted: ${unpaid.length} order(s) (${unpaid.map((o) => o.orderNumber || o.cjOrderId).slice(0, 10).join(', ')}${unpaid.length > 10 ? ', …' : ''}).` : 'Every order in this range is paid.',
    '',
  ].join('\n');
}

/** What CJ sent for one Shopify order, as Markdown: a section per CJ order, a row per line. */
export function orderDetailsMarkdown(store, orders) {
  const out = [];
  for (const order of orders) {
    out.push(`# CJ order ${order.orderNumber} for ${store}`, '',
      `CJ order ${order.cjOrderId}, ${order.status}. Created ${order.createdAt}${order.paidAt ? `, paid ${order.paidAt}` : ', not paid'}.`
      + ` Charged ${order.totalAmount.toFixed(2)} ${order.currency} in all.`
      + (order.shippingMethod ? ` Shipped by ${order.shippingMethod}${order.trackingNumber ? `, tracking ${order.trackingNumber}` : ''}.` : ''),
      '', '| CJ variant | CJ SKU | Name at CJ | Qty | Price each | Shopify line item |', '|---|---|---|---:|---:|---|',
      ...order.lines.map((l) => `| ${l.variant ?? '(CJ no longer has it)'} | ${l.sku ?? '–'} | ${l.variantName ?? '–'} | ${l.quantity} | ${l.unitPrice.toFixed(2)} | ${l.shopifyLineItemId ?? 'entered by hand'} |`),
      '');
  }
  return out.join('\n');
}
