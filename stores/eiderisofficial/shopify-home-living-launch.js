#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const ONLINE_STORE_PUBLICATION_ID = 'gid://shopify/Publication/291506258249';
const POLAND_PUBLICATION_ID = 'gid://shopify/Publication/330530750793';
const NEW_THEME_ID = 'gid://shopify/OnlineStoreTheme/189662101833';
const OLD_THEME_ID = 'gid://shopify/OnlineStoreTheme/180457505097';
const LIVE_THEME_NAME = 'Eideris Home & Living';
const ROOT = path.dirname(fileURLToPath(import.meta.url));

const REQUIRED_METAFIELDS = [
  'pdp_profile', 'product_features_one', 'product_features_two', 'product_features_three',
  'short_title', 'collection_title', 'material', 'why_you_ll_love_it', 'what_s_included',
  'care', 'home_living_highlights', 'home_living_specifications', 'home_living_details',
  'home_living_benefits', 'product_faqs', 'home_living_style_quality',
  'home_living_description_images', 'home_living_packed_with_care', 'source_product_url',
];

const PRODUCTS = [
  item('Kitchen & Dining', 'Kitchen Mats & Textiles', 'foldable-diatomite-dish-drying-mat', 'https://www.sansoti.com/products/afdruipmat-diatomeeenaarde-keuken'),
  item('Kitchen & Dining', 'Kitchen Storage & Organisation', 'glass-storage-jar-with-bamboo-lid', 'https://www.sansoti.com/products/voorraadpot-glas-bamboe'),
  item('Kitchen & Dining', 'Tableware & Serveware', 'natural-acacia-serving-board', 'https://www.sansoti.com/products/houten-serveerplank-acacia'),
  item('Kitchen & Dining', 'Drinkware & Barware', 'complete-matcha-tea-set-6-piece', 'https://www.sansoti.com/products/matcha-theeset-bamboe-klopper-keramische-kom'),
  item('Rugs', 'Rugs', 'vintage-floral-hallway-runner', 'https://www.sansoti.com/products/lopertapijt-antislip-bloemendessin-vintage'),
  item('Rugs', 'Rugs', 'faux-sheepskin-rug', 'https://www.sansoti.com/products/vloerkleed-schapenvacht-imitatie-pluizig-antislip-slaapkamer-woonkamer'),
  item('Rugs', 'Rugs', 'round-braided-jute-rug', 'https://www.sansoti.com/products/gevlochten-rond-jutetapijt-natuurvezel'),
  item('Rugs', 'Rugs', 'vintage-washable-rug', 'https://www.sansoti.com/products/vintage-vloerkleed-korte-pool-antislip'),
  item('Throws & Blankets', 'Throws & Blankets', 'chunky-knit-fringed-throw', 'https://www.sansoti.com/products/grof-gebreide-plaid-franjes'),
  item('Throws & Blankets', 'Throws & Blankets', 'boucle-texture-winter-throw', 'https://www.sansoti.com/products/boucle-winterdeken-fleece-wol-luxe'),
  item('Throws & Blankets', 'Throws & Blankets', 'chenille-herringbone-throw', 'https://www.sansoti.com/products/chenille-plaid-visgraat-kwasten'),
  item('Throws & Blankets', 'Throws & Blankets', 'teddy-fleece-throw', 'https://www.sansoti.com/products/teddy-fleece-plaid-bank-bed'),
  item('Cushion Covers', 'Cushion Covers', 'boucle-cushion-cover', 'https://www.sansoti.com/products/kussenhoes-45x45-boucle'),
  item('Cushion Covers', 'Cushion Covers', '3d-textured-cushion-cover', 'https://www.sansoti.com/products/kussenhoes-3d-textuur-roze'),
  item('Cushion Covers', 'Cushion Covers', 'fringed-cotton-linen-cushion-cover', 'https://www.sansoti.com/products/kussenslopen-katoen-linnen-franjes'),
  item('Cushion Covers', 'Cushion Covers', 'corduroy-cushion-cover-set-2-piece', 'https://www.sansoti.com/products/corduroy-kussenhoezen-set-van-2-zacht-luxe-sansoti'),
];

