// Usage: node import-cogs.js --store <store> [--csv <path>] --fx-rate <number> [--apply]
//
// Reads a per-variant COGS CSV (columns: product_name, variant, cogs_usd, cogs_source),
// matches each row against the store's real Shopify variants, converts cogs_usd to the
// shop's own currency using --fx-rate, and (only with --apply) writes it to each
// variant's InventoryItem.unitCost via productVariantsBulkUpdate. Without --apply this
// is a dry run: it reports matches/mismatches and proposed old->new costs but writes nothing.
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCredentials, getAccount } from '../../../lib/config.js';
import { emitSuccess, emitError } from '../../../lib/output.js';
import { parseCsv } from '../../../lib/csv.js';
import { getShopifyAccessToken, shopifyGraphQL, isAccessDeniedFor } from '../../../lib/shopify.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');

// Known size-name variants seen across this store's products (e.g. Mattress Topper
// spells out "California King" while Comforter abbreviates to "Cal King") — normalize
// both to the same canonical token so matching isn't broken by the inconsistency.
const SIZE_ALIASES = { 'cal king': 'california king' };

function normalizeToken(s) {
  const t = s.trim().toLowerCase();
  return SIZE_ALIASES[t] || t;
}

function key(product, variant) {
  return JSON.stringify([product, variant]);
}

function loadCsvRows(csvPath) {
  const text = readFileSync(csvPath, 'utf8');
  const table = parseCsv(text);
  const header = table[0].map((h) => h.trim());
  const productIdx = header.indexOf('product_name');
  const variantIdx = header.indexOf('variant');
  const cogsIdx = header.indexOf('cogs_usd');
  if (productIdx === -1 || variantIdx === -1 || cogsIdx === -1) {
    throw new Error(
      `CSV header must include product_name, variant, cogs_usd — got: ${header.join(', ')}`
    );
  }
  return table.slice(1).filter((r) => r.length > 1 && r[productIdx]).map((r) => ({
    product: r[productIdx].trim(),
    variant: r[variantIdx].trim(),
    cogsUsd: Number(r[cogsIdx]),
  }));
}

function buildMatchIndex(csvRows) {
  const exactMap = new Map();
  const sizeMap = new Map();
  for (const row of csvRows) {
    exactMap.set(key(row.product, row.variant), row);
    if (!row.variant.includes('/')) {
      sizeMap.set(key(row.product, normalizeToken(row.variant)), row);
    }
  }
  return { exactMap, sizeMap };
}

function matchVariant(exactMap, sizeMap, productTitle, variantTitle) {
  const exact = exactMap.get(key(productTitle, variantTitle));
  if (exact) return exact;

  // Option order isn't consistent across products (most are "Color / Size", but
  // e.g. Comforter is "Size / Material") — try every segment, not just the last.
  if (variantTitle.includes('/')) {
    for (const segment of variantTitle.split('/')) {
      const bySize = sizeMap.get(key(productTitle, normalizeToken(segment)));
      if (bySize) return bySize;
    }
  }
  return null;
}

async function fetchAllVariants(shopDomain, accessToken) {
  const query = `
    query Products($cursor: String) {
      products(first: 50, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          title
          variants(first: 100) {
            nodes { id title inventoryItem { id unitCost { amount } } }
          }
        }
      }
    }
  `;
  let cursor = null;
  const products = [];
  while (true) {
    const json = await shopifyGraphQL(shopDomain, accessToken, query, { cursor });
    if (json.errors) throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    products.push(...json.data.products.nodes);
    if (!json.data.products.pageInfo.hasNextPage) break;
    cursor = json.data.products.pageInfo.endCursor;
  }
  return products;
}

const BULK_UPDATE_MUTATION = `
  mutation UpdateCost($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) {
      productVariants { id inventoryItem { unitCost { amount } } }
      userErrors { field message }
    }
  }
`;

