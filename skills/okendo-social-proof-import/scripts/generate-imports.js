// Usage: node generate-imports.js --store <configured-store> [options]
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
import { fileURLToPath, pathToFileURL } from 'node:url';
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
const TEST_COUNTRIES = ['us', 'pl', 'gb'];
const TEST_VARIATION_DETAILS = [
  'The finish is the detail I notice most.',
  'The size suited the space I had in mind.',
  'I like how it looks in natural light.',
  'The colour was close to what I expected from the photos.',
  'It blends in well with what I already own.',
  'The proportions feel right for everyday use.',
  'It was easy to work into my usual setup.',
  'The design is the part that first caught my eye.',
  'The texture looks good up close.',
  'The small details make it feel more considered.',
  'I would choose this style again.',
  'It has a tidy, practical shape.',
  'The overall look feels balanced.',
  'I like the way it sits with simpler pieces.',
  'It made the area feel a little more finished.',
  'The scale was easier to place than I expected.',
  'I particularly like the edge and finish.',
  'It was simple to add to the rest of my things.',
  'The design feels calm rather than busy.',
  'The colour combination works well in my space.',
  'The surface has a nice visual texture.',
  'I would look at another size from the same range.',
  'The shape is what makes it stand out for me.',
  'I like the balance of form and function.',
  'It looks neat when it is put away.',
  'The details are subtle but noticeable.',
];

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
      nodes { legacyResourceId title handle status templateSuffix vendor }
    }
  }
`;

const COLLECTION_PRODUCTS_QUERY = `
  query getCollectionProducts($cursor: String, $handle: String!) {
    collectionByHandle(handle: $handle) {
      products(first: 50, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { legacyResourceId title handle status templateSuffix vendor }
      }
    }
  }
