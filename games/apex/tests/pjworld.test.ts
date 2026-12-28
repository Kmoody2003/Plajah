// The Plajah world format and its visibility rule. Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/pjworld.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { buildPJWorld, decodePJWorld, encodePJWorld, packOct, pjWorldReady, readVertices, SURFACE_CLASSES, unpackOct, type PJMaterial, type PJWorldPart } from '../../../playkit/world/pjworld/format';
import { objectLevel, visibleClusters, type PJView } from '../../../playkit/world/pjworld/cull';
import { classSpan } from '../../../playkit/world/pjworld/format';
import { Ranges } from '../../../playkit/world/pjworld/ranges';

const mat = (id: string, surface: PJMaterial['surface']): PJMaterial => ({ id, surface, textureSet: 't', tile: [1, 1], wall: null, tint: [1, 1, 1], reflectTint: [1, 1, 1], emissive: [0, 0, 0], roughness: 1, metalness: 0, normalScale: 1, weather: 0, patina: false, roofBallast: false, heritageLight: 0, modernLight: false });
function part(object: string, level: number, material: string, at: [number, number, number], seg = 12, castShadow = true): PJWorldPart {
  const g = new THREE.SphereGeometry(5, seg, seg); g.translate(...at);
  return { object, level, material, castShadow, positions: g.attributes.position.array as Float32Array, normals: g.attributes.normal.array as Float32Array, indices: Uint32Array.from(g.index!.array) };
}
function view(eye: [number, number, number], look: [number, number, number], extra: Partial<PJView> = {}): PJView {
  const c = new THREE.PerspectiveCamera(60, 1, 0.5, 500); c.coordinateSystem = THREE.WebGPUCoordinateSystem; c.updateProjectionMatrix();
  c.position.set(...eye); c.lookAt(...look); c.updateMatrixWorld();
  return { viewProj: new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements, camera: eye, shadow: false, pixelScale: 900, maxErrorPx: 1, ...extra };
}
/** positions are kept on a grid of 2^-11 m */
const snap = (v: number): number => Math.round(v * 2048) / 2048 + 0;
/** sorted triangle corner positions, to compare geometry whatever the vertex order */
function soup(w: ReturnType<typeof buildPJWorld>, clusters: number[]): string[] {
  const f = readVertices(w).f, u = new Uint32Array(w.clusters), out: string[] = [];
  for (const c of clusters) for (let t = 0; t < u[c * 16 + 10]; t++) {
    const k = w.triangles[u[c * 16 + 9] + t];
    out.push([k & 255, (k >> 8) & 255, (k >> 16) & 255].map((v) => { const o = (u[c * 16 + 8] + v) * 8; return `${f[o]},${f[o + 1]},${f[o + 2]}`; }).sort().join('|'));
  }
  return out.sort();
}

