import { GoogleAdsApi, enums } from 'google-ads-api';
import { getCredentials, getAccount } from '../../../lib/config.js';

const markets = {
  us: { language: '1000', geo: '2840' },
  pl: { language: '1030', geo: '2616' },
};

const keywords = {
  us: [
    'throw blanket', 'blankets and throws', 'fleece blanket', 'waffle blanket',
    'cotton blanket', 'muslin blanket', 'gauze blanket', 'faux fur blanket',
    'chunky knit blanket', 'weighted blanket', 'bedspread', 'coverlet',
    'quilted bedspread', 'sofa throw', 'couch cover', 'decorative pillow covers',
    'throw pillow covers', 'boucle pillow', 'linen pillow cover', 'velvet pillow cover',
    'lumbar pillow cover', 'pillow insert', 'bath mat', 'bathroom rug',
    'memory foam bath mat', 'shower curtain', 'kitchen towels', 'tea towels',
    'dish towels', 'table runner', 'cloth napkins', 'placemats', 'tablecloth',
    'cotton rope basket', 'storage basket', 'fabric storage bins', 'laundry basket',
    'laundry hamper', 'under bed storage', 'vacuum storage bags', 'bed canopy',
    'sheer curtains', 'blackout curtains', 'curtain tiebacks', 'draft stopper',
    'tissue box cover', 'hot water bottle cover', 'apron', 'oven mitts',
    'pot holders', 'bread basket', 'coasters', 'trivet', 'seat cushion',
    'chair cushion', 'floor cushion', 'meditation cushion', 'area rug',
    'washable rug', 'hallway runner rug', 'indoor doormat', 'armrest organizer',
    'cotton throw blanket', 'chenille throw blanket', 'knit throw blanket',
    'quilted throw blanket', 'sofa cover blanket', 'decorative pillow cover',
    'cushion covers', 'throw pillow', 'linen cushion cover', 'cotton bath mat',
    'cotton shower curtain', 'linen table runner', 'linen napkins', 'placemat set',
    'cotton tablecloth', 'woven storage basket', 'collapsible laundry basket',
    'underbed storage bags', 'curtain panels', 'kitchen apron', 'oven mitt set',
    'coaster set', 'chair cushions set of 2', 'door mat',
  ],
  pl: [
    'koc', 'koce', 'koc na kanapę', 'koc polarowy', 'koc waflowy',
    'koc bawełniany', 'koc muślinowy', 'koc futrzany', 'koc z grubej włóczki',
    'kołdra obciążeniowa', 'narzuta na łóżko', 'narzuta', 'pled',
    'pokrowiec na kanapę', 'poszewki dekoracyjne', 'poszewki na poduszki dekoracyjne',
    'poduszka boucle', 'lniana poszewka na poduszkę', 'welurowa poszewka na poduszkę',
    'aksamitna poszewka na poduszkę', 'poszewka na wałek', 'wkład do poduszki',
    'dywanik łazienkowy', 'mata łazienkowa', 'dywanik łazienkowy z pianki',
    'zasłona prysznicowa', 'ręczniki kuchenne', 'ściereczki kuchenne',
    'bieżnik na stół', 'serwetki materiałowe', 'podkładki na stół', 'obrus',
    'kosz bawełniany', 'kosz do przechowywania', 'pudełka materiałowe',
    'kosz na pranie', 'pojemnik na pranie', 'pojemniki pod łóżko',
    'worki próżniowe', 'baldachim nad łóżko', 'firany', 'zasłony zaciemniające',
    'upinacze do zasłon', 'wałek pod drzwi', 'pokrowiec na pudełko chusteczek',
    'pokrowiec na termofor', 'fartuch kuchenny', 'rękawice kuchenne',
    'łapki kuchenne', 'koszyk na pieczywo', 'podkładki pod kubek',
    'podkładka pod garnek', 'poduszka na krzesło', 'poduszka podłogowa',
    'poduszka do medytacji', 'dywan', 'dywan pralny', 'chodnik do przedpokoju',
    'wycieraczka', 'organizer na podłokietnik',
    'koc dekoracyjny', 'koc szenilowy', 'koc dzianinowy', 'narzuta pikowana',
    'poszewka na poduszkę dekoracyjną', 'poszewka na poduszkę',
    'poszewki na poduszki', 'dywanik łazienkowy bawełniany',
    'zasłona prysznicowa bawełniana', 'lniany bieżnik na stół',
    'serwetki lniane', 'zestaw podkładek na stół', 'obrus bawełniany',
    'kosz pleciony', 'składany kosz na pranie',
    'torby do przechowywania pod łóżkiem', 'zasłony', 'zasłony do salonu',
    'fartuch kuchenny damski', 'zestaw rękawic kuchennych',
    'zestaw podkładek pod kubek', 'poduszki na krzesła', 'wycieraczka do domu',
    'koszyk na chleb', 'dywanik do przedpokoju',
  ],
};

function digitsOnly(value) {
  return value ? String(value).replace(/[^0-9]/g, '') : undefined;
}

async function main() {
  const market = process.argv[2];
  if (!markets[market]) throw new Error('Use market "us" or "pl".');

  const credentials = getCredentials('googleAds');
  const account = getAccount('eiderisofficial', 'googleAds');
  const client = new GoogleAdsApi({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    developer_token: credentials.developerToken,
  });
  const customer = client.Customer({
    customer_id: digitsOnly(account.customerId),
    login_customer_id: digitsOnly(credentials.loginCustomerId),
    refresh_token: credentials.refreshToken,
  });

  const spec = markets[market];
  const response = await customer.keywordPlanIdeas.generateKeywordHistoricalMetrics({
    customer_id: digitsOnly(account.customerId),
    keywords: keywords[market],
    language: `languageConstants/${spec.language}`,
    geo_target_constants: [`geoTargetConstants/${spec.geo}`],
    include_adult_keywords: false,
    keyword_plan_network: enums.KeywordPlanNetwork.GOOGLE_SEARCH,
    historical_metrics_options: { include_average_cpc: true },
  });

  const results = response.results.map((row) => ({
    text: row.text,
    closeVariants: row.close_variants,
    avgMonthlySearches: row.keyword_metrics?.avg_monthly_searches ?? null,
    competition: enums.KeywordPlanCompetitionLevel[row.keyword_metrics?.competition] ?? null,
    competitionIndex: row.keyword_metrics?.competition_index ?? null,
    lowTopOfPageBid: row.keyword_metrics?.low_top_of_page_bid_micros == null
      ? null
      : row.keyword_metrics.low_top_of_page_bid_micros / 1_000_000,
    highTopOfPageBid: row.keyword_metrics?.high_top_of_page_bid_micros == null
      ? null
      : row.keyword_metrics.high_top_of_page_bid_micros / 1_000_000,
    averageCpc: row.keyword_metrics?.average_cpc_micros == null
      ? null
      : row.keyword_metrics.average_cpc_micros / 1_000_000,
  }));

  if (process.argv[3] === 'compact') {
    for (const row of results) console.log(`${row.text}\t${row.avgMonthlySearches ?? ''}`);
    return;
  }
  console.log(JSON.stringify({ market, currency: market === 'us' ? 'USD' : 'PLN', results }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error.message, details: error.errors ?? null }, null, 2));
  process.exitCode = 1;
});
