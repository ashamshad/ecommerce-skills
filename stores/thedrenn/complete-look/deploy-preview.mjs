import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../../lib/shopify.js';
import { putThemeAsset, readThemeAsset } from '../../../lib/shopify-theme.js';

const PREVIEW_NAME = 'Drenn - Complete the Look pilot';
const PILOTS = [
  {
    handle: 'skeleton-graphic-waffle-knit-sweatshirt',
    matches: [
      'wide-leg-multi-pocket-loose-fit-straight-jeans',
      'striped-panel-wide-leg-sweatpants',
      'y2k-streetwear-trainers',
      'drenn-streetwear-outerwear-gothic-fleece-jacket',
    ],
  },
  {
    handle: 'drenn-leopard-panel-baggy-barrel-sweatpants',
    matches: [
      'drenn-solid-boxy-pullover-hoodie',
      'drenn-retro-graffiti-y2k-punk-skate-sneakers',
    ],
  },
];
const SECTION_ID = 'aa_complete_the_look';
const SECTION_TYPE = 'aa-complete-the-look';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'source');

const account = getAccount('thedrenn', 'shopify');
const credentials = getCredentials('shopify', 'thedrenn');
const { accessToken } = await getShopifyAccessToken(
  account.shopDomain, credentials.clientId, credentials.clientSecret,
);

async function graphql(query, variables = {}) {
  const result = await shopifyGraphQL(account.shopDomain, accessToken, query, variables);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  return result.data;
}

const { themes, shop } = await graphql(`query {
  themes(first: 20) { nodes { id name role processing } }
  shop { primaryDomain { url } }
}`);
const mainTheme = themes.nodes.find((theme) => theme.role === 'MAIN');
if (!mainTheme) throw new Error('Main theme not found');

let previewTheme = themes.nodes.find((theme) => theme.name === PREVIEW_NAME);
if (previewTheme && previewTheme.role !== 'UNPUBLISHED') {
  throw new Error(`${PREVIEW_NAME} is not unpublished; refusing to modify it`);
}
if (!previewTheme) {
  const data = await graphql(`mutation($id: ID!, $name: String) {
    themeDuplicate(id: $id, name: $name) {
      newTheme { id name role processing }
      userErrors { field message }
    }
  }`, { id: mainTheme.id, name: PREVIEW_NAME });
  if (data.themeDuplicate.userErrors.length) {
    throw new Error(JSON.stringify(data.themeDuplicate.userErrors));
  }
  previewTheme = data.themeDuplicate.newTheme;
  if (!previewTheme || previewTheme.role !== 'UNPUBLISHED') {
    throw new Error('Theme duplication did not create an unpublished theme');
  }
  console.log(`Created unpublished theme ${previewTheme.id}`);
}

for (let attempt = 0; previewTheme.processing && attempt < 30; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const data = await graphql('query($id: ID!) { theme(id: $id) { id name role processing } }', {
    id: previewTheme.id,
  });
  previewTheme = data.theme;
}
if (previewTheme.processing) throw new Error('Preview theme is still processing');

for (const key of [
  'assets/aa-complete-the-look.css',
  'sections/aa-complete-the-look.liquid',
]) {
  const value = await readFile(path.join(root, key), 'utf8');
  await putThemeAsset(account.shopDomain, accessToken, previewTheme.id, key, value);
  console.log(`Uploaded ${key}`);
}

// Change only the section entry and its position in the copied theme.
const templateKey = 'templates/product.json';
const template = JSON.parse(await readThemeAsset(
  account.shopDomain, accessToken, previewTheme.id, templateKey,
));
template.order = template.order.filter((id) => id !== SECTION_ID);
const detailPosition = template.order.indexOf('product-information');
const reviewsPosition = template.order.indexOf('aa_reviews_list_WrUU3k');
if (detailPosition < 0 || reviewsPosition !== detailPosition + 1) {
  throw new Error('Product details and reviews are no longer adjacent; inspect the template');
}
const existingSettings = template.sections[SECTION_ID]?.settings ?? {};
template.sections[SECTION_ID] = {
  type: SECTION_TYPE,
  settings: {
    heading: 'Complete the Look',
    max_products: 4,
    background_color: '#111111',
    text_color: '#ffffff',
    ...existingSettings,
  },
};
template.order.splice(detailPosition + 1, 0, SECTION_ID);
await putThemeAsset(
  account.shopDomain, accessToken, previewTheme.id, templateKey,
  `${JSON.stringify(template, null, 2)}\n`,
);
console.log('Placed section between product details and reviews');

const definitionData = await graphql(`query {
  metafieldDefinitions(ownerType: PRODUCT, namespace: "custom", key: "complete_the_look", first: 5) {
    nodes { id namespace key type { name } }
  }
}`);
let definition = definitionData.metafieldDefinitions.nodes.find(
  (item) => item.namespace === 'custom' && item.key === 'complete_the_look',
);
if (!definition) {
  const data = await graphql(`mutation($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id namespace key type { name } }
      userErrors { field message }
    }
  }`, {
    definition: {
      name: 'Complete the Look',
      description: 'Select up to four products that form an outfit with this item.',
      namespace: 'custom',
      key: 'complete_the_look',
      ownerType: 'PRODUCT',
      type: 'list.product_reference',
      pin: true,
      access: { storefront: 'PUBLIC_READ' },
    },
  });
  if (data.metafieldDefinitionCreate.userErrors.length) {
    throw new Error(JSON.stringify(data.metafieldDefinitionCreate.userErrors));
  }
  definition = data.metafieldDefinitionCreate.createdDefinition;
  console.log(`Created product metafield definition ${definition.id}`);
}
if (definition.type.name !== 'list.product_reference') {
  throw new Error('Existing Complete the Look metafield is not a product list');
}

const previewId = previewTheme.id.split('/').at(-1);
const previewUrls = [];
for (const config of PILOTS) {
  const products = [];
  for (const handle of [config.handle, ...config.matches]) {
    const data = await graphql(`query($handle: String!) {
      productByIdentifier(identifier: { handle: $handle }) {
        id title handle status onlineStoreUrl
        metafield(namespace: "custom", key: "complete_the_look") {
          id value compareDigest
        }
      }
    }`, { handle });
    const item = data.productByIdentifier;
    if (!item || item.status !== 'ACTIVE' || !item.onlineStoreUrl) {
      throw new Error(`${handle} is missing, inactive or unpublished`);
    }
    products.push(item);
  }
  const [pilot, ...matches] = products;
  if (!pilot.metafield) {
    const data = await graphql(`mutation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id namespace key value }
        userErrors { field message }
      }
    }`, {
      metafields: [{
        ownerId: pilot.id,
        namespace: 'custom',
        key: 'complete_the_look',
        type: 'list.product_reference',
        value: JSON.stringify(matches.map((item) => item.id)),
        compareDigest: null,
      }],
    });
    if (data.metafieldsSet.userErrors.length) {
      throw new Error(JSON.stringify(data.metafieldsSet.userErrors));
    }
    console.log(`Curated matches for ${pilot.title}: ${matches.map((item) => item.title).join(', ')}`);
  } else {
    console.log(`Preserved existing merchant selection for ${pilot.title}`);
  }

  const url = new URL(`/products/${config.handle}`, shop.primaryDomain.url);
  url.searchParams.set('preview_theme_id', previewId);
  previewUrls.push({ product: pilot.title, url: url.toString() });
}
console.log(JSON.stringify({ theme: previewTheme, previewUrls }, null, 2));
