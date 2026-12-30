// Assemblies: the joint solver against closed-form answers, the standard parts against their published sizes, the parts
// list, the clash check, and saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MECH_PARTS, BEARINGS, HEX, SHCS, WASHER, mechById, mechDefaults } from '../services/mech/parts';
import { CSK, EXTRUSIONS, LMUU, ORINGS, PLATE96, extrusionOutline, readHoles } from '../services/mech/standard';
import { area } from '../services/mech/geometry';
import { EXAMPLES, FOUR_BAR, fourBar, linearStage, opticalPost } from '../services/cad/asm/examples';
import { addLib, addModel, addPart, alike, bodiesOf, boxOf, defOf, editJoint, emptyAssembly, explode, fit, hold, itemOf, join, link, listCsv, load, partsList, pointsOf, reach, removeItems, resize, save, sizeFor, toModel, volumeOf } from '../services/cad/asm/assembly';
import { drive, freedom, pullTo, solve } from '../services/cad/asm/solve';
import { findClashes } from '../services/cad/asm/clash';
import { matrix, place, spin, len, sub, STILL, type V3 } from '../services/cad/asm/math';
import { named, pickPoint, roundPoints } from '../services/cad/asm/picks';
import type { Assembly, Body, Joint } from '../services/cad/asm/types';
import { parseLaunch } from '../services/build/launch';
import { modelStats } from '../services/cad/mesh';

const joint = (a: Assembly, name: string): Joint => a.joints.find(j => j.name === name)!;
const box = (shape: Parameters<typeof boxOf>[0]) => { const [lo, hi] = boxOf(shape); return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]; };
const lib = (part: string, params: Record<string, number | string> = {}) => ({ kind: 'lib' as const, part, params });
const near = (a: number, b: number, t: number, what = '') => assert.ok(Math.abs(a - b) <= t, `${what} ${a} is not ${b} within ${t}`);
const end = (a: Assembly, item: string, id: string) => ({ item, point: pointsOf(defOf(a, item)!.shape).find(p => p.id === id)! });
const clashes = (a: Assembly) => findClashes(new Map(a.defs.map(d => [d.id, bodiesOf(d.shape)])), a.items.map(i => ({ id: i.id, def: i.def, matrix: matrix(i.pose) })));

test('four-bar linkage: the rocker matches the closed-form answer all the way round', () => {
  let a = fourBar(); const { ground: d, crank: r, coupler: c, rocker: k } = FOUR_BAR, crank = joint(a, 'Crank').id, rocker = joint(a, 'Rocker').id; let worst = 0;
  for (let step = 1; step <= 36; step++) {
    const th = 1.05 + step * Math.PI / 18, m = drive(a, [{ joint: crank, what: 'turn', value: th }]); assert.ok(m.reached, `stuck at step ${step}`); a = m.asm;
    // Crank pin to rocker pivot, then the triangle of coupler and rocker on it (rocker above the line, as built).
    const px = d - r * Math.cos(th), py = -r * Math.sin(th), e = Math.hypot(px, py), psi = Math.atan2(-py, -px) - Math.acos((e * e + k * k - c * c) / (2 * e * k)); const got = a.joints.find(j => j.id === rocker)!.turn;
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(got - psi), Math.cos(got - psi))));
  }
  assert.ok(worst < 1e-6, `worst angle error ${worst} rad`); assert.equal(freedom(a), 1); near(joint(a, 'Crank').turn, 1.05 + 4 * Math.PI, 2 * Math.PI + 1e-6);
});

