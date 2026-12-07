#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset as readAsset, putThemeAsset as putAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ASSET_KEYS = {
  returns: 'templates/page.refund-return-policy.json',
  shipping: 'templates/page.shipping-policy.json',
  terms: 'templates/page.terms-conditions.json',
  guarantee: 'templates/page.product-guarantee.json',
};

const RETURNS_HTML = `<p>We want you to feel comfortable ordering from Eideris. Different return conditions apply depending on whether you are using our voluntary Bamboo Bedding trial, making a standard change-of-mind return, or reporting a faulty product.</p><p>Nothing in this policy limits the mandatory consumer rights available in your country or region.</p><h2>1. 90-Night Bamboo Bedding Trial</h2><p>Eligible Bamboo Bedding products displaying the “90-Night Comfort Trial” may be opened, washed and used at home for up to 90 calendar days after delivery.</p><p>To qualify:</p><ul><li>The product must have been used only for a reasonable household trial.</li><li>All washing and care instructions must have been followed.</li><li>Complete sets must be returned with every included piece.</li><li>The product must be reasonably clean and safe to handle.</li><li>You must provide your order number or other valid proof of purchase.</li></ul><p>The trial does not cover accidental damage, stains, strong odours, contamination, pet damage, alterations, improper washing, bleach, excessive heat or use beyond a reasonable household trial.</p><p>Customers are responsible for the direct cost of returning products under the voluntary 90-night trial, unless applicable law requires otherwise.</p><h2>2. Standard 30-Day Returns</h2><p>Products that do not display the 90-Night Comfort Trial may be returned within 30 calendar days of delivery.</p><p>Standard change-of-mind returns must be unused, unwashed, complete and in their original condition, with labels attached where applicable. Original packaging should be included where reasonably possible.</p><p>Customers are responsible for return shipping costs for standard change-of-mind returns.</p><h2>3. Statutory Cancellation Rights</h2><p>Customers in certain countries or regions may have a statutory right to cancel an online purchase within a specified period after delivery.</p><p>Where such rights apply, Eideris will honour the cancellation period, refund requirements and other protections required by the applicable consumer law. Customers remain responsible for direct return costs where permitted by law and where they were informed of this responsibility before purchasing.</p><p>Any standard outbound delivery charge will be refunded when required by applicable law. Additional charges for premium or expedited delivery are not refundable beyond the cost of standard delivery unless legally required.</p><h2>4. How to Start a Return</h2><p>Before returning anything, email <strong>info@eiderisofficial.com</strong> with:</p><ul><li>Your order number</li><li>The product you wish to return</li><li>The reason for the return</li><li>Clear photographs or video if the product is damaged, defective or incorrect</li></ul><p>Once the return is approved, we will provide the appropriate return address and instructions. The return address may differ from our registered office or the original dispatch location. Do not send products to our registered office or another address without receiving return instructions.</p><p>Returns should be sent using a tracked service. Please retain the postage receipt and tracking information until the return has been completed.</p><h2>5. Damaged, Defective or Incorrect Products</h2><p>If a product arrives damaged, is incorrectly supplied, is misdescribed or develops a suspected manufacturing defect, contact us as soon as reasonably possible.</p><p>Products do not need to remain unused or unwashed for a manufacturing-defect claim. We recognise that some defects only become apparent through normal use or after washing.</p><p>Where a fault is confirmed, Eideris will provide an appropriate repair, replacement, price reduction or refund and will cover reasonable return costs, as required by applicable consumer law.</p><p>Please do not return a faulty product until we provide instructions.</p><h2>6. Refunds</h2><p>Once your return has been received and inspected, we will notify you of the outcome.</p><p>Approved voluntary-return refunds will normally be issued to the original payment method within 5–10 business days of inspection. Statutory refunds will be processed within the period required by applicable law.</p><p>Complete sets and bundles must be returned in full to qualify for a full product refund. Any discount applied to the original order will be reflected in the refund.</p><h2>7. Exchanges</h2><p>Contact us if you require a different size or colour. Depending on availability and the destination market, we may offer a replacement, store credit or refund after the original product has been received and approved.</p><p>Any replacement sent internationally may be treated as a new shipment for customs and tax purposes.</p><h2>8. Non-Returnable Products</h2><p>The following are excluded from our voluntary return programmes:</p><ul><li>Gift cards</li><li>Personalised or custom-made products</li><li>Products clearly identified as final sale before purchase</li><li>Products damaged through misuse, accidental damage or improper care</li><li>Sealed hygiene-sensitive products after the seal has been broken, where the applicable law permits this exclusion</li></ul><p>These exclusions do not affect mandatory rights concerning faulty, damaged, incorrect or misdescribed products.</p><h2>9. Order Cancellations</h2><p>Orders may be cancelled before processing or dispatch. Contact us as soon as possible after ordering.</p><p>If an order has already been dispatched, it cannot normally be cancelled in transit. You may request a return after delivery under the applicable section of this policy.</p><h2>10. Contact Us</h2><p>For questions about returns, refunds or exchanges, contact:</p><p><strong>Email:</strong> <a href="mailto:info@eiderisofficial.com">info@eiderisofficial.com</a><br><strong>Website:</strong> <a href="https://eiderisofficial.com/">https://eiderisofficial.com/</a></p>`;

