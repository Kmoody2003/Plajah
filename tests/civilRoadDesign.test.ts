// Country-road civil design (services/civil/grade.ts, games/apex/src/roadGrade.ts, games/apex/src/countryRoadDesign.ts):
// vertical curves on every crest and sag, the grade cap, daylighted cut and fill slopes (no vertical faces), crown and
// superelevation, curves at the bends, and the audit that finds kinks and faces in a built road.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_RULES, crossSlopes, daylightAt, designProfile, filletPolyline, steepest, steepestCurvature, verticalCurves } from '../services/civil/grade';
import { gradeRoads } from '../games/apex/src/roadGrade';
import { auditRoads } from '../games/apex/src/countryRoadDesign';
import { GRID } from '../games/apex/src/grid';

const R = ROAD_RULES.rural, STEP = 6;
const hill = (n: number, peak: number, slope: number) => Array.from({ length: n }, (_, i) => Math.max(0, peak - Math.abs(i - n / 2) * STEP * slope));

test('a crest steeper than the cap both ways gets a vertical curve of the rural K, never a snap', () => {
  const ground = hill(240, 12, 0.14);                                         // 14 % each side: the envelope alone makes a tent
  const flat = designProfile({ ground, step: STEP, rule: R, smooth: 0, cut: 15 }).y;
  const curved = designProfile({ ground, step: STEP, rule: R, smooth: 0, curves: true, cut: 15 }).y;
  const kMax = 1 / (100 * R.k);                                               // grade change per metre allowed on a crest
  assert.ok(steepestCurvature(flat, STEP) > kMax * 5, 'the plain envelope has a kink at the top');
  assert.ok(steepestCurvature(curved, STEP) <= kMax * 1.05, `crest curvature ${steepestCurvature(curved, STEP)} > ${kMax}`);
  assert.ok(steepest(curved, STEP) <= R.g + 1e-9, 'the grade cap holds');
  assert.ok(curved[120] < flat[120] - 0.5, 'a crest curve is cut through the hilltop, below the tangents');
});

test('a hill too big for the full curve within the cut limit gets a tighter curve there, still no snap', () => {
  const ground = hill(300, 40, 0.2);
  const flat = designProfile({ ground, step: STEP, rule: R, smooth: 0, cut: 15 }).y;
  const r = designProfile({ ground, step: STEP, rule: R, smooth: 0, curves: true, cut: 15 });
  assert.ok(steepestCurvature(flat, STEP) > 0.02, 'the envelope snaps over the top');
  assert.ok(steepestCurvature(r.y, STEP) <= 1 / (100 * R.k / 8) * 1.25, `curvature ${steepestCurvature(r.y, STEP)}`);
  assert.ok(Math.min(...r.y.map((v, i) => v - (r.smoothed[i] - 15))) > -8, 'the cut goes deeper than the limit only where it must, by metres, not tens');
});

test('a sag is filled to the sag K, and fill stays within the class limit', () => {
  const ground = hill(240, 60, 0.18).map((v) => 60 - v);                     // a V valley
  const r = designProfile({ ground, step: STEP, rule: R, smooth: 0, curves: true });
  assert.ok(steepestCurvature(r.y, STEP) <= 1 / (100 * R.kSag / 8) * 1.25, `sag curvature ${steepestCurvature(r.y, STEP)}`);
  const shallow = designProfile({ ground: hill(240, 8, 0.12).map((v) => 8 - v), step: STEP, rule: R, smooth: 0, curves: true });
  assert.ok(steepestCurvature(shallow.y, STEP) <= 1 / (100 * Math.min(R.k, R.kSag)) * 1.05, 'a valley within the fill limit gets the full K (sag at the bottom, crest at the rims)');
  assert.ok(shallow.y.every((v, i) => v <= shallow.smoothed[i] + R.fill + 1e-6));
});

test('fixed samples (a junction with an earlier road) keep their height exactly', () => {
  const ground = hill(200, 40, 0.15);
  const hard = ground.map((_, i) => i === 100 || i === 30);
  const y = designProfile({ ground, step: STEP, rule: R, smooth: 0, hard, curves: true }).y;
  assert.equal(y[100], ground[100]);
  assert.equal(y[30], ground[30]);
  assert.ok(steepest(y, STEP) <= R.g + 1e-9);
});

