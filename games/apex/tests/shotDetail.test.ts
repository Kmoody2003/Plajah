import test from 'node:test';
import assert from 'node:assert/strict';
import { ShotDetail, sharedAsset } from '../../../playkit/render/shotDetail';
import { microdetailVisibility } from '../../../playkit/materials/microdetail';
import { positionLocal } from 'three/tsl';

test('a skipped intro never promotes the live car, replay reuses the result', async () => {
  const detail = new ShotDetail();
  let finish!: (v: number) => void;
  const pending = new Promise<number>(resolve => { finish = resolve; });
  let loads = 0;
  let size = 1024;
  detail.register(() => { loads++; return pending; }, value => { size = value; }, () => { size = 1024; });
  detail.setActive(true);
  detail.setActive(false);
  finish(2048);
  await pending;
  assert.equal(size, 1024);
  detail.setActive(true);
  assert.equal(size, 2048);
  detail.setActive(false);
  assert.equal(size, 1024);
  assert.equal(loads, 1);
});

test('missing paint does not block trim and can recover on next shot', async () => {
  const detail = new ShotDetail();
  let tries = 0;
  const active = new Set<string>();
  for (const name of ['paint', 'trim']) detail.register(async () => {
    if (name === 'paint' && ++tries === 1) throw Error('missing');
    return name;
  }, key => active.add(key), () => active.delete(name));
  detail.setActive(true);
  await Promise.resolve();
  assert.deepEqual([...active], ['trim']);
  detail.setActive(false);
  assert.equal(active.size, 0);
  detail.setActive(true);
  await Promise.resolve();
  assert.equal(active.size, 2);
});

test('shared requests deduplicate and failed loads do not poison the cache', async () => {
  const cache = new Map<string, Promise<number>>();
  const a = sharedAsset(cache, 'map', async () => { throw Error('missing'); });
  assert.equal(a, sharedAsset(cache, 'map', async () => 2));
  await assert.rejects(a);
  assert.equal(await sharedAsset(cache, 'map', async () => 3), 3);
});

test('Playkit builds a derivative-filtered TSL detail mask', () => {
  assert.equal(microdetailVisibility(positionLocal, 1100).isNode, true);
});

import { floorUV } from '../../../playkit/render/contactPatch';
test('floor contact uses actual track width and signed axle positions', () => {
  const [left, rear] = floorUV(-0.75, -1.25, 3, 5);
  const [right, front] = floorUV(0.75, 1.25, 3, 5);
  assert.deepEqual([left, rear, right, front], [0.25, 0.25, 0.75, 0.75]);
});