const SHIPPING_HTML = `<p>Eideris ships Bedding and Home & Living products to the countries and regions available at checkout.</p><h2>1. Order Processing</h2><p>Orders are normally processed within 1–3 business days, excluding weekends and public holidays.</p><p>Once an order has been dispatched, we will send a confirmation email containing the available tracking information.</p><p>Processing may take longer during unusually busy periods. If a significant delay affects your order, we will contact you using the details provided at checkout.</p><h2>2. Delivery Availability and Cost</h2><p>Available delivery services and any applicable charges are displayed at checkout for the customer’s destination.</p><p>Where free standard delivery is advertised for your location, it will be provided without a minimum order value unless a different condition is clearly shown before checkout.</p><h2>3. Estimated Delivery Times</h2><p>Our average delivery timing is:</p><ul><li><strong>Order processing:</strong> 1–3 business days</li><li><strong>Transit after dispatch:</strong> 3–12 business days</li><li><strong>Estimated total:</strong> approximately 4–15 business days</li></ul><p>Most orders arrive within approximately 7 business days after dispatch. Actual timing can vary depending on the destination, carrier, seasonal demand and customs clearance.</p><p>Delivery dates are estimates rather than guarantees unless a guaranteed service is expressly identified.</p><h2>4. Tracking</h2><p>Where tracking is available, a tracking link will be sent after dispatch. Tracking information may take up to 24 hours to update.</p><p>Contact <strong>info@eiderisofficial.com</strong> if tracking has not appeared or your parcel is substantially overdue.</p><h2>5. Duties, Taxes and Customs</h2><p>Depending on the destination and checkout service, applicable duties and taxes may be included in the displayed price or calculated and collected during checkout.</p><p>If charges are not collected at checkout and the customer may be responsible for import charges upon delivery, this will be disclosed where reasonably possible and as required by applicable law.</p><p>Customers using Shopify Managed Markets should not normally be asked to pay duties or taxes again on delivery when those amounts were included or collected at checkout.</p><p>Customs inspections may occasionally delay an international shipment.</p><h2>6. Incorrect Addresses</h2><p>Customers should check their delivery details carefully before placing an order. Contact us immediately if an address needs to be corrected.</p><p>Additional shipping costs caused by an incorrect or incomplete address may be charged to the customer where permitted by law and where Eideris cannot correct the address before dispatch.</p><h2>7. Lost, Damaged or Delayed Parcels</h2><p>If your order is lost or arrives damaged, contact us with your order number and any supporting photographs.</p><p>Eideris remains responsible for the order until it is delivered to the customer or an authorised recipient, except where the customer independently arranged a carrier that was not offered by Eideris or where applicable law provides otherwise.</p><p>We will investigate the shipment and provide an appropriate replacement or refund where required.</p><h2>8. Order Cancellations</h2><p>Orders may be cancelled before processing or dispatch. Contact us as soon as possible after ordering.</p><p>If an order has already been dispatched, it cannot normally be cancelled in transit. You may request a return after delivery under our Refund & Return Policy.</p>`;

