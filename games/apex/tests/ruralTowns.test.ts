import test from 'node:test';
import assert from 'node:assert/strict';
import { planRuralNetwork, foundingAnchor, FOUNDING_REACH, distToLine, lineToRect, rectCorners, RURAL_TOWNS, type RuralRoadDef } from '../src/ruralTownPlan';
import { loadWater, loadWorld } from './ruralWorld';

// The rural small towns are planned against the real world data (country roads, the user map's highway, rail lines and stations, the height map's water),
// exactly as region.ts plans them.
const { world, countryRoads } = loadWorld();
const water = loadWater();
const net = planRuralNetwork(world, water);
const streetsOf = (id: string): RuralRoadDef[] => { const p = net.plans.find((q) => q.town.id === id)!; return [...p.streets, ...p.lanes]; };
const touches = (p: number[], r: { xz: number[][]; half: number }): boolean => distToLine(p[0], p[1], r.xz) <= r.half + 0.6;

test('every town is a real small town: a downtown, a church, houses, a water tower and an elevator or mill', () => {
  for (const p of net.plans) {
    const n = (k: string): number => p.lots.filter((l) => l.kind === k).length;
    assert.ok(n('shop') >= 8, `${p.town.name}: ${n('shop')} storefronts`);
    assert.equal(n('civic'), 1, `${p.town.name}: church`);
    assert.equal(n('tower'), 1, `${p.town.name}: water tower`);
    assert.equal(n('mill'), 1, `${p.town.name}: elevator / mill`);
    assert.ok(n('home') >= 20, `${p.town.name}: ${n('home')} houses`);
  }
});

test('every building lot reaches a street: storefronts and the church front it, every other lot has a driveway from it', () => {
  for (const p of net.plans) {
    for (const lot of p.lots) {
      // a cross street is laid as two arms out from Main Street, under one name: the lot's street is whichever of them it is on
      const named = p.streets.filter((s) => s.name === lot.street);
      assert.ok(named.length, `${p.town.name} ${lot.kind}: fronts ${lot.street}, which is one of the town's streets`);
      const st = lot.drive ? named.find((s) => touches(lot.drive![0], s)) ?? named[0] : named.reduce((a, b) => (lineToRect(a.xz, lot) <= lineToRect(b.xz, lot) ? a : b));
      if (lot.drive) {
        const [a, b] = [lot.drive[0], lot.drive[lot.drive.length - 1]];
        assert.ok(touches(a, st), `${p.town.name} ${lot.kind} at ${lot.x.toFixed(0)},${lot.z.toFixed(0)}: its driveway starts on ${lot.street}`);
        assert.ok(lineToRect([b], lot) <= 3, `${p.town.name} ${lot.kind}: its driveway ends at the building`);
      } else {
        // fronting: the near edge within a sidewalk's reach of the street, and the front facing it
        const gap = lineToRect(st.xz, lot) - st.half;
        assert.ok(gap >= 0 && gap <= 8, `${p.town.name} ${lot.kind}: ${gap.toFixed(1)} m from ${lot.street}`);
        const fx = Math.sin(lot.rot), fz = Math.cos(lot.rot), probe = [lot.x + fx * (lot.hd + 4), lot.z + fz * (lot.hd + 4)];
        assert.ok(distToLine(probe[0], probe[1], st.xz) < distToLine(lot.x, lot.z, st.xz), `${p.town.name} ${lot.kind}: faces ${lot.street}`);
      }
    }
  }
});

test('no lot stands on a road, a rail line, a station platform, the water or another lot', () => {
  const allRoads = net.roads;
  for (const p of net.plans) {
    for (const lot of p.lots) {
      for (const r of allRoads) {
        if (lot.drive && r.xz === lot.drive) continue;
        if (r.kind === 'drive' && lot.drive && r.xz[0] === lot.drive[0]) continue;
        assert.ok(lineToRect(r.xz, lot) >= r.half, `${p.town.name} ${lot.kind} at ${lot.x.toFixed(0)},${lot.z.toFixed(0)} overlaps ${r.name}`);
      }
      for (const w of world) assert.ok(lineToRect(w.xz, lot) >= w.half + (w.kind === 'rail' ? 10 : 3), `${p.town.name} ${lot.kind} at ${lot.x.toFixed(0)},${lot.z.toFixed(0)} is on a world ${w.kind}`);
      for (const c of [...rectCorners(lot), [lot.x, lot.z]]) assert.ok(!water(c[0], c[1]), `${p.town.name} ${lot.kind} is in the water`);
    }
  }
});

test('each town stands on what it was founded on, and grew a 1990s court', () => {
  for (const p of net.plans) {
    const a = foundingAnchor(p.town, world, water);
    assert.ok(a && a.d <= FOUNDING_REACH[p.town.founding], `${p.town.name}: ${a ? a.d.toFixed(0) : '—'} m from its ${p.town.founding}`);
    const court = p.streets.find((s) => s.ends?.[1] === 'culdesac');
    if (court) assert.ok(p.lots.filter((l) => l.street === court.name).length >= 6, `${p.town.name}: ${court.name} has homes`);
  }
  assert.ok(net.plans.filter((p) => p.streets.some((s) => s.ends?.[1] === 'culdesac')).length >= 3, 'most towns grew a court');
});