/** Crank in a bearing block, rod, and a block on a slide. */
function sliderCrank(r = 25, l = 80) {
  let a = emptyAssembly(); const add = (p: string, q: Record<string, number | string>, pose = STILL) => { const x = addLib(a, p, q, { pose }); a = x.asm; return x.id; };
  const base = add('link-bar', { length: 150 }), crank = add('link-bar', { length: r }), rod = add('link-bar', { length: l }), block = add('link-bar', { length: 20 });
  const go = (ask: Parameters<typeof join>[1]) => { const x = join(a, ask); assert.ok(x.ok, x.why); a = x.asm; return x.id; };
  const j1 = go({ kind: 'hinge', a: end(a, base, 'hole-a-top'), b: end(a, crank, 'hole-a-bottom'), turn: 0.6 }); go({ kind: 'hinge', a: end(a, crank, 'hole-b-top'), b: end(a, rod, 'hole-a-bottom'), turn: -0.8 });
  // Along +x of the base, through the crank's axle; the block hinges on the rod.
  const rail = { item: base, point: { name: 'Rail', kind: 'face' as const, p: [0, 0, 15] as V3, z: [1, 0, 0] as V3, x: [0, 0, 1] as V3 } }, foot = { item: block, point: { name: 'Shoe', kind: 'face' as const, p: [0, 0, 0] as V3, z: [1, 0, 0] as V3, x: [0, 0, 1] as V3 } };
  const s = go({ kind: 'slider', a: rail, b: foot, flip: true, gap: 100, turn: 0 }); go({ kind: 'hinge', a: end(a, rod, 'hole-b-top'), b: end(a, block, 'hole-a-bottom') }); return { a, crank: j1, slide: s };
}
test('slider-crank: the slide matches r cos + sqrt(l2 - r2 sin2)', () => {
  // The rod sits on top of the block's level, so the block's hinge is on the same axis height; solve must find it.
  const r = 25, l = 80, s = sliderCrank(r, l); let a = s.a; assert.equal(freedom(a), 1);
  for (let k = 1; k <= 24; k++) { const th = 0.6 + k * Math.PI / 12, m = drive(a, [{ joint: s.crank, what: 'turn', value: th }]); assert.ok(m.reached); a = m.asm; near(a.joints.find(j => j.id === s.slide)!.gap, r * Math.cos(th) + Math.sqrt(l * l - (r * Math.sin(th)) ** 2), 1e-6, `at ${th}`); }
});

test('limits: a joint stops at its limit, and so does whatever drives it', () => {
  const a = linearStage(), turn = joint(a, 'Motor turns the screw').id, m = drive(a, [{ joint: turn, what: 'turn', value: -2 * Math.PI * 30 }]); assert.equal(m.reached, false);
  const at = joint(m.asm, 'Carriage').gap; assert.ok(at <= 65 + 1e-3 && at > 64.5, `carriage at ${at}`);
  const b = drive(a, [{ joint: joint(a, 'Carriage').id, what: 'gap', value: 500 }]); near(joint(b.asm, 'Carriage').gap, 65, 1e-3); assert.equal(b.reached, false);
  const four = fourBar(), lim = editJoint(four, joint(four, 'Crank').id, { minTurn: 0.5, maxTurn: 1.5 }); assert.ok(lim.ok); const c = drive(lim.asm, [{ joint: joint(four, 'Crank').id, what: 'turn', value: 4 }]); near(joint(c.asm, 'Crank').turn, 1.5, 1e-6); assert.equal(c.reached, false);
});

test('a linkage that cannot go right round stops instead of tearing or flipping', () => {
  let a = fourBar(); const crank = a.items.find(i => i.name === 'Crank')!, r = resize(a, crank.id, { length: 65 }); assert.ok(r.ok); a = r.asm;
  const m = drive(a, [{ joint: joint(a, 'Crank').id, what: 'turn', value: 20 }]); assert.equal(m.reached, false); assert.ok(solve(m.asm).ok);
});

test('dragging a part moves the rest and leaves every joint whole', () => {
  const a = fourBar(), rocker = a.items.find(i => i.name === 'Rocker')!, tip: V3 = [70, 0, 5], from = place(rocker.pose, tip), s = solve(a, { pulls: [{ item: rocker.id, at: tip, to: [from[0] - 12, from[1], from[2]] }] });
  assert.ok(s.ok, `miss ${s.miss}`); const now = place(s.poses.get(rocker.id)!, tip); assert.ok(now[0] < from[0] - 5, `moved ${from[0] - now[0]}`); near(now[2], from[2], 1e-6);
  const post = opticalPost(), p = post.items.find(i => i.name === 'Post')!, up = solve(post, { pulls: [{ item: p.id, at: [0, 0, 75], to: [p.pose.t[0], p.pose.t[1], p.pose.t[2] + 95] }] }); near(up.poses.get(p.id)!.t[2] - p.pose.t[2], 20, 0.05, 'lifted to its point, 20 mm up');
});

