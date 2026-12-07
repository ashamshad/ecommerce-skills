import test from 'node:test';
import assert from 'node:assert/strict';
import { cjParts, estimateCost, learnAliases, learnSizeShift, shiftSize, linksFromOrders, matchVariant, normalise, pickShipping, variantCost } from '../lib/cj/cogs.js';

test('links sold variants from single-item orders, newest first', () => {
  const shop = new Map([['#DR1', [{ variantId: 'v1', productId: 'p1' }]], ['#DR2', [{ variantId: 'v1', productId: 'p1' }]], ['#DR3', [{ variantId: 'v2' }, { variantId: 'v3' }]]]);
  const cj = [
    { orderNum: '#DR2', createDate: '2026-11-02', products: [{ sku: 'NEW' }] },
    { orderNum: 'DR1', createDate: '2026-11-01', products: [{ sku: 'OLD' }] },
    { orderNum: '#DR3', createDate: '2026-11-03', products: [{ sku: 'X' }, { sku: 'Y' }] },
  ];
  const links = linksFromOrders(cj, shop);
  assert.equal(links.get('v1').cjSku, 'NEW');
  assert.equal(links.size, 1);
});

test('matches the other colours and sizes using names learned from sales', () => {
  const cjVariants = [{ variantKey: 'Black-2XL' }, { variantKey: 'Black-L' }, { variantKey: 'Grey-L' }];
  assert.deepEqual(cjParts(cjVariants[0]), ['BLACK', '2XL']);
  assert.equal(normalise('xxl'), '2XL');
  assert.equal(normalise('Dark Grey'), 'DARK GRAY');
  const aliases = learnAliases([{ shopValues: ['Vintage Black', 'L'], cjVariant: cjVariants[1] }]);
  assert.equal(aliases.get('VINTAGE BLACK'), 'BLACK');
  assert.equal(matchVariant(['Vintage Black', 'XXL'], cjVariants, aliases).variant, cjVariants[0]);
  assert.equal(matchVariant(['Carbon Grey', 'L'], cjVariants, aliases).reason, 'no CJ variant matches');
  assert.equal(matchVariant(['L'], [{ variantKey: 'L' }, { variantKey: 'L' }], new Map()).reason, '2 CJ variants match');
});

test('works out cost: price, 84% of the shipping quote, the order fee, then the rate', () => {
  assert.deepEqual(variantCost({ priceUsd: 10.59, shippingQuoteUsd: 7.74, usdToShop: 0.75 }), {
    priceUsd: 10.59, shippingUsd: 6.5, feeUsd: 0.2, totalUsd: 17.29, total: 12.97,
  });
  assert.throws(() => variantCost({ priceUsd: -1, shippingQuoteUsd: 1, usdToShop: 1 }));
});

test('uses Ordinary S when offered, otherwise EQ Ordinary', () => {
  const eq = { service: 'CJPacket EQ Ordinary', shippingUsd: 8 };
  assert.equal(pickShipping([eq, { service: 'CJPacket Ordinary S', shippingUsd: 7 }]).shippingUsd, 7);
  assert.equal(pickShipping([eq]).shippingUsd, 8);
  assert.equal(pickShipping([{ service: 'Other' }]), null);
});

test('estimates an unmatched variant from the highest cost of the closest matched group', () => {
  const row = (values, total) => ({ values, cost: { total } });
  const matched = [row(['Black', 'M'], 10), row(['Black', 'L'], 11), row(['Grey', 'L'], 12)];
  assert.deepEqual(estimateCost(['Green', 'L'], matched), { basis: 'same size', from: matched[2] });
  assert.deepEqual(estimateCost(['Black', 'XS'], matched), { basis: 'same colour', from: matched[1] });
  assert.deepEqual(estimateCost(['Green', 'XS'], matched), { basis: 'same product', from: matched[2] });
  assert.equal(estimateCost(['Black'], []), null);
});

test('learns the size-up from sales and matches unsold sizes and colours with it', () => {
  const cj = ['Black', 'Gray'].flatMap((c) => ['S', 'M', 'L', 'XL', '2XL'].map((z) => ({ variantKey: `${c}-${z}` })));
  const pairs = [
    { shopValues: ['Washed Black', 'S'], cjVariant: { variantKey: 'Black-M' } },
    { shopValues: ['Washed charcoal grey', 'M'], cjVariant: { variantKey: 'Gray-L' } },
    { shopValues: ['Washed Black', 'L'], cjVariant: { variantKey: 'Black-L' } },
  ];
  assert.equal(learnSizeShift(pairs), 1);
  const aliases = learnAliases(pairs, 1);
  assert.equal(aliases.get('WASHED CHARCOAL GRAY'), 'GRAY');
  assert.equal(matchVariant(['Washed charcoal grey', 'XL'], cj, aliases, 1).variant.variantKey, 'Gray-2XL');
  assert.equal(matchVariant(['Washed Black', '2XL'], cj, aliases, 1).reason, 'no CJ variant matches');
  assert.equal(shiftSize('XXL', 1), '3XL');
  assert.equal(shiftSize('8XL', 1), null);
  assert.equal(learnSizeShift([{ shopValues: ['S'], cjVariant: { variantKey: 'S' } }]), 0);
});
