import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approvalCode, buildCopyUpdate, buildProductCopy, checkSizeValues, compareCreated, compareUpdated, convertPrice, optionNameMap,
  productHandle, proportionalCompareAt,
} from '../lib/product-copy/plan.js';
import { photoIssues } from '../lib/product-copy/photo-checks.js';
import { convertSizeChart } from '../lib/product-copy/size-chart.js';
import { escapeHtml, photoReportHtml } from '../lib/product-copy/photo-report.js';
import {
  createProduct, missingPublications, publishProduct, UnknownResultError,
} from '../lib/product-copy/shopify.js';

const OPTIONS = { rate: 1.27, sourceStore: 'thedrenn' };

function sourceProduct(overrides = {}) {
  return {
    id: 'gid://shopify/Product/1',
    handle: 'monkey-hoodie',
    title: 'Monkey Hoodie',
    descriptionHtml: '<p>Washed fleece.</p>',
    vendor: 'THE DRENN',
    productType: 'Hoodie',
    tags: ['hoodies'],
    templateSuffix: null,
    category: { id: 'gid://shopify/TaxonomyCategory/aa-1-13-13', fullName: 'Hoodies' },
    seo: { title: null, description: null },
    options: [
      { name: 'Colour', position: 1, values: ['Navy', 'Grey', 'Black'] },
      { name: 'Size', position: 2, values: ['S', 'M'] },
    ],
    media: [
      { id: 'gid://shopify/MediaImage/10', mediaContentType: 'IMAGE', alt: 'Navy front', image: { url: 'https://cdn.shopify.com/navy.jpg' } },
      { id: 'gid://shopify/MediaImage/11', mediaContentType: 'IMAGE', alt: null, image: { url: 'https://cdn.shopify.com/grey.jpg' } },
      { id: 'gid://shopify/Video/12', mediaContentType: 'VIDEO', alt: null },
    ],
    mediaHasMore: false,
    variantsCount: 3,
    variants: [
      variant('Navy', 'S', 'gid://shopify/MediaImage/10'),
      variant('Navy', 'M', 'gid://shopify/MediaImage/10'),
      variant('Grey', 'S', 'gid://shopify/MediaImage/11'),
    ],
    metafieldKeys: ['shopify.color-pattern', 'shopify.fabric'],
    ...overrides,
  };
}

function variant(colour, size, mediaId) {
  return {
    title: `${colour} / ${size}`,
    price: '54.95',
    compareAtPrice: '74.95',
    sku: `SKU-${colour}-${size}`,
    barcode: null,
    taxable: true,
    inventoryPolicy: 'CONTINUE',
    selectedOptions: [{ name: 'Colour', value: colour }, { name: 'Size', value: size }],
    media: mediaId ? [{ id: mediaId }] : [],
    inventoryItem: { tracked: true, requiresShipping: true, measurement: { weight: { value: 0, unit: 'POUNDS' } } },
  };
}

test('reads handles from product links on any domain and from bare handles', () => {
  assert.equal(productHandle('https://thedrenn.co.uk/products/men-s-3d-print-sweater'), 'men-s-3d-print-sweater');
  assert.equal(productHandle('https://thedrenn.com/en-us/products/Cap?variant=1#top'), 'cap');
  assert.equal(productHandle('https://thedrenn.com/products/cap.js'), 'cap');
  assert.equal(productHandle(' skeleton-knit '), 'skeleton-knit');
  assert.throws(() => productHandle('https://thedrenn.co.uk/collections/hoodies'), /Not a product link/);
  assert.throws(() => productHandle('bad handle!'), /Not a valid product handle/);
});

