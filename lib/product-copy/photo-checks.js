// Checks copied photos without AI, so problems can be listed and the photos replaced later.
// Code can only see sizes and repeats. Blur, watermarks or supplier text need a person or the
// Hub's photo check.

export const MIN_SHORT_SIDE = 800;
const MAX_RATIO = 2.2;

/** Returns the photos with problems, numbered in the order they're copied. */
export function photoIssues(source) {
  const images = source.media.filter((media) => media.mediaContentType === 'IMAGE' && media.image?.url);
  const seen = new Map();
  const found = [];
  images.forEach((media, index) => {
    const { url, width, height } = media.image;
    const problems = [];
    const file = url.split('?')[0];
    if (!(width > 0 && height > 0)) {
      problems.push("Shopify doesn't know its size.");
    } else {
      const short = Math.min(width, height);
      if (short < MIN_SHORT_SIDE) problems.push(`Low resolution: ${width} × ${height}px.`);
      const ratio = Math.max(width, height) / short;
      if (ratio > MAX_RATIO) problems.push(`Unusual shape (${width} × ${height}px). It may be a banner or a collage.`);
    }
    if (seen.has(file)) problems.push(`The same file as photo ${seen.get(file)}.`);
    else seen.set(file, index + 1);
    if (problems.length > 0) found.push({ position: index + 1, url, width: width ?? null, height: height ?? null, problems });
  });
  return found;
}

const describeColour = ([r, g, b]) => {
  const low = Math.min(r, g, b);
  if (Math.max(r, g, b) - low <= 12) return low >= 248 ? 'white' : low >= 225 ? 'near white' : low >= 60 ? 'grey' : 'dark';
  return 'coloured';
};
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * Turns photo-backgrounds.cjs results into photo problems, keyed by handle. Only product-only
 * photos on another plain background are flagged; scenes are left alone.
 */
export function backgroundIssues(backgrounds, target = '#ececec') {
  const byHandle = new Map();
  for (const photo of backgrounds) {
    if (photo.verdict !== 'other plain background') continue;
    const problem = `Background isn't light grey (${target}): ${describeColour(photo.mean)}, ${toHex(photo.mean)}.`;
    const list = byHandle.get(photo.handle) ?? [];
    list.push({ position: photo.position, url: photo.url, problems: [problem] });
    byHandle.set(photo.handle, list);
  }
  return byHandle;
}

/** Adds extra problems to a plan's photo issues, one entry per photo, in photo order. */
export function mergePhotoIssues(issues = [], extra = []) {
  const byPosition = new Map(issues.map((issue) => [issue.position, { ...issue, problems: [...issue.problems] }]));
  for (const issue of extra) {
    const found = byPosition.get(issue.position);
    if (found) found.problems.push(...issue.problems.filter((p) => !found.problems.includes(p)));
    else byPosition.set(issue.position, { width: null, height: null, ...issue });
  }
  return [...byPosition.values()].sort((a, b) => a.position - b.position);
}