const GUARANTEE_HTML = `<p>Eideris products are protected against manufacturing defects in accordance with the consumer laws applicable to the customer’s country or region.</p><p>This protection applies after normal household use and normal washing, provided the product has been used and cared for according to its instructions.</p><h2>1. Manufacturing Defects</h2><p>Depending on the product and circumstances, a manufacturing defect may include:</p><ul><li>Defective or incomplete stitching</li><li>Seams that separate prematurely</li><li>Faulty buttons, zips or fastenings</li><li>Fabric that tears prematurely during normal use</li><li>Structural faults affecting the product’s intended use</li><li>A product that materially differs from its description</li></ul><p>A manufacturing defect is determined according to the product’s age, expected lifespan, usage and care history.</p><h2>2. What Is Not Covered</h2><p>Manufacturing-defect protection does not cover:</p><ul><li>Normal wear and tear</li><li>Gradual colour fading or ordinary fabric ageing</li><li>Pilling caused by repeated friction</li><li>Accidental cuts, tears, burns or stains</li><li>Pet damage</li><li>Damage caused by bleach, excessive heat or unsuitable cleaning products</li><li>Failure to follow the supplied care instructions</li><li>Alterations or unauthorised repairs</li><li>Commercial or non-household use unless expressly approved</li></ul><p>These exclusions will not be applied where doing so would restrict a mandatory statutory right.</p><h2>3. Making a Claim</h2><p>Contact <strong>info@eiderisofficial.com</strong> with your order number, a description of the problem, and clear photographs or video showing the suspected defect.</p><p>Original packaging is not required for a manufacturing-defect claim.</p><p>Where a manufacturing defect is confirmed, Eideris will provide an appropriate repair, replacement, price reduction or refund and cover reasonable return costs, in accordance with applicable consumer law.</p><p>Any additional commercial guarantee expressly advertised on a product page applies alongside—not instead of—the customer’s statutory rights.</p>`;

function policyTemplate(sectionId, title, content) {
  return JSON.stringify({
    sections: {
      main: { type: 'main-page', disabled: true, settings: { padding_top: 28, padding_bottom: 28 } },
      [sectionId]: {
        type: 'custom-policy',
        name: 'Policy Container',
        settings: { page_title: title, page_content: content },
      },
    },
    order: ['main', sectionId],
  }, null, 2);
}

function updateExistingPolicyTemplate(raw, title, content) {
  const template = JSON.parse(raw);
  const section = Object.values(template.sections).find((item) => item.type === 'custom-policy');
  if (!section?.settings || typeof section.settings.page_content !== 'string') {
    throw new Error('Expected custom-policy section was not found.');
  }
  section.name = 'Policy Container';
  section.settings.page_title = title;
  section.settings.page_content = content;
  return JSON.stringify(template, null, 2);
}

function replaceSection(html, startHeading, endHeading, replacement) {
  const start = html.indexOf(`<h2><strong>${startHeading}.`);
  const end = html.indexOf(`<h2><strong>${endHeading}.`, start + 1);
  if (start < 0 || end < 0) throw new Error(`Could not locate Terms sections ${startHeading}–${endHeading}.`);
  return html.slice(0, start) + replacement + html.slice(end);
}

