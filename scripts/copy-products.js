// Copies products from one Shopify store to another as unpublished Drafts.
//
// Step 1 (reads only, writes a plan to review):
//   node scripts/copy-products.js plan --from thedrenn --to blank19 --links links.txt
//   node scripts/copy-products.js plan --from public --to blank19 --links links.txt --keep-price
//     --from public reads each link from its shop's public product feed, for shops without an
//     admin login here. Each product records its own shop. A Shopify category is guessed from
//     the title. --keep-price keeps each price's number in the target's currency (£59.95 → $59.95).
//     [--vendor "NAME"] [--keep-compare-at] [--continue-selling]
//     [--colour-option Color] [--size-option Size] [--size-map stores/<to>/shoe-sizes.json]
//     [--publish "Online Store,Point of Sale,Shop"] [--overrides stores/<to>/copy-overrides.json] [--costs costs.json]
//     [--rate 1.27]
// Step 2 (creates the Drafts in that exact plan, after approval):
//   node scripts/copy-products.js apply --plan stores/blank19/product-copy/<folder>/plan.json --approve <code>
// Photo report with the background check too (reads files only, after photo-backgrounds.cjs):
//   node scripts/copy-products.js report --plan <folder>/plan.json --backgrounds <folder>/backgrounds.json [--background "#ececec"]
// Photo review of every photo, with a choice and a note each (reads files only; visual-review.json
// holds Claude's notes from looking at each photo):
//   node scripts/copy-products.js review --plan <folder>/plan.json --backgrounds <folder>/backgrounds.json --visual <folder>/visual-review.json
//
// Prices are converted with the day's ECB rate (or --rate) and rounded to .95.
// Compare-at ("was") prices are left out unless --keep-compare-at is passed. They
// then keep the source's discount: new price × (source was price ÷ source price),
// rounded to .95. --continue-selling lets every variant sell when out of stock.
// --colour-option and --size-option rename options such as Colour or Shoe size.
// --size-map converts size values for the products it lists, such as UK 7 → US 7.5.
// Every size of a listed product must be converted, and no two can match. A
// listed product's "chart" converts the size chart in its description. Products
// in the size map that the target already has, including the store's own, get
// their sizes and chart converted too, and nothing else.
// --overrides gives a copy a different title, web address or description, or renamed options
// and values, keyed by the source's handle: to remove another company's brand name, or to
// translate a product. See applyOverride in lib/product-copy/plan.js.
// --publish makes copies available on those sales channels. They stay Drafts,
// so shoppers can't see them until someone sets them to Active.
// Copies that already exist in the target, made by this script from the same
// source product, get an update instead: compare-at prices at their current
// price, out-of-stock setting and option names. Their prices aren't changed.
// Copies are Drafts, aren't added to any sales channel and record their source
// in the norvello.copied_from metafield. A product whose web address already
// exists in the target store is skipped, never updated. If Shopify doesn't
// confirm a create, the run stops and that product isn't sent again until a
// later run confirms it doesn't exist.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  applyOverride, approvalCode, buildCopyUpdate, buildProductCopy, compareCreated, compareUpdated, copiedFrom, productHandle,
} from '../lib/product-copy/plan.js';
import { backgroundIssues, mergePhotoIssues, photoIssues } from '../lib/product-copy/photo-checks.js';
import { photoReportHtml } from '../lib/product-copy/photo-report.js';
import { reviewItems, reviewPageHtml } from '../lib/product-copy/photo-review.js';
import { brandWarnings, publicLink, readPublicProduct } from '../lib/product-copy/public-source.js';
import {
  adminUrl, connect, createProduct, findPublications, findTargetProduct, missingPublications, publishProduct, readCopy,
  readCreated, readShop, readSourceProduct, UnknownResultError, updateCopy,
} from '../lib/product-copy/shopify.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RETRY_WAIT_MS = 2 * 60 * 1000;

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    to: { type: 'string' },
    links: { type: 'string' },
    vendor: { type: 'string' },
    rate: { type: 'string' },
    'keep-compare-at': { type: 'boolean', default: false },
    'keep-price': { type: 'boolean', default: false },
    'continue-selling': { type: 'boolean', default: false },
    'colour-option': { type: 'string' },
    'size-option': { type: 'string' },
    'size-map': { type: 'string' },
    publish: { type: 'string' },
    overrides: { type: 'string' },
    costs: { type: 'string' },
    plan: { type: 'string' },
    approve: { type: 'string' },
    backgrounds: { type: 'string' },
    visual: { type: 'string' },
    background: { type: 'string', default: '#ececec' },
  },
});

