// Halcyon International (KIPT): the layout in sim/halcyon.ts and how the airport sim and GA traffic run on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layoutHalcyon, AirportSim, toWorld } from '../src/sim/airport';
import { GaTraffic } from '../src/sim/gaTraffic';
import { airportKeepOut, blocksAirfield } from '../src/sim/airfieldClear';
import { BUILDINGS, LOTS, ROADS, RAIL_STATION, RUNWAYS, STANDS, SUBSTATION, landsideSites, lifeBuildings, lifePlaceName } from '../src/sim/halcyon';
import { classify, jobsFor } from '../src/life/buildings';

const L = layoutHalcyon(35);
const across = (R: (typeof L.runways)[number], x: number, z: number): { u: number; v: number } => ({ u: (x - R.a[0]) * R.ux + (z - R.a[1]) * R.uz, v: (x - R.a[0]) * R.vx + (z - R.a[1]) * R.vz });

test('Halcyon: three runways, the parallels 600 m+ apart, 30+ gates over two terminals and cargo', () => {
  assert.equal(L.runways.length, 3);
  assert.ok(L.halcyon);
  const [r1, r2] = RUNWAYS;
  assert.ok(Math.abs(r1.a[1] - r2.a[1]) >= 600, 'parallel runway separation');
  const pax = STANDS.filter((s) => s.size !== 'cargo');
  assert.ok(pax.length >= 30, `passenger gates: ${pax.length}`);
  assert.ok(new Set(pax.map((s) => s.terminal)).size >= 2, 'two terminals');
  assert.ok(STANDS.some((s) => s.size === 'cargo'), 'cargo stands');
  assert.ok(STANDS.some((s) => s.size === 'wide'), 'wide-body stands');
  assert.equal(L.stands.length, STANDS.length);
  assert.equal(new Set(STANDS.map((s) => s.id)).size, STANDS.length, 'gate ids are unique');
});

test('Halcyon: no stand, apron building or lot inside a runway strip; stands clear of each other', () => {
  for (const R of L.runways) {
    const def = RUNWAYS.find((d) => d.id === R.id)!;
    for (const s of L.stands) {
      const { u, v } = across(R, s.x, s.z);
      if (u > -def.resa && u < R.len + def.resa) assert.ok(Math.abs(v) > def.strip + 20, `stand ${s.id} in the strip of ${R.id} (v=${v.toFixed(0)})`);
    }
    for (const b of [...BUILDINGS, ...LOTS]) for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
      const { u, v } = across(R, x, z);
      if (u > 0 && u < R.len) assert.ok(Math.abs(v) > def.strip, `${b.id} corner in the strip of ${R.id}`);
    }
  }
  for (let i = 0; i < L.stands.length; i++) for (let j = i + 1; j < L.stands.length; j++) {
    const a = L.stands[i], b = L.stands[j];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 40, `stands ${a.id} and ${b.id} overlap`);
  }
});

test('Halcyon: the keep-out covers the airside and leaves the landside (lots, garages, rental centre, roads) outside', () => {
  const K = airportKeepOut(L);
  for (const R of L.runways) for (let u = 0; u <= R.len; u += 100) { const p = toWorld(R, u, 0); assert.ok(K.sd(p[0], p[1]) < 0, `runway ${R.id} at ${u} m is inside the keep-out`); }
  for (const s of L.stands) assert.ok(K.sd(s.x, s.z) < 0, `stand ${s.id} inside`);
  for (const s of landsideSites()) { const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2; assert.ok(K.sd(cx, cz) > 0, `landside site at ${cx},${cz} is outside`); }
  for (const r of ROADS) for (const p of r.xz) assert.ok(K.sd(p[0], p[1]) > -6, `road ${r.id} point ${p} is outside the fence`);
});

test('Halcyon: every landside road joins the region highway (and the freeway through it) or the east access road', () => {
  const near = (p: number[], q: number[][]): boolean => {
    for (let i = 0; i < q.length - 1; i++) {
      const a = q[i], b = q[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
      if (Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]) < 14) return true;
    }
    return false;
  };
  // the region highway the boulevard and the freeway connector both join (drawn in the map editor)
  const um = JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/user_map.json', import.meta.url), 'utf8')) as { features: { id: string; pts?: number[][] }[] };
  const hw = um.features.find((f) => f.id === 'fu8vubp');
  assert.ok(hw?.pts, 'the region highway');
  type R = { id: string; xz: number[][] };
  const all: R[] = [...ROADS, { id: 'highway', xz: hw!.pts! }];
  const touches = (a: R, b: R): boolean =>
    near(a.xz[0], b.xz) || near(a.xz[a.xz.length - 1], b.xz) || near(b.xz[0], a.xz) || near(b.xz[b.xz.length - 1], a.xz);
  const seen = new Set<string>(['highway', 'kipt-east-access']);
  for (let changed = true; changed;) {
    changed = false;
    for (const r of all) if (!seen.has(r.id) && all.some((q) => seen.has(q.id) && touches(r, q))) { seen.add(r.id); changed = true; }
  }
  const lost = ROADS.filter((r) => !seen.has(r.id)).map((r) => r.id);
  assert.deepEqual(lost, [], 'roads not joined: ' + lost.join(', '));
});