test('conflicts never become a step: a floor ramps at the cap, two junctions too far apart get one even grade', () => {
  const flatG = Array.from({ length: 60 }, () => 10);
  const floor = flatG.map((_, i) => (i >= 30 && i < 36 ? 16 : -Infinity));   // a locked corridor whose ground is 6 m up
  const f = designProfile({ ground: flatG, step: STEP, rule: R, smooth: 0, curves: true, floor }).y;
  assert.ok(steepest(f, STEP) <= R.g + 1e-9, 'the road ramps up to the floor within the cap');
  assert.ok(f.slice(30, 36).every((v) => v >= 16 - 1e-6), 'and never goes through it');
  const hard = flatG.map((_, i) => i === 10 || i === 20);
  const g2 = flatG.map((v, i) => (i === 20 ? 30 : v));                         // 20 m apart in height, 60 m apart along: 33 %, impossible
  const h = designProfile({ ground: g2, step: STEP, rule: R, smooth: 0, curves: true, hard }).y;
  const steps = h.slice(10, 21).map((v, i, a) => (i ? v - a[i - 1] : 0)).slice(1);
  assert.ok(Math.max(...steps) - Math.min(...steps) < 1e-6, 'one even grade between the junctions, no cliff at either end');
});

test('verticalCurves leaves a gentle profile alone', () => {
  const y = Array.from({ length: 100 }, (_, i) => 10 + Math.sin(i / 40) * 2);  // curvature far below the K limit
  const out = verticalCurves(y, STEP, R);
  assert.ok(out.every((v, i) => Math.abs(v - y[i]) < 5e-3), 'unchanged (to the 6 m sampling of the parabola, a few mm)');
});

test('daylighted earthworks: slopes run out to the land at 1:2 (1:1.5 in deep rock), never a face', () => {
  for (const [h, label] of [[14, 'deep cut'], [3, 'shallow cut'], [-9, 'high fill'], [-1, 'low fill']] as const) {
    let prev = daylightAt(h, 0, 0);
    assert.equal(prev, 0, `${label}: the shoulder is the bed`);
    let steepestSlope = 0;
    for (let d = 0.25; d <= 70; d += 0.25) {
      const v = daylightAt(h, 0, d);
      steepestSlope = Math.max(steepestSlope, Math.abs(v - prev) / 0.25);
      prev = v;
    }
    assert.ok(Math.abs(prev - h) < 1e-6, `${label}: meets the natural ground`);
    assert.ok(steepestSlope <= 1 / 1.5 + 0.02, `${label}: steepest slope ${steepestSlope.toFixed(3)} (1:${(1 / steepestSlope).toFixed(2)})`);
  }
  // the fill fore slope is recoverable (1:4) for its first metres
  assert.ok(Math.abs(daylightAt(-9, 0, 4) + 1) < 0.05);
});

test('crown on the tangents, superelevation rotated into the curves', () => {
  const straight = Array.from({ length: 50 }, (_, i) => ({ x: i * 5, z: 0 }));
  const s = crossSlopes(straight, { v: 80 });
  assert.ok(s.l.every((v) => Math.abs(v + 0.02) < 1e-9) && s.r.every((v) => Math.abs(v + 0.02) < 1e-9), 'both lanes fall 2 % to the edge');
  // a 300 m radius curve turning from +x towards +z: a right-hand turn here (+x east, +z south), so the right lane is the inside
  const arc = Array.from({ length: 80 }, (_, i) => { const t = (i * 5) / 300; return { x: 300 * Math.sin(t), z: 300 - 300 * Math.cos(t) }; });
  const c = crossSlopes(arc, { v: 80 }), mid = 40;
  assert.ok(c.r[mid] <= -0.055, `inside lane ${c.r[mid]}`);
  assert.ok(c.l[mid] >= 0.055, `outside lane ${c.l[mid]}`);
  assert.ok(Math.max(...c.l, ...c.r.map(Math.abs)) <= 0.06 + 1e-9, 'never past emax');
});

