#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ONLINE_STORE_PUBLICATION_ID = 'gid://shopify/Publication/291506258249';

const PRODUCT_GROUPS = {
  bambooBedding: [
    'bamboo-comforter',
    'bamboo-duvet-cover',
    'bamboo-duvet-cover-set',
    'bamboo-fitted-sheet',
    'bamboo-flat-sheet',
    'bamboo-mattress-protector',
    'bamboo-mattress-topper',
    'bamboo-memory-foam-pillow',
    'bamboo-pillowcases-set',
    'bamboo-sheet-set',
    'bamboo-complete-duvet-cover-set',
  ],
  sheetsPillowcases: [
    'bamboo-fitted-sheet',
    'bamboo-flat-sheet',
    'bamboo-pillowcases-set',
    'bamboo-sheet-set',
  ],
  duvetsComforters: [
    'bamboo-comforter',
    'bamboo-duvet-cover',
    'bamboo-duvet-cover-set',
    'bamboo-complete-duvet-cover-set',
  ],
  protectorsToppers: ['bamboo-mattress-protector', 'bamboo-mattress-topper'],
  pillows: ['bamboo-memory-foam-pillow'],
  cushionCovers: [
    'boucle-cushion-cover',
    'chenille-sofa-cushion-cover-soft-solid-color-design-elegant-decoration-for-living-room-bedroom',
    'plush-cushion-cover-with-nub-texture-ultra-soft-for-sofa-bed',
    'towel-embroidered-throw-pillow-cover-floral-pastoral-style',
  ],
  throwsBlankets: [
    'chic-woven-decorative-throw-blanket',
    'cozy-luxury-cotton-blanket-elegant-boho-jacquard-sofa-blanket-bedspread',
    'lightweight-summer-throw-breathable-versatile-for-sofa-bed-travel',
    'outdoor-picnic-tablecloth-camping-blanket',
  ],
  towels: [
    'bamboo-towel-bundle',
    'bamboo-towel-set',
    'bamboo-towel-set-duo',
    'luxe-quality-stripped-cotton-towel',
  ],
  bathMats: [
    'geprgte-rutschfeste-badmatte-mit-memory-schaum-komfort-karnz',
    'non-slip-quick-drying-bath-mat-ultra-absorbent-design',
  ],
  showerCurtains: ['landlicher-wasserdichter-dekorativer-duschvorhang'],
  kitchenDining: ['cotton-linen-tablecloth-with-a-daisy-pattern'],
  sleepwearRobes: [
    'bamboo-men-pajamas-trousers-set',
    'bamboo-men-homewear-shorts-set',
    'bamboo-women-kimono-pajamas-set',
    'bamboo-women-pajamas-shorts-set',
    'bamboo-womens-bathrobe',
  ],
};

