import { finalNetwork } from '../src/civil/finalNetwork';
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRoadEdges, type EdgeProbe } from '../src/civil/edgeAudit';
import { planVerges, GRAVEL, SLOPE, type VergeRun } from '../src/civil/roadVerge';

// a straight road along +x, 8 m wide, its deck at y 5; the ground beside it given per test
const road = { id: 'r', cls: 'rural', half: 4, pts: [[0, 0], [300, 0]] as [number, number][] };
const KERB = 1.2;
/** the world a car stands on: the deck, the verges built from a plan (each section's edge, gravel end, toe, linear between them), the terrain */
function world(terrain: (x: number, z: number) => number, runs: VergeRun[] = [], deck = 5): EdgeProbe {
  const verge = (x: number, z: number): number => {
    let best = -1e9;
    for (const run of runs) {
      const s = run.secs.reduce((a, b) => (Math.abs(b.e[0] - x) < Math.abs(a.e[0] - x) ? b : a));
      if (Math.abs(s.e[0] - x) > 2) continue;
      const az = Math.abs(z), ez = Math.abs(s.e[2]), gz = Math.abs(s.g[2]), tz = Math.abs(s.t[2]);
      if (Math.sign(z) !== Math.sign(s.e[2]) || az < ez || az > tz) continue;
      best = Math.max(best, az <= gz ? s.e[1] + (s.g[1] - s.e[1]) * (az - ez) / (gz - ez) : s.g[1] + (s.t[1] - s.g[1]) * (az - gz) / (tz - gz));
    }
    return best;
  };
  return {
    terrain,
    ground: (x, z, hint) => {
      let top = terrain(x, z);
      if (Math.abs(z) <= road.half && x >= 0 && x <= 300 && deck <= hint + KERB) top = Math.max(top, deck);
      const v = verge(x, z); if (v <= hint + KERB) top = Math.max(top, v);
      return top;
    },
    barrier: () => false,
  };
}

test('edge audit: a deck standing 1 m over flat ground is a step all along; flush ground is not', () => {
  const r = auditRoadEdges([road], world(() => 4), { spacing: 10 });
  assert.equal(r.spans, 60);
  assert.equal(r.steps, 60);
  const flush = auditRoadEdges([road], world(() => 4.98), { spacing: 10 });
  assert.equal(flush.steps + flush.steep, 0);
});

test('edge audit: a fill slope steeper than the car can climb is counted; 1:4 is not; a barrier holds the edge', () => {
  const fill = (run: number) => (x: number, z: number) => { const d = Math.abs(z) - road.half; return d <= 0 ? 4.99 : Math.max(-3, 4.99 - d / run); };
  assert.ok(auditRoadEdges([road], world(fill(2)), { spacing: 10 }).steep > 50);
  const gentle = auditRoadEdges([road], world(fill(4)), { spacing: 10 });
  assert.equal(gentle.steps + gentle.steep, 0);
  const held = auditRoadEdges([road], { ...world(() => 4), barrier: (_x, z) => Math.abs(z) > road.half + 0.2 && Math.abs(z) < road.half + 0.6 }, { spacing: 10 });
  assert.equal(held.steps, 0); assert.equal(held.barriered, 60);
});

test('verges: gravel then a 1:4 slope down to the ground, and the audit then finds nothing to climb', () => {
  const ground = () => 3;                                            // the deck 2 m over the ground
  const plan = planVerges([road], world(ground));
  assert.equal(plan.rails.length, 0);
  assert.equal(plan.runs.length, 2);
  for (const run of plan.runs) for (const s of run.secs) {
    assert.ok(Math.abs(Math.abs(s.e[2]) - road.half) < 0.3, 'the verge starts at the pavement edge: ' + s.e[2]);
    assert.ok(Math.abs(Math.abs(s.g[2]) - Math.abs(s.e[2]) - GRAVEL) < 1e-6);
    const pitch = (s.g[1] - s.t[1]) / Math.abs(s.t[2] - s.g[2]);
    assert.ok(pitch <= 1 / SLOPE + 1e-6, 'slope 1:' + (1 / pitch).toFixed(2));
    assert.ok(s.t[1] <= 3.01, 'the toe reaches the ground');
  }
  const after = auditRoadEdges([road], world(ground, plan.runs), { spacing: 10 });
  assert.equal(after.steps + after.steep, 0, JSON.stringify(after.examples.slice(0, 3)));
});

