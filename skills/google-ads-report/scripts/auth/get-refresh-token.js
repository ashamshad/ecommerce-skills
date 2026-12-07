// One-time script: run manually to mint a Google Ads OAuth refresh token.
// Usage: node get-refresh-token.js
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { OAuth2Client } from 'google-auth-library';

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../../../../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error(
    'Missing GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET in .env — create a Desktop app OAuth client in Google Cloud Console first.'
  );
  process.exit(1);
}

const server = http.createServer();

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const redirectUri = `http://127.0.0.1:${port}`;
  const oAuth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);

  const authorizeUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    // Keep reporting/mutation access for Google Ads and also allow direct,
    // country-level product controls through the Merchant API.
    scope: [
      'https://www.googleapis.com/auth/adwords',
      'https://www.googleapis.com/auth/content',
    ],
  });

  console.log('Open this URL in your browser and approve both Google Ads and Merchant Center access with the account that manages the stores:\n');
  console.log(authorizeUrl);
  console.log('\nWaiting for authorization...');

  server.on('request', async (req, res) => {
    const url = new URL(req.url, redirectUri);
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');

    if (error) {
      res.end('Authorization failed — check the terminal.');
      console.error(`Authorization denied/error: ${error}`);
      server.close(() => process.exit(1));
      return;
    }

    if (!code) {
      res.end('');
      return;
    }

    res.end('Authorized. You can close this tab and return to the terminal.');

    try {
      const { tokens } = await oAuth2Client.getToken({ code, redirect_uri: redirectUri });
      if (!tokens.refresh_token) {
        console.error(
          'No refresh_token returned. This usually means the Google account already has an active grant for this app — revoke access at https://myaccount.google.com/permissions and re-run this script.'
        );
        server.close(() => process.exit(1));
        return;
      }
      console.log('\nSuccess. Paste this into .env as GOOGLE_ADS_REFRESH_TOKEN:\n');
      console.log(tokens.refresh_token);
      server.close(() => process.exit(0));
    } catch (err) {
      console.error('Token exchange failed:', err.message);
      server.close(() => process.exit(1));
    }
  });
});
