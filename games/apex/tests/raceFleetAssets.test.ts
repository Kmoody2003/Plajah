import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { CAR_BY_ID, stockSpec } from '../src/garage/catalog';
import { interiorClassOf } from '../src/carInterior';
import { cockpitStyleOf } from '../src/cockpitInfotainment';

const REPO = resolve(process.cwd());
const NEW_RACE_CARS = [
  { id: 'vesper_51', openWheel: false, interior: 'track', cockpit: 'motorsport' },
  { id: 'vortex_f27', openWheel: true, interior: 'track', cockpit: 'motorsport' },
  { id: 'vortex_gt42', openWheel: false, interior: 'track', cockpit: 'motorsport' },
  { id: 'apex_sw08', openWheel: true, interior: 'track', cockpit: 'motorsport' },
  { id: 'kinetix_r33', openWheel: true, interior: 'track', cockpit: 'motorsport' },
  { id: 'transam_19', openWheel: false, interior: 'classic', cockpit: 'classic' },
  { id: 'kronos_88', openWheel: false, interior: 'rally', cockpit: 'motorsport' },
  { id: 'vortex_wrc05', openWheel: false, interior: 'rally', cockpit: 'motorsport' },
] as const;

for (const car of NEW_RACE_CARS) {
  test(`${car.id} is wired cleanly into Apex with shipped LODs, PBR maps, card and spec`, () => {
    const def = CAR_BY_ID[car.id];
    assert.ok(def, `CAR_BY_ID missing ${car.id}`);
    assert.equal(def.body, 'scan');
    assert.equal(def.sheetUrl, `/games/apex/car/${car.id}_hy/card.jpg`);

    const physics = stockSpec(def);
    assert.ok(physics.massKg >= 750 && physics.massKg <= 1600);
    assert.ok(physics.engine.redlineRpm >= 6500);

    assert.equal(interiorClassOf(car.id), car.interior);
    assert.equal(cockpitStyleOf(car.id, def.archetype), car.cockpit);

    const specPath = resolve(REPO, 'games/apex/car', car.id, 'spec.json');
    assert.ok(existsSync(specPath), `Missing ${specPath}`);
    const spec = JSON.parse(readFileSync(specPath, 'utf8'));
    assert.equal(spec.id, car.id);
    assert.equal(Boolean(spec.openWheel), car.openWheel);
    assert.equal(spec.textured?.liveryAtlas, true);
    assert.equal(spec.textured?.zones, 'zones/');
    assert.ok(spec.wheels.frontZ > 0.8 && spec.wheels.rearZ < -0.8);
    assert.ok(spec.wheels.tyreR >= 0.28 && spec.wheels.tyreR <= 0.42);

    const pubDir = resolve(REPO, 'public/games/apex/car', `${car.id}_hy`);
    const required = [
      'zones/lod0.glb',
      'zones/lod1.glb',
      'zones/lod2.glb',
      'base_2048.jpg',
      'base_1024.jpg',
      'mr_2048.jpg',
      'nrm_2048.jpg',
      'base_2048.ktx2',
      'mr_2048.ktx2',
      'nrm_2048.ktx2',
      'card.jpg',
    ];
    for (const rel of required) {
      const full = resolve(pubDir, rel);
      assert.ok(existsSync(full), `Missing shipped file ${car.id}_hy/${rel}`);
      assert.ok(statSync(full).size > 256, `Empty shipped file ${car.id}_hy/${rel}`);
    }
  });
}
