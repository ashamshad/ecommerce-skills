import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalCode, checkLinked, entryFields, entryKey, handleFor, planLinks, resolveEntries } from '../lib/option-links/plan.js';

const entry = (type, label, extra = []) => ({ type, label, fields: [{ key: 'label', value: label }, ...extra] });
const navy = entry('shopify--color-pattern', 'Navy Blue', [{ key: 'color', value: '#282099' }, { key: 'image', value: null }]);
const source = {
  options: [
    { name: 'Colour', position: 1, linkedMetafield: { namespace: 'shopify', key: 'color-pattern' }, optionValues: [{ name: 'Navy Blue', entry: navy }] },
    { name: 'Size', position: 2, linkedMetafield: { namespace: 'shopify', key: 'size' }, optionValues: [{ name: 'M', entry: entry('shopify--size', 'M') }] },
  ],
};
const target = {
  id: 'p1', handle: 'hoodie', title: 'Hoodie',
  options: [
    { id: 'o1', name: 'Color', position: 1, linkedMetafield: null, optionValues: [{ id: 'v1', name: 'Navy Blue' }] },
    { id: 'o2', name: 'Size', position: 2, linkedMetafield: null, optionValues: [{ id: 'v2', name: 'M' }] },
  ],
};

test('connects each option the way the source product is, matched by position', () => {
  const plan = planLinks(target, source);
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.options.map((o) => [o.name, o.metafield.key, o.values.map((v) => v.entry)]), [
    ['Color', 'color-pattern', ['shopify--color-pattern|navy blue']],
    ['Size', 'size', ['shopify--size|m']],
  ]);
});

test('uses US entries for converted shoe sizes, and skips options already connected', () => {
  const shoe = { ...target, options: [{ id: 'o2', name: 'Size', position: 1, linkedMetafield: null, optionValues: [{ id: 'v2', name: 'US 6' }] }] };
  const src = { options: [{ name: 'Shoe size', position: 1, linkedMetafield: { namespace: 'shopify', key: 'shoe-size' }, optionValues: [{ name: 'UK 5', entry: entry('shopify--shoe-size', 'UK 5') }] }] };
  const plan = planLinks(shoe, src, { sizeMap: { 'UK 5': 'US 6' }, usEntry: (label) => entry('shopify--shoe-size', label) });
  assert.deepEqual(plan.options[0].values.map((v) => v.entry), ['shopify--shoe-size|us 6']);
  const linked = { ...target, options: target.options.map((o) => ({ ...o, linkedMetafield: { key: 'x' } })) };
  assert.deepEqual(planLinks(linked, source).options, []);
});

test('never renames a value or connects part of an option', () => {
  const odd = { ...target, options: [{ ...target.options[0], optionValues: [{ id: 'v1', name: 'Navy Blue' }, { id: 'v3', name: 'Teal' }] }] };
  const plan = planLinks(odd, source);
  assert.deepEqual(plan.options, []);
  assert.deepEqual(plan.issues, ['Color Teal has no matching entry.']);
  const src = { options: [{ ...source.options[0], optionValues: [{ name: 'Navy Blue', entry: entry('shopify--color-pattern', 'Navy') }] }] };
  assert.match(planLinks({ ...target, options: [target.options[0]] }, src).issues[0], /would be renamed/);
});

test('reuses entries the store has and only creates the rest, without images', () => {
  const needed = new Map([[entryKey(navy.type, navy.label), navy], [entryKey('shopify--size', 'M'), entry('shopify--size', 'M')]]);
  const { reuse, create } = resolveEntries(needed, [{ id: 'm1', type: 'shopify--size', label: 'M' }]);
  assert.deepEqual(reuse, { 'shopify--size|m': 'm1' });
  assert.deepEqual(create, [{ key: 'shopify--color-pattern|navy blue', type: 'shopify--color-pattern', label: 'Navy Blue', handle: 'navy-blue',
    fields: [{ key: 'label', value: 'Navy Blue' }, { key: 'color', value: '#282099' }] }]);
  assert.equal(handleFor('US 10.5'), 'us-10-5');
  assert.deepEqual(entryFields([{ key: 'image', value: 'x' }, { key: 'label', value: 'A' }]), [{ key: 'label', value: 'A' }]);
});

test('checks the result after connecting', () => {
  const plan = planLinks(target, source);
  const ids = { 'shopify--color-pattern|navy blue': 'e1', 'shopify--size|m': 'e2' };
  const done = { options: [
    { id: 'o1', linkedMetafield: { key: 'color-pattern' }, optionValues: [{ id: 'v1', name: 'Navy Blue', linkedMetafieldValue: 'e1' }] },
    { id: 'o2', linkedMetafield: { key: 'size' }, optionValues: [{ id: 'v2', name: 'M', linkedMetafieldValue: 'e2' }] },
  ] };
  assert.deepEqual(checkLinked(plan, done, ids), []);
  assert.deepEqual(checkLinked(plan, { options: [done.options[0], { ...done.options[1], linkedMetafield: null }] }, ids), ["Size isn't connected."]);
  assert.notEqual(approvalCode({ store: 's', create: [], reuse: {}, products: [plan] }), approvalCode({ store: 's', create: [], reuse: {}, products: [] }));
});
