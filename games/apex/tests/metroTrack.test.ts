// The metro lines' own track: slab in the subway, open deck on the elevated, no break anywhere, and a third rail clear of platforms and roads.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildMetroTrack, planMetroTrack, THIRD_RAIL_OFF } from '../src/structures/metroTrack';
import { bendToTrack, hallEndWall, hallHalfWidth, HALL_HALF, onTrack, railShelter } from '../src/structures/trackBend';
import { railGrades } from './railGrades';

const log = console.log; console.log = () => {};
const { net } = railGrades();
console.log = log;
const plans = net.lines.filter((l) => l.city).map((l) => planMetroTrack(l, net.crossings));

test('the subway is on slab, the elevated on open deck, and the track never breaks', () => {
  assert.equal(plans.length, 2);
  for (const { line, runs } of plans) {
    const m = line.profile.mode;
    assert.equal(runs[0].from, 0); assert.equal(runs[runs.length - 1].to, m.length - 1);
    runs.slice(1).forEach((r, k) => assert.equal(r.from, runs[k].to));
    for (const r of runs) for (let k = r.from; k < r.to; k++) {
      if (m[k] === 'tunnel' || m[k + 1] === 'tunnel') assert.equal(r.kind, 'slab');
      else if (m[k] === 'bridge' && m[k + 1] === 'bridge') assert.equal(r.kind, 'deck');
      else assert.equal(r.kind, 'ballast');
    }
  }
});

test('the third rail lies between the tracks, clear of the cars, the platforms and every crossing road', () => {
  let checked = 0;
  for (const { line, third } of plans) {
    const P = line.profile;
    assert.ok(third.length >= 2);
    for (const t of third) assert.ok(Math.abs(t.lat) < line.trackSpacing / 2 && THIRD_RAIL_OFF - 0.13 > 1.17);
    for (const c of net.crossings.filter((q) => q.level && q.line === line.index)) for (const t of third) for (let s = Math.max(t.from, c.s / 10 - 8); s <= Math.min(t.to, c.s / 10 + 8); s += 0.05) {
      const i = Math.min(P.pts.length - 2, Math.floor(s)), u = s - i, a = P.pts[i], b = P.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const x = a[0] + (b[0] - a[0]) * u - (b[1] - a[1]) / L * t.lat, z = a[1] + (b[1] - a[1]) * u + (b[0] - a[0]) / L * t.lat;
      const across = Math.abs((x - c.x) * c.rz - (z - c.z) * c.rx); checked++;
      assert.ok(across > c.half + 0.5, `third rail ${across.toFixed(1)} m from crossing #${c.id}, road half ${c.half}`);
    }
  }
  assert.ok(checked > 100);
});

test('it builds as a handful of meshes plus near-camera pieces', () => {
  const m = new THREE.MeshStandardMaterial(), t = buildMetroTrack(plans, { rail: m, concrete: m, ballast: m });
  const whole = t.group.children.filter((c) => !(c as THREE.InstancedMesh).isInstancedMesh) as THREE.Mesh[];
  assert.equal(whole.length, 8);
  for (const w of whole) assert.ok(!Array.from(w.geometry.attributes.position.array).some(Number.isNaN), w.name);
  assert.equal(t.near.length, t.group.children.length - 8);
});

test('platforms follow their track round every curve and grade', () => {
  let bent = 0;
  for (const line of net.lines) for (const st of line.stops) {
    if (st.kind === 'terminus' || st.kind === 'freight') continue;
    const P = line.profile, i = Math.max(1, Math.min(P.pts.length - 2, Math.round(st.s / 10))), o = onTrack(P, i, 0, 0, 0), root = new THREE.Group();
    root.position.set(o.x, o.y, o.z); root.rotation.y = o.yaw;
    const half = line.trackSpacing / 2, m = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, 120)); m.position.set(half + 3.8, -0.4, 0); root.add(m);
    bendToTrack(root, [m], P, i);
    const p = m.geometry.getAttribute('position'), v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld);
      // the nearest track centre: never closer than the platform edge, never far from it
      let d = 1e9, y = 0;
      for (let q = Math.max(0, i - 8); q < Math.min(P.pts.length - 1, i + 8); q++) {
        const a = P.pts[q], b = P.pts[q + 1], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((v.x - a[0]) * (b[0] - a[0]) + (v.z - a[1]) * (b[1] - a[1])) / L2));
        const e = Math.hypot(v.x - a[0] - (b[0] - a[0]) * t, v.z - a[1] - (b[1] - a[1]) * t); if (e < d) { d = e; y = P.y[q] + (P.y[q + 1] - P.y[q]) * t; }
      }
      const edge = d - half;
      assert.ok(edge > 1.55 && edge < 6.05, `${st.name}: ${edge.toFixed(2)} m from the track`);
      assert.ok(Math.abs(v.y - y + 0.4) < 0.75 + 0.3, `${st.name}: ${(v.y - y).toFixed(2)} m over the rails`);
    }
    bent++;
  }
  assert.ok(bent > 25);
});

test('a station hall is closed at both ends, round the tunnel', () => {
  for (const { line } of plans) {
    const g = hallEndWall(line.tracks, line.trackSpacing), W = hallHalfWidth(line.tracks, line.trackSpacing), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const hit = (x: number, y: number): boolean => new THREE.Raycaster(new THREE.Vector3(x, y, -5), new THREE.Vector3(0, 0, 1)).intersectObject(mesh).length > 0;
    for (const x of [-W, -6.5, 6.5, W]) for (const y of [-0.9, 1, 4, 7.3]) assert.ok(hit(x, y), `open at ${x}, ${y}`);
    assert.ok(hit(0, 6.3) && hit(0, -0.4) && !hit(0, 3) && !hit(2.3, 1));
  }
});

test('rain is kept out of the subway but not off the street over it', () => {
  const under = railShelter(net);
  let n = 0;
  for (const line of net.lines) for (let k = 1; k + 1 < line.profile.pts.length; k++) {
    const P = line.profile, [x, z] = P.pts[k];
    if (P.mode[k] === 'tunnel') { assert.ok(under(x, P.y[k] + 2, z)); if (P.g[k] - P.y[k] > 9 && !net.lines.some((l) => l !== line && l.profile.pts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 30))) { assert.ok(!under(x, P.g[k] + 1, z)); n++; } }
    else if (P.mode[k - 1] !== 'tunnel' && P.mode[k + 1] !== 'tunnel' && !net.lines.some((l) => l !== line && l.profile.pts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 30))) assert.ok(!under(x, P.y[k] + 2, z));
  }
  assert.ok(n > 50 && HALL_HALF === 50);
});
