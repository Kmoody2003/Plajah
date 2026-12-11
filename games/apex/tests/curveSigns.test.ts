import test from 'node:test';
import assert from 'node:assert/strict';
import { planCurveSigns, auditCurves, minRadius, advisoryMph, chevronSpacing } from '../src/civil/curveSigns';

/** a road: 300 m straight east, a circular bend of radius r turning `deg` degrees (right if hand 1: east to south, +z), 300 m straight on */
function bendRoad(r: number, deg: number, hand: 1 | -1 = 1): number[][] {
  const pts: number[][] = [];
  for (let x = -300; x < 0; x += 5) pts.push([x, 0]);
  const cz = hand * r, a0 = -hand * Math.PI / 2, n = Math.ceil((deg * Math.PI / 180) * r / 5);
  for (let i = 0; i <= n; i++) { const a = a0 + hand * (i / n) * (deg * Math.PI / 180); pts.push([r * Math.cos(a), cz + r * Math.sin(a)]); }
  const end = pts[pts.length - 1], prev = pts[pts.length - 2], L = Math.hypot(end[0] - prev[0], end[1] - prev[1]), tx = (end[0] - prev[0]) / L, tz = (end[1] - prev[1]) / L;
  for (let s = 5; s <= 300; s += 5) pts.push([end[0] + tx * s, end[1] + tz * s]);
  return pts;
}

test('design-speed radius and advisory speed follow the curve formula', () => {
  assert.ok(minRadius(80) > 200 && minRadius(80) < 280, `R80 ${minRadius(80)}`);
  assert.ok(minRadius(50) > 60 && minRadius(50) < 110, `R50 ${minRadius(50)}`);
  assert.ok(advisoryMph(20) <= 20 && advisoryMph(20) >= 10, `20 m: ${advisoryMph(20)} mph`);
  assert.ok(advisoryMph(120) >= 30 && advisoryMph(120) <= 45, `120 m: ${advisoryMph(120)} mph`);
  assert.equal(chevronSpacing(15), 12);
  assert.equal(chevronSpacing(25), 24);
});

test('a gentle curve on a fast road is left alone; a sharp one is signed both ways', () => {
  assert.equal(planCurveSigns([{ id: 'k0', pts: bendRoad(600, 40), half: 3.6, cls: 'rural' }]).length, 0);
  const [c, ...rest] = planCurveSigns([{ id: 'k1', pts: bendRoad(40, 90), half: 3.6, cls: 'rural' }]);
  assert.equal(rest.length, 0);
  assert.ok(c.radius > 30 && c.radius < 55, `radius ${c.radius}`);
  assert.equal(c.hand, 1);
  for (const dir of [1, -1]) {
    const mine = c.signs.filter((s) => s.dir === dir);
    assert.equal(mine.filter((s) => s.kind === 'curve' || s.kind === 'turn' || s.kind === 'hairpin').length, 1, 'one warning a direction');
    assert.equal(mine.filter((s) => s.kind === 'plate').length, 1, 'one plate a direction');
    assert.ok(mine.filter((s) => s.kind === 'chevron').length >= 3, 'three chevrons or more in view');
  }
  // eastbound traffic meets the bend turning right: its warning stands on its right (+z side, before x 0), the chevrons on the outside (the left, -z)
  const w = c.signs.find((s) => s.dir === 1 && s.kind !== 'plate' && s.kind !== 'chevron')!;
  assert.equal(w.hand, 1);
  assert.ok(w.x < -20 && w.z > 3, `warning at ${w.x.toFixed(1)}, ${w.z.toFixed(1)}`);
  for (const s of c.signs.filter((q) => q.dir === 1 && q.kind === 'chevron')) {
    const dc = Math.hypot(s.x - 0, s.z - 40);
    assert.ok(dc > 40 + 3, `chevron on the outside (${dc.toFixed(1)} m from the centre)`);
  }
  // the warning faces the traffic coming at it (west)
  assert.ok(Math.abs(Math.sin(w.yaw) + 1) < 0.1, `yaw ${w.yaw}`);
});

test('a hairpin is signed as one, at the lowest advisory speed', () => {
  const [c] = planCurveSigns([{ id: 's1', pts: bendRoad(14, 180, -1), half: 3.5, cls: 'scenic' }]);
  assert.ok(c, 'found');
  assert.equal(c.hand, -1);
  assert.ok(c.signs.some((s) => s.kind === 'hairpin'));
  assert.ok(c.advisoryMph <= 15, `${c.advisoryMph} mph`);
});

test('signs that cannot stand are moved or dropped, and the audit counts what is missing', () => {
  const pts = bendRoad(40, 90);
  const ok = planCurveSigns([{ id: 'k1', pts, half: 3.6, cls: 'rural' }]);
  const none = planCurveSigns([{ id: 'k1', pts, half: 3.6, cls: 'rural' }], { clearAt: () => false });
  assert.equal(none[0].signs.length, 0);
  const a0 = auditCurves(ok), a1 = auditCurves(none);
  assert.equal(a0.missingSigns, 0);
  assert.equal(a1.missingSigns, 1);
  // a drop on the outside with nothing holding it: a barrier is due and missing; held: not missing
  const drop = { dropAt: () => 5, dropMin: 2 };
  assert.equal(auditCurves(ok, drop).missingBarrier, 1);
  assert.equal(auditCurves(ok, { ...drop, heldAt: () => true }).missingBarrier, 0);
  assert.equal(auditCurves(ok, { dropAt: () => 0.5, dropMin: 2 }).needBarrier, 0);
});
