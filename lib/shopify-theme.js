const API_VERSION = '2026-07';

function assetUrl(shopDomain, themeId, key) {
  const id = String(themeId).split('/').pop();
  const base = `https://${shopDomain}/admin/api/${API_VERSION}/themes/${id}/assets.json`;
  return key === undefined ? base : `${base}?asset[key]=${encodeURIComponent(key)}`;
}

async function parseResponse(response) {
  const body = await response.text();
  if (!body) return {};
  try { return JSON.parse(body); }
  catch { throw new Error(`Invalid Shopify theme response: HTTP ${response.status}`); }
}

export async function readThemeAsset(shopDomain, accessToken, themeId, key, optional = false) {
  const response = await fetch(assetUrl(shopDomain, themeId, key), {
    headers: { 'X-Shopify-Access-Token': accessToken },
  });
  if (optional && response.status === 404) return null;
  const json = await parseResponse(response);
  if (!response.ok || typeof json.asset?.value !== 'string') {
    throw new Error(`Could not read ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
  return json.asset.value;
}

export async function putThemeAsset(shopDomain, accessToken, themeId, key, value) {
  const response = await fetch(assetUrl(shopDomain, themeId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
    body: JSON.stringify({ asset: { key, value } }),
  });
  const json = await parseResponse(response);
  if (!response.ok || json.asset?.key !== key) {
    throw new Error(`Could not write ${key}: ${response.status} ${JSON.stringify(json.errors || json)}`);
  }
}