test('dragging a carriage on a screw goes all the way, not half a turn at a time', () => {
  const a = linearStage(), j = joint(a, 'Carriage'), it = itemOf(a, j.b.item)!, from = it.pose.t, z = place(itemOf(a, j.a.item)!.pose, j.a.point.z).map((v, k) => v - itemOf(a, j.a.item)!.pose.t[k]) as V3, b = pullTo(a, it.id, [0, 0, 0], [from[0] + z[0] * 30, from[1] + z[1] * 30, from[2] + z[2] * 30], 5000);
  near(joint(b, 'Carriage').gap - j.gap, 30, 0.01, 'carriage travel'); near(Math.abs(joint(b, 'Motor turns the screw').turn), 30 / 8 * 2 * Math.PI, 0.01, 'screw turns');
});
test('screw, gears, belt and rack: turns carry over in the right proportion and the right way', () => {
  const a = linearStage(), m = drive(a, [{ joint: joint(a, 'Motor turns the screw').id, what: 'turn', value: 2 * Math.PI }]); near(Math.abs(joint(m.asm, 'Carriage').gap - joint(a, 'Carriage').gap), 8, 1e-6, 'one turn'); assert.equal(freedom(a), 1);
  const pair = (other: { part: string; params: Record<string, number | string>; at: V3; kind: 'hinge' | 'slider' }) => { let g = addLib(emptyAssembly(), 'drilled-plate', { w: 200, h: 200, holes: `0 0 5; ${other.at[0]} ${other.at[1]} 5` }, { pose: STILL }).asm; const base = g.items[0].id, one = addLib(g, 'spur-gear', { module: 2, teeth: 20 }); g = one.asm; const two = addLib(g, other.part, other.params); g = two.asm; const j1 = join(g, { kind: 'hinge', a: end(g, base, 'hole-1-top'), b: end(g, one.id, 'bore-bottom'), turn: 0.3 }); g = j1.asm; return { g, base, one: one.id, two: two.id, j1: j1.id }; };
  const s = pair({ part: 'spur-gear', params: { module: 2, teeth: 40 }, at: [60, 0, 0], kind: 'hinge' }), j2 = join(s.g, { kind: 'hinge', a: end(s.g, s.base, 'hole-2-top'), b: end(s.g, s.two, 'bore-bottom'), turn: 0 }); const l = link(j2.asm, { kind: 'gear', a: s.j1, b: j2.id }); assert.ok(l.ok, l.why);
  const t0 = l.asm.joints[1].turn, g = drive(l.asm, [{ joint: s.j1, what: 'turn', value: 0.3 + 1 }]); assert.ok(g.reached); near(g.asm.joints[1].turn - t0, -0.5, 1e-6, 'half speed, other way'); assert.equal(freedom(l.asm), 1);
  // Teeth sit in gaps: the two gears touch or nearly touch but never bite, at any angle.
  for (const k of [0, 0.07, 0.2, 0.33]) { const at = drive(l.asm, [{ joint: s.j1, what: 'turn', value: 0.3 + k }]).asm; assert.ok(!clashes(at).some(c => c.how === 'overlap' && [c.a, c.b].includes(s.one) && [c.a, c.b].includes(s.two)), `teeth bite at ${k}`); }
  const belt = link(j2.asm, { kind: 'belt', a: s.j1, b: j2.id }), b2 = drive(belt.asm, [{ joint: s.j1, what: 'turn', value: 1.3 }]); near(b2.asm.joints[1].turn - belt.asm.joints[1].turn, 0.5, 1e-6, 'belt, same way');
  const w = pair({ part: 'gear-rack', params: { module: 2, teeth: 30, height: 10 }, at: [80, 0, 0], kind: 'slider' }), way: V3 = [0, 1, 0], sl = join(w.g, { kind: 'slider', a: { item: w.base, point: { name: 'Way', kind: 'face', p: [20, 0, 5], z: way, x: [0, 0, 1] } }, b: { item: w.two, point: { name: 'Slide', kind: 'face', p: [0, 0, 0], z: [1, 0, 0], x: [0, 0, 1] } }, flip: true, turn: 0 }); assert.ok(sl.ok);
  const rk = link(sl.asm, { kind: 'rack', a: w.j1, b: sl.id }); assert.ok(rk.ok, rk.why); const r2 = drive(rk.asm, [{ joint: w.j1, what: 'turn', value: 0.3 + 1 }]); near(r2.asm.joints[1].gap - rk.asm.joints[1].gap, 20, 1e-6, 'pitch radius x turn: gear at the left turning anticlockwise pushes the rack up');
  for (const k of [0, 0.1, 0.25]) assert.ok(!clashes(drive(rk.asm, [{ joint: w.j1, what: 'turn', value: 0.3 + k }]).asm).some(c => c.how === 'overlap' && c.a !== w.base && c.b !== w.base), `rack bites at ${k}`);
});

