import { writeFile } from 'node:fs/promises';
import { getAccount, getCredentials } from '../../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../../lib/shopify.js';

const csvFlag = process.argv.indexOf('--csv');
const csvPath = csvFlag < 0 ? null : process.argv[csvFlag + 1];
if (csvFlag >= 0 && !csvPath) throw new Error('Pass a file path after --csv');

const account = getAccount('thedrenn', 'shopify');
const credentials = getCredentials('shopify', 'thedrenn');
const { accessToken } = await getShopifyAccessToken(
  account.shopDomain, credentials.clientId, credentials.clientSecret,
);

const products = [];
let cursor = null;
do {
  const result = await shopifyGraphQL(account.shopDomain, accessToken, `query($after: String) {
    products(first: 50, after: $after, query: "status:active") {
      nodes {
        id title handle onlineStoreUrl
        metafield(namespace: "custom", key: "complete_the_look") {
          value
          references(first: 10) {
            nodes { ... on Product { id handle status onlineStoreUrl } }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`, { after: cursor });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const page = result.data.products;
  products.push(...page.nodes);
  cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (cursor);

const rows = products.map((product) => {
  const issues = [];
  let ids = [];
  try {
    ids = product.metafield ? JSON.parse(product.metafield.value) : [];
    if (!Array.isArray(ids)) throw new Error('not a list');
  } catch {
    issues.push('invalid_metafield');
    ids = [];
  }

  const matches = product.metafield?.references?.nodes ?? [];
  const resolved = new Map(matches.map((match) => [match.id, match]));
  if (ids.length === 0) issues.push('missing_matches');
  if (ids.length > 4) issues.push('more_than_four');
  if (new Set(ids).size !== ids.length) issues.push('duplicate_match');
  if (ids.includes(product.id)) issues.push('self_match');
  if (ids.some((id) => !resolved.has(id))) issues.push('unresolved_match');
  if (matches.some((match) => match.status !== 'ACTIVE' || !match.onlineStoreUrl)) {
    issues.push('unpublished_match');
  }

  return {
    handle: product.handle,
    productUrl: product.onlineStoreUrl ?? '',
    matchCount: ids.length,
    matchHandles: ids.map((id) => resolved.get(id)?.handle ?? id).join(' | '),
    issues: issues.join(' | '),
  };
});

const issueCount = (name) => rows.filter((row) => row.issues.split(' | ').includes(name)).length;
console.log(JSON.stringify({
  activeProducts: rows.length,
  withMatches: rows.length - issueCount('missing_matches'),
  missingMatches: issueCount('missing_matches'),
  invalidOrUnpublishedMatches: rows.filter((row) =>
    /invalid_metafield|duplicate_match|self_match|unresolved_match|unpublished_match|more_than_four/.test(row.issues)
  ).length,
}, null, 2));

if (csvPath) {
  const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const header = ['product_handle', 'product_url', 'match_count', 'match_handles', 'issues'];
  const csv = [
    header.join(','),
    ...rows.map((row) => [row.handle, row.productUrl, row.matchCount, row.matchHandles, row.issues]
      .map(quote).join(',')),
  ].join('\n') + '\n';
  await writeFile(csvPath, csv);
  console.log(`Wrote ${csvPath}`);
}