test('verges: a drop too deep for a slope gets a rail instead; a cut needs no verge', () => {
  // a viaduct: at grade at each end, 35 m over a gorge between x 60 and 240 (the verge's slope can't reach the bottom)
  const deep = planVerges([road], world((x, z) => (x > 60 && x < 240 ? -30 : Math.abs(z) <= road.half ? 4.99 : 4.99)));
  assert.equal(deep.rails.length, 2);
  for (const R of deep.rails) {
    assert.ok(R.pts.length > 55, 'the rail runs the length of the drop: ' + R.pts.length);
    assert.ok(Math.min(R.pts[0][0], R.pts[R.pts.length - 1][0]) <= 61 && Math.max(R.pts[0][0], R.pts[R.pts.length - 1][0]) >= 239, 'and past each end');
    assert.ok(R.pts.every((q) => Math.abs(Math.abs(q[2]) - road.half) < 0.3));
  }
  const cut = planVerges([road], world((x, z) => (Math.abs(z) <= road.half ? 4.99 : 4.99 + (Math.abs(z) - road.half) * 0.8)));
  assert.equal(cut.runs.length + cut.rails.length, 0);
});

test('verges: never laid over another road passing below the fill', () => {
  const plan = planVerges([road], { ...world(() => 1), otherRoad: (_x, z, id) => id === 'r' && z > 7 && z < 15 });
  // the +z side has a road below its fill: rails there; the -z side gets its verge
  assert.ok(plan.rails.some((R) => R.side === 1));
  assert.ok(plan.runs.some((r) => r.side === -1) && !plan.runs.some((r) => r.side === 1));
});

// ---- guardrails (civil/guardrail.ts): each road's rail stops at another road at its level, and every run ends in a buried terminal ----
import { roadLineIndex, layRailRuns, auditRails } from '../src/civil/guardrail';

test('guardrail: a rail opens where a side road meets the course, each piece ends turned down; the audit finds a rail laid across the mouth', () => {
  // the course along z = 0 (half 4), its rail at z = -5.2; a side road comes in from the south along x = 100 (half 3.6) and ends on the course's centreline
  const inside = roadLineIndex([{ id: 'course', pts: [[0, 0], [200, 0]], half: 4 }, { id: 'side', pts: [[100, -60], [100, 0]], half: 3.6 }], () => 0);
  const line = Array.from({ length: 51 }, (_, i) => ({ x: i * 4, y: 0, z: -5.2, ox: 0, oz: -1 }));
  const runs = layRailRuns(line, line.map(() => true), { inside, self: 'course' });
  assert.equal(runs.length, 2, 'the rail is split at the mouth');
  for (const r of runs) {
    assert.ok(r[0].h <= 0.05 && r[r.length - 1].h <= 0.05, 'both ends buried');
    assert.ok(r[0].z < -5.2 - 0.5, 'the terminal flares away from the road');
    assert.ok(r.every((p) => Math.abs(p.x - 100) >= 3.6), 'nothing inside the side road');
  }
  const ok = auditRails(runs.map((pts) => ({ road: 'course', pts })), inside);
  assert.equal(ok.inRoad, 0); assert.equal(ok.bareEnds, 0);
  // the old way: one run straight across the mouth, cut off square
  const bad = auditRails([{ road: 'course', pts: line.map((p) => ({ ...p, h: 1 })) }], inside);
  assert.ok(bad.inRoad > 0, 'a rail across the mouth is counted'); assert.equal(bad.bareEnds, 2);
});

test('guardrail: a road passing under a viaduct does not open the viaduct\'s rail', () => {
  const inside = roadLineIndex([{ id: 'under', pts: [[100, -60], [100, 60]], half: 3.6 }], () => 0);
  const line = Array.from({ length: 51 }, (_, i) => ({ x: i * 4, y: 14, z: -5.2, ox: 0, oz: -1 }));
  assert.equal(layRailRuns(line, line.map(() => true), { inside, self: 'viaduct' }).length, 1);
});

test('a rail opens where it crosses a long two-point road lying on uneven ground', () => {
  const hill = (x: number, z: number): number => 40 * Math.sin(z / 400);                 // up to 40 m off the straight line between the road's ends
  const inside = roadLineIndex([{ id: 'k0', pts: [[0, -4600], [0, 4600]], half: 3.6 }], hill);
  const pts = Array.from({ length: 41 }, (_, i) => ({ x: -80 + i * 4, y: hill(0, 620), z: 620, ox: 0, oz: 1 }));
  const runs = layRailRuns(pts, pts.map(() => true), { inside, self: 'h0' });
  assert.equal(runs.length, 2);
  assert.ok(runs.flat().every((p) => Math.abs(p.x) >= 3.6 + 3.4), 'the mouth stays clear');
});

test('the final network gives a two-point section road its real heights all along, not a slope between its ends', () => {
  const prof = new Float32Array(3 * 201); for (let i = 0; i <= 200; i++) { prof[i * 3 + 1] = i * 6; prof[i * 3 + 2] = 50 + 30 * Math.sin(i / 20); }
  const [k] = finalNetwork({ country: [{ kind: 'paved', xz: [[0, 0], [0, 1200]], prof }], city: [] });
  assert.equal(k.ys?.length, k.pts.length);
  k.pts.forEach((p, i) => assert.ok(Math.abs(k.ys![i] - (50 + 30 * Math.sin(p[1] / 120))) < 0.8));
});
