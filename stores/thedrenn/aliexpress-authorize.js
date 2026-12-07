#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { buildAuthorizationUrl, authorizationCodeFromRedirect, exchangeAuthorizationCode } from '../../lib/aliexpress/iop-oauth.js';

const envPath = resolve(fileURLToPath(import.meta.url), '../../../.env');
dotenv.config({ path: envPath });
const redirectUri = process.env.ALIEXPRESS_REDIRECT_URI || 'https://thedrenn.com/';
const appKey = process.env.ALIEXPRESS_APP_KEY;
const appSecret = process.env.ALIEXPRESS_APP_SECRET;

async function updateEnv(updates) {
  let body = await readFile(envPath, 'utf8');
  for (const [key, value] of Object.entries(updates)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || /[\r\n]/.test(String(value))) throw new Error('Invalid environment entry');
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    body = pattern.test(body) ? body.replace(pattern, line) : `${body.trimEnd()}\n${line}\n`;
  }
  await writeFile(envPath, body, { mode: 0o600 });
}

async function main() {
  const command = process.argv[2];
  if (!['start', 'finish'].includes(command)) throw new Error('Usage: node stores/thedrenn/aliexpress-authorize.js start | finish CALLBACK_URL');
  if (!appKey || !appSecret) throw new Error('Set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET in .env first');

  if (command === 'start') {
    const state = randomBytes(24).toString('hex');
    await updateEnv({ ALIEXPRESS_OAUTH_STATE: state });
    console.log('Open this AliExpress authorization URL in your browser:');
    console.log(buildAuthorizationUrl({ appKey, redirectUri, state }));
    console.log('After authorization, copy the complete address from the Drenn page and run the finish command.');
    return;
  }

  const callbackUrl = process.argv[3];
  if (!callbackUrl || process.argv.length !== 4) throw new Error('Usage: node stores/thedrenn/aliexpress-authorize.js finish CALLBACK_URL');
  const state = process.env.ALIEXPRESS_OAUTH_STATE;
  if (!state) throw new Error('No pending OAuth state; run start first');
  const code = authorizationCodeFromRedirect(callbackUrl, { redirectUri, state });
  const token = await exchangeAuthorizationCode({ appKey, appSecret, code });
  const now = Date.now();
  await updateEnv({
    ALIEXPRESS_SESSION: token.access_token,
    ALIEXPRESS_REFRESH_TOKEN: token.refresh_token ?? '',
    ALIEXPRESS_ACCESS_EXPIRES_AT: token.expires_in ? new Date(now + Number(token.expires_in) * 1000).toISOString() : '',
    ALIEXPRESS_REFRESH_EXPIRES_AT: token.refresh_expires_in ? new Date(now + Number(token.refresh_expires_in) * 1000).toISOString() : '',
    ALIEXPRESS_OAUTH_STATE: '',
  });
  console.log('AliExpress access token saved in the ignored local .env file.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
