// Converts the size column of a description's size chart, such as UK → US.
// It only changes the first cell of each row, and refuses anything it can't convert fully,
// so a chart is never left half converted.

const NUMBER = /^\d+(?:\.\d+)?$/;
const HEADER = /^(UK|EU)(\s+sizes?)?$/i;
const textOf = (html) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

/** Swaps one exact piece of text inside a cell, without touching its tags. */
function replaceText(inner, from, to) {
  let done = false;
  const result = inner.replace(/(^|>)([^<]*)/g, (match, start, text) => {
    if (done || text.trim() !== from) return match;
    done = true;
    return start + text.replace(from, to);
  });
  if (!done) throw new Error(`Couldn't find "${from}" in the size chart.`);
  return result;
}

/**
 * @param {string} html The product description.
 * @param {Record<string, string>} chart Each chart row's size, e.g. { "UK 7": "US 7.5" }.
 * @param {Record<string, string>} sizes The sizes on sale. Rows for them must agree.
 */
export function convertSizeChart(html, chart, sizes = {}) {
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  if (tables.length !== 1) throw new Error(`Expected one size chart, found ${tables.length}.`);
  for (const [from, to] of Object.entries(chart)) {
    if (sizes[from] && sizes[from] !== to) throw new Error(`The chart says ${from} is ${to}, but the variant is ${sizes[from]}.`);
  }
  const converted = Object.values(chart);
  if (new Set(converted).size !== converted.length) throw new Error('Two chart rows would get the same size.');

  let header = null;
  let alreadyUs = false;
  let rows = 0;
  const table = tables[0].replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, (row) => row.replace(
    /(<(td|th)\b[^>]*>)([\s\S]*?)(<\/\2>)/i,
    (cell, open, tag, inner, close) => {
      const text = textOf(inner);
      if (/^US(\s+sizes?)?$/i.test(text)) alreadyUs = true;
      const heading = HEADER.exec(text);
      if (heading) {
        header = heading[1].toUpperCase();
        return open + replaceText(inner, text, text.replace(heading[1], 'US')) + close;
      }
      if (!NUMBER.test(text)) return cell;
      if (!header && alreadyUs) return cell;
      if (!header) throw new Error('The size chart has sizes before its UK or EU heading.');
      const to = chart[`${header} ${text}`];
      if (!to) throw new Error(`The size chart has ${header} ${text}, which has no US size.`);
      rows += 1;
      return open + replaceText(inner, text, to.replace(/^US\s+/, '')) + close;
    },
  ));
  // A chart converted by an earlier run is left as it is.
  if (!header && alreadyUs) return html;
  if (!header) throw new Error('The size chart has no UK or EU heading.');
  if (rows !== Object.keys(chart).length) throw new Error(`The chart has ${rows} rows, but ${Object.keys(chart).length} were given.`);
  return html.replace(tables[0], () => table);
}
