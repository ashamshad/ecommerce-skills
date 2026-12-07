const STOP = new Set(['the', 'and', 'for', 'with', 'in', 'of', 'a', 'an', 'set', 'soft', 'premium', 'luxury', 'home', 'living', 'non', 'slip', 'quick', 'drying', 'design']);

export function tokens(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((x) => x && !STOP.has(x));
}

export function titleScore(left, right) {
  const a = new Set(tokens(left));
  const b = new Set(tokens(right));
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  return Math.round(100 * (2 * overlap / (a.size + b.size))) / 100;
}

function dimensions(value) {
  return [...String(value || '').toLowerCase().matchAll(/(\d{2,3})\s*[x×*]\s*(\d{2,3})/g)]
    .map((m) => [Number(m[1]), Number(m[2])].sort((a, b) => a - b).join('x'));
}

function packCount(value) {
  const match = String(value || '').toLowerCase().match(/(?:set of\s*|pack of\s*|\b)(\d+)\s*(?:pc|pcs|pieces|piece|pack|set|glasses|plates|covers|towels)\b/);
  return match ? Number(match[1]) : null;
}

const COLOURS = new Set(['black', 'white', 'cream', 'beige', 'brown', 'grey', 'gray', 'green', 'blue', 'pink',
  'red', 'yellow', 'orange', 'purple', 'gold', 'silver', 'navy', 'ivory', 'khaki', 'taupe']);
function colourTokens(value) {
  return new Set(tokens(value).map((x) => x === 'gray' ? 'grey' : x).filter((x) => COLOURS.has(x)));
}

export function variantMatch(shopVariant, cjVariant) {
  const shop = `${shopVariant.title || ''} ${(shopVariant.selectedOptions || []).map((x) => x.value).join(' ')}`;
  const cj = `${cjVariant.variantKey || ''} ${cjVariant.variantNameEn || ''}`;
  const aDims = dimensions(shop);
  const bDims = dimensions(cj);
  if (aDims.length && !bDims.length) return { matched: false, reason: 'CJ size missing' };
  if (aDims.length && !aDims.some((x) => bDims.includes(x))) return { matched: false, reason: 'different size' };
  const aPack = packCount(shop);
  const bPack = packCount(cj);
  if (aPack && !bPack) return { matched: false, reason: 'CJ pack count missing' };
  if (aPack && aPack !== bPack) return { matched: false, reason: 'different pack count' };
  const aColours = colourTokens(shop);
  const bColours = colourTokens(cj);
  if (aColours.size && ![...aColours].some((x) => bColours.has(x))) return { matched: false, reason: 'different or missing colour' };
  const a = new Set(tokens(shop));
  const b = new Set(tokens(cj));
  const shared = [...a].filter((x) => b.has(x));
  const sizeEvidence = aDims.length && bDims.length && aDims.some((x) => bDims.includes(x));
  const colourEvidence = aColours.size > 0 && [...aColours].some((x) => bColours.has(x));
  const packEvidence = aPack && bPack && aPack === bPack;
  if (!sizeEvidence && !colourEvidence && !packEvidence) return { matched: false, reason: 'options unverified' };
  if (!shared.length && !sizeEvidence && !packEvidence) return { matched: false, reason: 'option text unverified' };
  return { matched: true, reason: 'option evidence matched; verify photo and material' };
}

export function rankedCandidates(title, candidates) {
  return candidates.map((candidate) => ({ ...candidate, titleScore: titleScore(title, candidate.title) }))
    .sort((a, b) => b.titleScore - a.titleScore);
}
