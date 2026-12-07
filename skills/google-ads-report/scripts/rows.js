import { microsToCurrency, safeDivide } from '../../../lib/output.js';

// Rows use the Google Ads REST shape: camelCase fields, enum names, and int64 values as strings.
const count = (value) => Number(value ?? 0);

export function shapeRow(level, row) {
  const metrics = row.metrics ?? {};
  const cost = microsToCurrency(count(metrics.costMicros));
  const conversionsValue = count(metrics.conversionsValue);
  const base = {
    impressions: count(metrics.impressions),
    clicks: count(metrics.clicks),
    cost,
    conversions: count(metrics.conversions),
    conversionsValue,
    ctr: metrics.ctr ?? null,
    avgCpc: microsToCurrency(metrics.averageCpc === undefined ? undefined : count(metrics.averageCpc)),
    roas: safeDivide(conversionsValue, cost),
  };

  if (level === 'account') {
    return { customerId: row.customer.id, name: row.customer.descriptiveName, ...base };
  }
  if (level === 'campaign') {
    return {
      campaignId: row.campaign.id,
      campaignName: row.campaign.name,
      status: row.campaign.status,
      ...base,
    };
  }
  if (level === 'ad_group') {
    return {
      campaignId: row.campaign.id,
      campaignName: row.campaign.name,
      adGroupId: row.adGroup.id,
      adGroupName: row.adGroup.name,
      status: row.adGroup.status,
      ...base,
    };
  }
  // keyword
  return {
    campaignId: row.campaign.id,
    campaignName: row.campaign.name,
    adGroupId: row.adGroup.id,
    adGroupName: row.adGroup.name,
    keyword: row.adGroupCriterion.keyword.text,
    matchType: row.adGroupCriterion.keyword.matchType,
    ...base,
  };
}