test('the format and visibility rule import no renderer', () => {
  for (const n of ['format', 'cull', 'shaders', 'renderer', 'ranges']) {
    const src = fs.readFileSync(new URL(`../../../playkit/world/pjworld/${n}.ts`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from\s+['"]three/, `${n}.ts imports three.js`);
  }
});

test('octahedral normals survive packing', () => {
  for (const n of [[0, 1, 0], [0, 0, -1], [-1, 0, 0], [0.6, -0.64, -0.48], [-0.577, 0.577, 0.577]]) {
    const r = unpackOct(packOct(n[0], n[1], n[2])), l = Math.hypot(...n);
    n.forEach((v, i) => assert.ok(Math.abs(v / l - r[i]) < 1e-3, `${n} -> ${r}`));
  }
});

test('every source triangle is kept, classes stay contiguous, and the file round-trips', async () => {
  await pjWorldReady;
  const parts = [part('a', 0, 'glass', [0, 0, 0]), part('a', 0, 'brick', [0, 12, 0], 40), part('b', 0, 'brick', [60, 0, 0])];
  const w = buildPJWorld('t', parts, [{ ...mat('brick', 'opaque'), wall: { size: 1.626, units: [8, 24], bond: 0.5 } }, mat('glass', 'glass')]);
  assert.equal(w.triangleCount, parts.reduce((s, p) => s + p.indices.length / 3, 0));
  const src = parts.flatMap((p) => { const o: string[] = []; for (let i = 0; i < p.indices.length; i += 3) o.push([0, 1, 2].map((k) => { const v = p.indices[i + k] * 3; return `${snap(p.positions[v])},${snap(p.positions[v + 1])},${snap(p.positions[v + 2])}`; }).sort().join('|')); return o; }).sort();
  assert.deepEqual(soup(w, [...Array(w.clusterCount).keys()]), src);
  assert.equal(w.classRanges.opaque[0], 0);
  assert.equal(w.classRanges.glass[0], w.classRanges.opaque[1]);
  assert.equal(w.classRanges.glass[0] + w.classRanges.glass[1], w.clusterCount);
  const bytes = encodePJWorld(w);
  assert.deepEqual(decodePJWorld(bytes), w);
  assert.throws(() => decodePJWorld(bytes.slice(0, bytes.byteLength - 16)), /expected/);
});

test('culling never drops a triangle that faces the camera on screen', async () => {
  await pjWorldReady;
  const w = buildPJWorld('t', [part('a', 0, 'brick', [0, 0, 0], 48), part('b', 0, 'brick', [90, 0, 0], 48)], [mat('brick', 'opaque')]);
  const f = readVertices(w).f, u = new Uint32Array(w.clusters), all = [...Array(w.clusterCount).keys()];
  for (const eye of [[0, 3, 30], [12, 0, 2], [-20, 14, -9]] as [number, number, number][]) {
    const v = view(eye, [0, 0, 0]), vis = new Set(visibleClusters(w, v)), m = new THREE.Matrix4().fromArray(v.viewProj as number[]);
    assert.ok(vis.size < all.length, 'something is culled');
    for (const c of all) if (!vis.has(c)) for (let t = 0; t < u[c * 16 + 10]; t++) {
      const k = w.triangles[u[c * 16 + 9] + t];
      const p = [k & 255, (k >> 8) & 255, (k >> 16) & 255].map((i) => { const o = (u[c * 16 + 8] + i) * 8; return new THREE.Vector3(f[o], f[o + 1], f[o + 2]); });
      const n = new THREE.Vector3().crossVectors(p[1].clone().sub(p[0]), p[2].clone().sub(p[0]));
      const facing = n.dot(new THREE.Vector3(...eye).sub(p[0])) > 1e-4;
      const onScreen = p.some((q) => { const s = q.clone().applyMatrix4(m); return Math.abs(s.x) < 1 && Math.abs(s.y) < 1 && s.z > 0 && s.z < 1; });
      assert.ok(!(facing && onScreen), `cluster ${c} was culled with a visible triangle`);
    }
  }
});

test('an object draws exactly one level, coarser with distance; shadow views draw casters only', async () => {
  await pjWorldReady;
  const parts = [part('a', 0, 'brick', [0, 0, 0], 40), part('a', 1, 'brick', [0, 0, 0], 16), part('a', 2, 'brick', [0, 0, 0], 6), part('lamp', 0, 'brick', [8, 0, 0], 6, false)];
  const w = buildPJWorld('t', parts, [mat('brick', 'opaque')], { a: [0, 0.05, 0.4] }), u = new Uint32Array(w.clusters);
  const levelAt = (z: number): number => objectLevel(w.objects[0].sphere, w.objects[0].errors, 3, view([0, 0, z], [0, 0, 0]));
  assert.deepEqual([10, 100, 450].map(levelAt), [0, 1, 2]);
  for (const z of [10, 100, 450]) {
    const seen = new Set(visibleClusters(w, view([0, 0, z], [0, 0, 0])).filter((c) => u[c * 16 + 12] === 0).map((c) => u[c * 16 + 13]));
    assert.deepEqual([...seen], [levelAt(z)]);
  }
  const shadow = visibleClusters(w, view([0, 0, 40], [0, 0, 0], { shadow: true }));
  assert.ok(shadow.length > 0 && shadow.every((c) => u[c * 16 + 12] === 0));
  assert.throws(() => buildPJWorld('t', [parts[0], parts[2]], [mat('brick', 'opaque')]), /skips level 1/);
});

test('a class is one run of clusters, vertices and triangles; uv, aux and colour reach the vertices', async () => {
  await pjWorldReady;
  const a = part('a', 0, 'glass', [0, 0, 0]), b = part('b', 0, 'brick', [30, 0, 0], 20), n = b.positions.length / 3;
  b.uvs = Float32Array.from({ length: n * 2 }, (_, i) => i / 8); b.aux = Float32Array.from({ length: n }, (_, i) => 2048 * 3 + i / 16); b.colors = new Float32Array(n * 3).fill(0.5); b.maxDist = 700;
  const w = buildPJWorld('t', [a, b], [mat('brick', 'facade'), mat('glass', 'cityGlass')]), { f, u } = readVertices(w), cu = new Uint32Array(w.clusters), cf = new Float32Array(w.clusters);
  const fa = classSpan(w, 'facade'), gl = classSpan(w, 'cityGlass');
  assert.deepEqual([fa.clusters[0], gl.clusters[0], gl.clusters[0] + gl.clusters[1]], [0, fa.clusters[1], w.clusterCount]);
  assert.deepEqual([fa.vertices[0], gl.vertices[0], gl.vertices[0] + gl.vertices[1]], [0, fa.vertices[1], w.vertexCount]);
  assert.deepEqual([fa.triangles[0], gl.triangles[0], gl.triangles[0] + gl.triangles[1]], [0, fa.triangles[1], w.triangleCount]);
  assert.equal(classSpan(w, 'opaque').clusters[1], 0);
  for (let c = 0; c < w.clusterCount; c++) assert.equal(cf[c * 16 + 15], c < fa.clusters[1] ? 700 : 0);
  // every facade vertex carries the uv, aux and colour of the source vertex at the same position
  const at = new Map<string, number>(); for (let i = 0; i < n; i++) at.set(`${snap(b.positions[i * 3])},${snap(b.positions[i * 3 + 1])},${snap(b.positions[i * 3 + 2])},${Math.round(b.uvs[i * 2] * 8)}`, i);
  for (let v = 0; v < fa.vertices[1]; v++) {
    const o = v * 8, i = at.get(`${f[o]},${f[o + 1]},${f[o + 2]},${Math.round(f[o + 4] * 8)}`);
    assert.ok(i !== undefined, 'vertex ' + v); assert.ok(Math.abs(f[o + 5] - b.uvs[i * 2 + 1]) < 0.02); assert.equal(f[o + 6], b.aux[i]); assert.equal(u[o + 7], 0xff808080);
  }
  assert.equal(u[gl.vertices[0] * 8 + 7], 0xffffffff);
  void cu;
});

test('distance limits are measured from the player, for whole objects, in every view', async () => {
  await pjWorldReady;
  const near = part('near', 0, 'brick', [0, 0, 0]), far = part('far', 0, 'brick', [200, 0, 0]), small = part('small', 0, 'brick', [60, 0, 0]); small.maxDist = 40;
  const w = buildPJWorld('t', [near, far, small], [mat('brick', 'facade')]), u = new Uint32Array(w.clusters);
  const objs = (v: PJView): string[] => [...new Set(visibleClusters(w, v).map((c) => w.objects[u[c * 16 + 12]].id))].sort();
  const all = view([100, 0, 300], [100, 0, 0]);
  assert.deepEqual(objs(all), ['far', 'near']);                                                                       // no player given: the camera is the eye
  assert.deepEqual(objs({ ...all, range: { eye: [60, 0, 20], view: 0, shadow: 0 } }), ['far', 'near', 'small']);     // the small one's own limit, from the player's eye
  assert.deepEqual(objs({ ...all, range: { eye: [0, 0, 20], view: 0, shadow: 0 } }), ['far', 'near']);
  assert.deepEqual(objs({ ...all, range: { eye: [0, 0, 20], view: 150, shadow: 0 } }), ['near']);
  assert.deepEqual(objs({ ...all, shadow: true, range: { eye: [0, 0, 20], view: 500, shadow: 30 } }), ['near']);
  assert.deepEqual(objs({ ...all, range: { eye: [0, 0, 20], view: 500, shadow: 30 } }), ['far', 'near']);
  // an emptied slot (a removed page) never draws
  const gone = { ...w, clusters: w.clusters.slice(0) }; new Uint32Array(gone.clusters).fill(0, 0, 16);
  assert.ok(!visibleClusters(gone, all).includes(0) && visibleClusters(w, all).includes(0));
});

test('ranges: first fit, freed neighbours join, nothing is handed out twice', () => {
  const r = new Ranges(100), a = r.take(30), b = r.take(30), c = r.take(30);
  assert.deepEqual([a, b, c, r.take(20), r.used, r.largest], [0, 30, 60, -1, 90, 10]);
  r.give(b, 30); assert.equal(r.largest, 30);
  r.give(c, 30); assert.equal(r.largest, 70);                    // joined with the tail
  assert.equal(r.take(50), 30); r.give(a, 30);
  assert.deepEqual([r.take(30), r.take(20), r.used, r.take(1)], [0, 80, 100, -1]);
  assert.throws(() => r.give(200, 5)); assert.equal(r.take(0), 0);
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(), held: [number, number][] = [], own = new Uint8Array(100), q = new Ranges(100);
  for (let i = 0; i < 2000; i++) {
    if (held.length && rnd() < 0.45) { const [s, n] = held.splice(Math.floor(rnd() * held.length), 1)[0]; q.give(s, n); own.fill(0, s, s + n); }
    else { const n = 1 + Math.floor(rnd() * 12), s = q.take(n); if (s >= 0) { for (let k = s; k < s + n; k++) { assert.equal(own[k], 0); own[k] = 1; } held.push([s, n]); } }
    assert.equal(q.used, own.reduce((x, y) => x + y, 0));
  }
});

test('placed models merged for a worker match three.js merging them', async () => {
  const THREE = await import('three'); const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js'); const { mergePlacements } = await import('../../../playkit/world/pjworld/merge');
  const box = new THREE.BoxGeometry(4, 9, 6), cyl = new THREE.CylinderGeometry(2, 3, 7, 9), src = { box, cyl };
  const mats = [new THREE.Matrix4().makeRotationY(0.7).setPosition(120.25, 3.5, -40), new THREE.Matrix4().makeScale(-1, 1.5, 2).setPosition(-7, 12, 900.125), new THREE.Matrix4().compose(new THREE.Vector3(5, -2, 5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 1.1, -0.2)), new THREE.Vector3(1, 1, 1))];
  const placed = [['box', 0, 3.25], ['cyl', 1, -8], ['box', 2, 100]] as const;
  const want = mergeGeometries(placed.map(([k, m, auxY]) => { const g = src[k].clone().applyMatrix4(mats[m]), p = g.getAttribute('position'); g.setAttribute('cityHeight', new THREE.BufferAttribute(Float32Array.from({ length: p.count }, (_, i) => p.getY(i) + auxY), 1)); return g; }), false)!;
  const f = (g: InstanceType<typeof THREE.BufferGeometry>, n: string): Float32Array => g.getAttribute(n).array as Float32Array;
  const got = mergePlacements({ object: 'o', level: 0, material: 'm', castShadow: true, colors: false, placements: placed.map(([k, m, auxY]) => ({ key: k, matrix: mats[m].elements, auxY })) },
    (k) => { const g = src[k as 'box' | 'cyl']; return { key: k, positions: f(g, 'position'), normals: f(g, 'normal'), uvs: f(g, 'uv'), indices: Uint32Array.from(g.index!.array) }; });
  assert.deepEqual([...got.indices], [...want.index!.array]);
  const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps: number, what: string): void => { assert.equal(a.length, b.length, what); for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= eps, `${what} ${i}: ${a[i]} vs ${b[i]}`); };
  close(got.positions, f(want, 'position'), 0, 'positions'); close(got.aux!, f(want, 'cityHeight'), 0, 'height'); close(got.uvs!, f(want, 'uv'), 0, 'uvs'); close(got.normals, f(want, 'normal'), 2e-6, 'normals');
});

