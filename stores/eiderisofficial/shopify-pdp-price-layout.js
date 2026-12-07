#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset, putThemeAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const THEME_ID = '189662101833';
const KEY = 'sections/main-product.liquid';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MARKER = 'Eideris PDP price layout: transparent aligned sale row';

const OLD_STYLE = `    #price-{{ section.id }} {
      background: #f8f4ef;
      border-radius: 0.6rem;
      display: inline-block;
      margin: 0.4rem 0 1rem;
      max-width: 100%;
      padding: 0.7rem 1.2rem;
    }

    #price-{{ section.id }} .price--large {
      color: #502f1c;
      font-family: var(--font-body-family);
      font-size: 2.2rem;
      font-weight: 700;
      letter-spacing: 0;
      line-height: 1.25;
    }

    #price-{{ section.id }} .price--on-sale .price-item--regular {
      color: rgba(80, 47, 28, 0.66);
      font-size: 1.5rem;
      font-weight: 400;
    }
`;

const NEW_STYLE = `    /* ${MARKER} */
    #price-{{ section.id }} {
      background: transparent;
      border: 0;
      border-radius: 0;
      display: block;
      margin: 0.4rem 0 1.1rem;
      max-width: 100%;
      padding: 0;
    }

    #price-{{ section.id }} .price {
      align-items: center;
      column-gap: 1rem;
      display: flex;
      flex-wrap: wrap;
      font-family: var(--font-body-family);
      letter-spacing: 0;
      line-height: 1.2;
      row-gap: 0.5rem;
    }

    #price-{{ section.id }} .price__container {
      align-items: center;
      display: flex;
      min-width: 0;
    }

    #price-{{ section.id }} .price--on-sale .price__sale {
      align-items: baseline;
      column-gap: 0.9rem;
      display: flex;
      flex-wrap: wrap;
      row-gap: 0.2rem;
    }

    #price-{{ section.id }} .price__sale > .price-item--sale {
      order: 1;
    }

    #price-{{ section.id }} .price__sale > span:not(.visually-hidden):not(.price-item--sale) {
      order: 2;
    }

    #price-{{ section.id }} .price__sale > span:not(.visually-hidden) {
      align-items: baseline;
      display: inline-flex;
    }

    #price-{{ section.id }} .price .price-item {
      margin: 0;
      white-space: nowrap;
    }

    #price-{{ section.id }} .price--large .price-item--sale,
    #price-{{ section.id }} .price--large .price__regular .price-item--regular {
      color: #502f1c;
      font-size: 2.4rem;
      font-weight: 700;
      letter-spacing: -0.025em;
      line-height: 1.15;
    }

    #price-{{ section.id }} .price--on-sale .price-item--regular {
      color: #83776d;
      font-size: 1.45rem;
      font-weight: 400;
      letter-spacing: 0;
      line-height: 1.2;
      text-decoration: line-through;
    }

    #price-{{ section.id }} .price--on-sale .price__badge-sale {
      align-items: center;
      align-self: center;
      background: #edf3ee;
      border: 1px solid #d6e3d8;
      border-radius: 999px;
      box-shadow: none;
      color: #365443;
      display: inline-flex;
      font-size: 1.05rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      line-height: 1;
      margin: 0;
      padding: 0.5rem 0.8rem;
      white-space: nowrap;
    }

    @media screen and (max-width: 749px) {
      #price-{{ section.id }} .price {
        column-gap: 0.7rem;
      }

      #price-{{ section.id }} .price--on-sale .price__sale {
        column-gap: 0.7rem;
      }

      #price-{{ section.id }} .price--large .price-item--sale,
      #price-{{ section.id }} .price--large .price__regular .price-item--regular {
        font-size: 2.15rem;
      }

      #price-{{ section.id }} .price--on-sale .price-item--regular {
        font-size: 1.3rem;
      }
    }
`;

function patch(source) {
  if (source.includes(MARKER)) {
    if (!source.includes(NEW_STYLE)) throw new Error('Price layout marker exists with unexpected content');
    return source;
  }
  if (source.split(OLD_STYLE).length !== 2) throw new Error('Expected exactly one previous Eideris price style block');
  return source.replace(OLD_STYLE, NEW_STYLE);
}

async function pageCheck(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`PDP HTTP ${response.status}: ${url}`);
  const html = await response.text();
  const priceBlock = html.match(/<div id="price-[^\"]+" role="status"[\s\S]*?<\/div>\s*<div[^>]*>\s*<form/)?.[0] || '';
  return { url, stylePresent: html.includes(MARKER), creamStyleAbsent: !html.includes('background: #f8f4ef;'),
    salePrice: /price-item--sale/.test(priceBlock), compareAtPrice: /<s class="price-item price-item--regular">/.test(priceBlock),
    badge: /price__badge-sale/.test(priceBlock), liquidError: /Liquid error/i.test(html) };
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  if (APPLY && !scope.split(',').includes('write_themes')) throw new Error('Missing write_themes scope');
  const themes = await shopifyGraphQL(account.shopDomain, accessToken, 'query { themes(first: 20) { nodes { id role processing } } }');
  if (themes.errors?.length) throw new Error(JSON.stringify(themes.errors));
  const theme = themes.data.themes.nodes.find((item) => item.id.endsWith(`/${THEME_ID}`));
  if (theme?.role !== 'MAIN' || theme.processing) throw new Error('Expected live Eideris theme is unavailable');
  const before = await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY);
  const planned = patch(before);
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', themeId: THEME_ID, asset: KEY, changed: planned !== before }, null, 2));
  if (!APPLY || planned === before) return;
  const backupDir = path.join(ROOT, 'backups', `pdp-price-layout-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'main-product.before.liquid'), before);
  writeFileSync(path.join(backupDir, 'main-product.planned.liquid'), planned);
  await putThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY, planned);
  let assetVerified = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (await readThemeAsset(account.shopDomain, accessToken, THEME_ID, KEY) === planned) { assetVerified = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
  if (!assetVerified) throw new Error('Live theme asset verification failed');
  let pages;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    pages = await Promise.all([
      pageCheck('https://eiderisofficial.com/products/blue-striped-cotton-towel?country=GB'),
      pageCheck('https://eiderisofficial.com/pl/products/blue-striped-cotton-towel?country=PL'),
      pageCheck('https://eiderisofficial.com/products/bamboo-sheet-set?country=GB'),
    ]);
    if (pages.every((page) => page.stylePresent && page.creamStyleAbsent && page.salePrice && page.compareAtPrice && page.badge && !page.liquidError)) break;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
  writeFileSync(path.join(backupDir, 'verification.json'), JSON.stringify(pages, null, 2));
  if (!pages.every((page) => page.stylePresent && page.creamStyleAbsent && page.salePrice && page.compareAtPrice && page.badge && !page.liquidError)) throw new Error('Public PDP verification failed');
  console.log(JSON.stringify({ backupDir, verified: pages }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
