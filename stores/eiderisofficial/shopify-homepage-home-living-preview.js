#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';
import { readThemeAsset as readAsset, putThemeAsset as putAsset } from '../../lib/shopify-theme.js';

const APPLY = process.argv.includes('--apply');
const LIVE_THEME_ID = '180457505097';
const LIVE_THEME_GID = `gid://shopify/OnlineStoreTheme/${LIVE_THEME_ID}`;
const PREVIEW_THEME_NAME = 'Eideris Home & Living Preview';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SECTION_DIR = path.join(ROOT, 'theme', 'homepage', 'sections');
const HERO_IMAGE_PATH = path.join(ROOT, 'images', 'eideris-home-hero-v2.png');
const HERO_IMAGE_FILENAME = 'eideris-home-hero-v2.png';
const HERO_IMAGE_ALT = 'Calm bedroom styled with cream bedding, sage throws and natural wood furniture';
const SECTION_KEYS = [
  'sections/eideris-home-hero.liquid',
  'sections/eideris-room-grid.liquid',
  'sections/eideris-home-editorial.liquid',
  'sections/eideris-sleep-collection.liquid',
  'sections/eideris-home-service-strip.liquid',
];

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const { accessToken, scope } = await getShopifyAccessToken(
    account.shopDomain,
    credentials.clientId,
    credentials.clientSecret,
  );
  requireScopes(scope, ['write_themes', 'write_files']);

  const themesBefore = await listThemes(account.shopDomain, accessToken);
  const live = themesBefore.find((theme) => theme.id === LIVE_THEME_GID);
  if (!live || live.role !== 'MAIN') throw new Error('Configured live theme is no longer the MAIN theme; refusing to continue.');
  const existingPreview = themesBefore.find((theme) => theme.name === PREVIEW_THEME_NAME && theme.role === 'UNPUBLISHED');
  const plan = {
    mode: APPLY ? 'APPLY' : 'DRY RUN',
    liveTheme: { id: LIVE_THEME_ID, name: live.name, role: live.role },
    previewTheme: existingPreview ? { id: numericId(existingPreview.id), name: existingPreview.name, reused: true } : { name: PREVIEW_THEME_NAME, reused: false },
    liveThemeWillBePublished: false,
    homepageSections: ['Hero', 'Shop by room', 'Curated products', 'Home & Living editorial', 'Bamboo sleep collection', 'Okendo reviews', 'Brand story', 'Service assurances'],
    translationModel: 'All new customer-facing copy is stored in section settings for Shopify Translate & Adapt.',
    productRail: 'best-sellers (active products only)',
  };
  console.log(JSON.stringify(plan, null, 2));
  if (!APPLY) return;

  const liveIndexBefore = await readAsset(account.shopDomain, accessToken, LIVE_THEME_ID, 'templates/index.json');
  let preview = existingPreview;
  if (!preview) {
    preview = await duplicateTheme(account.shopDomain, accessToken);
  }
  await waitForTheme(account.shopDomain, accessToken, preview.id);
  const previewThemeId = numericId(preview.id);
  const previewIndexBefore = await readAsset(account.shopDomain, accessToken, previewThemeId, 'templates/index.json');
  await ensureHeroImage(account.shopDomain, accessToken);
  const newIndex = JSON.stringify(homepageTemplate(), null, 2);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT, 'backups', `homepage-home-living-${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, 'live-index-before.json'), liveIndexBefore);
  writeFileSync(path.join(backupDir, 'preview-index-before.json'), previewIndexBefore);
  writeFileSync(path.join(backupDir, 'preview-index-planned.json'), newIndex);
  writeFileSync(path.join(backupDir, 'plan.json'), JSON.stringify({ ...plan, previewTheme: { id: previewThemeId, name: PREVIEW_THEME_NAME } }, null, 2));

  for (const key of SECTION_KEYS) {
    const filename = key.split('/').pop();
    const value = readFileSync(path.join(SECTION_DIR, filename), 'utf8');
    await putAsset(account.shopDomain, accessToken, previewThemeId, key, value);
  }
  await putAsset(account.shopDomain, accessToken, previewThemeId, 'templates/index.json', newIndex);

  for (const key of [...SECTION_KEYS, 'templates/index.json']) {
    const expected = key === 'templates/index.json'
      ? newIndex
      : readFileSync(path.join(SECTION_DIR, key.split('/').pop()), 'utf8');
    let matches = false;
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const actual = await readAsset(account.shopDomain, accessToken, previewThemeId, key);
      matches = key.endsWith('.json')
        ? JSON.stringify(JSON.parse(actual)) === JSON.stringify(JSON.parse(expected))
        : actual.trimEnd() === expected.trimEnd();
      if (matches) break;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    if (!matches) throw new Error(`Verification failed for ${key}.`);
  }
  const liveIndexAfter = await readAsset(account.shopDomain, accessToken, LIVE_THEME_ID, 'templates/index.json');
  if (liveIndexAfter !== liveIndexBefore) throw new Error('Live homepage changed unexpectedly.');
  const themesAfter = await listThemes(account.shopDomain, accessToken);
  const verifiedPreview = themesAfter.find((theme) => numericId(theme.id) === previewThemeId);
  if (!verifiedPreview || verifiedPreview.role !== 'UNPUBLISHED') throw new Error('Preview theme is not unpublished after the update.');

  const report = {
    previewThemeId,
    previewThemeName: verifiedPreview.name,
    previewThemeRole: verifiedPreview.role,
    liveThemeUnchanged: true,
    uploadedAssets: [...SECTION_KEYS, 'templates/index.json'],
    backupDir,
    previewUrl: `https://${account.shopDomain}/?preview_theme_id=${previewThemeId}`,
  };
  writeFileSync(path.join(backupDir, 'apply-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

function homepageTemplate() {
  return {
    sections: {
      home_hero: {
        type: 'eideris-home-hero',
        settings: {
          image: `shopify://shop_images/${HERO_IMAGE_FILENAME}`,
          image_position: 'center center',
          overlay_opacity: 0,
          image_alt: HERO_IMAGE_ALT,
          text_color: '#3a2417',
          button_background: '#502f1c',
          button_text_color: '#ffffff',
          eyebrow: 'Considered comfort for every room',
          heading: 'Thoughtful pieces for a calmer home.',
          text: '<p>Soft textures, natural tones and practical details chosen to make everyday spaces feel more considered.</p>',
          button_label: 'Shop Home & Living',
          button_link: 'shopify://collections/home-living',
        },
      },
      room_grid: {
        type: 'eideris-room-grid',
        blocks: {
          bedroom: { type: 'room', settings: { image: 'shopify://shop_images/a-duvet-cover-set-of-bamboo-fabric-of-white-colour-in-a-lifestyle-type-scene.png', title: 'Bedroom', link: 'shopify://collections/bedding' } },
          bathroom: { type: 'room', settings: { image: 'shopify://shop_images/hf_20260130_061553_80c4b938-e219-4b40-95e3-31d88ce1bebf.jpg', title: 'Bathroom', link: 'shopify://collections/bathroom' } },
          kitchen: { type: 'room', settings: { image: 'shopify://shop_images/Gemini_Generated_Image_mglsctmglsctmgls_cleanup.jpg', title: 'Kitchen & Dining', link: 'shopify://collections/kitchen-dining' } },
          rugs: { type: 'room', settings: { image: 'shopify://shop_images/S9d8e61883df74f7cb476ade820b565ffp.webp', title: 'Rugs', link: 'shopify://collections/rugs' } },
          throws: { type: 'room', settings: { image: 'shopify://shop_images/15_1d307fe6-2bb5-4101-be44-8d7f639d10c7.png', title: 'Throws & Blankets', link: 'shopify://collections/throws-blankets' } },
          cushions: { type: 'room', settings: { image: 'shopify://shop_images/hf_20260914_151707_a191a343-ad23-4e8a-bacd-a93bd9a89330.png', title: 'Cushion Covers', link: 'shopify://collections/cushion-covers' } },
        },
        block_order: ['bedroom', 'bathroom', 'kitchen', 'rugs', 'throws', 'cushions'],
        settings: {
          eyebrow: 'Explore the collection',
          heading: 'Shop by room',
          text: '<p>Layer comfort, character and function throughout your home.</p>',
          color_scheme: 'scheme-1',
          padding_top: 88,
          padding_bottom: 88,
        },
      },
      curated_products: {
        type: 'featured-collection',
        settings: {
          collection: 'best-sellers', products_to_show: 4, title: 'Curated for your home', heading_size: 'h1',
          description: '<p>Customer favourites selected for comfort, quality and everyday ease.</p>', show_description: false, description_style: 'body',
          columns_desktop: 4, enable_desktop_slider: false, full_width: false, show_view_all: true, view_all_style: 'link', color_scheme: 'scheme-2',
          image_ratio: 'square', image_shape: 'default', show_secondary_image: true, show_vendor: false, show_rating: true, quick_add: 'none',
          columns_mobile: '2', swipe_on_mobile: true, padding_top: 72, padding_bottom: 72,
        },
      },
      home_editorial: {
        type: 'eideris-home-editorial',
        settings: {
          image: 'shopify://shop_images/Boho-Style_Table_Placemats.jpg', layout: 'image_first', eyebrow: 'Made for everyday living',
          heading: 'Comfort starts with the details.',
          text: '<p>From tactile textiles to practical finishing touches, every piece is chosen to bring warmth and ease to the rooms you use most.</p>',
          button_label: 'Explore Home & Living', button_link: 'shopify://collections/home-living', color_scheme: 'scheme-2', padding: 0, mobile_content_gap: 20,
        },
      },
      sleep_collection: {
        type: 'eideris-sleep-collection',
        blocks: {
          breathable: { type: 'feature', settings: { title: 'Naturally breathable', text: 'Comfort that feels fresh and light.' } },
          soft: { type: 'feature', settings: { title: 'Silky-soft finish', text: 'A smooth, gentle feel against the skin.' } },
          considered: { type: 'feature', settings: { title: 'Considered quality', text: 'Designed for lasting everyday comfort.' } },
        },
        block_order: ['breathable', 'soft', 'considered'],
        settings: {
          image: 'shopify://shop_images/ChatGPT_Image_Sep_11_2026_11_18_04_PM_1.png', eyebrow: 'Signature bamboo bedding',
          heading: 'The Eideris Sleep Collection', text: '<p>Silky-soft bedding designed for breathable, temperature-regulating comfort through every season.</p>',
          button_label: 'Shop Bamboo Bedding', button_link: 'shopify://collections/bamboo-bedding', padding: 88,
        },
      },
      customer_reviews: {
        type: 'apps',
        blocks: {
          okendo_reviews: {
            type: 'shopify://apps/okendo/blocks/reviews-carousel/bb689e69-ea70-4661-8fb7-ad24a2e23c29',
            settings: { show_heading: true, heading: 'Loved in homes like yours', badge_link: '', product: '' },
          },
        },
        block_order: ['okendo_reviews'],
        settings: { include_margins: true },
      },
      brand_story: {
        type: 'eideris-home-editorial',
        settings: {
          image: 'shopify://shop_images/eideris-packed-with-care-lifestyle.png', layout: 'text_first', eyebrow: 'The Eideris approach',
          heading: 'A home you love coming back to.',
          text: '<p>We curate inviting pieces that balance comfort, character and usefulness—so your home feels calmer, warmer and distinctly yours.</p>',
          button_label: 'About Eideris', button_link: 'shopify://pages/about-us', color_scheme: 'scheme-1', padding: 72, mobile_content_gap: 16,
        },
      },
      service_strip: {
        type: 'eideris-home-service-strip',
        blocks: {
          delivery: { type: 'service', settings: { icon: 'delivery', title: 'Free delivery', text: 'Tracked delivery on every order.' } },
          returns: { type: 'service', settings: { icon: 'returns', title: 'Easy returns', text: 'A clear and straightforward returns process.' } },
          support: { type: 'service', settings: { icon: 'support', title: 'Helpful support', text: 'Our team is here when you need us.' } },
          secure: { type: 'service', settings: { icon: 'secure', title: 'Secure checkout', text: 'Protected payments and local options.' } },
        },
        block_order: ['delivery', 'returns', 'support', 'secure'],
        settings: { accessibility_label: 'Shopping with Eideris' },
      },
    },
    order: ['home_hero', 'room_grid', 'curated_products', 'home_editorial', 'sleep_collection', 'customer_reviews', 'brand_story', 'service_strip'],
  };
}

async function ensureHeroImage(shopDomain, accessToken) {
  const existing = await shopifyGraphQL(shopDomain, accessToken, `
    query ExistingHomepageHero($query: String!) {
      files(first: 20, query: $query) {
        nodes { ... on MediaImage { id fileStatus image { url } } }
      }
    }
  `, { query: `filename:${HERO_IMAGE_FILENAME}` });
  if (existing.errors?.length) throw new Error(`Could not query hero image: ${JSON.stringify(existing.errors)}`);
  const ready = existing.data.files.nodes.find((file) => file.fileStatus === 'READY' && file.image?.url);
  if (ready) return ready;

  const bytes = readFileSync(HERO_IMAGE_PATH);
  const staged = await shopifyGraphQL(shopDomain, accessToken, `
    mutation StageHomepageHero($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }
  `, { input: [{ filename: HERO_IMAGE_FILENAME, mimeType: 'image/png', resource: 'FILE', httpMethod: 'POST', fileSize: String(bytes.length) }] });
  if (staged.errors?.length || staged.data.stagedUploadsCreate.userErrors.length) {
    throw new Error(`Could not stage hero image: ${JSON.stringify(staged.errors || staged.data.stagedUploadsCreate.userErrors)}`);
  }
  const target = staged.data.stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const parameter of target.parameters) form.append(parameter.name, parameter.value);
  form.append('file', new Blob([bytes], { type: 'image/png' }), HERO_IMAGE_FILENAME);
  const uploaded = await fetch(target.url, { method: 'POST', body: form });
  if (!uploaded.ok) throw new Error(`Hero image staged upload failed: ${uploaded.status} ${await uploaded.text()}`);

  const created = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateHomepageHero($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { ... on MediaImage { id fileStatus image { url } } }
        userErrors { field message }
      }
    }
  `, { files: [{ alt: HERO_IMAGE_ALT, contentType: 'IMAGE', originalSource: target.resourceUrl }] });
  if (created.errors?.length || created.data.fileCreate.userErrors.length) {
    throw new Error(`Could not create hero image: ${JSON.stringify(created.errors || created.data.fileCreate.userErrors)}`);
  }
  const fileId = created.data.fileCreate.files[0]?.id;
  if (!fileId) throw new Error('Shopify returned no hero image file ID.');
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      query HomepageHeroStatus($id: ID!) {
        node(id: $id) { ... on MediaImage { id fileStatus image { url } } }
      }
    `, { id: fileId });
    const file = result.data?.node;
    if (file?.fileStatus === 'READY' && file.image?.url) return file;
    if (file?.fileStatus === 'FAILED') throw new Error('Shopify failed to process the homepage hero image.');
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('Timed out waiting for Shopify to process the homepage hero image.');
}