test('no road dead-ends: every end of a street, lane or county road meets another road or a building lot', () => {
  const roads = net.roads.filter((r) => r.kind !== 'drive');
  const others = [...roads, ...world.filter((w) => w.kind === 'road').map((w) => ({ name: 'world road', ...w }))];
  const lots = net.plans.flatMap((p) => p.lots);
  for (const r of roads) {
    for (const [k, end] of [r.xz[0], r.xz[r.xz.length - 1]].entries()) {
      if (r.ends?.[k] === 'culdesac') continue;                              // a subdivision court ends in its turning bulb, by design
      const joined = others.some((o) => o.xz !== r.xz && touches(end, o));
      const atLot = lots.some((l) => lineToRect([end], l) <= r.half + 7);
      assert.ok(joined || atLot, `${r.name}: the end at ${end[0].toFixed(0)},${end[1].toFixed(0)} meets nothing`);
    }
  }
  for (const p of net.plans) for (const g of p.gates) assert.ok(g.used || g.closed || g.street.endsWith('Main St'), `${p.town.name}: the gate on ${g.street} leads nowhere`);
});

test('every town reaches every other town, and the country road network, over the road graph', () => {
  const roads: { xz: number[][]; half: number; tag?: string }[] = [
    ...net.roads.filter((r) => r.kind !== 'drive').map((r) => ({ xz: r.xz, half: r.half, tag: r.name })),
    ...countryRoads.filter((r) => r.xz.length >= 2).map((r) => ({ xz: r.xz, half: r.half ?? (r.kind === 'paved' ? 3.6 : 2.6), tag: 'country' })),
  ];
  const box = roads.map((r) => { const xs = r.xz.map((p) => p[0]), zs = r.xz.map((p) => p[1]); return [Math.min(...xs) - 12, Math.min(...zs) - 12, Math.max(...xs) + 12, Math.max(...zs) + 12]; });
  const cross = (a: number[][], b: number[][]): boolean => {
    const o = (p: number[], q: number[], r: number[]): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    for (let i = 0; i < a.length - 1; i++) for (let k = 0; k < b.length - 1; k++) {
      const p = a[i], q = a[i + 1], r = b[k], s = b[k + 1];
      if ((o(r, s, p) > 0) !== (o(r, s, q) > 0) && (o(p, q, r) > 0) !== (o(p, q, s) > 0)) return true;
    }
    return false;
  };
  const parent = roads.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < roads.length; i++) for (let k = i + 1; k < roads.length; k++) {
    const A = box[i], B = box[k];
    if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) continue;
    const a = roads[i], b = roads[k];
    const linked = [a.xz[0], a.xz[a.xz.length - 1]].some((p) => touches(p, b)) || [b.xz[0], b.xz[b.xz.length - 1]].some((p) => touches(p, a)) || cross(a.xz, b.xz);
    if (linked) parent[find(i)] = find(k);
  }
  const mainOf = (id: string): number => roads.findIndex((r) => r.xz === streetsOf(id)[0].xz);
  const home = find(mainOf(RURAL_TOWNS[0].id));
  for (const t of RURAL_TOWNS) {
    assert.equal(find(mainOf(t.id)), home, `${t.name} is cut off from ${RURAL_TOWNS[0].name}`);
    // and every street of the town is part of that graph
    for (const s of streetsOf(t.id)) assert.equal(find(roads.findIndex((r) => r.xz === s.xz)), home, `${t.name}: ${s.name} is not joined to the network`);
  }
  assert.ok(roads.some((r, i) => r.tag === 'country' && find(i) === home), 'the towns reach the country road grid');
});

test('the roads into a town never cross each other on the way in', () => {
  const ins = net.roads.filter((r) => r.kind !== 'drive' && !r.town);
  const hits: string[] = [];
  for (let i = 0; i < ins.length; i++) for (let k = i + 1; k < ins.length; k++) {
    const a = ins[i].xz, b = ins[k].xz;
    for (let m = 0; m < a.length - 1; m++) for (let n = 0; n < b.length - 1; n++) {
      const p = a[m], q = a[m + 1], r = b[n], s = b[n + 1];
      const o = (u: number[], v: number[], w: number[]): number => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
      if ((o(r, s, p) > 0) === (o(r, s, q) > 0) || (o(p, q, r) > 0) === (o(p, q, s) > 0)) continue;
      const near = RURAL_TOWNS.find((t) => Math.hypot(p[0] - t.x, p[1] - t.z) < 320);
      if (near) hits.push(`${ins[i].name} × ${ins[k].name} by ${near.name}`);
    }
  }
  assert.deepEqual(hits, []);
});
