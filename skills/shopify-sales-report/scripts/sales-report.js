// Usage: node sales-report.js --store <store> --start YYYY-MM-DD --end YYYY-MM-DD [--top-products <n>]
import { parseArgs } from 'node:util';
import { getCredentials, getAccount } from '../../../lib/config.js';
import { emitSuccess, emitError, safeDivide } from '../../../lib/output.js';
import { validateDateRange } from '../../../lib/dates.js';
import { getShopifyAccessToken, shopifyGraphQL, isAccessDeniedFor } from '../../../lib/shopify.js';

const ORDER_FIELDS_WITH_CUSTOMER = `
  id
  name
  test
  cancelledAt
  customer { numberOfOrders }
  totalPriceSet { shopMoney { amount } }
  currentTotalPriceSet { shopMoney { amount } }
  totalDiscountsSet { shopMoney { amount } }
  lineItems(first: 50) {
    nodes {
      title
      quantity
      discountedTotalSet { shopMoney { amount } }
      variant { inventoryItem { unitCost { amount } } }
    }
  }
`;

const ORDER_FIELDS_NO_CUSTOMER = ORDER_FIELDS_WITH_CUSTOMER.replace(
  'customer { numberOfOrders }',
  ''
);

function ordersQuery(fields) {
  return `
    query Orders($cursor: String, $searchQuery: String!) {
      orders(first: 100, after: $cursor, query: $searchQuery, sortKey: CREATED_AT) {
        pageInfo { hasNextPage endCursor }
        nodes { ${fields} }
      }
    }
  `;
}

async function fetchAllOrders(shopDomain, accessToken, searchQuery) {
  // Try including customer.numberOfOrders (needs read_customers); if that scope
  // isn't granted, fall back to order-only fields rather than failing outright.
  let fields = ORDER_FIELDS_WITH_CUSTOMER;
  let customerDataAvailable = true;

  let cursor = null;
  const orders = [];

  while (true) {
    const json = await shopifyGraphQL(shopDomain, accessToken, ordersQuery(fields), {
      cursor,
      searchQuery,
    });

    if (json.errors) {
      if (orders.length === 0 && cursor === null && customerDataAvailable) {
        if (isAccessDeniedFor(json.errors, 'customer')) {
          fields = ORDER_FIELDS_NO_CUSTOMER;
          customerDataAvailable = false;
          continue; // retry the first page without the customer field
        }
        if (isAccessDeniedFor(json.errors, 'orders')) {
          throw new Error(
            'Shopify custom app is missing the "read_orders" scope. Add it in the Partner/Admin ' +
              'Dashboard (App → Configuration → Admin API access scopes → read_orders), save, and retry.'
          );
        }
      }
      throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    }

    const page = json.data.orders;
    orders.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
  }

  return { orders, customerDataAvailable };
}

function amount(moneySet) {
  return moneySet ? Number(moneySet.shopMoney.amount) : 0;
}

