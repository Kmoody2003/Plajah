import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../services/ora/stillness/emotionalEngine';
import { composeHymnal } from '../services/ora/stillness/hymnDirector';
import { HYMNAL, MODES, chordPcs, degreeSemis, harmonize, isDiminished, psalmTone, tintinnabuli, voiceSATB } from '../services/ora/stillness/hymnal';

const session = createSession({ seed: 77, durationSec: 30 * 60, arrival: 2 });
const stateAt = (t: number) => session.at(t);

test('every hymn tune harmonizes with diatonic, non-diminished chords and a forced cadence', () => {
  for (const tune of HYMNAL.filter((t) => t.kind === 'hymn')) {
    for (const ph of tune.phrases) {
      const degs = ph.notes.map(([d]) => d);
      const cad = ph.cadence === 'home' ? 'authentic' : ph.cadence;
      const chords = harmonize(tune.mode, degs, cad);
      assert.equal(chords.length, degs.length);
      chords.forEach((c, i) => {
        if (i < chords.length - 2) {
          assert.ok(!isDiminished(tune.mode, c.degree), `${tune.id}: no diminished chords`);
          const pc = ((degreeSemis(tune.mode, degs[i]) % 12) + 12) % 12;
          assert.ok(chordPcs(tune.mode, c).includes(pc), `${tune.id}: melody note is a chord tone`);
        }
      });
      if (cad === 'plagal') assert.deepEqual(chords.slice(-2).map((c) => c.degree), [4, 1]);
      if (cad === 'authentic') assert.deepEqual(chords.slice(-2).map((c) => c.degree), [5, 1]);
    }
  }
});

test('SATB voicing keeps voices ordered and inner voices moving smoothly', () => {
  const tune = HYMNAL.find((t) => t.id === 'shelter')!;
  const degs = tune.phrases.flatMap((p) => p.notes.map(([d]) => d));
  const chords = harmonize('ionian', degs, 'authentic');
  const v = voiceSATB('ionian', 62, degs, chords);
  let leaps = 0;
  v.forEach((x, i) => {
    assert.ok(x.s > x.a && x.a > x.t && x.t > x.b, 'no crossed voices');
    if (i && Math.abs(x.a - v[i - 1].a) > 5) leaps++;
  });
  assert.ok(leaps <= 2, 'the alto barely leaps');
});

test('psalm tones recite on the tenor and end on the final; tintinnabuli stays in the triad', () => {
  const pt = psalmTone('dorian', () => 0.5);
  assert.equal(pt[pt.length - 1][0], 0);
  assert.ok(pt.filter(([d]) => d === 4).length >= 6);
  const tv = tintinnabuli('ionian', [0, 1, 2, 3, 4]);
  for (const n of tv) assert.ok([0, 4, 7].includes(((n % 12) + 12) % 12));
  assert.ok(Object.keys(MODES).length === 6);
});

test('the director: strings and the pluck only, a tune in every section, no repeats, no holes', () => {
  const s = composeHymnal({ seed: 9, durationSec: session.durationSec, stateAt, maxRigs: 3, turnAt: session.turnAt });
  assert.ok(s.sections.length >= 10, `enough sections (${s.sections.length})`);
  const allowed = new Set(['violin', 'cello', 'strings', 'pluck', 'bass', 'harp']);
  for (const sec of s.sections) {
    assert.ok(['solo', 'arpeggio', 'chorale'].includes(sec.texture), `texture ${sec.texture}`);
    assert.ok(sec.tune, `${sec.texture} at ${sec.at.toFixed(0)} carries a hymn tune`);
    for (const r of sec.rigs) assert.ok(allowed.has(r), `instrument ${r}`);
    assert.ok(sec.rigs.length <= 3, 'within the device budget');
  }
  for (let i = 1; i < s.sections.length; i++) {
    assert.notEqual(s.sections[i].texture, s.sections[i - 1].texture);
    if (s.sections[i - 1].texture === 'chorale') assert.ok(['solo', 'arpeggio'].includes(s.sections[i].texture), 'lighter after a chorale');
    const gap = s.sections[i].at - s.sections[i - 1].end;
    assert.ok(gap < 16, `no long hole between sections (${gap.toFixed(1)} s at ${s.sections[i].at.toFixed(0)})`);
  }
  assert.ok(new Set(s.sections.map((x) => x.texture)).size >= 3, 'all three textures appear');
  for (const e of s.events) assert.ok(allowed.has(e.rig), `no bells, choir or drums (${e.rig})`);
  // Every section has a melody line on the violin or cello (or the quartet's top voice).
  for (const sec of s.sections) {
    const mel = s.events.filter((e) => e.at >= sec.at && e.at < sec.end && (e.rig === 'violin' || e.rig === 'cello' || e.rig === 'strings'));
    assert.ok(mel.length >= 8, `${sec.texture} at ${sec.at.toFixed(0)} has a melody (${mel.length} notes)`);
  }
});

