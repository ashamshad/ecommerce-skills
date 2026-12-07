import { createHmac } from 'node:crypto';

export const AUTHORIZE_URL = 'https://api-sg.aliexpress.com/oauth/authorize';
export const API_BASE_URL = 'https://api-sg.aliexpress.com/rest';

export function signIopRequest(apiPath, params, appSecret) {
  if (!apiPath.startsWith('/') || !appSecret) throw new Error('API path and App Secret are required');
  const payload = apiPath + Object.entries(params)
    .filter(([key, value]) => key !== 'sign' && value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}${value}`)
    .join('');
  return createHmac('sha256', appSecret).update(payload, 'utf8').digest('hex').toUpperCase();
}

export function buildAuthorizationUrl({ appKey, redirectUri, state }) {
  if (!appKey || !state || !redirectUri?.startsWith('https://')) {
    throw new Error('App Key, state, and an HTTPS callback URL are required');
  }
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: appKey,
    redirect_uri: redirectUri,
    state,
  }).toString();
  return url.toString();
}

export function authorizationCodeFromRedirect(value, { redirectUri, state }) {
  const actual = new URL(value);
  const expected = new URL(redirectUri);
  if (actual.origin !== expected.origin || actual.pathname !== expected.pathname) {
    throw new Error('The pasted URL is not the registered AliExpress callback');
  }
  if (actual.searchParams.get('state') !== state) {
    throw new Error('OAuth state does not match; start a new authorization');
  }
  if (actual.searchParams.has('error')) throw new Error('AliExpress authorization was declined or failed');
  const code = actual.searchParams.get('code');
  if (!code) throw new Error('The callback URL contains no authorization code');
  return code;
}

export async function exchangeAuthorizationCode({ appKey, appSecret, code, fetchImpl = fetch }) {
  if (!appKey || !appSecret || !code) throw new Error('App Key, App Secret, and code are required');
  const apiPath = '/auth/token/create';
  const params = {
    app_key: appKey,
    timestamp: String(Date.now()),
    sign_method: 'sha256',
    code,
  };
  params.sign = signIopRequest(apiPath, params, appSecret);
  const response = await fetchImpl(`${API_BASE_URL}${apiPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`AliExpress token endpoint returned HTTP ${response.status}`);
  const body = await response.json();
  if (String(body.code ?? '0') !== '0' || !body.access_token) {
    throw new Error(`AliExpress token exchange failed: ${body.code ?? body.type ?? 'no access token'}`);
  }
  return body;
}