function updateTermsTemplate(raw) {
  const template = JSON.parse(raw);
  const section = Object.values(template.sections).find((item) => item.type === 'custom-policy');
  if (!section?.settings?.page_content) throw new Error('Terms custom-policy section was not found.');
  let html = section.settings.page_content;
  html = replaceSection(html, 4, 5, '<h2><strong>4. Pricing & Payments</strong></h2><p>Prices are displayed in the currency available or selected for your market. The final price, currency, delivery charge and any taxes or duties collected by Eideris are shown before you complete checkout.</p><p>We accept the payment methods displayed at checkout. By providing payment information, you confirm that you are authorised to use the selected method.</p>');
  html = replaceSection(html, 5, 6, '<h2><strong>5. Shipping & Delivery</strong></h2><p>We offer domestic and international delivery to destinations available at checkout. Average processing time is 1–3 business days, followed by an estimated 3–12 business days in transit. These estimates are not guaranteed and may be affected by carriers, customs, seasonal demand and circumstances outside our reasonable control.</p><p>Eideris remains responsible for an order until delivery to the customer or an authorised recipient, except where the customer independently arranged a carrier not offered by Eideris or applicable law provides otherwise. Full details are set out in our Shipping Policy.</p>');
  html = replaceSection(html, 6, 7, '<h2><strong>6. Returns & Exchanges</strong></h2><p>Returns are governed by the Eideris Refund & Return Policy. Eligible Bamboo Bedding may qualify for the separately advertised 90-Night Comfort Trial. Standard change-of-mind returns, manufacturing-defect claims and statutory cancellation rights are subject to different conditions.</p><p>Customers are responsible for return shipping costs for voluntary trial and change-of-mind returns unless applicable law requires otherwise. Eideris covers reasonable return costs for confirmed damaged, defective or incorrectly supplied products.</p>');
  html = replaceSection(html, 7, 8, '<h2><strong>7. Order Cancellations</strong></h2><p>Orders may be cancelled before processing or dispatch. Contact <strong>info@eiderisofficial.com</strong> as soon as possible after ordering. If an order has already been dispatched, it cannot normally be cancelled in transit, but a return may be requested after delivery under the Refund & Return Policy.</p>');
  html = replaceSection(html, 11, 12, '<h2><strong>11. Product Guarantees</strong></h2><p>Eideris does not exclude or restrict any warranty, guarantee or consumer remedy that cannot lawfully be excluded. Products are protected against manufacturing defects and non-conformity in accordance with applicable consumer law and the Eideris Product Guarantee.</p>');
  html = replaceSection(html, 12, 13, '<h2><strong>12. Governing Law</strong></h2><p>These Terms & Conditions are governed by the laws of England and Wales. If you are a consumer residing elsewhere, this choice does not deprive you of mandatory protections or rights available under the laws of your country or region. Nothing in these Terms limits your right to use any court or dispute-resolution process available under applicable consumer law.</p>');
  section.name = 'Policy Container';
  section.settings.page_title = 'Terms & Conditions';
  section.settings.page_content = html;
  return JSON.stringify(template, null, 2);
}

