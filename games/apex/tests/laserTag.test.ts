import test from 'node:test';
import assert from 'node:assert/strict';
import { LaserTagGame, TAG_LOCK, JAM_T } from '../src/venues/laserTag';

const ARENA = { cx: 100, cz: -50, rot: 0.4, hw: 52, hd: 33, r: 14 };
const DT = 1 / 30;

/** park two cars nose-to-tail inside the bowl: car `a` 20 m behind `b`, both facing the same way */
function lineUp(g: LaserTagGame, a: number, b: number, gap = 20): void {
  const p = g.toWorld(-gap / 2, 0), q = g.toWorld(gap / 2, 0), yaw = Math.atan2(q.x - p.x, q.z - p.z);
  Object.assign(g.cars[a], { x: p.x, z: p.z, yaw, v: 0 });
  Object.assign(g.cars[b], { x: q.x, z: q.z, yaw, v: 0 });
}

test('holding aim on a rival for the lock time tags it from behind for 2 points and jams it', () => {
  const g = new LaserTagGame(ARENA, 1, 7);
  for (const p of g.pickups) p.down = 1e9;                                             // no pickups in the way
  lineUp(g, 0, 1);
  const me = g.player;
  // the AI car is held still (jammed long) so it cannot turn round; then released just before the player's lock
  g.tag[1].jam = 0;
  let tagged = false;
  for (let t = 0; t < TAG_LOCK + 0.2; t += DT) {
    Object.assign(g.cars[1], { v: 0 });
    g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 });
    if (g.drain().some((e) => e.kind === 'tag' && e.by === 0 && e.on === 1 && e.rear && e.points === 2)) tagged = true;
    if (tagged) break;
  }
  assert.ok(tagged, 'the player tags the car ahead from behind');
  assert.equal(g.tag[0].score, 2);
  assert.ok(g.tag[1].jam > JAM_T - 0.2, 'the target is jammed');
});

test('a car outside the cone is never locked, and a jammed car cannot shoot', () => {
  const g = new LaserTagGame(ARENA, 1, 3);
  for (const p of g.pickups) p.down = 1e9;
  lineUp(g, 0, 1);
  const me = g.player; me.yaw += 0.6;                                                  // 34° off: outside ±11°
  for (let t = 0; t < 1; t += DT) { g.cars[1].v = 0; g.tag[1].jam = 5; g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 }); }
  assert.equal(g.tag[0].score, 0, 'no tag off-cone');
  me.yaw -= 0.6; g.tag[0].jam = 5; g.tag[1].jam = 0;
  for (let t = 0; t < 1; t += DT) { g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 }); g.tag[0].jam = Math.max(g.tag[0].jam, 1); }
  assert.equal(g.tag[0].score, 0, 'no tag while jammed');
});

test('a shield blocks one tag; teams cannot tag each other', () => {
  const g = new LaserTagGame(ARENA, 3, 5, { teams: true });
  for (const p of g.pickups) p.down = 1e9;
  assert.equal(g.rivals(0, 2), false, 'car 2 is on the player\'s team');
  assert.equal(g.rivals(0, 1), true);
  lineUp(g, 0, 1);
  // park the others well away
  for (const id of [2, 3]) { const p = g.toWorld(0, id === 2 ? 25 : -25); Object.assign(g.cars[id], { x: p.x, z: p.z }); g.tag[id].jam = 1e9; }
  g.tag[1].shield = 10;
  const me = g.player;
  const seen: string[] = [];
  for (let t = 0; t < 2 && !seen.includes('tag'); t += DT) {
    g.cars[1].v = 0; g.cars[1].yaw = me.yaw;
    g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 });
    for (const e of g.drain()) if (e.by === 0) seen.push(e.kind);
  }
  assert.deepEqual(seen.slice(0, 2), ['blocked', 'tag'], 'the shield eats the first tag, the second lands');
});

test('a full round with a parked player: the bots line up shots, ram, use pickups and the round ends on time with a ranking', () => {
  const g = new LaserTagGame(ARENA, 7, 42, { limit: 120 });
  const me = g.player;
  const kinds = new Set<string>();
  for (let t = 0; t < 130 && !g.over; t += DT) {
    g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 });
    for (const e of g.drain()) kinds.add(e.kind === 'tag' && e.ram ? 'ram' : e.kind);
    for (const c of g.cars) { assert.ok(c.alive, 'nobody goes out in laser tag'); assert.ok(g.wallPen(c.x, c.z, 0).d < 1.5, `car ${c.id} inside the bowl`); }
  }
  assert.ok(g.over && g.result, 'the round ends');
  assert.ok(Math.abs(g.time - 120) < 0.1, 'on the clock');
  const total = g.tag.reduce((s, x) => s + x.tags, 0);
  assert.ok(total > 15, `${total} tags in the round`);
  assert.ok(kinds.has('tag') && kinds.has('pickup'), [...kinds].join(','));
  assert.ok(g.cars.some((c) => c.mode === 'aim'), 'bots use the aim state');
  assert.equal(g.result!.placement, g.rank(0));
  assert.ok(g.result!.score !== undefined);
});

test('teams: the result is decided on the team totals', () => {
  const g = new LaserTagGame(ARENA, 7, 9, { teams: true, limit: 60 });
  const me = g.player;
  for (let t = 0; t < 70 && !g.over; t += DT) { g.step(DT, { x: me.x, z: me.z, yaw: me.yaw, v: 0 }); g.drain(); }
  const [a, b] = g.teamScores();
  assert.ok(a + b > 0);
  assert.equal(g.result!.won, a >= b);
  assert.deepEqual(g.result!.teamScores, [a, b]);
});
