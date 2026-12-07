#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import { AliExpressReadOnlyClient, feedProducts } from '../../lib/aliexpress/read-only-client.js';

dotenv.config();

function argsOf(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!rest[i]?.startsWith('--') || !rest[i + 1]) throw new Error(`Expected --name value, got ${rest[i] ?? 'end of command'}`);
    flags[rest[i].slice(2)] = rest[i + 1];
  }
  return { command, flags };
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(rows) {
  const columns = ['captured_at', 'product_id', 'title', 'category', 'latest_volume', 'review_positive_rate', 'price_gbp', 'ship_to_days', 'supplier_url', 'product_url', 'image_url'];
  return [columns.join(','), ...rows.map(row => columns.map(column => csvCell(row[column])).join(','))].join('\n') + '\n';
}

async function main() {
  const { command, flags } = argsOf(process.argv.slice(2));
  if (!['feeds', 'feed', 'search', 'product'].includes(command)) {
    throw new Error('Usage: node stores/thedrenn/aliexpress-research.js feeds | feed [--feed-name NAME] [--category-id ID] [--pages 1-10] [--match comma,separated,terms] [--out file.csv] | search --keyword "knee high boots" [--pages 1-10] [--out file.csv] | product --id PRODUCT_ID [--out file.json]');
  }
  const client = new AliExpressReadOnlyClient({
    appKey: process.env.ALIEXPRESS_APP_KEY,
    appSecret: process.env.ALIEXPRESS_APP_SECRET,
    session: process.env.ALIEXPRESS_SESSION,
  });
  if (command === 'feeds') {
    const response = await client.feedNames();
    const envelope = response.resp_result;
    if (!['0', '200'].includes(String(envelope?.resp_code))) throw new Error(`AliExpress feed list failed: ${envelope?.resp_code ?? 'unknown'}`);
    const names = envelope?.result?.promos?.promo ?? [];
    process.stdout.write(['feed_name,product_count', ...names.map(item => `${csvCell(item.promo_name)},${csvCell(item.product_num)}`)].join('\n') + '\n');
    return;
  }
  if (command === 'product') {
    const result = await client.productDetail(flags.id);
    const output = JSON.stringify(result, null, 2) + '\n';
    if (flags.out) await writeFile(flags.out, output, { flag: 'wx' });
    else process.stdout.write(output);
    return;
  }
  const pages = Number(flags.pages ?? 1);
  if (!Number.isInteger(pages) || pages < 1 || pages > 10) throw new Error('--pages must be 1–10');
  const terms = (flags.match ?? '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const capturedAt = new Date().toISOString();
  const found = new Map();
  for (let page = 1; page <= pages; page++) {
    const response = command === 'search'
      ? await client.textSearch({ keyword: flags.keyword, page })
      : await client.bestsellerFeed({ categoryId: flags['category-id'], feedName: flags['feed-name'], page });
    if (command === 'search' && response.code && !['0', '00', '200'].includes(String(response.code))) {
      throw new Error(`AliExpress search failed: ${response.code} ${response.message ?? ''}`.trim());
    }
    const products = command === 'search'
      ? response?.data?.products?.selection_search_product ?? []
      : feedProducts(response);
    if (command === 'search' && Number(response?.data?.totalCount) === 0 && products.every(product => product.type === 'recommend')) {
      throw new Error('AliExpress returned only generic recommendations and zero keyword matches; no research CSV was written');
    }
    if (command === 'feed' && page === 1 && Number(response?.result?.total_record_count) === 0) {
      throw new Error('AliExpress feed has zero products. Run the feeds command to choose an available --feed-name; no research CSV was written');
    }
    for (const product of products) {
      const title = String(product.product_title ?? product.title ?? '');
      if (terms.length && !terms.some(term => title.toLowerCase().includes(term))) continue;
      const id = String(product.product_id ?? product.itemId ?? '');
      if (!id) continue;
      found.set(id, {
        captured_at: capturedAt,
        product_id: id,
        title,
        category: product.second_level_category_name ?? product.first_level_category_name,
        latest_volume: product.lastest_volume ?? product.orders,
        review_positive_rate: product.evaluate_rate ?? product.evaluateRate,
        price_gbp: product.target_sale_price ?? product.targetSalePrice,
        ship_to_days: product.ship_to_days,
        supplier_url: product.shop_url,
        product_url: product.product_detail_url ?? product.itemUrl,
        image_url: product.product_main_image_url ?? product.itemMainPic,
      });
    }
    if (command === 'search') {
      if (!products.length || page * Number(response?.data?.pageSize ?? 20) >= Number(response?.data?.totalCount ?? Infinity)) break;
    } else if (response?.result?.is_finished || page >= Number(response?.result?.total_page_no || Infinity)) break;
  }
  const rows = [...found.values()].sort((a, b) => Number(b.latest_volume ?? 0) - Number(a.latest_volume ?? 0));
  if (!rows.length) throw new Error('No products matched the requested filter; no research CSV was written');
  const output = csv(rows);
  if (flags.out) await writeFile(flags.out, output, { flag: 'wx' });
  else process.stdout.write(output);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
