import { createHmac } from 'node:crypto';
import { aliExpressGatewayFetch } from './network.js';

const ENDPOINT = 'https://api-sg.aliexpress.com/sync';
export const DEFAULT_FEED_NAME = 'DS_Sports-Clothing&Shoes';
const METHODS = new Set([
  'aliexpress.ds.recommend.feed.get',
  'aliexpress.ds.product.get',
  'aliexpress.ds.text.search',
  'aliexpress.ds.feedname.get',
]);

export function signRequest(params, appSecret) {
  if (!appSecret) throw new Error('ALIEXPRESS_APP_SECRET is required');
  const payload = Object.entries(params)
    .filter(([key, value]) => key !== 'sign' && value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}${value}`)
    .join('');
  return createHmac('sha256', appSecret).update(payload, 'utf8').digest('hex').toUpperCase();
}

export class AliExpressReadOnlyClient {
  constructor({ appKey, appSecret, session, fetchImpl = aliExpressGatewayFetch }) {
    if (!appKey || !appSecret || !session) {
      throw new Error('ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET and ALIEXPRESS_SESSION are required');
    }
    this.appKey = appKey;
    this.appSecret = appSecret;
    this.session = session;
    this.fetch = fetchImpl;
  }

  async request(method, businessParams) {
    if (!METHODS.has(method)) throw new Error(`Method is not allowed by the read-only client: ${method}`);
    const params = {
      method,
      app_key: this.appKey,
      session: this.session,
      sign_method: 'sha256',
      timestamp: String(Date.now()),
      format: 'json',
      v: '2.0',
      ...businessParams,
    };
    params.sign = signRequest(params, this.appSecret);
    let response;
    try {
      response = await this.fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: new URLSearchParams(params),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      const code = error?.cause?.code || error?.code || error?.name || 'unknown';
      throw new Error(`AliExpress API connection failed (${code})`);
    }
    if (!response.ok) throw new Error(`AliExpress API HTTP ${response.status}`);
    const body = await response.json();
    const apiError = body.error_response;
    if (apiError) throw new Error(`AliExpress API ${apiError.code ?? 'error'}: ${apiError.sub_code ?? apiError.msg ?? 'request failed'}`);
    const result = body[method.replaceAll('.', '_') + '_response'];
    if (!result) throw new Error('AliExpress API returned an unexpected response shape');
    if (result.rsp_code && !['0', '200'].includes(String(result.rsp_code))) {
      throw new Error(`AliExpress API ${result.rsp_code}: ${result.rsp_msg ?? 'request failed'}`);
    }
    return result;
  }

  bestsellerFeed({ categoryId, feedName = DEFAULT_FEED_NAME, page = 1, pageSize = 50 } = {}) {
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
      throw new Error('page must be positive and pageSize must be 1–50');
    }
    if (!feedName?.trim()) throw new Error('feedName is required');
    return this.request('aliexpress.ds.recommend.feed.get', {
      country: 'GB', target_currency: 'GBP', target_language: 'EN',
      feed_name: feedName.trim(), sort: 'volumeDesc', page_no: page, page_size: pageSize,
      ...(categoryId ? { category_id: String(categoryId) } : {}),
    });
  }

  feedNames() {
    return this.request('aliexpress.ds.feedname.get', {});
  }

  productDetail(productId) {
    if (!/^\d{8,20}$/.test(String(productId))) throw new Error('A numeric AliExpress product ID is required');
    return this.request('aliexpress.ds.product.get', {
      product_id: String(productId), ship_to_country: 'GB',
      target_currency: 'GBP', target_language: 'EN',
    });
  }

  textSearch({ keyword, page = 1, pageSize = 20 } = {}) {
    if (!keyword?.trim() || !Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
      throw new Error('keyword is required; page must be positive and pageSize must be 1–50');
    }
    return this.request('aliexpress.ds.text.search', {
      keyword: keyword.trim(), countryCode: 'GB', currency: 'GBP', local: 'en_GB',
      page_index: page, page_size: pageSize, sort: 'salesDesc',
    });
  }
}

export function feedProducts(response) {
  const products = response?.result?.products;
  if (Array.isArray(products)) return products;
  if (Array.isArray(products?.traffic_product_d_t_o)) return products.traffic_product_d_t_o;
  if (Array.isArray(products?.integer)) return products.integer;
  if (Array.isArray(products?.product)) return products.product;
  return [];
}