test('bends become circular curves within the allowed shift; junction vertices stay put', () => {
  const xz = [[0, 0], [400, 0], [400 + 300 * Math.cos(0.5), 300 * Math.sin(0.5)], [900, 600]];
  const out = filletPolyline(xz, { R: 250, maxShift: 2, step: 8 });
  // the sharpest turn between consecutive segments is now small (no kink)
  let worst = 0;
  for (let i = 1; i < out.length - 1; i++) {
    const a = Math.atan2(out[i][1] - out[i - 1][1], out[i][0] - out[i - 1][0]), b = Math.atan2(out[i + 1][1] - out[i][1], out[i + 1][0] - out[i][0]);
    let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d; worst = Math.max(worst, d);
  }
  assert.ok(worst < 0.5 / 3, `largest deflection left ${worst}: the 0.5 rad corner is spread over a curve`);
  // every new point is within 2 m of the old line
  const distToOld = (p: number[]) => Math.min(...xz.slice(0, -1).map((a, i) => { const b = xz[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); }));
  assert.ok(out.every((p) => distToOld(p) <= 2.01));
  const kept = filletPolyline(xz, { R: 250, maxShift: 2, fixed: (i) => i === 1 });
  assert.ok(kept.some((p) => p[0] === 400 && p[1] === 0), 'the junction corner is kept');
});

test('gradeRoads: a designed country road over a ridge has smooth curves and daylighted slopes, no vertical faces', () => {
  const W = 200, H = 200, mpp = 6;
  const h = new Float32Array(W * H);
  // a ridge running north-south (steep: 20 %) that the east-west road climbs over, on a hillside falling to the south
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i - W / 2) * mpp, z = (j - H / 2) * mpp;
    h[j * W + i] = 20 + Math.max(0, 24 - Math.abs(x) * 0.2) + z * 0.12;
  }
  let prof: Float32Array | null = null;
  const st = gradeRoads(h, W, H, mpp, [{ cls: 'rural', half: 3.6, design: true, xz: [[-520, GRID.oz], [520, GRID.oz]], onProfile: (p) => { prof = p; } }], () => false);
  assert.equal(st.roads, 1);
  assert.ok(prof, 'the profile is handed to the road mesh');
  const ys = Array.from({ length: prof!.length / 3 }, (_, k) => prof![k * 3 + 2]);
  assert.ok(steepest(ys, STEP) <= R.g + 1e-6, 'grade cap');
  assert.ok(steepestCurvature(ys, STEP) <= 1 / (100 * Math.min(R.k, R.kSag)) * 1.1, 'vertical curves');
  // beside the road (from the shoulder out 40 m), no step steeper than 1:1 between neighbouring cells
  const at = (x: number, z: number) => h[Math.round((z - GRID.oz) / mpp + H / 2) * W + Math.round((x - GRID.ox) / mpp + W / 2)];
  let worst = 0;
  for (let x = -500; x <= 500; x += 6) for (const side of [1, -1]) {
    for (let d = 12; d <= 48; d += 6) worst = Math.max(worst, Math.abs(at(x + GRID.ox, GRID.oz + side * (d + 6)) - at(x + GRID.ox, GRID.oz + side * d)) / 6);
  }
  assert.ok(worst <= 0.75, `steepest side slope 1:${(1 / worst).toFixed(2)}`);
});

test('the audit finds a snap crest and a face beside the shoulder, and passes a designed road', () => {
  const line = Array.from({ length: 120 }, (_, i) => ({ x: i * 5, z: 0 }));
  const tent = line.map((p) => 30 - Math.abs(p.x - 300) * 0.1);
  const bad = auditRoads([{ line, ys: tent, half: 3.6 }], (x, z) => (Math.abs(z) > 5 ? 30 - Math.abs(x - 300) * 0.1 + 5 : 30 - Math.abs(x - 300) * 0.1 - 0.2));
  assert.ok(bad.kinks >= 1, 'the kink at the top');
  assert.ok(bad.walls >= 1, 'the face beside the shoulder');
  const curved = designProfile({ ground: tent, step: 5, rule: R, smooth: 0, curves: true }).y;
  const good = auditRoads([{ line, ys: curved, half: 3.6 }], (x) => curved[Math.min(119, Math.max(0, Math.round(x / 5)))] - 0.3);
  assert.equal(good.kinks, 0);
  assert.equal(good.walls, 0);
});
