const BASE_URL = 'https://developers.cjdropshipping.com/api2.0/v1';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CjApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'CjApiError';
    this.status = status;
    this.code = code;
  }
}

export class CjClient {
  constructor({ apiKey, fetchImpl = fetch, minIntervalMs = 1100 } = {}) {
    if (!apiKey) throw new Error('CJ_API_KEY is required');
    this.apiKey = apiKey;
    this.fetch = fetchImpl;
    this.minIntervalMs = minIntervalMs;
    this.nextRequestAt = 0;
    this.queue = Promise.resolve();
    this.token = null;
    this.tokenExpiresAt = 0;
  }

  async #paced(task) {
    const run = this.queue.then(async () => {
      const delay = Math.max(0, this.nextRequestAt - Date.now());
      if (delay) await pause(delay);
      this.nextRequestAt = Date.now() + this.minIntervalMs;
      return task();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async #json(url, { method = 'GET', body, token } = {}) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      let response;
      try {
        response = await this.#paced(() => this.fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json', ...(token ? { 'CJ-Access-Token': token } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(20000),
        }));
      } catch (error) {
        if (attempt === 3) throw new CjApiError(`CJ request failed: ${error.message}`);
        await pause(1000 * 2 ** attempt);
        continue;
      }
      let result;
      try { result = await response.json(); } catch { throw new CjApiError('CJ returned invalid JSON', response.status); }
      if ((response.status === 429 || response.status >= 500) && attempt < 3) {
        await pause(1000 * 2 ** attempt);
        continue;
      }
      if (!response.ok || result.result === false || result.success === false) {
        throw new CjApiError(`CJ API error: ${result.message || response.status}`, response.status, result.code);
      }
      return result.data;
    }
    throw new CjApiError('CJ request retries exhausted');
  }

  async #accessToken() {
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;
    const data = await this.#json(`${BASE_URL}/authentication/getAccessToken`, {
      method: 'POST', body: { apiKey: this.apiKey },
    });
    if (!data?.accessToken) throw new CjApiError('CJ authentication returned no access token');
    this.token = data.accessToken;
    // CJ access tokens usually last much longer; a short local cache avoids re-authentication.
    this.tokenExpiresAt = Date.now() + 60 * 60 * 1000;
    return this.token;
  }

  async request(path, { method = 'GET', params, body } = {}) {
    const url = new URL(`${BASE_URL}${path}`);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    const token = await this.#accessToken();
    try { return await this.#json(url, { method, body, token }); }
    catch (error) {
      if (error.status !== 401) throw error;
      this.token = null;
      return this.#json(url, { method, body, token: await this.#accessToken() });
    }
  }

  async search(keyword, { size = 20, page = 1 } = {}) {
    if (typeof keyword !== 'string' || !keyword.trim() || keyword.length > 200) throw new Error('Search keyword must be 1–200 characters');
    if (!Number.isInteger(size) || size < 1 || size > 100) throw new Error('size must be 1–100');
    if (!Number.isInteger(page) || page < 1 || page > 1000) throw new Error('page must be 1–1000');
    const data = await this.request('/product/listV2', { params: { keyWord: keyword, page, size } });
    return { total: data?.totalRecords ?? 0, products: (data?.content || []).flatMap((c) => c.productList || []).map((p) => ({
      id: p.id, sku: p.sku, title: p.nameEn, imageUrl: p.bigImage,
      indicativePriceUsd: Number(p.nowPrice || p.sellPrice),
    })) };
  }

  async searchByImage(imageUrl) {
    let url;
    try { url = new URL(imageUrl); } catch { throw new Error('A public HTTPS image URL is required'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 500 ||
      /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) {
      throw new Error('A public HTTPS image URL under 500 characters is required');
    }
    const data = await this.request('/product/queryProductsByImage', { method: 'POST', body: { imageUrl: url.href } });
    return (data || []).map((p) => ({ id: p.id, sku: p.sku, title: p.nameEn,
      imageUrl: p.bigImage, material: p.materialEn, indicativePriceRangeUsd: p.sellPrice,
      category: p.category }));
  }

  async product(identifier) {
    if (!identifier || typeof identifier !== 'string') throw new Error('CJ product identifier required');
    if (!/^CJ[A-Z0-9-]+$/i.test(identifier)) return this.request('/product/query', { params: { pid: identifier } });
    try { return await this.request('/product/query', { params: { variantSku: identifier } }); }
    catch (error) {
      if (error.status !== 400 && error.status !== 404) throw error;
      return this.request('/product/query', { params: { productSku: identifier } });
    }
  }

  // Carrier tracking for a CJ shipment number, or null if CJ doesn't know it.
  // shipped = CJ shows real movement (not just "label created"/"order created")
  // and its status isn't a pre-shipment one. lastMileNumber is the hand-off
  // carrier's own number (e.g. Royal Mail GV…GB, Evri H…), once assigned.
  async trackInfo(trackNumber) {
    if (!trackNumber || typeof trackNumber !== 'string') throw new Error('trackNumber required');
    const data = await this.request('/logistic/getTrackInfo', { params: { trackNumber } });
    const x = Array.isArray(data) ? data[0] : data;
    if (!x || (!x.trackingStatus && !x.routes?.length)) return null;
    const routes = (x.routes || []).filter((r) => r.acceptTime)
      .sort((a, b) => String(a.acceptTime).localeCompare(String(b.acceptTime)));
    const moved = routes.filter((r) => !/label created|order created|warehouse is processing/i.test(r.remark || ''));
    const status = x.trackingStatus || null;
    const preShipmentStatus = /^(processing|pending|created|not ?found|no ?info)$/i.test(String(status || '').trim());
    const lastMileNumber = /^[A-Z0-9]{6,40}$/i.test(String(x.lastTrackNumber || '').trim()) && !/^updating$/i.test(x.lastTrackNumber.trim())
      ? x.lastTrackNumber.trim() : null;
    return {
      trackingNumber: x.trackingNumber || trackNumber,
      status,
      shipped: moved.length > 0 && !preShipmentStatus,
      shippedDate: moved[0]?.acceptTime?.slice(0, 10) || null,
      latestEvent: routes.at(-1) ? { time: routes.at(-1).acceptTime, place: routes.at(-1).acceptAddress || null, remark: routes.at(-1).remark } : null,
      logisticName: x.logisticName || null,
      lastMileCarrier: lastMileNumber ? (x.lastMileCarrier || '').trim() || null : null,
      lastMileNumber,
    };
  }

  async freight({ vid, destinationCountry, originCountry = 'CN', quantity = 1 }) {
    if (!vid || !/^[A-Z]{2}$/.test(destinationCountry) || !/^[A-Z]{2}$/.test(originCountry) || !Number.isInteger(quantity) || quantity < 1) {
      throw new Error('vid, ISO origin/destination countries and positive integer quantity required');
    }
    const options = await this.request('/logistic/freightCalculate', { method: 'POST', body: {
      startCountryCode: originCountry, endCountryCode: destinationCountry,
      products: [{ vid, quantity }],
    } });
    return (options || []).map((o) => ({
      service: o.logisticName, shippingUsd: Number(o.totalPostageFee ?? o.logisticPrice),
      taxUsd: Number(o.taxesFee || 0), clearanceUsd: Number(o.clearanceOperationFee || 0),
      deliveryDays: o.logisticAging,
    })).filter((o) => Number.isFinite(o.shippingUsd));
  }
}
