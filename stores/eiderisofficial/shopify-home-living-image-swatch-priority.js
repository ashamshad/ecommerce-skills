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
const KEY = 'snippets/product-variant-options.liquid';
const MARKER = 'Eideris Home & Living image-swatch priority';

const OLD_START = `    {%- if value.swatch != blank -%}
      {% render 'swatch-input', id: input_id, name: input_name, value: value, swatch: value.swatch, product_form_id: product_form_id, checked: value.selected, visually_disabled: option_disabled, shape: block.settings.swatch_shape, help_text: help_text, additional_props: input_dataset %}
    {%- else -%}
      {%- comment -%} Eideris variant-image swatch {%- endcomment -%}
      {%- assign eideris_variant_image = blank -%}
      {%- for eideris_variant in product.variants -%}
        {%- case option.position -%}
          {%- when 1 -%}{%- assign eideris_variant_value = eideris_variant.option1 -%}
          {%- when 2 -%}{%- assign eideris_variant_value = eideris_variant.option2 -%}
          {%- when 3 -%}{%- assign eideris_variant_value = eideris_variant.option3 -%}
        {%- endcase -%}
        {%- if eideris_variant_value == value.name and eideris_variant.featured_media != blank -%}
          {%- assign eideris_variant_image = eideris_variant.featured_media.preview_image -%}
          {%- break -%}
        {%- endif -%}
      {%- endfor -%}`;

const PREVIOUS_SCOPE = `    {%- if template.suffix == 'home-living' -%}
      {%- if eideris_option_name == 'colour' or eideris_option_name == 'color' or eideris_option_name == 'kolor' -%}
        {%- for eideris_variant in product.variants -%}`;
const CURRENT_SCOPE = `    {%- assign eideris_lookup_variant_image = false -%}
    {%- if value.swatch == blank -%}
      {%- assign eideris_lookup_variant_image = true -%}
    {%- elsif template.suffix == 'home-living' -%}
      {%- if eideris_option_name == 'colour' or eideris_option_name == 'color' or eideris_option_name == 'kolor' -%}
        {%- assign eideris_lookup_variant_image = true -%}
      {%- endif -%}
    {%- endif -%}
    {%- if eideris_lookup_variant_image -%}
        {%- for eideris_variant in product.variants -%}`;
const PREVIOUS_CLOSE = `        {%- endfor -%}
      {%- endif -%}
    {%- endif -%}`;
const CURRENT_CLOSE = `        {%- endfor -%}
    {%- endif -%}`;

const NEW_START = `    {%- comment -%} ${MARKER} {%- endcomment -%}
    {%- assign eideris_variant_image = blank -%}
    {%- assign eideris_option_name = option.name | downcase | strip -%}
${CURRENT_SCOPE}
          {%- case option.position -%}
            {%- when 1 -%}{%- assign eideris_variant_value = eideris_variant.option1 -%}
            {%- when 2 -%}{%- assign eideris_variant_value = eideris_variant.option2 -%}
            {%- when 3 -%}{%- assign eideris_variant_value = eideris_variant.option3 -%}
          {%- endcase -%}
          {%- if eideris_variant_value == value.name and eideris_variant.featured_media != blank -%}
            {%- assign eideris_variant_image = eideris_variant.featured_media.preview_image -%}
            {%- break -%}
          {%- endif -%}
${CURRENT_CLOSE}
    {%- if value.swatch != blank and eideris_variant_image == blank -%}
      {% render 'swatch-input', id: input_id, name: input_name, value: value, swatch: value.swatch, product_form_id: product_form_id, checked: value.selected, visually_disabled: option_disabled, shape: block.settings.swatch_shape, help_text: help_text, additional_props: input_dataset %}
    {%- else -%}`;

function patch(source) {
  if (source.includes(MARKER)) {
    if (source.includes(NEW_START)) return source;
    const previousStart = NEW_START.replace(CURRENT_SCOPE, PREVIOUS_SCOPE).replace(CURRENT_CLOSE, PREVIOUS_CLOSE);
    if (!source.includes(previousStart)) throw new Error('Existing image-swatch priority marker has unexpected content');
    return source.replace(previousStart, NEW_START);
  }
  if (!source.includes(OLD_START) || source.indexOf(OLD_START) !== source.lastIndexOf(OLD_START)) {
    throw new Error('Expected original swatch decision block was not found exactly once');
  }
  return source.replace(OLD_START, NEW_START);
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
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected active Eideris theme is unavailable');

  const before = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY);
  const planned = patch(before);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', themeId: THEME_ID,
    key: KEY, changed: before !== planned, imagePriority: 'Home & Living Colour/Color/Kolor only' }, null, 2));
  if (!APPLY || before === planned) return;

  const backupDir = path.join(ROOT, 'backups', `home-living-image-swatch-priority-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'product-variant-options.before.liquid'), before);
  writeFileSync(path.join(backupDir, 'product-variant-options.planned.liquid'), planned);
  await putThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY, planned);
  let actual;
  for (let attempt = 0; attempt < 6; attempt++) {
    actual = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY);
    if (actual === planned) break;
    await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
  }
  if (actual !== planned) throw new Error('Live variant-option snippet differs from planned');
  console.log(JSON.stringify({ verified: true, backupDir }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
