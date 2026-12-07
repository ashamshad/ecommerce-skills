#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const THEME_ID = '189662101833';
const KEYS = {
  product: 'templates/product.home-living.json',
  returns: 'templates/page.refund-return-policy.json',
  guarantee: 'templates/page.product-guarantee.json',
};
const MARKER = 'One-year manufacturing-defect warranty';

const PDP_RETURNS = `<details class="eideris-product-panel">
    <summary><span>Returns &amp; Warranty</span><span class="eideris-panel-icon" aria-hidden="true">+</span></summary>
    <div class="eideris-panel-content rte">
      <p>Not completely satisfied? You have 30 days to return your purchase.</p>
      <p>We also offer a one-year warranty for manufacturing defects — giving you confidence in your purchase.</p>
      <ol class="eideris-return-steps">
        <li><span class="eideris-return-step-num" aria-hidden="true">1</span><span class="eideris-return-step-copy"><strong>Register your return</strong> Email info@eiderisofficial.com with your order number and reason for returning. We will provide the return instructions and address.</span></li>
        <li><span class="eideris-return-step-num" aria-hidden="true">2</span><span class="eideris-return-step-copy"><strong>Send your item back</strong> Pack the item securely and send it to the return address we provide. For a change-of-mind return, you pay the return postage.</span></li>
        <li><span class="eideris-return-step-num" aria-hidden="true">3</span><span class="eideris-return-step-copy"><strong>Receive your refund</strong> Once we receive and check an eligible return, we will process your refund within 5 business days. Your bank may take longer to show the payment.</span></li>
      </ol>
      <p>For a suspected manufacturing defect, contact us before returning the item. Your legal consumer rights are unaffected by the one-year warranty.</p>
    </div>
  </details>`;

const OLD_REFUND_TIMING = 'Approved voluntary-return refunds will normally be issued to the original payment method within 5–10 business days of inspection. Statutory refunds will be processed within the period required by applicable law.';
const NEW_REFUND_TIMING = 'Approved voluntary-return refunds will be initiated to the original payment method within 5 business days after we receive and inspect the return. Your bank or payment provider may take additional time to show the payment. Statutory refunds will be processed within the period required by applicable law.';

const RETURN_STEPS_STYLE = `  /* Eideris Returns & Warranty numbered circles */
  .eideris-product-panels .eideris-return-steps{display:grid;gap:16px;list-style:none;margin:16px 0 0;padding:0}
  .eideris-product-panels .eideris-return-steps li{align-items:start;display:grid;gap:12px;grid-template-columns:32px minmax(0,1fr);margin:0;padding:0}
  .eideris-product-panels .eideris-return-step-num{align-items:center;background:#502f1c;border-radius:50%;color:#fff;display:flex;flex:none;font-size:15px;font-weight:600;height:32px;justify-content:center;line-height:1;width:32px}
  .eideris-product-panels .eideris-return-step-copy{display:block;line-height:1.5;min-width:0;padding-top:3px}
  .eideris-product-panels .eideris-return-step-copy strong{color:#502f1c;display:block;font-weight:600;margin-bottom:4px}`;

const RETURNS_WARRANTY_SECTION = `<h3>${MARKER}</h3><p>For products bought directly from Eideris, we offer a voluntary one-year warranty from the date of delivery covering manufacturing defects in materials or workmanship that arise during normal household use and care. This warranty covers manufacturing defects only. It does not cover ordinary wear and tear, accidental damage, misuse, alterations or failure to follow care instructions.</p><p>To make a claim within one year of delivery, email <a href="mailto:info@eiderisofficial.com">info@eiderisofficial.com</a> with your order number, a description of the issue and photographs or video if available. Do not return the item until we give you instructions. If a manufacturing defect is confirmed, we will repair or replace the product at no cost, or refund you if neither is practical. We cover reasonable return costs when we ask for a confirmed defective item to be returned.</p><p>This voluntary warranty is separate from the 30-day change-of-mind return period and the 90-Night Bamboo Bedding Trial. It does not limit statutory rights or remedies, which may last longer than one year depending on your country or region.</p>`;

const GUARANTEE_INTRO = `<p>Eideris offers a one-year voluntary warranty against manufacturing defects on products bought directly from us. It begins on the date of delivery and covers faults in materials or workmanship that become apparent during normal household use and care.</p><p>This warranty covers manufacturing defects only. It operates alongside your rights under the consumer law applicable to your country or region, which may last longer than one year. Nothing on this page limits those statutory rights.</p>`;
const GUARANTEE_CLAIM = `<h2>3. Making a Claim</h2><p>For a claim under our one-year voluntary warranty, contact <strong>info@eiderisofficial.com</strong> within one year of delivery with your order number, a description of the problem, and clear photographs or video if available.</p><p>Original packaging is not required for a manufacturing-defect claim. Please wait for return instructions before sending the product back.</p><p>Where we confirm a covered manufacturing defect, we will repair or replace the product at no cost, or refund you if neither is practical. We will cover reasonable return costs where a confirmed defective item needs to be returned.</p><p>You may also make a claim under your applicable statutory rights. These rights are separate from this one-year voluntary warranty and may apply after the warranty ends.</p>`;

function replaceOnce(source, oldText, newText, label) {
  if (!source.includes(oldText) || source.indexOf(oldText) !== source.lastIndexOf(oldText)) {
    throw new Error(`${label}: expected exactly one original passage`);
  }
  return source.replace(oldText, newText);
}