test('every kind of joint leaves the freedom it should', () => {
  const free: Record<string, number> = { fixed: 0, hinge: 1, slider: 1, cylinder: 2, ball: 3, flat: 3 };
  for (const kind of Object.keys(free) as Joint['kind'][]) { let a = addLib(emptyAssembly(), 'drilled-plate').asm; const b = addLib(a, 'round-pin', {}, { pose: { t: [70, 12, 9], q: spin([1, 2, 3], 0.7) } }); a = b.asm; const j = join(a, { kind, a: end(a, a.items[0].id, 'hole-1-top'), b: end(a, b.id, 'end-a') }); assert.ok(j.ok); assert.ok(solve(j.asm).ok, kind); assert.equal(freedom(j.asm), free[kind], kind); }
  let a = addLib(emptyAssembly(), 'drilled-plate').asm; const b = addLib(a, 'round-pin'); a = b.asm; const j = join(a, { kind: 'ball', a: end(a, a.items[0].id, 'hole-1-top'), b: end(a, b.id, 'end-a'), limits: { maxTurn: 0.3 } }), it = itemOf(j.asm, b.id)!, s = solve(j.asm, { pulls: [{ item: b.id, at: [0, 0, 12], to: [it.pose.t[0] + 40, it.pose.t[1], it.pose.t[2]] }] }); assert.ok(s.ok); near(Math.asin((place(s.poses.get(b.id)!, [0, 0, 12])[0] - it.pose.t[0]) / 12), 0.3, 1e-3, 'lean');
});

test('impossible joints are turned down and change nothing', () => {
  const a = fourBar(), base = a.items[0].id, pin = a.items.find(i => i.name.startsWith('Round pin'))!.id, r = join(a, { kind: 'fixed', a: end(a, base, 'hole-b-top'), b: end(a, pin, 'end-b') }); assert.equal(r.ok, false); assert.equal(r.asm, a); assert.ok(r.why);
  assert.equal(join(a, { kind: 'hinge', a: end(a, base, 'hole-a-top'), b: end(a, base, 'hole-b-top') }).ok, false);
});

