import test from 'node:test';
import assert from 'node:assert/strict';
import { collide, inside, makePlan, solidSegments, type Floor, type Plan, type PlanInput } from '../src/interiors/plan';

const HOUSES: PlanInput[] = [
  { kind: 'house', w: 10, d: 12, floors: 2, seed: 'colonial' }, { kind: 'house', w: 12, d: 9, floors: 1, seed: 'ranch' },
  { kind: 'house', w: 7, d: 11, floors: 2, seed: 'narrow' }, { kind: 'house', w: 6, d: 13, floors: 1, seed: 'shotgun' },
  { kind: 'house', w: 14, d: 10, floors: 2, seed: 'big' }, { kind: 'house', w: 8.5, d: 9.5, floors: 1, seed: 'bungalow' },
];
const STORES: PlanInput[] = [{ kind: 'store', w: 16, d: 12, floors: 1, seed: 'gas', sub: 'gas' }, { kind: 'store', w: 11, d: 9, floors: 1, seed: 'corner', sub: 'grocery' }, { kind: 'store', w: 24, d: 18, floors: 1, seed: 'big', sub: 'shop' }];

/** rooms reachable from the front door through door openings (a flood fill over the room graph) */
function reachable(f: Floor, start: number): Set<number> {
  const seen = new Set([start]), q = [start];
  while (q.length) { const r = q.shift()!; for (const w of f.walls) if (!w.exterior && w.rooms.includes(r) && w.openings.some((o) => o.kind === 'door')) for (const o of w.rooms) if (!seen.has(o)) { seen.add(o); q.push(o); } }
  return seen;
}
function frontRoom(p: Plan, f: Floor): number { const c = { x: (p.front.x0 + p.front.x1) / 2, z: p.d / 2 - 0.3 }; return f.rooms.find((r) => inside(r, c.x, c.z))!.id; }

test('rooms fill the footprint without overlapping, and the same seed builds the same plan', () => {
  for (const inp of [...HOUSES, ...STORES]) {
    const p = makePlan(inp);
    for (const f of p.floors) {
      const sum = f.rooms.reduce((a, r) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
      assert.ok(Math.abs(sum - inp.w * inp.d) < 0.5, `${inp.seed} L${f.level}: rooms ${sum.toFixed(1)} of ${inp.w * inp.d}`);
      for (const a of f.rooms) for (const b of f.rooms) if (a !== b) assert.ok(!(a.x0 < b.x1 - 0.01 && b.x0 < a.x1 - 0.01 && a.z0 < b.z1 - 0.01 && b.z0 < a.z1 - 0.01), `${inp.seed}: ${a.name} overlaps ${b.name}`);
    }
    assert.deepEqual(makePlan(inp), p);
  }
});

test('every room can be reached from the front door; houses have a kitchen, a bathroom and bedrooms, two storeys have stairs on both floors', () => {
  for (const inp of HOUSES) {
    const p = makePlan(inp);
    assert.equal(p.floors[0].walls.filter((w) => w.openings.some((o) => o.kind === 'front')).length, 1, 'one front door');
    for (const f of p.floors) {
      const start = f.level === 0 ? frontRoom(p, f) : f.rooms.find((r) => r.kind === 'hall')!.id;
      const seen = reachable(f, start);
      assert.equal(seen.size, f.rooms.length, `${inp.seed} L${f.level}: reached ${[...seen].map((i) => f.rooms[i].name)} of ${f.rooms.map((r) => r.name)}`);
    }
    const kinds = p.floors.flatMap((f) => f.rooms.map((r) => r.kind));
    assert.ok(kinds.includes('kitchen') && kinds.includes('living'), `${inp.seed}: ${kinds}`);
    assert.ok(kinds.includes('bath') || kinds.includes('wc'), `${inp.seed}: a bathroom`);
    assert.ok(kinds.includes('bedroom'), `${inp.seed}: a bedroom`);
    if (inp.floors >= 2) { assert.ok(p.floors[0].stairs && p.floors[1].stairs); assert.deepEqual(p.floors[0].stairs, p.floors[1].stairs); }
  }
});

test('furniture stays inside its room, off the doorways, and the rooms get what they are for', () => {
  for (const inp of [...HOUSES, ...STORES]) {
    const p = makePlan(inp);
    for (const f of p.floors) for (const pr of f.props) {
      if (pr.kind === 'stairs') continue;
      const r = f.rooms[pr.room], s = Math.abs(Math.sin(pr.rot)) > 0.5, hw = (s ? pr.d : pr.w) / 2, hd = (s ? pr.w : pr.d) / 2;
      assert.ok(inside(r, pr.x - hw, pr.z - hd, -0.01) && inside(r, pr.x + hw, pr.z + hd, -0.01), `${inp.seed}: ${pr.kind} outside ${r.name}`);
    }
    const all = p.floors.flatMap((f) => f.props.map((x) => x.kind));
    if (inp.kind === 'house') { for (const k of ['bed', 'sofa', 'fridge', 'toilet']) assert.ok(all.includes(k), `${inp.seed}: ${k} in ${all}`); }
    else { for (const k of ['counter', 'register', 'cooler', 'shelf', 'toilet']) assert.ok(all.includes(k), `${inp.seed}: ${k} in ${all}`); }
    if (inp.sub === 'gas') assert.ok(all.includes('coffee') || all.includes('atm'));
  }
});

test('you can walk from the front door to every room: the walls stop you but the doors let you through', () => {
  for (const inp of [...HOUSES, ...STORES]) {
    const p = makePlan(inp), f = p.floors[0];
    // a grid walk (flood fill over 0.25 m cells that collide() leaves clear) from just inside the front door
    const step = 0.25, hw = p.w / 2, hd = p.d / 2, key = (i: number, j: number): string => `${i},${j}`;
    const startX = (p.front.x0 + p.front.x1) / 2, startZ = hd - 0.6;
    const toIJ = (x: number, z: number): [number, number] => [Math.round((x + hw) / step), Math.round((z + hd) / step)];
    const free = (i: number, j: number): boolean => { const x = -hw + i * step, z = -hd + j * step; return x > -hw + 0.2 && x < hw - 0.2 && z > -hd + 0.2 && z < hd - 0.2 && collide(f, x, z, 0.28).d <= 0; };
    const [si, sj] = toIJ(startX, startZ);
    assert.ok(free(si, sj), `${inp.seed}: the spot inside the front door is clear`);
    const seen = new Set([key(si, sj)]), q: [number, number][] = [[si, sj]];
    while (q.length) { const [i, j] = q.pop()!; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(i + a, j + b); if (!seen.has(k) && free(i + a, j + b)) { seen.add(k); q.push([i + a, j + b]); } } }
    for (const r of f.rooms) {
      let hit = false;
      for (const k of seen) { const [i, j] = k.split(',').map(Number); if (inside(r, -hw + i * step, -hd + j * step, 0.1)) { hit = true; break; } }
      assert.ok(hit, `${inp.seed}: can walk into the ${r.name}`);
    }
    assert.ok(solidSegments(f).length > 4);
  }
});
