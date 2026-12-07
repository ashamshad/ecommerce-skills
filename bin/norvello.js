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

Use - instead of a query to read it from stdin. Only queries are allowed: changes to a
store need an approved proposal. Output is JSON.`;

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