async function applyUpdates(shopDomain, accessToken, matched) {
  const byProduct = new Map();
  for (const m of matched) {
    if (!byProduct.has(m.productId)) byProduct.set(m.productId, []);
    byProduct.get(m.productId).push(m);
  }

  let updated = 0;
  const errors = [];
  for (const [productId, variants] of byProduct) {
    const json = await shopifyGraphQL(shopDomain, accessToken, BULK_UPDATE_MUTATION, {
      productId,
      variants: variants.map((v) => ({
        id: v.variantId,
        inventoryItem: { cost: v.newCost.toFixed(2) },
      })),
    });
    if (json.errors) {
      if (isAccessDeniedFor(json.errors, 'productVariantsBulkUpdate')) {
        throw new Error(
          'Shopify custom app is missing scope to write inventory cost (try adding "write_inventory" ' +
            'in addition to "write_products" in Partner/Admin Dashboard → App → Configuration → Admin API access scopes).'
        );
      }
      throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    }
    const userErrors = json.data.productVariantsBulkUpdate.userErrors;
    if (userErrors.length) {
      errors.push({ productId, userErrors });
    } else {
      updated += variants.length;
    }
  }
  return { updated, errors };
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      csv: { type: 'string' },
      'fx-rate': { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });

  if (!values.store || !values['fx-rate']) {
    emitError('Missing required arguments: --store and --fx-rate are required.');
    return;
  }
  const fxRate = Number(values['fx-rate']);
  if (!fxRate || fxRate <= 0) {
    emitError(`Invalid --fx-rate "${values['fx-rate']}" — must be a positive number.`);
    return;
  }

  const csvPath = values.csv
    ? path.resolve(values.csv)
    : path.join(REPO_ROOT, 'stores', values.store, 'cogs.csv');
  const csvRows = loadCsvRows(csvPath);
  const { exactMap, sizeMap } = buildMatchIndex(csvRows);

  const credentials = getCredentials('shopify');
  const account = getAccount(values.store, 'shopify');
  const shopDomain = account.shopDomain;
  const { accessToken } = await getShopifyAccessToken(
    shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );

  const products = await fetchAllVariants(shopDomain, accessToken);

  const matched = [];
  const unmatchedVariants = [];
  const usedCsvKeys = new Set();

  for (const product of products) {
    for (const variant of product.variants.nodes) {
      const csvRow = matchVariant(exactMap, sizeMap, product.title, variant.title);
      if (!csvRow) {
        unmatchedVariants.push({ product: product.title, variant: variant.title });
        continue;
      }
      usedCsvKeys.add(key(csvRow.product, csvRow.variant));
      const newCost = Math.round(csvRow.cogsUsd * fxRate * 100) / 100;
      const oldCost = variant.inventoryItem.unitCost ? Number(variant.inventoryItem.unitCost.amount) : null;
      matched.push({
        productId: product.id,
        product: product.title,
        variantId: variant.id,
        variant: variant.title,
        cogsUsd: csvRow.cogsUsd,
        oldCost,
        newCost,
        changed: oldCost !== newCost,
      });
    }
  }

  const unmatchedCsvRows = csvRows.filter((r) => !usedCsvKeys.has(key(r.product, r.variant)));

  if (!values.apply) {
    emitSuccess(
      {
        store: values.store,
        shopDomain,
        csvPath,
        fxRate,
        mode: 'dry-run',
        totalShopifyVariants: products.reduce((n, p) => n + p.variants.nodes.length, 0),
        matchedCount: matched.length,
        changedCount: matched.filter((m) => m.changed).length,
        unmatchedShopifyVariants: unmatchedVariants,
        unmatchedCsvRows,
        rowCount: matched.length,
      },
      matched
    );
    return;
  }

  const { updated, errors } = await applyUpdates(shopDomain, accessToken, matched);
  emitSuccess(
    {
      store: values.store,
      shopDomain,
      csvPath,
      fxRate,
      mode: 'apply',
      updatedCount: updated,
      errorCount: errors.length,
      unmatchedShopifyVariants: unmatchedVariants,
      unmatchedCsvRows,
      rowCount: errors.length,
    },
    errors
  );
}

main().catch((err) => {
  emitError(err.message, err.errors ?? undefined);
});
