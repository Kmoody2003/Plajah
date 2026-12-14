// Pulse 8.3 — Musical Expression Leap Verification Suite.
//
// Pure TypeScript tests (zero WASM/engine/DOM imports) verifying every upgrade from
// docs/music-research/00..06:
//   1. Jazz rootless A/B, Quartal "So What", Gospel Drop-2 voicings, passing dim7/tritone/Gospel-5
//      chords, 3-part SAT close-harmony choir voicings, and blue-3rd grace flicks.
//   2. Gospel 4-stage Church Breakdown Arc (Talk Music -> passing dim7 -> 3-part SAT -> +1 st lift)
//      + CLAVIS Hammond B3 real CL.ROTARY_FAST & CL.SWELL automation scheduling.
//   3. Vocal-breath critic & `dialogue` call-and-response hook form (zero held clashes).
//   4. Dilla asymmetric pocket, UK/NY Drill snare displacement (Beat 3 -> Beat 4), Gospel Chops /
//      Simmons 80s / Pryda Snare / Djent Poly fills, `drill-332` & `disco-bark` hats, `gated-80s` snare.
//   5. New comp styles (`funk-chuck`, `neo-soul-hammer`, `disco-octave`, `stutter-gate`), new breakdown
//      beds (`trip-hop-noir`, `underwater-40`, `philly-strings`), new influences (`disco`, `city-pop`,
//      `trip-hop`, `drill-trap`), and new dares (`gospelLift`, `djentBreak`).
//   6. All 6 new 2020s EDM styles (`stutter-house`, `hard-techno`, `psytrance`, `neurofunk`, `jungle`,
//      `jersey-club`): grammars, generation, SMF MIDI export, shared-drop multi-device determinism.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CL } from '../services/melos/instruments/clavis/params';
import {
  gospelBlueGrace,
  gospelPassingChord,
  parseDirectProgression,
  parseRomanToken,
  voiceGospelChoirSAT,
  voiceSmoothClubChord,
} from '../services/pulse/harmony';
import { writeHook } from '../services/pulse/composer/hookWriter';
import { composeGrooveBar } from '../services/pulse/composer/grooveEngine';
import { grammarFor } from '../services/pulse/composer/grammars';
import { applyBreakdownBeds } from '../services/pulse/composer/breakdownBeds';
import { applyCompStyles } from '../services/pulse/composer/compStyles';
import { applyDrumIdentity } from '../services/pulse/composer/drumIdentity';
import { INFLUENCES, chooseGuests, influenceDrums } from '../services/pulse/composer/influences';
import { applyDares } from '../services/pulse/composer/dares';
import { SNARE_CHARACTERS, snareCharacterFor } from '../services/pulse/snareDesigns';
import { scheduleInstrumentLanes } from '../services/pulse/instrumentLanes';
import {
  PULSE_STYLES,
  exportPulseTrackMidi,
  generatePulseTrack,
  makeStandalonePlan,
  pulseStyleById,
  type PulseStyleId,
} from '../services/pulse';
import { MIX_ENGINEER_PROFILES } from '../services/melos/council/edmKnowledge';
import type { GenreGrammar } from '../services/pulse/composer/grammar';
import type { PulseAutoPoint, PulseDrumHit, PulseNoteEvent } from '../services/pulse/algorithms';

const pc = (m: number) => ((m % 12) + 12) % 12;

