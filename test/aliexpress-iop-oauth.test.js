import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  signIopRequest, buildAuthorizationUrl, authorizationCodeFromRedirect,
  exchangeAuthorizationCode,
} from '../lib/aliexpress/iop-oauth.js';

test('signs IOP token requests with API path and sorted parameters', () => {
  const params = { timestamp: '123', app_key: 'key', sign_method: 'sha256', code: 'abc' };
  const payload = '/auth/token/createapp_keykeycodeabcsign_methodsha256timestamp123';
  const expected = createHmac('sha256', 'secret').update(payload).digest('hex').toUpperCase();
  assert.equal(signIopRequest('/auth/token/create', params, 'secret'), expected);
});

test('authorization URL and callback use the registered HTTPS URL and state', () => {
  const redirectUri = 'https://thedrenn.com/';
  const url = new URL(buildAuthorizationUrl({ appKey: 'key', redirectUri, state: 'state123' }));
  assert.equal(url.origin, 'https://api-sg.aliexpress.com');
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(authorizationCodeFromRedirect('https://thedrenn.com/?code=abc&state=state123', { redirectUri, state: 'state123' }), 'abc');
  assert.throws(() => authorizationCodeFromRedirect('https://elsewhere.example/?code=abc&state=state123', { redirectUri, state: 'state123' }), /not the registered/);
  assert.throws(() => authorizationCodeFromRedirect('https://thedrenn.com/?code=abc&state=wrong', { redirectUri, state: 'state123' }), /state does not match/);
});

test('token exchange uses only the auth endpoint and does not expose credentials', async () => {
  let called;
  const fetchImpl = async (url, init) => {
    called = { url, init };
    return { ok: true, json: async () => ({ code: '0', access_token: 'private-token', refresh_token: 'private-refresh' }) };
  };
  const token = await exchangeAuthorizationCode({ appKey: 'key', appSecret: 'secret', code: 'code123', fetchImpl });
  assert.equal(token.access_token, 'private-token');
  assert.equal(called.url, 'https://api-sg.aliexpress.com/rest/auth/token/create');
  assert.equal(called.init.method, 'POST');
  const body = new URLSearchParams(called.init.body);
  assert.equal(body.get('code'), 'code123');
  assert.equal(body.get('app_key'), 'key');
  assert.equal(body.get('sign'), signIopRequest('/auth/token/create', Object.fromEntries([...body].filter(([key]) => key !== 'sign')), 'secret'));
  assert.ok(!String(called.init.body).includes('secret'));
});
