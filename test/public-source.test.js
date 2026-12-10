import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brandWarnings, cleanDescription, fromPublicFeed, guessCategory, publicLink, readPublicProduct,
} from '../lib/product-copy/public-source.js';
import { buildProductCopy } from '../lib/product-copy/plan.js';

const FEED = {
  id: 111,
  handle: 'men-s-waffle-pullover-sweater',
  title: "Men's Waffle Pullover Sweater",
  description: '<p>Soft <b>waffle</b> knit.</p><script>steal()</script><img src="x" onerror="steal()">',
  vendor: 'Axel Wears',
  type: 'Sweaters',
  tags: ['knit', 'winter'],
  options: [{ name: 'Color', position: 1, values: ['Black', 'Grey'] }, { name: 'Size', position: 2, values: ['M', 'L'] }],
  media: [
    { id: 9, media_type: 'image', src: '//axelwears.com/cdn/shop/files/a.jpg', alt: 'Front', width: 1200, height: 1500 },
    { id: 10, media_type: 'video', src: '//axelwears.com/v.mp4' },
    { id: 11, media_type: 'image', src: 'https://axelwears.com/cdn/shop/files/b.jpg', alt: '', width: 600, height: 600 },
  ],
  variants: [
    { id: 1, title: 'Black / M', option1: 'Black', option2: 'M', price: 5995, compare_at_price: 8995, available: true, sku: 'A1', weight: 450, requires_shipping: true, taxable: true, featured_media: { id: 9 } },
    { id: 2, title: 'Grey / L', option1: 'Grey', option2: 'L', price: 5995, compare_at_price: null, available: false, sku: '', weight: 0, featured_media: null },
  ],
};

test('publicLink reads the shop and handle, dropping www and the variant', () => {
  assert.deepEqual(publicLink('https://www.harren-cole.com/products/men-s-cable-knit-turtleneck-sweater?variant=5'), {
    host: 'harren-cole.com',
    handle: 'men-s-cable-knit-turtleneck-sweater',
    feedUrl: 'https://www.harren-cole.com/products/men-s-cable-knit-turtleneck-sweater.js',
    pageUrl: 'https://www.harren-cole.com/products/men-s-cable-knit-turtleneck-sweater',
  });
  assert.throws(() => publicLink('http://shop.com/products/a'), /Only https/);
  assert.throws(() => publicLink('https://127.0.0.1/products/a'), /Not a public shop/);
  assert.throws(() => publicLink('https://shop.com/collections/a'), /Not a product link/);
});