describe('Pulse Expression Leap — Jazz, Quartal & Gospel Harmony', () => {
  it('voices Bill Evans rootless A/B, McCoy Tyner quartal, Gospel Drop-2, and 3-part SAT choir cleanly', () => {
    const dm9 = parseRomanToken('ii9', 0, 3)!; // Dm9 in C
    const c69 = parseRomanToken('I6/9', 0, 3)!; // C6/9 in C
    assert.ok(dm9 && c69);

    const rootA = voiceSmoothClubChord(dm9, 62, undefined, { voices: 4, voicingStyle: 'rootless-A' });
    const rootB = voiceSmoothClubChord(dm9, 62, undefined, { voices: 4, voicingStyle: 'rootless-B' });
    assert.ok(rootA.length >= 3 && rootB.length >= 3);
    // Rootless voicings omit the root (D = 2) so bass owns the fundamental
    assert.ok(!rootA.some((m) => pc(m) === dm9.rootPc), `rootless-A should omit root, got ${rootA}`);
    assert.ok(!rootB.some((m) => pc(m) === dm9.rootPc), `rootless-B should omit root, got ${rootB}`);

    // Quartal "So What" voicing: stacked 4ths (5 semitones) + major 3rd (4 semitones) on top
    const quartal = voiceSmoothClubChord(dm9, 62, undefined, { voices: 5, voicingStyle: 'quartal' });
    assert.equal(quartal.length, 5);
    assert.equal(quartal[1] - quartal[0], 5);
    assert.equal(quartal[2] - quartal[1], 5);
    assert.equal(quartal[3] - quartal[2], 5);
    assert.equal(quartal[4] - quartal[3], 4);

    // Gospel Drop-2 + blue-3rd grace note flick (Eb -> E on C major!)
    const gDrop2 = voiceSmoothClubChord(c69, 62, undefined, { voices: 4, voicingStyle: 'gospel-drop2' });
    assert.ok(gDrop2.length >= 4);
    const blue = gospelBlueGrace(c69, gDrop2);
    assert.ok(blue !== null && pc(blue) === 3, `Expected Eb (pc 3) blue-3rd grace on C6/9, got ${blue}`);

    // Gospel passing dim7 (#iv°7 between F and G!)
    const fMaj = parseRomanToken('IV', 0, 2)!;
    const gDom = parseRomanToken('V', 0, 2)!;
    const passDim = gospelPassingChord(fMaj, gDom, 0);
    assert.equal(passDim.chordId, 'dim7');
    assert.equal(passDim.rootPc, 6); // F#dim7!

    // Tritone sub on descending half-step / fifth (G -> C gives Db9!)
    const tritoneSub = gospelPassingChord(gDom, c69, 0);
    assert.equal(tritoneSub.chordId, 'dom9');
    assert.equal(tritoneSub.rootPc, 1); // Db9!

    // 3-part SAT Gospel close-harmony choir voicing (span <= 10 semitones, upper structure)
    const sat = voiceGospelChoirSAT(dm9, 69);
    assert.equal(sat.length, 3);
    assert.ok(sat[2] - sat[0] <= 10, `SAT close harmony span too wide: ${sat}`);
  });
});

