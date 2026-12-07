// Maps Shopify fulfillment tracking companies to PayPal carrier enum values.
// Only enum strings confirmed on PayPal's carrier reference page
// (developer.paypal.com/docs/tracking/reference/carriers/, Oct 2026) are used;
// anything else goes to OTHER + carrier_name_other, which PayPal accepts.

const KNOWN = {
  royalmail: 'ROYAL_MAIL',
  parcelforce: 'PARCELFORCE',
  parcelforceworldwide: 'PARCELFORCE',
  dpduk: 'DPD_UK',
  dpdlocal: 'DPD_LOCAL',
  dhl: 'DHL',
  dhlexpress: 'DHL',
  ups: 'UPS',
  fedex: 'FEDEX',
  fedexuk: 'FEDEX_UK',
  gls: 'GLS',
  glsspain: 'GLS_SPAIN',
  yanwen: 'YANWEN',
  yunexpress: 'YUNEXPRESS',
  '4px': 'FOUR_PX_EXPRESS',
  fourpx: 'FOUR_PX_EXPRESS',
  fourpxexpress: 'FOUR_PX_EXPRESS',
  cainiao: 'CAINIAO',
  aliexpressstandardshipping: 'CAINIAO',
  chinapost: 'CN_CHINA_POST_EMS',
  chinaems: 'CN_CHINA_POST_EMS',
  pocztapolska: 'PL_POCZTA_POLSKA',
  correos: 'CORREOS_ES',
  correosexpress: 'CORREOS_EXPRESS',
  cneexpress: 'CNEXPS',
  cne: 'CNEXPS',
  sunyou: 'SYPOST',
  sunyoupost: 'SYPOST',
  wanb: 'WANBEXPRESS',
  wanbexpress: 'WANBEXPRESS',
};

const normalise = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// CJ fulfils TheDrenn and marks every fulfillment's carrier as "Other", often
// with a cjpacket.com link regardless of the real carrier. So the tracking
// number's format is the signal, not the company name or link. These patterns
// match what PayPal already holds for real TheDrenn shipments (Nov 2026):
// YT + 16 digits → YUNEXPRESS, SF + 13 digits → SF_EX.
const NUMBER_PATTERNS = [
  [/^YT\d{16}$/, 'YUNEXPRESS'],
  [/^SF\d{13}$/, 'SF_EX'],
];
const GENERIC = new Set(['', 'other', 'others', 'unknown', 'na', 'none', 'cjpacket']);

const carrierFromNumber = (number) =>
  NUMBER_PATTERNS.find(([re]) => re.test(String(number || '').replace(/\s+/g, '').toUpperCase()))?.[1] || null;

// A CJPacket number (e.g. EQKPT…YQ, HMM…) is CJ's own reference issued before
// the parcel is handed to a real carrier: the order is most likely not shipped.
// Pushing it to PayPal as SHIPPED would be wrong.
export function isPreShipmentNumber({ number, company, url }) {
  if (carrierFromNumber(number)) return false;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { /* no/invalid url */ }
  return normalise(company) === 'cjpacket' || host === 'cjpacket.com' || host.endsWith('.cjpacket.com') ||
    /^EQK[A-Z]*\d+YQ$/i.test(String(number || '').trim());
}

// Returns { carrier, carrier_name_other? } or null when there's no real carrier
// to go on (caller should skip the order rather than send "Other").
export function mapCarrier(company, { destinationCountry, trackingNumber } = {}) {
  const key = normalise(company);
  if (GENERIC.has(key)) {
    const fromNumber = carrierFromNumber(trackingNumber);
    return fromNumber ? { carrier: fromNumber } : null;
  }
  if (key === 'inpost') {
    return { carrier: destinationCountry === 'PL' ? 'INPOST_PACZKOMATY' : 'INPOST_UK' };
  }
  const carrier = KNOWN[key];
  if (carrier) return { carrier };
  return { carrier: 'OTHER', carrier_name_other: String(company).trim().slice(0, 64) };
}