// Matches against order.name (with/without leading '#'), the full GID, or the
// trailing numeric id — so `--exclude-order 1031`, `#1031`, or the raw GID all work.
function normalizeOrderRef(v) {
  return String(v).trim().replace(/^#/, '').toLowerCase();
}

function isExcluded(order, excludeSet) {
  if (!excludeSet.size) return false;
  const candidates = [order.name, order.id, order.id?.split('/').pop()];
  return candidates.some((c) => c != null && excludeSet.has(normalizeOrderRef(c)));
}

function aggregate(orders, customerDataAvailable, topN, excludeSet = new Set()) {
  let testOrdersExcluded = 0;
  let manuallyExcludedCount = 0;
  let manuallyExcludedValue = 0;
  let cancelledCount = 0;
  let cancelledValue = 0;
  let grossSales = 0;
  let netSales = 0;
  let discounts = 0;
  let orderCount = 0;
  let newCustomerOrders = 0;
  let returningCustomerOrders = 0;
  let totalCogs = 0;
  let costedQuantity = 0;
  let uncostedQuantity = 0;
  const productTotals = new Map();

  for (const order of orders) {
    if (order.test) {
      testOrdersExcluded += 1;
      continue;
    }
    if (isExcluded(order, excludeSet)) {
      manuallyExcludedCount += 1;
      manuallyExcludedValue += amount(order.currentTotalPriceSet);
      continue;
    }
    if (order.cancelledAt) {
      cancelledCount += 1;
      cancelledValue += amount(order.totalPriceSet);
      continue;
    }

    orderCount += 1;
    grossSales += amount(order.totalPriceSet);
    netSales += amount(order.currentTotalPriceSet);
    discounts += amount(order.totalDiscountsSet);

    if (customerDataAvailable && order.customer) {
      // Shopify returns numberOfOrders as a String (e.g. "1"), not a Number.
      if (Number(order.customer.numberOfOrders) === 1) newCustomerOrders += 1;
      else returningCustomerOrders += 1;
    }

    for (const item of order.lineItems.nodes) {
      const existing = productTotals.get(item.title) ?? { quantity: 0, revenue: 0 };
      existing.quantity += item.quantity;
      existing.revenue += amount(item.discountedTotalSet);
      productTotals.set(item.title, existing);

      const unitCost = item.variant?.inventoryItem?.unitCost?.amount;
      if (unitCost != null) {
        totalCogs += Number(unitCost) * item.quantity;
        costedQuantity += item.quantity;
      } else {
        uncostedQuantity += item.quantity;
      }
    }
  }

  const topProducts = [...productTotals.entries()]
    .map(([title, v]) => ({ title, quantity: v.quantity, revenue: Math.round(v.revenue * 100) / 100 }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, topN);

  // Only claim margin data is usable if cost was found for every unit sold — a
  // partial cost catalog would silently understate COGS and overstate margin.
  const costDataAvailable = costedQuantity > 0 && uncostedQuantity === 0;
  const grossProfit = costDataAvailable ? netSales - totalCogs : null;

  return {
    testOrdersExcluded,
    manuallyExcluded: {
      count: manuallyExcludedCount,
      value: Math.round(manuallyExcludedValue * 100) / 100,
    },
    cancelled: { count: cancelledCount, value: Math.round(cancelledValue * 100) / 100 },
    grossSales: Math.round(grossSales * 100) / 100,
    discounts: Math.round(discounts * 100) / 100,
    refunds: Math.round((grossSales - netSales) * 100) / 100,
    netSales: Math.round(netSales * 100) / 100,
    orderCount,
    aov: safeDivide(netSales, orderCount),
    customerDataAvailable,
    newCustomerOrders: customerDataAvailable ? newCustomerOrders : null,
    returningCustomerOrders: customerDataAvailable ? returningCustomerOrders : null,
    costDataAvailable,
    costedUnits: costedQuantity,
    uncostedUnits: uncostedQuantity,
    totalCogs: costDataAvailable ? Math.round(totalCogs * 100) / 100 : null,
    grossProfit: grossProfit !== null ? Math.round(grossProfit * 100) / 100 : null,
    grossMarginPct: costDataAvailable ? safeDivide(grossProfit, netSales) : null,
    topProducts,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      'top-products': { type: 'string', default: '10' },
      'exclude-order': { type: 'string', multiple: true, default: [] },
    },
  });

  if (!values.store || !values.start || !values.end) {
    emitError('Missing required arguments: --store, --start, --end are all required.');
    return;
  }

  const { start, end } = validateDateRange(values.start, values.end);
  const topN = Number(values['top-products']) || 10;

  const credentials = getCredentials('shopify');
  const account = getAccount(values.store, 'shopify');
  const shopDomain = account.shopDomain;

  const { accessToken } = await getShopifyAccessToken(
    shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );

  const shopJson = await shopifyGraphQL(shopDomain, accessToken, `{ shop { currencyCode } }`);
  if (shopJson.errors) {
    throw new Error(`Shopify GraphQL errors: ${JSON.stringify(shopJson.errors)}`);
  }
  const currency = shopJson.data.shop.currencyCode;

  const searchQuery = `created_at:>='${start}' AND created_at:<='${end}'`;
  const { orders, customerDataAvailable } = await fetchAllOrders(shopDomain, accessToken, searchQuery);
  const excludeSet = new Set(values['exclude-order'].map(normalizeOrderRef));
  const stats = aggregate(orders, customerDataAvailable, topN, excludeSet);
  const { topProducts, ...summary } = stats;

  emitSuccess(
    {
      store: values.store,
      shopDomain,
      dateRange: { start, end },
      currency,
      rowCount: topProducts.length,
      ...summary,
    },
    topProducts
  );
}

main().catch((err) => {
  emitError(err.message, err.errors ?? undefined);
});