describe('Pulse Expression Leap — Gospel 4-Stage Breakdown & CLAVIS B3 Leslie Automation', () => {
  it('builds 4-stage Gospel arc (Talk -> passing dim7 -> 3-part SAT choir -> +1 st lift) and drives CL.ROTARY_FAST / CL.SWELL', () => {
    const prog = parseDirectProgression('Iadd9 | IVmaj9 | V13sus4 | Iadd9', 0, 3)!;
    const notes: PulseNoteEvent[] = [];
    const hits: PulseDrumHit[] = [];
    const automation: PulseAutoPoint[] = [];
    const plan = makeStandalonePlan({ seed: 2026, styleId: 'piano-house', bars: 80 });
    const track = generatePulseTrack(plan, { review: false });
    assert.ok(track.identity);

    const gospelId = {
      ...track.identity!,
      breakdown: 'gospel' as const,
      keys: { engine: 'clavis' as const, preset: 'b3-gospel-full', credit: 'CLAVIS (Hammond B3 Gospel)', role: 'breakdown' as const, comps: false },
    };

    const res = applyBreakdownBeds({
      identity: gospelId,
      sections: [{ section: 'breakdown', startBar: 32, bars: 16, isUnique: false }],
      notes,
      hits,
      automation,
      chordAt: (bar) => prog.chords[bar % prog.chords.length],
      keyPc: 0,
      minor: false,
      swing: 0.1,
      seed: 2026,
      band: false,
      dialect: 'blues',
    });

    assert.equal(res?.bed, 'gospel');
    // Passing chords on beat 4 in unit 1+ (bars 36..47)
    const passingBeat4 = notes.filter((n) => n.seat === 'keys' && Math.abs((n.beat % 4) - 3) < 0.05 && n.beat >= 36 * 4);
    assert.ok(passingBeat4.length >= 12, 'Expected Gospel passing chords on beat 4 in Units 1..3');
    // 3-part SAT choir notes on pad seat
    const choirPad = notes.filter((n) => n.seat === 'pad');
    assert.ok(choirPad.length >= 48, 'Expected 3-part SAT choir pad across all 16 bars');
    // Gospel Chops linear fill in final bar (bar 47 = beats 188..192)
    const chopsHits = hits.filter((h) => h.beat >= 47 * 4 + 2 && h.beat < 48 * 4);
    assert.ok(chopsHits.length >= 6, 'Expected linear Gospel Chops fill in final bar of breakdown');
    // Drive automation emitted to trigger B3 Leslie Fast in second half!
    const drivePts = automation.filter((a) => a.seat === 'keys' && a.target === 'drive');
    assert.ok(drivePts.some((a) => a.value >= 0.85), 'Expected B3 drive/Leslie climax lane');

    // Verify scheduleInstrumentLanes drives real CL.ROTARY_FAST (0 -> 1) and CL.SWELL on CLAVIS B3!
    const recorded: Array<{ frame: number; entries: Array<[number, number]> }> = [];
    const fakeInst = {
      paramValue: () => 0.5,
      paramsAt: (frame: number, entries: Array<[number, number]>) => recorded.push({ frame, entries }),
    } as unknown as Parameters<typeof scheduleInstrumentLanes>[0]['inst'];

    const b3Track = { ...track, identity: gospelId, automation: [...track.automation, ...automation] };
    scheduleInstrumentLanes({
      inst: fakeInst,
      track: b3Track,
      seatId: 'keys',
      recipe: { engine: 'clavis', preset: 'b3-gospel-full', credit: 'CLAVIS (B3)', level: 0.7 },
      b0: 32 * 4,
      b1: 48 * 4,
      frameAt: (beat) => Math.round(beat * 22050),
    });

    const rotaryFastVals = recorded.flatMap((r) => r.entries.filter(([id]) => id === CL.ROTARY_FAST).map(([, v]) => v));
    const swellVals = recorded.flatMap((r) => r.entries.filter(([id]) => id === CL.SWELL).map(([, v]) => v));
    assert.ok(rotaryFastVals.includes(0) && rotaryFastVals.includes(1), `Expected B3 Leslie Slow (0) -> Fast (1) toggle, got ${rotaryFastVals}`);
    assert.ok(swellVals.length >= 4, `Expected continuous CL.SWELL pedal updates, got ${swellVals.length}`);
  });

  it('generates trip-hop-noir, underwater-40, and philly-strings breakdown beds cleanly', () => {
    const prog = parseDirectProgression('i9 | bVImaj9 | iv9 | bVII9', 5, 3)!;
    const plan = makeStandalonePlan({ seed: 77, styleId: 'deep-house', bars: 80 });
    const track = generatePulseTrack(plan, { review: false });

    for (const bed of ['trip-hop-noir', 'underwater-40', 'philly-strings'] as const) {
      const notes: PulseNoteEvent[] = [];
      const hits: PulseDrumHit[] = [];
      const automation: PulseAutoPoint[] = [];
      applyBreakdownBeds({
        identity: { ...track.identity!, breakdown: bed },
        sections: [{ section: 'breakdown', startBar: 16, bars: 8, isUnique: false }],
        notes,
        hits,
        automation,
        chordAt: (b) => prog.chords[b % prog.chords.length],
        keyPc: 5,
        minor: true,
        swing: 0.12,
        seed: 77,
        band: false,
        dialect: 'cool',
      });
      assert.ok(notes.length >= 20, `${bed} should emit rich musical notes`);
      if (bed === 'underwater-40') {
        assert.ok(automation.some((a) => a.seat === 'harmony' && a.target === 'cutoff' && a.value <= 0.28), 'underwater-40 must submerge harmony cutoff');
      }
      if (bed === 'trip-hop-noir') {
        assert.ok(hits.some((h) => h.drum === 'snare'), 'trip-hop-noir must lay slow dusty break drums');
      }
      if (bed === 'philly-strings') {
        assert.ok(notes.some((n) => n.seat === 'harmony' && n.midi >= 74 && n.len <= 0.3), 'philly-strings must play high unison/octave 16th violin answer runs');
      }
    }
  });
});