const COLLECTIONS = [
  {
    key: 'bambooBedding', title: 'Bamboo Bedding', handle: 'bamboo-bedding', previousHandle: 'bamboo-comfort',
    descriptionHtml: '<p>Explore Eideris bamboo bedding, from breathable sheets and pillowcases to duvet covers, comforters and mattress essentials.</p>',
  },
  {
    key: 'homeLiving', title: 'Home & Living', handle: 'home-living', previousHandle: 'home-garden',
    descriptionHtml: '<p>Considered textiles and practical pieces for comfortable, beautifully layered homes.</p>',
  },
  {
    key: 'homeTextiles', title: 'Home Textiles', handle: 'home-textiles',
    descriptionHtml: '<p>Soft furnishings that bring warmth, texture and comfort to everyday interiors.</p>',
  },
  {
    key: 'cushionCovers', title: 'Cushion Covers', handle: 'cushion-covers',
    descriptionHtml: '<p>Decorative cushion covers in versatile textures, colours and finishes.</p>',
  },
  {
    key: 'throwsBlankets', title: 'Throws & Blankets', handle: 'throws-blankets',
    descriptionHtml: '<p>Comfortable throws and blankets for sofas, beds and relaxed spaces.</p>',
  },
  {
    key: 'bathroom', title: 'Bathroom', handle: 'bathroom',
    descriptionHtml: '<p>Towels, bath textiles and considered essentials for a calmer bathroom.</p>',
  },
  {
    key: 'towels', title: 'Towels', handle: 'towels',
    descriptionHtml: '<p>Soft, absorbent towels designed for everyday comfort.</p>',
  },
  {
    key: 'bathMats', title: 'Bath Mats', handle: 'bath-mats',
    descriptionHtml: '<p>Comfortable bath mats selected for softness, absorbency and everyday practicality.</p>',
  },
  {
    key: 'showerCurtains', title: 'Shower Curtains', handle: 'shower-curtains',
    descriptionHtml: '<p>Decorative shower curtains designed to bring character to the bathroom.</p>',
  },
  {
    key: 'rugs', title: 'Rugs', handle: 'rugs',
    descriptionHtml: '<p>Rugs selected to add warmth, softness and definition to a room.</p>',
  },
  {
    key: 'kitchenDining', title: 'Kitchen & Dining', handle: 'kitchen-dining',
    descriptionHtml: '<p>Table textiles and substantial kitchen and dining pieces for considered everyday living.</p>',
  },
  {
    key: 'tableLinen', title: 'Table Linen', handle: 'table-linen',
    descriptionHtml: '<p>Tablecloths and textiles for relaxed everyday dining and special gatherings.</p>',
  },
  {
    key: 'sleepwearRobes', title: 'Sleepwear & Robes', handle: 'sleepwear-robes',
    descriptionHtml: '<p>Breathable pyjamas and robes designed for comfort at home.</p>',
  },
  {
    key: 'sheetsPillowcases', title: 'Sheets & Pillowcases', handle: 'sheets-pillowcases',
    descriptionHtml: '<p>Sheets and pillowcases selected for breathable, comfortable sleep.</p>',
  },
  {
    key: 'duvetsComforters', title: 'Duvets & Comforters', handle: 'duvets-comforters',
    descriptionHtml: '<p>Duvet covers, complete sets and comforters for a comfortable, coordinated bed.</p>',
  },
  {
    key: 'protectorsToppers', title: 'Mattress Protectors & Toppers', handle: 'mattress-protectors-toppers',
    descriptionHtml: '<p>Protectors and toppers designed to support a fresher, more comfortable bed.</p>',
  },
  {
    key: 'pillows', title: 'Pillows', handle: 'pillows',
    descriptionHtml: '<p>Supportive pillows selected for comfortable, restorative sleep.</p>',
  },
];

function unique(values) {
  return [...new Set(values)];
}

