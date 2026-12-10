// A store's CJ Dropshipping order costs, by the month paid: product cost, shipping and the total
// CJ charged. Reads only. On the server it goes through the Norvello connections service, which
// holds the CJ login and leaves out customer details (the agent needs the cj:read grant).
//
//   node scripts/cj-orders.js --store thedrenn [--since 2026-11-01] [--until 2026-11-30] [--json out.json]
//   node scripts/cj-orders.js --store thedrenn --order DR1133     (what CJ sent for one order)
//
// --since and --until are days paid, both included. Orders made before --since but paid after
// it are only read if CJ lists them, so start --since a little earlier when in doubt.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { defaultConnections } from '../lib/connections.js';
import { orderCosts, orderCostsMarkdown, orderDetailsMarkdown } from '../lib/cj/order-costs.js';

const { values: args } = parseArgs({
  options: { store: { type: 'string' }, order: { type: 'string' }, since: { type: 'string' }, until: { type: 'string' }, json: { type: 'string' } },
});
const fail = (message) => { console.error(message); process.exit(1); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
if (!args.store) fail('Needs --store, such as --store thedrenn.');
for (const key of ['since', 'until']) if (args[key] && !DAY.test(args[key])) fail(`--${key} must be a day such as 2026-11-01.`);

const connections = defaultConnections();
if (!connections) {
  fail('This reads CJ through the Norvello connections service, which is set up on the server only. '
    + 'On the Mac, use the Hub\'s P&L page for CJ costs.');
}
if (args.order) {
  let details;
  try {
    details = await connections.cjOrder(args.store, args.order);
  } catch (error) {
    fail(error.status === 403
      ? `This agent can't read CJ for ${args.store}. It needs the cj:read grant (see norvello-commerce docs/connections.md).`
      : `Couldn't read CJ order ${args.order}: ${error.message}`);
  }
  if (args.json) fs.writeFileSync(args.json, JSON.stringify({ store: args.store, orders: details }, null, 2));
  console.log(orderDetailsMarkdown(args.store, details));
  process.exit(0);
}
let orders;
try {
  orders = await connections.cjOrders(args.store, args.since);
} catch (error) {
  fail(error.status === 403
    ? `This agent can't read CJ for ${args.store}. It needs the cj:read grant (see norvello-commerce docs/connections.md).`
    : `Couldn't read CJ orders: ${error.message}`);
}
const summary = orderCosts(orders, { from: args.since, to: args.until });
if (args.json) fs.writeFileSync(args.json, JSON.stringify({ store: args.store, since: args.since ?? null, until: args.until ?? null, ...summary }, null, 2));
console.log(orderCostsMarkdown(args.store, summary));
