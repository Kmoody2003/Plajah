// Every gated level crossing meets its rails, and no railway bridge stands a pier in a road (the whole map's roads and railways, graded as the game does).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planRailStructures } from '../src/structures/railStructures';
import { lineCrossings } from '../src/sim/rail';
import { railGrades } from './railGrades';

const log = console.log; console.log = () => {};
const r = railGrades(), plan = planRailStructures(r.net);
console.log = log;

test('the road meets the rails at every gated crossing', () => {
  assert.ok(r.grades.length > 40, `${r.grades.length} gated crossings`);
  const off = r.grades.filter((g) => !g.patched || Math.abs(g.gap) > 0.12);
  assert.deepEqual(off.map((g) => `#${g.id} ${g.x | 0},${g.z | 0} gap ${g.gap.toFixed(2)}`), []);
  const steep = r.grades.filter((g) => g.steep > 0.15);
  assert.deepEqual(steep.map((g) => `#${g.id} ${g.x | 0},${g.z | 0} ${(g.steep * 100).toFixed(0)}%`), []);
});

test('no bridge pier or arch stands in a road', () => {
  const gap = r.net.roadGap!;
  assert.deepEqual(plan.piers.filter((p) => gap(p.x, p.z) < 1).map((p) => `${p.x | 0},${p.z | 0}`), []);
  for (const a of plan.arches) for (const s of [-0.5, 0.5]) assert.ok(gap(a.x + Math.cos(a.yaw) * a.len * s, a.z - Math.sin(a.yaw) * a.len * s) >= 1, `arch springs from a road at ${a.x | 0},${a.z | 0}`);
});

test('the Port arch viaduct clears the junction under it', () => {
  // line 3 over the two roads that join at (-1108, -3390): a pier stood in the carriageway
  const near = plan.piers.filter((p) => Math.hypot(p.x + 1112, p.z + 3384) < 60);
  assert.ok(near.length >= 1);
  for (const p of near) assert.ok(r.net.roadGap!(p.x, p.z) >= 4);
});

test('spans stay buildable', () => {
  for (const b of plan.bridges) {
    const P = r.net.lines[b.line].profile, at = plan.piers.map((p) => { let bi = -1, bd = 12; for (let i = b.from; i <= b.to; i++) { const d = Math.hypot(P.pts[i][0] - p.x, P.pts[i][1] - p.z); if (d < bd) { bd = d; bi = i; } } return bi; }).filter((i) => i >= 0).sort((x, y) => x - y);
    const all = [b.from, ...at, b.to]; let widest = 0; for (let i = 1; i < all.length; i++) widest = Math.max(widest, (all[i] - all[i - 1]) * 10);
    assert.ok(widest <= 110, `line ${b.line} ${b.type} ${b.from}-${b.to}: ${widest} m span`);
  }
});

test('no track runs into the ground, or hangs over it', () => {
  // points where two lines share one bed at different heights (the Lakeshore line and the metro's first stop) are left out
  const bad: string[] = [];
  for (const l of r.net.lines) { const P = l.profile; for (let i = 2; i < P.pts.length - 2; i++) {
    const [x, z] = P.pts[i], g = r.ground(x, z), y = P.y[i]; if (P.mode[i] === 'tunnel') continue;
    const other = r.net.lines.some((o) => o !== l && o.profile.pts.some((p, k) => o.profile.mode[k] !== 'tunnel' && Math.hypot(p[0] - x, p[1] - z) < 26));
    if (!other && (g > y + 0.7 || (P.mode[i] === 'ground' && g >= 2.6 && g < y - 2.6))) bad.push(`line ${l.index} ${x | 0},${z | 0} ground ${(g - y).toFixed(1)} over the rail`);
  } }
  assert.deepEqual(bad, []);
});

test('a car can climb every driveway', () => {
  const steep = r.drives.filter((d) => d.steep > 0.3).map((d) => `${d.xz[0][0] | 0},${d.xz[0][1] | 0} ${(d.steep * 100).toFixed(0)}%`);
  assert.deepEqual(steep, []);
  assert.ok(r.fit.drop.size < 25, `${r.fit.drop.size} stranded lots`);
});

test('two railway lines never run through each other', () => {
  const tight = lineCrossings(r.net.lines).filter((c) => Math.abs(c.dy) < c.need - 0.05).map((c) => `${r.net.lines[c.a.line].name} x ${r.net.lines[c.b.line].name} at ${c.x | 0},${c.z | 0}: ${Math.abs(c.dy).toFixed(1)} m apart, ${c.need} needed`);
  assert.deepEqual(tight, []);
});

test('no underground station stands in another line', () => {
  // the hall is 9.9 m half width; another line at its level keeps its own tunnel's 6.4 m clear of it
  const out: string[] = [];
  for (const l of r.net.lines.filter((q) => q.city)) for (const st of l.stops) {
    const P = l.profile, i = Math.round(st.s / 10); if (P.mode[i] !== 'tunnel' || st.kind === 'terminus') continue;
    for (const o of r.net.lines) if (o !== l) for (let k = i - 5; k <= i + 5; k++) o.profile.pts.forEach((p, j) => { const d = Math.hypot(p[0] - P.pts[k][0], p[1] - P.pts[k][1]); if (d < 9.9 + (o.tracks === 2 ? 6.4 : 3.6) && Math.abs(o.profile.y[j] - P.y[k]) < 8.4) out.push(`${st.name} on ${l.name}: ${o.name} ${d.toFixed(1)} m away`); });
  }
  assert.deepEqual([...new Set(out)], []);
});