async function duplicateTheme(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation DuplicateTheme($id: ID!, $name: String) {
      themeDuplicate(id: $id, name: $name) {
        newTheme { id name role processing }
        userErrors { field message }
      }
    }
  `, { id: LIVE_THEME_GID, name: PREVIEW_THEME_NAME });
  if (result.errors?.length) throw new Error(`Theme duplication failed: ${JSON.stringify(result.errors)}`);
  const payload = result.data?.themeDuplicate;
  if (payload?.userErrors?.length) throw new Error(`Theme duplication failed: ${JSON.stringify(payload.userErrors)}`);
  if (!payload?.newTheme?.id) throw new Error('Theme duplication returned no theme.');
  return payload.newTheme;
}

async function waitForTheme(shopDomain, accessToken, gid) {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    const themes = await listThemes(shopDomain, accessToken);
    const theme = themes.find((item) => item.id === gid);
    if (theme && !theme.processing) return theme;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error('Preview theme did not finish processing within 60 seconds.');
}

async function listThemes(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, 'query { themes(first: 50) { nodes { id name role processing } } }');
  if (result.errors?.length) throw new Error(`Could not list themes: ${JSON.stringify(result.errors)}`);
  return result.data.themes.nodes;
}

function requireScopes(scope, required) {
  const granted = new Set(String(scope).split(',').map((item) => item.trim()));
  const missing = required.filter((item) => !granted.has(item));
  if (missing.length) throw new Error(`Missing Shopify scopes: ${missing.join(', ')}`);
}

function numericId(gid) {
  return String(gid).split('/').pop();
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
