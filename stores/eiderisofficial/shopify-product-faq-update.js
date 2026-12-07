#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { CURRENT_TEMPLATE_FAQS, PRODUCT_FAQS } from './product-faq-content.js';

const APPLY = process.argv.includes('--apply');
const API_VERSION = '2026-07';
const THEME_ID = '180457505097';
const THEME_NAME = 'Eideris Official by Aaiydh';
const TEMPLATE_SUFFIX = 'eiderisofficial-pdp';
const TEMPLATE_KEY = `templates/product.${TEMPLATE_SUFFIX}.json`;
const SECTION_KEY = 'sections/faq-section.liquid';
const FAQ_SECTION_ID = 'faq_section_3gc9pT';
const METAFIELD_NAMESPACE = 'custom';
const METAFIELD_KEY = 'product_faqs';
const EXPECTED_PRODUCTS = 16;

const SECTION_PREFIX = `{% assign product_faqs = product.metafields.custom.product_faqs.value %}
{% if product_faqs != blank %}
  <section class="faq-section" id="FaqSection-{{ section.id }}" data-faq-section>
    <h2>Frequently Asked Questions</h2>

    <div class="faq-list">
      {% for faq in product_faqs %}
        {% assign answer_id = 'FaqAnswer-' | append: section.id | append: '-' | append: forloop.index %}
        <div class="faq-item">
          <button
            class="faq-question"
            type="button"
            aria-expanded="false"
            aria-controls="{{ answer_id }}"
          >
            <span>{{ faq.question | escape }}</span>
            <span class="faq-icon" aria-hidden="true">+</span>
          </button>
          <div id="{{ answer_id }}" class="faq-answer" hidden>
            <p>{{ faq.answer | escape | newline_to_br }}</p>
          </div>
        </div>
      {% endfor %}
    </div>
  </section>

  <script>
    (() => {
      const faqSection = document.getElementById('FaqSection-{{ section.id }}');
      if (!faqSection || faqSection.dataset.initialized === 'true') return;
      faqSection.dataset.initialized = 'true';

      faqSection.querySelectorAll('.faq-question').forEach((button) => {
        button.addEventListener('click', () => {
          const isOpen = button.getAttribute('aria-expanded') === 'true';

          faqSection.querySelectorAll('.faq-question').forEach((otherButton) => {
            otherButton.setAttribute('aria-expanded', 'false');
            otherButton.querySelector('.faq-icon').textContent = '+';
            document.getElementById(otherButton.getAttribute('aria-controls')).hidden = true;
          });

          if (!isOpen) {
            button.setAttribute('aria-expanded', 'true');
            button.querySelector('.faq-icon').textContent = '–';
            document.getElementById(button.getAttribute('aria-controls')).hidden = false;
          }
        });
      });
    })();
  </script>
{% endif %}

`;

function assertFaqContent() {
  const entries = Object.entries(PRODUCT_FAQS);
  if (entries.length !== EXPECTED_PRODUCTS) {
    throw new Error(`Expected ${EXPECTED_PRODUCTS} FAQ product sets, found ${entries.length}.`);
  }
  for (const [handle, faqs] of entries) {
    if (!Array.isArray(faqs) || faqs.length !== 5) {
      throw new Error(`${handle} must have exactly five FAQs.`);
    }
    const questions = new Set();
    for (const faq of faqs) {
      if (!faq.question?.trim() || !faq.answer?.trim()) {
        throw new Error(`${handle} contains a blank question or answer.`);
      }
      if (questions.has(faq.question)) throw new Error(`${handle} has a duplicate question.`);
      questions.add(faq.question);
    }
  }
}

async function themeAsset(shopDomain, accessToken, key) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json?asset[key]=${encodeURIComponent(key)}`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const json = await response.json();
  if (!response.ok || !json.asset?.value) {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

async function putThemeAsset(shopDomain, accessToken, key, value) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await response.json();
  if (!response.ok || !json.asset?.key) {
    throw new Error(`Could not update ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}

async function assertTheme(shopDomain, accessToken) {
  const url = `https://${shopDomain}/admin/api/${API_VERSION}/themes.json`;
  const response = await fetch(url, { headers: { 'X-Shopify-Access-Token': accessToken } });
  const json = await response.json();
  const theme = json.themes?.find((item) => String(item.id) === THEME_ID);
  if (!response.ok || !theme || theme.role !== 'main' || theme.name !== THEME_NAME) {
    throw new Error(`Theme safety check failed: ${JSON.stringify(theme || json.errors || json)}`);
  }
  return theme;
}

