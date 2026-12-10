// Turns the choices from a copy's photo-review.html into a remake folder for remake-photos.js.
// Reads the target store (never writes), so each item carries the copy's photo ID for the swap.
//
//   node scripts/plan-photo-remakes.js --store blank19 --plan <copy folder>/plan.json \
//     --backgrounds <copy folder>/backgrounds.json --visual <copy folder>/visual-review.json \
//     --choices choices.txt [--notes notes.json] [--out stores/blank19/photo-replacements/<folder>]
//
// --before-copy plans remakes of a copy plan's source photos before the copies exist, so the
// store isn't read and --store only names the folder. Items carry the source photo and its
// position; the copy's photo IDs are added after the copy is made, before any swap.
//
// choices.txt is the text the review page copies ("remake: 1-1, 1-2 ..." and "remove: ...").
// notes.json gives extra instructions by photo ID ({ "4-1": "Centre the product." }) and can add
// photos that weren't chosen, with problems, productOnly, several and reference images:
// { "11-2": { "note": "...", "references": [{ "url", "description" }] } }.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { connect } from '../lib/product-copy/shopify.js';
import { reviewItems } from '../lib/product-copy/photo-review.js';
import { remakeFixes } from '../lib/photo-replace/remake-prompt.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { values: args } = parseArgs({
  options: {
    store: { type: 'string' }, plan: { type: 'string' }, backgrounds: { type: 'string' }, visual: { type: 'string' },
    choices: { type: 'string' }, notes: { type: 'string' }, out: { type: 'string' },
    'before-copy': { type: 'boolean', default: false },
  },
});
const fail = (message) => { console.error(message); process.exit(1); };
if (!args.store || !args.plan || !args.backgrounds || !args.visual || !args.choices) fail('Needs --store, --plan, --backgrounds, --visual and --choices.');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const choiceText = fs.readFileSync(args.choices, 'utf8');
const listed = (word) => (choiceText.match(new RegExp(`^${word}:\\s*(.*)$`, 'm'))?.[1] ?? '').split(/[\s,]+/).filter((id) => /^\d+-\d+$/.test(id));
const notes = args.notes ? read(args.notes) : {};
const remake = [...new Set([...listed('remake'), ...Object.keys(notes)])];
const remove = listed('remove');
if (remake.some((id) => remove.includes(id))) fail('A photo is both remade and removed.');

const copyPlanFile = path.resolve(args.plan);
const copyPlan = read(copyPlanFile);
const beforeCopy = args['before-copy'];
const resultsFile = path.join(path.dirname(copyPlanFile), 'results.json');
const copyResults = fs.existsSync(resultsFile) ? read(resultsFile) : {};
if (!beforeCopy && !fs.existsSync(resultsFile)) fail('The copy plan has no results yet. Use --before-copy to remake its source photos first.');
// Before the copy, a photo's variant links are the copy plan's own.
const plannedLinks = new Map(copyPlan.products.map((p) => [p.handle, p.input.variants
  .filter((v) => v.file).reduce((m, v) => m.set(v.file.originalSource, (m.get(v.file.originalSource) ?? 0) + 1), new Map())]));
const products = copyPlan.products.filter((p) => !p.existing).map((p) => ({
  handle: p.handle, title: p.title, files: p.input.files.map((f) => f.originalSource), issues: p.photoIssues ?? [],
  productId: copyResults[p.handle]?.productId,
}));
const backgrounds = read(args.backgrounds);
const visual = read(args.visual);
const review = reviewItems(products, backgrounds, visual);
const measured = new Map(backgrounds.map((b) => [`${b.handle}#${b.position}`, b]));
const seen = new Map(visual.map((v) => [`${v.handle}#${v.position}`, v]));

const target = beforeCopy ? null : await connect(args.store);
const media = new Map();
async function productMedia(productId, product) {
  if (beforeCopy) {
    const files = copyPlan.products.find((p) => p.handle === product.handle).input.files;
    return {
      title: product.title,
      images: files.map((f) => ({ id: null, image: { url: f.originalSource, width: null, height: null } })),
      links: new Map(files.map((f) => [f.originalSource, plannedLinks.get(product.handle).get(f.originalSource) ?? 0])),
      byUrl: true,
    };
  }
  if (!media.has(productId)) {
    const data = await target.graphql(`query($id: ID!) { product(id: $id) { title media(first: 250) { nodes { id mediaContentType ... on MediaImage { image { url width height } } } }
      variants(first: 250) { nodes { media(first: 1) { nodes { id } } } } } }`, { id: productId });
    if (data.errors?.length) throw new Error(data.errors.map((e) => e.message).join(' '));
    const p = data.data.product;
    const links = new Map();
    for (const v of p.variants.nodes) for (const m of v.media.nodes) links.set(m.id, (links.get(m.id) ?? 0) + 1);
    media.set(productId, { title: p.title, images: p.media.nodes.filter((m) => m.mediaContentType === 'IMAGE'), links });
  }
  return media.get(productId);
}

