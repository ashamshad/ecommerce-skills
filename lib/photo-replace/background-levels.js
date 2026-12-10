// Brings a photo's plain background to an exact grey with a tone curve, without remaking it.
// The image tool lands a few shades off the colour it's asked for (#e8e8e8 for #ececec), so each
// photo's own background is measured and only the light tones are moved: everything darker than
// the knee, which is most of the product, stays exactly as it is.

export const KNEE = 160;

/** The border pixels of a photo as [r, g, b] triples: a ring `inset` pixels in from each edge. */
export function borderPixels(data, width, height, inset = 2) {
  const pixels = [];
  const at = (x, y) => { const k = (y * width + x) * 4; pixels.push([data[k], data[k + 1], data[k + 2]]); };
  for (let x = 0; x < width; x++) { at(x, inset); at(x, height - 1 - inset); }
  for (let y = 0; y < height; y++) { at(inset, y); at(width - 1 - inset, y); }
  return pixels;
}

/**
 * The background of a photo from its border: the median of each channel, and the share of
 * border pixels within `tolerance` of it. A product touching the edge doesn't move the median.
 */
export function measureBackground(pixels, tolerance = 6) {
  const median = [0, 1, 2].map((c) => {
    const values = pixels.map((p) => p[c]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  const close = pixels.filter((p) => p.every((v, c) => Math.abs(v - median[c]) <= tolerance)).length;
  return { median, even: pixels.length ? close / pixels.length : 0 };
}

/** Whether a measured background is a plain light grey that the curve can safely move. */
export function isPlainLightGrey({ median, even }) {
  return even >= 0.9 && Math.max(...median) - Math.min(...median) <= 3 && median.every((v) => v > 220 && v < 250);
}

/**
 * The lookup table for one channel: `from` (the measured background) goes to `to` exactly,
 * 255 stays 255, and values at or below `knee` don't change. Straight lines in between.
 */
export function channelCurve(from, to, knee = KNEE) {
  if (!(from > knee && from < 255 && to > knee && to < 255)) throw new Error(`Can't move ${from} to ${to} with a knee at ${knee}.`);
  const table = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    if (v <= knee) table[v] = v;
    else if (v <= from) table[v] = Math.round(knee + ((v - knee) * (to - knee)) / (from - knee));
    else table[v] = Math.round(to + ((v - from) * (255 - to)) / (255 - from));
  }
  return table;
}

/** Applies one table per channel to RGBA data in place. Alpha is left alone. */
export function applyCurves(data, tables) {
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = tables[c][data[i + c]];
  return data;
}

/** '#ececec' → [236, 236, 236]. */
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Not a colour: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}