test('line segments are kept whole and in order, in runs the GPU can index, and are never culled by facing', async () => {
  await pjWorldReady;
  // 300 segments of a sagging wire, non-indexed pairs, as utilityGridMeshes.ts makes them
  const n = 300, positions = new Float32Array(n * 6), indices = new Uint32Array(n * 2);
  for (let i = 0; i < n; i++) { positions.set([i, 10 - Math.sin(i / 10), 0, i + 1, 10 - Math.sin((i + 1) / 10), 0], i * 6); indices[i * 2] = i * 2; indices[i * 2 + 1] = i * 2 + 1; }
  const w = buildPJWorld('wire', [{ object: 'w', level: 0, material: 'l', castShadow: false, maxDist: -1, positions, normals: new Float32Array(n * 6), indices }], [mat('l', 'line')]);
  assert.equal(w.triangleCount, n); assert.equal(w.vertexCount, n * 2); assert.deepEqual(w.classRanges.line, [0, w.clusterCount]);
  const u = new Uint32Array(w.clusters), f = new Float32Array(w.clusters), v = readVertices(w).f; let seg = 0;
  for (let c = 0; c < w.clusterCount; c++) {
    const o = c * 16, count = u[o + 10]; assert.ok(count > 0 && count <= 124); assert.equal(f[o + 7], 1); assert.ok(f[o + 15] < 0);
    for (let t = 0; t < count; t++, seg++) for (let k = 0; k < 2; k++) {
      const local = (w.triangles[u[o + 9] + t] >> (8 * k)) & 255, at = (u[o + 8] + local) * 8;
      assert.deepEqual([v[at], v[at + 1], v[at + 2]], [...positions.subarray(seg * 6 + k * 3, seg * 6 + k * 3 + 3)].map(snap));
    }
  }
  assert.equal(seg, n);
  // seen from any side, at any distance inside the frustum
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 5000); cam.position.set(150, 10, -2000); cam.lookAt(150, 10, 0); cam.updateMatrixWorld();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const seen = visibleClusters(w, { viewProj: vp.elements, camera: [150, 10, -2000], pixelScale: 1, maxErrorPx: 1, shadow: false, range: { eye: [150, 10, -2000], view: 500, shadow: 100 } } as unknown as PJView);
  assert.equal(seen.length, w.clusterCount);
});

