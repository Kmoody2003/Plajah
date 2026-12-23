import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildIronportStreetscape, type PlazaTree } from '../src/ironportStreetscape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tower = (o: object): any => ({ kind: 'showcase_325', id: 't', style: 'nyc_midtown', era: '2020s', x: 0, z: 0, rotY: 0, w: 30, d: 30, circuitDist: 90, recipe: { params: {} }, ...o });
const spots = (g: THREE.Group, name: string): THREE.Vector3[] => {
  const im = g.children.find((c) => c.name === `ironport-street-${name}`) as THREE.InstancedMesh | undefined, out: THREE.Vector3[] = [], m = new THREE.Matrix4();
  for (let i = 0; i < (im?.count ?? 0); i++) { im!.getMatrixAt(i, m); out.push(new THREE.Vector3().setFromMatrixPosition(m)); }
  return out;
};
const lay = (rotY: number, road: number, occupied = (_x: number, _z: number): boolean => false) => {
  let trees: PlazaTree[] = []; const c = Math.cos(rotY), s = Math.sin(rotY), out = (x: number, z: number): number => x * s + z * c;   // metres in front of the tower's middle
  const g = buildIronportStreetscape([{ entry: tower({ rotY }), groundY: 5 }], { groundAt: () => 5, onRoad: (x, z, r) => out(x, z) + r > road, occupied, onTrees: (t) => { trees = t; } }).group;
  return { g, trees, out, across: (x: number, z: number): number => x * c - z * s };
};

test('a forecourt keeps its walk clear, stays off the road and mirrors its trees, whichever way the tower faces', () => {
  for (const rotY of [0, 1.1, 2.7]) {
    const { g, trees, out, across } = lay(rotY, 46), fore = trees.filter((t) => out(t.x, t.z) > 22);
    assert.ok(fore.length >= 8, `trees ${fore.length}`);
    for (const t of fore) { assert.ok(Math.abs(across(t.x, t.z)) > 4 && out(t.x, t.z) < 45); assert.ok(fore.some((q) => Math.abs(across(q.x, q.z) + across(t.x, t.z)) < 0.01 && Math.abs(out(q.x, q.z) - out(t.x, t.z)) < 0.01), 'matched pair'); }
    for (const n of ['benches', 'cycle-stands', 'cafe-tables', 'planters']) { const p = spots(g, n); assert.ok(p.length, n); for (const v of p) if (out(v.x, v.z) > 23) { assert.ok(Math.abs(across(v.x, v.z)) > 2.8, `${n} on the walk`); assert.ok(out(v.x, v.z) < 46, `${n} on the road`); } }
  }
});

test('no forecourt where the street is close or another building stands in front', () => {
  assert.equal(spots(lay(0, 25).g, 'cycle-stands').length, 0);
  assert.equal(spots(lay(0, 46, (_x, z) => z > 24).g, 'cycle-stands').length, 0);
});

test('the walk is paved from the apron to the street end', () => {
  const { g, out, across } = lay(0.7, 46), slabs = spots(g, 'walk-steps').filter((p) => Math.abs(across(p.x, p.z)) < 0.01 && out(p.x, p.z) > 23);
  assert.ok(slabs.length >= 6);
  const d = slabs.map((p) => out(p.x, p.z)).sort((a, b) => a - b);
  assert.ok(spots(g, 'walk-steps').some((p) => Math.abs(across(p.x, p.z) - 7.75) < 0.01), 'cafe terrace');
  for (let i = 1; i < d.length; i++) assert.ok(Math.abs(d[i] - d[i - 1] - 1.5) < 0.01);
});