test('Halcyon: airliners land, turn round, push back and depart with one aircraft per runway at a time; GA crosses only with a clearance', () => {
  const sim = new AirportSim(L, 4);
  let crossings = 0, refused = 0;
  const ga = new GaTraffic(5, (dur) => { const ok = sim.requestRunway(1, dur); if (ok) crossings++; else refused++; return ok; });
  const seen = new Set<string>(), gaSeen = new Set<string>();
  for (let t = 0; t < 2400; t += 0.5) {
    sim.step(0.5); ga.step(0.5);
    for (let r = 0; r < L.runways.length; r++) {
      if (L.runways[r].use !== 'airline') continue;
      const on = sim.planes.filter((p) => p.rw === r && (p.state === 'takeoff' || p.state === 'rollout' || (p.state === 'approach' && p.u > -300)));
      assert.ok(on.length <= 1, `runway ${L.runways[r].id} shared at t=${t}: ${on.map((p) => p.flightNo + ' ' + p.state).join(', ')}`);
    }
    for (const p of sim.planes) { seen.add(p.state); assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.alt), 'finite'); }
    for (const c of ga.craft) { gaSeen.add(c.state); assert.ok(Number.isFinite(c.x) && Number.isFinite(c.alt)); }
    assert.ok(ga.flying(false) <= ga.maxFlying, 'fixed-wing GA keeps to its limit');
  }
  for (const s of ['approach', 'rollout', 'taxi_in', 'parked', 'pushback', 'taxi_out', 'takeoff', 'climb']) assert.ok(seen.has(s), 'airliners: saw ' + s);
  for (const s of ['taxi_out', 'takeoff', 'circuit']) assert.ok(gaSeen.has(s), 'GA: saw ' + s);
  assert.ok(gaSeen.has('heli_up') || gaSeen.has('heli_cruise'), 'a helicopter flew');
  assert.ok(crossings > 0, 'GA crossed 09L/27R with a clearance');
  const rows = sim.schedule();
  assert.ok(rows.length >= 8, 'a busy board');
  void refused;
});

test('Halcyon: the airport is a workplace in the life sim', () => {
  const bs = lifeBuildings();
  assert.equal(bs.length, BUILDINGS.length);
  for (const b of bs) {
    const c = classify(b.slug);
    assert.equal(c.use, 'airport', b.slug);
    assert.ok(jobsFor(c.use, b.w, b.d, b.h) > 0);
    assert.ok(lifePlaceName(b.slug), 'named');
  }
  assert.equal(classify('kipt-rcc').label, 'Rental car centre');
});

test('Halcyon: the airport substation stands landside, clear of the fence, the approaches, the lots and the roads', () => {
  const [x, z] = SUBSTATION, hw = 22, hd = 17;                                    // the yard utilities.ts draws (44 × 34 m)
  const K = airportKeepOut(L);
  for (const [dx, dz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, 0]]) assert.ok(K.sd(x + dx, z + dz) > 20, 'outside the fence');
  assert.ok(!blocksAirfield(K, x, z, 25, 12), 'its gantries are under the approach surfaces');
  for (const s of landsideSites()) assert.ok(x + hw < s.x0 || x - hw > s.x1 || z + hd < s.z0 || z - hd > s.z1, 'not on a lot or site');
  for (const r of ROADS) for (let i = 0; i < r.xz.length - 1; i++) {
    const a = r.xz[i], b = r.xz[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    assert.ok(Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) > Math.hypot(hw, hd) + r.half, `clear of ${r.id}`);
  }
});

test('Halcyon: the main line and the coastal branch run side by side, parallel, through one airport station', () => {
  const um = JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/user_map.json', import.meta.url), 'utf8')) as { features: { id: string; pts: number[][] }[] };
  const F = (id: string): number[][] => um.features.find((f) => f.id === id)!.pts;
  const S = RAIL_STATION, [ux, uz] = S.u, nx = uz, nz = -ux;
  // the platform stretch of each line: 200 m either side of the station, measured along u
  const stretch = (pts: number[][]): { off: number; dir: number }[] => pts.slice(0, -1).flatMap((a, i) => {
    const b = pts[i + 1], along = ((a[0] + b[0]) / 2 - S.x) * ux + ((a[1] + b[1]) / 2 - S.z) * uz;
    if (Math.abs(along) > 200) return [];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [{ off: ((a[0] + b[0]) / 2 - S.x) * nx + ((a[1] + b[1]) / 2 - S.z) * nz, dir: Math.abs(((b[0] - a[0]) * ux + (b[1] - a[1]) * uz) / L) }];
  });
  const main = stretch(F('gen-rail-main')), coast = stretch(F('gen-rail-coast'));
  assert.ok(main.length && coast.length, 'both lines pass the station');
  for (const q of [...main, ...coast]) assert.ok(q.dir > 0.995, `parallel to the platforms (cos ${q.dir.toFixed(3)})`);
  for (const q of main) assert.ok(Math.abs(q.off) < 2, 'the main line runs through the station point');
  for (const q of coast) assert.ok(Math.abs(Math.abs(q.off) - 30) < 2, `the coastal branch is 30 m beside it (${q.off.toFixed(1)})`);
  // one station feature, between the two; and the station clear of the landside
  const st = F('gen-st-airport')[0];
  assert.ok(Math.hypot(st[0] - S.x, st[1] - S.z) < 20, 'the station feature sits at the platforms');
  for (const b of landsideSites()) assert.ok(S.x < b.x0 - 60 || S.x > b.x1 + 60 || S.z < b.z0 - 60 || S.z > b.z1 + 60, 'clear of the landside sites');
});