test('a colour per placement multiplies the model colours, and a mirrored placement is wound the other way', async () => {
  const { mergePlacements } = await import('../../../playkit/world/pjworld/merge');
  const tri = { key: 't', positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), colors: new Float32Array(9).fill(0.5), indices: new Uint32Array([0, 1, 2]) };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], M = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const p = mergePlacements({ object: 'o', level: 0, material: 'm', castShadow: true, colors: true, placements: [{ key: 't', matrix: I, color: [1, 0.5, 0] }, { key: 't', matrix: M, mirrored: true }] }, () => tri);
  assert.deepEqual([...p.colors!.subarray(0, 3)], [0.5, 0.25, 0]); assert.deepEqual([...p.colors!.subarray(9, 12)], [0.5, 0.5, 0.5]);
  assert.deepEqual([...p.indices], [0, 1, 2, 3, 5, 4]);
});

test('the general material keeps its place in the class list, and its two-sided form is never culled by facing', async () => {
  await pjWorldReady;
  assert.deepEqual(SURFACE_CLASSES.slice(0, 11), ['opaque', 'glass', 'stained', 'facade', 'cityGlass', 'ground', 'plain', 'paint', 'line', 'mapped', 'mappedBoth']);   // a saved world stores the number
  const part = (material: string) => ({ object: material, level: 0, material, castShadow: true, maxDist: -1, positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]) });
  const w = buildPJWorld('two', [part('one'), part('both')], [mat('one', 'mapped'), mat('both', 'mappedBoth')]), f = new Float32Array(w.clusters);
  assert.ok(f[w.classRanges.mapped[0] * 16 + 7] < 1); assert.equal(f[w.classRanges.mappedBoth[0] * 16 + 7], 1);
});