function membersFor(key) {
  if (key === 'homeTextiles') return unique([...PRODUCT_GROUPS.cushionCovers, ...PRODUCT_GROUPS.throwsBlankets]);
  if (key === 'bathroom') return unique([
    ...PRODUCT_GROUPS.towels,
    ...PRODUCT_GROUPS.bathMats,
    ...PRODUCT_GROUPS.showerCurtains,
    'bamboo-womens-bathrobe',
  ]);
  if (key === 'homeLiving') return unique([
    ...membersFor('homeTextiles'),
    ...membersFor('bathroom'),
    ...PRODUCT_GROUPS.kitchenDining,
  ]);
  if (key === 'tableLinen') return PRODUCT_GROUPS.kitchenDining;
  if (key === 'rugs') return [];
  return PRODUCT_GROUPS[key] || [];
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const token = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const scopes = new Set(String(token.scope).split(',').map((item) => item.trim()));
  for (const required of ['write_products', 'write_online_store_navigation', 'write_publications']) {
    if (!scopes.has(required)) throw new Error(`Missing required scope: ${required}`);
  }

  const before = await loadState(account.shopDomain, token.accessToken);
  assertProducts(before.products);
  assertMenus(before.menus);
  const plan = buildPlan(before);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', ...plan.summary }, null, 2));
  if (!APPLY) return;

  const backupDir = backup(before, plan);
  console.log(`Backup: ${backupDir}`);

  const collectionMap = new Map(before.collections.map((item) => [item.handle, item]));
  const productMap = new Map(before.products.map((item) => [item.handle, item]));
  const resolved = {};

  for (const spec of COLLECTIONS) {
    let collection = collectionMap.get(spec.handle) || (spec.previousHandle ? collectionMap.get(spec.previousHandle) : null);
    const desiredProductIds = membersFor(spec.key).map((handle) => productMap.get(handle).id);
    if (!collection) {
      collection = await createCollection(account.shopDomain, token.accessToken, spec, desiredProductIds);
      console.log(`Created collection: ${spec.title}`);
    } else {
      collection = await updateCollection(account.shopDomain, token.accessToken, collection, spec);
      await syncCollectionProducts(account.shopDomain, token.accessToken, collection, desiredProductIds);
      console.log(`Updated collection: ${spec.title}`);
    }
    await publishCollection(account.shopDomain, token.accessToken, collection.id);
    resolved[spec.key] = collection;
  }

  const bedding = before.collections.find((item) => item.handle === 'bedding');
  const bestSellers = before.collections.find((item) => item.handle === 'best-sellers');
  if (!bedding || !bestSellers) throw new Error('Required existing Bedding or Best Sellers collection is missing.');
  await updateCollectionSort(account.shopDomain, token.accessToken, bedding.id, 'CREATED_DESC');

  const header = before.menus.find((item) => item.handle === 'header-menu');
  const shop = before.menus.find((item) => item.handle === 'shop');
  const contact = before.pages.find((item) => item.handle === 'contact');
  const aboutUs = header.items.find((item) => item.url === '/pages/about-us');
  if (!contact?.id || !aboutUs?.resourceId) throw new Error('Could not resolve Contact or About Us page IDs.');

  await updateMenu(account.shopDomain, token.accessToken, header.id, header.title, buildHeaderMenu({
    bedding,
    bestSellers,
    contact,
    aboutUs,
    ...resolved,
  }));
  await updateMenu(account.shopDomain, token.accessToken, shop.id, shop.title, buildFooterShopMenu({
    bedding,
    bestSellers,
    ...resolved,
  }));

  const after = await loadState(account.shopDomain, token.accessToken);
  verify(after);
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log('Verified: collections, memberships, sort order and both navigation menus are updated.');
}

function buildPlan(state) {
  const existingHandles = new Set(state.collections.map((item) => item.handle));
  return {
    summary: {
      collectionsToCreate: COLLECTIONS.filter((item) => !existingHandles.has(item.handle) && !(item.previousHandle && existingHandles.has(item.previousHandle))).map((item) => item.title),
      collectionsToRename: COLLECTIONS.filter((item) => item.previousHandle && existingHandles.has(item.previousHandle)).map((item) => `${item.previousHandle} → ${item.handle}`),
      unlinkedLegacyCollectionsRetained: ['New Arrivals', 'Essentials'],
      headerMenu: menuTreeForDisplay(buildHeaderMenuPreview()),
      footerShopMenu: ['Shop All', 'Bedding', 'Bamboo Bedding', 'Home & Living', 'Home Textiles', 'Bathroom', 'Sleepwear & Robes', 'Best Sellers'],
      homepageCards: 'unchanged pending approved Home & Living imagery',
      packedWithCareImage: 'unchanged pending an Eideris replacement asset',
    },
  };
}

function buildHeaderMenuPreview() {
  return [
    { title: 'Home' },
    { title: 'Shop', items: ['Shop All', 'Bedding', 'Home & Living', 'Sleepwear & Robes', 'Best Sellers'].map((title) => ({ title })) },
    { title: 'Bedding', items: ['Shop All Bedding', 'Bamboo Bedding', 'Sheets & Pillowcases', 'Duvets & Comforters', 'Mattress Protectors & Toppers', 'Pillows'].map((title) => ({ title })) },
    { title: 'Home & Living', items: ['Shop All Home & Living', 'Home Textiles', 'Bathroom', 'Rugs', 'Kitchen & Dining'].map((title) => ({ title })) },
    { title: 'Contact' },
    { title: 'About Us' },
  ];
}

function menuTreeForDisplay(items) {
  return items.map((item) => ({ title: item.title, items: (item.items || []).map((child) => child.title) }));
}