test('standard parts: sizes from the standards, and every named point sits on the part', () => {
  const scr = box(lib('socket-screw', { size: 'M5', length: 20 })); near(scr[0], 8.5, 0.01, 'ISO 4762 M5 head'); near(scr[2], 25, 0.01, 'M5x20 with its head');
  assert.deepEqual([SHCS.M3.dk, SHCS.M3.k, SHCS.M3.key, SHCS.M8.dk, SHCS['M2.5'].dk], [5.5, 3, 2.5, 13, 4.5]); assert.deepEqual([HEX.M5.s, HEX.M5.m, HEX.M8.s, HEX.M8.m], [8, 4.7, 13, 6.8]); assert.deepEqual(WASHER.M5, { d1: 5.3, d2: 10, h: 1 });
  const nut = box(lib('hex-nut', { size: 'M5' })); near(Math.min(nut[0], nut[1]), 8, 0.01, 'ISO 4032 M5 across flats'); near(nut[2], 4.7, 1e-6);
  near(box(lib('countersunk-screw', { size: 'M5', length: '20' }))[2], 20, 1e-6, 'a countersunk length includes the head'); near(CSK.M5.cone, 11.2, 1e-9);
  for (const [k, d, D, B] of [['608', 8, 22, 7], ['6000', 10, 26, 8], ['6204', 20, 47, 14]] as const) { assert.deepEqual([BEARINGS[k].d, BEARINGS[k].D, BEARINGS[k].B], [d, D, B]); const b = box(lib('ball-bearing', { series: k })); near(b[0], D, 0.01); near(b[2], B, 1e-6); }
  assert.deepEqual(LMUU.LM8UU, { d: 8, D: 15, L: 24 }); near(box(lib('linear-bearing'))[2], 24, 1e-6);
  const plate = box(lib('well-plate-96')); near(plate[0], 127.76, 0.001, 'SLAS 1'); near(plate[1], 85.48, 0.001); const a1 = pointsOf(lib('well-plate-96')).find(p => p.id === 'a1')!.p, h12 = pointsOf(lib('well-plate-96')).find(p => p.id === 'h12')!.p; near(a1[0] + 127.76 / 2, 14.38, 1e-6); near(85.48 / 2 - a1[1], 11.24, 1e-6); near(h12[0] - a1[0], 99, 1e-6); near(a1[1] - h12[1], 63, 1e-6); assert.equal(PLATE96.pitch, 9);
  const slide = box(lib('slide')); near(slide[0], 75, 1e-4); near(slide[1], 25, 1e-4); const cell = box(lib('cuvette')); near(cell[0], 12.5, 1e-4); near(cell[2], 45, 1e-4);
  const board = box(lib('breadboard')); near(board[0], 200, 1e-3); near(board[2], 12.7, 1e-4); const h = pointsOf(lib('breadboard')).filter(p => p.kind === 'hole'); assert.equal(h.length, 64); near(h[1].p[0] - h[0].p[0], 25, 1e-9); assert.equal(h[0].d, 6);
  near(box(lib('nema17-motor', { shaft: 'None' }))[0], 42.3, 0.01); const n = pointsOf(lib('nema17-motor')).filter(p => p.kind === 'hole'); near(n[0].p[0] - n[1].p[0], 31, 1e-9); const n23 = pointsOf(lib('nema23-motor')).filter(p => p.kind === 'hole'); near(n23[0].p[0] - n23[1].p[0], 47.14, 1e-9);
  near(box(lib('gt2-pulley'))[0], 16, 0.02); const o = box(lib('o-ring', { size: '014' })); near(o[0], ORINGS['014'][0] + 2 * ORINGS['014'][1], 0.02); near(o[2], 1.78, 0.01); near(box(lib('spur-gear', { module: 2, teeth: 20 }))[0], 44, 0.05);
  for (const [id, e] of Object.entries(EXTRUSIONS)) near(Math.abs(area(extrusionOutline(id))) - Math.PI * e.bore ** 2 / 4, e.area, e.area * 0.01, `profile ${id}`);
  for (const p of MECH_PARTS) { const s = lib(p.id), [lo, hi] = boxOf(s), pts = pointsOf(s); assert.ok(pts.length && pts.some(q => q.id === p.main), p.id); assert.equal(new Set(pts.map(q => q.id)).size, pts.length); for (const q of pts) { near(len(q.z), 1, 1e-9); for (let d = 0; d < 3; d++) assert.ok(q.p[d] >= lo[d] - 0.01 && q.p[d] <= hi[d] + 0.01, `${p.id} ${q.id}`); } assert.ok(volumeOf(bodiesOf(s)) > 0); }
});

