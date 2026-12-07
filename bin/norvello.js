#!/usr/bin/env node
// One command for any agent (Claude Code, Codex, Hermes, OpenClaw) to read store data.
// On the server it goes through the connections service with the agent's own token, and only
// reads. On a machine without a token it uses the logins in .env.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { getAccount } from '../lib/config.js';
import { defaultConnections } from '../lib/connections.js';
import { openGoogleAds } from '../lib/google-ads.js';
import { openShopify } from '../lib/shopify.js';

const USAGE = `Usage:
  norvello stores                                   Stores you can read, and how
  norvello shopify <store> '<GraphQL query>' [--variables '<JSON>']
  norvello ads <store> '<GAQL query>'               Google Ads report rows
  norvello propose <store> <file.json|->            Propose changes for approval in the Hub
  norvello proposal <id>                            A proposal's status and results

Use - instead of a query or file to read it from stdin. Output is JSON.

Reads only allow queries. To change a store, propose it: the file is
  { "summary": "Why", "changes": [{ "id": "gid://shopify/Product/1", "field": "product.title", "value": "New" }] }
Fields: product.title, product.descriptionHtml, product.productType, product.vendor, product.tags,
product.seoTitle, product.seoDescription, variant.price, variant.compareAtPrice, variant.cost.
The service reads the current values itself. Nothing changes until a person approves it.`;

/** Proposals need the connections service, which only the server has. */
function requireConnections() {
  const connections = defaultConnections();
  if (!connections) {
    throw new Error('Proposals go through the connections service on the server. This machine has no token for it.');
  }
  return connections;
}

function readQuery(argument) {
  if (argument === '-') return readFileSync(0, 'utf8');
  if (!argument) throw new Error(USAGE);
  return argument;
}

async function listStores() {
  const connections = defaultConnections();
  if (connections) return { via: 'connections service', stores: await connections.stores() };
  // No token: list the stores in config/accounts.json instead.
  const { default: accounts } = await import('../config/accounts.json', { with: { type: 'json' } });
  return {
    via: '.env',
    stores: Object.keys(accounts).map((id) => ({
      id,
      shopify: Boolean(accounts[id].shopify) && Boolean(getAccount(id, 'shopify').shopDomain),
      googleAds: Boolean(accounts[id].googleAds),
    })),
  };
}

export async function run(argv) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { variables: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  const [command, store, query] = positionals;
  if (values.help || !command) return { usage: USAGE };

  switch (command) {
    case 'stores':
      return listStores();
    case 'shopify': {
      if (!store) throw new Error(USAGE);
      const shop = await openShopify(store, { readOnly: true });
      return shop.graphql(readQuery(query), values.variables ? JSON.parse(values.variables) : {});
    }
    case 'ads': {
      if (!store) throw new Error(USAGE);
      const ads = await openGoogleAds(store);
      const rows = await ads.search(readQuery(query));
      return { store, rowCount: rows.length, rows };
    }
    case 'propose': {
      if (!store || !query) throw new Error(USAGE);
      const { summary, changes } = JSON.parse(query === '-' ? readFileSync(0, 'utf8') : readFileSync(query, 'utf8'));
      return requireConnections().propose(store, { summary, changes });
    }
    case 'proposal': {
      // Here the second word is the proposal's ID.
      if (!store) throw new Error(USAGE);
      return { proposal: await requireConnections().proposal(store) };
    }
    default:
      throw new Error(USAGE);
  }
}

run(process.argv.slice(2)).then(
  (result) => {
    if (result.usage) console.log(result.usage);
    else console.log(JSON.stringify(result, null, 2));
  },
  (error) => {
    console.error(JSON.stringify({ error: error.message }));
    process.exit(1);
  }
);
