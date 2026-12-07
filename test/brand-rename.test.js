import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalCode, compareRenamed, planProduct, replaceInHandle, replaceWord } from '../lib/brand-rename/plan.js';

test('replaces the whole word in any case, and leaves other words alone', () => {
  assert.equal(replaceWord('Drenn Thermo Hoodie - DRENN, drenn.', 'Drenn', 'BLANK19'), 'BLANK19 Thermo Hoodie - BLANK19, BLANK19.');
  assert.equal(replaceWord('Drennan Hoodie', 'Drenn', 'BLANK19'), 'Drennan Hoodie');
  assert.equal(replaceInHandle('drenn-thermo-hoodie', 'Drenn', 'BLANK19'), 'blank19-thermo-hoodie');
  assert.equal(replaceInHandle('drennan-hoodie', 'Drenn', 'BLANK19'), 'drennan-hoodie');
});

test('plans each changed field, alt texts, and a redirect only for live products', () => {
  const product = {
    id: 'p1', status: 'ACTIVE', title: 'Drenn Yeti Hoodie', handle: 'drenn-yeti-hoodie',
    descriptionHtml: '<p>The Drenn Yeti</p>', seo: { title: null, description: 'Plain' },
    media: [{ id: 'm1', alt: 'Yeti - Drenn' }, { id: 'm2', alt: 'Yeti' }],
  };
  const plan = planProduct(product, 'Drenn', 'BLANK19');
  assert.deepEqual(plan.changes.map((c) => [c.field, c.after]), [
    ['title', 'BLANK19 Yeti Hoodie'], ['handle', 'blank19-yeti-hoodie'], ['descriptionHtml', '<p>The BLANK19 Yeti</p>'],
  ]);
  assert.deepEqual(plan.alts, [{ mediaId: 'm1', before: 'Yeti - Drenn', after: 'Yeti - BLANK19' }]);
  assert.equal(plan.redirect, true);
  assert.equal(planProduct({ ...product, status: 'DRAFT' }, 'Drenn', 'BLANK19').redirect, false);
  assert.equal(planProduct({ ...product, title: 'Hoodie', handle: 'hoodie', descriptionHtml: '', media: [] }, 'Drenn', 'BLANK19'), null);

  const done = { ...product, title: 'BLANK19 Yeti Hoodie', handle: 'blank19-yeti-hoodie', descriptionHtml: '<p>The BLANK19 Yeti</p>', media: [{ id: 'm1', alt: 'Yeti - BLANK19' }] };
  assert.deepEqual(compareRenamed(plan, done), []);
  assert.deepEqual(compareRenamed(plan, { ...done, media: [{ id: 'm1', alt: 'Yeti - Drenn' }] }), ['alt text of m1 is "Yeti - Drenn"']);

  const a = approvalCode({ store: 'b', find: 'Drenn', replace: 'BLANK19', products: [plan] });
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.notEqual(a, approvalCode({ store: 'b', find: 'Drenn', replace: 'Blank19', products: [plan] }));
});