function policySection(template, label) {
  const entries = Object.entries(template.sections || {}).filter(([, section]) => section.type === 'custom-policy' && typeof section.settings?.page_content === 'string');
  if (entries.length !== 1) throw new Error(`${label}: expected one custom policy section`);
  return entries[0][1];
}

function patchProduct(value) {
  const template = JSON.parse(value);
  const block = template.sections?.main?.blocks?.description_panels;
  if (block?.type !== 'custom_liquid') throw new Error('Missing Home & Living custom Liquid block');
  const original = block.settings.custom_liquid;
  let updated = original;
  if (!updated.includes(PDP_RETURNS)) {
    const start = updated.indexOf('  <details class="eideris-product-panel">\n    <summary><span>Returns &amp; Warranty</span>');
    if (start < 0) throw new Error('Missing Returns & Warranty dropdown');
    const closing = updated.indexOf('  </details>', start);
    if (closing < 0) throw new Error('Could not find end of Returns & Warranty dropdown');
    const end = closing + '  </details>'.length;
    updated = updated.slice(0, start) + '  ' + PDP_RETURNS + updated.slice(end);
  }
  if (!updated.includes('Eideris Returns & Warranty numbered circles')) {
    updated = replaceOnce(updated, '</style>', `${RETURN_STEPS_STYLE}\n</style>`, 'Returns step styles');
  }
  if (updated === original) return value;
  block.settings.custom_liquid = updated;
  return JSON.stringify(template, null, 2);
}

function patchReturns(value) {
  const template = JSON.parse(value);
  const section = policySection(template, 'Return policy');
  const original = section.settings.page_content;
  let html = original;
  if (!html.includes(MARKER)) {
    html = replaceOnce(html, '<h2>6. Refunds</h2>', `${RETURNS_WARRANTY_SECTION}<h2>6. Refunds</h2>`, 'Return policy warranty');
  }
  if (!html.includes(NEW_REFUND_TIMING)) {
    html = replaceOnce(html, OLD_REFUND_TIMING, NEW_REFUND_TIMING, 'Return policy refund timing');
  }
  if (html === original) return value;
  section.settings.page_content = html;
  return JSON.stringify(template, null, 2);
}

function patchGuarantee(value) {
  const template = JSON.parse(value);
  const section = policySection(template, 'Product Guarantee');
  let html = section.settings.page_content;
  if (html.includes(GUARANTEE_INTRO)) return value;
  html = replaceOnce(html,
    '<p>Eideris products are protected against manufacturing defects in accordance with the consumer laws applicable to the customer’s country or region.</p><p>This protection applies after normal household use and normal washing, provided the product has been used and cared for according to its instructions.</p>',
    GUARANTEE_INTRO, 'Product Guarantee intro');
  html = replaceOnce(html, '<li>A product that materially differs from its description</li>', '', 'Product Guarantee coverage');
  html = replaceOnce(html, '<p>Manufacturing-defect protection does not cover:</p>', '<p>The one-year voluntary warranty does not cover:</p>', 'Product Guarantee exclusions');
  html = replaceOnce(html,
    '<h2>3. Making a Claim</h2><p>Contact <strong>info@eiderisofficial.com</strong> with your order number, a description of the problem, and clear photographs or video showing the suspected defect.</p><p>Original packaging is not required for a manufacturing-defect claim.</p><p>Where a manufacturing defect is confirmed, Eideris will provide an appropriate repair, replacement, price reduction or refund and cover reasonable return costs, in accordance with applicable consumer law.</p><p>Any additional commercial guarantee expressly advertised on a product page applies alongside—not instead of—the customer’s statutory rights.</p>',
    GUARANTEE_CLAIM, 'Product Guarantee claims');
  section.settings.page_content = html;
  return JSON.stringify(template, null, 2);
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (APPLY && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');
  const themes = await shopifyGraphQL(account.shopDomain, accessToken,
    'query { themes(first: 20) { nodes { id role processing } } }');
  if (themes.errors?.length) throw new Error(JSON.stringify(themes.errors));
  const theme = themes.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected active theme is unavailable');

  const before = Object.fromEntries(await Promise.all(Object.entries(KEYS).map(async ([name, key]) =>
    [name, await readThemeAsset(account.shopDomain, accessToken, THEME_ID, key)])));
  const planned = {
    product: patchProduct(before.product),
    returns: patchReturns(before.returns),
    guarantee: patchGuarantee(before.guarantee),
  };
  const changed = Object.keys(KEYS).filter((name) =>
    JSON.stringify(JSON.parse(before[name])) !== JSON.stringify(JSON.parse(planned[name])));
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', themeId: THEME_ID, changed,
    warranty: 'one year from delivery; manufacturing defects only; statutory rights preserved' }, null, 2));
  if (!APPLY || !changed.length) return;

  const backupDir = path.join(ROOT, 'backups', `one-year-manufacturing-warranty-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  for (const name of Object.keys(KEYS)) {
    writeFileSync(path.join(backupDir, `${name}.before.json`), before[name]);
    writeFileSync(path.join(backupDir, `${name}.planned.json`), planned[name]);
  }
  for (const name of changed) {
    await putThemeAsset(account.shopDomain, accessToken, THEME_ID, KEYS[name], planned[name]);
    const actual = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEYS[name]);
    if (JSON.stringify(JSON.parse(actual)) !== JSON.stringify(JSON.parse(planned[name]))) {
      throw new Error(`Verification failed for ${KEYS[name]}`);
    }
  }
  console.log(JSON.stringify({ verified: changed, backupDir }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