const command = positionals[0];
if (command === 'plan') await makePlan();
else if (command === 'apply') await applyPlan();
else if (command === 'report') writeReport();
else if (command === 'review') writeReview();
else fail('Use "plan", "apply", "report" or "review". See the usage at the top of this file.');

/** Rewrites photo-report.html with the background check added. The plan file isn't changed. */
function writeReport() {
  if (!args.plan || !args.backgrounds) fail('report needs --plan and --backgrounds.');
  const planFile = path.resolve(args.plan);
  const folder = path.dirname(planFile);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const resultsFile = path.join(folder, 'results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const extra = backgroundIssues(JSON.parse(fs.readFileSync(args.backgrounds, 'utf8')), args.background);
  const products = plan.products.map((p) => ({ ...p, photoIssues: mergePhotoIssues(p.photoIssues, extra.get(p.handle)) }));
  const file = path.join(folder, 'photo-report.html');
  fs.writeFileSync(file, photoReportHtml({ ...plan, products }, results, { backgroundTarget: args.background }));
  const count = products.reduce((sum, p) => sum + (p.existing ? 0 : p.photoIssues.length), 0);
  console.log(`Wrote ${file}: ${count} photos to review.`);
}

/** Writes photo-review.html: every copied photo with its problems, a suggested choice and a note. */
function writeReview() {
  if (!args.plan || !args.backgrounds || !args.visual) fail('review needs --plan, --backgrounds and --visual.');
  const planFile = path.resolve(args.plan);
  const folder = path.dirname(planFile);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const resultsFile = path.join(folder, 'results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const products = plan.products.filter((p) => !p.existing).map((p) => ({
    handle: p.handle,
    title: p.title,
    adminUrl: results[p.handle]?.adminUrl,
    files: p.input.files.map((f) => f.originalSource),
    issues: p.photoIssues ?? [],
  }));
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = reviewItems(products, read(args.backgrounds), read(args.visual), args.background);
  const file = path.join(folder, 'photo-review.html');
  fs.writeFileSync(file, reviewPageHtml(items, {
    title: `Photo review: ${plan.source.name} copies in ${plan.target.name}`,
    storageKey: `photo-review:${path.basename(folder)}`,
  }));
  const photos = items.flatMap((p) => p.photos);
  const count = (s) => photos.filter((ph) => ph.suggestion === s).length;
  console.log(`Wrote ${file}: ${photos.length} photos; suggested remake ${count('remake')}, remove ${count('remove')}, keep ${count('keep')}.`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function exchangeRate(from, to) {
  if (args.rate) return { rate: Number(args.rate), date: new Date().toISOString().slice(0, 10), source: 'given with --rate' };
  const response = await fetch(`https://api.frankfurter.app/latest?from=${from}&to=${to}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) fail(`Couldn't get the ${from} to ${to} rate (HTTP ${response.status}). Pass --rate instead.`);
  const body = await response.json();
  const rate = body.rates?.[to];
  if (!(rate > 0)) fail(`The rate service didn't return a ${to} rate. Pass --rate instead.`);
  return { rate, date: body.date, source: 'European Central Bank, via frankfurter.app' };
}

async function makePlan() {
  if (!args.from || !args.to || !args.links) fail('plan needs --from, --to and --links.');
  const lines = (fs.existsSync(args.links) ? fs.readFileSync(args.links, 'utf8') : args.links)
    .split(/[\s,]+/).filter(Boolean);
  const isPublic = args.from === 'public';
  const handles = lines.map((line) => (isPublic ? publicLink(line).handle : productHandle(line)));
  const duplicates = handles.filter((h, i) => handles.indexOf(h) !== i);
  if (duplicates.length) fail(`These products are listed twice: ${[...new Set(duplicates)].join(', ')}`);
  if (isPublic && !args['keep-price']) fail('--from public needs --keep-price: public shops\' currencies aren\'t known.');

  const target = await connect(args.to);
  const source = isPublic ? null : await connect(args.from);
  const [sourceShop, targetShop] = await Promise.all([
    isPublic ? { name: 'public shop pages', currencyCode: null } : readShop(source),
    readShop(target),
  ]);
  if (!isPublic && sourceShop.currencyCode === targetShop.currencyCode) fail('Both stores use the same currency, which this script doesn\'t handle yet.');
  const fx = args['keep-price']
    ? { rate: 1, kept: true, date: new Date().toISOString().slice(0, 10), source: `prices kept as the same number, in ${targetShop.currencyCode}` }
    : await exchangeRate(sourceShop.currencyCode, targetShop.currencyCode);

  const sizeMaps = args['size-map'] ? JSON.parse(fs.readFileSync(args['size-map'], 'utf8')) : {};
  const overrides = args.overrides ? JSON.parse(fs.readFileSync(args.overrides, 'utf8')) : {};
  // Cost per item, keyed by the source variant's ID (from scripts/cj-cogs.js copy-costs).
  const costs = args.costs ? JSON.parse(fs.readFileSync(args.costs, 'utf8')).costs : null;
  const options = {
    keepCompareAt: args['keep-compare-at'],
    keepPrice: args['keep-price'],
    continueSelling: args['continue-selling'],
    optionNames: { colour: args['colour-option'], size: args['size-option'] },
  };
  const publishNames = (args.publish ?? '').split(',').map((name) => name.trim()).filter(Boolean);
  const publications = publishNames.length ? await findPublications(target, publishNames) : [];
  const products = [];
  const updates = [];
  const problems = [];
  const skipped = [];
  for (const [index, handle] of handles.entries()) {
    let product;
    let sourceStore = args.from;
    let sourceUrl = null;
    if (isPublic) {
      // Shops limit how often they're asked, so requests are spaced out.
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, 4000));
      try {
        const read = await readPublicProduct(lines[index]);
        if (read) ({ product, host: sourceStore } = read);
        sourceUrl = publicLink(lines[index]).pageUrl;
      } catch (error) {
        problems.push(`${handle}: ${error.message}`);
        continue;
      }
    } else {
      product = await readSourceProduct(source, handle);
    }
    if (!product) {
      problems.push(`${handle}: not found in ${isPublic ? lines[index] : sourceShop.name}.`);
      continue;
    }
    const sizeValues = sizeMaps[handle]?.sizes ?? null;
    const sizeChart = sizeMaps[handle]?.chart ?? null;
    let copy;
    try {
      copy = buildProductCopy(product, {
        ...options, sizeValues, sizeChart, costs, rate: fx.rate, vendor: args.vendor, sourceStore,
      });
    } catch (error) {
      // A public page that can't be copied is left out and listed. A store's own product stops the plan.
      if (!isPublic) throw error;
      skipped.push({ link: lines[index], reason: error.message });
      continue;
    }
    copy.sourceStore = sourceStore;
    if (isPublic) {
      copy.sourceUrl = sourceUrl;
      copy.warnings.unshift(product.category
        ? `Category: ${product.category.fullName} (from the title).`
        : '**No Shopify category fits the title, so colours and sizes can\'t be connected.**');
      copy.warnings.push(...brandWarnings(product, sourceStore));
    }
    const override = overrides[handle];
    if (override) applyOverride(copy, override);
    // Not part of the approval code: it's a list of photos to replace later, not something created.
    copy.photoIssues = photoIssues(product);
    const existing = await findTargetProduct(target, copy.input.handle);
    if (existing) {
      copy.existing = existing;
      // Copies this script made from the same product are updated. The store's own products only
      // get the size conversion they're listed for, and nothing else.
      const ours = existing.copiedFrom === copiedFrom(sourceStore, product.id);
      if (ours || sizeValues) {
        const update = buildCopyUpdate(
          product,
          await readCopy(target, existing.id),
          ours ? { ...options, sizeValues, sizeChart } : { sizeValues, sizeChart },
        );
        update.own = !ours;
        if (ours || update.options.length > 0 || update.description) updates.push(update);
      }
    }
    products.push(copy);
  }
  if (problems.length) fail(`Nothing was planned:\n${problems.join('\n')}`);

  const plan = {
    format: 1,
    createdAt: new Date().toISOString(),
    source: { store: args.from, domain: source?.domain ?? null, name: sourceShop.name, currency: sourceShop.currencyCode },
    target: { store: args.to, domain: target.domain, name: targetShop.name, currency: targetShop.currencyCode },
    fx: { from: sourceShop.currencyCode, to: targetShop.currencyCode, ...fx },
    options: { vendor: args.vendor ?? null, ...options },
    publications,
    products,
    updates,
    ...(skipped.length ? { skipped } : {}),
  };
  plan.approvalCode = approvalCode(plan);

  const folder = path.join(ROOT, 'stores', args.to, 'product-copy', `${plan.createdAt.slice(0, 10)}-${plan.approvalCode}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'plan.json'), JSON.stringify(plan, null, 2));
  fs.writeFileSync(path.join(folder, 'plan.md'), planMarkdown(plan));
  fs.writeFileSync(path.join(folder, 'photo-report.html'), photoReportHtml(plan));
  console.log(planMarkdown(plan));
  const flagged = products.filter((p) => !p.existing || updates.some((u) => u.handle === p.handle))
    .reduce((sum, p) => sum + p.photoIssues.length, 0);
  console.log(`\nPlan saved to ${path.relative(ROOT, folder)}/plan.json`);
  console.log(`Photos to replace later: ${flagged}, listed in ${path.relative(ROOT, folder)}/photo-report.html`);
  console.log(`Approval code: ${plan.approvalCode}`);
}

function range(values) {
  const unique = [...new Set(values.filter(Boolean).map(Number))].sort((a, b) => a - b);
  if (unique.length === 0) return '–';
  return unique.length === 1 ? unique[0].toFixed(2) : `${unique[0].toFixed(2)}–${unique.at(-1).toFixed(2)}`;
}

function cell(text) {
  return String(text).replace(/\|/g, '\\|');
}

function updateMarkdown(plan) {
  if (!plan.updates?.length) return [];
  const rows = plan.updates.map((u) => {
    const changed = u.variants.filter((v) => v.change.compareAtPrice);
    const policy = u.variants.filter((v) => v.change.inventoryPolicy).length;
    const renames = u.options.flatMap((o) => [
      ...(o.before !== o.after ? [`${o.before} → ${o.after}`] : []),
      ...(o.values?.length ? [`${o.after} values: ${o.values.map((v) => `${v.before} → ${v.after}`).join(', ')}`] : []),
    ]).join('; ') || '–';
    const extra = [
      ...(u.description ? ['Size chart in the description → US.'] : []),
      ...(u.own ? ['**BLANK19\'s own product (live): only its sizes change. Sales channels stay as they are.**'] : []),
      ...u.warnings,
    ];
    return `| ${cell(u.title)} | ${range(u.variants.map((v) => v.before.price))} | `
      + `${range(changed.map((v) => v.before.compareAtPrice))} | **${range(changed.map((v) => v.change.compareAtPrice))}** | `
      + `${policy ? `${policy} → continue selling` : '–'} | ${cell(renames)} | ${cell(extra.join(' ') || '–')} |`;
  });
  return [
    `## Update ${plan.updates.length} products already in ${plan.target.name}`,
    '',
    'Earlier copies keep their prices. Compare-at prices keep the source\'s discount at the current price.',
    plan.publications?.length ? `Earlier copies are also made available on ${plan.publications.map((p) => p.name).join(', ')}.` : '',
    '',
    '| Product | Price | Was before | Was after | Out of stock | Options | Notes |',
    '|---|---:|---:|---:|---|---|---|',
    ...rows,
    '',
  ];
}

