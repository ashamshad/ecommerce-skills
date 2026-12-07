#!/usr/bin/env node

// Read-only per-order Shopify transaction-fee audit.
// Usage: node shopify-fee-audit.js --start YYYY-MM-DD --end YYYY-MM-DD

import { parseArgs } from 'node:util';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

function round(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

async function main() {
  const { values } = parseArgs({
    options: {
      start: { type: 'string' },
      end: { type: 'string' },
    },
  });
  if (!values.start || !values.end) throw new Error('Provide --start and --end.');

  const credentials = getCredentials('shopify', 'eiderisofficial');
  const account = getAccount('eiderisofficial', 'shopify');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );

  const query = `
    query OrdersWithFees($cursor: String, $searchQuery: String!) {
      orders(first: 100, after: $cursor, query: $searchQuery, sortKey: CREATED_AT) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          name
          createdAt
          test
          cancelledAt
          currentTotalPriceSet { shopMoney { amount currencyCode } }
          transactions(first: 100) {
            id
            kind
            status
            gateway
            formattedGateway
            amountSet {
              shopMoney { amount currencyCode }
              presentmentMoney { amount currencyCode }
            }
            fees {
              id
              type
              amount { amount currencyCode }
              flatFee { amount currencyCode }
              flatFeeName
              rate
              rateName
              taxAmount { amount currencyCode }
            }
          }
        }
      }
    }
  `;

  const orders = [];
  let cursor = null;
  const searchQuery = `created_at:>='${values.start}' AND created_at:<='${values.end}'`;
  while (true) {
    const json = await shopifyGraphQL(account.shopDomain, accessToken, query, {
      cursor,
      searchQuery,
    });
    if (json.errors) throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    orders.push(...json.data.orders.nodes);
    if (!json.data.orders.pageInfo.hasNextPage) break;
    cursor = json.data.orders.pageInfo.endCursor;
  }

  const rows = [];
  let totalFees = 0;
  let totalFeesShopCurrency = 0;
  let totalFeeTax = 0;
  for (const order of orders) {
    if (order.test || order.cancelledAt) continue;
    const successful = order.transactions.filter((transaction) => transaction.status === 'SUCCESS');
    const fees = successful.flatMap((transaction) =>
      transaction.fees.map((fee) => ({
        transactionId: transaction.id,
        transactionKind: transaction.kind,
        gateway: transaction.formattedGateway || transaction.gateway,
        type: fee.type,
        amount: Number(fee.amount.amount),
        currency: fee.amount.currencyCode,
        taxAmount: Number(fee.taxAmount.amount),
        flatFee: Number(fee.flatFee.amount),
        flatFeeName: fee.flatFeeName,
        rate: Number(fee.rate),
        rateName: fee.rateName,
        shopCurrencyAmount:
          fee.amount.currencyCode === transaction.amountSet.shopMoney.currencyCode
            ? Number(fee.amount.amount)
            : fee.amount.currencyCode === transaction.amountSet.presentmentMoney.currencyCode &&
                Number(transaction.amountSet.presentmentMoney.amount)
              ? Number(fee.amount.amount) *
                (Number(transaction.amountSet.shopMoney.amount) /
                  Number(transaction.amountSet.presentmentMoney.amount))
              : null,
      }))
    );
    const feeAmount = fees.reduce((sum, fee) => sum + fee.amount, 0);
    const feeTax = fees.reduce((sum, fee) => sum + fee.taxAmount, 0);
    const feeShopCurrency = fees.every((fee) => fee.shopCurrencyAmount != null)
      ? fees.reduce((sum, fee) => sum + fee.shopCurrencyAmount, 0)
      : null;
    totalFees += feeAmount;
    totalFeeTax += feeTax;
    if (feeShopCurrency != null) totalFeesShopCurrency += feeShopCurrency;
    rows.push({
      orderId: order.id,
      orderName: order.name,
      createdAt: order.createdAt,
      orderValue: Number(order.currentTotalPriceSet.shopMoney.amount),
      currency: order.currentTotalPriceSet.shopMoney.currencyCode,
      feeAmount: round(feeAmount),
      feeShopCurrency: feeShopCurrency == null ? null : round(feeShopCurrency),
      feeTax: round(feeTax),
      successfulTransactions: successful.map((transaction) => ({
        id: transaction.id,
        kind: transaction.kind,
        gateway: transaction.formattedGateway || transaction.gateway,
        shopAmount: Number(transaction.amountSet.shopMoney.amount),
        shopCurrency: transaction.amountSet.shopMoney.currencyCode,
        presentmentAmount: Number(transaction.amountSet.presentmentMoney.amount),
        presentmentCurrency: transaction.amountSet.presentmentMoney.currencyCode,
        feeCount: transaction.fees.length,
      })),
      fees,
    });
  }

  console.log(JSON.stringify({
    meta: {
      dateRange: { start: values.start, end: values.end },
      grantedScopes: scope?.split(',').map((value) => value.trim()).sort() || [],
      orders: rows.length,
      ordersWithFees: rows.filter((row) => row.fees.length > 0).length,
      totalFees: round(totalFees),
      totalFeesShopCurrency: round(totalFeesShopCurrency),
      feeCurrency: rows.flatMap((row) => row.fees).find(Boolean)?.currency || null,
      shopCurrency: rows[0]?.currency || null,
      totalFeeTax: round(totalFeeTax),
    },
    rows,
  }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error.message }));
  process.exit(1);
});
