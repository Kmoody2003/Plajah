// Strength against textbook answers: what joints carry, bolts, pins, shafts and bearings. Each prints how close it came.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addLib, emptyAssembly, fit, join, link, load, pointsOf, defOf, itemOf, removeItems, save } from '../services/cad/asm/assembly';
import { fourBar, linearStage } from '../services/cad/asm/examples';
import { checkStrength, quickChecks, shareBolts, statics, barStress, type Statics } from '../services/cad/asm/strength';
import { ballLoad, checkBolt, screwTorque, stressArea, GRADES } from '../services/mech/ratings';
import { type V3, add, cross, len, scale, sub, STILL, spin, place } from '../services/cad/asm/math';
import type { Assembly, Load } from '../services/cad/asm/types';

const close = (what: string, got: number, want: number, share: number) => { console.log(`  ${what}: ${Number(got.toPrecision(5))}, textbook ${Number(want.toPrecision(5))} (${((got / want - 1) * 100).toFixed(2)}%)`); assert.ok(Math.abs(got / want - 1) <= share, `${what}: ${got} is not ${want}`); };
const end = (a: Assembly, item: string, id: string) => ({ item, point: pointsOf(defOf(a, item)!.shape).find(p => p.id === id)! });
const push = (a: Assembly, item: string, point: string, kind: Load['kind'], size: number, way: Load['way'] = 'down'): Assembly => ({ ...a, loads: [...(a.loads ?? []), { id: `f${(a.loads?.length ?? 0) + 1}`, item, point: end(a, item, point).point, kind, size, way }] });
const balanced = (a: Assembly, s: Statics) => { for (const it of a.items) { if (it.held) continue; let F: V3 = [0, 0, 0], M: V3 = [0, 0, 0], big = 1e-9; for (const p of s.pushes.get(it.id)!) { F = add(F, p.F); M = add(add(M, p.M), cross(p.p, p.F)); big = Math.max(big, len(p.F), len(p.M)); } assert.ok(len(F) < big * 1e-5 + 1e-6, `${it.name} forces balance: ${F}`); assert.ok(len(M) < big * 1e-3 + 1e-3, `${it.name} twists balance: ${M}`); } };

test('proof loads match the table in ISO 898-1', () => { for (const [s, p] of [['M5', 8230], ['M6', 11600], ['M8', 21200], ['M10', 33700]] as Array<[string, number]>) close(`${s} 8.8, N`, stressArea(s) * GRADES[0].proof, p, 0.008); });
test('four bolts holding a bracket share its load', () => { // Shigley's channel and bar: 16 kN, 425 mm from the middle of bolts 150 by 120 mm apart
  const at: V3[] = [[75, 60, 0], [-75, 60, 0], [-75, -60, 0], [75, -60, 0]], s = shareBolts(at, [0, 0, 1], 16, [0, 16000, 0], [0, 0, 16000 * 425]).map(x => x.side).sort((a, b) => b - a), r = Math.hypot(75, 60), t = 16000 * 425 / (4 * r);
  close('worst bolt, N', s[0], Math.hypot(t * 60 / r, t * 75 / r + 4000), 1e-9); close('worst bolt against the book, N', s[0], 21000, 0.005); close('best bolt against the book, N', s[3], 14800, 0.005);
  const up = shareBolts(at, [0, 0, 1], 16, [0, 0, 1000], [0, 0, 0]); assert.ok(up.every(x => Math.abs(x.pull - 250) < 1e-9)); const tip = shareBolts(at, [0, 0, 1], 16, [0, 0, 0], [240000, 0, 0]); close('pull from tipping, N', Math.max(...tip.map(x => x.pull)), 240000 / 240, 1e-9);
});
test('one bolt: preload, shear, and what the bolt feels of a pull', () => {
  const r = checkBolt({ size: 'M10', grip: 20, sheet: 10, E: 200e3, limit: 355, pull: 5000, side: 3000 }), A = stressArea('M10'); close('preload, N', r.preload, 0.75 * 33700, 0.005); close('tighten to, N·m', r.torque, 0.2 * 0.75 * 33.7 * 10, 0.005); assert.ok(r.share > 0.1 && r.share < 0.35, `share ${r.share}`);
  close('load before it stretches', r.stretch, (580 * A - r.preload) / (r.share * 5000), 1e-9); const s = checkBolt({ size: 'M10', grip: 20, sheet: 10, E: 200e3, pull: 0, side: 10000 }); close('shear stress at yield, MPa', 10000 * s.shear / A, 0.577 * 580, 0.002); assert.ok(checkBolt({ size: 'M3', grip: 5, sheet: 5, E: 3000, limit: 30, pull: 10, side: 0 }).gentle, 'soft parts get a gentler screw');
});
test('a lead screw needs the torque in the textbook', () => { const F = 6400, dm = 30, l = 8, f = 0.08; close('square thread, N·mm', screwTorque(F, dm, l, f * Math.cos(15 * Math.PI / 180)), F * dm / 2 * (l + Math.PI * f * dm) / (Math.PI * dm - f * l), 1e-9); close('Shigley 8-1, raising, N·m', screwTorque(F, dm, l, f * Math.cos(15 * Math.PI / 180)) / 1000, 15.94, 0.002); });
test('bearing life follows ISO 281', () => { const b = ballLoad(1990, 780, 199, 0); close('life at a tenth of its rating, million turns', b.life, 1000, 1e-9); close('standing safety', b.still, 780 / 199, 1e-9); });
test('a beam on two supports bends as the book says', () => { const P = (z: number, F: number) => ({ F: [F, 0, 0] as V3, M: [0, 0, 0] as V3, p: [0, 0, z] as V3, from: '' }), r = barStress([0, 0, 1], 8, [P(0, 50), P(100, -100), P(200, 50)]); close('bending PL/4, N·mm', r.bend, 100 * 200 / 4, 1e-9); close('stress 32M/πd³, MPa', r.stress, 32 * 5000 / (Math.PI * 512), 1e-9); });

