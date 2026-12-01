import test from 'node:test';
import assert from 'node:assert/strict';
import { Guide, Prompter, Satnav, classify, distanceWords } from '../src/gps/gps';

// a small town: Main Street east-west, Mill Road north-south crossing it, Oak Street east-west further north
const nav = new Satnav([
  { id: 'main', cls: 'avenue', pts: [[0, 0], [1000, 0]], name: 'Main Street' },
  { id: 'mill', cls: 'collector', pts: [[500, -600], [500, 600]], name: 'Mill Road' },
  { id: 'oak', cls: 'street', pts: [[500, 600], [1000, 600]], name: 'Oak Street' },
]);

test('turns are classified by angle (left is positive in the game frame)', () => {
  assert.equal(classify(0.1), 'straight');
  assert.equal(classify(Math.PI / 2), 'left');
  assert.equal(classify(-Math.PI / 2), 'right');
  assert.equal(classify(0.6), 'slight-left');
  assert.equal(classify(Math.PI - 0.1), 'uturn');
});

test('a route from Main Street to Oak Street turns onto Mill Road, then onto Oak Street, and arrives', () => {
  const r = nav.route({ x: 100, z: 0 }, { x: 900, z: 600, name: 'the bakery' });
  assert.ok(r, 'a route');
  const steps = r!.steps.map((s) => `${s.turn}:${s.road}`);
  assert.equal(r!.steps[0].turn, 'depart');
  assert.equal(r!.steps[r!.steps.length - 1].turn, 'arrive');
  const mill = r!.steps.find((s) => s.road === 'Mill Road'), oak = r!.steps.find((s) => s.road === 'Oak Street');
  assert.ok(mill && /left|right/.test(mill.turn), `onto Mill Road with a turn (${steps.join(' ')})`);
  assert.ok(oak && /left|right/.test(oak.turn) && oak.turn !== mill!.turn, `then the other way onto Oak Street (${steps.join(' ')})`);
  assert.ok(Math.abs(r!.length - (400 + 600 + 400)) < 30, `length ${r!.length.toFixed(0)}`);
});

test('the guide follows the car, the prompts come far, near and now, and leaving the route is noticed', () => {
  const r = nav.route({ x: 100, z: 0 }, { x: 900, z: 600, name: 'the bakery' })!;
  const g = new Guide(r), pr = new Prompter(), said: string[] = [];
  for (let x = 100; x <= 500; x += 2) { const s = g.update(x, 0, 0.1, 15); const l = pr.check(s, 15); if (l) said.push(l); }
  assert.ok(said.some((l) => /^In .*onto Mill Road/.test(l)), said.join(' | '));
  assert.ok(said.some((l) => /now/.test(l)), said.join(' | '));
  let off = false;
  for (let t = 0; t < 40; t++) off = g.update(700, 300, 0.1, 15).offRoute || off;
  assert.ok(off, 'off route');
});

test('distances are spoken the way a satnav says them', () => {
  assert.equal(distanceWords(120), '400 feet');
  assert.equal(distanceWords(400), 'a quarter mile');
  assert.equal(distanceWords(800), 'half a mile');
  assert.equal(distanceWords(3300), '2.1 miles');
  assert.equal(distanceWords(240, true), '250 metres');
});