function item(homepageCollection, leafCollection, handle, sourceUrl) {
  const requiredCollections = homepageCollection === 'Kitchen & Dining'
    ? ['home-living', 'kitchen-dining', slug(leafCollection)]
    : homepageCollection === 'Rugs'
      ? ['home-living', 'rugs']
      : ['home-living', 'home-textiles', slug(leafCollection)];
  return { homepageCollection, leafCollection, handle, sourceUrl, requiredCollections };
}

function slug(value) {
  return value.toLowerCase().replaceAll('&', 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .replace('kitchen-and-dining', 'kitchen-dining')
    .replace('throws-and-blankets', 'throws-blankets')
    .replace('tableware-and-serveware', 'tableware-serveware')
    .replace('drinkware-and-barware', 'drinkware-barware')
    .replace('kitchen-storage-and-organisation', 'kitchen-storage-organisation')
    .replace('kitchen-mats-and-textiles', 'kitchen-mats-textiles');
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  requireScopes(scope, ['write_products', 'write_publications', 'write_locales', 'write_themes']);

  const before = await loadState(account.shopDomain, accessToken);
  const sourceChecks = await verifySources();
  validateState(before, false);
  const summary = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    products: PRODUCTS.map((spec) => ({
      homepageCollection: spec.homepageCollection,
      leafCollection: spec.leafCollection,
      handle: spec.handle,
      title: before.products.find((product) => product.handle === spec.handle)?.title,
      action: 'DRAFT → ACTIVE; publish to Online Store',
    })),
    locale: 'Enable and publish Polish (pl); translations are not generated by this script.',
    theme: `${before.themes.find((theme) => theme.id === NEW_THEME_ID)?.name} → ${LIVE_THEME_NAME}; publish as MAIN`,
    sourceChecks,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `home-living-launch-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(summary, null, 2));

  for (const spec of PRODUCTS) {
    const product = before.products.find((entry) => entry.handle === spec.handle);
    const source = product.metafields.nodes.find((field) => field.key === 'source_product_url');
    if (!source?.value) await setSourceMetafield(account.shopDomain, accessToken, product.id, spec.sourceUrl);
    if (product.status !== 'ACTIVE') await activateProduct(account.shopDomain, accessToken, product.id);
    if (!product.onlineStorePublished) await publishResource(account.shopDomain, accessToken, product.id, ONLINE_STORE_PUBLICATION_ID);
    const unpublishedPolandVariants = product.variants.nodes.filter((variant) => !variant.polandPublished);
    for (const variant of unpublishedPolandVariants) {
      await publishResource(account.shopDomain, accessToken, variant.id, POLAND_PUBLICATION_ID);
    }
  }

  await enableAndPublishPolish(account.shopDomain, accessToken, before.locales);
  await renameTheme(account.shopDomain, accessToken);

  const prePublish = await loadState(account.shopDomain, accessToken);
  validateState(prePublish, true);
  const polish = prePublish.locales.find((locale) => locale.locale === 'pl');
  if (!polish?.published) throw new Error('Polish locale did not become published; refusing to publish theme.');

  const theme = prePublish.themes.find((entry) => entry.id === NEW_THEME_ID);
  if (theme.role !== 'MAIN') await publishTheme(account.shopDomain, accessToken);

  const after = await loadState(account.shopDomain, accessToken);
  validateState(after, true);
  verifyLaunchState(after);
  await verifyPublicHomepage(account.shopDomain);
  const report = {
    activatedProducts: after.products.map((product) => ({ id: product.id, title: product.title, handle: product.handle, status: product.status })),
    countsByHomepageCollection: Object.fromEntries([...new Set(PRODUCTS.map((item) => item.homepageCollection))].map((name) => [name, PRODUCTS.filter((item) => item.homepageCollection === name).length])),
    polishLocale: after.locales.find((locale) => locale.locale === 'pl'),
    liveTheme: after.themes.find((entry) => entry.role === 'MAIN'),
    previousTheme: after.themes.find((entry) => entry.id === OLD_THEME_ID),
    backupDir,
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function loadState(shopDomain, accessToken) {
  const products = [];
  for (const spec of PRODUCTS) products.push(await loadProduct(shopDomain, accessToken, spec.handle));
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query LaunchState($onlineStore: ID!) {
      shopLocales { locale name primary published }
      themes(first: 20) { nodes { id name role processing } }
      collections(first: 100) {
        nodes { id title handle published: publishedOnPublication(publicationId: $onlineStore) }
      }
    }
  `, { onlineStore: ONLINE_STORE_PUBLICATION_ID });
  assertGraphQL(result);
  return { products, locales: result.data.shopLocales, themes: result.data.themes.nodes, collections: result.data.collections.nodes };
}

