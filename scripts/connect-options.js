// Connects copied products' Color and Size options to Shopify's category entries, the way the
// source products are, so Shopify knows what each colour and size is.
//
// Step 1 (reads both stores, writes a plan):
//   node scripts/connect-options.js plan --from thedrenn --to blank19 --copy-plan <product-copy plan.json> [--size-map stores/<to>/shoe-sizes.json]
//   node scripts/connect-options.js plan --from public --to blank19 --copy-plan <product-copy plan.json>
//     For copies of public pages: each colour and size is worked out from its name and the
//     copy's Shopify category (lib/option-links/from-names.js), as the Hub's importer does.
// Step 2 (after approval; only writes to the --to store):
//   node scripts/connect-options.js apply --plan <folder>/connect-plan.json --approve <code>
//
// Entries the target already has (same type and name) are reused. Missing ones are created
// with the source's colour code and Shopify category value, without images. Converted shoe
// sizes get US entries. Value names never change, and an option is only connected whole.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { connect } from '../lib/product-copy/shopify.js';
import { approvalCode, checkLinked, entryKey, planLinks, resolveEntries } from '../lib/option-links/plan.js';
import { categoryValues, sourceFromNames } from '../lib/option-links/from-names.js';

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string' }, to: { type: 'string' }, 'copy-plan': { type: 'string' }, 'size-map': { type: 'string' }, plan: { type: 'string' }, approve: { type: 'string' } },
});
const fail = (message) => { console.error(message); process.exit(1); };

async function gql(session, query, variables) {
  const result = await session.graphql(query, variables);
  if (result.errors?.length) throw new Error(result.errors.map((e) => e.message).join(' ').slice(0, 300));
  return result.data;
}
const OPTIONS = `options { id name position linkedMetafield { namespace key } optionValues { id name linkedMetafieldValue } }`;

if (positionals[0] === 'plan') await makePlan();
else if (positionals[0] === 'apply') await applyPlan();
else fail('Use "plan" or "apply". See the usage at the top of this file.');

