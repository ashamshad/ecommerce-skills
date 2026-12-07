#!/usr/bin/env node

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CURRENT_TEMPLATE_FAQS, PRODUCT_FAQS } from './product-faq-content.js';

const PRODUCT_NAMES = {
  'bamboo-comforter': 'Bamboo Comforter',
  'bamboo-duvet-cover': 'Bamboo Duvet Cover',
  'bamboo-duvet-cover-set': 'Bamboo Duvet Cover Set',
  'bamboo-fitted-sheet': 'Bamboo Fitted Sheet',
  'bamboo-flat-sheet': 'Bamboo Flat Sheet',
  'bamboo-mattress-protector': 'Bamboo Mattress Protector',
  'bamboo-mattress-topper': 'Bamboo Mattress Topper',
  'bamboo-memory-foam-pillow': 'Bamboo Memory Foam Pillow',
  'bamboo-pillowcases-set': 'Bamboo Pillowcase Set',
  'bamboo-sheet-set': 'Bamboo Sheet Set',
  'bamboo-towel-bundle': 'Bamboo Towel Bundle – 8-Piece',
  'bamboo-towel-set': 'Bamboo Towel Set – 2-Piece',
  'bamboo-towel-set-duo': 'Bamboo Towel Set – 4-Piece',
  'bamboo-complete-duvet-cover-set': 'Complete Bamboo Bedding Set',
  'silk-eye-mask': 'Silk Eye Mask',
  'bamboo-womens-bathrobe': "Women's Bamboo Bathrobe",
};

function cell(value) {
  return value.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
}

const lines = [
  '# Eideris PDP FAQ — exact before/after review',
  '',
  'No live-store change has been made. This document contains the literal FAQ copy proposed for approval.',
  '',
  '## Before — currently shown on all 16 affected PDPs',
  '',
  '| # | Question | Answer |',
  '|---:|---|---|',
  ...CURRENT_TEMPLATE_FAQS.map(
    (faq, index) =>
      `| ${index + 1} | ${cell(faq.question)} | ${cell(faq.answer.replace(/<[^>]+>/g, ''))} |`
  ),
  '',
  '## After — product-specific FAQ copy',
  '',
];

for (const [handle, faqs] of Object.entries(PRODUCT_FAQS)) {
  lines.push(`### ${PRODUCT_NAMES[handle]} \`${handle}\``, '');
  lines.push('| # | Question | Answer |', '|---:|---|---|');
  for (const [index, faq] of faqs.entries()) {
    lines.push(`| ${index + 1} | ${cell(faq.question)} | ${cell(faq.answer)} |`);
  }
  lines.push('');
}

lines.push(
  '## Technical change',
  '',
  '- Create product metafield `custom.product_faqs` with type `json`.',
  '- Store the five approved question-and-answer pairs on each of the 16 affected products.',
  '- Update `sections/faq-section.liquid` to render that product’s metafield instead of the five shared template blocks.',
  '- Preserve the existing visual styling; improve accordion keyboard/screen-reader state with `aria-expanded`, `aria-controls`, and the native `hidden` attribute.',
  '- Do not add FAQ structured data and do not change product titles, descriptions, URLs, prices, variants, availability, feeds, or advertising settings.',
  ''
);

const output = path.join(path.dirname(fileURLToPath(import.meta.url)), 'product-faq-review.md');
writeFileSync(output, `${lines.join('\n')}\n`);
console.log(output);
