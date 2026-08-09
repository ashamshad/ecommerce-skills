// Usage: node generate-imports.js --store <eiderisofficial|tooshinyforya> [options]
//
// Fetches products from Shopify (client credentials grant) and generates one
// Okendo review-import CSV per product via the sibling okendo-csv-reviews-generator
// package, sized and rated for social proof: per-product average rating is
// verified to be above 4.5 (regenerating with a fresh seed if a given run
// falls short), while --min-rating/--max-rating still allow 3s and 4s so the
// spread doesn't look like a wall of 5-stars.
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCredentials, getAccount } from '../../../lib/config.js';
import { emitSuccess, emitError } from '../../../lib/output.js';
import { parseCsv, serializeCsv } from '../../../lib/csv.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');
const GENERATOR_CLI = path.resolve(
  SCRIPT_DIR,
  '../../../../okendo-csv-reviews-generator/dist/cli.js'
);

const API_VERSION = '2026-07';
const MIN_TARGET_AVERAGE = 4.5;
const MAX_ATTEMPTS_PER_PRODUCT = 15;

async function getAccessToken(shopDomain, clientId, clientSecret) {
  const resp = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Failed to get Shopify access token: ${resp.status} ${await resp.text()}`);
  }
  const { access_token } = await resp.json();
  return access_token;
}

async function shopifyGraphQL(shopDomain, accessToken, query, variables) {
  const endpoint = `https://${shopDomain}/admin/api/${API_VERSION}/graphql.json`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!resp.ok) {
    throw new Error(`Shopify API HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = await resp.json();
  if (json.errors) {
    throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const throttle = json.extensions?.cost;
  const available = throttle?.throttleStatus?.currentlyAvailable ?? 1000;
  const cost = throttle?.actualQueryCost ?? 0;
  if (available < cost * 2) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  return json.data;
}

const PRODUCTS_QUERY = `
  query getProducts($cursor: String, $searchQuery: String) {
    products(first: 50, after: $cursor, query: $searchQuery) {
      pageInfo { hasNextPage endCursor }
      nodes { legacyResourceId title handle status }
    }
  }
`;

async function fetchProducts(shopDomain, accessToken, searchQuery) {
  const products = [];
  let cursor = null;
  while (true) {
    const data = await shopifyGraphQL(shopDomain, accessToken, PRODUCTS_QUERY, {
      cursor,
      searchQuery: searchQuery || null,
    });
    products.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return products;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function mergeCsvFiles(filePaths, outputPath) {
  let header = null;
  const dataRows = [];
  for (const filePath of filePaths) {
    const rows = parseCsv(readFileSync(filePath, 'utf8')).filter((r) => r.length > 1 && r[0]);
    if (rows.length === 0) continue;
    if (!header) header = rows[0];
    dataRows.push(...rows.slice(1));
  }
  writeFileSync(outputPath, serializeCsv([header, ...dataRows]));
}

function computeAverageRating(csvPath) {
  const rows = parseCsv(readFileSync(csvPath, 'utf8'));
  const headers = rows[0];
  const ratingIdx = headers.indexOf('rating');
  const dataRows = rows.slice(1).filter((r) => r.length > 1 && r[0]);
  const sum = dataRows.reduce((acc, r) => acc + Number(r[ratingIdx]), 0);
  return { average: dataRows.length ? sum / dataRows.length : 0, count: dataRows.length };
}

function generateForProduct(product, outputPath, opts) {
  let last = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_PRODUCT; attempt++) {
    const args = [
      '--product-id', String(product.legacyResourceId),
      '--product-name', product.title,
      '--count', String(opts.count),
      '--min-rating', String(opts.minRating),
      '--max-rating', String(opts.maxRating),
      '--positive-ratio', String(opts.positiveRatio),
      '--neutral-ratio', String(opts.neutralRatio),
      '--negative-ratio', String(opts.negativeRatio),
      '--us-ratio', String(opts.usRatio),
      '--eu-ratio', String(opts.euRatio),
      '--output', outputPath,
    ];
    if (opts.seed !== undefined) {
      args.push('--seed', String(opts.seed + attempt));
    }

    execFileSync('node', [GENERATOR_CLI, ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    const { average, count } = computeAverageRating(outputPath);
    last = { average, count, attempts: attempt };
    if (average >= MIN_TARGET_AVERAGE) break;
  }
  return last;
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      handle: { type: 'string' },
      status: { type: 'string', default: 'active' },
      limit: { type: 'string' },
      'min-reviews': { type: 'string', default: '15' },
      'max-reviews': { type: 'string', default: '30' },
      'min-rating': { type: 'string', default: '3' },
      'max-rating': { type: 'string', default: '5' },
      'positive-ratio': { type: 'string', default: '0.7' },
      'neutral-ratio': { type: 'string', default: '0.2' },
      'negative-ratio': { type: 'string', default: '0.1' },
      'us-ratio': { type: 'string', default: '0.7' },
      'eu-ratio': { type: 'string', default: '0.3' },
      seed: { type: 'string' },
      'output-dir': { type: 'string' },
      layout: { type: 'string', default: 'combined' },
    },
  });

  if (!values.store) {
    emitError('Missing required argument: --store');
    return;
  }
  if (!['combined', 'per-product'].includes(values.layout)) {
    emitError('--layout must be "combined" or "per-product"');
    return;
  }
  if (!existsSync(GENERATOR_CLI)) {
    emitError(
      `okendo-csv-reviews-generator isn't built — run "npm run build" in ../okendo-csv-reviews-generator first.`
    );
    return;
  }

  const minReviews = Number(values['min-reviews']);
  const maxReviews = Number(values['max-reviews']);
  if (minReviews > maxReviews) {
    emitError('--min-reviews cannot be greater than --max-reviews');
    return;
  }

  const usRatio = Number(values['us-ratio']);
  const euRatio = Number(values['eu-ratio']);
  if (usRatio + euRatio > 1 + 1e-9) {
    emitError(`--us-ratio + --eu-ratio cannot exceed 1 (got ${(usRatio + euRatio).toFixed(3)})`);
    return;
  }

  const credentials = getCredentials('shopify');
  const account = getAccount(values.store, 'shopify');
  const shopDomain = account.shopDomain;

  const accessToken = await getAccessToken(shopDomain, credentials.clientId, credentials.clientSecret);

  let searchQuery;
  if (values.handle) searchQuery = `handle:'${values.handle}'`;
  else if (values.status && values.status !== 'any') searchQuery = `status:${values.status}`;

  let products = await fetchProducts(shopDomain, accessToken, searchQuery);
  if (values.limit) products = products.slice(0, Number(values.limit));

  if (products.length === 0) {
    emitError(
      `No products found for store "${values.store}" (status=${values.status}${
        values.handle ? `, handle=${values.handle}` : ''
      }).`
    );
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outputDir = values['output-dir']
    ? path.resolve(values['output-dir'])
    : path.join(REPO_ROOT, 'stores', values.store, 'okendo-imports', timestamp);
  const perProductDir =
    values.layout === 'combined' ? path.join(outputDir, '.per-product') : outputDir;
  mkdirSync(perProductDir, { recursive: true });

  const seedBase = values.seed !== undefined ? Number(values.seed) : undefined;
  const genOpts = {
    minRating: Number(values['min-rating']),
    maxRating: Number(values['max-rating']),
    positiveRatio: Number(values['positive-ratio']),
    neutralRatio: Number(values['neutral-ratio']),
    negativeRatio: Number(values['negative-ratio']),
    usRatio,
    euRatio,
  };

  const results = products.map((product, index) => {
    const count = randomInt(minReviews, maxReviews);
    const perProductPath = path.join(perProductDir, `${product.handle}.csv`);
    const { average, count: rowCount, attempts } = generateForProduct(product, perProductPath, {
      ...genOpts,
      count,
      seed: seedBase !== undefined ? seedBase + index * 1000 : undefined,
    });

    return {
      productId: String(product.legacyResourceId),
      handle: product.handle,
      title: product.title,
      reviewCount: rowCount,
      averageRating: Number(average.toFixed(3)),
      metTarget: average >= MIN_TARGET_AVERAGE,
      attempts,
      perProductPath,
    };
  });

  const belowTarget = results.filter((r) => !r.metTarget);

  let combinedOutputPath;
  if (values.layout === 'combined') {
    combinedOutputPath = path.join(outputDir, `${values.store}-okendo-import.csv`);
    mergeCsvFiles(
      results.map((r) => r.perProductPath),
      combinedOutputPath
    );
    rmSync(perProductDir, { recursive: true, force: true });
    for (const r of results) delete r.perProductPath;
  } else {
    for (const r of results) {
      r.outputPath = r.perProductPath;
      delete r.perProductPath;
    }
  }

  emitSuccess(
    {
      store: values.store,
      shopDomain,
      productCount: results.length,
      totalReviews: results.reduce((sum, r) => sum + r.reviewCount, 0),
      layout: values.layout,
      outputDir,
      combinedOutputPath,
      targetAverageRating: MIN_TARGET_AVERAGE,
      productsBelowTarget: belowTarget.length,
    },
    results
  );
}

main().catch((err) => {
  emitError(err.message);
});