function buildHeaderMenu(c) {
  const collection = (title, resource, items = []) => ({ title, type: 'COLLECTION', resourceId: resource.id, items });
  return [
    { title: 'Home', type: 'FRONTPAGE' },
    {
      title: 'Shop', type: 'CATALOG', items: [
        { title: 'Shop All', type: 'CATALOG' },
        collection('Bedding', c.bedding),
        collection('Home & Living', c.homeLiving),
        collection('Sleepwear & Robes', c.sleepwearRobes),
        collection('Best Sellers', c.bestSellers),
      ],
    },
    collection('Bedding', c.bedding, [
      collection('Shop All Bedding', c.bedding),
      collection('Bamboo Bedding', c.bambooBedding),
      collection('Sheets & Pillowcases', c.sheetsPillowcases),
      collection('Duvets & Comforters', c.duvetsComforters),
      collection('Mattress Protectors & Toppers', c.protectorsToppers),
      collection('Pillows', c.pillows),
    ]),
    collection('Home & Living', c.homeLiving, [
      collection('Shop All Home & Living', c.homeLiving),
      collection('Home Textiles', c.homeTextiles),
      collection('Bathroom', c.bathroom),
      collection('Rugs', c.rugs),
      collection('Kitchen & Dining', c.kitchenDining),
    ]),
    { title: 'Contact', type: 'PAGE', resourceId: c.contact.id },
    { title: 'About Us', type: 'PAGE', resourceId: c.aboutUs.resourceId },
  ];
}

function buildFooterShopMenu(c) {
  const collection = (title, resource) => ({ title, type: 'COLLECTION', resourceId: resource.id });
  return [
    { title: 'Shop All', type: 'CATALOG' },
    collection('Bedding', c.bedding),
    collection('Bamboo Bedding', c.bambooBedding),
    collection('Home & Living', c.homeLiving),
    collection('Home Textiles', c.homeTextiles),
    collection('Bathroom', c.bathroom),
    collection('Sleepwear & Robes', c.sleepwearRobes),
    collection('Best Sellers', c.bestSellers),
  ];
}

async function loadState(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query TaxonomyState {
      products(first: 100, sortKey: TITLE) { nodes { id title handle status productType } }
      pages(first: 100, sortKey: TITLE) { nodes { id title handle } }
      collections(first: 100, sortKey: TITLE) {
        nodes {
          id title handle descriptionHtml sortOrder ruleSet { appliedDisjunctively }
          products(first: 250) { nodes { id handle status } }
        }
      }
      menus(first: 50) {
        nodes {
          id title handle
          items { id title type url resourceId items { id title type url resourceId items { id title type url resourceId } } }
        }
      }
    }
  `, {});
  assertGraphQL(result);
  return {
    products: result.data.products.nodes,
    pages: result.data.pages.nodes,
    collections: result.data.collections.nodes,
    menus: result.data.menus.nodes,
  };
}

function assertProducts(products) {
  const available = new Set(products.map((item) => item.handle));
  const required = unique(Object.values(PRODUCT_GROUPS).flat());
  const missing = required.filter((handle) => !available.has(handle));
  if (missing.length) throw new Error(`Missing expected products: ${missing.join(', ')}`);
}

function assertMenus(menus) {
  for (const handle of ['header-menu', 'shop']) {
    if (!menus.some((item) => item.handle === handle)) throw new Error(`Missing expected menu: ${handle}`);
  }
}

function backup(state, plan) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `taxonomy-navigation-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'before-state.json'), JSON.stringify(state, null, 2));
  writeFileSync(path.join(directory, 'plan.json'), JSON.stringify(plan, null, 2));
  return directory;
}

async function createCollection(shopDomain, accessToken, spec, productIds) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateCollection($input: CollectionInput!) {
      collectionCreate(input: $input) {
        collection { id title handle descriptionHtml sortOrder products(first: 250) { nodes { id handle status } } }
        userErrors { field message }
      }
    }
  `, { input: { title: spec.title, handle: spec.handle, descriptionHtml: spec.descriptionHtml, sortOrder: 'CREATED_DESC', products: productIds } });
  assertGraphQL(result);
  assertUserErrors(result.data.collectionCreate.userErrors);
  return result.data.collectionCreate.collection;
}

async function updateCollection(shopDomain, accessToken, current, spec) {
  const input = {
    id: current.id,
    title: spec.title,
    handle: spec.handle,
    descriptionHtml: spec.descriptionHtml,
    sortOrder: 'CREATED_DESC',
  };
  if (current.handle !== spec.handle) input.redirectNewHandle = true;
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateCollection($input: CollectionInput!) {
      collectionUpdate(input: $input) {
        collection { id title handle descriptionHtml sortOrder products(first: 250) { nodes { id handle status } } }
        userErrors { field message }
      }
    }
  `, { input });
  assertGraphQL(result);
  assertUserErrors(result.data.collectionUpdate.userErrors);
  return result.data.collectionUpdate.collection;
}