async function loadProduct(shopDomain, accessToken, handle) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query LaunchProduct($handle: String!, $onlineStore: ID!, $poland: ID!) {
      productByHandle(handle: $handle) {
        id title handle status vendor templateSuffix tags descriptionHtml
        onlineStorePublished: publishedOnPublication(publicationId: $onlineStore)
        collections(first: 30) { nodes { id title handle } }
        media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
        metafields(first: 100, namespace: "custom") { nodes { id key type value } }
        variants(first: 250) {
          nodes { id title sku price inventoryPolicy inventoryQuantity polandPublished: publishedOnPublication(publicationId: $poland) }
        }
      }
    }
  `, { handle, onlineStore: ONLINE_STORE_PUBLICATION_ID, poland: POLAND_PUBLICATION_ID });
  assertGraphQL(result);
  if (!result.data.productByHandle) throw new Error(`Missing product: ${handle}`);
  return result.data.productByHandle;
}

function validateState(state, expectActive) {
  for (const spec of PRODUCTS) {
    const product = state.products.find((entry) => entry.handle === spec.handle);
    const expectedStatus = expectActive ? 'ACTIVE' : ['DRAFT', 'ACTIVE'];
    if (Array.isArray(expectedStatus) ? !expectedStatus.includes(product.status) : product.status !== expectedStatus) throw new Error(`${product.handle}: unexpected status ${product.status}`);
    if (product.vendor !== 'Eideris' || product.templateSuffix !== 'home-living') throw new Error(`${product.handle}: vendor/template mismatch`);
    if (product.tags.includes('DATA-INCOMPLETE') || product.tags.some((tag) => tag.includes('Compliance Review Required'))) throw new Error(`${product.handle}: blocked workflow tag`);
    const memberships = new Set(product.collections.nodes.map((collection) => collection.handle));
    for (const handle of spec.requiredCollections) if (!memberships.has(handle)) throw new Error(`${product.handle}: missing collection ${handle}`);
    if (product.media.nodes.filter((media) => media.status === 'READY').length < 3) throw new Error(`${product.handle}: insufficient ready media`);
    if (!product.variants.nodes.length) throw new Error(`${product.handle}: no variants`);
    if (product.variants.nodes.some((variant) => variant.inventoryPolicy !== 'CONTINUE' || Number(variant.price) <= 0)) throw new Error(`${product.handle}: variant availability/price check failed`);
    const fields = new Map(product.metafields.nodes.map((field) => [field.key, field.value]));
    if (!fields.get('source_product_url')) fields.set('source_product_url', spec.sourceUrl);
    const missing = REQUIRED_METAFIELDS.filter((key) => !String(fields.get(key) || '').trim());
    if (missing.length) throw new Error(`${product.handle}: missing metafields ${missing.join(', ')}`);
    const customerText = [...fields.entries()].filter(([key]) => key !== 'source_product_url').map(([, value]) => value).join(' ');
    if (/\b(todo|tbc|unknown|placeholder|confirm before|supplier)\b/i.test(`${product.descriptionHtml} ${customerText}`)) throw new Error(`${product.handle}: ambiguous customer-facing text`);
    if (expectActive) {
      if (!product.onlineStorePublished) throw new Error(`${product.handle}: not published to Online Store`);
      if (product.variants.nodes.some((variant) => !variant.polandPublished)) throw new Error(`${product.handle}: variant missing from Poland catalog`);
    }
  }
  const neededCollections = new Set(PRODUCTS.flatMap((item) => item.requiredCollections));
  for (const handle of neededCollections) {
    const collection = state.collections.find((entry) => entry.handle === handle);
    if (!collection?.published) throw new Error(`Collection not published to Online Store: ${handle}`);
  }
}

async function verifySources() {
  const checks = [];
  for (const spec of PRODUCTS) {
    const response = await fetch(`${spec.sourceUrl}.js`);
    if (!response.ok) throw new Error(`${spec.handle}: Sansoti source returned ${response.status}`);
    const source = await response.json();
    if (!source.handle || !source.variants?.length || !source.images?.length) throw new Error(`${spec.handle}: incomplete Sansoti source`);
    checks.push({ handle: spec.handle, sourceHandle: source.handle, variants: source.variants.length, images: source.images.length, available: source.available });
  }
  return checks;
}

async function setSourceMetafield(shopDomain, accessToken, ownerId, value) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation AddLaunchSource($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) { userErrors { field message code } }
    }
  `, { metafields: [{ ownerId, namespace: 'custom', key: 'source_product_url', type: 'url', value }] });
  assertGraphQL(result);
  assertUserErrors(result.data.metafieldsSet.userErrors, 'set source metafield');
}

