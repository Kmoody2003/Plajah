import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoadGraph, type RoadInput } from '../src/sim/network';
import { SignalSystem } from '../src/sim/signals';
import type { P2 } from '../src/sim/geom';
import { smoothClosedPath } from '../src/circuitSmooth';
import { cornerSpans, kerbStrip, mergeSpans, type KerbGeo } from '../src/kerbs';

const line = (id: string, cls: RoadInput['cls'], pts: P2[], extra: Partial<RoadInput> = {}): RoadInput => ({ id, cls, pts, ...extra });

test('crosswalks: only at signals and all-way stops on streets, never where a ramp or highway meets, the stop line keeps its place', () => {
  const g = buildRoadGraph([
    line('ave', 'avenue', [[0, 0], [2000, 0]]), line('col', 'collector', [[500, -500], [500, 500]]),         // signal: crosswalks
    line('st1', 'street', [[1000, -500], [1000, 500]]),                                                    // a street stops at the avenue: none
    line('s2', 'street', [[1500, 300], [2500, 300]]), line('s3', 'street', [[2000, 100], [2000, 500]]),   // all-way stop: crosswalks
    line('s4', 'street', [[1500, 700], [2500, 700]]), line('s5', 'street', [[2100, 700], [2100, 900]]),   // T, the stem stops: none
    line('hw', 'highway', [[3000, -500], [3000, 500]]), line('rmp', 'ramp', [[2000, 0], [3000, 200]]),
  ]);
  const everywhereDowntown = new SignalSystem(g, { downtown: () => true });
  const at = (s: SignalSystem, x: number, z: number) => s.junctions.find((j) => Math.hypot(j.x - x, j.z - z) < 3)!;
  const sig = at(everywhereDowntown, 500, 0);
  assert.equal(sig.control, 'signal');
  assert.ok(sig.approaches.every((a) => a.crosswalk), 'a signal on city streets: a crosswalk on every approach');
  assert.ok(at(everywhereDowntown, 2000, 300).approaches.every((a) => a.crosswalk), 'all-way stop: crosswalks');
  const t = at(everywhereDowntown, 2100, 700);
  assert.equal(t.control, 'stop');
  assert.ok(t.approaches.every((a) => !a.crosswalk), 'a stop-controlled T has none, even downtown');
  assert.ok(t.approaches.every((a) => a.setback > 4.6 + 3), 'but the stop line stays where it was (room kept for one)');
  const ramp = everywhereDowntown.junctions.filter((j) => j.approaches.some((a) => a.cls === 'ramp' || a.cls === 'highway'));
  assert.ok(ramp.every((j) => j.approaches.every((a) => !a.crosswalk)), 'nothing where a ramp or highway meets');
});

test('crosswalks: none on an approach too short to hold one (junctions bunched together)', () => {
  // two avenues 30 m apart crossed by a collector: the 30 m link between them cannot hold a stop line and a crosswalk from each end
  const g = buildRoadGraph([
    line('a1', 'avenue', [[0, 0], [1000, 0]]), line('a2', 'avenue', [[0, 30], [1000, 30]]), line('c', 'collector', [[500, -400], [500, 400]]),
  ]);
  const s = new SignalSystem(g);
  for (const j of s.junctions) for (const a of j.approaches) {
    const e = g.edges[a.edge];
    if (a.crosswalk) assert.ok(e.len >= a.setback + 6, `crosswalk on a ${e.len.toFixed(0)} m approach with a ${a.setback.toFixed(1)} m setback`);
  }
});

