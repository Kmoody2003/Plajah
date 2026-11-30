import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, catalogPrice, itemForLookupKey, tierForPrice, formatCents, catalogItem } from '../services/payments/planCatalog';
import { PLAJAH_PLUS_CREATOR_CENTS } from '../services/payments/saleFees';

test('catalog: lookup keys are unique and versioned', () => {
  const keys = CATALOG.flatMap(i => i.prices.map(p => p.lookupKey));
  assert.equal(new Set(keys).size, keys.length);
  for (const k of keys) assert.match(k, /^plajah_[a-z0-9_]+_v2$/);
});

test('catalog: owner prices (2026-11-30)', () => {
  const m = (sku: string) => catalogPrice(sku, 'month')!.unitAmountCents;
  assert.equal(m('spark'), 599);
  assert.equal(m('glow'), 999);
  assert.equal(m('nova'), 1599);
  assert.equal(m('all_access'), 2999);
  assert.equal(m('studio_max'), 9999);
  assert.equal(m('org'), 9700);
  assert.equal(m('org_location'), 2700);
  assert.equal(m('business'), 11900);
  assert.equal(m('business_location'), 2900);
  assert.equal(m('entity_plus'), 1999);
  assert.deepEqual([m('film_anywhere'), m('film_plajah'), m('film_fabula')], [14900, 11900, 9900]);
  assert.equal(catalogPrice('district')!.unitAmountCents, 500);
  assert.equal(catalogItem('studio_team'), undefined, 'per-seat plans are retired');
});

test('catalog: yearly billing is 2 months free on every recurring plan', () => {
  for (const item of CATALOG) {
    const mo = item.prices.find(p => p.interval === 'month');
    const yr = item.prices.find(p => p.interval === 'year');
    if (mo && yr) assert.equal(yr.unitAmountCents, mo.unitAmountCents * 10, item.sku);
  }
});

test('catalog: creator shares match what Plajah+ already pays creators', () => {
  for (const t of [1, 2, 3] as const) {
    const item = CATALOG.find(i => i.tier === t)!;
    assert.equal(item.creatorCents, PLAJAH_PLUS_CREATOR_CENTS[t], item.sku);
    assert.ok(catalogPrice(item.sku, 'month')!.unitAmountCents > item.creatorCents! + 100, 'Plajah keeps something after the creator');
  }
});

test('tiers: new prices by lookup key, legacy prices by env id', () => {
  const env = { STRIPE_PRICE_TIER1: 'price_old_spark', STRIPE_PRICE_TIER3: 'price_old_nova' };
  assert.equal(tierForPrice({ id: 'price_new', lookup_key: 'plajah_nova_yearly_v2' }, env), 3);
  assert.equal(tierForPrice({ id: 'price_old_spark', lookup_key: null }, env), 1);
  assert.equal(tierForPrice({ id: 'price_old_nova' }, env), 3);
  assert.equal(tierForPrice({ id: 'price_x', lookup_key: 'plajah_all_access_monthly_v2' }, env), undefined);
  assert.equal(itemForLookupKey('plajah_all_access_monthly_v2')!.item.planId, 'all_access');
});

test('yearly: the 2-month discount is shared with creators (10 months of support)', async () => {
  const { creatorCentsFor } = await import('../services/payments/catalogStripe');
  assert.equal(creatorCentsFor('nova', 'month'), 999);
  assert.equal(creatorCentsFor('nova', 'year'), 9990);
  for (const sku of ['spark', 'glow', 'nova', 'all_access', 'studio_max']) {
    const mo = catalogPrice(sku, 'month')!.unitAmountCents, yr = catalogPrice(sku, 'year')!.unitAmountCents;
    assert.equal(creatorCentsFor(sku, 'year') / yr, creatorCentsFor(sku, 'month') / mo, `${sku}: same creator proportion yearly and monthly`);
  }
});

test('formatCents', () => {
  assert.equal(formatCents(599), '$5.99');
  assert.equal(formatCents(11900), '$119');
});