async function activateProduct(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation ActivateLaunchProduct($product: ProductUpdateInput!) {
      productUpdate(product: $product) { product { id status } userErrors { field message } }
    }
  `, { product: { id, status: 'ACTIVE' } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors, 'activate product');
}

async function publishResource(shopDomain, accessToken, id, publicationId) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishLaunchResource($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }
  `, { id, input: [{ publicationId }] });
  assertGraphQL(result);
  assertUserErrors(result.data.publishablePublish.userErrors, 'publish resource');
}

async function enableAndPublishPolish(shopDomain, accessToken, locales) {
  let polish = locales.find((locale) => locale.locale === 'pl');
  if (!polish) {
    const enabled = await shopifyGraphQL(shopDomain, accessToken, `
      mutation EnablePolish($locale: String!) {
        shopLocaleEnable(locale: $locale) { shopLocale { locale name primary published } userErrors { field message } }
      }
    `, { locale: 'pl' });
    assertGraphQL(enabled);
    assertUserErrors(enabled.data.shopLocaleEnable.userErrors, 'enable Polish');
    polish = enabled.data.shopLocaleEnable.shopLocale;
  }
  if (!polish.published) {
    const published = await shopifyGraphQL(shopDomain, accessToken, `
      mutation PublishPolish($locale: String!, $shopLocale: ShopLocaleInput!) {
        shopLocaleUpdate(locale: $locale, shopLocale: $shopLocale) { shopLocale { locale name primary published } userErrors { field message } }
      }
    `, { locale: 'pl', shopLocale: { published: true } });
    assertGraphQL(published);
    assertUserErrors(published.data.shopLocaleUpdate.userErrors, 'publish Polish');
  }
}

async function renameTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RenameLaunchTheme($id: ID!, $input: OnlineStoreThemeInput!) {
      themeUpdate(id: $id, input: $input) { theme { id name role } userErrors { field message } }
    }
  `, { id: NEW_THEME_ID, input: { name: LIVE_THEME_NAME } });
  assertGraphQL(result);
  assertUserErrors(result.data.themeUpdate.userErrors, 'rename theme');
}

async function publishTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation PublishLaunchTheme($id: ID!) {
      themePublish(id: $id) { theme { id name role } userErrors { code field message } }
    }
  `, { id: NEW_THEME_ID });
  assertGraphQL(result);
  assertUserErrors(result.data.themePublish.userErrors, 'publish theme');
}

function verifyLaunchState(state) {
  const live = state.themes.find((theme) => theme.role === 'MAIN');
  if (live?.id !== NEW_THEME_ID || live.name !== LIVE_THEME_NAME || live.processing) throw new Error(`Theme launch verification failed: ${JSON.stringify(live)}`);
  const old = state.themes.find((theme) => theme.id === OLD_THEME_ID);
  if (!old || old.role !== 'UNPUBLISHED') throw new Error('Previous live theme is not preserved as an unpublished rollback theme.');
  const polish = state.locales.find((locale) => locale.locale === 'pl');
  if (!polish?.published) throw new Error('Polish locale verification failed.');
}

async function verifyPublicHomepage(shopDomain) {
  for (let attempt = 1; attempt <= 12; attempt += 1) {
    const response = await fetch(`https://${shopDomain}/?_launch_check=${Date.now()}`, { redirect: 'follow' });
    const html = await response.text();
    if (response.ok && html.includes('Thoughtful pieces for a calmer home') && !/Liquid error|translation missing/i.test(html)) return;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('Public homepage did not show the new theme during verification.');
}

function requireScopes(scope, required) {
  const granted = new Set(String(scope).split(',').map((item) => item.trim()));
  const missing = required.filter((item) => !granted.has(item));
  if (missing.length) throw new Error(`Missing Shopify scopes: ${missing.join(', ')}`);
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors, action) {
  if (errors?.length) throw new Error(`${action}: ${JSON.stringify(errors)}`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