async function loadState(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query GlobalPolicyState {
      themes(first: 20) { nodes { id name role processing } }
      pages(first: 100) { nodes { id title handle body templateSuffix isPublished } }
      menus(first: 50) {
        nodes { id title handle items { id title type url resourceId items { id title type url resourceId } } }
      }
    }
  `);
  assertGraphQL(result);
  const theme = result.data.themes.nodes.find((item) => item.role === 'MAIN');
  if (!theme || theme.processing) throw new Error('A ready MAIN theme was not found.');
  const assets = {};
  for (const [name, key] of Object.entries(ASSET_KEYS)) {
    assets[name] = await readAsset(shopDomain, accessToken, theme.id, key, name === 'guarantee');
  }
  return { theme, pages: result.data.pages.nodes, menus: result.data.menus.nodes, assets };
}

function buildDesired(state) {
  if (state.assets.returns.includes('One-year manufacturing-defect warranty')) {
    throw new Error('The live return policy has a newer one-year warranty. Use shopify-one-year-manufacturing-warranty.js for warranty changes; this older global-policy updater must not overwrite it.');
  }
  return {
    returns: updateExistingPolicyTemplate(state.assets.returns, 'Refund & Return Policy', RETURNS_HTML),
    shipping: updateExistingPolicyTemplate(state.assets.shipping, 'Shipping & Delivery Policy', SHIPPING_HTML),
    terms: updateTermsTemplate(state.assets.terms),
    guarantee: policyTemplate('custom_policy_guarantee', 'Product Guarantee', GUARANTEE_HTML),
  };
}

async function upsertGuaranteePage(shopDomain, accessToken, current) {
  const input = {
    title: 'Product Guarantee Page',
    handle: 'product-guarantee',
    body: '',
    templateSuffix: 'product-guarantee',
    isPublished: true,
  };
  const result = current
    ? await shopifyGraphQL(shopDomain, accessToken, `
        mutation UpdateGuaranteePage($id: ID!, $page: PageUpdateInput!) {
          pageUpdate(id: $id, page: $page) { page { id title handle templateSuffix isPublished } userErrors { field message } }
        }
      `, { id: current.id, page: input })
    : await shopifyGraphQL(shopDomain, accessToken, `
        mutation CreateGuaranteePage($page: PageCreateInput!) {
          pageCreate(page: $page) { page { id title handle templateSuffix isPublished } userErrors { field message } }
        }
      `, { page: input });
  assertGraphQL(result);
  const payload = current ? result.data.pageUpdate : result.data.pageCreate;
  assertUserErrors(payload.userErrors);
  return payload.page;
}

function menuItemInput(item) {
  return {
    title: item.title,
    type: item.type,
    ...(item.resourceId ? { resourceId: item.resourceId } : {}),
    ...(item.items?.length ? { items: item.items.map(menuItemInput) } : {}),
  };
}

async function updateCustomerServiceMenu(shopDomain, accessToken, menu, guaranteePage) {
  const items = menu.items.filter((item) => item.title !== 'Product Guarantee').map(menuItemInput);
  items.push({ title: 'Product Guarantee', type: 'PAGE', resourceId: guaranteePage.id });
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdatePolicyMenu($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
      menuUpdate(id: $id, title: $title, items: $items) {
        menu { id title handle items { id title type url resourceId } }
        userErrors { field message }
      }
    }
  `, { id: menu.id, title: menu.title, items });
  assertGraphQL(result);
  assertUserErrors(result.data.menuUpdate.userErrors);
}

function assertBefore(state) {
  for (const handle of ['refund-return-policy', 'shipping-policy', 'terms-conditions']) {
    const pages = state.pages.filter((item) => item.handle === handle);
    if (pages.length !== 1 || !pages[0].isPublished) throw new Error(`Expected one published page: ${handle}`);
  }
  if (!state.assets.returns.includes('90-Day Comfort Trial') && !state.assets.returns.includes('90-Night Bamboo Bedding Trial')) {
    throw new Error('Unexpected current returns template.');
  }
  if (!state.assets.shipping.includes('Shipping Time: 7–11 business days') && !state.assets.shipping.includes('3–12 business days')) {
    throw new Error('Unexpected current shipping template.');
  }
  const oldTerms = state.assets.terms.includes('State of Arizona') && state.assets.terms.includes('sold “<strong>as is');
  const newTerms = state.assets.terms.includes('laws of England and Wales') && state.assets.terms.includes('Product Guarantees');
  if (!oldTerms && !newTerms) throw new Error('Unexpected current Terms template.');
  const customerService = state.menus.find((item) => item.handle === 'customer-service');
  if (!customerService) throw new Error('Customer Service footer menu was not found.');
}

