// For products copied from public pages, where there's no source entry to copy: works out which
// Shopify colour or size each option value is from its name, the same way the Norvello Hub's
// importer does (packages/domain/src/option-links.ts). An option is only connected if every
// value is understood.

/** Colour words. Bases are Shopify's standard colour names. Longer phrases are listed first. */
const COLOURS = [
  ['off white', 'White', '#F8F8F0'], ['rose gold', 'Rose gold', '#B76E79'], ['army green', 'Green', '#4B5320'],
  ['dark green', 'Green', '#1B5E20'], ['olive green', 'Green', '#708238'], ['wine red', 'Red', '#722F37'],
  ['baby blue', 'Blue', '#89CFF0'], ['light green', 'Green', '#90EE90'], ['dark brown', 'Brown', '#5C4033'],
  ['light brown', 'Brown', '#B5835A'], ['ink green', 'Green', '#2F4F3A'],
  ['sky blue', 'Blue', '#87CEEB'], ['royal blue', 'Blue', '#4169E1'], ['light blue', 'Blue', '#ADD8E6'],
  ['dark blue', 'Navy', '#1A237E'], ['dark grey', 'Gray', '#555555'], ['dark gray', 'Gray', '#555555'],
  ['light grey', 'Gray', '#C8C8C8'], ['light gray', 'Gray', '#C8C8C8'], ['black', 'Black', '#000000'],
  ['white', 'White', '#FFFFFF'], ['ivory', 'Beige', '#FFFFF0'], ['cream', 'Beige', '#FFFDD0'],
  ['beige', 'Beige', '#F5F5DC'], ['khaki', 'Beige', '#C3B091'], ['sand', 'Beige', '#C2B280'],
  ['oatmeal', 'Beige', '#E0D8C3'], ['apricot', 'Orange', '#FBCEB1'], ['camel', 'Brown', '#C19A6B'],
  ['coffee', 'Brown', '#6F4E37'], ['chocolate', 'Brown', '#7B3F00'], ['brown', 'Brown', '#8B4513'],
  ['tan', 'Brown', '#D2B48C'], ['charcoal', 'Gray', '#36454F'], ['grey', 'Gray', '#808080'],
  ['gray', 'Gray', '#808080'], ['silver', 'Silver', '#C0C0C0'], ['navy', 'Navy', '#000080'],
  ['denim', 'Blue', '#1560BD'], ['blue', 'Blue', '#1E40AF'], ['olive', 'Green', '#708238'],
  ['mint', 'Green', '#98FF98'], ['sage', 'Green', '#9CAF88'], ['green', 'Green', '#2E7D32'],
  ['burgundy', 'Red', '#800020'], ['maroon', 'Red', '#800000'], ['wine', 'Red', '#722F37'],
  ['red', 'Red', '#D32F2F'], ['pink', 'Pink', '#F8BBD0'], ['lavender', 'Purple', '#B57EDC'],
  ['violet', 'Purple', '#8F00FF'], ['purple', 'Purple', '#6A1B9A'], ['orange', 'Orange', '#F57C00'],
  ['mustard', 'Yellow', '#E1AD01'], ['yellow', 'Yellow', '#FBC02D'], ['gold', 'Gold', '#D4AF37'],
  ['multicolour', 'Multicolor', '#808080'], ['multicolor', 'Multicolor', '#808080'], ['rainbow', 'Multicolor', '#808080'],
];

const PATTERNS = [
  [/\bcamo(uflage)?\b/i, 'Camouflage'],
  [/\b(leopard|zebra|snake|animal)\b/i, 'Animal'],
  [/\bstripe[sd]?\b/i, 'Striped'],
  [/\b(plaid|tartan)\b/i, 'Plaid'],
  [/\b(houndstooth|check(ed|ered)?)\b/i, 'Checkered'],
  [/\b(floral|flowers?)\b/i, 'Floral'],
  [/\b(polka|dots?)\b/i, 'Dots'],
];

const COLOUR_OPTION = /^colou?rs?$/i;
const SIZE_OPTION = /^sizes?$/i;