function planMarkdown(plan) {
  const { fx, source, target } = plan;
  const updated = new Set((plan.updates ?? []).map((u) => u.handle));
  const rows = plan.products.map((p, i) => {
    const notes = [...p.warnings];
    if (p.existing) {
      notes.unshift(updated.has(p.handle)
        ? (plan.updates.find((u) => u.handle === p.handle).own
          ? `**Not copied: ${target.name} already has it. Its sizes are converted below.**`
          : '**Already copied: updated below.**')
        : `**Skipped: ${target.name} already has this web address.**`);
    }
    const title = p.sourceUrl ? `[${cell(p.title)}](${p.sourceUrl})` : cell(p.title);
    return `| ${i + 1} | ${title} | ${cell(p.input.vendor)} | ${p.input.variants.length} | ${p.input.files.length} | `
      + `${range(p.priceRows.map((r) => r.price))} | ${range(p.priceRows.map((r) => r.compareAtPrice))} | `
      + `**${range(p.priceRows.map((r) => r.newPrice))}** | ${range(p.priceRows.map((r) => r.newCompareAtPrice))} | ${cell(notes.join(' ') || '–')} |`;
  });
  return [
    `# Copy ${plan.products.length} products from ${source.name} to ${target.name}`,
    '',
    fx.kept
      ? `Prices: ${fx.source}.`
      : `Rate: 1 ${fx.from} = ${fx.rate} ${fx.to} (${fx.date}, ${fx.source}). Prices are rounded to the nearest .95.`,
    plan.publications?.length
      ? `All copies are Drafts, made available on ${plan.publications.map((p) => p.name).join(', ')}. Shoppers can't see them until they're set to Active. Approval code: \`${plan.approvalCode}\``
      : `All copies are Drafts and aren't added to any sales channel. Approval code: \`${plan.approvalCode}\``,
    plan.options.continueSelling ? 'Every variant keeps selling when out of stock.' : '',
    '',
    `| # | Product | Vendor | Variants | Photos | Price (${fx.from ?? 'source'}) | Was (${fx.from ?? 'source'}) | Price (${fx.to}) | Was (${fx.to}) | Notes |`,
    '|---|---|---|---:|---:|---:|---:|---:|---:|---|',
    ...rows,
    '',
    ...(plan.skipped?.length
      ? ['## Not copied', '', ...plan.skipped.map((s) => `- ${s.link}: ${s.reason}`), '']
      : []),
    ...updateMarkdown(plan),
  ].join('\n');
}