`;

async function fetchProducts(shopDomain, accessToken, searchQuery, collectionHandle) {
  const products = [];
  let cursor = null;
  while (true) {
    const data = collectionHandle
      ? await shopifyGraphQL(shopDomain, accessToken, COLLECTION_PRODUCTS_QUERY, { cursor, handle: collectionHandle })
      : await shopifyGraphQL(shopDomain, accessToken, PRODUCTS_QUERY, { cursor, searchQuery: searchQuery || null });
    const connection = collectionHandle ? data.collectionByHandle?.products : data.products;
    if (!connection) throw new Error(`Missing Shopify collection ${collectionHandle}`);
    products.push(...connection.nodes);
    if (!connection.pageInfo.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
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

function shuffledTestCountries(count, seed) {
  const us = Math.round(count * 0.4);
  const pl = Math.round(count * 0.3);
  const countries = [
    ...Array(us).fill('us'),
    ...Array(pl).fill('pl'),
    ...Array(count - us - pl).fill('gb'),
  ];
  let state = (seed >>> 0) || 1;
  for (let index = countries.length - 1; index > 0; index--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swap = state % (index + 1);
    [countries[index], countries[swap]] = [countries[swap], countries[index]];
  }
  return countries;
}

async function loadTestFakers() {
  const fakerPath = path.resolve(SCRIPT_DIR, '../../../../okendo-csv-reviews-generator/node_modules/@faker-js/faker/dist/index.js');
  const { fakerEN_US, fakerPL, fakerEN_GB } = await import(pathToFileURL(fakerPath).href);
  if (!fakerEN_US || !fakerPL || !fakerEN_GB) throw new Error('US, Polish or UK Faker locale is unavailable');
  return { us: fakerEN_US, pl: fakerPL, gb: fakerEN_GB };
}

function labelTestCsv(csvPath, product, seed, fakers, seenBodies) {
  const rows = parseCsv(readFileSync(csvPath, 'utf8'));
  const header = rows[0];
  const column = Object.fromEntries(header.map((name, index) => [name, index]));
  for (const name of ['name', 'email', 'title', 'body', 'countryCode', 'isApproved', 'status', 'isVerifiedBuyer']) {
    if (column[name] === undefined) throw new Error(`Missing Okendo test-data column ${name}`);
  }
  const data = rows.slice(1).filter((row) => row.length > 1 && row[0]);
  const countries = shuffledTestCountries(data.length, seed);
  const localBodies = new Set();
  for (let index = 0; index < data.length; index++) {
    const row = data[index];
    const country = countries[index];
    const faker = fakers[country];
    faker.seed(seed + index * 17);
    let firstName = faker.person.firstName();
    let lastName = faker.person.lastName();
    if (firstName.toLocaleLowerCase() === lastName.toLocaleLowerCase()) lastName = faker.person.lastName();
    row[column.name] = `TEST ${firstName} ${lastName}`;
    row[column.email] = `test-review-${product.legacyResourceId}-${index + 1}@example.invalid`;
    let body = row[column.body];
    if (!body.includes(product.title)) body = body.replace(/^It's a solid, middle-of-the-road option/, `The ${product.title} is a solid, middle-of-the-road option`);
    const sentences = body.split(/(?<=[.!?])\s+/);
    const sentenceSet = new Set();
    body = sentences.filter((sentence) => {
      const key = sentence.toLocaleLowerCase('en').trim();
      if (sentenceSet.has(key)) return false;
      sentenceSet.add(key);
      return true;
    }).join(' ');
    row[column.body] = body;
    row[column.countryCode] = country;
    row[column.isApproved] = 'false';
    row[column.status] = 'pending';
    row[column.isVerifiedBuyer] = 'false';
    let normalized = row[column.body].toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
    if (localBodies.has(normalized) || seenBodies.has(normalized)) {
      const base = row[column.body];
      let resolved = false;
      for (let offset = 0; offset < TEST_VARIATION_DETAILS.length; offset++) {
        const detail = TEST_VARIATION_DETAILS[(index + offset) % TEST_VARIATION_DETAILS.length];
        const candidate = `${base} ${detail}`;
        const candidateKey = candidate.toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
        if (localBodies.has(candidateKey) || seenBodies.has(candidateKey)) continue;
        row[column.body] = candidate;
        normalized = candidateKey;
        resolved = true;
        break;
      }
      if (!resolved) return false;
    }
    localBodies.add(normalized);
  }
  writeFileSync(csvPath, serializeCsv([header, ...data]));
  for (const body of localBodies) seenBodies.add(body);
  return true;
}

function generateForProduct(product, outputPath, opts) {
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
    if (average < opts.targetAverage || average > 5) continue;
    if (opts.testData && !labelTestCsv(outputPath, product, (opts.seed ?? Date.now()) + attempt, opts.fakers, opts.seenBodies)) continue;
    return { average, count, attempts: attempt };
  }
  throw new Error(`${product.handle}: could not meet rating and unique-review requirements after ${MAX_ATTEMPTS_PER_PRODUCT} attempts`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      store: { type: 'string' },
      handle: { type: 'string' },
      status: { type: 'string', default: 'active' },
      collection: { type: 'string' },
      template: { type: 'string' },
      'test-data': { type: 'boolean', default: false },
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

  const credentials = getCredentials('shopify', values.store);
  const account = getAccount(values.store, 'shopify');
  const shopDomain = account.shopDomain;

  const accessToken = await getAccessToken(shopDomain, credentials.clientId, credentials.clientSecret);

  let searchQuery;
  if (values.handle) searchQuery = `handle:'${values.handle}'`;
  else if (values.status && values.status !== 'any') searchQuery = `status:${values.status}`;

  let products = await fetchProducts(shopDomain, accessToken, searchQuery, values.collection);
  if (values.collection && values.status !== 'any') products = products.filter((product) => product.status.toLowerCase() === values.status.toLowerCase());
  if (values.template) products = products.filter((product) => product.templateSuffix === values.template);
  if (values.handle && values.collection) products = products.filter((product) => product.handle === values.handle);
  products.sort((a, b) => a.handle.localeCompare(b.handle));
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
  const fakers = values['test-data'] ? await loadTestFakers() : undefined;
  const seenBodies = new Set();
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
      targetAverage: values['test-data'] ? 4.3 : MIN_TARGET_AVERAGE,
      testData: values['test-data'],
      fakers,
      seenBodies,
    });

    return {
      productId: String(product.legacyResourceId),
      handle: product.handle,
      title: product.title,
      reviewCount: rowCount,
      averageRating: Number(average.toFixed(3)),
      metTarget: average >= (values['test-data'] ? 4.3 : MIN_TARGET_AVERAGE),
      attempts,
      perProductPath,
    };
  });

  const belowTarget = results.filter((r) => !r.metTarget);

  let combinedOutputPath;
  if (values.layout === 'combined') {
    combinedOutputPath = path.join(outputDir, values['test-data'] ? `TEST-${values.store}-okendo-pending.csv` : `${values.store}-okendo-import.csv`);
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

  if (values['test-data']) {
    writeFileSync(path.join(outputDir, 'README-TEST-DATA.txt'),
      'SYNTHETIC TEST DATA. Every reviewer name begins with TEST. The rows use example.invalid emails, are not verified purchases, and are pending moderation. Do not approve or publish these as genuine customer reviews.\n');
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
      targetAverageRating: values['test-data'] ? 4.3 : MIN_TARGET_AVERAGE,
      syntheticTestData: values['test-data'],
      countries: values['test-data'] ? TEST_COUNTRIES : undefined,
      productsBelowTarget: belowTarget.length,
    },
    results
  );
}

main().catch((err) => {
  emitError(err.message);
});