describe('Pulse Expression Leap — Vocal-Breath Hook Critic, Pockets, Drill Snare, Fills & Snare 80s', () => {
  it('writes zero-clash breathing hooks across house/melodic/razor/flute families', () => {
    const prog = parseDirectProgression('i9 | bVImaj9 | bIIImaj9 | bVII9', 9, 3)!;
    for (const fam of ['house', 'melodic', 'anthem', 'razor', 'flute'] as const) {
      const hook = writeHook({ family: fam, progression: prog, barsPerChord: 1, keyPc: 9, scaleId: 'minor', seed: 1337 + fam.length });
      assert.equal(hook.critic.clashes, 0, `${fam} hook should have 0 held clashes`);
      assert.ok(hook.critic.strongChordTonePct >= 80, `${fam} strongChordTonePct=${hook.critic.strongChordTonePct}`);
    }
  });

  it('applies Dilla asymmetric pocket, Drill odd-bar snare displacement, and all 4 new fills', () => {
    const drillGrammar: GenreGrammar = {
      styleId: 'test-drill',
      swing: 0.08,
      dillaPocket: true,
      drillSnare: true,
      pocket: {},
      backbeatVoice: 'snare',
      rollVoice: 'snareRoll',
      grooves: [{ id: 'main', lanes: { kick: 'x.........x.....', snare: '........x.......', hatC: '7..5..6.7..5..6.' } }],
      form: [],
    };
    const r = () => 0.5;
    const bar0 = composeGrooveBar({ grammar: drillGrammar, bar: 0, barInPhrase: 0, phraseBars: 8, layers: { kick: 'on', backbeat: 'on', hats: 'on' }, energy: 0.9, rnd: r });
    const bar1 = composeGrooveBar({ grammar: drillGrammar, bar: 1, barInPhrase: 1, phraseBars: 8, layers: { kick: 'on', backbeat: 'on', hats: 'on' }, energy: 0.9, rnd: r });

    const s0 = bar0.hits.find((h) => h.drum === 'snare')!;
    const s1 = bar1.hits.find((h) => h.drum === 'snare')!;
    // Bar 0 snare sits late on Beat 3 (2.0 + Dilla lag ~0.042); Bar 1 snare displaces to Beat 4 (3.0 + Dilla lag ~0.054)!
    assert.ok(s0.beat > 2.03 && s0.beat < 2.08, `Bar 0 Dilla snare expected ~2.042, got ${s0.beat}`);
    assert.ok(s1.beat > 7.04 && s1.beat < 7.10, `Bar 1 Drill+Dilla snare expected ~7.054, got ${s1.beat}`);

    for (const fill of ['gospelChops', 'simmons80s', 'prydaSnare', 'djentPoly'] as const) {
      const f = composeGrooveBar({ grammar: drillGrammar, bar: 7, barInPhrase: 7, phraseBars: 8, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on' }, fill, energy: 1, rnd: r });
      assert.ok(f.hits.length >= 4, `Fill ${fill} should produce drum hits`);
    }

    assert.ok(SNARE_CHARACTERS.includes('gated-80s'));
    const picks = new Set(Array.from({ length: 40 }, (_, i) => snareCharacterFor('anthem', i * 97 + 1)));
    assert.ok(picks.has('gated-80s'), 'gated-80s must be selectable for anthem snare archetype');
  });

  it('exercises new comp styles, hat families, influences, and dares cleanly', () => {
    const plan = makeStandalonePlan({ seed: 909, styleId: 'french-house', bars: 64 });
    const track = generatePulseTrack(plan, { review: false });

    for (const comp of ['funk-chuck', 'neo-soul-hammer', 'disco-octave', 'stutter-gate'] as const) {
      const notes = track.notes.map((n) => ({ ...n }));
      const res = applyCompStyles({
        identity: { ...track.identity!, comp, compDrop2: comp },
        sections: track.sections,
        notes,
        swing: 0.1,
        keysInDrops: true,
      });
      assert.ok(res.changedBars > 0, `Comp style ${comp} should transform harmony bars`);
    }

    for (const hat of ['drill-332', 'disco-bark'] as const) {
      const hits = track.hits.map((h) => ({ ...h }));
      const kicks = [...track.kicks];
      applyDrumIdentity({
        identity: { ...track.identity!, hat, hatB: hat },
        sections: track.sections,
        hits,
        kicks,
        swing: 0.1,
        seed: 909,
        fourFloor: true,
      });
      if (hat === 'disco-bark') assert.ok(hits.some((h) => h.drum === 'hatO'), 'disco-bark must emit offbeat open hats');
      if (hat === 'drill-332') assert.ok(hits.some((h) => h.drum === 'hatC' && (h.semis ?? 0) < 0), 'drill-332 must emit descending-pitch hat rolls');
    }

    for (const inf of ['disco', 'city-pop', 'trip-hop', 'drill-trap'] as const) {
      assert.ok(INFLUENCES[inf]);
      const guests = chooseGuests([inf], 1234, 0.1, 0);
      assert.ok(guests.length >= 1, `Influence ${inf} must cast at least one Session Band guest`);
      const drums = influenceDrums([inf], track.sections, { swing16: 0.1, swing8: 0 }, 1234);
      assert.ok(drums.length > 0, `Influence ${inf} must layer percussion hits`);
    }

    // Dares: gospelLift & djentBreak both mutate the final drop cleanly
    const notesG = track.notes.map((n) => ({ ...n }));
    const hitsG = track.hits.map((h) => ({ ...h }));
    const kicksG = [...track.kicks];
    const fxG = [...track.fx];
    applyDares({ edge: 0.95, dares: [{ id: 'gospelLift', label: 'lift', by: [] }] }, {
      sections: track.sections, hits: hitsG, notes: notesG, kicks: kicksG, fx: fxG, mixEngineer: MIX_ENGINEER_PROFILES[0], seed: 909,
    });
    assert.ok(hitsG.length > track.hits.length, 'gospelLift should add tambourine accents');

    const hitsD = track.hits.map((h) => ({ ...h }));
    const kicksD = [...track.kicks];
    applyDares({ edge: 0.95, dares: [{ id: 'djentBreak', label: 'djent', by: [] }] }, {
      sections: track.sections, hits: hitsD, notes: track.notes.map((n) => ({ ...n })), kicks: kicksD, fx: [...track.fx], mixEngineer: MIX_ENGINEER_PROFILES[0], seed: 909,
    });
    assert.ok(hitsD.some((h) => h.drum === 'crash'), 'djentBreak should lay 4/4 crash anchors over asymmetric kicks');
  });
});

describe('Pulse Expression Leap — Six New 2020s EDM Styles & Grammars', () => {
  const NEW_STYLES: PulseStyleId[] = ['stutter-house', 'hard-techno', 'psytrance', 'neurofunk', 'jungle', 'jersey-club'];

  it('registers all 6 styles with dedicated grammars, clean hooks, valid MIDI export, and shared-drop determinism', () => {
    for (const styleId of NEW_STYLES) {
      assert.ok(PULSE_STYLES.some((s) => s.id === styleId), `Missing style ${styleId} in PULSE_STYLES`);
      assert.ok(grammarFor(styleId), `Missing GenreGrammar for ${styleId}`);
      const style = pulseStyleById(styleId);
      assert.equal(style.id, styleId);

      const plan = makeStandalonePlan({ seed: 4242 + styleId.length, styleId, bars: 80 });
      const devA = generatePulseTrack(plan, { deviceSeed: 101, review: false });
      const devB = generatePulseTrack(plan, { deviceSeed: 202, review: false });

      assert.equal(devA.arrangement, `grammar:${styleId}`);
      assert.ok(devA.notes.length >= 120, `${styleId}: expected >= 120 notes, got ${devA.notes.length}`);
      assert.ok(devA.hits.length >= 160, `${styleId}: expected >= 160 drum hits, got ${devA.hits.length}`);
      assert.ok((devA.hookReport?.clashes ?? 0) <= 1, `${styleId}: held hook clashes=${devA.hookReport?.clashes}`);

      // Shared Drop 1 must be bit-identical across two different devices!
      const drop1A = devA.sections.find((s) => s.section === 'drop')!;
      const drop1B = devB.sections.find((s) => s.section === 'drop')!;
      assert.equal(drop1A.startBar, drop1B.startBar);
      assert.equal(drop1A.bars, drop1B.bars);
      const b0 = drop1A.startBar * 4, b1 = (drop1A.startBar + drop1A.bars) * 4;
      const notesA = devA.notes.filter((n) => n.beat >= b0 && n.beat < b1);
      const notesB = devB.notes.filter((n) => n.beat >= b0 && n.beat < b1);
      assert.deepEqual(notesA, notesB, `${styleId}: Drop 1 notes diverged across devices!`);

      const midi = exportPulseTrackMidi(devA);
      assert.equal(String.fromCharCode(...midi.slice(0, 4)), 'MThd', `${styleId}: invalid SMF MIDI header`);
    }
  });
});
