import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatsAt, fadeVolume, linesFromAlignment, mouthAt, songPosition, tempoOf, timingFromLines } from '../services/kids/songSync';
import { SONG_TIMINGS } from '../services/kids/songTimings';
import { SONG_TAKES, pickTake } from '../services/kids/songTakes';
import { dance, leadFor, MOVES } from '../services/kids/choreo';

const w = (word: string, start_s: number, end_s: number) => ({ word, start_s, end_s });

test('alignment words become lines, with split words glued', () => {
  const lines = linesFromAlignment([w('Hi', 1, 1.2), w(', po', 1.3, 1.4), w('in', 1.4, 1.5), w('ty', 1.5, 1.6), w(',\nplay', 2, 2.3), w(' do!\n\n', 2.4, 2.8), w('Bye', 3, 3.2)]);
  assert.deepEqual(lines.map((l) => l.map((x) => x[0])), [['Hi', 'pointy'], ['play', 'do!'], ['Bye']]);
  assert.equal(lines[0][1][2], 1.6);
});

test('every saved take is timed in order and inside its length', () => {
  for (const [id, take] of Object.entries(SONG_TIMINGS)) {
    const words = take.lines.flat();
    words.forEach(([, start, end], i) => assert.ok(end >= start && end <= take.seconds && (i === 0 || start >= words[i - 1][1]), `${id} word ${i}`));
  }
});

test('mouths are shut between words and open while singing', () => {
  const take = SONG_TIMINGS['ead408fb-3841-43d9-9e24-ecdca98c471b'];
  assert.equal(mouthAt(take, 1), 'rest');                       // intro
  assert.equal(mouthAt(take, 6.8), 'E');                        // "Red"
  assert.equal(mouthAt(take, 11.5), 'O');                       // "nose"
  assert.equal(mouthAt(take, 19.5), 'rest');                    // outro
  assert.deepEqual(songPosition(take, 9.9), { line: 1, word: 0, singing: true });
});

test('tempo is read from the recording', () => {
  assert.ok(Math.abs(tempoOf(SONG_TIMINGS['ead408fb-3841-43d9-9e24-ecdca98c471b'], 76) - 76) < 1.5);
  const written = timingFromLines([{ words: ['a', 'b'], beats: [1, 1] }, { words: ['c', 'd'], beats: [1, 1] }], 60);
  assert.equal(tempoOf(written, 60), 60);
  assert.equal(beatsAt(written, 2.6, 60), 2);
});

test('only saved takes are picked', () => {
  assert.equal(pickTake('toddler-bye', () => 0.99)?.file, '/kids/songs/toddler-bye.1.mp3');
  assert.equal(pickTake('k2-hello'), null);
  assert.equal(pickTake('toddler-red', () => 0.99)?.file, '/kids/songs/toddler-red.2.mp3');
  assert.equal(Object.keys(SONG_TAKES).length, 31);
  assert.equal(pickTake('visit-t-pretend', () => 0)?.file, '/kids/songs/visit-t-pretend.2.mp3');   // only the chosen take is saved
});

test('dancing moves smoothly, and bedtime stays still', () => {
  for (const who of ['tutto', 'chora', 'reello'] as const) {
    let prev = dance(who, 0);
    for (let b = 0.05; b < MOVES.length * 4 + 4; b += 0.05) {
      const now = dance(who, b);
      for (const k of ['armL', 'armR', 'headTilt'] as const) assert.ok(Math.abs(now[k] - prev[k]) < 0.6, `${who} ${k} jumps at ${b.toFixed(2)}`);
      prev = now;
    }
    const calm = dance(who, 3.5, true);
    assert.equal(calm.hop, 0); assert.equal(calm.blink, 1);
  }
  assert.equal(leadFor(0, 4), 'tutto');
  assert.equal(leadFor(2, 4), null);
});

test('a take stopped early fades out after its last word; others play at full volume', () => {
  const take = SONG_TIMINGS['d6183357-103d-4ecd-bfd7-0f7ff95fed8c'];   // visit-t-bye
  const last = take.lines[take.lines.length - 1].at(-1)![2];
  assert.equal(fadeVolume(take, last + 1.5), 1);
  assert.ok(fadeVolume(take, take.seconds - 0.75) < 0.6);
  assert.equal(fadeVolume(take, take.seconds), 0);
  assert.equal(fadeVolume(SONG_TIMINGS['ead408fb-3841-43d9-9e24-ecdca98c471b'], 25.9), 1);
});
