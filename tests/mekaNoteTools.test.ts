import test from 'node:test';
import assert from 'node:assert/strict';
import type { NoteEvent } from '../services/melos/beats/grooveDoc';
import {
  airbrushBurst, brushAt, chordPaintKeys, eraseNotes, glueNotes, humanizeNotes, invertNotes, makeRand, meloToNotes,
  noteAt, notesToMelo, paintChord, randomizeVelocity, reverseNotes, scaleVelocity, setVelocity, splitNote, splitOnGrid,
  touchingChain, velocityLine, velocityRamp,
} from '../services/melos/beats/noteTools';

const n = (id: string, start: number, len: number, key: number, vel = 100): NoteEvent => ({ id, startBeats: start, lengthBeats: len, key, vel });
const all = new Set<string>();
const cell16 = () => 0.25;
const snap16 = (b: number) => Math.floor(b / 0.25 + 1e-9) * 0.25;

test('brush lays one note per cell and never doubles a cell', () => {
  const list: NoteEvent[] = [];
  for (const b of [0, 0.1, 0.25, 0.3, 0.5]) brushAt(list, snap16(b), 0.25, 60, 90);
  assert.deepEqual(list.map((x) => x.startBeats), [0, 0.25, 0.5]);
  assert.ok(list.every((x) => x.lengthBeats === 0.25 && x.vel === 90));
});

test('airbrush scatters around the point, inside the range, repeatably', () => {
  const run = () => {
    const list: NoteEvent[] = [];
    airbrushBurst(list, 2, 60, { density: 12, spreadBeats: 1, spreadKeys: 5, vel: 90, velSpread: 20, timeSpread: 0, len: 0.25, snap: snap16, rand: makeRand(7) });
    return list;
  };
  const a = run(), b = run();
  assert.ok(a.length >= 6, `expected a spray, got ${a.length}`);
  assert.deepEqual(a.map((x) => [x.startBeats, x.key, x.vel]), b.map((x) => [x.startBeats, x.key, x.vel]));
  for (const x of a) {
    assert.ok(x.startBeats >= 1 && x.startBeats <= 3, 'within spread');
    assert.ok(Math.abs(x.key - 60) <= 5, 'within key spread');
    assert.equal(x.startBeats % 0.25, 0, 'on the grid');
    assert.ok(x.vel >= 70 && x.vel <= 110);
  }
});

test('scissors split one note, and a drag cuts at every grid line', () => {
  const list = [n('a', 0, 1, 60)];
  const right = splitNote(list, 'a', 0.5);
  assert.ok(right);
  assert.deepEqual(list.map((x) => [x.startBeats, x.lengthBeats]), [[0, 0.5], [0.5, 0.5]]);
  assert.equal(splitNote(list, 'a', 0), null, 'no cut at an edge');

  const long = [n('b', 0, 1, 62)];
  assert.equal(splitOnGrid(long, all, 0, 1, cell16, snap16), 3);
  assert.deepEqual(long.map((x) => x.startBeats), [0, 0.25, 0.5, 0.75]);
  assert.ok(long.every((x) => Math.abs(x.lengthBeats - 0.25) < 1e-9));
});

test('glue joins touching same-pitch notes only', () => {
  const list = [n('a', 0, 0.5, 60), n('b', 0.5, 0.5, 60, 40), n('c', 1.5, 0.5, 60), n('d', 0.5, 0.5, 64)];
  assert.equal(glueNotes(list, all), 1);
  const a = list.find((x) => x.id === 'a')!;
  assert.equal(a.lengthBeats, 1);
  assert.equal(a.vel, 100, 'keeps the first note’s velocity');
  assert.ok(list.some((x) => x.id === 'c') && list.some((x) => x.id === 'd'));
  assert.deepEqual([...touchingChain([n('x', 0, 1, 60), n('y', 1, 1, 60), n('z', 3, 1, 60)], 'y')].sort(), ['x', 'y']);
});

test('eraser and hit test', () => {
  const list = [n('a', 0, 1, 60), n('b', 1, 1, 60)];
  assert.equal(noteAt(list, 0.5, 60)?.id, 'a');
  assert.equal(noteAt(list, 0.5, 61), null);
  assert.equal(eraseNotes(list, new Set(['a'])), 1);
  assert.deepEqual(list.map((x) => x.id), ['b']);
});