test('every size of every part is a closed solid', () => {
  for (const p of MECH_PARTS) for (const d of p.params.filter(q => q.kind === 'choice')) for (const c of d.choices!) for (const b of bodiesOf(lib(p.id, { ...mechDefaults(p), [d.key]: c }))) assert.ok(modelStats({ meshes: [{ id: 'm', name: '', positions: b.positions, indices: b.indices }] } as never).watertight, `${p.id} ${c} ${b.name}`);
});

test('putting a screw in a hole: right size, head on the face, and the other holes like it', () => {
  let a = addLib(emptyAssembly(), 'drilled-plate').asm; const plate = a.items[0].id, hole = pointsOf(defOf(a, plate)!.shape).find(p => p.id === 'hole-1-top')!; assert.deepEqual(sizeFor(mechById('socket-screw')!, hole.d), { size: 'M5' }); assert.deepEqual(sizeFor(mechById('heat-insert')!, 5.6), { size: 'M4' });
  const f = fit(a, 'socket-screw', { size: 'M5', length: 12 }, { item: plate, point: hole }); assert.ok(f.ok); assert.equal(f.why, undefined); a = f.asm; const [lo, hi] = reach(a, i => i.id === f.id); near(hi[2], 5 + 5, 1e-4, 'top of the head'); near(lo[2], 5 - 12, 1e-4, 'tip'); near((lo[0] + hi[0]) / 2, hole.p[0], 1e-4);
  const more = alike(pointsOf(defOf(a, plate)!.shape), hole); assert.equal(more.length, 3); for (const p of more) a = fit(a, 'socket-screw', { size: 'M5', length: 12 }, { item: plate, point: p }).asm; assert.equal(a.defs.length, 2, 'four screws share one shape'); assert.equal(partsList(a).rows[1].count, 4);
  assert.match(fit(a, 'socket-screw', { size: 'M8', length: 12 }, { item: plate, point: hole }).why ?? '', /8 mm across/); assert.ok(!clashes(a).some(c => c.how === 'overlap')); assert.deepEqual(readHoles('0 0 5; 900 0 5; x; 1 1 5', 80, 50), [[0, 0, 5]]);
});

