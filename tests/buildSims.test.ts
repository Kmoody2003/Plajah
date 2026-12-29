import test from 'node:test';
import assert from 'node:assert/strict';
import { ALUMINIUM, FrameMotion, STEEL, buildFrame, hollow, memberForces, modes, noLoad, selfWeight, solid, solveStatic, type FrameModel, type V3 } from '../services/mech/frame';
import { cantileverPoint, ssBeamPoint } from '../components/architecture/structuralMath';

export const near = (got: number, want: number, rel: number, what: string) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: got ${got}, expected ${want}`);
const ALL = [1, 1, 1, 1, 1, 1], sec = hollow(0.2, 0.3, 0.01);
const line = (n: number, L: number, held: Record<number, number[]>, dir: V3 = [1, 0, 0]): FrameModel => ({
  nodes: Array.from({ length: n + 1 }, (_, i) => dir.map(d => d * L * i / n) as V3), members: Array.from({ length: n }, (_, i) => ({ a: i, b: i + 1, section: sec, material: STEEL })), held });

test('a cantilever bends and is stressed exactly as the textbook says, whichever way it points', () => {
  for (const dir of [[1, 0, 0], [0, 0, 1], [0.6, 0, 0.8]] as V3[]) {
    const f = buildFrame(line(6, 5, { 0: ALL }, dir)), F = noLoad(f); F[6 * 6 + 1] = -20e3; const u = solveStatic(f, F), want = cantileverPoint(20e3, 5, STEEL.E, sec.Iz);
    near(-u[6 * 6 + 1], want.dMax, 1e-9, 'tip'); near(memberForces(f, u)[0].stress, want.Mmax * sec.cy / sec.Iz, 1e-9, 'stress at the wall');
  }
});
test('a simply supported beam sags as the textbook says', () => {
  const f = buildFrame(line(8, 10, { 0: [1, 1, 1, 1, 0, 0], 8: [0, 1, 1, 0, 0, 0] })), F = noLoad(f); F[4 * 6 + 1] = -50e3;
  near(-solveStatic(f, F)[4 * 6 + 1], ssBeamPoint(50e3, 10, STEEL.E, sec.Iz).dMax, 1e-9, 'midspan');
});
test('a truss carries load the way the method of joints says', () => {
  const thin = solid(0.02, 0.02), m = (a: number, b: number) => ({ a, b, section: thin, material: STEEL }); // thin bars: joint stiffness hardly matters
  const f = buildFrame({ nodes: [[0, 0, 0], [6, 0, 0], [3, 4, 0]], members: [m(0, 1), m(0, 2), m(1, 2)], held: { 0: [1, 1, 1, 1, 1, 0], 1: [0, 1, 1, 1, 1, 0], 2: [0, 0, 1, 1, 1, 0] } }), F = noLoad(f); F[2 * 6 + 1] = -10e3;
  const q = memberForces(f, solveStatic(f, F)); near(q[1].axial, -6250, 1e-3, 'leg'); near(q[0].axial, 3750, 1e-3, 'tie');
});
test('natural frequencies match the exact beam answers', () => {
  const L = 5, cant = modes(buildFrame(line(10, L, { 0: ALL })), 6), c = Math.sqrt(STEEL.E / (STEEL.rho * sec.A * L ** 4));
  near(cant.omega[0], 1.8751041 ** 2 * c * Math.sqrt(sec.Iy), 1e-4, 'first sideways'); near(cant.omega[1], 1.8751041 ** 2 * c * Math.sqrt(sec.Iz), 1e-4, 'first upright'); near(cant.omega[2], 4.6940911 ** 2 * c * Math.sqrt(sec.Iy), 1e-3, 'second sideways');
});
test('a load put on suddenly overshoots to twice the static sag, then settles to it', () => {
  const f = buildFrame(line(6, 5, { 0: ALL })), F = noLoad(f); F[6 * 6 + 1] = -20e3; const still = solveStatic(f, F)[37], m = modes(f, 12);
  const free = new FrameMotion(f, m, 0); let peak = 0; for (let i = 0; i < 2000; i++) peak = Math.min(peak, free.step(1e-4, F)[37]); near(peak, 2 * still, 0.03, 'overshoot');
  const damped = new FrameMotion(f, m, 0.05); let u = noLoad(f); for (let i = 0; i < 4000; i++) u = damped.step(2e-3, F); near(u[37], still, 1e-6, 'settled');
  const big = new FrameMotion(f, m, 0.05); u = noLoad(f); for (let i = 0; i < 100; i++) u = big.step(1, F); near(u[37], still, 1e-6, 'one-second steps stay stable');
});
test('a slender column is flagged for buckling before it yields, and a loose structure is refused', () => {
  const f = buildFrame({ nodes: [[0, 0, 0], [0, 6, 0]], members: [{ a: 0, b: 1, section: hollow(0.05, 0.05, 0.003), material: ALUMINIUM }], held: { 0: ALL } }), F = noLoad(f); F[7] = -1000;
  const q = memberForces(f, solveStatic(f, F))[0]; assert.ok(q.buckles); near(q.use, 1000 / (Math.PI ** 2 * 69e9 * f.model.members[0].section.Iy / 36), 1e-9, 'share of Euler load');
  assert.throws(() => buildFrame(line(3, 5, {})), /not held firmly/);
  const w = selfWeight(buildFrame(line(3, 5, { 0: ALL }))); near(-(w[1] + w[7] + w[13] + w[19]), STEEL.rho * sec.A * 5 * 9.81, 1e-12, 'weight');
});

import { bridgeCheck, bridgeLoad, makeBridge, makeTower, towerHz, towerShake } from '../services/build/sims/structures';
import { dropFabric, drapePercent, findFabric } from '../services/build/sims/fabric';

test('the bridge: supports carry exactly the load, chords match the method of sections, bigger steel sags less', () => {
  const br = makeBridge(), F = bridgeLoad(br, 40, 30); near(br.dead.reduce((s, v) => s + v, 0) - F.reduce((s, v) => s + v, 0), 40 * 9810, 1e-9, 'lorry weight');
  // Two trusses share a load P at midspan: the bottom chord by midspan carries M/h = (P/2)·L/4/h, within the few percent the rigid joints take.
  const P = 400e3, G = noLoad(br.frame); for (const n of br.deck[4]) G[n * 6 + 1] = -P / 2; const q = memberForces(br.frame, solveStatic(br.frame, G));
  const i = br.model.members.findIndex(e => e.kind === 'top chord' && br.model.nodes[e.b][0] === 0); near(-q[i].axial, P / 2 * 48 / 4 / 6, 0.04, 'top chord');
  const a = bridgeCheck(br, 40), b = bridgeCheck(makeBridge({ size: 400, wall: 16 }), 40); assert.ok(a.sag > b.sag && a.use > b.use && a.use < 1 && a.hz > 1 && a.hz < 15, JSON.stringify([a, b]));
});
test('the tower: bracing stiffens it, and shaking at its own rhythm moves it far more', () => {
  const t = makeTower(), b = makeTower({ braced: true }); assert.ok(towerHz(b) > 1.3 * towerHz(t), `${towerHz(t)} ${towerHz(b)}`); assert.ok(towerHz(t) > 0.2 && towerHz(t) < 1.5);
  const at = towerShake(t, 0.1, towerHz(t)), off = towerShake(t, 0.1, towerHz(t) * 3); assert.ok(at.sway > 4 * off.sway, `${at.sway} ${off.sway}`);
});
test('stiff felt drapes less than silk', () => {
  const run = (n: string) => { const s = dropFabric(findFabric(n)!, 760, 34); for (let i = 0; i < 100; i++) s.frame(1 / 60); return drapePercent(s); };
  const c = run('felt'), s = run('silk'); console.log(`# drape: felt ${c.toFixed(0)}, silk ${s.toFixed(0)}`); assert.ok(c > 1.5 * s);
});