test('chord painter: in key, named types, inversion, strum and arpeggio', () => {
  const cMaj = { tonic: 0, scale: 'major' };
  // D in C major is a minor triad, written in key.
  assert.deepEqual(chordPaintKeys(62, { chordId: 'key', inversion: 0, chordInKey: true }, cMaj), [62, 65, 69]);
  // A root off the scale snaps to it first.
  assert.deepEqual(chordPaintKeys(61, { chordId: 'maj', inversion: 0, chordInKey: true }, cMaj).length, 3);
  assert.deepEqual(chordPaintKeys(60, { chordId: 'maj7', inversion: 1, chordInKey: false }, null), [64, 67, 71, 72]);

  const block: NoteEvent[] = [];
  paintChord(block, [60, 64, 67], 0, 1, 100, { strum: 0, strumDown: false, arp: 'off' });
  assert.ok(block.every((x) => x.startBeats === 0 && x.lengthBeats === 1));

  const strum: NoteEvent[] = [];
  paintChord(strum, [60, 64, 67], 0, 1, 100, { strum: 0.05, strumDown: true, arp: 'off' });
  assert.deepEqual(strum.map((x) => x.key), [67, 64, 60], 'down strum starts on top');
  assert.deepEqual(strum.map((x) => +x.startBeats.toFixed(2)), [0, 0.05, 0.1]);
  assert.ok(strum.every((x) => Math.abs(x.startBeats + x.lengthBeats - 1) < 1e-9), 'all end together');

  const arp: NoteEvent[] = [];
  paintChord(arp, [60, 64, 67, 71], 0, 1, 100, { strum: 0, strumDown: false, arp: 'up' });
  assert.deepEqual(arp.map((x) => [x.key, x.startBeats]), [[60, 0], [64, 0.25], [67, 0.5], [71, 0.75]]);
});

test('pitch tools: invert and reverse', () => {
  const list = [n('a', 0, 1, 60), n('b', 1, 1, 64), n('c', 2, 2, 67)];
  invertNotes(list, all);
  assert.deepEqual(list.map((x) => x.key), [67, 63, 60]);
  reverseNotes(list, all);
  assert.deepEqual(list.map((x) => x.startBeats), [3, 2, 0]);
});

test('velocity tools: line, curve, ramp, set, randomize, humanize, compress/expand', () => {
  const list = [0, 1, 2, 3, 4].map((b, i) => n(`n${i}`, b, 0.5, 60, 64));
  velocityLine(list, all, { beat: 0, vel: 20 }, { beat: 4, vel: 120 });
  assert.deepEqual(list.map((x) => x.vel), [20, 45, 70, 95, 120]);
  velocityLine(list, all, { beat: 0, vel: 20 }, { beat: 4, vel: 120 }, 'ease-in');
  assert.ok(list[1].vel < 45 && list[3].vel < 95, 'ease-in sits under the line');
  velocityRamp(list, new Set(['n0', 'n4']), 127, 1);
  assert.deepEqual([list[0].vel, list[4].vel], [127, 1]);
  setVelocity(list, all, 80);
  assert.ok(list.every((x) => x.vel === 80));
  randomizeVelocity(list, all, 10, makeRand(3));
  assert.ok(list.every((x) => x.vel >= 70 && x.vel <= 90));
  assert.ok(new Set(list.map((x) => x.vel)).size > 1);
  const spread = [n('a', 0, 1, 60, 40), n('b', 1, 1, 60, 120)];
  scaleVelocity(spread, all, 0.5);
  assert.deepEqual(spread.map((x) => x.vel), [60, 100]);
  scaleVelocity(spread, all, 2);
  assert.deepEqual(spread.map((x) => x.vel), [40, 120]);
  const h = [n('a', 1, 1, 60, 100)];
  humanizeNotes(h, all, { vel: 8, time: 0.02 }, makeRand(9));
  assert.ok(Math.abs(h[0].startBeats - 1) <= 0.02 && Math.abs(h[0].vel - 100) <= 8);
});

test('MEKA lane round-trips through notes, keeping micro timing', () => {
  const lane = { 0: [{ semi: 0, v: 100, len: 2 }, { semi: 4, v: 90, len: 2 }], 5: [{ semi: -3, v: 70, len: 1, micro: 0.25 }] };
  const notes = meloToNotes(lane, 60);
  assert.equal(notes.length, 3);
  assert.deepEqual(notesToMelo(notes, 60, 16), lane);
  // Painted notes off the grid keep their offset; out-of-pattern notes are dropped.
  const extra = [...notes, n('late', 4.1, 0.25, 62), n('out', 5, 0.25, 62)];
  const back = notesToMelo(extra, 60, 16);
  assert.deepEqual(back[16], undefined);
  assert.deepEqual(back[16] ?? back[20], undefined);
  assert.deepEqual(notesToMelo([n('x', 0.1, 0.25, 62)], 60, 16), { 0: [{ semi: 2, v: 100, len: 1, micro: 0.4 }] });
});
