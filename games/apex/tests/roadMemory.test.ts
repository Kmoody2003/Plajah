import test from 'node:test';
import assert from 'node:assert/strict';
import { RoadMemory } from '../src/roadMemory';

const drive = (m: RoadMemory, id: string, wet: number, dirt = 0, scrub = 0) => { for (let x = 0; x <= 60; x += 0.9) m.tyre(id, x, 3, scrub, wet, dirt); };

test('rubber builds with laps, a slide lays far more, and a wet tyre lays little', () => {
  const m = new RoadMemory(); for (let i = 0; i < 40; i++) { drive(m, 'a' + i, 0); }
  const laps = m.ground.read(30, 3.05)[0]; assert.ok(laps > 0.2 && laps < 0.6, String(laps));
  const s = new RoadMemory(); drive(s, 'p', 0, 0, 1.2); assert.ok(s.ground.read(30, 3.05)[0] > 0.12);
  const w = new RoadMemory(); for (let i = 0; i < 40; i++) drive(w, 'a' + i, 1); assert.ok(w.ground.read(30, 3.05)[0] < laps / 2);
});
test('the wet line dries under the cars and fills again in the rain', () => {
  const m = new RoadMemory(); for (let i = 0; i < 12; i++) drive(m, 'a' + i, 0.8);
  assert.ok(m.ground.read(30, 3.05)[1] > 0.75); assert.equal(m.ground.read(30, 5)[1], 0);
  for (let t = 0; t < 60; t += 0.1) m.frame(0.1, 0.8, 0.8, {});
  assert.ok(m.ground.read(30, 3.05)[1] < 0.1);
});
test('leaving the road or being moved starts a new track, never a line between the two', () => {
  const m = new RoadMemory(); m.tyre('p', 0, 0, 1, 0, 0); m.tyre('p', 40, 0, 1, 0, 0); assert.equal(m.ground.stats.strokes, 0);
  m.lift('p'); m.tyre('p', 44, 0, 1, 0, 0); assert.equal(m.ground.stats.strokes, 0);
});
test('the weekend\'s rubber is down before the start, darkest where the tyres work', () => {
  const m = new RoadMemory(), line = Array.from({ length: 200 }, (_, i) => ({ x: i * 6, z: 0, load: i > 100 ? 1 : 0 })), t = performance.now();
  m.season(line, false); m.lay(1); assert.equal(m.ground.read(1100, 0.1)[0], 0); m.lay(); const ms = performance.now() - t;
  const easy = m.ground.read(300, 0.1)[0], hard = m.ground.read(900, 0.1)[0]; assert.ok(hard > easy * 1.6 && easy > 0.04, `${easy} ${hard}`);
  assert.equal(m.ground.read(300, 5)[0], 0); console.log('1.2 km laid in', ms.toFixed(0), 'ms');
});
