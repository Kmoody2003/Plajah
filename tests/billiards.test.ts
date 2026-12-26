import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { proof } from '../games/pool/src/proof';
import { CLOTHS, G, cleanShot, firstDrop, isFree, nineFootTable, pieceAt, pieceFor, rack, seeded, simulate, type BallState, type Shot, type SimResult } from '../playkit/physics/billiards';

const T = nineFootTable(), D = 2 * T.R;
const ball = (id: number, x: number, y: number): BallState => ({ id, x, y, pocket: -1 });
const shot = (s: Partial<Shot>): Shot => cleanShot({ ax: 1000, ay: 0, speed: 2000, side: 0, top: 0, raise: 0, ...s });
const at = (r: SimResult, id: number, t: number) => { const path = r.paths.find((p) => p.id === id)!.pieces, p = pieceFor(path, t); return { ...pieceAt(p, t - p.t), p }; };
const end = (r: SimResult, id: number) => r.balls.find((b) => b.id === id)!;
const deg = (v: number) => (v * 180) / Math.PI;

test('only arithmetic every browser rounds the same way is used', () => {
  const code = readFileSync(new URL('../playkit/physics/billiards.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const used = new Set([...code.matchAll(/Math\.(\w+)/g)].map((m) => m[1]));
  for (const f of used) assert.ok(['sqrt', 'abs', 'min', 'max', 'floor', 'imul'].includes(f), `Math.${f}`);
  assert.ok(!code.includes('**') && !/Date|performance/.test(code));
});

test('firstDrop finds the first way down through zero', () => {
  const poly = (r: number[]) => r.reduce((c, x) => { const o = Array(c.length + 1).fill(0); c.forEach((v, i) => { o[i] -= v * x; o[i + 1] += v; }); return o; }, [1]);
  const c = poly([0.2, 0.5, 0.7, 1.1]); // positive before 0.2
  assert.ok(Math.abs(firstDrop(c[0], c[1], c[2], c[3], c[4], 5) - 0.2) < 1e-12);
  assert.ok(Math.abs(firstDrop(-c[0], -c[1], -c[2], -c[3], -c[4], 5) - 0.5) < 1e-12, 'starts below and rising: the next way down');
  assert.equal(firstDrop(1, 1, 0, 0, 0, 5), Infinity); assert.ok(Math.abs(firstDrop(1, -1, 0, 0, 0, 5) - 1) < 1e-14); assert.equal(firstDrop(1, -1, 0, 0, 0, 0.5), Infinity);
});

test('a centre hit slides, then rolls at 5/7 of its first speed', () => {
  const r = simulate(T, [ball(0, -1, 0)], 0, shot({ speed: 1000 })), path = r.paths[0].pieces, v0 = path[0].vx, roll = path.find((p) => p.phase === 'roll')!;
  assert.equal(path[0].phase, 'slide'); assert.ok(Math.abs(roll.vx / v0 - 5 / 7) < 1e-6); assert.ok(Math.abs(roll.t - (2 * v0) / (7 * CLOTHS.club.slide * G)) < 1e-9);
});

test('stop, follow and draw', () => {
  const go = (top: number) => end(simulate(T, [ball(0, 0, -0.1), ball(1, 0, 0.2)], 0, shot({ ax: 0, ay: 1000, speed: 2600, top })), 0).y, hit = 0.2 - D; // the other ball drops in the side
  assert.ok(Math.abs(go(-60) - hit) < 0.12, `stop ${go(-60)}`); assert.ok(go(400) - hit > 0.4, `follow ${go(400)}`); assert.ok(go(-400) - hit < -0.4, `draw ${go(-400)}`);
});

test('a rolling ball leaves a half-ball hit at about 30 degrees', () => {
  const r = simulate(T, [ball(0, -0.9, T.R), ball(1, 0, 0)], 0, shot({ speed: 1600, top: 400 })), hit = r.contacts.find((c) => c.kind === 'ball')!, a = at(r, 0, hit.t + 0.4).p, one = at(r, 1, hit.t + 0.01).p;
  const angle = Math.abs(deg(Math.atan2(a.vy, a.vx))), out = Math.abs(deg(Math.atan2(one.vy, one.vx)));
  assert.ok(angle > 28 && angle < 37, `cue ball ${angle}`); assert.ok(out > 24 && out < 31, `object ball ${out}`);
});

test('a sliding ball leaves at a right angle to the other', () => {
  const r = simulate(T, [ball(0, -0.12, T.R), ball(1, 0, 0)], 0, shot({ speed: 3000 })), t = r.contacts.find((c) => c.kind === 'ball')!.t + 1e-4, a = at(r, 0, t).p, b = at(r, 1, t).p;
  assert.ok(Math.abs(deg(Math.acos((a.vx * b.vx + a.vy * b.vy) / Math.hypot(a.vx, a.vy) / Math.hypot(b.vx, b.vy))) - 90) < 5);
});

test('side spin opens and closes the angle off a cushion', () => {
  const out = (side: number) => { const r = simulate(T, [ball(0, 0.3, 0)], 0, shot({ ax: 0, ay: 1000, speed: 2000, side })), c = r.contacts.find((x) => x.kind === 'cushion')!, p = at(r, 0, c.t + 0.01).p; return deg(Math.atan2(p.vx, -p.vy)); };
  assert.ok(Math.abs(out(0)) < 0.01); assert.ok(out(450) > 12 && out(450) < 45, `right ${out(450)}`); assert.ok(Math.abs(out(450) + out(-450)) < 1e-6);
});

test('a bank comes off near the angle it went in', () => {
  const r = simulate(T, [ball(0, -1.05, 0)], 0, shot({ ax: 1000, ay: 1000, speed: 2000 })), c = r.contacts.find((x) => x.kind === 'cushion')!, p = at(r, 0, c.t + 0.6).p, angle = deg(Math.atan2(p.vx, -p.vy));
  assert.ok(angle > 38 && angle < 62, `${angle}`);
});

test('balls in every pocket, straight in', () => {
  T.pockets.forEach((p, i) => { const x = p.side ? 0 : p.x * 0.6, y = p.y * 0.4, dx = p.x - x, dy = p.y - y, r = simulate(T, [ball(0, x, y)], 0, shot({ ax: dx * 1e5, ay: dy * 1e5, speed: 1500 })); assert.equal(end(r, 0).pocket, i, `pocket ${i}`); });
});

test('a ball too wide of the pocket rattles or stays up', () => {
  const p = T.pockets[1]; let made = 0; for (let k = -20; k <= 20; k++) { const x = 0.4, y = T.hy - T.R - 0.001 - 0.0, dx = p.x + k * 0.006 - x, dy = p.y - 0.03 - y; const r = simulate(T, [ball(0, x, y - 0.3)], 0, shot({ ax: dx * 1e5, ay: (dy + 0.3) * 1e5, speed: 3000 })); if (end(r, 0).pocket === 1) made++; }
  assert.ok(made > 5 && made < 38, `made ${made} of 41`);
});

test('a raised cue jumps a ball and swerves with side', () => {
  const r = simulate(T, [ball(0, -0.4, 0), ball(1, 0, 0)], 0, shot({ speed: 6500, raise: 400, top: 0 })), over = r.paths[0].pieces.some((p) => p.z > 0 || p.vz > 0);
  assert.ok(over, 'left the cloth'); const first = r.contacts.find((c) => c.kind === 'ball' && c.t < 0.3); assert.ok(!first, 'cleared the ball');
  const s = simulate(T, [ball(0, -0.9, 0)], 0, shot({ speed: 1500, raise: 220, side: 450 })), y = at(s, 0, 0.9).y; assert.ok(Math.abs(y) > 0.02, `swerve ${y}`);
});

test('a ball crosses the table about as far as a real one', () => {
  const trips = (speed: number) => { const r = simulate(T, [ball(0, T.headX, 0.2)], 0, shot({ speed })); let d = 0; for (const p of r.paths[0].pieces.keys()) { const a = r.paths[0].pieces[p], b = r.paths[0].pieces[p + 1]; if (b) d += Math.hypot(b.x - a.x, b.y - a.y); } return d / 2.54; };
  assert.ok(trips(1200) > 1.1 && trips(1200) < 3.5, `soft ${trips(1200)}`); assert.ok(trips(7000) > 4 && trips(7000) < 9, `hard ${trips(7000)}`);
});

const digest = (r: SimResult): string => { let h = 2166136261; const f = new Float64Array(1), u = new Uint8Array(f.buffer); for (const b of r.balls) for (const v of [b.id, b.x, b.y, b.pocket]) { f[0] = v; for (const c of u) h = Math.imul(h ^ c, 16777619); } return (h >>> 0).toString(16); };
for (const part of [0, 1, 2, 3]) test(`random shots and breaks stay sound, part ${part + 1}`, () => {
  const rnd = seeded(77 + part); let slowest = 0, total = 0, made = 0;
  for (let i = 0; i < 75; i++) {
    const nine = i % 2 === 1; let balls = rack(T, nine ? 'nine' : 'eight', 1000 * part + i);
    for (let k = 0; k < 4; k++) {
      if (balls[0].pocket >= 0 || balls[0].off) { const free = [0, 0.1, -0.1, 0.2, -0.2, 0.3].find((y) => isFree(T, balls, 0, T.headX, y)); if (free === undefined) break; balls = [ball(0, T.headX, free), ...balls.slice(1)]; }
      const s = shot(k === 0 ? { speed: 6000 + rnd() * 3500, ay: (rnd() - 0.5) * 40 } : { ax: (rnd() - 0.5) * 2e6, ay: (rnd() - 0.5) * 2e6, speed: 300 + rnd() * 6000, side: (rnd() - 0.5) * 700, top: (rnd() - 0.5) * 700, raise: rnd() < 0.2 ? rnd() * 500 : 0 });
      const t0 = performance.now(), r = simulate(T, balls, 0, s), ms = performance.now() - t0; total += ms; if (i > 4) slowest = Math.max(slowest, ms);
      assert.ok(!r.cut, `gave up: seed ${1000 * part + i} shot ${k} ${JSON.stringify(s)}`); assert.equal(digest(r), digest(simulate(T, balls, 0, s, { bare: true })));
      const up = r.balls.filter((b) => b.pocket < 0 && !b.off);
      for (const b of up) { assert.ok(Math.abs(b.x) < T.hx + 0.06 && Math.abs(b.y) < T.hy + 0.06, `outside ${b.id} ${b.x} ${b.y}`); for (const c of up) if (c.id > b.id) assert.ok(Math.hypot(b.x - c.x, b.y - c.y) > D - 2e-5, `overlap ${Math.hypot(b.x - c.x, b.y - c.y) - D} balls ${b.id},${c.id} seed ${1000 * part + i} shot ${k}`); }
      made += r.contacts.filter((c) => c.kind === 'pocket').length; balls = r.balls;
    }
  }
  console.log(`  slowest ${slowest.toFixed(1)} ms, average ${(total / 300).toFixed(2)} ms, ${made} balls down`);
});

test('a good break spreads the rack', () => {
  let made = 0, moved = 0; for (let i = 0; i < 40; i++) { const b = rack(T, 'eight', i), r = simulate(T, b, 0, shot({ speed: 8300, top: 60, ax: 100_000, ay: ((i % 5) - 2) * 40 })); made += r.balls.filter((x) => x.id && x.pocket >= 0).length; moved += r.balls.filter((x, k) => x.id && Math.hypot(x.x - b[k].x, x.y - b[k].y) > 0.25).length; }
  console.log(`  ${(made / 40).toFixed(2)} down and ${(moved / 40).toFixed(1)} of 15 spread, a break`); assert.ok(made / 40 > 0.5 && made / 40 < 3.2); assert.ok(moved / 40 > 9);
});

test('every device agrees: the known answer for 120 racks', () => { assert.equal(proof(120), '6f7c1835'); });
