// Copies category details (Shopify's shopify.* metafields, such as target gender, age group or
// fabric) from source products to the copies this repo made of them. Copies are found by their
// norvello.copied_from metafield. Colours and sizes come from connected options, so they're left alone.
//
// Step 1 (reads both stores, writes a plan):
//   node scripts/copy-category-details.js plan --from thedrenn --to blank19
// Step 2 (after approval; only writes to the --to store, then reads every product back):
//   node scripts/copy-category-details.js apply --plan stores/<to>/category-details/<folder>/plan.json --approve <code>
//
// Entries the target already has (same type and name) are reused. Missing ones are created with
// the source's fields, without images. A detail the copy already has is never changed. Details
// Shopify doesn't allow for the product's category are left out and listed.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { connect } from '../lib/product-copy/shopify.js';
import { resolveEntries } from '../lib/option-links/plan.js';
import { approvalCode, checkDetails, planDetails } from '../lib/category-details/plan.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string' }, to: { type: 'string' }, plan: { type: 'string' }, approve: { type: 'string' } },
});
const fail = (message) => { console.error(message); process.exit(1); };

async function gql(session, query, variables) {
  const result = await session.graphql(query, variables);
  if (result.errors?.length) throw new Error(result.errors.map((e) => e.message).join(' ').slice(0, 300));
  return result.data;
}
const DETAILS = `category { id name } metafields(first: 100, namespace: "shopify") { nodes { key type value } }`;
const label = (fields) => fields.find((f) => f.key === 'label')?.value ?? '';

if (positionals[0] === 'plan') await makePlan();
else if (positionals[0] === 'apply') await applyPlan();
else fail('Use "plan" or "apply". See the usage at the top of this file.');