test('a weight on the end of an arm reaches the ground through every joint', () => {
  let a = emptyAssembly('Arm'); const p = addLib(a, 'drilled-plate', { w: 200, h: 40, t: 10, holes: '-80 10 6.6; -80 -10 6.6' }, { name: 'Arm' }); a = p.asm; const b = addLib(a, 'drilled-plate', { w: 40, h: 40, t: 20, holes: '0 10 6.6; 0 -10 6.6' }, { name: 'Wall' }); a = b.asm; a = { ...a, items: a.items.map(i => ({ ...i, held: i.id === b.id || undefined })) };
  const j = join(a, { kind: 'fixed', a: end(a, b.id, 'hole-1-top'), b: end(a, p.id, 'hole-1-bottom'), turn: 0 }); assert.ok(j.ok); a = j.asm; for (const h of [1, 2]) { const f = fit(a, 'socket-screw', { size: 'M6', length: 25 }, end(a, p.id, `hole-${h}-top`)); assert.ok(f.ok); a = f.asm; }
  a = push(a, p.id, 'top', 'force', 100); const s = statics(a); assert.ok(s.ok, s.why); balanced(a, s); const q = s.joints.find(x => x.joint === j.id)!, at = place(itemOf(a, p.id)!.pose, a.loads![0].point.p), arm = len(sub(at, q.p).map((v, i) => (i < 2 ? v : 0)) as V3); close('force at the joint, N', len(q.F), 100, 1e-6); close('moment at the joint, N·mm', len(q.M), 100 * arm, 1e-6);
  const c = quickChecks(a, s).find(x => x.kind === 'screws')!; assert.match(c.name, /^2 × M6: Arm to Wall/); assert.ok(c.factor! > 0.3 && c.factor! < 20, `${c.factor}`); console.log('  ', c.name, c.factor!.toFixed(2), c.why, JSON.stringify(c.facts));
  const saved = load(save({ ...a, own: true, grade: '12.9' })); assert.deepEqual(saved.loads, a.loads); assert.equal(saved.own, true); assert.equal(saved.grade, '12.9'); assert.equal(removeItems(a, [p.id]).loads!.length, 0); assert.equal(load(save(fourBar())).loads, undefined);
});
test('four-bar linkage: the crank holds what virtual work says', () => {
  let a = fourBar(); const rocker = a.items.find(i => i.name === 'Rocker')!.id; a = push(a, rocker, 'hole-b-top', 'force', 50, 'right'); const s = statics(a); assert.ok(s.ok, s.why); balanced(a, s); assert.equal(s.holding.length, 1); assert.equal(s.holding[0].name, 'Crank');
  // Turn the crank a hair and see how far the loaded point goes: force times travel is torque times turn.
  const T = s.holding[0].size * 1000; assert.ok(T > 100, `${T}`); return import('../services/cad/asm/solve').then(({ drive }) => { const at = (x: Assembly) => place(itemOf(x, rocker)!.pose, a.loads![0].point.p)[0], c = a.joints.find(j => j.name === 'Crank')!, h = 1e-3, up = drive(a, [{ joint: c.id, what: 'turn', value: c.turn + h }]).asm, dn = drive(a, [{ joint: c.id, what: 'turn', value: c.turn - h }]).asm; close('crank torque, N·mm', T, Math.abs(50 * (at(up) - at(dn)) / (2 * h)), 0.002);
    const pins = quickChecks(a, s).filter(x => x.kind === 'pin'); assert.ok(pins.length >= 3, `${pins.length} pins`); console.log('  ', pins[0].name, pins[0].factor!.toFixed(1), pins[0].why); });
});
test('linear stage: pushing the carriage is held by the motor', () => {
  let a = linearStage(); const car = a.items.find(i => i.name === 'Carriage')!.id; a = push(a, car, 'top', 'force', 100, 'out'); const s = statics(a); assert.ok(s.ok, s.why); balanced(a, s); assert.equal(s.holding.length, 1); close('motor torque with no friction, N·m', s.holding[0].size, 100 * 8 / (2 * Math.PI) / 1000, 0.001); close('with friction, N·m', s.holding[0].withFriction!, screwTorque(100, 7, 8, 0.15) / 1000, 1e-6);
  const c = quickChecks(a, s); console.log(c.map(x => `   ${x.kind} ${x.name}: ${x.factor?.toFixed(2)} ${x.why}`).join('\n')); assert.ok(c.some(x => x.kind === 'screws') && c.some(x => x.kind === 'shaft') && c.some(x => x.kind === 'bearing'));
});
test('gears push where their teeth meet', () => {
  let a = emptyAssembly('Gears'); const base = addLib(a, 'drilled-plate', { w: 120, h: 60, t: 6, holes: '-20 0 5; 20 0 5' }, { name: 'Plate' }); a = base.asm; const g = [1, 2].map(h => { const r = addLib(a, 'spur-gear', { module: 2, teeth: 20, bore: 5 }); a = r.asm; const pt = pointsOf(defOf(a, r.id)!.shape).find(p => p.kind === 'hole' && p.z[2] < 0)!, j = join(a, { kind: 'hinge', a: end(a, base.id, `hole-${h}-top`), b: { item: r.id, point: pt }, turn: 0 }); assert.ok(j.ok, j.why); a = j.asm; return { item: r.id, joint: j.id }; });
  const l = link(a, { kind: 'gear', a: g[0].joint, b: g[1].joint }); assert.ok(l.ok, l.why); a = l.asm; const top = pointsOf(defOf(a, g[1].item)!.shape).find(p => p.kind === 'hole' && p.z[2] > 0)!; a = { ...a, loads: [{ id: 'f1', item: g[1].item, point: top, kind: 'twist', size: 2, way: 'out' }] };
  const s = statics(a); assert.ok(s.ok, s.why); balanced(a, s); close('torque on the first gear, N·m', s.holding[0].size, 2, 1e-6); const q = s.joints.find(x => x.joint === g[1].joint)!; close('push on the axle 2T/d ÷ cos 20°, N', len(q.F), 2000 / 20 / Math.cos(20 * Math.PI / 180), 1e-6);
});
test('a load on something loose is refused, and a slope is not invented', () => { let a = emptyAssembly(); a = addLib(a, 'round-rod').asm; const r = addLib(a, 'round-rod', { d: '10' }); a = push(r.asm, r.id, 'end-b', 'force', 10); assert.match(statics(a).why!, /not joined/); void scale; void STILL; void spin; void checkStrength; });
