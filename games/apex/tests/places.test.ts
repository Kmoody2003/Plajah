import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { frontOf, LABROSSE, matchSlots, shopRecipe, type CityLot } from '../src/places/slots';
import { SLOTS } from '../../../services/apexPlaces/core';
import { SHOP_SIGNS } from '../../../playkit/materials/signage';
import { buildPart } from '../../../playkit/parts/build';

const REGION = new URL('../../../public/games/apex/region/', import.meta.url);
const read = (f: string) => JSON.parse(fs.readFileSync(new URL(f, REGION), 'utf8'));
const items = read('city.json').items as CityLot[];
const lots = matchSlots(items);
const street = (Object.values(read('city_streets.json')) as { n?: string; p: number[][] }[]).filter((r) => r.n === 'Labrosse St');
const toStreet = (x: number, z: number) => {
  let best = { d: Infinity, x: 0, z: 0 };
  for (const r of street) for (let i = 0; i + 1 < r.p.length; i++) {
    const [ax, az] = r.p[i], ex = r.p[i + 1][0] - ax, ez = r.p[i + 1][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez))), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
};

test('the storefronts businesses can claim are the ones the game has', () => { assert.deepEqual(LABROSSE.map((s) => s.id), [...SLOTS]); });

test('every storefront still has its building on the map', () => {
  assert.deepEqual(LABROSSE.filter((s) => ![...lots.values()].includes(s)).map((s) => s.id), []);
  assert.equal(lots.size, LABROSSE.length);
});

test('every shop faces Labrosse St from beside the pavement, clear of the road', () => {
  for (const [it, slot] of lots) {
    const f = frontOf(it), p = toStreet(f.x, f.z);
    const facing = (Math.sin(f.yaw) * (p.x - f.x) + Math.cos(f.yaw) * (p.z - f.z)) / p.d;
    assert.ok(facing > 0.95, `${slot.id} faces the street (${facing.toFixed(2)})`);
    assert.ok(p.d > 8 && p.d < 15, `${slot.id} front is ${p.d.toFixed(1)} m from the centre line`);
  }
});

test('no two storefronts have the same shop, and each building fits its lot with one shop in it', () => {
  assert.equal(new Set(LABROSSE.map((s) => s.shop)).size, LABROSSE.length);
  for (const [it, slot] of lots) {
    assert.ok(SHOP_SIGNS[slot.shop], slot.id);
    const f = frontOf(it), part = buildPart(shopRecipe(slot, f), { tier: 'high' });
    const signs = part.lods[0].prims.filter((p) => p.mat === 'b_sign');
    assert.equal(signs.length, 1, `${slot.id} has a sign`);
    let u0 = Infinity, u1 = -Infinity; for (let i = 0; i < signs[0].uvs.length; i += 2) { u0 = Math.min(u0, signs[0].uvs[i]); u1 = Math.max(u1, signs[0].uvs[i]); }
    assert.ok(u1 - u0 < 0.2501, `${slot.id} has one sign, not ${((u1 - u0) / 0.25).toFixed(1)}`);
    assert.ok(Number(shopRecipe(slot, f).params.width) <= f.width, slot.id);
  }
});

test('a building that moved leaves the ordinary street alone', () => {
  const it = [...lots.keys()][0];
  assert.equal(matchSlots(items.filter((q) => q !== it)).size, LABROSSE.length - 1);
});
