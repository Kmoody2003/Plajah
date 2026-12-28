// The show engine (rust/plajah-show) must put every beat where Chora does. Both sides check these numbers:
// here against tempoMap.ts, and in rust/plajah-show/src/time.rs against the Rust copy of the same maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MeterMap, TempoMap } from '../services/melos/beats/tempoMap';

const ref = JSON.parse(readFileSync(new URL('../rust/plajah-show/tests/chora-time.json', import.meta.url), 'utf8'));

test('the show engine reference is still what Chora computes', () => {
  const t = TempoMap.fromDoc(ref.song), m = MeterMap.fromDoc(ref.song);
  for (const [beat, sec, bpm] of ref.beats) {
    assert.ok(Math.abs(t.beatToSec(beat) - sec) < 1e-9, `beat ${beat}`);
    assert.ok(Math.abs(t.bpmAt(beat) - bpm) < 1e-9, `tempo at ${beat}`);
  }
  ref.bars.forEach((beat: number, bar: number) => assert.equal(m.barToBeat(bar), beat));
});
