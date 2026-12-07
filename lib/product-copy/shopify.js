// Shopify reads and the one write used to copy products. Each function takes a
// session ({ domain, token, graphql }), so tests can pass a fake one.
import { openShopify } from '../shopify.js';

/** On the server this goes through the connections service, which only allows reads. */
export function connect(store) {
  return openShopify(store);
}

/** Throws on any GraphQL error, so a partial answer is never used. */
async function read(session, query, variables) {
  const result = await session.graphql(query, variables);
  if (result.errors?.length) {
    throw new Error(`${session.store}: ${result.errors.map((e) => e.message).join(' ').slice(0, 300)}`);
  }
  return result.data;
}

export async function readShop(session) {
  const { shop } = await read(session, '{ shop { name currencyCode myshopifyDomain } }');
  return shop;
}

const SOURCE_PRODUCT = `query SourceProduct($handle: String!) {
  productByIdentifier(identifier: { handle: $handle }) {
    id handle title descriptionHtml vendor productType tags templateSuffix
    category { id fullName }
    seo { title description }
    options { name position values }
    media(first: 100) {
      pageInfo { hasNextPage }
      nodes { id mediaContentType alt ... on MediaImage { image { url width height } } }
    }
    variantsCount { count }
    variants(first: 100) {
      nodes {
        id title price compareAtPrice sku barcode taxable inventoryPolicy inventoryQuantity
        selectedOptions { name value }
        media(first: 1) { nodes { id } }
        inventoryItem {
          tracked requiresShipping countryCodeOfOrigin harmonizedSystemCode
          measurement { weight { value unit } }
        }
      }
    }
    metafields(first: 50) { nodes { namespace key } }
  }
}`;

export async function readSourceProduct(session, handle) {
  const { productByIdentifier: p } = await read(session, SOURCE_PRODUCT, { handle });
  if (!p) return null;
  return {
    ...p,
    media: p.media.nodes,
    mediaHasMore: p.media.pageInfo.hasNextPage,
    variantsCount: p.variantsCount.count,
    variants: p.variants.nodes.map((v) => ({ ...v, media: v.media.nodes })),
    metafieldKeys: p.metafields.nodes.map((m) => `${m.namespace}.${m.key}`),
  };
}

export async function findTargetProduct(session, handle) {
  const { productByIdentifier } = await read(
    session,
    `query Existing($handle: String!) {
      productByIdentifier(identifier: { handle: $handle }) {
        id status copiedFrom: metafield(namespace: "norvello", key: "copied_from") { value }
      }
    }`,
    { handle },
  );
  return productByIdentifier
    ? { id: productByIdentifier.id, status: productByIdentifier.status, copiedFrom: productByIdentifier.copiedFrom?.value ?? null }
    : null;
}

export class UnknownResultError extends Error {}

/**
 * Creates one product. productSet has no identifier here, so it can only create, never update.
 * Throws UnknownResultError when Shopify didn't say whether it was created.
 */
export async function createProduct(session, input) {
  let result;
  try {
    result = await session.graphql(
      `mutation CopyProduct($input: ProductSetInput!) {
        productSet(synchronous: true, input: $input) {
          product { id handle }
          userErrors { field message }
        }
      }`,
      { input },
    );
  } catch (error) {
    throw new UnknownResultError(`Shopify didn't reply: ${error.message.slice(0, 200)}`);
  }
  if (result.errors?.length) {
    throw new UnknownResultError(`Shopify returned an error: ${result.errors.map((e) => e.message).join(' ').slice(0, 300)}`);
  }
  const { product, userErrors } = result.data?.productSet ?? {};
  if (product) return product;
  if (userErrors?.length) {
    const error = new Error(`Shopify rejected it: ${userErrors.map((e) => e.message).join(' ').slice(0, 300)}`);
    error.rejected = true;
    throw error;
  }
  throw new UnknownResultError("Shopify didn't say whether the product was created.");
}