function parseTemplate(raw) {
  const json = raw.replace(/^\/\*[\s\S]*?\*\//, '').trim();
  return JSON.parse(json);
}

function assertCurrentTemplateFaqs(template) {
  const section = template.sections?.[FAQ_SECTION_ID];
  if (!section || section.type !== 'faq-section' || section.disabled) {
    throw new Error('Expected active FAQ section was not found in the PDP template.');
  }
  const current = Object.values(section.blocks || {}).map((block) => ({
    question: block.settings?.question,
    answer: block.settings?.answer,
  }));
  if (JSON.stringify(current) !== JSON.stringify(CURRENT_TEMPLATE_FAQS)) {
    throw new Error('The live template FAQ copy no longer matches the approved before-state.');
  }
}

async function getAffectedProducts(shopDomain, accessToken) {
  const query = `
    query ProductFaqTargets {
      products(first: 100, sortKey: TITLE) {
        nodes {
          id
          title
          handle
          status
          templateSuffix
          faq: metafield(namespace: "${METAFIELD_NAMESPACE}", key: "${METAFIELD_KEY}") {
            id
            type
            value
          }
        }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, query);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const products = result.data.products.nodes.filter(
    (product) => product.templateSuffix === TEMPLATE_SUFFIX
  );
  if (products.length !== EXPECTED_PRODUCTS) {
    throw new Error(`Expected ${EXPECTED_PRODUCTS} products on ${TEMPLATE_SUFFIX}, found ${products.length}.`);
  }
  const byHandle = new Map(products.map((product) => [product.handle, product]));
  for (const handle of Object.keys(PRODUCT_FAQS)) {
    const product = byHandle.get(handle);
    if (!product || product.status !== 'ACTIVE') {
      throw new Error(`Missing active target product ${handle}.`);
    }
    if (product.faq && product.faq.value !== JSON.stringify(PRODUCT_FAQS[handle])) {
      throw new Error(`${handle} already has different ${METAFIELD_NAMESPACE}.${METAFIELD_KEY} content.`);
    }
  }
  const unexpected = products.filter((product) => !PRODUCT_FAQS[product.handle]);
  if (unexpected.length) {
    throw new Error(`Unexpected products on template: ${unexpected.map((item) => item.handle).join(', ')}`);
  }
  return products;
}

async function ensureMetafieldDefinition(shopDomain, accessToken) {
  const query = `
    query ProductFaqDefinitions {
      metafieldDefinitions(first: 250, ownerType: PRODUCT) {
        nodes { id name namespace key type { name } }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, query);
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const existing = result.data.metafieldDefinitions.nodes.find(
    (definition) =>
      definition.namespace === METAFIELD_NAMESPACE && definition.key === METAFIELD_KEY
  );
  if (existing) {
    if (existing.type.name !== 'json') {
      throw new Error(`Existing FAQ metafield definition has type ${existing.type.name}, expected json.`);
    }
    return { definition: existing, created: false };
  }

  const mutation = `
    mutation CreateProductFaqDefinition($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id name namespace key type { name } }
        userErrors { field code message }
      }
    }
  `;
  const created = await shopifyGraphQL(shopDomain, accessToken, mutation, {
    definition: {
      name: 'Product FAQs',
      description: 'Product-specific questions and answers rendered on the Eideris PDP.',
      namespace: METAFIELD_NAMESPACE,
      key: METAFIELD_KEY,
      type: 'json',
      ownerType: 'PRODUCT',
    },
  });
  if (created.errors?.length) throw new Error(JSON.stringify(created.errors));
  const payload = created.data.metafieldDefinitionCreate;
  if (payload.userErrors?.length) throw new Error(JSON.stringify(payload.userErrors));
  return { definition: payload.createdDefinition, created: true };
}

async function setFaqMetafields(shopDomain, accessToken, products) {
  const mutation = `
    mutation SetProductFaqs($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id namespace key type value ownerType }
        userErrors { field code message }
      }
    }
  `;
  const result = await shopifyGraphQL(shopDomain, accessToken, mutation, {
    metafields: products.map((product) => ({
      ownerId: product.id,
      namespace: METAFIELD_NAMESPACE,
      key: METAFIELD_KEY,
      type: 'json',
      value: JSON.stringify(PRODUCT_FAQS[product.handle]),
    })),
  });
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
  const payload = result.data.metafieldsSet;
  if (payload.userErrors?.length) throw new Error(JSON.stringify(payload.userErrors));
  if (payload.metafields.length !== EXPECTED_PRODUCTS) {
    throw new Error(`Expected ${EXPECTED_PRODUCTS} updated metafields, received ${payload.metafields.length}.`);
  }
}

function buildSectionLiquid(current) {
  const schemaIndex = current.indexOf('{% schema %}');
  if (schemaIndex < 0) throw new Error('FAQ section schema marker was not found.');
  return `${SECTION_PREFIX}${current.slice(schemaIndex)}`;
}

function backupFiles(template, section) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `faq-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'product.eiderisofficial-pdp.json'), template);
  writeFileSync(path.join(directory, 'faq-section.liquid'), section);
  writeFileSync(path.join(directory, 'product-faq-content.json'), JSON.stringify(PRODUCT_FAQS, null, 2));
  return directory;
}

async function verifyStorefront() {
  const results = [];
  for (const [handle, faqs] of Object.entries(PRODUCT_FAQS)) {
    const url = `https://eiderisofficial.com/products/${handle}?faq_verify=${Date.now()}`;
    const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
    const html = await response.text();
    const missing = faqs.filter((faq) => !html.includes(faq.question)).map((faq) => faq.question);
    const hasOldQuestion = html.includes(CURRENT_TEMPLATE_FAQS[0].question) && handle !== 'bamboo-duvet-cover';
    results.push({ handle, status: response.status, missing, hasOldQuestion });
  }
  const failures = results.filter(
    (result) => result.status !== 200 || result.missing.length || result.hasOldQuestion
  );
  if (failures.length) throw new Error(`Storefront verification failed: ${JSON.stringify(failures)}`);
  return results;
}