test('charts: every triangle is kept once, a chart is one plane of one material, small and curved faces stay out', async () => {
  const { chartParts, chartedId } = await import('../../../playkit/world/pjworld/charts');
  // a 4 x 4 m wall in two halves, a 0.5 m2 triangle beside it, and a triangle with bent normals
  const pos = [0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0, 0, 0, 5, 1, 0, 5, 0, 1, 5, 0, 0, 9, 4, 0, 9, 0, 4, 9], nor = [...Array(7)].flatMap(() => [0, 0, 1]).concat([0.6, 0, 0.8, 0, 0, 1, 0, 0, 1]);
  const part = { object: 'o', level: 0, material: 'm', castShadow: true, positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9]) };
  const r = chartParts([part, { ...part, material: 'g' }], [mat('m', 'opaque'), mat('g', 'glass')], 1.5);
  assert.equal(r.charts.length, 1); assert.deepEqual(r.charts[0].plane.map((v) => v + 0), [0, 0, 1, 0]); assert.equal(r.charts[0].area, 16);
  assert.equal(r.parts.reduce((n, p) => n + p.indices.length, 0), 24);                                       // nothing lost or doubled
  const on = r.parts.filter((p) => p.material === chartedId('m')); assert.equal(on.length, 1); assert.equal(on[0].indices.length, 6); assert.ok(Array.from(on[0].aux!).every((v) => v === 1));
  assert.equal(r.materials.find((m) => m.id === chartedId('m'))!.surface, 'charted'); assert.equal(r.parts.filter((p) => p.material === 'g')[0].indices.length, 12);
});