async function makePlan() {
  if (!args.from || !args.to) fail('plan needs --from and --to.');
  const [source, target] = await Promise.all([connect(args.from), connect(args.to)]);

  const copies = [];
  let after = null;
  do {
    const data = await gql(target, `query($after: String) { products(first: 50, after: $after) { pageInfo { hasNextPage endCursor }
      nodes { id title status copied: metafield(namespace: "norvello", key: "copied_from") { value } ${DETAILS} } } }`, { after });
    for (const p of data.products.nodes) {
      const [store, sourceId] = (p.copied?.value ?? '').split(/:(.+)/);
      if (store === args.from && sourceId) copies.push({ ...p, sourceId, metafields: p.metafields.nodes });
    }
    after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (after);

  const products = [];
  const needed = new Map();
  for (const copy of copies) {
    const s = (await gql(source, `query($id: ID!) { product(id: $id) { ${DETAILS} } }`, { id: copy.sourceId })).product;
    if (!s) { products.push({ productId: copy.id, title: copy.title, details: [], issues: ['The source product no longer exists.'] }); continue; }
    const metafields = s.metafields.nodes;
    const ids = metafields.filter((m) => m.type === 'list.metaobject_reference').flatMap((m) => JSON.parse(m.value));
    const nodes = ids.length ? (await gql(source, `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Metaobject { id type fields { key value } } } }`, { ids })).nodes : [];
    const entries = new Map(nodes.filter(Boolean).map((e) => [e.id, { type: e.type, label: label(e.fields), fields: e.fields }]));
    const planned = planDetails({ category: s.category, metafields }, copy, entries);
    planned.status = copy.status;
    for (const id of ids) {
      const entry = entries.get(id);
      if (entry && planned.details.some((d) => d.entries.includes(`${entry.type}|${entry.label.trim().toLowerCase()}`))) {
        needed.set(`${entry.type}|${entry.label.trim().toLowerCase()}`, entry);
      }
    }
    products.push(planned);
  }

  const existing = [];
  for (const type of new Set([...needed.values()].map((e) => e.type))) {
    let cursor = null;
    do {
      const data = await gql(target, `query($t: String!, $after: String) { metaobjects(type: $t, first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { id fields { key value } } } }`, { t: type, after: cursor });
      for (const n of data.metaobjects.nodes) existing.push({ id: n.id, type, label: label(n.fields) });
      cursor = data.metaobjects.pageInfo.hasNextPage ? data.metaobjects.pageInfo.endCursor : null;
    } while (cursor);
  }
  const { reuse, create } = resolveEntries(needed, existing);
  const plan = { format: 1, createdAt: new Date().toISOString(), from: args.from, store: args.to, domain: target.domain, reuse, create, products };
  plan.approvalCode = approvalCode(plan);
  const folder = path.join(ROOT, 'stores', args.to, 'category-details', `${plan.createdAt.slice(0, 10)}-${plan.approvalCode}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plan.json'), JSON.stringify(plan, null, 2));

  const withDetails = products.filter((p) => p.details.length);
  const cell = (t) => String(t).replace(/\|/g, '\\|');
  const issues = products.flatMap((p) => p.issues.map((i) => `${p.title}: ${i}`));
  const md = [
    `# Copy category details to ${withDetails.length} of ${products.length} copies in ${args.to}`, '',
    `Approval code: \`${plan.approvalCode}\`. Only ${args.to} is changed. Details a copy already has stay as they are.`, '',
    `Entries reused from ${args.to}: ${Object.keys(reuse).length}. New entries: ${create.length}.`, '',
    ...(create.length ? ['| New entry | Type |', '|---|---|', ...create.map((c) => `| ${cell(c.label)} | ${c.type.replace('shopify--', '')} |`), ''] : []),
    '| Product | Status | Details added |', '|---|---|---|',
    ...withDetails.map((p) => `| ${cell(p.title)} | ${p.status} | ${p.details.map((d) => `${d.key}: ${d.labels.join(', ')}`).map(cell).join('; ')} |`), '',
    ...(issues.length ? ['Notes:', ...issues.map((i) => `- ${i}`)] : []), '',
  ].join('\n');
  fs.writeFileSync(path.join(folder, 'plan.md'), md);
  console.log(md);
  console.log(`Plan: ${path.relative(ROOT, folder)}/plan.json`);
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (approvalCode(plan) !== plan.approvalCode || plan.approvalCode !== args.approve) fail('This plan has changed or the code doesn\'t match. Make a new plan.');
  const target = await connect(plan.store);
  if (target.domain !== plan.domain) fail('The store has changed since the plan was made.');
  const resultsFile = path.join(path.dirname(planFile), 'results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : { entries: {}, products: {} };
  const save = () => fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));

  const ids = { ...plan.reuse, ...results.entries };
  for (const entry of plan.create) {
    if (ids[entry.key]) continue;
    const found = (await gql(target, `query($h: MetaobjectHandleInput!) { metaobjectByHandle(handle: $h) { id fields { key value } } }`, { h: { type: entry.type, handle: entry.handle } })).metaobjectByHandle;
    if (found) {
      if (label(found.fields) !== entry.label) fail(`${entry.type} ${entry.handle} already exists with another name. Nothing more was changed.`);
      ids[entry.key] = found.id;
    } else {
      const data = await gql(target, `mutation($m: MetaobjectCreateInput!) { metaobjectCreate(metaobject: $m) { metaobject { id } userErrors { message } } }`,
        { m: { type: entry.type, handle: entry.handle, fields: entry.fields } });
      if (data.metaobjectCreate.userErrors.length) fail(`Shopify rejected ${entry.label}: ${data.metaobjectCreate.userErrors.map((e) => e.message).join(' ')}`);
      ids[entry.key] = data.metaobjectCreate.metaobject.id;
    }
    results.entries[entry.key] = ids[entry.key];
    save();
  }

  for (const product of plan.products) {
    if (!product.details.length || results.products[product.productId]?.status === 'done') continue;
    try {
      const read = async () => (await gql(target, `query($id: ID!) { product(id: $id) { metafields(first: 100, namespace: "shopify") { nodes { key value } } } }`, { id: product.productId })).product.metafields.nodes;
      const before = new Map((await read()).map((m) => [m.key, m.value]));
      const todo = product.details.filter((d) => !before.get(d.key) || before.get(d.key) === '[]');
      // Shopify only allows details that belong to the product's category. A source can keep
      // details from an older category; those are left out and listed.
      const refused = [];
      let sending = todo;
      while (sending.length) {
        const data = await gql(target, `mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`, {
          m: sending.map((d) => ({ ownerId: product.productId, namespace: 'shopify', key: d.key, type: 'list.metaobject_reference', value: JSON.stringify(d.entries.map((e) => ids[e])) })),
        });
        const errors = data.metafieldsSet.userErrors;
        if (!errors.length) break;
        const outside = errors.filter((e) => /Owner subtype does not match/.test(e.message)).map((e) => Number(e.field?.[1]));
        if (outside.length !== errors.length || outside.some((i) => !sending[i])) throw new Error(errors.map((e) => `${e.field?.join('.')}: ${e.message}`).join(' '));
        refused.push(...outside.map((i) => sending[i]));
        sending = sending.filter((_, i) => !outside.includes(i));
      }
      // A detail someone set since the plan is left as it is and listed.
      const skipped = product.details.filter((d) => !todo.includes(d)).map((d) => `${d.key} was already set, so it was left as it is.`);
      const differences = checkDetails({ details: todo.filter((d) => !refused.includes(d)) }, await read(), ids);
      const notAllowed = refused.map((d) => `${d.key} isn't part of this category in Shopify, so it wasn't set.`);
      results.products[product.productId] = { status: differences.length ? 'check' : 'done', differences: [...differences, ...skipped, ...notAllowed], at: new Date().toISOString() };
    } catch (error) {
      results.products[product.productId] = { status: 'failed', error: error.message, at: new Date().toISOString() };
    }
    save();
    const r = results.products[product.productId];
    console.log(`${product.title}: ${r.status}${r.error ? ` – ${r.error}` : ''}${r.differences?.length ? ` – ${r.differences.join(' ')}` : ''}`);
  }
}
