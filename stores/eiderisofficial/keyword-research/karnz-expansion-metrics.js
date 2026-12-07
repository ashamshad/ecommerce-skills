import { GoogleAdsApi, enums } from 'google-ads-api';
import { getCredentials, getAccount } from '../../../lib/config.js';

const collections = {
  'Cozy Layers': [
    'throw blanket', 'fleece blanket', 'waffle blanket', 'cotton blanket',
    'muslin blanket', 'faux fur blanket', 'chunky knit blanket', 'weighted blanket',
    'bedspread', 'coverlet', 'quilted bedspread', 'sofa throw',
    'knit throw blanket', 'chenille throw blanket', 'quilted throw blanket',
    'wearable blanket', 'sherpa blanket', 'cooling blanket', 'bamboo blanket',
    'bed runner',
  ],
  'Sleep Environment': [
    'blackout curtains', 'thermal curtains', 'soundproof curtains',
    'blackout curtain panels', 'linen curtains', 'velvet curtains',
    'sheer curtains', 'bedroom curtains', 'curtain tiebacks',
    'magnetic curtain tiebacks', 'curtain holdbacks', 'blackout window film',
    'bed canopy', 'window valance', 'blackout blinds', 'roman shades',
    'curtain clips', 'window privacy film', 'draft stopper', 'door draft stopper',
  ],
  'Bath Retreat': [
    'bath mat', 'bathroom rug', 'memory foam bath mat', 'cotton bath mat',
    'stone bath mat', 'bamboo bath mat', 'bath pillow', 'shower curtain',
    'cotton shower curtain', 'linen shower curtain', 'shower curtain liner',
    'waffle shower curtain', 'spa headband', 'bath towel wrap',
    'hair towel wrap', 'bath caddy tray', 'soap dispenser set',
    'tissue box cover', 'bathroom storage basket', 'robe hooks',
  ],
  'Soft Living': [
    'throw pillow', 'decorative pillow covers', 'throw pillow covers',
    'boucle pillow', 'velvet pillow cover', 'linen pillow cover',
    'lumbar pillow cover', 'pillow insert', 'floor cushion',
    'meditation cushion', 'seat cushion', 'chair cushion', 'bench cushion',
    'window seat cushion', 'round cushion', 'knot pillow', 'bolster pillow',
    'corduroy cushion cover', 'faux fur pillow cover', 'quilted cushion cover',
  ],
  'Calm Organization': [
    'laundry basket', 'laundry hamper', 'collapsible laundry basket',
    'wicker laundry basket', 'under bed storage', 'underbed storage bags',
    'storage basket', 'cotton rope basket', 'woven storage basket',
    'fabric storage bins', 'blanket storage bag', 'vacuum storage bags',
    'bedside caddy', 'hanging closet organizer', 'drawer organizers',
    'closet storage bins', 'lidded storage basket', 'magazine basket',
    'laundry sorter', 'bed sheet organizer',
  ],
};

function digitsOnly(value) {
  return value ? String(value).replace(/[^0-9]/g, '') : undefined;
}

function trend(metrics) {
  const months = metrics?.monthly_search_volumes ?? [];
  if (months.length < 6) return { latest: null, prior: null, changePct: null };
  const values = months.map((row) => Number(row.monthly_searches ?? 0));
  const chronological = months.length > 1 && months[0].year <= months.at(-1).year
    ? values
    : values.reverse();
  const recent = chronological.slice(-3);
  const prior = chronological.slice(-6, -3);
  const avg = (xs) => xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const recentAvg = avg(recent);
  const priorAvg = avg(prior);
  return {
    latest: Math.round(recentAvg),
    prior: Math.round(priorAvg),
    changePct: priorAvg ? Math.round(((recentAvg / priorAvg) - 1) * 100) : null,
  };
}

async function main() {
  const credentials = getCredentials('googleAds');
  const account = getAccount('eiderisofficial', 'googleAds');
  const api = new GoogleAdsApi({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    developer_token: credentials.developerToken,
  });
  const customer = api.Customer({
    customer_id: digitsOnly(account.customerId),
    login_customer_id: digitsOnly(credentials.loginCustomerId),
    refresh_token: credentials.refreshToken,
  });

  const keywordToCollection = new Map();
  for (const [collection, keywords] of Object.entries(collections)) {
    for (const keyword of keywords) keywordToCollection.set(keyword, collection);
  }

  const markets = {
    US: { name: 'United States', geo: '2840', currency: 'USD' },
    UK: { name: 'United Kingdom', geo: '2826', currency: 'GBP' },
  };
  const output = {};
  for (const [marketCode, market] of Object.entries(markets)) {
    const response = await customer.keywordPlanIdeas.generateKeywordHistoricalMetrics({
      customer_id: digitsOnly(account.customerId),
      keywords: [...keywordToCollection.keys()],
      language: 'languageConstants/1000',
      geo_target_constants: [`geoTargetConstants/${market.geo}`],
      include_adult_keywords: false,
      keyword_plan_network: enums.KeywordPlanNetwork.GOOGLE_SEARCH,
      historical_metrics_options: { include_average_cpc: true },
    });

    const rows = response.results.map((row) => ({
      collection: keywordToCollection.get(row.text) ?? null,
      keyword: row.text,
      avgMonthlySearches: Number(row.keyword_metrics?.avg_monthly_searches ?? 0),
      competitionIndex: Number(row.keyword_metrics?.competition_index ?? 0),
      lowTopOfPageBid: Number(row.keyword_metrics?.low_top_of_page_bid_micros ?? 0) / 1_000_000,
      highTopOfPageBid: Number(row.keyword_metrics?.high_top_of_page_bid_micros ?? 0) / 1_000_000,
      ...trend(row.keyword_metrics),
    }));
    output[marketCode] = {
      name: market.name,
      currency: market.currency,
      collections: Object.fromEntries(Object.keys(collections).map((collection) => [
        collection,
        rows.filter((row) => row.collection === collection)
          .sort((a, b) => b.avgMonthlySearches - a.avgMonthlySearches),
      ])),
    };
  }
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), markets: output }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error.message, details: error.errors ?? null }, null, 2));
  process.exitCode = 1;
});
