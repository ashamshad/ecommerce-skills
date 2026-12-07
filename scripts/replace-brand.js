// Replaces one brand name with another in a store's products: titles, web addresses,
// descriptions, search titles and descriptions, and photo alt text.
//
// Step 1 (reads only, writes a plan to review):
//   node scripts/replace-brand.js plan --store blank19 --find Drenn --replace BLANK19
// Step 2 (after approval; writes only to that store, then reads every product back):
//   node scripts/replace-brand.js apply --plan stores/<store>/brand-rename/<folder>/plan.json --approve <code>
//
// Whole words only, in any case. A live product whose web address changes keeps the old one
// working with a redirect. A product whose new web address is taken is left out.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { connect } from '../lib/product-copy/shopify.js';
import { approvalCode, compareRenamed, planProduct } from '../lib/brand-rename/plan.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: { store: { type: 'string' }, find: { type: 'string' }, replace: { type: 'string' }, plan: { type: 'string' }, approve: { type: 'string' } },
});
const fail = (message) => { console.error(message); process.exit(1); };

async function gql(session, query, variables) {
  const result = await session.graphql(query, variables);
  if (result.errors?.length) throw new Error(result.errors.map((e) => e.message).join(' ').slice(0, 300));
  return result.data;
}
const FIELDS = `id title handle status descriptionHtml seo { title description } media(first: 250) { nodes { id alt } }`;
const flatten = (p) => ({ ...p, media: p.media.nodes });
const field = (planned, name) => planned.changes.find((c) => c.field === name)?.after;

if (positionals[0] === 'plan') await makePlan();
else if (positionals[0] === 'apply') await applyPlan();
else fail('Use "plan" or "apply". See the usage at the top of this file.');

async function makePlan() {
  if (!args.store || !args.find || !args.replace) fail('plan needs --store, --find and --replace.');
  const session = await connect(args.store);
  const products = [];
  const skipped = [];
  let after = null;
  do {
    const data = await gql(session, `query($after: String) { products(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${FIELDS} } } }`, { after });
    for (const node of data.products.nodes) {
      const planned = planProduct(flatten(node), args.find, args.replace);
      if (!planned) continue;
      const handle = field(planned, 'handle');
      if (handle) {
        const taken = await gql(session, `query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id } }`, { h: handle });
        if (taken.productByIdentifier) { skipped.push(`${node.title}: ${handle} is already used.`); continue; }
      }
      products.push({ title: node.title, ...planned });
    }
    after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (after);

  const plan = { store: args.store, find: args.find, replace: args.replace, createdAt: new Date().toISOString(), products, skipped };
  plan.approvalCode = approvalCode(plan);
  const folder = path.join(ROOT, 'stores', args.store, 'brand-rename', `${plan.createdAt.slice(0, 10)}-${plan.approvalCode}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plan.json'), JSON.stringify(plan, null, 2));
  const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 140);
  const lines = [
    `# Replace "${args.find}" with "${args.replace}" in ${args.store}`, '',
    `Approval code: \`${plan.approvalCode}\`. ${products.length} products. Only ${args.store} is changed.`, '',
    '| Product | Status | Field | Before | After |', '|---|---|---|---|---|',
  ];
  for (const p of products) {
    for (const c of p.changes) lines.push(`| ${cell(p.title)} | ${p.status}${c.field === 'handle' && p.redirect ? ' (old address redirects)' : ''} | ${c.field} | ${cell(c.before)} | ${cell(c.after)} |`);
    if (p.alts.length) lines.push(`| ${cell(p.title)} | ${p.status} | alt text × ${p.alts.length} | ${cell(p.alts[0].before)} | ${cell(p.alts[0].after)} |`);
  }
  if (skipped.length) lines.push('', 'Left out:', ...skipped.map((s) => `- ${s}`));
  fs.writeFileSync(path.join(folder, 'plan.md'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  console.log(`\nPlan: ${path.relative(ROOT, folder)}/plan.json`);
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (approvalCode(plan) !== plan.approvalCode || args.approve !== plan.approvalCode) fail('The approval code does not match this plan.');
  const session = await connect(plan.store);
  const resultsFile = path.join(path.dirname(planFile), 'results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const save = () => fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));

  for (const planned of plan.products) {
    if (results[planned.productId]?.status === 'done') continue;
    try {
      // Don't write over changes made since the plan.
      const current = flatten((await gql(session, `query($id: ID!) { product(id: $id) { ${FIELDS} } }`, { id: planned.productId })).product);
      const now = { title: current.title, handle: current.handle, descriptionHtml: current.descriptionHtml, seoTitle: current.seo?.title, seoDescription: current.seo?.description };
      const moved = planned.changes.filter((c) => now[c.field] !== c.before && now[c.field] !== c.after).map((c) => c.field);
      if (moved.length) throw new Error(`Changed since the plan: ${moved.join(', ')}.`);

      if (planned.changes.length) {
        const input = { id: planned.productId };
        for (const name of ['title', 'handle', 'descriptionHtml']) if (field(planned, name) !== undefined) input[name] = field(planned, name);
        if (field(planned, 'seoTitle') !== undefined || field(planned, 'seoDescription') !== undefined) {
          input.seo = { title: field(planned, 'seoTitle') ?? current.seo?.title, description: field(planned, 'seoDescription') ?? current.seo?.description };
        }
        if (planned.redirect) input.redirectNewHandle = true;
        const data = await gql(session, `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { field message } } }`, { product: input });
        if (data.productUpdate.userErrors.length) throw new Error(data.productUpdate.userErrors.map((e) => e.message).join(' '));
      }
      if (planned.alts.length) {
        const data = await gql(session, `mutation($files: [FileUpdateInput!]!) { fileUpdate(files: $files) { userErrors { field message } } }`,
          { files: planned.alts.map((a) => ({ id: a.mediaId, alt: a.after })) });
        if (data.fileUpdate.userErrors.length) throw new Error(data.fileUpdate.userErrors.map((e) => e.message).join(' '));
      }
      const after = flatten((await gql(session, `query($id: ID!) { product(id: $id) { ${FIELDS} } }`, { id: planned.productId })).product);
      const differences = compareRenamed(planned, after);
      results[planned.productId] = { status: differences.length ? 'check' : 'done', title: after.title, differences, at: new Date().toISOString() };
    } catch (error) {
      results[planned.productId] = { status: 'failed', error: error.message, at: new Date().toISOString() };
    }
    save();
    const r = results[planned.productId];
    console.log(`${planned.title}: ${r.status}${r.title && r.title !== planned.title ? ` → ${r.title}` : ''}${r.error ? ` (${r.error})` : ''}${r.differences?.length ? ` (${r.differences.join('; ')})` : ''}`);
  }
}
