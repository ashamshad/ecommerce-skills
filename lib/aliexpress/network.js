import https from 'node:https';
import { Resolver } from 'node:dns/promises';

const API_HOST = 'api-sg.aliexpress.com';
const FALLBACK_DNS = '1.1.1.1';

async function requestWithResolvedIp(url, init) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.hostname !== API_HOST) {
    throw new Error('DNS fallback is restricted to the AliExpress API gateway');
  }
  const resolver = new Resolver();
  resolver.setServers([FALLBACK_DNS]);
  const addresses = await resolver.resolve4(API_HOST);
  if (!addresses.length) throw new Error('AliExpress API host has no IPv4 address');
  const body = String(init.body ?? '');
  return new Promise((resolve, reject) => {
    const req = https.request(target, {
      method: init.method,
      headers: { ...init.headers, 'Content-Length': Buffer.byteLength(body) },
      signal: init.signal,
      lookup: (_hostname, options, callback) => {
        if (options.all) callback(null, [{ address: addresses[0], family: 4 }]);
        else callback(null, addresses[0], 4);
      },
    }, response => {
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 20_000_000) {
          req.destroy(new Error('AliExpress API response exceeded 20 MB'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 300,
          status: response.statusCode,
          json: async () => JSON.parse(raw),
        });
      });
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function aliExpressGatewayFetch(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!['ENOTFOUND', 'EAI_AGAIN'].includes(error?.cause?.code)) throw error;
    return requestWithResolvedIp(url, init);
  }
}
