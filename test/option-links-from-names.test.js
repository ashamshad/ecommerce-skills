import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryValues, colourMeaning, sizeValue, sourceFromNames } from '../lib/option-links/from-names.js';
import { planLinks } from '../lib/option-links/plan.js';

const v = (id, name) => ({ id: `gid://shopify/TaxonomyValue/${id}`, name });
const VALUES = categoryValues([
  { name: 'Color', values: { nodes: [v(1, 'Black'), v(3, 'Gray'), v(4, 'Blue'), v(5, 'Beige'), v(6, 'Brown')] } },
  { name: 'Pattern', values: { nodes: [v(2874, 'Solid'), v(20, 'Camouflage'), v(21, 'Checkered')] } },
  { name: 'Size', values: { nodes: [v(30, 'Medium (M)'), v(31, 'Large (L)'), v(32, 'Double extra large (XXL)')] } },
  null,
]);

const option = (id, name, position, values) => ({
  id: `gid://shopify/ProductOption/${id}`, name, position, linkedMetafield: null,
  optionValues: values.map((value, i) => ({ id: `gid://shopify/ProductOptionValue/${id}${i}`, name: value })),
});

test('colour and size names map to Shopify values', () => {
  assert.deepEqual(colourMeaning('Dark Grey Camo'), { bases: ['Gray'], hex: '#555555' });
  assert.deepEqual(colourMeaning('Black & White'), { bases: ['Black', 'White'], hex: '#000000' });
  assert.equal(colourMeaning('Sunset'), null);
  assert.deepEqual(colourMeaning('Baby Blue'), { bases: ['Blue'], hex: '#89CFF0' });
  assert.deepEqual(colourMeaning('Dark Brown Herringbone'), { bases: ['Brown'], hex: '#5C4033' });
  assert.equal(sizeValue('2XL', VALUES.size)?.name, 'Double extra large (XXL)');
  assert.equal(sizeValue('UK M', VALUES.size)?.name, 'Medium (M)');
  assert.equal(sizeValue('42', VALUES.size), null);
});

test('options whose every value is understood are connected, with new entries planned', () => {
  const target = {
    id: 'p', handle: 'h', title: 'Cargo',
    options: [option(1, 'Color', 1, ['Khaki Camo', 'Black']), option(2, 'Size', 2, ['M', '2XL']), option(3, 'Fit', 3, ['Slim'])],
  };
  const { options, problems } = sourceFromNames(target.options, VALUES);
  assert.deepEqual(problems, []);
  assert.deepEqual(options[0].optionValues[0].entry, {
    type: 'shopify--color-pattern',
    label: 'Khaki Camo',
    fields: [
      { key: 'label', value: 'Khaki Camo' },
      { key: 'color', value: '#C3B091' },
      { key: 'color_taxonomy_reference', value: '["gid://shopify/TaxonomyValue/5"]' },
      { key: 'pattern_taxonomy_reference', value: 'gid://shopify/TaxonomyValue/20' },
    ],
  });
  assert.deepEqual(options[1].optionValues[1].entry.fields[1], { key: 'taxonomy_reference', value: 'gid://shopify/TaxonomyValue/32' });
  assert.equal(options[2].linkedMetafield, null);

  const plan = planLinks(target, { options });
  assert.deepEqual(plan.options.map((o) => [o.name, o.metafield.key, o.values.map((x) => x.label)]), [
    ['Color', 'color-pattern', ['Khaki Camo', 'Black']],
    ['Size', 'size', ['M', '2XL']],
  ]);
});

test('an option with any value not understood stays unconnected, with the reason', () => {
  const { options, problems } = sourceFromNames([option(1, 'Colour', 1, ['Black', 'Sunset']), option(2, 'Size', 2, ['M', '42'])], VALUES);
  assert.ok(options.every((o) => o.linkedMetafield === null));
  assert.deepEqual(problems, [
    'Colour: "Sunset" doesn\'t name a colour Shopify knows',
    'Size: "42" isn\'t a standard size in this category',
  ]);
});

test('a category without standard sizes leaves sizes unconnected', () => {
  const { problems } = sourceFromNames([option(1, 'Size', 1, ['M'])], { ...VALUES, size: [] });
  assert.deepEqual(problems, ['Size: this category has no standard sizes']);
});

test('sizes with a measurement or a word still match their standard size', () => {
  assert.equal(sizeValue('S (36)', VALUES.size), null); // There's no Small in VALUES.
  assert.equal(sizeValue('M (38)', VALUES.size)?.name, 'Medium (M)');
  assert.equal(sizeValue('Medium - 30"', VALUES.size)?.name, 'Medium (M)');
  assert.equal(sizeValue('Large - 32"', VALUES.size)?.name, 'Large (L)');
  assert.equal(sizeValue('Double extra large (XXL)', VALUES.size)?.name, 'Double extra large (XXL)');
});