async function makePlan() {
  if (!args.from || !args.to || !args['copy-plan']) fail('plan needs --from, --to and --copy-plan.');
  const copyPlanFile = path.resolve(args['copy-plan']);
  const copyPlan = JSON.parse(fs.readFileSync(copyPlanFile, 'utf8'));
  const copyResults = JSON.parse(fs.readFileSync(path.join(path.dirname(copyPlanFile), 'results.json'), 'utf8'));
  const sizeMaps = args['size-map'] ? JSON.parse(fs.readFileSync(args['size-map'], 'utf8')) : {};
  const isPublic = args.from === 'public';
  const [source, target] = await Promise.all([isPublic ? null : connect(args.from), connect(args.to)]);
  const valuesByCategory = new Map();
  const valuesFor = async (category) => {
    if (!valuesByCategory.has(category)) {
      const data = await gql(target, `query($id: ID!) { node(id: $id) { ... on TaxonomyCategory {
        attributes(first: 50) { nodes { ... on TaxonomyChoiceListAttribute { name values(first: 250) { nodes { id name } } } } } } } }`, { id: category });
      valuesByCategory.set(category, categoryValues(data.node?.attributes.nodes ?? []));
    }
    return valuesByCategory.get(category);
  };

  // Shopify's shoe sizes are plain numbers, such as "6", whichever country's sizes are shown.
  const shoe = await gql(target, `{ node(id: "gid://shopify/TaxonomyCategory/aa-8-8") { ... on TaxonomyCategory {
    attributes(first: 50) { nodes { ... on TaxonomyChoiceListAttribute { name values(first: 250) { nodes { id name } } } } } } } }`);
  const shoeValues = shoe.node.attributes.nodes.find((a) => a.name === 'Shoe size')?.values.nodes ?? [];
  const usEntry = (label) => {
    const value = shoeValues.find((v) => v.name === label.replace(/^US\s+/, ''));
    if (!value) throw new Error(`Shopify has no shoe size ${label}.`);
    return { type: 'shopify--shoe-size', label, fields: [{ key: 'label', value: label }, { key: 'taxonomy_reference', value: value.id }] };
  };

  const copies = copyPlan.products.flatMap((p) => {
    const created = copyResults[p.handle]?.status === 'created' ? copyResults[p.handle].productId : null;
    const earlier = copyPlan.updates.find((u) => u.handle === p.handle && !u.own)?.productId;
    return created || earlier ? [{ handle: p.handle, productId: created || earlier }] : [];
  });
  const products = [];
  const needed = new Map();
  for (const copy of copies) {
    const t = (await gql(target, `query($id: ID!) { product(id: $id) { id handle title category { id } ${OPTIONS} } }`, { id: copy.productId })).product;
    if (isPublic) {
      let shape = { options: [] };
      let problems = ['No Shopify category is set, so nothing can be connected.'];
      if (t.category) ({ problems, ...shape } = sourceFromNames(t.options, await valuesFor(t.category.id)));
      const product = planLinks(t, shape);
      product.issues = [...problems, ...product.issues.filter((i) => !i.includes('on the source product either'))];
      for (const option of product.options) {
        for (const value of option.values) {
          needed.set(value.entry, shape.options.flatMap((o) => o.optionValues).find((v) => v.name === value.name).entry);
        }
      }
      products.push(product);
      continue;
    }
    const s = (await gql(source, `query($h: String!) { productByIdentifier(identifier: { handle: $h }) { ${OPTIONS} } }`, { h: copy.handle })).productByIdentifier;
    const ids = s.options.flatMap((o) => o.optionValues.map((v) => v.linkedMetafieldValue).filter(Boolean));
    const entries = ids.length ? (await gql(source, `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Metaobject { id type fields { key value } } } }`, { ids })).nodes : [];
    const byId = new Map(entries.map((e) => [e.id, { type: e.type, label: e.fields.find((f) => f.key === 'label')?.value ?? '', fields: e.fields }]));
    const sourceShape = { options: s.options.map((o) => ({ ...o, optionValues: o.optionValues.map((v) => ({ name: v.name, entry: byId.get(v.linkedMetafieldValue) })) })) };
    const sizeMap = sizeMaps[copy.handle]?.sizes ?? null;
    const product = planLinks(t, sourceShape, { sizeMap, usEntry });
    for (const option of product.options) {
      for (const value of option.values) {
        const src = sourceShape.options.flatMap((o) => o.optionValues).find((v) => v.name === value.name)?.entry;
        needed.set(value.entry, value.entry.startsWith('shopify--shoe-size|us ') ? usEntry(value.label) : src);
      }
    }
    products.push(product);
  }
  const types = [...new Set([...needed.values()].map((e) => e.type))];
  const existing = [];
  for (const type of types) {
    const data = await gql(target, `query($t: String!) { metaobjects(type: $t, first: 250) { nodes { id fields { key value } } } }`, { t: type });
    for (const n of data.metaobjects.nodes) existing.push({ id: n.id, type, label: n.fields.find((f) => f.key === 'label')?.value ?? '' });
  }
  const { reuse, create } = resolveEntries(needed, existing);
  const plan = { format: 1, createdAt: new Date().toISOString(), store: args.to, domain: target.domain, reuse, create, products };
  plan.approvalCode = approvalCode(plan);
  const folder = path.dirname(copyPlanFile);
  fs.writeFileSync(path.join(folder, 'connect-plan.json'), JSON.stringify(plan, null, 2));
  const linked = products.reduce((n, p) => n + p.options.length, 0);
  const issues = products.flatMap((p) => p.issues.map((i) => `${p.title}: ${i}`));
  const md = [
    `# Connect ${linked} options on ${products.length} products in ${args.to}`, '',
    `Approval code: \`${plan.approvalCode}\`. Only ${args.to} is changed. Value names stay the same.`, '',
    `Entries reused from ${args.to}: ${Object.keys(reuse).length}. New entries: ${create.length}.`, '',
    '| New entry | Type | Fields |', '|---|---|---|',
    ...create.map((c) => `| ${c.label} | ${c.type.replace('shopify--', '')} | ${c.fields.filter((f) => f.key !== 'label').map((f) => `${f.key}: ${f.value}`).join('; ')} |`), '',
    '| Product | Options connected |', '|---|---|',
    ...products.map((p) => `| ${p.title.replace(/\|/g, '\\|')} | ${p.options.map((o) => `${o.name} → ${o.metafield.key} (${o.values.length})`).join(', ') || '–'} |`), '',
    ...(issues.length ? ['Not connected:', ...issues.map((i) => `- ${i}`)] : ['Every option can be connected.']), '',
  ].join('\n');
  fs.writeFileSync(path.join(folder, 'connect-plan.md'), md);
  console.log(md);
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (approvalCode(plan) !== plan.approvalCode || plan.approvalCode !== args.approve) fail('This plan has changed or the code doesn\'t match. Make a new plan.');
  const target = await connect(plan.store);
  if (target.domain !== plan.domain) fail('The store has changed since the plan was made.');
  const resultsFile = path.join(path.dirname(planFile), 'connect-results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : { entries: {}, products: {} };
  const save = () => fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));

  const ids = { ...plan.reuse, ...results.entries };
  for (const entry of plan.create) {
    if (ids[entry.key]) continue;
    // Creating twice would fail on the handle, so look for it first.
    const found = (await gql(target, `query($h: MetaobjectHandleInput!) { metaobjectByHandle(handle: $h) { id fields { key value } } }`, { h: { type: entry.type, handle: entry.handle } })).metaobjectByHandle;
    if (found) {
      if (found.fields.find((f) => f.key === 'label')?.value !== entry.label) fail(`${entry.type} ${entry.handle} already exists with another name. Nothing more was changed.`);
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
    if (results.products[product.handle]?.status === 'done' || product.options.length === 0) continue;
    try {
      let current = (await gql(target, `query($id: ID!) { product(id: $id) { ${OPTIONS} } }`, { id: product.productId })).product;
      for (const option of product.options) {
        const now = current.options.find((o) => o.id === option.optionId);
        if (now?.linkedMetafield) continue;
        const names = new Set(now?.optionValues.map((v) => v.name));
        if (!now || option.values.some((v) => !names.has(v.name)) || names.size !== option.values.length) throw new Error(`${option.name} changed after the plan was made.`);
        const data = await gql(target, `mutation($id: ID!, $option: OptionUpdateInput!, $values: [OptionValueUpdateInput!]) {
          productOptionUpdate(productId: $id, option: $option, optionValuesToUpdate: $values) { userErrors { message } } }`, {
          id: product.productId,
          option: { id: option.optionId, linkedMetafield: { namespace: option.metafield.namespace, key: option.metafield.key } },
          values: option.values.map((v) => ({ id: v.valueId, linkedMetafieldValue: ids[v.entry] })),
        });
        if (data.productOptionUpdate.userErrors.length) throw new Error(`Shopify rejected ${option.name}: ${data.productOptionUpdate.userErrors.map((e) => e.message).join(' ')}`);
      }
      current = (await gql(target, `query($id: ID!) { product(id: $id) { ${OPTIONS} } }`, { id: product.productId })).product;
      results.products[product.handle] = { status: 'done', differences: checkLinked(product, current, ids), at: new Date().toISOString() };
    } catch (error) {
      results.products[product.handle] = { status: 'failed', error: error.message, at: new Date().toISOString() };
    }
    save();
    const r = results.products[product.handle];
    console.log(`${product.title}: ${r.status}${r.error ? ` – ${r.error}` : ''}${r.differences?.length ? ` – ${r.differences.join(' ')}` : ''}`);
  }
}
