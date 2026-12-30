// STEP files we write, read back with OpenCASCADE (the reader the CAD room already uses): true round faces, right sizes,
// right volumes, closed solids.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { MECH_PARTS, mechById, mechDefaults, mechModel } from '../services/mech/parts';
import { extrude, lathe, type Solid } from '../services/mech/geometry';
import { findFaces } from '../services/cad/brep';
import { stepText, writeStep } from '../services/cad/stepOut';
import { assemblyStep, modelAsm } from '../services/cad/asm/toStep';
import { stepSays } from '../services/cad/asm/askStep';

type Mesh = { name: string; color?: number[]; brep_faces: unknown[]; attributes: { position: { array: number[] } }; index: { array: number[] } };
let kernel: Promise<{ ReadStepFile: (b: Uint8Array, p: unknown) => { success: boolean; meshes: Mesh[] } }> | null = null;
const read = async (b: Uint8Array, fine = 0.0005) => { kernel ??= createRequire(import.meta.url)('occt-import-js')(); const r = (await kernel!).ReadStepFile(b, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: fine, angularDeflection: 0.2 }); assert.ok(r.success); return r.meshes; };
const volume = (l: Array<{ p: ArrayLike<number>; t: ArrayLike<number> }>) => { let v = 0; for (const { p, t } of l) for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3]; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return v / 6; };
const of = (m: Mesh[]) => volume(m.map(x => ({ p: x.attributes.position.array, t: x.index.array })));
const box = (l: Array<ArrayLike<number>>) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of l) for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); } return [...lo, ...hi]; };
const one = (s: Solid, name = 'Test') => writeStep(name, [{ id: 'a', name, bodies: [{ name, color: '#3366cc', ...s }] }], [{ part: 'a', name, o: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0] }]);
const near = (a: number, b: number, share: number, what = '') => assert.ok(Math.abs(a / b - 1) < share, `${what} ${a} is not ${b}`);

test('round shapes come back with the volume of the true shape, not of the drawing', async () => {
  const ball = lathe(Array.from({ length: 17 }, (_, i): [number, number] => { const a = (i / 16 - 0.5) * Math.PI; return [i % 16 ? 10 * Math.cos(a) : 0, 10 * Math.sin(a)]; }), 24), ring = lathe(Array.from({ length: 24 }, (_, i): [number, number] => [20 + 3 * Math.cos(i * Math.PI / 12), 3 * Math.sin(i * Math.PI / 12)]), 48);
  for (const [name, s, exact, kinds] of [
    ['cylinder', lathe([[0, 0], [5, 0], [5, 10], [0, 10]], 24), Math.PI * 250, { plane: 2, cylinder: 1 }],
    ['cone', lathe([[0, 0], [6, 0], [2, 9], [0, 9]], 32), Math.PI * 3 * (36 + 12 + 4), { plane: 2, cone: 1 }],
    ['point', lathe([[0, 0], [6, 0], [0, 9]], 32), Math.PI * 36 * 3, { plane: 1, cone: 1 }],
    ['tube', lathe([[3, 0], [5, 0], [5, 10], [3, 10]], 48), Math.PI * 160, { plane: 2, cylinder: 2 }],
    ['ball', ball, 4 / 3 * Math.PI * 1000, { sphere: 1 }], ['ring', ring, 2 * Math.PI ** 2 * 20 * 9, { torus: 1 }],
  ] as Array<[string, Solid, number, Record<string, number>]>) {
    const w = one(s), m = await read(w.bytes, 0.0002); assert.deepEqual(Object.fromEntries(Object.entries(w.faces).filter(x => x[1])), kinds, name); assert.equal(m.length, 1, name); assert.equal(m[0].brep_faces.length, Object.values(kinds).reduce((a, b) => a + b), name); near(of(m), exact, 0.006, name); assert.deepEqual(w.flat, []);
    const drawn = volume([{ p: s.positions, t: s.indices }]); assert.ok(Math.abs(of(m) - exact) < Math.abs(drawn - exact) || name === 'point', `${name}: better than the drawing`);
  }
});