function assertAfter(state, desired) {
  for (const [name, expected] of Object.entries(desired)) {
    if (JSON.stringify(JSON.parse(state.assets[name])) !== JSON.stringify(JSON.parse(expected))) {
      throw new Error(`Asset verification failed: ${name}`);
    }
  }
  const guarantee = state.pages.find((item) => item.handle === 'product-guarantee');
  if (!guarantee || !guarantee.isPublished || guarantee.templateSuffix !== 'product-guarantee') {
    throw new Error('Product Guarantee page verification failed.');
  }
  const customerService = state.menus.find((item) => item.handle === 'customer-service');
  const links = customerService.items.filter((item) => item.title === 'Product Guarantee');
  if (links.length !== 1 || links[0].resourceId !== guarantee.id) throw new Error('Product Guarantee footer link verification failed.');
  if (!state.assets.shipping.includes('3–12 business days') || !state.assets.shipping.includes('4–15 business days')) {
    throw new Error('Sansoti-equivalent delivery estimate is missing.');
  }
  if (!state.assets.returns.includes('Products do not need to remain unused or unwashed')) {
    throw new Error('Defect-use clarification is missing.');
  }
  if (state.assets.terms.includes('State of Arizona') || state.assets.terms.includes('sold “<strong>as is')) {
    throw new Error('Conflicting Terms wording remains.');
  }
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

async function verifyPublicPages() {
  const checks = [
    ['/pages/shipping-policy', ['3–12 business days', '4–15 business days']],
    ['/pages/refund-return-policy', ['90-Night Bamboo Bedding Trial', 'Products do not need to remain unused or unwashed']],
    ['/pages/product-guarantee', ['Manufacturing Defects', 'Original packaging is not required']],
    ['/pages/terms-conditions', ['laws of England and Wales', 'Eideris Product Guarantee']],
  ];
  const results = [];
  for (const [pathname, markers] of checks) {
    const response = await fetch(`https://eiderisofficial.com${pathname}`);
    const body = await response.text();
    const ok = response.ok && markers.every((marker) => body.includes(marker));
    results.push({ pathname, status: response.status, ok });
    if (!ok) throw new Error(`Public verification failed for ${pathname}.`);
  }
  return results;
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const scopes = new Set(String(scope).split(',').map((item) => item.trim()));
  for (const required of ['write_content', 'write_themes', 'write_online_store_navigation']) {
    if (!scopes.has(required)) throw new Error(`Missing required scope: ${required}`);
  }

  const before = await loadState(account.shopDomain, accessToken);
  assertBefore(before);
  const desired = buildDesired(before);
  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    liveTheme: { id: before.theme.id, name: before.theme.name },
    changes: [
      'Replace live Refund & Return Policy with the approved global framework',
      'Replace live Shipping Policy and set delivery to 1–3 processing + 3–12 transit (4–15 total)',
      'Create and publish Product Guarantee page covering manufacturing defects',
      'Add Product Guarantee to the Customer Service footer menu',
      'Align Terms pricing, shipping, returns, cancellations, guarantees and governing law',
    ],
    preserved: ['page handles', 'existing page IDs', 'theme styling and section order', 'all unrelated menus and theme assets'],
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `global-policy-update-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'before-state.json'), JSON.stringify(before, null, 2));
  writeFileSync(path.join(backupDir, 'desired-assets.json'), JSON.stringify(desired, null, 2));
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify(plan, null, 2));

  for (const [name, key] of Object.entries(ASSET_KEYS)) {
    await putAsset(account.shopDomain, accessToken, before.theme.id, key, desired[name]);
  }
  const guaranteePage = await upsertGuaranteePage(
    account.shopDomain,
    accessToken,
    before.pages.find((item) => item.handle === 'product-guarantee'),
  );
  const customerService = before.menus.find((item) => item.handle === 'customer-service');
  await updateCustomerServiceMenu(account.shopDomain, accessToken, customerService, guaranteePage);

  const after = await loadState(account.shopDomain, accessToken);
  assertAfter(after, desired);
  const publicVerification = await verifyPublicPages();
  const report = {
    result: 'updated and verified',
    pages: ['/pages/shipping-policy', '/pages/refund-return-policy', '/pages/product-guarantee', '/pages/terms-conditions'],
    deliveryEstimate: { processing: '1–3 business days', transit: '3–12 business days', total: 'approximately 4–15 business days' },
    productGuaranteeFooterLink: true,
    publicVerification,
    backupDir,
  };
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
