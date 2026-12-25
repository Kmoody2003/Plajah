import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { populateChunkedLibraryCars, type LibraryVehicleRole } from '../src/carLibraryInstancer';
import { settleStartTier, startsOnFullTier } from '../src/startTier';

const roles: LibraryVehicleRole[] = ['sedan', 'suv', 'coupe', 'pickup', 'estate', 'luxsuv', 'crew', 'van', 'taxi', 'police'];
const models = new Map(roles.map((role) => [role, { role, geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial(), size: new THREE.Vector3(2, 1.5, 4.6) }]));
const cars = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0, z: 0, yaw: 0, color: 0xffffff }));
const build = (full: boolean): THREE.InstancedMesh[] => { const g = new THREE.Group(); populateChunkedLibraryCars(g, cars, models as never, true, full); return g.children as THREE.InstancedMesh[]; };

test('parked cars follow the starting tier, whatever the governor has done to the live one', () => {
  const w = globalThis as unknown as { window?: unknown }, had = 'window' in w, before = w.window;
  try {
    for (const perfTier of ['low', 'mid', 'high']) {
      w.window = { perfTier };
      const full = build(true), lean = build(false);
      assert.equal(full.length, 10); assert.ok(full.every((m) => m.castShadow));
      assert.equal(lean.length, 4); assert.ok(lean.every((m) => !m.castShadow));
    }
  } finally { if (had) w.window = before; else delete w.window; }
});

test('the starting tier is waited for and settled once', async () => {
  let got: boolean | null = null; const p = startsOnFullTier().then((v) => { got = v; });
  await Promise.resolve(); assert.equal(got, null);
  settleStartTier(true); settleStartTier(false); await p;
  assert.equal(got, true); assert.equal(await startsOnFullTier(), true);
});