test('kerbs: a smooth curve on the inside of each corner, whole stripe cycles, no kinks', () => {
  const sq = [[0, 0], [120, 0], [120, 120], [0, 120]];
  const fine = smoothClosedPath(sq, undefined, 12, 0.5, 0.02).xz.map((p) => ({ x: p[0], z: p[1] }));
  const corners = sq.map(([x, z]) => ({ x, z }));
  const spans = mergeSpans(cornerSpans(fine, true, corners, { step: 0.5, minCurv: 1 / 160, maxHalf: 45, runOut: 4, minHalf: 8, k: 3 }), fine.length, true, 12, 20);
  assert.equal(spans.length, 4, 'one run per corner');
  const sides = new Set(spans.map((s) => s.side));
  assert.equal(sides.size, 1, 'a square loop turns one way: every kerb on the same (inside) side');
  for (const sp of spans) {
    const g: KerbGeo = { pos: [], uv: [], idx: [] };
    kerbStrip(fine, true, sp, 4.55, 5.52, 2.6, 1.6, () => 0, g);
    const L = (sp.to - sp.from) * 0.5;
    assert.ok(L > 18 + 8 && L < 26 + 20, `kerb length ${L} m: the 12 m arc (about 19 m) plus run-in and run-out`);
    const vEnd = g.uv[g.uv.length - 1];
    assert.ok(Math.abs(vEnd - Math.round(vEnd)) < 1e-6, 'ends on a whole stripe cycle');
    // the road-edge line of the kerb: heading change between consecutive 0.5 m pieces stays small (a curve, not 6 m chords)
    let worst = 0;
    for (let k = 2; k + 1 < g.pos.length / 6; k++) {
      const p = (i: number): number[] => [g.pos[i * 6 + 3], g.pos[i * 6 + 5]];
      const a = p(k - 1), b = p(k), c = p(k + 1);
      const h1 = Math.atan2(b[0] - a[0], b[1] - a[1]), h2 = Math.atan2(c[0] - b[0], c[1] - b[1]);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))));
    }
    assert.ok(worst < 0.12, `sharpest kink along the kerb ${(worst * 180 / Math.PI).toFixed(1)} degrees`);
    // the kerb sits inside the corner: its edge is nearer the square's centre than the centre line is
    const mid = Math.floor(g.pos.length / 6 / 2), ex = g.pos[mid * 6 + 3], ez = g.pos[mid * 6 + 5], f = fine[((sp.from + mid) % fine.length + fine.length) % fine.length];
    assert.ok(Math.hypot(ex - 60, ez - 60) < Math.hypot(f.x - 60, f.z - 60), 'on the inside of the bend');
  }
});

test('crosswalks as drawn: none in a divided avenue\'s median, none where paint is not allowed, no two overlapping', async () => {
  // canvas textures need a document: a stub is enough (nothing is uploaded in node)
  const g2d = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }), set: () => true });
  (globalThis as unknown as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) };
  const { buildIntersections } = await import('../src/intersections');
  // a divided avenue (two one-way carriageways 30 m apart: two signals, not one) crossed by collectors, and an all-way stop grid of streets beside it
  const roads: RoadInput[] = [
    line('e', 'avenue', [[0, 0], [1200, 0]], { oneway: true }), line('w', 'avenue', [[1200, 30], [0, 30]], { oneway: true }),
    line('c1', 'collector', [[300, -300], [300, 300]]), line('c2', 'collector', [[700, -300], [700, 300]]),
    line('s1', 'street', [[200, 400], [900, 400]]), line('s2', 'street', [[200, 520], [900, 520]]), line('s3', 'street', [[500, 300], [500, 700]]),
  ];
  const g = buildRoadGraph(roads), s = new SignalSystem(g);
  const zebras = (ok?: (x: number, z: number) => boolean, name = 'junction-zebra'): number[][] => {
    const L = buildIntersections(s, g, () => 0, undefined, ok), out: number[][] = [];
    const t = new THREE.Matrix4();
    L.group.traverse((o) => { if (o instanceof THREE.InstancedMesh && o.name === name) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, t); out.push([t.elements[12], t.elements[14]]); } });
    return out;
  };
  const all = zebras();
  assert.ok(all.length > 0, 'crosswalks are drawn');
  assert.ok(all.every(([x, z]) => !(z > 8 && z < 22 && x < 1000)), 'none in the median between the two carriageways');
  assert.equal(zebras(() => false).length, 0, 'none where paintOk says no');
  const lines = zebras(undefined, 'junction-line');
  assert.ok(lines.length > 0 && lines.every(([x, z]) => !(z > 8 && z < 22 && x < 1000)), 'no stop line floating in the box between the carriageways');
  // bars of one crosswalk are 1.1 m apart in a row; two crosswalks on top of each other put bars closer than that
  let closest = Infinity;
  for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) closest = Math.min(closest, Math.hypot(all[i][0] - all[k][0], all[i][1] - all[k][1]));
  assert.ok(closest > 1.0, `closest two bars ${closest.toFixed(2)} m apart`);
});

test('stop lines: unpaved dirt approaches keep stop signs without painted white stop lines', async () => {
  const g2d = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }), set: () => true });
  (globalThis as unknown as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) };
  const { buildIntersections } = await import('../src/intersections');
  const g = buildRoadGraph([
    line('main', 'street', [[0, 0], [400, 0]]),
    line('track', 'dirt', [[200, 0], [200, 120]]),
  ]);
  const s = new SignalSystem(g);
  const L = buildIntersections(s, g, () => 0);
  let lineCount = 0, signCount = 0;
  L.group.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.name === 'junction-line') lineCount += o.count;
    if (o instanceof THREE.InstancedMesh && o.name === 'junction-sign') signCount += o.count;
  });
  assert.equal(lineCount, 0, 'dirt track must not draw a painted white stop line');
  assert.ok(signCount >= 1, 'dirt track keeps its stop sign');
});