test('parts list: counts, and masses that add up', () => {
  const a = opticalPost(), l = partsList(a); assert.equal(l.count, a.items.length); assert.equal(l.rows.find(r => r.name.startsWith('Flat washer'))!.count, 2); near(l.grams, l.rows.reduce((s, r) => s + r.count * (r.each ?? 0), 0), 1e-9);
  const plate = addLib(emptyAssembly(), 'drilled-plate', { w: 100, h: 50, t: 10, holes: '' }).asm; near(partsList(plate).grams, 100 * 50 * 10 * 2700 / 1e6, 1e-3, 'aluminium block'); const steel = { ...plate, defs: plate.defs.map(d => ({ ...d, material: 'steel' })) }; near(partsList(steel).grams, 392.5, 1e-3);
  assert.equal(partsList(addLib(emptyAssembly(), 'nema17-motor').asm).grams, 390); assert.equal(partsList(addLib(emptyAssembly(), 'extrusion-2020', { length: 500 }).asm).grams, 250); assert.equal(partsList(addLib(emptyAssembly(), 'well-plate-96').asm).unknown, 1);
  const csv = listCsv(a); assert.match(csv, /^Part,Standard,Count/); assert.match(csv, new RegExp(`Total,,${a.items.length},`)); const bad = { ...plate, defs: plate.defs.map(d => ({ ...d, name: '=1+1' })) }; assert.match(listCsv(bad), /'=1\+1/);
});

test('clash check: overlap, touching and clear are told apart', () => {
  const two = (t: V3) => { const a = addLib(emptyAssembly(), 'drilled-plate', { w: 20, h: 20, t: 10, holes: '' }, { pose: STILL }).asm; return clashes(addLib(a, 'drilled-plate', { w: 20, h: 20, t: 10, holes: '' }, { pose: { t, q: [0, 0, 0, 1] } }).asm); };
  assert.equal(two([10, 3, 4])[0].how, 'overlap'); assert.equal(two([0, 0, 0])[0]?.how, 'overlap', 'exactly on top of each other'); assert.equal(two([0, 0, 10])[0].how, 'touch'); assert.equal(two([20, 5, 0])[0].how, 'touch'); assert.equal(two([0, 0, 10.5]).length, 0); assert.equal(two([19, 0, 0])[0].how, 'overlap'); assert.equal(two([19.95, 0, 0])[0].how, 'touch', 'less than a tenth deep');
  let a = addLib(emptyAssembly(), 'drilled-plate', { w: 60, h: 60, t: 40, holes: '' }, { pose: STILL }).asm; a = addLib(a, 'round-pin', {}, { pose: { t: [0, 0, 10], q: [0, 0, 0, 1] } }).asm; assert.equal(clashes(a)[0]?.how, 'overlap', 'wholly inside');
  for (const e of EXAMPLES) assert.deepEqual(clashes(e.make()).filter(c => c.how === 'overlap'), [], e.id);
});

test('pulling apart keeps the held part still and separates the rest', () => {
  const a = opticalPost(), x = explode(a, 1); assert.equal(x.size, a.items.length); assert.deepEqual(x.get(a.items[0].id), [0, 0, 0]); const post = a.items.find(i => i.name === 'Post')!; assert.ok(x.get(post.id)![2] > 40); assert.ok([...explode(a, 0).values()].every(v => len(v) === 0));
});

test('saving and opening gives the same assembly, and damage is left out', () => {
  let a = linearStage(); const tri: Body = { name: 'Mine', color: '#112233', positions: Float32Array.from([0, 0, 0, 1.5, 0, 0, 0, 2, 0, 0, 0, 3]), indices: Uint32Array.from([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]) }; a = addPart(a, { kind: 'mesh', bodies: [tri] }, { name: 'Printed bit' }).asm;
  const b = load(save(a)); assert.deepEqual(JSON.parse(save(b)), JSON.parse(save(a))); assert.ok(solve(b).ok); near(volumeOf(bodiesOf(b.defs.at(-1)!.shape)), 1.5, 1e-6);
  assert.throws(() => load('{}'), /not a Plajah assembly/); assert.throws(() => load('hello'), /not a Plajah assembly/); assert.throws(() => load('{"app":"plajah-assembly","v":2}'), /newer/);
  const raw = JSON.parse(save(a)); raw.items[2].pose.t = [1, null, 3]; raw.defs[0].shape.part = 'nope'; raw.joints.push({ id: 'zz', kind: 'hinge' }); const c = load(JSON.stringify(raw)); assert.ok(c.items.length < a.items.length); assert.ok(c.joints.every(j => c.items.some(i => i.id === j.a.item) && c.items.some(i => i.id === j.b.item)));
});

test('changing a size moves everything joined to it; taking parts out takes their joints too', () => {
  const a = opticalPost(), holder = a.items.find(i => i.name === 'Post holder')!, post = a.items.find(i => i.name === 'Post')!, cell = a.items.find(i => i.name === 'Cuvette')!, r = resize(a, post.id, { length: '100' }); assert.ok(r.ok); near(itemOf(r.asm, cell.id)!.pose.t[2] - cell.pose.t[2], 25, 1e-6);
  const g = removeItems(a, [holder.id]); assert.ok(g.joints.every(j => j.a.item !== holder.id && j.b.item !== holder.id)); assert.equal(g.defs.length, a.defs.length - 1); assert.ok(removeItems(a, [a.items[0].id]).items.some(i => i.held)); assert.equal(hold(a, post.id).items.filter(i => i.held).length, 1);
});

test('pointing at a plain mesh finds its holes, rods and faces', () => {
  const s = lib('drilled-plate'), [b] = bodiesOf(s), own = pointsOf(s), hit = (at: V3, z: V3): number => { let best = -1, d = Infinity; for (let i = 0; i < b.indices.length / 3; i++) { const v = [0, 1, 2].map(k => { const q = b.indices[3 * i + k] * 3; return [b.positions[q], b.positions[q + 1], b.positions[q + 2]] as V3; }), n = [(v[1][1] - v[0][1]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][1] - v[0][1]), (v[1][2] - v[0][2]) * (v[2][0] - v[0][0]) - (v[1][0] - v[0][0]) * (v[2][2] - v[0][2]), (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0])] as V3, l = len(n); if (l < 1e-9 || (n[0] * z[0] + n[1] * z[1] + n[2] * z[2]) / l < 0.9) continue; const c = v.reduce((a, q) => [a[0] + q[0] / 3, a[1] + q[1] / 3, a[2] + q[2] / 3], [0, 0, 0] as V3), w = len(sub(c, at)); if (w < d) { d = w; best = i; } } return best; };
  const top = pickPoint(b, hit([-27, -15, 5], [0, 0, 1]), [-27, -15, 5]); assert.equal(top.kind, 'hole'); near(top.d!, 5.5, 0.01); assert.equal(named(top, own).id, 'hole-1-top');
  const wall = pickPoint(b, hit([-27.25, -15, 2.5], [-1, 0, 0]), [-27.25, -15, 1]); assert.equal(wall.kind, 'hole'); near(wall.p[2], 0, 1e-6, 'nearer end of the hole');
  const mid = pickPoint(b, hit([0, 0, 5], [0, 0, 1]), [0, 0, 5]); assert.equal(mid.kind, 'face'); assert.equal(named(mid, own).id, 'top'); const side = pickPoint(b, hit([40, 0, 2.5], [1, 0, 0]), [40, 0, 2.5]); assert.equal(named(side, own).id, 'side-right');
  assert.equal(roundPoints([b]).filter(p => p.kind === 'hole').length, 8); assert.equal(roundPoints(bodiesOf(lib('round-pin'))).filter(p => p.kind === 'shaft').length, 2);
});