async function updateCollectionSort(shopDomain, accessToken, id, sortOrder) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateCollectionSort($input: CollectionInput!) {
      collectionUpdate(input: $input) { collection { id sortOrder } userErrors { field message } }
    }
  `, { input: { id, sortOrder } });
  assertGraphQL(result);
  assertUserErrors(result.data.collectionUpdate.userErrors);
}

async function syncCollectionProducts(shopDomain, accessToken, collection, desiredIds) {
  const currentIds = new Set(collection.products.nodes.map((item) => item.id));
  const desiredSet = new Set(desiredIds);
  const add = desiredIds.filter((id) => !currentIds.has(id));
  const remove = [...currentIds].filter((id) => !desiredSet.has(id));
  if (add.length) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation AddProducts($id: ID!, $productIds: [ID!]!) {
        collectionAddProducts(id: $id, productIds: $productIds) { userErrors { field message } }
      }
    `, { id: collection.id, productIds: add });
    assertGraphQL(result);
    assertUserErrors(result.data.collectionAddProducts.userErrors);
  }
  if (remove.length) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation RemoveProducts($id: ID!, $productIds: [ID!]!) {
        collectionRemoveProducts(id: $id, productIds: $productIds) { job { id done } userErrors { field message } }
      }
    `, { id: collection.id, productIds: remove });
    assertGraphQL(result);
    assertUserErrors(result.data.collectionRemoveProducts.userErrors);
  }
}

async function publishCollection(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishCollection($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: [{ publicationId: ONLINE_STORE_PUBLICATION_ID }] });
  assertGraphQL(result);
  assertUserErrors(result.data.publishablePublish.userErrors);
}

async function updateMenu(shopDomain, accessToken, id, title, items) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateMenu($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
      menuUpdate(id: $id, title: $title, items: $items) {
        menu { id title handle items { id title type url resourceId items { id title type url resourceId } } }
        userErrors { field message }
      }
    }
  `, { id, title, items });
  assertGraphQL(result);
  assertUserErrors(result.data.menuUpdate.userErrors);
}

function verify(state) {
  const collectionMap = new Map(state.collections.map((item) => [item.handle, item]));
  for (const spec of COLLECTIONS) {
    const collection = collectionMap.get(spec.handle);
    if (!collection || collection.title !== spec.title) throw new Error(`Collection verification failed: ${spec.title}`);
    const actual = collection.products.nodes.map((item) => item.handle).sort();
    const expected = membersFor(spec.key).slice().sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`Membership verification failed for ${spec.title}: ${JSON.stringify({ actual, expected })}`);
    }
  }
  if (collectionMap.has('bamboo-comfort') || collectionMap.has('home-garden')) throw new Error('Old collection handles still exist after redirecting rename.');
  const header = state.menus.find((item) => item.handle === 'header-menu');
  const shop = state.menus.find((item) => item.handle === 'shop');
  const expectedHeader = ['Home', 'Shop', 'Bedding', 'Home & Living', 'Contact', 'About Us'];
  const expectedShop = ['Shop All', 'Bedding', 'Bamboo Bedding', 'Home & Living', 'Home Textiles', 'Bathroom', 'Sleepwear & Robes', 'Best Sellers'];
  if (JSON.stringify(header.items.map((item) => item.title)) !== JSON.stringify(expectedHeader)) throw new Error('Header menu verification failed.');
  if (JSON.stringify(shop.items.map((item) => item.title)) !== JSON.stringify(expectedShop)) throw new Error('Footer Shop menu verification failed.');
  if (header.items.some((item) => item.title === 'New Arrivals' || item.title === 'Essentials')) throw new Error('Legacy header item still present.');
  if (shop.items.some((item) => item.title === 'New Arrivals' || item.title === 'Essentials')) throw new Error('Legacy footer item still present.');
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
