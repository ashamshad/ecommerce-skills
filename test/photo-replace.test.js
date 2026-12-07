import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approvalCode, changedSincePlan, checkSwapped, finalOrder, interimOrder, isUploadAddress, planProduct,
} from '../lib/photo-replace/plan.js';

const product = {
  id: 'gid://shopify/Product/1', handle: 'coat', title: 'Coat',
  media: [{ id: 'm1', alt: 'Front' }, { id: 'm2', alt: '' }, { id: 'm3', alt: 'Back' }],
  variants: [{ id: 'v1', mediaId: 'm2' }, { id: 'v2', mediaId: 'm2' }, { id: 'v3', mediaId: 'm1' }],
};
const plan = planProduct(product, [{ n: 7, mediaId: 'm3', file: 'after/07.png', sha256: 'b' }, { n: 5, mediaId: 'm2', file: 'after/05.png', sha256: 'a' }]);
const newIds = { m2: 'n2', m3: 'n3' };

test('plans each swap with its position, alt text and variant links', () => {
  assert.deepEqual(plan.photos.map((p) => [p.n, p.position, p.alt, p.variantIds]), [[5, 2, '', ['v1', 'v2']], [7, 3, 'Back', []]]);
  assert.throws(() => planProduct(product, [{ n: 1, mediaId: 'gone' }]), /no longer on the product/);
  assert.throws(() => planProduct(product, [{ n: 1, mediaId: 'm1' }, { n: 2, mediaId: 'm1' }]), /replaced twice/);
});

test('puts each new photo where its old one was', () => {
  assert.deepEqual(interimOrder(plan, newIds), ['m1', 'n2', 'm2', 'n3', 'm3']);
  assert.deepEqual(finalOrder(plan, newIds), ['m1', 'n2', 'n3']);
});

test('only starts if the product is as it was when planned', () => {
  assert.deepEqual(changedSincePlan(plan, product), []);
  assert.deepEqual(changedSincePlan(plan, { ...product, media: [...product.media].reverse() }), ['The photos or their order changed.']);
  assert.deepEqual(changedSincePlan(plan, { ...product, variants: [{ id: 'v1', mediaId: 'm1' }] }), ["A variant's photo changed."]);
});

test('checks the result: order, alt text and variant links', () => {
  const done = {
    media: [{ id: 'm1', alt: 'Front' }, { id: 'n2', alt: '' }, { id: 'n3', alt: 'Back' }],
    variants: [{ id: 'v1', mediaId: 'n2' }, { id: 'v2', mediaId: 'n2' }, { id: 'v3', mediaId: 'm1' }],
  };
  assert.deepEqual(checkSwapped(plan, done, newIds), []);
  const half = { ...done, media: [...done.media, { id: 'm2', alt: '' }], variants: [{ id: 'v1', mediaId: 'm2' }, done.variants[1]] };
  assert.deepEqual(checkSwapped(plan, half, newIds), ["The photo order isn't as planned.", "A variant isn't linked to new photo 5."]);
});

test('the approval code covers the files and the product as it was', () => {
  const base = { store: 'blank19', products: [plan] };
  const otherFile = { ...base, products: [{ ...plan, photos: plan.photos.map((p) => ({ ...p, sha256: 'x' })) }] };
  assert.notEqual(approvalCode(base), approvalCode(otherFile));
});

test('only uploads to Shopify\'s storage addresses', () => {
  assert.ok(isUploadAddress('https://shopify-staged-uploads.storage.googleapis.com/'));
  assert.ok(!isUploadAddress('https://evil.example.com/'));
  assert.ok(!isUploadAddress('http://storage.googleapis.com/'));
});