export async function readCreated(session, id) {
  const { product } = await read(
    session,
    `query Created($id: ID!) {
      product(id: $id) {
        id handle title status vendor
        mediaCount { count }
        variants(first: 100) { nodes { price compareAtPrice inventoryPolicy selectedOptions { name value } inventoryItem { unitCost { amount } } } }
      }
    }`,
    { id },
  );
  if (!product) throw new Error(`${id} wasn't found after it was created.`);
  return { ...product, mediaCount: product.mediaCount.count, variants: product.variants.nodes };
}

export function adminUrl(domain, gid) {
  return `https://admin.shopify.com/store/${domain.replace(/\.myshopify\.com$/, '')}/products/${gid.split('/').pop()}`;
}

/** Reads a copy that already exists, so changes to it can be planned and checked. */
export async function readCopy(session, id) {
  const { product } = await read(
    session,
    `query Copy($id: ID!) {
      product(id: $id) {
        id handle title status descriptionHtml
        options { id name position optionValues { id name } }
        variants(first: 100) {
          nodes { id title price compareAtPrice inventoryPolicy selectedOptions { name value } }
        }
      }
    }`,
    { id },
  );
  if (!product) throw new Error(`${id} wasn't found.`);
  return { ...product, variants: product.variants.nodes };
}

function userErrorsOf(payload, what) {
  if (!payload) throw new UnknownResultError(`Shopify didn't say whether ${what} worked.`);
  if (payload.userErrors?.length) {
    throw new Error(`Shopify rejected ${what}: ${payload.userErrors.map((e) => e.message).join(' ').slice(0, 300)}`);
  }
}

/**
 * Renames options and changes compare-at prices and stock settings on one copy.
 * Each change sets a value, so sending it again after an unclear result is safe.
 */
export async function updateCopy(session, update) {
  for (const option of update.options) {
    const result = await read(
      session,
      `mutation RenameOption($productId: ID!, $option: OptionUpdateInput!, $values: [OptionValueUpdateInput!]) {
        productOptionUpdate(productId: $productId, option: $option, optionValuesToUpdate: $values) {
          userErrors { field message }
        }
      }`,
      {
        productId: update.productId,
        option: { id: option.id, name: option.after },
        values: (option.values ?? []).map(({ id, after }) => ({ id, name: after })),
      },
    );
    userErrorsOf(result.productOptionUpdate, `renaming ${option.before}`);
  }
  if (update.description) {
    const result = await read(
      session,
      `mutation UpdateDescription($product: ProductUpdateInput!) {
        productUpdate(product: $product) { userErrors { field message } }
      }`,
      { product: { id: update.productId, descriptionHtml: update.description.after } },
    );
    userErrorsOf(result.productUpdate, 'the description');
  }
  if (update.variants.length === 0) return;
  const result = await read(
    session,
    `mutation UpdateVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
    }`,
    { productId: update.productId, variants: update.variants.map(({ id, change }) => ({ id, ...change })) },
  );
  userErrorsOf(result.productVariantsBulkUpdate, 'the variant changes');
}

/** Finds the target's sales channels by name. Every name must exist. */
export async function findPublications(session, names) {
  const { publications } = await read(session, '{ publications(first: 50) { nodes { id name } } }');
  return names.map((name) => {
    const found = publications.nodes.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (!found) throw new Error(`${session.store} has no "${name}" sales channel.`);
    return found;
  });
}

/** Makes a product available on sales channels. Doing it twice changes nothing. */
export async function publishProduct(session, productId, publications) {
  const result = await read(
    session,
    `mutation Publish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
    { id: productId, input: publications.map(({ id }) => ({ publicationId: id })) },
  );
  userErrorsOf(result.publishablePublish, 'publishing');
}

/**
 * Returns the names of the given channels the product isn't available on. A Draft can be on a
 * channel without being published there yet, so this counts channels, not live listings.
 */
export async function missingPublications(session, productId, publications) {
  const { product } = await read(
    session,
    `query Channels($id: ID!) {
      product(id: $id) { resourcePublicationsV2(first: 50, onlyPublished: false) { nodes { publication { id } } } }
    }`,
    { id: productId },
  );
  const on = new Set((product?.resourcePublicationsV2.nodes ?? []).map((node) => node.publication.id));
  return publications.filter(({ id }) => !on.has(id)).map(({ name }) => name);
}
