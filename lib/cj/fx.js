const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export async function ecbRates(fetchImpl = fetch) {
  const response = await fetchImpl(ECB_URL, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`ECB rates HTTP ${response.status}`);
  const xml = await response.text();
  const date = xml.match(/<Cube\s+time=['"]([^'"]+)/)?.[1];
  const rates = { EUR: 1 };
  for (const match of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) {
    rates[match[1]] = Number(match[2]);
  }
  if (!date || !rates.USD || !rates.GBP || !rates.PLN) throw new Error('ECB rates missing date or required currencies');
  return { date, source: ECB_URL, rates };
}

export function usdTo(currency, fx) {
  if (currency === 'USD') return 1;
  if (!fx?.rates?.USD || !fx.rates[currency]) throw new Error(`No ECB rate for ${currency}`);
  return fx.rates[currency] / fx.rates.USD;
}
