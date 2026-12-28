import test from 'node:test'; import assert from 'node:assert/strict';
import { packSchematic, unpackSchematic, SchematicClock } from './schematicData';
test('a drawing survives the trip through its file', () => {
  const d = { lines: new Float32Array([0, 0, 0, 1.5, 0.25, -2]), when: new Float32Array([0, 1]), points: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), index: new Uint16Array([0, 1, 2]) };
  const r = unpackSchematic(packSchematic(d))!; assert.deepEqual([...r.lines], [...d.lines]); assert.deepEqual([...r.when], [0, 1]); assert.deepEqual([...r.points], [...d.points]); assert.deepEqual([...r.index], [0, 1, 2]);
  assert.equal(unpackSchematic(new ArrayBuffer(8)), null); assert.equal(unpackSchematic(new ArrayBuffer(64)), null);
});
test('it holds until the object is in and its moment has come, and never reveals early', () => {
  const c = new SchematicClock({ drawSec: 1, holdSec: 0.2, revealSec: 1 }), run = (n: number, ready: boolean, cue: boolean): void => { for (let i = 0; i < n; i++) c.step(0.1, ready, cue); };
  run(5, true, true); assert.equal(c.s.phase, 'waiting'); c.begin(); run(11, true, true); assert.equal(c.s.phase, 'held');
  run(50, false, true); assert.equal(c.s.phase, 'held'); run(50, true, false); assert.equal(c.s.phase, 'held'); run(1, true, true); assert.equal(c.s.phase, 'revealing'); run(11, true, true); assert.equal(c.s.phase, 'done');
});
test('one very long frame does not skip the drawing', () => { const c = new SchematicClock(); c.begin(); c.step(5, true, true); assert.equal(c.s.phase, 'drawing'); assert.ok(c.s.draw < 0.1); });