/** The Shopify colours a colour name stands for, with a colour code. Null if none is known. */
export function colourMeaning(label) {
  let rest = ` ${label.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  const found = [];
  for (const [phrase, base, hex] of COLOURS) {
    const at = rest.indexOf(` ${phrase} `);
    if (at < 0) continue;
    found.push({ at, base, hex });
    rest = rest.replace(` ${phrase} `, ` ${'_'.repeat(phrase.length)} `);
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.at - b.at);
  return { bases: [...new Set(found.map((f) => f.base))], hex: found[0].hex };
}

const WORD_SIZES = [
  [/^(XX|2X)[- ]?LARGE$/, 'XXL'], [/^(X|EXTRA)[- ]?LARGE$/, 'XL'], [/^LARGE$/, 'L'],
  [/^MEDIUM$/, 'M'], [/^SMALL$/, 'S'], [/^(X|EXTRA)[- ]?SMALL$/, 'XS'],
];

/** Compares sizes such as "2XL", "UK M", "S (36)" and "Small - 28"" by the standard size alone. */
const normaliseSize = (label) => WORD_SIZES.reduce(
  (size, [pattern, short]) => size.replace(pattern, short),
  label.toUpperCase().trim().replace(/\s+-\s+.*$/, '').replace(/\s*\(\d+\)$/, ''),
)
  .replace(/^(UK|US|EU|EUR)\s*/, '').replace(/\s+/g, '')
  .replace(/^2XL$/, 'XXL').replace(/^3XL$/, 'XXXL').replace(/^XXXXL$/, '4XL').replace(/^XXXXXL$/, '5XL')
  .replace(/^(ONESIZE|FREESIZE|OS)$/, 'ONESIZE');

/** The category's standard size value, by full name or the short form in brackets. */
export function sizeValue(label, values) {
  const wanted = normaliseSize(label);
  return values.find((v) => {
    const short = /\(([^)]+)\)$/.exec(v.name)?.[1];
    return [v.name, short].some((name) => name && normaliseSize(name) === wanted);
  }) ?? null;
}

function colourEntry(label, values) {
  const meaning = colourMeaning(label);
  if (!meaning) return { problem: `"${label}" doesn't name a colour Shopify knows` };
  const colours = meaning.bases.map((base) => values.color.find((v) => v.name === base)).filter(Boolean);
  if (colours.length === 0) return { problem: `"${label}" isn't a colour in this category` };
  const patternName = PATTERNS.find(([pattern]) => pattern.test(label))?.[1] ?? 'Solid';
  const pattern = values.pattern.find((v) => v.name === patternName) ?? values.pattern.find((v) => v.name === 'Solid');
  return {
    entry: {
      type: 'shopify--color-pattern',
      label,
      fields: [
        { key: 'label', value: label },
        { key: 'color', value: meaning.hex },
        { key: 'color_taxonomy_reference', value: JSON.stringify(colours.map((c) => c.id)) },
        ...(pattern ? [{ key: 'pattern_taxonomy_reference', value: pattern.id }] : []),
      ],
    },
  };
}

function sizeEntry(label, type, values) {
  const value = sizeValue(label, values);
  if (!value) return { problem: `"${label}" isn't a standard size in this category` };
  return { entry: { type, label, fields: [{ key: 'label', value: label }, { key: 'taxonomy_reference', value: value.id }] } };
}

/**
 * The source shape planLinks reads, made from option names: colour and size options whose every
 * value is understood get a linked metafield and an entry for each value. Others get none, with
 * the reason in `problems`.
 * @param options [{ name, position, optionValues: [{ name }] }]
 * @param values { color, pattern, size, shoeSize }: the category's standard values
 */
export function sourceFromNames(options, values) {
  const problems = [];
  const shaped = options.map((option) => {
    const plain = { name: option.name, position: option.position, linkedMetafield: null, optionValues: option.optionValues.map((v) => ({ name: v.name })) };
    let key = null;
    if (COLOUR_OPTION.test(option.name)) key = 'color-pattern';
    else if (SIZE_OPTION.test(option.name)) key = values.shoeSize.length > 0 ? 'shoe-size' : 'size';
    if (!key) return plain;
    if (key !== 'color-pattern' && (key === 'size' ? values.size : values.shoeSize).length === 0) {
      problems.push(`${option.name}: this category has no standard sizes`);
      return plain;
    }
    const type = `shopify--${key}`;
    const entries = [];
    for (const { name } of option.optionValues) {
      const result = key === 'color-pattern'
        ? colourEntry(name, values)
        : sizeEntry(name, type, key === 'size' ? values.size : values.shoeSize);
      if (result.problem) {
        problems.push(`${option.name}: ${result.problem}`);
        return plain;
      }
      entries.push({ name, entry: result.entry });
    }
    return { ...plain, linkedMetafield: { namespace: 'shopify', key }, optionValues: entries };
  });
  return { options: shaped, problems };
}

/** Reads a category's attribute values from Shopify (any store; the taxonomy is the same). */
export function categoryValues(attributes) {
  const of = (name) => attributes.find((a) => a?.name === name)?.values.nodes ?? [];
  return { color: of('Color'), pattern: of('Pattern'), size: of('Size'), shoeSize: of('Shoe size') };
}