async function main() {
  assertFaqContent();
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const account = getAccount('eiderisofficial', 'shopify');
  const token = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret
  );
  const scopes = new Set(token.scope?.split(',').map((value) => value.trim()) || []);
  for (const required of ['write_products', 'write_themes']) {
    if (APPLY && !scopes.has(required)) throw new Error(`Missing required scope ${required}.`);
  }

  const theme = await assertTheme(account.shopDomain, token.accessToken);
  const [templateRaw, sectionRaw, products] = await Promise.all([
    themeAsset(account.shopDomain, token.accessToken, TEMPLATE_KEY),
    themeAsset(account.shopDomain, token.accessToken, SECTION_KEY),
    getAffectedProducts(account.shopDomain, token.accessToken),
  ]);
  assertCurrentTemplateFaqs(parseTemplate(templateRaw));
  if (!sectionRaw.includes('function toggleFaq(button)')) {
    throw new Error('The live FAQ section source no longer matches the expected before-state.');
  }

  const plan = {
    mode: APPLY ? 'apply' : 'dry-run',
    theme: { id: theme.id, name: theme.name, role: theme.role },
    template: TEMPLATE_KEY,
    section: SECTION_KEY,
    metafield: `${METAFIELD_NAMESPACE}.${METAFIELD_KEY}`,
    productCount: products.length,
    faqCount: Object.values(PRODUCT_FAQS).reduce((sum, faqs) => sum + faqs.length, 0),
    products: products.map(({ title, handle }) => ({ title, handle, faqs: PRODUCT_FAQS[handle].length })),
    feedFieldsChanged: [],
  };
  console.log(JSON.stringify(plan, null, 2));

  if (!APPLY) {
    console.log('\nDry run only. Review product-faq-review.md before using --apply.');
    return;
  }

  const backupDirectory = backupFiles(templateRaw, sectionRaw);
  const definition = await ensureMetafieldDefinition(account.shopDomain, token.accessToken);
  await setFaqMetafields(account.shopDomain, token.accessToken, products);
  await putThemeAsset(
    account.shopDomain,
    token.accessToken,
    SECTION_KEY,
    buildSectionLiquid(sectionRaw)
  );

  const rereadProducts = await getAffectedProducts(account.shopDomain, token.accessToken);
  const rereadSection = await themeAsset(account.shopDomain, token.accessToken, SECTION_KEY);
  if (!rereadSection.includes('product.metafields.custom.product_faqs.value')) {
    throw new Error('Post-write theme verification failed.');
  }
  for (const product of rereadProducts) {
    if (product.faq?.value !== JSON.stringify(PRODUCT_FAQS[product.handle])) {
      throw new Error(`Post-write metafield verification failed for ${product.handle}.`);
    }
  }
  const storefront = await verifyStorefront();
  console.log(
    JSON.stringify(
      {
        status: 'complete',
        backupDirectory,
        metafieldDefinition: definition,
        verifiedProducts: rereadProducts.length,
        verifiedStorefrontPages: storefront.length,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
