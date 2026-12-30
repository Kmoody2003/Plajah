// The city's kerbs through the World Compiler: the worker's chunks are the ones the game builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { buildCurbBuffers, curbMeshes, madeKerbMesh, type CurbLine } from '../src/cityCurbs';
import { KERB_TABLES, kerbKeeper, makeKerbs, type MadeKerb } from '../src/curbStrips';
import { compileLevel } from '../../../playkit/world/compiler/compileLevel';
import type { MadeMesh } from '../../../playkit/world/compiler/bakedMesh';
import { fitsGround, townLayer, townPlan, walkLayer } from '../src/worldLayers';
import { openBlock } from '../../../playkit/world/compiler/levelWorker';

const lines = (JSON.parse(fs.readFileSync('public/games/apex/region/city_edges.json', 'utf8')) as { curbs: CurbLine[] }).curbs.slice(0, 260);
const opts = { ground: (x: number, z: number) => 6 + Math.sin(x / 90) * 2 + Math.cos(z / 70) * 1.5, shift: (x: number, z: number) => (Math.sin(x / 40 + z / 55) > 0.9 ? null : Math.sin(x / 300) > 0.6 ? 1.3 : 0) };

test('compiled kerbs are the live ones to the millimetre, chunk by chunk', () => {
  const keep = kerbKeeper(1800), live = new Map(curbMeshes(buildCurbBuffers(lines, opts, undefined, keep.seen).chunks, new THREE.MeshBasicMaterial()).map((m) => [m.name, m]));
  const { files, manifest } = compileLevel({ gameId: 'g', level: 'l', key: 'k', inputs: [], cellSize: 1800 }, { kerbs: { tables: { places: { names: KERB_TABLES.places, rows: [] } }, cells: keep.cells } });
  assert.ok(Object.keys(manifest.layers.kerbs.cells).length > 1); let checked = 0, off = 0, verts = 0, tris = 0, liveTris = 0; for (const m of live.values()) liveTris += m.geometry.index!.count;
  for (const [p, bytes] of files) {
    if (!p.endsWith('.pjwb')) continue;
    for (const k of openBlock(bytes, undefined, { name: 'kerbs', spec: { plain: true } }, makeKerbs).opened.made as MadeKerb[]) {
      const a = madeKerbMesh(k, new THREE.MeshBasicMaterial()).geometry, b = live.get('city-curbs ' + k.key)!.geometry; tris += k.index.length;
      if (a.index!.count !== b.index!.count) continue;                             // a place within a millimetre of a chunk's edge may change sides
      checked++; assert.deepEqual([...a.index!.array], [...b.index!.array]);
      for (const [n, eps] of [['position', 0.004], ['uv', 0.002], ['aG', 0.004], ['color', 0]] as const) { const p0 = a.getAttribute(n).array, q = b.getAttribute(n).array; assert.equal(p0.length, q.length); for (let i = 0; i < q.length; i++) { verts++; const d = Math.abs(p0[i] - q[i]); if (d > eps) off++; if (d > eps + 0.02) assert.fail(`${k.key} ${n}[${i}] ${p0[i]} not ${q[i]}`); } }
      const again = a.clone(); again.computeVertexNormals(); again.computeBoundingSphere(); assert.deepEqual(a.getAttribute('normal').array, again.getAttribute('normal').array);     // three's own normals, bit for bit
      assert.ok(a.boundingSphere!.center.distanceTo(again.boundingSphere!.center) < 1e-9 && Math.abs(a.boundingSphere!.radius - again.boundingSphere!.radius) < 1e-9);
    }
  }
  // in a sharp corner the two back edges meet in a point or do not, and a rounded place can tip that either way
  assert.ok(off < verts / 10_000, `${off} of ${verts} numbers off`); assert.equal(tris, liveTris); assert.ok(checked > live.size * 0.95, `${checked} of ${live.size}`);
});

test('a finished mesh comes back with three\'s own normals and bounds', () => {
  const g = new THREE.TorusKnotGeometry(40, 9, 90, 12); g.translate(5000, 20, -3000); const pos = Array.from(g.getAttribute('position').array, (v) => Math.fround(Math.round(v * 1000) / 1000)), uv = Array.from(g.getAttribute('uv').array), idx = Array.from(g.index!.array);
  const plan = walkLayer([{ kind: 0, pos, uv, idx }, { kind: 1, pos: pos.slice(0, 9), idx: [0, 1, 2] }], 1800), { files } = compileLevel({ gameId: 'g', level: 'l', key: 'k', inputs: [], cellSize: 1800 }, { walks: plan });
  const [[path, bytes]] = [...files].filter(([p]) => p.endsWith('.pjwb')); assert.match(path, /walks\/2,-2\.pjwb$/); const [a, b] = openBlock(bytes, undefined, { name: 'meshes' }).opened.made as MadeMesh[];
  assert.equal(b.kind, 1); assert.equal(b.uv, undefined); assert.equal(b.index.length, 3);
  const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); t.setIndex(idx); t.computeVertexNormals(); t.computeBoundingSphere();
  assert.deepEqual(a.position, t.getAttribute('position').array); assert.deepEqual([...a.index], idx); assert.deepEqual(a.normal, t.getAttribute('normal').array); assert.ok(Math.abs(a.radius - t.boundingSphere!.radius) < 1e-9);
});
test('the town\'s placements come back exactly, and a level made on other ground is noticed', () => {
  const ground = (x: number, z: number) => Math.sin(x) + z / 100, points = Array.from({ length: 400 }, (_, i) => Math.sin(i) * 3000), cars = [{ x: Math.PI, z: -1 / 3, yaw: 1.234567 }, { x: 5, z: 6, yaw: 0 }], dressing = { piles: [{ x: 1.5, y: 2, z: 3, c: 0x9a4f22 }], none: [] };
  const { files, manifest } = compileLevel({ gameId: 'g', level: 'l', key: 'k', inputs: [], cellSize: 1800 }, { town: townLayer({ points, cars, dressing }, ground) });
  const back = townPlan(openBlock(files.get('world/g/l/town/all.pjwb')!).opened.block); assert.deepEqual([...back.points], points); assert.deepEqual(back.cars, cars); assert.deepEqual(back.dressing, dressing); assert.ok(manifest.layers.town.cells.all.everywhere);
  assert.ok(fitsGround(manifest.layers.town, ground)); assert.ok(!fitsGround(manifest.layers.town, (x, z) => ground(x, z) + 0.2)); assert.ok(!fitsGround(undefined, ground));
});
