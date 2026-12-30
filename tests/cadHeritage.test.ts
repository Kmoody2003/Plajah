import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as WebIFC from 'web-ifc';
import { newDrawing, addEntities, wallsFrom, insertBlock } from '../services/cad/draft';
import { parseDxf, writeDxf, dimensionGeometry, feetInches } from '../services/cad/dxf';
import { addOpening } from '../services/cad/walls';
import { itemById, makeBlock, defaultParams, ensureBlockAndLayer } from '../services/cad/library';
import { addLevel, levelView, levelsOf, mergeLevel, removeLevel, withUids, guidFor } from '../services/cad/levels';
import { footprints } from '../services/cad/rooms';
import { bimTo3D } from '../services/cad/bim3d';
import { modelStats } from '../services/cad/mesh';
import { writeIfc } from '../services/cad/ifcWrite';
import { parseIfc } from '../services/cad/ifc';
import { roofSolid, stairsOf } from '../services/cad/roofStairs';
import { calibrate, dpiOf, parseLength, pxToModel, ratioOf, screenMatrix, setScale, straighten, underlayBounds, type Underlay } from '../services/cad/underlay';
import { arrayPolar, arrayRect, chamferEntities, ellipseFrom, leaderFrom, stretchEntities } from '../services/cad/draftMore';
const require = createRequire(import.meta.url);
const near = (a: number, b: number, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const sheet = (o: Partial<Underlay> = {}): Underlay => ({ id: 's', name: 'Bridge, sheet 2', full: 'https://tile.loc.gov/a.tif', px: [14400, 9600], dpi: 400, at: [0, 0], perPx: 1, turn: 0, opacity: 0.6, visible: true, scaled: false, credit: 'Library of Congress, HAER NY-18', rights: 'No known restrictions', pageUrl: 'https://www.loc.gov/item/x/', ...o });
const box = (w = 8000, d = 6000) => withUids(addEntities(newDrawing('House.dxf'), wallsFrom([[0, 0], [w, 0], [w, d], [0, d]], 200, 2700, 'A-WALL', 1, true)));

test('a sheet scanned at 400 dpi and drawn at 1/4 inch to the foot comes out full size', () => {
  const u = setScale(sheet(), 48, 'ft');
  // 36 inches of paper at 1/4" = 1'-0" is 144 feet.
  const b = underlayBounds(u); near(b.max[0] - b.min[0], 144); near(b.max[1] - b.min[1], 96); near(ratioOf(u, 'ft')!, 48);
  near(dpiOf([14400, 9600], undefined, [24, 36])!, 400); assert.equal(setScale(sheet({ dpi: undefined }), 48, 'ft').scaled, false);
});
test('a known length sets the scale, and a wall that should be level becomes level', () => {
  let u = sheet({ perPx: 0.37 }); const p = pxToModel(u, 1000, 2000), q = pxToModel(u, 5000, 2300); u = calibrate(u, p, q, 162);
  const a = pxToModel(u, 1000, 2000), b = pxToModel(u, 5000, 2300); near(Math.hypot(b[0] - a[0], b[1] - a[1]), 162); near(a[0], p[0]); near(a[1], p[1]);
  u = straighten(u, a, b); const c = pxToModel(u, 1000, 2000), d = pxToModel(u, 5000, 2300); near(c[1], d[1]); near(d[0] - c[0], 162);
  const M = screenMatrix(u, { cx: 3, cy: 4, s: 7 }, 800, 600); near(M[0] * 5000 + M[2] * 2300 + M[4], 400 + (d[0] - 3) * 7, 1e-6); near(M[1] * 5000 + M[3] * 2300 + M[5], 300 - (d[1] - 4) * 7, 1e-6);
});
test('lengths are read the way drawings write them', () => {
  near(parseLength(`13'-6 1/2"`, 'in')!, 162.5); near(parseLength('162 FT', 'ft')!, 162); near(parseLength(`5' 3"`, 'mm')!, 1600.2); near(parseLength('7/8"', 'in')!, 0.875); near(parseLength('4.2 m', 'mm')!, 4200); near(parseLength('1,250', 'mm')!, 1250); near(parseLength(`3 1/2'`, 'ft')!, 3.5); near(parseLength('6′-0″', 'ft')!, 6);
  for (const bad of ['', 'x', '0', "-3'", '1:50']) assert.equal(parseLength(bad, 'mm'), null, bad);
  assert.equal(feetInches(162.5), `13'-6 1/2"`); assert.equal(feetInches(143.99), `12'-0"`); assert.equal(feetInches(5.25), '5 1/4"');
  assert.equal(dimensionGeometry({ type: 'dimension', layer: '0', a: [0, 0, 0], b: [10.5, 0, 0], at: [0, 2, 0], height: 1, decimals: 2, inchesPerUnit: 12 }).text.value, `10'-6"`);
});
test('a saved plan opens again as a plan, with its walls, doors, floors and traced sheet', () => {
  let m = box(); const w = m.entities[0] as any; m = { ...m, entities: [addOpening(w, [3000, 0], { kind: 'door', width: 900, item: 'door-single', params: {} })!, ...m.entities.slice(1)] };
  m = addLevel({ ...m, underlays: [setScale(sheet(), 48, 'mm')], roof: { kind: 'hip', pitch: 0.5, overhang: 400 } }, true).model;
  const text = writeDxf(levelView(m, 'L1'), m), back = parseDxf(text, 'House.dxf');
  assert.deepEqual(back.entities, JSON.parse(JSON.stringify(m.entities))); assert.equal(back.levels!.length, 2); assert.equal(back.roof!.kind, 'hip'); assert.equal(back.underlays![0].credit, 'Library of Congress, HAER NY-18');
  assert.ok(text.split('\r\n').every(l => l.length <= 255));
  // Someone moves a line in another program: their geometry wins, and our sheet is still there.
  const edited = parseDxf(text.replace(/\r\n11\r\n(\S+)/, '\r\n11\r\n123.0'), 'House.dxf'); assert.ok(!edited.entities.some(e => e.type === 'wall')); assert.equal(edited.underlays!.length, 1); assert.match(edited.warnings.join(), /another program/);
  assert.equal(parseDxf(text.replace(/\r\n/g, '\n'), 'House.dxf').entities.length, m.entities.length);
});
test('a file from a stranger cannot bring in other addresses or broken numbers', () => {
  const m = { ...box(), underlays: [sheet({ full: 'https://evil.example/a.tif', pageUrl: 'javascript:alert(1)' })] }; const u = parseDxf(writeDxf(m)).underlays![0]; assert.equal(u.full, undefined); assert.equal(u.pageUrl, '');
  const bad = box(); (bad.entities[0] as any).color = '"><script>'; assert.ok(!parseDxf(writeDxf(bad)).entities.some(e => e.type === 'wall'));
});
test('floors: edit one, keep the others', () => {
  const { model, id } = addLevel(box(), true); assert.equal(levelsOf(model).length, 2); assert.equal(levelsOf(model)[1].elevation, 3000); assert.equal(levelView(model, 'L1').entities.length, 4); assert.equal(levelView(model, id).entities.length, 4);
  const up = levelView(model, id), next = mergeLevel(model, id, addEntities(up, [{ type: 'line', layer: '0', a: [0, 0, 0], b: [1, 1, 0] }])); assert.equal(levelView(next, id).entities.length, 5); assert.equal(levelView(next, 'L1').entities.length, 4);
  const one = removeLevel(next, id); assert.equal(one.entities.length, 4); assert.equal(one.levels!.length, 1); assert.equal(new Set(withUids(model).entities.map(e => e.uid)).size, 8);
});
test('the outside of a building, whatever way its walls were drawn', () => {
  const f = footprints(box().entities); assert.equal(f.length, 1); assert.deepEqual([Math.min(...f[0].map(p => p[0])), Math.max(...f[0].map(p => p[0])), Math.max(...f[0].map(p => p[1]))].map(Math.round), [-100, 8100, 6100]);
  const withInner = addEntities(box(), wallsFrom([[4000, 0], [4000, 6000]], 100, 2700, 'A-WALL', 1)); assert.equal(footprints(withInner.entities)[0].length, 4);
});
test('roofs close, and slope at the pitch asked for', () => {
  for (const kind of ['flat', 'gable', 'hip'] as const) for (const [w, d] of [[8000, 6000], [5000, 9000], [6000, 6000]]) {
    const m = { ...box(w, d), roof: { kind, pitch: 0.5, overhang: 300 } }, three = bimTo3D(m), roof = three.elements.find(e => e.cls === 'IfcRoof')!; const s = modelStats({ ...three, meshes: three.meshes.filter(x => roof.meshIds.includes(x.id)) });
    assert.ok(s.watertight, `${kind} ${w}x${d}`); const span = Math.min(w, d) + 200 + 600; near(three.bounds.max[2], kind === 'flat' ? 2950 : 2700 + span / 2 * 0.5, 0.01);
    const long = Math.max(w, d) + 800, h = span / 4; near(s.volume / 1e9, (kind === 'flat' ? long * span * 250 : kind === 'gable' ? long * span * h / 2 : span * h * (long / 2 - span / 6)) / 1e9, 1e-3);
  }
  assert.equal(roofSolid([[0, 0], [8, 0], [8, 4], [4, 4], [4, 8], [0, 8]], { kind: 'hip', pitch: 1, overhang: 0 }, 3, 0.2).made, 'hip');
});
test('a stair climbs exactly to the next floor', () => {
  const it = itemById('stair-straight')!, b = makeBlock(it, defaultParams(it), 'mm'); let m = addLevel(box(), true).model; m = insertBlock(ensureBlockAndLayer(m, b, it.layer), b.name, [1000, 1000], 90, false, it.layer);
  const [s] = stairsOf(m, 'L1'); assert.equal(s.treads, 14); near(s.riser * 15, 3000); near(s.steps[0].plan[0][0], 1000); near(s.steps[13].plan[2][0], 1000 - 14 * 280); near(s.steps[13].plan[2][1], 2000);
});
test('two floors, a stair and a roof survive the trip through IFC, with the same IDs each time', async () => {
  const it = itemById('stair-straight')!, b = makeBlock(it, defaultParams(it), 'mm'); let m = addLevel(box(), true).model; m = insertBlock(ensureBlockAndLayer(m, b, it.layer), b.name, [1000, 1000], 0, false, it.layer); m = { ...m, roof: { kind: 'gable', pitch: 0.6, overhang: 300 }, underlays: [sheet()] };
  const one = writeIfc(m), two = writeIfc(m), ids = (s: string) => [...s.matchAll(/=IFC(?:WALL|SLAB|SPACE|STAIR|ROOF|BUILDINGSTOREY)\('([^']+)'/g)].map(x => x[1]); assert.equal(ids(one).length, 16); assert.deepEqual(ids(one), ids(two)); assert.equal(new Set(ids(one)).size, ids(one).length); assert.match(one, /Traced from: Library of Congress, HAER NY-18/);
  const api = new WebIFC.IfcAPI(); api.SetWasmPath(require.resolve('web-ifc').replace(/[^\\/]+$/, ''), true); await api.Init();
  const back = await parseIfc(api, new TextEncoder().encode(one), 'House.ifc'), by = (c: string) => back.elements.filter(e => e.cls === c);
  assert.equal(by('IfcBuildingStorey').length, 2); assert.equal(by('IfcStair').length, 1); assert.equal(by('IfcRoof').length, 1); assert.ok(by('IfcRoof')[0].meshIds.length && by('IfcStair')[0].meshIds.length);
  near(back.bounds.max[1] - back.bounds.min[1], (bimTo3D(m).bounds.max[2] - bimTo3D(m).bounds.min[2]) / 1000, 0.01);
  // The 3D view and the file agree on what each wall is called.
  const view = bimTo3D(m).elements.filter(e => e.cls === 'IfcWall').map(e => e.guid).sort(); assert.deepEqual(by('IfcWall').map(e => e.guid).sort(), view); assert.match(guidFor('x'), /^[0-3][0-9A-Za-z_$]{21}$/);
});
test('arrays, chamfer, ellipse, leader and stretch', () => {
  const line = (a: number[], c: number[]): any => ({ type: 'line', layer: '0', a: [...a, 0], b: [...c, 0] }), d = addEntities(newDrawing(), [line([0, 0], [100, 0]), line([100, 0], [100, 80])]);
  assert.equal(arrayRect(d, [0], 4, 3, 200, 150).entities.length, 2 + 11); assert.deepEqual((arrayRect(d, [0], 2, 2, 200, 150).entities.at(-1) as any).a, [200, 150, 0]); assert.throws(() => arrayRect(d, [0], 100, 100, 1, 1), /most/);
  const spin = arrayPolar(d, [0], [0, 0], 4); near((spin.entities[2] as any).b[1], 100); assert.equal(spin.entities.length, 5); near((arrayPolar(d, [0], [0, 0], 3, 90).entities.at(-1) as any).b[1], 100);
  const c = chamferEntities(d, 0, [20, 0], 1, [100, 60], 10)!; assert.deepEqual([(c.entities[0] as any).b, (c.entities[1] as any).a, (c.entities[2] as any).a, (c.entities[2] as any).b], [[90, 0, 0], [100, 10, 0], [90, 0, 0], [100, 10, 0]]); assert.equal(chamferEntities(d, 0, [20, 0], 1, [100, 60], 500), null);
  const e = ellipseFrom([0, 0], [10, 0], [3, 25], '0') as any; near(Math.hypot(e.major[0], e.major[1]), 25); near(e.ratio, 0.4);
  const l = leaderFrom([0, 0], [50, 50], 'Cast iron', '0', 5); assert.equal(l.length, 3); assert.equal((l[2] as any).align, 'left'); assert.equal((leaderFrom([0, 0], [-50, 50], 'x', '0', 5)[2] as any).align, 'right');
  const s = stretchEntities(d, [90, -10], [110, 10], 25, 0); assert.equal(s.moved, 2); assert.deepEqual((s.model.entities[0] as any).b, [125, 0, 0]); assert.deepEqual((s.model.entities[1] as any).b, [100, 80, 0]);
  const w = box(), door = addOpening(w.entities[0] as any, [5000, 0], { kind: 'door', width: 900 }) as any, moved = stretchEntities({ ...w, entities: [door, ...w.entities.slice(1)] }, [-500, -500], [500, 500], -1000, 0).model.entities[0] as any; near(moved.openings[0].at, door.openings[0].at + 1000);
});

test('walls that meet are drawn as one piece, and stay whole in 3D', async () => {
  const { flatten2D } = await import('../services/cad/dxf'), { newDrawing } = await import('../services/cad/draft');
  const wall = (a: number[], b: number[], openings: any[] = []): any => ({ type: 'wall', layer: 'A-WALL', a: [...a, 0], b: [...b, 0], thickness: 200, height: 2700, openings, unitsPerMm: 1 });
  const m = { ...newDrawing('x.dxf', 'mm'), entities: [wall([0, 0], [6000, 0]), wall([3000, 0], [3000, 4000])] }, l = flatten2D(m).paths.filter(p => !p.closed), long = l.reduce((s, p) => s + Math.hypot(p.pts[1][0] - p.pts[0][0], p.pts[1][1] - p.pts[0][1]), 0);
  assert.ok(Math.abs(long - (6000 + 200 + 200 + 5800 + 3900 + 3900 + 200)) < 3, `${long}`); assert.ok(!l.some(p => p.pts.every(q => Math.abs(q[1]) < 99 && q[0] > 2800 && q[0] < 3200)), 'no line crosses the joint');
  const open = { ...m, entities: [wall([0, 0], [6000, 0], [{ id: 'o', kind: 'opening', at: 2500, width: 1000 }]), wall([3000, 0], [3000, 4000])] }; assert.ok(flatten2D(open).paths.some(p => p.pts.every(q => Math.abs(q[1]) < 1)), 'the end of a wall in an opening is still drawn');
});