test('sleep never gets chorales; a small device never exceeds two instruments', () => {
  for (const seed of [1, 2, 3]) {
    const s = composeHymnal({ seed, durationSec: session.durationSec, stateAt, intention: 'sleep', maxRigs: 2 });
    for (const sec of s.sections) {
      assert.ok(!['chorale', 'processional', 'organum'].includes(sec.texture));
      assert.ok(sec.rigs.length <= 2);
    }
  }
});

test('an Inflection song steers the mode; deterministic from the seed', () => {
  const a = composeHymnal({ seed: 4, durationSec: 1200, stateAt, song: { mode: 'dorian', energy: 0.8, brightness: 0.5, strength: 0.9 } });
  assert.equal(a.mode, 'dorian');
  assert.equal(a.tonicPc, 0);
  const b = composeHymnal({ seed: 4, durationSec: 1200, stateAt, song: { mode: 'dorian', energy: 0.8, brightness: 0.5, strength: 0.9 } });
  assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
});

test('no shrill highs: every pitched note stays at or under its instrument ceiling (≈G5)', async () => {
  const { CEILING } = await import('../services/ora/stillness/hymnDirector');
  for (const seed of [1, 5, 9, 13, 21]) {
    for (const tonicPc of [0, 5, 7, 11]) {
      const s = composeHymnal({ seed, durationSec: session.durationSec, stateAt, maxRigs: 4, heavy: true, tonicPc, turnAt: session.turnAt });
      for (const e of s.events) {
        if (e.rig === 'drum') continue;
        assert.ok(e.note <= CEILING[e.rig], `${e.rig} note ${e.note} over ${CEILING[e.rig]} (seed ${seed}, key ${tonicPc})`);
        assert.ok(e.note <= 76, 'nothing above E5');
      }
    }
  }
});

test('the band plays under a producer: talkback, answers in persona, and a council verdict', () => {
  let seen = 0;
  for (const seed of [9, 3, 14]) {
    const s = composeHymnal({ seed, durationSec: session.durationSec, stateAt, maxRigs: 3, turnAt: session.turnAt });
    const bandSections = s.sections.filter((x) => (x.texture === 'arpeggio' || ((x.texture === 'chorale' || x.texture === 'processional') && x.rigs.some((r) => r === 'bass' || r === 'drum'))));
    for (const sec of bandSections) {
      const said = s.talk.filter((l) => l.at >= sec.at - 1 && l.at < sec.end);
      assert.ok(said.some((l) => l.kind === 'producer'), `producer briefs the ${sec.texture} at ${sec.at.toFixed(0)}`);
      assert.ok(said.some((l) => l.kind === 'ack' && l.persona), 'a player answers in persona');
      assert.ok(said.some((l) => l.kind === 'council'), 'the composer council gives a verdict');
      seen++;
    }
    // The band's notes stay in the section's mode after the council's repair.
    for (const sec of bandSections) {
      const scale = new Set(MODES[sec.mode].map((x) => (x + s.tonicPc) % 12));
      const notes = s.events.filter((e) => e.at >= sec.at && e.at < sec.end && ['harp', 'piano', 'pluck', 'bass'].includes(e.rig));
      const out = notes.filter((e) => !scale.has(((e.note % 12) + 12) % 12)).length;
      assert.ok(out <= notes.length * 0.05, `${sec.texture}: ${out}/${notes.length} out of ${sec.mode}`);
    }
  }
  assert.ok(seen >= 2, `enough band sections to judge (${seen})`);
});

test('the Music Council mix pass: half-steps toward its advice, the top is cut-only, loudness only comes down', async () => {
  const { planMixMoves } = await import('../services/ora/stillness/hymnalMix');
  const d = {
    intro: '', proposals: [], tensions: [], summary: '', grounded: true, source: 'local' as const,
    plan: [
      { personaId: 'MIX' as const, text: 'Light on air', apply: { kind: 'eq' as const, freq: 10000, gainDb: 3 } },
      { personaId: 'MIX' as const, text: 'Too much low-mids', apply: { kind: 'eq' as const, freq: 320, gainDb: -2 } },
      { personaId: 'MIX' as const, text: 'Light on presence', apply: { kind: 'eq' as const, freq: 3500, gainDb: 4 } },
      { personaId: 'MASTER' as const, text: 'Over target', apply: { kind: 'loudness' as const, trimDb: -3 } },
    ],
  };
  const moves = planMixMoves(d, () => 0, 0);
  assert.ok(!moves.some((m) => (m.freq ?? 0) >= 3500 && (m.gainDb ?? 0) > 0), 'never brightens the top');
  const lm = moves.find((m) => m.freq === 320);
  assert.equal(lm?.gainDb, -1, 'half-way toward the cut');
  const up = planMixMoves({ ...d, plan: [{ personaId: 'MASTER' as const, text: 'push', apply: { kind: 'loudness' as const, trimDb: 4 } }] }, () => 0, 0);
  assert.equal(up.length, 0, 'never pushed louder');
});
