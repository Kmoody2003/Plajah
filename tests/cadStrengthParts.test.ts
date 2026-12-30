// Parts under load as solids, against textbook answers. Each prints how close it came.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extrude, lathe, circlePts, type Solid } from '../services/mech/geometry';
import { solveLoaded } from '../services/solid/loaded';
import { STUFF, breaksAt, faces, press, solvePart, twisted, type Surface } from '../services/solid/part';
import { addLib, defOf, emptyAssembly, fit, join, pointsOf } from '../services/cad/asm/assembly';
import { checkStrength } from '../services/cad/asm/strength';

const steel = STUFF.find(s => s.id === 'steel')!, surf = (s: Solid): Surface => ({ positions: Float32Array.from(s.positions), indices: Uint32Array.from(s.indices) });
const close = (what: string, got: number, want: number, share: number) => { console.log(`  ${what}: ${Number(got.toPrecision(4))}, textbook ${Number(want.toPrecision(4))} (${((got / want - 1) * 100).toFixed(1)}%)`); assert.ok(Math.abs(got / want - 1) <= share, `${what}: ${got} is not ${want}`); };
test('an arm held at one end, pushed at the other', () => {
  const [L, b, h, F] = [120, 20, 10, 200], r = solveLoaded({ surface: surf(extrude([[0, 0], [L, 0], [L, b], [0, b]], [], 0, h)), stuff: steel, boxes: 6000, hold: [p => p[0] < 1e-3], loads: [{ on: [p => p[0] > L - 1e-3], F: [0, 0, -F], M: [0, 0, 0], at: [L, b / 2, h / 2] }] }); assert.ok(r.ok);
  close('bending stress 6FL/bh², MPa', r.stress / 1e6, 6 * F * L / (b * h * h), 0.08); close('bends FL³/3EI, mm', r.bend * 1000, F * L ** 3 / (3 * 200e3 * b * h ** 3 / 12), 0.03); assert.ok(r.worst[0] < 12, 'worst at the wall');
});
test('a force past the end of the arm bends it more, exactly as its lever says', () => {
  const at = (x: number) => solveLoaded({ surface: surf(extrude([[0, 0], [100, 0], [100, 20], [0, 20]], [], 0, 10)), stuff: steel, boxes: 3000, hold: [p => p[0] < 1e-3], loads: [{ on: [p => p[0] > 100 - 1e-3], F: [0, 0, -100], M: [0, 0, 0], at: [x, 10, 5] }] }).stress; close('stress with twice the lever', at(200) / at(100), 2, 0.03);
});
test('a round bar twisted', () => {
  const s = surf(lathe([[0, 0], [10, 0], [10, 80], [0, 80]], 48)), f = faces(s), end = [...Array(f.count).keys()].find(i => f.normal[i * 3 + 2] > 0.9)!, foot = [...Array(f.count).keys()].find(i => f.normal[i * 3 + 2] < -0.9)!, pts = Float32Array.from(Array.from({ length: 48 }, (_, i) => [9.99 * Math.cos(i * Math.PI / 24), 9.99 * Math.sin(i * Math.PI / 24), 40]).flat().concat(Array.from({ length: 48 }, (_, i) => [9.99 * Math.cos(i * Math.PI / 24), 9.99 * Math.sin(i * Math.PI / 24), 80]).flat()));
  const a = twisted(solvePart({ surface: s, of: f.of, held: [foot], pushed: end, stuff: steel, boxes: 14000 }, pts)), T = 50, move = new Float32Array(96 * 3), use = new Float32Array(96), r = press(a, [T, 0, 0], steel.limit, move, use), tau = 16 * T * 1000 / (Math.PI * 8000), mid = use.slice(0, 48).reduce((x, y) => x + y, 0) / 48 * steel.limit / 1e6;
  close('stress √3·16T/πd³, MPa', mid, Math.sqrt(3) * tau, 0.1); close('turns TL/GJ, radians', Math.hypot(move[144], move[145]) / 0.00999, T * 0.08 / (200e9 / 2.6 * Math.PI * 0.02 ** 4 / 32), 0.06); assert.ok(breaksAt(a, [1, 0, 0], steel.limit) > 0 && r.stress > 0);
});
test('a wide plate with a hole, pulled', () => {
  const w = 60, d = 12, t = 5, F = 10000, r = solveLoaded({ surface: surf(extrude([[0, 0], [160, 0], [160, w], [0, w]], [circlePts(d / 2, 48, 80, 30)], 0, t)), stuff: steel, boxes: 16000, hold: [p => p[0] < 1e-3], loads: [{ on: [p => p[0] > 160 - 1e-3], F: [F, 0, 0], M: [0, 0, 0], at: [160, 30, 2.5] }] }), q = d / w, Kt = 3 - 3.14 * q + 3.667 * q * q - 1.527 * q ** 3; // Heywood/Peterson fit, on the area left beside the hole
  close('stress at the hole, MPa', r.stress / 1e6, Kt * F / ((w - d) * t), 0.15); assert.ok(Math.abs(r.worst[0] - 80) < 4, `worst beside the hole: ${r.worst}`);
});
test('an arm screwed to a wall: the arm’s own stress is near the simple sum', () => {
  let a = emptyAssembly('Arm'); const end = (i: string, id: string) => ({ item: i, point: pointsOf(defOf(a, i)!.shape).find(p => p.id === id)! }), p = addLib(a, 'drilled-plate', { w: 200, h: 30, t: 8, holes: '-90 8 4.5; -90 -8 4.5; -70 8 4.5; -70 -8 4.5' }, { name: 'Arm' }); a = p.asm; const b = addLib(a, 'drilled-plate', { w: 40, h: 30, t: 20, holes: '-10 8 4.5; -10 -8 4.5; 10 8 4.5; 10 -8 4.5' }, { name: 'Wall' }); a = { ...b.asm, items: b.asm.items.map(i => ({ ...i, held: i.id === b.id || undefined })) };
  a = join(a, { kind: 'fixed', a: end(b.id, 'hole-1-top'), b: end(p.id, 'hole-1-bottom'), turn: 0 }).asm; for (const h of [1, 2, 3, 4]) a = fit(a, 'socket-screw', { size: 'M4', length: 20 }, end(p.id, `hole-${h}-top`)).asm; a = { ...a, loads: [{ id: 'f1', item: p.id, point: end(p.id, 'side-right').point, kind: 'force', size: 60, way: 'down' }] };
  let heard = 0; const r = checkStrength(a, () => heard++); assert.ok(r.statics.ok, r.statics.why); assert.ok(heard >= 2); const arm = r.checks.find(c => c.id === `part-${p.id}`)!, got = Number(arm.facts[0][1].replace(/[^\d.]/g, '')), net = 6 * 60 * 170 / ((30 - 9) * 64); console.log(`  at the last screws: ${got} MPa, simple bending on the metal left there ${net.toFixed(1)} MPa`); assert.ok(got > net * 0.8 && got < net * 4, `${got} ${net}`); assert.equal(r.checks.find(c => c.kind === 'screws')!.items.length, 4); console.log(r.checks.map(c => `   ${c.name}: ${c.factor?.toFixed(2)} ${c.why}`).join('\n'));
});