test('lamp lists: a pixel and its depth lead back to the point that was drawn there, jittered and reversed cameras included', async () => {
  const { projectionRays } = await import('../../../playkit/world/pjworld/lampLists');
  const near = 0.3, far = 3000, W = 1920, H = 1080, p5 = 1.7, p0 = p5 * H / W, view = { axes: [1, 0, 0, 0, 1, 0, 0, 0, 1], camera: [10, 20, 30] } as never;
  for (const reversed of [false, true]) for (const j of [0, 0.004]) {
    const a = reversed ? near / (far - near) : -far / (far - near), b = reversed ? near * far / (far - near) : -near * far / (far - near);
    const P = [p0, 0, 0, 0, 0, p5, 0, 0, j, -2 * j, a, -1, 0, 0, b, 0], q = [3, -2, -25], w = -q[2];   // a point 25 m ahead of the eye
    const px = ((P[0] * q[0] + P[8] * q[2]) / w + 1) / 2 * W, py = (1 - (P[5] * q[1] + P[9] * q[2]) / w) / 2 * H, z = (a * q[2] + b) / w;
    const r = projectionRays(view, W, H, P), d = P[14] / (z + P[10]);
    assert.ok(Math.abs(d - 25) < 1e-6);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(r[i] + (r[12 + i] + r[4 + i] * px + r[8 + i] * py) * d - ([10, 20, 30][i] + q[i])) < 1e-6);
  }
});

test('packed corners: within a quarter of a millimetre far from the origin, normals within half a degree, corners shared by clusters identical', async () => {
  await pjWorldReady; const p = part('far', 0, 'brick', [7000, 40, -6500], 60), w = buildPJWorld('t', [p], [mat('brick', 'opaque')]), { f, u } = readVertices(w), at = new Map<string, number>();
  for (let i = 0; i < p.positions.length; i += 3) at.set([0, 1, 2].map((k) => snap(p.positions[i + k])).join(), i);
  assert.ok(w.clusterCount > 10); assert.equal(w.vertices.byteLength, w.vertexCount * 20);
  for (let v = 0; v < w.vertexCount; v++) {
    const o = v * 8, i = at.get(`${f[o]},${f[o + 1]},${f[o + 2]}`)!; assert.ok(i !== undefined, 'on the shared grid');
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(f[o + k] - p.positions[i + k]) <= 0.00025);
    const n = unpackOct(u[o + 3]), l = Math.hypot(p.normals[i], p.normals[i + 1], p.normals[i + 2]); assert.ok((n[0] * p.normals[i] + n[1] * p.normals[i + 1] + n[2] * p.normals[i + 2]) / l > Math.cos(0.5 * Math.PI / 180));
  }
});