test('a hexagon stays six flat sides and a slot keeps its half-round ends', () => {
  const hex = extrude(Array.from({ length: 6 }, (_, i): [number, number] => [Math.cos(i * Math.PI / 3) * 5, Math.sin(i * Math.PI / 3) * 5]), [], 0, 4); assert.equal(one(hex).faces.plane, 8);
  const w = assemblyStep(modelAsm(mechModel(mechById('link-bar')!, mechDefaults(mechById('link-bar')!)), { id: 'link-bar', params: {} })); assert.deepEqual([w.faces.plane, w.faces.cylinder], [4, 4]);
});

for (const [k, share] of [0, 1, 2].map(i => [i, MECH_PARTS.filter((_, n) => n % 3 === i)] as const)) test(`every library part reads back closed and the right size (${k + 1} of 3)`, async () => {
  for (const p of share) {
    const b = p.build(mechDefaults(p)), w = writeStep(p.name, [{ id: 'a', name: p.name, bodies: b.map(x => ({ name: x.name, color: x.color, ...x.solid })) }], [{ part: 'a', name: p.name, o: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0] }]);
    assert.deepEqual(w.open, [], `${p.id} is closed`); if (p.id === 'compression-spring') { assert.deepEqual(w.flat, [p.name]); continue; } // nine thousand flats: written, and said so
    const m = await read(w.bytes, 0.001), A = box(b.map(x => x.solid.positions)), B = box(m.map(x => x.attributes.position.array)), size = Math.hypot(A[3] - A[0], A[4] - A[1], A[5] - A[2]);
    assert.equal(m.length, w.solids, p.id); assert.equal(m.reduce((n, x) => n + x.brep_faces.length, 0), Object.values(w.faces).reduce((x, y) => x + y), `${p.id} faces`); near(of(m), volume(b.map(x => ({ p: x.solid.positions, t: x.solid.indices }))), 0.035, p.id); A.forEach((v, i) => assert.ok(Math.abs(v - B[i]) < size * 0.004, `${p.id} side ${i}: ${v} and ${B[i]}`));
  }
});

test('holes are true cylinders of the size asked for', () => {
  const p = mechById('drilled-plate')!, b = p.build({ ...mechDefaults(p), w: 80, h: 50, t: 6, holes: '0 0 10; 20 10 5.5; -20 -10 3.2' })[0].solid, f = findFaces(b.positions, b.indices)[0].faces.flatMap(x => (x.s.k === 'cylinder' ? [[x.s.r * 2, x.out] as const] : []));
  assert.deepEqual(f.map(x => Number(x[0].toFixed(6))).sort((x, y) => x - y), [3.2, 5.5, 10]); assert.ok(f.every(x => !x[1]), 'they face inwards');
});

test('a shape from a file keeps its holes too, and a hollow stays hollow', async () => {
  const part = mechById('nema17-plate')!, m = mechModel(part, mechDefaults(part)), w = assemblyStep(modelAsm(m)); assert.deepEqual([w.faces.plane, w.faces.cylinder], [6, 5]); assert.equal(stepSays(w), '');
  const outer = extrude([[0, 0], [20, 0], [20, 20], [0, 20]], [], 0, 20), inner = extrude([[5, 5], [15, 5], [15, 15], [5, 15]], [], 5, 15), n = outer.positions.length / 3; for (let i = 0; i < inner.indices.length; i += 3) outer.indices.push(inner.indices[i] + n, inner.indices[i + 2] + n, inner.indices[i + 1] + n); outer.positions.push(...inner.positions);
  const h = one(outer); assert.equal(h.solids, 1); near(of(await read(h.bytes)), 7000, 1e-6);
});

test('gears are written flat by flat, and it says so', () => { const p = mechById('spur-gear')!, w = assemblyStep(modelAsm(mechModel(p, mechDefaults(p)), { id: p.id, params: {} })); assert.equal(w.flat.length, 1); assert.match(stepSays(w), /small flat faces/); });
test('names survive in any language', () => { assert.equal(stepText("it's"), "'it''s'"); assert.equal(stepText('Größe 5'), "'Gr\\X2\\00F6\\X0\\\\X2\\00DF\\X0\\e 5'"); });