test('hundreds of screws: one shape, one piece, still quick', () => {
  let a = addLib(emptyAssembly(), 'breadboard', { nx: 20, ny: 20 }, { pose: STILL }).asm; const board = a.items[0].id, holes = pointsOf(a.defs[0].shape).filter(p => p.kind === 'hole'), t0 = performance.now(); for (const p of holes.slice(0, 300)) a = fit(a, 'socket-screw', { size: 'M6', length: 10 }, { item: board, point: p }).asm;
  assert.equal(a.defs.length, 2); const t1 = performance.now(), s = solve(a), t2 = performance.now(); assert.ok(s.ok); assert.equal(freedom(a), 0); console.log(`  300 screws placed in ${(t1 - t0).toFixed(0)} ms, solved in ${(t2 - t1).toFixed(1)} ms`); assert.ok(t2 - t1 < 500);
});

test('the whole assembly becomes an ordinary model with named parts, and models come in', () => {
  const a = fourBar(), m = toModel(a); assert.equal(m.elements.length, a.items.length); assert.equal(m.units, 'mm'); assert.ok(modelStats(m).watertight); const back = addModel(emptyAssembly(), m); assert.equal(back.ids.length, a.items.length); assert.equal(back.asm.items[1].name, 'Crank'); near(back.asm.items.reduce((v, i) => v + volumeOf(bodiesOf(defOf(back.asm, i.id)!.shape)), 0), a.items.reduce((v, i) => v + volumeOf(bodiesOf(defOf(a, i.id)!.shape)), 0), 0.5);
});

test('opening straight into assemblies, with old requests unchanged', () => {
  assert.equal(parseLaunch({ room: 'cad', assembly: true })?.assembly, true); assert.equal(parseLaunch('{"room":"cad","assembly":"four-bar"}')?.assembly, 'four-bar'); for (const old of [{ room: 'cad', starter: 'x' }, { room: 'cad', assembly: 7 }, { room: 'cad', assembly: false }]) assert.ok(!('assembly' in parseLaunch(old)!));
});
