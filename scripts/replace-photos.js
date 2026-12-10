// Swaps product photos for approved replacements, in the refiner's safe order.
//
// Step 1 (reads only, writes a plan to review):
//   node scripts/replace-photos.js plan --store blank19 --folder stores/blank19/photo-replacements/<folder> --approved 1,2,5 [--remove]
//   --remove also takes off the photos in the folder's removals.json, without a replacement.
// Step 2 (changes only what that exact plan lists, after approval):
//   node scripts/replace-photos.js apply --plan <folder>/swap-plan.json --approve <code>
//
// For each product: upload the new photos, wait until Shopify has processed them, link each
// variant to its new photo, put each new photo where its old one was, then take the old photo
// (and any photo being removed) off the product. Old photos stay in Shopify Files. If a step fails, the steps after it don't
// run, so the old photos stay on the product. A product changed since the plan is skipped.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { connect } from '../lib/product-copy/shopify.js';
import { approvalCode, changedSincePlan, checkSwapped, detachIds, interimOrder, finalOrder, planProduct } from '../lib/photo-replace/plan.js';
import {
  addMedia, detachMedia, linkVariants, orderMedia, readProductMedia, stageUploads, UnknownResultError,
} from '../lib/photo-replace/shopify.js';

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: { store: { type: 'string' }, folder: { type: 'string' }, approved: { type: 'string' }, remove: { type: 'boolean' }, plan: { type: 'string' }, approve: { type: 'string' } },
});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fail = (message) => { console.error(message); process.exit(1); };
const pad = (n) => String(n).padStart(2, '0');

if (positionals[0] === 'plan') await makePlan();
else if (positionals[0] === 'apply') await applyPlan();
else fail('Use "plan" or "apply". See the usage at the top of this file.');

async function makePlan() {
  if (!args.store || !args.folder || !args.approved) fail('plan needs --store, --folder and --approved.');
  const folder = path.resolve(args.folder);
  const items = JSON.parse(fs.readFileSync(path.join(folder, 'items.json'), 'utf8'));
  const approved = new Set(args.approved.split(/[\s,]+/).filter(Boolean).map(Number));
  const chosen = items.filter((i) => approved.has(i.n));
  const unknown = [...approved].filter((n) => !items.some((i) => i.n === n));
  if (unknown.length) fail(`These photos aren't in this folder: ${unknown.join(', ')}`);

  const session = await connect(args.store);
  const byProduct = new Map();
  for (const item of chosen) {
    const file = path.join(folder, 'after', `${pad(item.n)}.png`);
    if (!fs.existsSync(file)) fail(`Photo ${item.n} has no new file.`);
    const list = byProduct.get(item.productId) ?? [];
    list.push({ n: item.n, mediaId: item.mediaId, file: path.relative(folder, file), sha256: sha256(file) });
    byProduct.set(item.productId, list);
  }
  const removals = args.remove ? JSON.parse(fs.readFileSync(path.join(folder, 'removals.json'), 'utf8')) : [];
  const removing = new Map();
  for (const r of removals) {
    removing.set(r.productId, [...(removing.get(r.productId) ?? []), { id: r.id, mediaId: r.mediaId }]);
    if (!byProduct.has(r.productId)) byProduct.set(r.productId, []);
  }
  const products = [];
  for (const [productId, swaps] of byProduct) products.push(planProduct(await readProductMedia(session, productId), swaps, removing.get(productId)));
  const plan = { format: 1, createdAt: new Date().toISOString(), store: args.store, domain: session.domain, folder, products };
  plan.approvalCode = approvalCode(plan);
  fs.writeFileSync(path.join(folder, 'swap-plan.json'), JSON.stringify(plan, null, 2));
  const rows = products.map((p) => `| ${p.title.replace(/\|/g, '\\|')} | ${p.photos.map((x) => `${x.n} (photo ${x.position})`).join(', ') || '–'} | ${p.photos.reduce((s, x) => s + x.variantIds.length, 0) || '–'} | ${(p.removals ?? []).map((r) => `${r.id} (photo ${r.position})`).join(', ') || '–'} |`);
  const md = [
    `# Swap ${chosen.length} photos${removals.length ? ` and remove ${removals.length}` : ''} on ${products.length} products in ${args.store}`, '',
    `Approval code: \`${plan.approvalCode}\`. Each new photo takes its old photo's place, alt text and variant links. Old and removed photos stay in Shopify Files.`, '',
    '| Product | Photos (position) | Variant links moved | Removed (position) |', '|---|---|---:|---|', ...rows, '',
  ].join('\n');
  fs.writeFileSync(path.join(folder, 'swap-plan.md'), md);
  console.log(md);
  console.log(`Approval code: ${plan.approvalCode}`);
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  if (approvalCode(plan) !== plan.approvalCode || plan.approvalCode !== args.approve) fail('This plan has changed or the code doesn\'t match. Make a new plan.');
  for (const product of plan.products) {
    for (const photo of product.photos) {
      if (sha256(path.join(plan.folder, photo.file)) !== photo.sha256) fail(`Photo ${photo.n}'s file changed after approval. Make a new plan.`);
    }
  }
  const session = await connect(plan.store);
  if (session.domain !== plan.domain) fail('The store has changed since the plan was made.');
  const resultsFile = path.join(path.dirname(planFile), 'swap-results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const save = (handle, value) => {
    results[handle] = { ...results[handle], ...value, at: new Date().toISOString() };
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  };

  for (const product of plan.products) {
    if (results[product.handle]?.status === 'done') continue;
    try {
      await swapProduct(session, plan.folder, product, results[product.handle] ?? {}, (value) => save(product.handle, value));
    } catch (error) {
      save(product.handle, { status: error instanceof UnknownResultError ? 'unknown' : 'failed', error: error.message });
      console.log(`${product.title}: ${error.message}`);
      if (error instanceof UnknownResultError) fail('Stopped, because Shopify didn\'t confirm a change. Run this again in a few minutes; it checks before sending anything.');
    }
  }
  console.log('| Product | Result | Notes |\n|---|---|---|');
  for (const product of plan.products) {
    const r = results[product.handle] ?? {};
    console.log(`| ${product.title.replace(/\|/g, '\\|')} | ${r.status ?? 'not started'} | ${[r.reason, r.error, ...(r.differences ?? [])].filter(Boolean).join(' ')} |`);
  }
}

