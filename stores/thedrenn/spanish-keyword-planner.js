#!/usr/bin/env node
// Read-only Spain/Spanish Keyword Planner research using The Drenn Ads customer.
import { mkdir, writeFile } from 'node:fs/promises';
import { GoogleAdsApi, enums } from 'google-ads-api';
import { getAccount, getCredentials } from '../../lib/config.js';

const out = new URL('./reports/spanish-title-audit/', import.meta.url);
const credentials = getCredentials('googleAds');
const account = getAccount('thedrenn', 'googleAds');
const id = String(account.customerId).replace(/\D/g, '');
const client = new GoogleAdsApi({ client_id: credentials.clientId,
  client_secret: credentials.clientSecret, developer_token: credentials.developerToken });
const customer = client.Customer({ customer_id: id,
  login_customer_id: String(credentials.loginCustomerId || '').replace(/\D/g, '') || undefined,
  refresh_token: credentials.refreshToken });
const keywords = [
  'pantalones cargo hombre', 'pantalones cargo mujer', 'pantalones cargo anchos',
  'pantalones anchos hombre', 'pantalones anchos mujer', 'pantalones baggy hombre',
  'pantalones baggy mujer', 'pantalones de chándal hombre', 'pantalones de chándal mujer',
  'pantalones jogger hombre', 'joggers hombre', 'pantalones deportivos hombre',
  'pantalones barrel', 'pantalones bombachos', 'pantalones pierna ancha',
  'pantalones vaqueros hombre', 'vaqueros hombre', 'vaqueros mujer',
  'vaqueros anchos hombre', 'vaqueros anchos mujer', 'vaqueros baggy hombre',
  'vaqueros baggy mujer', 'jeans hombre', 'jeans mujer', 'jeans baggy hombre',
  'jeans baggy mujer', 'jeans anchos hombre', 'jeans anchos mujer',
  'vaqueros desgastados hombre', 'vaqueros cargo hombre', 'vaqueros camuflaje',
  'bermudas vaqueras hombre', 'pantalones cortos vaqueros hombre', 'jorts hombre',
  'pantalones cortos cargo hombre', 'shorts cargo hombre',
  'sudadera hombre', 'sudadera mujer', 'sudadera con capucha hombre',
  'sudadera con capucha mujer', 'sudadera oversize hombre', 'sudadera oversize mujer',
  'sudadera cremallera hombre', 'sudadera con cremallera hombre',
  'sudadera vintage hombre', 'sudadera lavada hombre',
  'camiseta hombre', 'camiseta mujer', 'camiseta oversize hombre',
  'camiseta oversize mujer', 'camiseta gráfica hombre', 'camiseta estampada hombre',
  'camiseta manga larga hombre', 'camiseta manga corta hombre',
  'jersey hombre', 'jersey mujer', 'jersey punto hombre', 'jersey oversize mujer',
  'chaleco punto hombre', 'chaleco punto mujer', 'camisa vaquera hombre',
  'chaqueta hombre', 'chaqueta mujer', 'chaqueta vaquera hombre',
  'chaqueta vaquera mujer', 'chaqueta bomber hombre', 'chaqueta bomber mujer',
  'chaqueta acolchada hombre', 'plumífero hombre', 'chaqueta cargo hombre',
  'chaqueta efecto ante hombre', 'chaqueta de ante hombre',
  'zapatillas hombre', 'zapatillas mujer', 'zapatillas deportivas hombre',
  'zapatillas urbanas hombre', 'zapatillas plataforma mujer',
  'zapatillas de lona hombre', 'botas militares hombre', 'botas militares mujer',
  'botas plataforma mujer', 'botas vaqueras mujer', 'zapatos derby hombre',
  'chándal hombre', 'chándal mujer', 'conjunto deportivo hombre',
  'ropa streetwear hombre', 'ropa urbana hombre', 'ropa y2k hombre',
  'ropa oversize hombre', 'moda urbana mujer',
  'suéter hombre', 'suéter mujer', 'sweater hombre', 'sweater mujer',
  'pantalones de mezclilla hombre', 'pantalones de mezclilla mujer',
  'shorts de mezclilla hombre', 'bermudas vaqueras', 'shorts vaqueros hombre',
  'sudadera con cremallera', 'jersey de punto hombre', 'jersey de punto mujer',
  'chaqueta de mezclilla mujer', 'chaqueta vaquera', 'botas de combate hombre',
  'vaqueros holgados', 'vaqueros baggy', 'vaqueros bordados',
  'jeans camuflaje', 'jeans bordados', 'jeans desgastados hombre',
  'vaqueros vintage hombre', 'jeans vintage hombre',
  'zapatillas rotas', 'zapatillas desgastadas', 'zapatillas crema',
  'cuello de piel camuflaje', 'chaqueta reversible camuflaje',
  'suéter dinosaurio', 'jersey dinosaurio',
  'shorts de mezclilla', 'pantalones cortos de mezclilla',
  'camiseta streetwear', 'camiseta estampada', 'camiseta y2k',
  'botas de mezclilla hombre', 'botas altas hombre', 'botas negras hombre',
  'pantalones de chándal', 'pantalones deportivos',
  'pantalones tipo machete', 'pantalones anchos', 'pantalones plisados',
  'vaqueros lavados', 'pantalones cargo', 'jeans cargo mujer',
  'vaqueros cargo mujer', 'pantalones vaqueros cargo',
  'botas dr martens hombre', 'cuello de piel camuflaje',
  'chaqueta reversible', 'chaqueta de camuflaje',
  'suéter de punto', 'jersey de punto',
  'costura estructurada camiseta', 'camiseta con costuras',
  'vaqueros', 'jeans', 'pantalones de mezclilla',
  'jersey', 'suéter', 'sweater', 'bermudas', 'shorts',
  'chaqueta vaquera', 'chaqueta de mezclilla',
  'vestido vaquero mujer', 'vestido de mezclilla mujer',
  'sudadera vaquera', 'sudadera de mezclilla',
  'camiseta oversize', 'camiseta extragrande',
  'jersey oversize', 'suéter extragrande',
  'abrigo oversize mujer', 'abrigo extragrande mujer',
  'botas media caña mujer', 'botas media pantorrilla mujer',
  'sudadera con capucha', 'sudadera oversize', 'sudadera',
  'camiseta', 'chaqueta', 'abrigo', 'botas',
  'blusa mujer', 'pantalones cortos mujer', 'shorts deportivos mujer',
  'pantalones cortos de yoga mujer',
  'chaqueta de gamuza hombre', 'chaqueta de ante hombre',
];
const response = await customer.keywordPlanIdeas.generateKeywordHistoricalMetrics({
  customer_id: id, keywords,
  language: 'languageConstants/1003', geo_target_constants: ['geoTargetConstants/2724'],
  include_adult_keywords: false, keyword_plan_network: enums.KeywordPlanNetwork.GOOGLE_SEARCH,
});
const results = response.results.map(r => ({ text: r.text, closeVariants: r.close_variants,
  avgMonthlySearches: r.keyword_metrics?.avg_monthly_searches ?? null,
  competition: typeof r.keyword_metrics?.competition === 'string'
    ? r.keyword_metrics.competition
    : enums.KeywordPlanCompetitionLevel[r.keyword_metrics?.competition] ?? null,
  competitionIndex: r.keyword_metrics?.competition_index ?? null,
  lowTopOfPageBid: r.keyword_metrics?.low_top_of_page_bid_micros == null ? null : r.keyword_metrics.low_top_of_page_bid_micros / 1e6,
  highTopOfPageBid: r.keyword_metrics?.high_top_of_page_bid_micros == null ? null : r.keyword_metrics.high_top_of_page_bid_micros / 1e6,
}));
await mkdir(out, { recursive: true });
await writeFile(new URL('keyword-planner-spain.json', out), JSON.stringify({
  capturedAt: new Date().toISOString(), account: 'thedrenn', market: 'Spain', language: 'Spanish',
  network: 'Google Search', requestedKeywords: keywords, results,
}, null, 2));
console.log(JSON.stringify({ requested: keywords.length, returned: results.length,
  output: new URL('keyword-planner-spain.json', out).pathname }));