const folder = path.resolve(args.out ?? path.join(ROOT, 'stores', args.store, 'photo-replacements', `${new Date().toISOString().slice(0, 10)}-review`));
fs.mkdirSync(path.join(folder, 'before'), { recursive: true });
fs.mkdirSync(path.join(folder, 'after'), { recursive: true });
fs.mkdirSync(path.join(folder, 'references'), { recursive: true });

const findPhoto = (id) => {
  const [p, ph] = id.split('-').map(Number);
  const product = review[p - 1];
  const photo = product?.photos[ph - 1];
  if (!photo) fail(`There's no photo ${id}.`);
  return { product, photo };
};
const SEVERAL = /two|side by side|stacked|front and back|piled|three/i;

const items = [];
for (const [index, id] of remake.entries()) {
  const { product, photo } = findPhoto(id);
  if (!product.productId && !beforeCopy) fail(`${product.title} wasn't copied, so photo ${id} has nowhere to go.`);
  const { title, images, links, byUrl } = await productMedia(product.productId, product);
  const image = images[photo.position - 1];
  if (!image) fail(`${title} has no photo ${photo.position} in ${args.store}.`);
  const m = measured.get(`${product.handle}#${photo.position}`);
  const v = seen.get(`${product.handle}#${photo.position}`) ?? {};
  const note = notes[id];
  const extra = typeof note === 'string' ? { note } : note ?? {};
  // A product that touches the edge makes the border uneven, so the background check reads the
  // photo as a scene. Claude's "touches the edges" note marks those as product-only photos.
  const touching = /^The [\w-]+ (touches|nearly touches) the edges/.test(v.zoom ?? '');
  // A lifestyle photo (someone wearing the product) is never product-only, so it keeps its background.
  const productOnly = extra.productOnly ?? (v.kind !== 'worn' && (Boolean(m?.box) || touching || /^Products? (only|laid|hung|on)/i.test(v.background ?? '')));
  const several = extra.several ?? SEVERAL.test(`${v.zoom ?? ''} ${v.collage ?? ''}`);
  const problems = [...photo.problems, ...(extra.problems ?? [])];
  // The border of an edge-touching photo mixes product and background, so its colour can't be
  // measured; such a product-only photo gets the light grey background unless it was measured as light grey.
  if (productOnly && !photo.detail && m?.verdict === 'scene' && !problems.some((p) => p.type === 'background')) {
    problems.push({ type: 'background', message: "The background around the product isn't plain light grey." });
  }
  const fixes = remakeFixes({ problems, productOnly, detail: photo.detail, several, note: extra.note });
  const references = [];
  for (const [r, ref] of (extra.references ?? []).entries()) {
    const url = new URL(ref.url);
    if (url.hostname !== 'cdn.shopify.com') fail(`Reference for ${id} must be a Shopify image.`);
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) fail(`Couldn't download the reference for ${id}.`);
    const file = path.join('references', `${id}-${r + 1}.jpg`);
    fs.writeFileSync(path.join(folder, file), Buffer.from(await response.arrayBuffer()));
    references.push({ file, description: ref.description });
  }
  items.push({
    n: index + 1,
    id,
    productId: product.productId ?? null,
    handle: product.handle,
    title,
    position: photo.position,
    of: images.length,
    mediaId: image.id,
    url: image.image.url,
    width: image.image.width,
    height: image.image.height,
    variantLinks: links.get(byUrl ? image.image.url : image.id) ?? 0,
    problems,
    face: false,
    body: false,
    overlay: null,
    collage: problems.some((p) => p.type === 'collage'),
    ...fixes,
    ...(references.length ? { references } : {}),
  });
}

const removals = [];
for (const id of remove) {
  const { product, photo } = findPhoto(id);
  const { images, links, byUrl } = await productMedia(product.productId, product);
  const image = images[photo.position - 1];
  removals.push({ id, productId: product.productId ?? null, title: product.title, position: photo.position, mediaId: image.id, url: image.image.url, variantLinks: links.get(byUrl ? image.image.url : image.id) ?? 0 });
}
fs.writeFileSync(path.join(folder, 'items.json'), JSON.stringify(items, null, 2));
fs.writeFileSync(path.join(folder, 'removals.json'), JSON.stringify(removals, null, 2));
const count = (key) => items.filter((i) => i[key]).length;
console.log(`${folder}: ${items.length} photos to remake (${count('newBackground')} new background, ${count('reframe')} reframed, ${count('lowRes')} low resolution), ${removals.length} to remove.`);
console.log(`Linked to variants: ${items.filter((i) => i.variantLinks).length} remakes, ${removals.filter((r) => r.variantLinks).length} removals.`);