async function applyPlan() {
  if (!args.plan || !args.approve) fail('apply needs --plan and --approve.');
  const planFile = path.resolve(args.plan);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const code = approvalCode(plan);
  if (code !== plan.approvalCode || code !== args.approve) {
    fail('This plan has changed or the approval code doesn\'t match it. Make a new plan and approve that one.');
  }

  const target = await connect(plan.target.store);
  const shop = await readShop(target);
  if (target.domain !== plan.target.domain || shop.currencyCode !== plan.target.currency) {
    fail('The target store or its currency has changed since the plan was made. Make a new plan.');
  }

  const resultsFile = path.join(path.dirname(planFile), 'results.json');
  const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
  const save = (handle, value) => {
    results[handle] = { ...value, at: new Date().toISOString() };
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  };

  for (const product of plan.products) {
    const { handle, input } = product;
    const previous = results[handle];
    const targetHandle = input.handle;
    if (previous?.status === 'created') {
      if (!previous.published) await publish(handle, previous.productId);
      continue;
    }

    const existing = await findTargetProduct(target, targetHandle);
    if (existing) {
      const sentByThisPlan = ['sending', 'unknown'].includes(previous?.status);
      const ours = existing.copiedFrom === copiedFrom(product.sourceStore ?? plan.source.store, product.sourceId);
      if (ours && sentByThisPlan) {
        await check(product, existing.id);
      } else if (ours) {
        save(handle, { status: 'earlier copy', reason: 'Copied before. Its changes are listed with the updates.' });
      } else {
        save(handle, { status: 'skipped', reason: `${plan.target.name} already has a product with this web address.` });
      }
      continue;
    }
    if (['sending', 'unknown'].includes(previous?.status) && Date.now() - Date.parse(previous.at) < RETRY_WAIT_MS) {
      fail(`Shopify didn't confirm ${handle} last time. Wait two minutes and run this again; it'll check first.`);
    }

    save(handle, { status: 'sending' });
    try {
      const created = await createProduct(target, input);
      await check(product, created.id);
    } catch (error) {
      if (error instanceof UnknownResultError) {
        save(handle, { status: 'unknown', error: error.message });
        fail(`${handle}: ${error.message}\nStopped. Wait two minutes, then run this again; it'll check before sending anything.`);
      }
      save(handle, { status: 'failed', error: error.message });
    }
  }

  for (const update of plan.updates ?? []) {
    const key = `update:${update.handle}`;
    if (results[key]?.status === 'updated') {
      if (!update.own && !results[key].published) await publish(key, update.productId);
      continue;
    }
    const now = await readCopy(target, update.productId);
    // Values set by an earlier, unconfirmed run count as done. Anything else means someone changed it.
    const done = compareUpdated(update, now, 'after').length === 0;
    const changed = compareUpdated(update, now, 'before');
    if (!done && changed.length > 0 && results[key]?.status !== 'sending') {
      save(key, { status: 'skipped', reason: `It changed after the plan was made: ${changed.slice(0, 3).join(' ')}` });
      continue;
    }
    if (!done) {
      save(key, { status: 'sending' });
      try {
        await updateCopy(target, update);
      } catch (error) {
        save(key, { status: error instanceof UnknownResultError ? 'sending' : 'failed', error: error.message });
        continue;
      }
    }
    const differences = compareUpdated(update, await readCopy(target, update.productId), 'after');
    save(key, { status: 'updated', productId: update.productId, adminUrl: adminUrl(target.domain, update.productId), differences });
    // The store's own products keep their sales channels.
    if (!update.own) await publish(key, update.productId);
  }

  async function check(product, id) {
    const created = await readCreated(target, id);
    const differences = compareCreated(product.input, created);
    save(product.handle, { status: 'created', productId: id, adminUrl: adminUrl(target.domain, id), differences });
    await publish(product.handle, id);
  }

  /** Publishing sets a value, so it's safe to send again. The result is read back to check it. */
  async function publish(key, id) {
    const publications = plan.publications ?? [];
    if (publications.length === 0) return;
    try {
      await publishProduct(target, id, publications);
    } catch (error) {
      save(key, { ...results[key], published: false, publishError: error.message });
      return;
    }
    const missing = await missingPublications(target, id, publications);
    save(key, {
      ...results[key],
      published: missing.length === 0,
      ...(missing.length ? { publishError: `Not on ${missing.join(', ')}.` } : { publishError: undefined }),
    });
  }

  fs.writeFileSync(path.join(path.dirname(planFile), 'photo-report.html'), photoReportHtml(plan, results));

  console.log('| Product | Result | Notes |\n|---|---|---|');
  for (const product of plan.products) {
    const result = results[product.handle];
    const notes = result?.status === 'created'
      ? [result.adminUrl, ...result.differences, result.publishError ?? ''].join(' ')
      : result?.reason ?? result?.error ?? '';
    console.log(`| ${cell(product.title)} | ${result?.status ?? 'not sent'} | ${cell(notes)} |`);
  }
  for (const update of plan.updates ?? []) {
    const result = results[`update:${update.handle}`];
    const notes = result?.status === 'updated'
      ? [result.adminUrl, ...result.differences, result.publishError ?? ''].join(' ')
      : result?.reason ?? result?.error ?? '';
    console.log(`| ${cell(update.title)} (update) | ${result?.status ?? 'not sent'} | ${cell(notes)} |`);
  }
}