test('fromPublicFeed gives the same shape as an admin read, with photos and variant photos', () => {
  const p = fromPublicFeed(FEED, { host: 'axelwears.com' });
  assert.equal(p.id, 'gid://shopify/Product/111');
  assert.deepEqual(p.options, [
    { name: 'Color', position: 1, values: ['Black', 'Grey'] },
    { name: 'Size', position: 2, values: ['M', 'L'] },
  ]);
  assert.deepEqual(p.media.map((m) => [m.mediaContentType, m.image?.url]), [
    ['IMAGE', 'https://axelwears.com/cdn/shop/files/a.jpg'],
    ['VIDEO', undefined],
    ['IMAGE', 'https://axelwears.com/cdn/shop/files/b.jpg'],
  ]);
  const [black, grey] = p.variants;
  assert.equal(black.price, '59.95');
  assert.equal(black.compareAtPrice, '89.95');
  assert.deepEqual(black.media, [{ id: 'public-media:9' }]);
  assert.deepEqual(black.inventoryItem.measurement, { weight: { value: 450, unit: 'GRAMS' } });
  // A variant that can't be bought is copied as out of stock.
  assert.equal(grey.inventoryPolicy, 'DENY');
  assert.equal(grey.inventoryItem.tracked, true);
  assert.equal(p.category.id, 'gid://shopify/TaxonomyCategory/aa-1-13-12');
  assert.equal(p.descriptionHtml, '<p>Soft <b>waffle</b> knit.</p><img src="x">');
  assert.throws(() => fromPublicFeed({ title: 'x' }, { host: 'a.com' }), /didn't return a product/);
});

test('a public product copies with its price number kept, its variant photo and category', () => {
  const p = fromPublicFeed(FEED, { host: 'axelwears.com' });
  const copy = buildProductCopy(p, {
    rate: 1, keepPrice: true, keepCompareAt: true, continueSelling: true, sourceStore: 'axelwears.com', vendor: 'BLANK19',
    optionNames: { colour: 'Color', size: 'Size' },
  });
  assert.deepEqual(copy.input.variants.map((v) => [v.price, v.compareAtPrice, v.inventoryPolicy]), [
    ['59.95', '89.95', 'CONTINUE'],
    ['59.95', undefined, 'DENY'],
  ]);
  assert.equal(copy.input.variants[0].file, copy.input.files[0]);
  assert.equal(copy.input.files.length, 2);
  assert.equal(copy.input.category, 'gid://shopify/TaxonomyCategory/aa-1-13-12');
  assert.equal(copy.input.vendor, 'BLANK19');
  assert.equal(copy.input.metafields[0].value, 'axelwears.com:gid://shopify/Product/111');
});

test('guessCategory picks the most specific fitting category, sets first', () => {
  const cases = [
    ['Drenn Leopard Print Hoodie and Joggers', 'Outfit Sets'],
    ["Men's Linen Henley Hoodie Set with Pants", 'Outfit Sets'],
    ['Vintage-Inspired Lapel Houndstooth Blazer and Pants Set', 'Outfit Sets'],
    ['Faded Light Blue Baggy Jorts', 'Shorts > Denim Shorts'],
    ['Vanish Flared Jeans', 'Pants > Jeans'],
    ['Cargo Pants with Camouflage Print', 'Pants > Cargo Pants'],
    ["Men's Wool Sweatpants with Side Pockets", 'Activewear > Sweatpants'],
    ['Aaron Relaxed Pants', 'Pants'],
    ["Men's Ninja Hoodie with Face Covering", 'Tops > Hoodies'],
    ["Men's Waffle Knit Henley Shirt with Chest Pocket", 'Tops > Shirts'],
    ["Men's Relaxed Crew Neck Cotton Blend Sweatshirt", 'Tops > Sweatshirts'],
    ["Men's Cable Knit Turtleneck Sweater", 'Tops > Sweaters'],
    ["Men's Lined Raincoat Classic Fit", 'Outerwear > Coats & Jackets'],
    ['Axel Everest Leather Gloves', 'Gloves & Mittens'],
  ];
  for (const [title, name] of cases) assert.equal(guessCategory(title)?.fullName, name, title);
  assert.equal(guessCategory('Gift card'), null);
});

test('cleanDescription keeps text and layout but nothing that runs', () => {
  assert.equal(
    cleanDescription('<p onclick="x()">Hi</p><iframe src="e"></iframe><style>p{}</style><a href="javascript:x()">a</a><a href="/size">b</a>'),
    '<p>Hi</p><a>a</a><a href="/size">b</a>',
  );
});

test('brandWarnings points out the shop\'s brand and links', () => {
  const p = fromPublicFeed({ ...FEED, title: 'Axel Everest Leather Gloves', description: '<a href="/x">More from Axel</a>' }, { host: 'axelwears.com' });
  assert.deepEqual(brandWarnings(p, 'axelwears.com'), [
    'Mentions "axel", which may be axelwears.com\'s brand. Check the title and description.',
    'The description has 1 link(s) to check.',
  ]);
});

test('readPublicProduct waits and tries again when the shop limits requests', async () => {
  const waits = [];
  const answers = [
    new Response('', { status: 429, headers: { 'retry-after': '7' } }),
    new Response(JSON.stringify(FEED), { status: 200 }),
  ];
  const urls = [];
  const read = await readPublicProduct('https://axelwears.com/products/men-s-waffle-pullover-sweater', {
    fetchImpl: async (url) => { urls.push(url); return answers.shift(); },
    wait: async (ms) => waits.push(ms),
  });
  assert.equal(read.host, 'axelwears.com');
  assert.equal(read.product.title, FEED.title);
  assert.deepEqual(waits, [7000]);
  assert.equal(urls[0], 'https://axelwears.com/products/men-s-waffle-pullover-sweater.js');

  const blocked = readPublicProduct('https://shop.com/products/a', {
    fetchImpl: async () => new Response('<html>Verifying</html>', { status: 200 }),
  });
  await assert.rejects(blocked, /didn't return product data/);
  assert.equal(await readPublicProduct('https://shop.com/products/a', { fetchImpl: async () => new Response('', { status: 404 }) }), null);
});
