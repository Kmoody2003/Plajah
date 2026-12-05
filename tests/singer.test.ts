// Plajah Singer (services/singer): lyrics → melody → SoulX score.
//   npx tsx --test tests/singer.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planTune } from '../services/jazz';
import { setLyrics, SMOKY_CONTRALTO } from '../services/singer/lyricSetter';
import { toSoulxSegments } from '../services/singer/soulxScore';
import { chordAt, chordPcs, pc } from '../services/jazz/harmony';

const LYRICS = `
The lamps are low on Mer-cer Street
the rain is keep-ing time
I hum the tune you used to know
and pour a-'noth-er rhyme~
`;

describe('lyric setter', () => {
  const plan = planTune(1, 'cool');
  const notes = setLyrics({ lyrics: LYRICS, chart: plan.chorus, keyPc: plan.keyPc, bpm: plan.bpm, swing: plan.swing, startBar: 4 });

  it('sings every syllable in order, inside the voice', () => {
    assert.ok(notes.length >= 26);
    for (let i = 1; i < notes.length; i++) assert.ok(notes[i].t >= notes[i - 1].t, `note ${i} goes back in time`);
    for (const n of notes) {
      assert.ok(n.midi >= SMOKY_CONTRALTO.range[0] && n.midi <= SMOKY_CONTRALTO.range[1], `${n.word} at ${n.midi}`);
      assert.ok(n.dur > 0.05, `${n.word} too short`);
    }
    assert.ok(notes.filter((n) => n.word === 'Mercer').length >= 2, 'Mercer over two syllables');
    assert.ok(notes.filter((n) => n.word === 'rhyme').length === 3, 'the turn on rhyme~');
  });

  it('lands each line on a chord tone, a line per two bars', () => {
    const barSec = (4 * 60) / plan.bpm;
    for (let line = 0; line < 4; line++) {
      const lineNotes = notes.filter((n) => n.line === line);
      const onsetAt = lineNotes.map((n) => n.onset).lastIndexOf(true);
      // a scoop is a short grace before the landing: judge the note it slides into
      const last = lineNotes[onsetAt].dur < 0.1 && lineNotes[onsetAt + 1] ? lineNotes[onsetAt + 1] : lineNotes[onsetAt];
      const bar = Math.floor(last.t / barSec);
      assert.ok(bar >= 4 + line * 2 && bar < 4 + line * 2 + 2, `line ${line} lands in bar ${bar}`);
      const beat = Math.floor((last.t / barSec - bar) * 4);
      const c = chordAt(plan.chorus[(bar - 4) % plan.chorus.length], beat);
      assert.ok([...chordPcs(c), pc(c.root + 2)].includes(pc(last.midi)), `line ${line} lands off the chord`);
    }
  });

  it('writes segments the model can read', () => {
    const segs = toSoulxSegments(notes);
    for (const s of segs) {
      const d = s.duration.split(' ').map(Number);
      const n = s.text.split(' ').length;
      assert.equal(d.length, n); assert.equal(s.note_pitch.split(' ').length, n); assert.equal(s.note_type.split(' ').length, n);
      const sum = d.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum * 1000 - (s.time[1] - s.time[0])) < 5, `durations ${sum} vs window`);
      assert.ok(s.text.startsWith('<SP>') && s.text.endsWith('<SP>'));
      s.note_type.split(' ').forEach((t, i) => assert.equal(t === '1', s.text.split(' ')[i] === '<SP>'));
    }
  });
});