async function swapProduct(session, folder, product, previous, save) {
  let current = await readProductMedia(session, product.productId);
  let added = current.media.filter((m) => !product.before.mediaIds.includes(m.id)).map((m) => m.id);

  if (added.length === 0) {
    // Nothing new is on the product, so even after an unconfirmed run it's safe to send once.
    const changed = changedSincePlan(product, current);
    if (changed.length) return save({ status: 'skipped', reason: `It changed after the plan was made: ${changed.join(' ')}` });
    if (product.photos.length) {
      const files = product.photos.map((p) => ({ body: fs.readFileSync(path.join(folder, p.file)), filename: `${product.handle}-${p.position}.png` }));
      const sources = await stageUploads(session, files);
      save({ status: 'sending' });
      await addMedia(session, product.productId, product.photos.map((p, i) => ({ source: sources[i], alt: p.alt })));
      current = await readProductMedia(session, product.productId);
      added = current.media.filter((m) => !product.before.mediaIds.includes(m.id)).map((m) => m.id);
    }
  } else if (!['sending', 'unknown', 'swapping'].includes(previous.status)) {
    return save({ status: 'skipped', reason: 'Someone added photos to it after the plan was made.' });
  }
  if (added.length !== product.photos.length) {
    throw new Error(`Expected ${product.photos.length} new photos but found ${added.length}. Nothing more was changed; check it in Shopify.`);
  }
  // Shopify adds photos in the order they're sent.
  const newIds = Object.fromEntries(product.photos.map((p, i) => [p.oldMediaId, added[i]]));
  save({ status: 'swapping', newIds });

  for (let check = 0; ; check += 1) {
    const statuses = current.media.filter((m) => added.includes(m.id)).map((m) => m.status);
    if (statuses.includes('FAILED')) throw new Error('Shopify couldn\'t process a new photo. The old photos are still on the product.');
    if (statuses.every((s) => s === 'READY')) break;
    if (check >= 60) throw new Error('Shopify is still processing the new photos. Run this again later.');
    await wait(2000);
    current = await readProductMedia(session, product.productId);
  }

  await linkVariants(session, product.productId, product.photos.flatMap((p) => p.variantIds.map((variantId) => ({ variantId, mediaId: newIds[p.oldMediaId] }))));
  const order = interimOrder(product, newIds).filter((id) => current.media.some((m) => m.id === id));
  if (product.photos.length) await orderMedia(session, product.productId, order);
  for (let check = 0; ; check += 1) {
    current = await readProductMedia(session, product.productId);
    if (JSON.stringify(current.media.map((m) => m.id)) === JSON.stringify(order)) break;
    if (check >= 20) throw new Error('Shopify hasn\'t finished moving the new photos. The old photos are still on the product.');
    await wait(1500);
  }
  await detachMedia(session, product.productId, detachIds(product).filter((id) => current.media.some((m) => m.id === id)));

  let differences = [];
  for (let check = 0; check < 10; check += 1) {
    current = await readProductMedia(session, product.productId);
    differences = checkSwapped(product, current, newIds);
    if (differences.length === 0) break;
    await wait(1500);
  }
  save({ status: 'done', differences, finalOrder: finalOrder(product, newIds) });
  console.log(`${product.title}: ${differences.length ? differences.join(' ') : 'done'}`);
}
