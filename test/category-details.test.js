import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalCode, checkDetails, planDetails } from '../lib/category-details/plan.js';

const hoodies = { id: 'gid://shopify/TaxonomyCategory/aa-1-13-13', name: 'Hoodies' };
const entries = new Map([
  ['s1', { type: 'shopify--target-gender', label: 'Men', fields: [] }],
  ['s2', { type: 'shopify--age-group', label: 'Adults', fields: [] }],
  ['s3', { type: 'shopify--fabric', label: 'Cotton', fields: [] }],
]);
const source = {
  category: hoodies,
  metafields: [
    { key: 'color-pattern', type: 'list.metaobject_reference', value: '["c1"]' },
    { key: 'target-gender', type: 'list.metaobject_reference', value: '["s1"]' },
    { key: 'age-group', type: 'list.metaobject_reference', value: '["s2"]' },
    { key: 'fabric', type: 'list.metaobject_reference', value: '["s3"]' },
    { key: 'notes', type: 'single_line_text_field', value: 'x' },
  ],
};

test('copies details the copy lacks, skipping colours, sizes and details it already has', () => {
  const target = { id: 'p1', title: 'Hoodie', category: hoodies, metafields: [{ key: 'fabric', value: '["t9"]' }, { key: 'age-group', value: '[]' }] };
  const plan = planDetails(source, target, entries);
  assert.deepEqual(plan.details.map((d) => [d.key, d.entries]), [
    ['target-gender', ['shopify--target-gender|men']],
    ['age-group', ['shopify--age-group|adults']],
  ]);
  assert.deepEqual(plan.issues, ['notes (single_line_text_field) isn\'t copied.']);

  const ids = { 'shopify--target-gender|men': 'g1', 'shopify--age-group|adults': 'g2' };
  assert.deepEqual(checkDetails(plan, [{ key: 'target-gender', value: '["g1"]' }, { key: 'age-group', value: '["g2"]' }], ids), []);
  assert.deepEqual(checkDetails(plan, [{ key: 'target-gender', value: '["g1"]' }], ids), ["age-group isn't set as planned."]);
  assert.match(approvalCode({ store: 'b', create: [], reuse: ids, products: [plan] }), /^[0-9a-f]{12}$/);
});

test('lists an entry once when two source entries share its name', () => {
  const twice = new Map([...entries, ['s4', { type: 'shopify--fabric', label: 'cotton ', fields: [] }]]);
  const plan = planDetails({ category: hoodies, metafields: [{ key: 'fabric', type: 'list.metaobject_reference', value: '["s3","s4"]' }] },
    { id: 'p1', title: 'Hoodie', category: hoodies, metafields: [] }, twice);
  assert.deepEqual(plan.details, [{ key: 'fabric', entries: ['shopify--fabric|cotton'], labels: ['Cotton'] }]);
});

test('copies nothing when the categories differ, or an entry is missing', () => {
  const other = planDetails(source, { id: 'p1', title: 'Hoodie', category: { id: 'x', name: 'Coats' }, metafields: [] }, entries);
  assert.equal(other.details.length, 0);
  assert.match(other.issues[0], /category is different \(Hoodies → Coats\)/);
  const missing = planDetails(source, { id: 'p1', title: 'Hoodie', category: hoodies, metafields: [] }, new Map());
  assert.ok(missing.issues.includes("target-gender has an entry that couldn't be read."));
});