test('converts prices and rounds them to the nearest .95', () => {
  assert.equal(convertPrice('54.95', 1.27), '69.95'); // 69.79
  assert.equal(convertPrice('32.95', 1.27), '41.95'); // 41.85
  assert.equal(convertPrice('43.95', 1.33), '57.95'); // 58.45 rounds down to 58
  assert.equal(convertPrice('0.50', 1.27), '0.95');
  assert.throws(() => convertPrice('0', 1.27), /Can't convert/);
  assert.throws(() => convertPrice('abc', 1.27), /Can't convert/);
  assert.throws(() => convertPrice('10', 0), /exchange rate/);
});

test('builds an unpublished Draft with converted prices and the same variants', () => {
  const { input, priceRows } = buildProductCopy(sourceProduct(), OPTIONS);
  assert.equal(input.status, 'DRAFT');
  assert.equal(input.handle, 'monkey-hoodie');
  assert.equal(input.vendor, 'THE DRENN');
  assert.equal(input.category, 'gid://shopify/TaxonomyCategory/aa-1-13-13');
  assert.equal(input.seo, undefined);
  assert.equal(input.collections, undefined);
  assert.equal(input.variants.length, 3);
  assert.deepEqual(input.variants.map((v) => v.price), ['69.95', '69.95', '69.95']);
  assert.equal(input.variants[0].sku, 'SKU-Navy-S');
  assert.equal(input.variants[0].inventoryPolicy, 'CONTINUE');
  assert.deepEqual(input.variants[0].inventoryItem, { tracked: true, requiresShipping: true });
  assert.deepEqual(input.metafields, [{
    namespace: 'norvello', key: 'copied_from', type: 'single_line_text_field', value: 'thedrenn:gid://shopify/Product/1',
  }]);
  assert.deepEqual(priceRows[0], {
    variant: 'Navy / S', price: '54.95', compareAtPrice: '74.95', newPrice: '69.95', newCompareAtPrice: null,
  });
});

test('copies photos in order, links each variant to its own photo and skips videos', () => {
  const { input, warnings } = buildProductCopy(sourceProduct(), OPTIONS);
  assert.deepEqual(input.files.map((f) => f.originalSource), ['https://cdn.shopify.com/navy.jpg', 'https://cdn.shopify.com/grey.jpg']);
  assert.equal(input.files[1].alt, '');
  assert.equal(input.variants[0].file, input.files[0]);
  assert.equal(input.variants[2].file, input.files[1]);
  assert.ok(warnings.some((w) => w.includes('video')));
});

test('only keeps option values that a variant uses', () => {
  const { input, warnings } = buildProductCopy(sourceProduct(), OPTIONS);
  assert.deepEqual(input.productOptions[0], { name: 'Colour', position: 1, values: [{ name: 'Navy' }, { name: 'Grey' }] });
  assert.ok(warnings.some((w) => w.startsWith('Colour: 1 value')));
});

test('leaves out compare-at prices unless asked, and only keeps ones above the price', () => {
  const dropped = buildProductCopy(sourceProduct(), OPTIONS);
  assert.ok(dropped.input.variants.every((v) => v.compareAtPrice === undefined));
  assert.ok(dropped.warnings.some((w) => w.includes('Compare-at')));

  const kept = buildProductCopy(sourceProduct(), { ...OPTIONS, keepCompareAt: true });
  assert.equal(kept.input.variants[0].compareAtPrice, '94.95'); // Keeps the discount: 69.95 × 74.95 ÷ 54.95 = 95.41

  const lower = sourceProduct({ variants: [{ ...variant('Navy', 'S'), compareAtPrice: '40.00' }] });
  assert.equal(buildProductCopy(lower, { ...OPTIONS, keepCompareAt: true }).input.variants[0].compareAtPrice, undefined);
});

test('uses a new vendor when given and warns about details it can\'t copy', () => {
  const { input, warnings } = buildProductCopy(sourceProduct({ templateSuffix: 'hoodie' }), { ...OPTIONS, vendor: 'BLANK19' });
  assert.equal(input.vendor, 'BLANK19');
  assert.equal(input.templateSuffix, undefined);
  assert.ok(warnings.some((w) => w.includes('"hoodie" product template')));
  assert.ok(warnings.some((w) => w.includes('color-pattern, fabric')));
});

test('refuses products with more variants than were read, or no source store', () => {
  assert.throws(() => buildProductCopy(sourceProduct({ variantsCount: 101 }), OPTIONS), /101 variants/);
  assert.throws(() => buildProductCopy(sourceProduct(), { rate: 1.27 }), /sourceStore/);
});

test('the approval code changes when anything that would be created changes', () => {
  const plan = { target: { domain: 'b.myshopify.com', currency: 'USD' }, products: [buildProductCopy(sourceProduct(), OPTIONS)] };
  const code = approvalCode(plan);
  assert.match(code, /^[0-9a-f]{12}$/);
  assert.equal(approvalCode(structuredClone(plan)), code);
  const changed = structuredClone(plan);
  changed.products[0].input.variants[0].price = '70.95';
  assert.notEqual(approvalCode(changed), code);
  const otherStore = { ...structuredClone(plan), target: { domain: 'c.myshopify.com', currency: 'USD' } };
  assert.notEqual(approvalCode(otherStore), code);
});

test('compares the created product with the approved one', () => {
  const { input } = buildProductCopy(sourceProduct(), OPTIONS);
  const created = {
    handle: 'monkey-hoodie', title: 'Monkey Hoodie', status: 'DRAFT', vendor: 'THE DRENN', mediaCount: 2,
    variants: input.variants.map((v) => ({
      price: v.price, compareAtPrice: null, selectedOptions: v.optionValues.map(({ optionName, name }) => ({ name: optionName, value: name })),
    })),
  };
  assert.deepEqual(compareCreated(input, created), []);

  const wrong = structuredClone(created);
  wrong.status = 'ACTIVE';
  wrong.handle = 'monkey-hoodie-1';
  wrong.mediaCount = 1;
  wrong.variants[0].price = '1.00';
  wrong.variants.pop();
  const differences = compareCreated(input, wrong);
  assert.equal(differences.length, 6);
  assert.ok(differences.some((d) => d.includes('Grey / S is missing')));
});

test('create says when Shopify rejected the product, and when the result is unknown', async () => {
  const session = (reply) => ({ store: 'blank19', graphql: async () => reply() });
  await assert.rejects(
    createProduct(session(() => ({ data: { productSet: { product: null, userErrors: [{ message: 'Handle taken' }] } } })), {}),
    (error) => error.rejected === true && /Handle taken/.test(error.message),
  );
  await assert.rejects(createProduct(session(() => { throw new Error('socket hang up'); }), {}), UnknownResultError);
  await assert.rejects(createProduct(session(() => ({ errors: [{ message: 'Internal error' }] })), {}), UnknownResultError);
  await assert.rejects(createProduct(session(() => ({ data: { productSet: null } })), {}), UnknownResultError);
  const product = await createProduct(session(() => ({ data: { productSet: { product: { id: 'p1', handle: 'h' }, userErrors: [] } } })), {});
  assert.deepEqual(product, { id: 'p1', handle: 'h' });
});

test('compare-at prices keep the source discount at the new price', () => {
  assert.equal(proportionalCompareAt('45.95', '34.99', '69.99'), '91.95');
  assert.equal(proportionalCompareAt('71.95', '54.95', '74.95'), '97.95');
  assert.equal(proportionalCompareAt('45.95', '34.99', '34.99'), null);
  // A tiny discount still ends above the price.
  assert.equal(proportionalCompareAt('45.95', '35.00', '35.10'), '46.95');

  const { input } = buildProductCopy(sourceProduct(), { ...OPTIONS, keepCompareAt: true });
  assert.deepEqual(input.variants.map((v) => [v.price, v.compareAtPrice]), [
    ['69.95', '94.95'], ['69.95', '94.95'], ['69.95', '94.95'],
  ]);
});

test('can keep every variant in stock at the source selling when out of stock', () => {
  const variants = sourceProduct().variants.map((v) => ({ ...v, inventoryPolicy: 'DENY', inventoryQuantity: 5 }));
  const plain = buildProductCopy(sourceProduct({ variants }), OPTIONS).input.variants;
  const selling = buildProductCopy(sourceProduct({ variants }), { ...OPTIONS, continueSelling: true }).input.variants;
  assert.deepEqual(plain.map((v) => v.inventoryPolicy), ['DENY', 'DENY', 'DENY']);
  assert.deepEqual(selling.map((v) => v.inventoryPolicy), ['CONTINUE', 'CONTINUE', 'CONTINUE']);
});

test('renames colour and size options to the target store\'s names', () => {
  const names = { colour: 'Color', size: 'Size' };
  const { input, warnings } = buildProductCopy(sourceProduct(), { ...OPTIONS, optionNames: names });
  assert.deepEqual(input.productOptions.map((o) => o.name), ['Color', 'Size']);
  assert.deepEqual(input.variants[0].optionValues, [{ optionName: 'Color', name: 'Navy' }, { optionName: 'Size', name: 'S' }]);
  assert.ok(warnings.includes('Renamed Colour → Color.'));

  const map = (list) => [...optionNameMap(list.map((name) => ({ name })), names).values()];
  assert.deepEqual(map(['Multicolour', 'Shoe size']), ['Color', 'Size']);
  assert.deepEqual(map(['size', 'Material']), ['Size', 'Material']);
  // Two options can't end up with the same name.
  assert.deepEqual(map(['Colour', 'Color']), ['Colour', 'Color']);
  assert.deepEqual(map(['Colour']), ['Colour'].map(() => 'Color'));
  assert.deepEqual([...optionNameMap([{ name: 'Colour' }]).values()], ['Colour']);
});

test('warns about UK and EU shoe sizes, which aren\'t converted', () => {
  const product = sourceProduct({
    options: [{ name: 'Shoe size', position: 1, values: ['UK 6', 'UK 7'] }],
    variants: ['UK 6', 'UK 7'].map((size) => ({ ...variant('Navy', 'S', null), selectedOptions: [{ name: 'Shoe size', value: size }] })),
  });
  const { warnings } = buildProductCopy(product, OPTIONS);
  assert.ok(warnings.includes('Shoe size uses UK sizes (UK 6…). They aren\'t converted.'));
});

test('plans compare-at, stock and option changes for an earlier copy, without changing prices', () => {
  const target = {
    id: 'gid://shopify/Product/9',
    handle: 'monkey-hoodie',
    title: 'Monkey Hoodie',
    options: [{ id: 'gid://shopify/ProductOption/1', name: 'Colour' }, { id: 'gid://shopify/ProductOption/2', name: 'Size' }],
    variants: [
      { id: 'v1', title: 'Navy / S', price: '71.95', compareAtPrice: null, inventoryPolicy: 'DENY', selectedOptions: [{ name: 'Colour', value: 'Navy' }, { name: 'Size', value: 'S' }] },
      { id: 'v2', title: 'Pink / S', price: '71.95', compareAtPrice: null, inventoryPolicy: 'CONTINUE', selectedOptions: [{ name: 'Colour', value: 'Pink' }, { name: 'Size', value: 'S' }] },
    ],
  };
  const options = { keepCompareAt: true, continueSelling: true, optionNames: { colour: 'Color', size: 'Size' } };
  const update = buildCopyUpdate(sourceProduct(), target, options);
  assert.deepEqual(update.options, [{ id: 'gid://shopify/ProductOption/1', before: 'Colour', after: 'Color', values: [] }]);
  assert.deepEqual(update.variants.map((v) => [v.id, v.change]), [['v1', { compareAtPrice: '97.95', inventoryPolicy: 'CONTINUE' }]]);
  assert.deepEqual(update.warnings, ["Pink / S isn't in the source product, so it isn't changed."]);

  assert.deepEqual(compareUpdated(update, target, 'before'), []);
  assert.equal(compareUpdated(update, target, 'after').length, 3);
  const done = {
    ...target,
    options: [{ ...target.options[0], name: 'Color' }, target.options[1]],
    variants: [{ ...target.variants[0], compareAtPrice: '97.95', inventoryPolicy: 'CONTINUE' }, target.variants[1]],
  };
  assert.deepEqual(compareUpdated(update, done, 'after'), []);
  const repriced = { ...target, variants: [{ ...target.variants[0], price: '60.00' }, target.variants[1]] };
  assert.deepEqual(compareUpdated(update, repriced, 'before'), ['Navy / S: price is 60.00, not 71.95.']);
});

test('the approval code covers planned updates', () => {
  const plan = { target: { store: 'blank19' }, products: [] };
  const withUpdate = { ...plan, updates: [{ handle: 'a', variants: [{ id: 'v1', change: { compareAtPrice: '9.95' } }] }] };
  assert.equal(approvalCode({ ...plan, updates: [] }), approvalCode(plan));
  assert.notEqual(approvalCode(withUpdate), approvalCode(plan));
});

test('lists low resolution, oddly shaped and repeated photos', () => {
  const image = (id, url, width, height) => ({ id, mediaContentType: 'IMAGE', alt: null, image: { url, width, height } });
  const product = sourceProduct({
    media: [
      image('m1', 'https://cdn.shopify.com/a.jpg?v=1', 1200, 1600),
      image('m2', 'https://cdn.shopify.com/b.jpg?v=1', 600, 800),
      { id: 'v', mediaContentType: 'VIDEO', alt: null },
      image('m3', 'https://cdn.shopify.com/c.jpg?v=1', 3000, 1000),
      image('m4', 'https://cdn.shopify.com/a.jpg?v=2', 1200, 1600),
      image('m5', 'https://cdn.shopify.com/d.jpg', null, null),
    ],
  });
  assert.deepEqual(photoIssues(product).map((i) => [i.position, i.problems]), [
    [2, ['Low resolution: 600 × 800px.']],
    [3, ['Unusual shape (3000 × 1000px). It may be a banner or a collage.']],
    [4, ['The same file as photo 1.']],
    [5, ["Shopify doesn't know its size."]],
  ]);
});

test('the photo report escapes store text and only shows Shopify images', () => {
  const plan = {
    source: { name: 'THE DRENN' },
    target: { name: 'BLANK19', domain: 'blank19-x.myshopify.com' },
    products: [
      { handle: 'a', title: '<script>x()</script>', input: { files: [{}, {}] }, photoIssues: [
        { position: 1, url: 'https://cdn.shopify.com/a.jpg', problems: ['Low resolution: 600 × 800px.'] },
        { position: 2, url: 'https://evil.example.com/b.jpg', problems: ['<b>odd</b>'] },
      ] },
      { handle: 'b', title: 'Theirs', existing: { id: 'x' }, input: { files: [{}] }, photoIssues: [{ position: 1, url: 'https://cdn.shopify.com/z.jpg', problems: ['x'] }] },
    ],
    updates: [],
  };
  const html = photoReportHtml(plan, { a: { adminUrl: 'https://admin.shopify.com/store/blank19-x/products/1' } });
  assert.ok(html.includes('&lt;script&gt;x()&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('evil.example.com'));
  assert.ok(html.includes('&lt;b&gt;odd&lt;/b&gt;'));
  assert.ok(html.includes('2 photos on 1 product copied'));
  assert.ok(!html.includes('Theirs'));
  assert.ok(html.includes('https://admin.shopify.com/store/blank19-x/products/1'));
  assert.equal(escapeHtml(`"'&`), '&quot;&#39;&amp;');
});

function shoe(sizes) {
  return sourceProduct({
    handle: 'city-shoes',
    options: [{ name: 'Color', position: 1, values: ['Black'] }, { name: 'Shoe size', position: 2, values: sizes }],
    variants: sizes.map((size) => ({
      ...variant('Black', size, 'gid://shopify/MediaImage/10'),
      title: `Black / ${size}`,
      selectedOptions: [{ name: 'Color', value: 'Black' }, { name: 'Shoe size', value: size }],
    })),
  });
}

test('converts shoe sizes with an approved list, and refuses gaps or clashes', () => {
  const sizeValues = { 'UK 5': 'US 6', 'UK 5.5': 'US 6.5' };
  const { input, warnings } = buildProductCopy(shoe(['UK 5', 'UK 5.5']), {
    ...OPTIONS, sizeValues, optionNames: { colour: 'Color', size: 'Size' },
  });
  assert.deepEqual(input.productOptions[1], { name: 'Size', position: 2, values: [{ name: 'US 6' }, { name: 'US 6.5' }] });
  assert.deepEqual(input.variants.map((v) => v.optionValues[1]), [
    { optionName: 'Size', name: 'US 6' }, { optionName: 'Size', name: 'US 6.5' },
  ]);
  assert.ok(warnings.includes('Sizes converted: UK 5 → US 6, UK 5.5 → US 6.5.'));
  assert.ok(!warnings.some((w) => w.includes("aren't converted")));

  assert.throws(() => buildProductCopy(shoe(['UK 5', 'UK 7']), { ...OPTIONS, sizeValues }), /no US size for UK 7/);
  assert.throws(() => checkSizeValues(['UK 5', 'UK 6'], { 'UK 5': 'US 6', 'UK 6': 'US 6' }, 'x'), /both become US 6/);
});

test('converts the sizes of an earlier copy once', () => {
  const target = {
    id: 'gid://shopify/Product/9',
    handle: 'city-shoes',
    options: [
      { id: 'o1', name: 'Color', optionValues: [{ id: 'c1', name: 'Black' }] },
      { id: 'o2', name: 'Size', optionValues: [{ id: 's1', name: 'UK 5' }, { id: 's2', name: 'UK 5.5' }] },
    ],
    variants: [],
  };
  const sizeValues = { 'UK 5': 'US 6', 'UK 5.5': 'US 6.5' };
  const update = buildCopyUpdate(shoe(['UK 5', 'UK 5.5']), target, { sizeValues, optionNames: { size: 'Size' } });
  assert.deepEqual(update.options, [{
    id: 'o2', before: 'Size', after: 'Size',
    values: [{ id: 's1', before: 'UK 5', after: 'US 6' }, { id: 's2', before: 'UK 5.5', after: 'US 6.5' }],
  }]);
  assert.deepEqual(compareUpdated(update, target, 'before'), []);
  const done = { ...target, options: [target.options[0], { ...target.options[1], optionValues: [{ id: 's1', name: 'US 6' }, { id: 's2', name: 'US 6.5' }] }] };
  assert.deepEqual(compareUpdated(update, done, 'after'), []);
  assert.deepEqual(buildCopyUpdate(shoe(['UK 5', 'UK 5.5']), done, { sizeValues, optionNames: { size: 'Size' } }).options, []);
});

const CHART = '<p>Fits true.</p><table><tbody><tr><th><p><span>UK Size</span></p></th><th>Foot Length (cm)</th></tr>'
  + '<tr><td><p><span>5</span></p></td><td>24.0</td></tr><tr><td>6.5</td><td>25.0</td></tr></tbody></table><p>UK made.</p>';

test('converts the size column of a description\'s size chart and nothing else', () => {
  const html = convertSizeChart(CHART, { 'UK 5': 'US 6', 'UK 6.5': 'US 7' }, { 'UK 5': 'US 6' });
  assert.equal(html, CHART.replace('UK Size', 'US Size').replace('<span>5</span>', '<span>6</span>').replace('<td>6.5</td>', '<td>7</td>'));
  // The foot lengths and any other text stay the same.
  assert.ok(html.includes('<td>24.0</td>') && html.endsWith('<p>UK made.</p>'));
  // A chart that's already converted is left alone.
  assert.equal(convertSizeChart(html, { 'UK 5': 'US 6', 'UK 6.5': 'US 7' }), html);
});

test('refuses size charts it can\'t convert fully or safely', () => {
  assert.throws(() => convertSizeChart(CHART, { 'UK 5': 'US 6' }), /UK 6.5, which has no US size/);
  assert.throws(() => convertSizeChart(CHART, { 'UK 5': 'US 6', 'UK 6.5': 'US 7', 'UK 8': 'US 9' }), /3 were given/);
  assert.throws(() => convertSizeChart(CHART, { 'UK 5': 'US 6', 'UK 6.5': 'US 6' }), /same size/);
  assert.throws(() => convertSizeChart(CHART, { 'UK 5': 'US 6', 'UK 6.5': 'US 7' }, { 'UK 5': 'US 5.5' }), /variant is US 5.5/);
  assert.throws(() => convertSizeChart('<p>No chart</p>', {}), /found 0/);
});

test('plans a size chart change for a product that\'s already in the store', () => {
  const target = {
    id: 'gid://shopify/Product/9', handle: 'city-shoes', descriptionHtml: CHART,
    options: [{ id: 'o2', name: 'Size', optionValues: [{ id: 's1', name: 'UK 5' }, { id: 's2', name: 'UK 6.5' }] }],
    variants: [],
  };
  const sizes = { 'UK 5': 'US 6', 'UK 6.5': 'US 7' };
  const update = buildCopyUpdate(shoe(['UK 5', 'UK 6.5']), target, { sizeValues: sizes, sizeChart: sizes });
  assert.equal(update.description.before, CHART);
  assert.ok(update.description.after.includes('US Size'));
  assert.deepEqual(compareUpdated(update, target, 'before'), []);
  assert.deepEqual(compareUpdated(update, target, 'after').slice(-1), ["The description wasn't updated."]);
});

test('the approval code covers sales channels', () => {
  const plan = { target: { store: 'blank19' }, products: [] };
  assert.notEqual(approvalCode({ ...plan, publications: [{ id: 'p1', name: 'Shop' }] }), approvalCode(plan));
  assert.equal(approvalCode({ ...plan, publications: [] }), approvalCode(plan));
});

test('publishes to every chosen channel and reads back the ones it isn\'t on', async () => {
  const sent = [];
  const session = {
    store: 'blank19',
    graphql: async (query, variables) => {
      sent.push(variables);
      return query.includes('publishablePublish')
        ? { data: { publishablePublish: { userErrors: [] } } }
        : { data: { product: { resourcePublicationsV2: { nodes: [{ publication: { id: 'gid://shopify/Publication/1' } }] } } } };
    },
  };
  const channels = [{ id: 'gid://shopify/Publication/1', name: 'Online Store' }, { id: 'gid://shopify/Publication/2', name: 'Shop' }];
  await publishProduct(session, 'gid://shopify/Product/1', channels);
  assert.deepEqual(sent[0].input, [{ publicationId: 'gid://shopify/Publication/1' }, { publicationId: 'gid://shopify/Publication/2' }]);
  assert.deepEqual(await missingPublications(session, 'gid://shopify/Product/1', channels), ['Shop']);
});

test('keeps selling unless the source variant is really out of stock', () => {
  const v = (inventoryPolicy, tracked, inventoryQuantity) => ({ ...variant('Navy', 'S', null), inventoryPolicy, inventoryQuantity, inventoryItem: { tracked } });
  const variants = [v('DENY', true, 6502), v('DENY', true, 0), v('DENY', false, 0), v('CONTINUE', true, 0)];
  const { input } = buildProductCopy(sourceProduct({ variants }), { ...OPTIONS, continueSelling: true });
  assert.deepEqual(input.variants.map((x) => x.inventoryPolicy), ['CONTINUE', 'DENY', 'CONTINUE', 'CONTINUE']);
});

test('sets Cost per item from CJ only for variants that have a cost', () => {
  const variants = sourceProduct().variants.map((x, i) => ({ ...x, id: `gid://shopify/ProductVariant/${i + 1}` }));
  const { input, warnings } = buildProductCopy(sourceProduct({ variants }), { ...OPTIONS, costs: { 'gid://shopify/ProductVariant/1': 21.456 } });
  assert.deepEqual(input.variants.map((x) => x.inventoryItem.cost), ['21.46', undefined, undefined]);
  assert.ok(warnings.includes('Cost per item from CJ for 1 of 3 variants.'));
});

test('background check flags only product-only photos off the target colour, merged per photo', async () => {
  const { backgroundIssues, mergePhotoIssues } = await import('../lib/product-copy/photo-checks.js');
  const extra = backgroundIssues([
    { handle: 'a', position: 1, url: 'u1', mean: [255, 255, 255], verdict: 'other plain background' },
    { handle: 'a', position: 2, url: 'u2', mean: [236, 236, 236], verdict: 'light grey' },
    { handle: 'a', position: 3, url: 'u3', mean: [90, 40, 30], verdict: 'scene' },
    { handle: 'a', position: 4, url: 'u4', mean: [200, 30, 30], verdict: 'other plain background' },
  ]);
  assert.deepEqual(extra.get('a').map((i) => [i.position, i.problems[0]]), [
    [1, "Background isn't light grey (#ececec): white, #ffffff."],
    [4, "Background isn't light grey (#ececec): coloured, #c81e1e."],
  ]);
  const merged = mergePhotoIssues([{ position: 4, url: 'u4', width: 600, height: 600, problems: ['Low resolution: 600 × 600px.'] }], extra.get('a'));
  assert.deepEqual(merged.map((i) => [i.position, i.problems.length]), [[1, 1], [4, 2]]);
  assert.equal(merged[1].width, 600);
  assert.deepEqual(mergePhotoIssues(undefined, []), []);
});

test('applyOverride translates options and values, with the variants, and the description', async () => {
  const { applyOverride } = await import('../lib/product-copy/plan.js');
  const copy = buildProductCopy(sourceProduct(), OPTIONS);
  applyOverride(copy, {
    descriptionHtml: '<p>English.</p>',
    options: { Colour: { name: 'Color', values: { Navy: 'Navy Blue', Grey: 'Gray', Black: 'Black' } } },
    reason: 'translated',
  });
  // The fixture's variants use Navy and Grey only.
  assert.deepEqual(copy.input.productOptions[0], { name: 'Color', position: 1, values: [{ name: 'Navy Blue' }, { name: 'Gray' }] });
  assert.ok(copy.input.variants.every((v) => v.optionValues[0].optionName === 'Color'));
  assert.deepEqual([...new Set(copy.input.variants.map((v) => v.optionValues[0].name))].sort(), ['Gray', 'Navy Blue']);
  assert.equal(copy.input.descriptionHtml, '<p>English.</p>');
  assert.throws(() => applyOverride(buildProductCopy(sourceProduct(), OPTIONS), { options: { Colour: { values: { Navy: 'Black', Grey: 'Black' } } } }), /same name/);
  assert.throws(() => applyOverride(buildProductCopy(sourceProduct(), OPTIONS), { options: { Colour: { values: { Navy: 'X' } } } }), /no new name/);
  assert.throws(() => applyOverride(buildProductCopy(sourceProduct(), OPTIONS), { options: { Farbe: { name: 'Color' } } }), /no option "Farbe"/);
});
