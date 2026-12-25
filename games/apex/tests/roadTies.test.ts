import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gradeRoads, tieProfileEnd } from '../src/roadGrade';
import { joinVergeRoads, planVerges, sameRoad } from '../src/civil/roadVerge';
import { scenicTie, type ScenicRoad } from '../src/scenicRoads';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../../../public/games/apex/region/${f}`, import.meta.url), 'utf8'));
const scenic = read('scenic_roads.json').roads as ScenicRoad[];

test('the section road past Mill Road starts on its end, at its height and its climb', () => {
  const k0 = read('country_roads.json').roads[0].xz as number[][], mill = scenic.find((r) => r.name === 'Mill Road')!;
  const t = scenicTie(scenic, k0[0], k0[1]);
  const past = k0[0][1] === t!.at![1] ? 0 : Math.hypot(t!.at![0] - mill.xz[0][0], t!.at![1] - mill.xz[0][1]);
  assert.ok(past > 0.3 && past < 3, `overlap ${past}`);
  assert.ok(Math.abs(t!.y + t!.slope! * past - mill.y[0] - 0.18) < 1e-6 && Math.abs(t!.slope! - 0.08) < 0.005, JSON.stringify(t));
});

test('a road that ends nowhere near a scenic road is left alone', () => assert.equal(scenicTie(scenic, [9e5, 9e5], [9e5, 9e5 + 50]), null));

test('tying an end moves it onto the height and slope, with no step or kink on the way back', () => {
  for (const end of [0, 1] as const) {
    const y = Array.from({ length: 100 }, () => 50); tieProfileEnd(y, 6, { end, y: 47, slope: 0.16 });
    const s = end ? y.slice().reverse() : y;
    assert.ok(Math.abs(s[0] - 47) < 1e-9 && s[99] === 50);
    assert.ok(Math.abs((s[1] - s[0]) / 6 - 0.16) < 0.03, `${(s[1] - s[0]) / 6}`);
    for (let i = 1; i < 99; i++) assert.ok(Math.abs(s[i + 1] - 2 * s[i] + s[i - 1]) < 0.35);
  }
});

test('graded over a hill too steep for its class, a tied road still meets the other road', () => {
  const W = 120, H = 20, mpp = 12, h = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) h[j * W + i] = 20 + Math.max(0, 40 - Math.abs(i - 60) * 2) * 1.0;
  const run = (ties?: { end: 0 | 1; y: number; slope?: number }[]): number => {
    let end = NaN; const x0 = 6480 * 0 - 100;
    gradeRoads(h.slice(), W, H, mpp, [{ xz: [[x0, 0], [500, 0]], half: 3.6, cls: 'rural', design: true, ties, onProfile: (p) => { end = p[2]; } }], () => false);
    return end;
  };
  assert.ok(Number.isFinite(run()));
  assert.ok(Math.abs(run([{ end: 0, y: 44, slope: 0.16 }]) - 44) < 1e-3);
});

test('two raised roads meeting at a bend have one unbroken verge round the outside of it', () => {
  const a = { id: 'a', cls: 'rural', half: 3.6, pts: [[0, 200], [0, 100], [0, -1.5]] as [number, number][] }, b = { id: 'b', cls: 'scenic', half: 3.4, pts: [[0, 0], [-34, -94], [-68, -188]] as [number, number][] };
  const seg = (r: typeof a, x: number, z: number): number => Math.min(...r.pts.slice(1).map((q, i) => { const p = r.pts[i], ex = q[0] - p[0], ez = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * ex + (z - p[1]) * ez) / (ex * ex + ez * ez))); return Math.hypot(p[0] + ex * t - x, p[1] + ez * t - z); }));
  const probe = { ground: (x: number, z: number) => (seg(a, x, z) < 3.6 || seg(b, x, z) < 3.4 ? 2 : 0), terrain: () => 0, otherRoad: (x: number, z: number, id: string) => [a, b].some((r) => !sameRoad(r.id, id) && seg(r, x, z) < r.half + 0.3) };
  const joined = joinVergeRoads([a, b]); assert.deepEqual(joined.map((r) => r.id), ['a+b']);
  const biggest = (rs: typeof joined): number => { const e = planVerges(rs, probe).runs.flatMap((r) => r.secs.map((s) => s.e)).filter((p) => p[0] > 0 && Math.abs(p[2]) < 60).sort((p, q) => p[2] - q[2]); return Math.max(...e.slice(1).map((p, i) => Math.hypot(p[0] - e[i][0], p[2] - e[i][2]))); };
  assert.ok(biggest(joined) < 6, `gap ${biggest(joined)}`);
  assert.equal(joinVergeRoads([a, b, { ...b, id: 'c', pts: [[0, 0], [90, -20]] }]).length, 3, 'a three-way junction is left alone');
});
