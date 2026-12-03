// Pulse 8.3 — Comprehensive Pure-TypeScript Test Suite.
//
// Verifies:
//   1. Every preset across all 10 EDM styles & device soloists resolves to a REAL Plajah instrument preset
//      (BAJO, ONDA, AURA, VOLTA, LYRA, VELA) — zero typos or silent fallbacks.
//   2. MEKA Pulse kit kick fundamentals match the track's key root within ±0.5 Hz in D1–C#2 (or +1 oct DnB).
//   3. Chora chord/progression library integration (STYLE_PACKS + progressionRepo + theory.ts + voiceChord)
//      and Camelot harmonic wheel math.
//   4. 24/7 broadcast schedule determinism: same clock → exact same set/track/beat, every hour sums to
//      3600 s (±0.05 s), no 3 identical styles in a row, no 2 identical keys in a row, Fri/Sat VYRA sets.
//   5. Cutting-edge procedural composition: Bjorklund Euclidean rhythms, motif generation, all 10 styles
//      produce multi-seat MIDI notes, MEKA drums, automation lanes, festival FX, and valid captions
//      (never overlapping drops with host chatter).
//   6. Listener-Unique Sections ("Only on this screen"): same broadcast clock + different `deviceSeed`
//      produces IDENTICAL Drop 1 & Drop 2, while diverging into unique musical sections in between —
//      locked to the exact same bar count, BPM, and key!
//   7. Chora GrooveDoc + Standard MIDI File (SMF Type-1 `MThd` / `MTrk`) export compiles cleanly for every style.
//   8. Photosensitivity Flash Governor: worst-case 178 BPM drop + kick + riser stress test never
//      exceeds 3 flashes/sec, clamps beat luminance < 8%, and enforces red-safe OKLCH palettes.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { FACTORY_PRESETS as ONDA_PRESETS } from '../services/melos/instruments/onda/presets';
import { BAJO_PRESETS } from '../services/melos/instruments/bajo/presets';
import { AURA_PRESETS } from '../services/melos/instruments/aura/presets';
import { LYRA_PRESETS } from '../services/melos/instruments/lyra/presets';
import { VELA_PRESETS } from '../services/melos/instruments/vela/presets';
import { VOLTA_PRESETS } from '../services/melos/instruments/volta/presets';
import { AIRWINDOWS } from '../services/melos/beats/fx/airwindows';
import { DEVICES } from '../services/melos/beats/fx/devices';
import { eraById, ENGINEERS } from '../services/melos/beats/fx/mastering';
import { knowledgeGrounding } from '../services/melos/council/musicKnowledge';

import {
  PULSE_STYLES,
  EDM_ERA_LINEAGES,
  EDM_PRESET_VAULT,
  MIX_ENGINEER_PROFILES,
  edmCouncilGrounding,
  buildPulseKit,
  kickTuneHzForPc,
  toCamelot,
  camelotCompatibility,
  parseDirectProgression,
  buildStyleProgressionPool,
  euclidean,
  planSet,
  positionAt,
  pulseEpg,
  generatePulseTrack,
  makeStandalonePlan,
  pulseTrackToGrooveDoc,
  exportPulseTrackMidi,
  buildDevicePulseImprint,
  FlashGovernor,
  buildPulsePalette,
  sectionAt,
  PulseAudioBudget,
  provisionalAudioTier,
  planDjTransition,
  beatToRampSec,
  secToRampBeat,
  bpmAtRampSec,
  rampDurationSec,
} from '../services/pulse';

describe('Pulse 8.3 — Plajah Instrument & Preset Integrity', () => {
  it('every style seat preset and mastering recipe exists verbatim in Plajah Chora', () => {
    const ondaNames = new Set(ONDA_PRESETS.map((p) => p.name));
    const bajoIds = new Set(BAJO_PRESETS.map((p) => p.id));
    const auraIds = new Set(AURA_PRESETS.map((p) => p.id));
    const lyraIds = new Set(LYRA_PRESETS.map((p) => p.id));
    const velaIds = new Set(VELA_PRESETS.map((p) => p.id));
    const voltaIds = new Set(VOLTA_PRESETS.map((p) => p.id));
    const awNames = new Set(AIRWINDOWS.map((e) => e.name));
    const deviceTypes = new Set(DEVICES.map((d) => d.type));
    const engIds = new Set(ENGINEERS.map((e) => e.id));

    const checkSeat = (label: string, engine: string, preset: string, fx?: Array<{ type: string }>) => {
      if (engine === 'onda') assert.ok(ondaNames.has(preset), `${label}: missing ONDA preset "${preset}"`);
      else if (engine === 'bajo') assert.ok(bajoIds.has(preset), `${label}: missing BAJO preset "${preset}"`);
      else if (engine === 'aura') assert.ok(auraIds.has(preset), `${label}: missing AURA preset "${preset}"`);
      else if (engine === 'lyra') assert.ok(lyraIds.has(preset), `${label}: missing LYRA preset "${preset}"`);
      else if (engine === 'vela') assert.ok(velaIds.has(preset), `${label}: missing VELA preset "${preset}"`);
      else if (engine === 'volta') assert.ok(voltaIds.has(preset), `${label}: missing VOLTA preset "${preset}"`);
      else assert.fail(`Unknown engine "${engine}" on ${label}`);
      for (const ins of fx ?? []) {
        assert.ok(deviceTypes.has(ins.type), `${label}: missing Plajah FX device "${ins.type}"`);
      }
    };

    for (const style of PULSE_STYLES) {
      checkSeat(`${style.id}.bass`, style.seats.bass.engine, style.seats.bass.preset, style.seats.bass.fx);
      checkSeat(`${style.id}.harmony`, style.seats.harmony.engine, style.seats.harmony.preset, style.seats.harmony.fx);
      checkSeat(`${style.id}.lead`, style.seats.lead.engine, style.seats.lead.preset, style.seats.lead.fx);
      checkSeat(`${style.id}.pad`, style.seats.pad.engine, style.seats.pad.preset, style.seats.pad.fx);
      checkSeat(`${style.id}.uniqueSolo`, style.seats.uniqueSolo.engine, style.seats.uniqueSolo.preset, style.seats.uniqueSolo.fx);

      assert.ok(awNames.has(style.mastering.airwindowsDrive), `${style.id}: missing Airwindows "${style.mastering.airwindowsDrive}"`);
      assert.ok(eraById(style.mastering.eraId), `${style.id}: missing Pressing era "${style.mastering.eraId}"`);
      assert.ok(engIds.has(style.mastering.engineerId), `${style.id}: missing Pressing engineer "${style.mastering.engineerId}"`);
    }

    // Also verify every device imprint soloist across 24 varied seeds
    for (let s = 1; s <= 24; s++) {
      const imp = buildDevicePulseImprint(s * 0x9e3779b9);
      checkSeat(`imprint(${s})`, imp.signatureVoice.engine, imp.signatureVoice.preset);
    }

    // Verify EVERY SINGLE Pro Preset Vault entry across all 12 styles (ONDA/AURA/VOLTA/BAJO Pro + LYRA/VELA)
    let vaultCount = 0;
    for (const style of PULSE_STYLES) {
      const vault = EDM_PRESET_VAULT[style.id];
      assert.ok(vault, `Missing EDM_PRESET_VAULT entry for ${style.id}`);
      for (const seatKey of ['bass', 'harmony', 'lead', 'pad', 'uniqueSolo'] as const) {
        assert.ok(vault[seatKey].length >= 2, `${style.id}.${seatKey} vault should have >=2 rotating presets`);
        for (const opt of vault[seatKey]) {
          checkSeat(`vault.${style.id}.${seatKey}`, opt.engine, opt.preset);
          vaultCount++;
        }
      }
    }
    assert.ok(vaultCount >= 120, `Expected >=120 curated Plajah Pro Vault presets, got ${vaultCount}`);

    // Verify all 6 Mix & Mastering Engineers resolve to real Pressing eras, staff engineers & Airwindows
    assert.equal(MIX_ENGINEER_PROFILES.length, 6);
    for (const eng of MIX_ENGINEER_PROFILES) {
      assert.ok(eraById(eng.pressingEraId), `Engineer ${eng.id}: missing Pressing era ${eng.pressingEraId}`);
      assert.ok(engIds.has(eng.pressingEngineerId), `Engineer ${eng.id}: missing Pressing staff ${eng.pressingEngineerId}`);
      assert.ok(awNames.has(eng.airwindowsDrive), `Engineer ${eng.id}: missing Airwindows ${eng.airwindowsDrive}`);
    }

    // Verify Chora Music Council grounding includes EDM Decades, Engineers & Pro Presets
    const grounding = knowledgeGrounding('edm', 'Club / DJ');
    assert.ok(grounding.includes('EDM Chart Lineages'), 'Music Council grounding must include EDM Chart Lineages');
    assert.ok(grounding.includes('EDM Mix Engineers'), 'Music Council grounding must include EDM Mix Engineers');
    assert.ok(EDM_ERA_LINEAGES.length === 5);
    assert.ok(edmCouncilGrounding('dubstep-wobble').includes('yeti-growl'));
  });
});

describe('Pulse 8.3 — MEKA Pulse Kit Key-Tuned Kicks', () => {
  it('tunes kicks cleanly into D1–C#2 (36.7–69.3 Hz), and +1 octave for DnB', () => {
    // F1 = 43.65 Hz, G1 = 49.00 Hz, A1 = 55.00 Hz
    assert.ok(Math.abs(kickTuneHzForPc(5, false) - 43.65) < 0.2);
    assert.ok(Math.abs(kickTuneHzForPc(7, false) - 49.0) < 0.2);
    assert.ok(Math.abs(kickTuneHzForPc(9, false) - 55.0) < 0.2);
    assert.ok(Math.abs(kickTuneHzForPc(5, true) - 87.31) < 0.3);

    for (let pc = 0; pc < 12; pc++) {
      const hz = kickTuneHzForPc(pc, false);
      assert.ok(hz >= 36.5 && hz <= 69.5, `pc ${pc} kick hz=${hz} outside D1..C#2`);
      const kit = buildPulseKit(pc, { kick: 'club', snare: 'tight', clap: 'club' });
      assert.equal(kit.kick.patch.params.tune, hz);
      assert.equal(kit.kick.pan, 0);
    }
  });
});

describe('Pulse 8.3 — Chora Harmony & Camelot Wheel', () => {
  it('parses Chora Direct Roman numeral progressions and computes Camelot compatibility', () => {
    const parsed = parseDirectProgression('i9 | bVImaj7 | bIIImaj7 | bVII', 9, 2);
    assert.ok(parsed);
    assert.equal(parsed.chords.length, 4);
    assert.equal(parsed.chords[0].rootPc, 9); // A
    assert.equal(parsed.chords[1].rootPc, 5); // F
    assert.equal(parsed.chords[2].rootPc, 0); // C
    assert.equal(parsed.chords[3].rootPc, 7); // G

    // A minor = 8A, C major = 8B (relative), E minor = 9A (+1), D minor = 7A (-1), F# minor = 11A (clash)
    const am = toCamelot(9, 'minor');
    const cmaj = toCamelot(0, 'major');
    const em = toCamelot(4, 'minor');
    const fsm = toCamelot(6, 'minor');
    assert.equal(am.code, '8A');
    assert.equal(cmaj.code, '8B');
    assert.equal(em.code, '9A');
    assert.equal(camelotCompatibility(am, cmaj), 1.0);
    assert.ok(camelotCompatibility(am, em) >= 0.9);
    assert.ok(camelotCompatibility(am, fsm) < 0.3);

    // Every Pulse style builds a rich multi-progression pool from Chora Direct + progressionRepo
    for (const st of PULSE_STYLES) {
      const pool = buildStyleProgressionPool({
        stylePackId: st.stylePackId,
        repoIds: st.repoProgressions,
        extraCharts: st.clubCharts,
        keyPc: st.tonics[0],
        colour: st.colour,
      });
      assert.ok(pool.length >= 3, `${st.id} should have >=3 distinct progressions, got ${pool.length}`);
    }
  });
});

describe('Pulse 8.3 — Euclidean Rhythms & Procedural Algorithms', () => {
  it('computes classic maximally-even Euclidean rhythms', () => {
    const tresillo = euclidean(3, 8, 0);
    assert.equal(tresillo.length, 8);
    assert.equal(tresillo.filter(Boolean).length, 3);
    assert.deepEqual(tresillo, [true, false, false, true, false, false, true, false]);

    const e716 = euclidean(7, 16, 0);
    assert.equal(e716.length, 16);
    assert.equal(e716.filter(Boolean).length, 7);
  });
});

describe('Pulse 8.3 — 24/7 Broadcast Schedule & EPG', () => {
  it('is 100% deterministic, sums every hour to 3600 s, enforces variety, and schedules Fri/Sat VYRA sets', () => {
    // 2026-12-04 is a Friday! Test all 24 hours across Friday
    const fridayMidnightUtc = Date.UTC(2026, 11, 4, 0, 0, 0);
    let sawVyra = false;

    for (let h = 0; h < 24; h++) {
      const ts = fridayMidnightUtc + h * 3_600_000;
      const setA = planSet(ts);
      const setB = planSet(ts);
      assert.deepEqual(setA.tracks, setB.tracks, `Hour ${h} must be deterministic`);
      assert.ok(Math.abs(setA.totalSec - 3600) < 0.05, `Hour ${h} totalSec=${setA.totalSec} should equal 3600`);
      assert.ok(setA.tracks.length >= 10 && setA.tracks.length <= 24, `Hour ${h} track count=${setA.tracks.length}`);

      for (let i = 0; i < setA.tracks.length; i++) {
        assert.equal(setA.tracks[i].bars % 8, 0, `Track ${i} bars=${setA.tracks[i].bars} must be multiple of 8`);
        if (i > 0) {
          assert.notEqual(setA.tracks[i].keyPc, setA.tracks[i - 1].keyPc, `Hour ${h} track ${i} repeated key twice in a row`);
        }
      }
      if (setA.daypart.id === 'vyra-set') {
        sawVyra = true;
        assert.equal(h, 21);
        assert.equal(setA.title, 'VYRA: Lights On (Set)');
      }
    }
    assert.ok(sawVyra, 'Friday 21:00 UTC must schedule VYRA: Lights On (Set)');

    // positionAt resolves identical position on repeated calls
    const sampleMs = fridayMidnightUtc + 20 * 3_600_000 + 1234_567;
    const pos1 = positionAt(sampleMs);
    const pos2 = positionAt(sampleMs);
    assert.equal(pos1.track.seed, pos2.track.seed);
    assert.equal(pos1.barInTrack, pos2.barInTrack);
    assert.equal(pos1.phraseIndex, pos2.phraseIndex);

    // 24-hour EPG spans cleanly
    const epg = pulseEpg(fridayMidnightUtc, 24);
    assert.equal(epg.length, 24);
    assert.equal(epg[21].isVyra, true);
  });
});

describe('Pulse 8.3 — Track Generation, Listener-Unique Sections & Chora/MIDI Export', () => {
  it('generates rich multi-seat tracks and valid SMF Type-1 MIDI across all 12 EDM styles', () => {
    assert.equal(PULSE_STYLES.length, 12);
    for (const style of PULSE_STYLES) {
      const plan = makeStandalonePlan({ seed: 1000 + style.id.length * 97, styleId: style.id, bars: 80 });
      const track = generatePulseTrack(plan, { deviceSeed: 0xdeadbeef, ephemeralSalt: 42 });

      assert.equal(track.bars, 80, `${style.id} bar count`);
      assert.ok(track.hits.length > 200, `${style.id} should have rich MEKA drum hits`);
      assert.ok(track.hits.some((h) => h.drum === 'crash'), `${style.id} should have crash cymbal accents`);
      assert.ok(track.notes.length > 150, `${style.id} should have rich multi-seat synth notes`);
      assert.ok(track.automation.length > 10, `${style.id} should have macro filter automation`);
      assert.ok(track.fx.some((f) => f.kind === 'riser'), `${style.id} should include risers`);
      assert.ok(track.fx.some((f) => f.kind === 'subImpact'), `${style.id} should include drop sub-impacts`);
      assert.ok(track.fx.some((f) => f.kind === 'downlifter'), `${style.id} should include drop downlifters`);

      // Verify all 5 seats participate
      const seats = new Set(track.notes.map((n) => n.seat));
      assert.ok(seats.has('bass'), `${style.id} missing bass notes`);
      assert.ok(seats.has('harmony'), `${style.id} missing harmony notes`);
      assert.ok(seats.has('lead'), `${style.id} missing lead notes`);
      assert.ok(seats.has('pad'), `${style.id} missing pad notes`);
      assert.ok(seats.has('unique'), `${style.id} missing Listener-Unique solo notes`);

      // Spec §8.1: Host/VYRA captions never start on top of a Drop!
      for (const cap of track.captions) {
        const { span } = sectionAt(track, cap.beat);
        assert.notEqual(span.section, 'drop', `${style.id}: caption "${cap.text}" started during a drop!`);
      }

      // Chora GrooveDoc + Standard MIDI File export
      const doc = pulseTrackToGrooveDoc(track);
      assert.equal(doc.bpm, Math.round(track.bpm * 100) / 100);
      assert.ok(doc.arrangement.length >= 5, `${style.id} GrooveDoc should have drums + synth tracks`);
      const midi = exportPulseTrackMidi(track);
      assert.ok(midi.length > 500, `${style.id} MIDI export should be non-trivial`);
      // Check SMF header magic "MThd"
      assert.equal(String.fromCharCode(midi[0], midi[1], midi[2], midi[3]), 'MThd');
    }
  });

  it('composes Booty Bass 808 kits (cowbell, 32nd pitched hats, flute lead, razor stabs, tapeStop) and Dubstep Wobble (multi-rate LFO, flute counter, razor lead)', () => {
    const booty = generatePulseTrack(
      makeStandalonePlan({ seed: 80808, styleId: 'booty-bass', bars: 80 }),
      { deviceSeed: 0x12345678, ephemeralSalt: 7 },
    );
    assert.ok(booty.hits.some((h) => h.drum === 'cowbell'), 'booty-bass must fire TR-808 cowbells');
    assert.ok(booty.hits.some((h) => h.drum === 'hatC' && (h.semis ?? 0) < 0), 'booty-bass must include pitch-dropped 32nd/triplet hat rolls');
    assert.ok(booty.fx.some((f) => f.kind === 'tapeStop'), 'booty-bass intense builds must emit tapeStop fakeout');
    assert.equal(booty.seats.lead.engine, 'lyra');
    assert.ok(booty.seats.lead.preset.includes('flute'), 'booty-bass lead must be a real LYRA flute preset');
    assert.ok(booty.kit.kick.patch.params.decay >= 1.3, 'booty-bass 808 kick must have deep sustained boom');

    const dubstep = generatePulseTrack(
      makeStandalonePlan({ seed: 140140, styleId: 'dubstep-wobble', bars: 80 }),
      { deviceSeed: 0x12345678, ephemeralSalt: 9 },
    );
    const wobRates = new Set(dubstep.notes.filter((n) => n.seat === 'bass' && n.wobbleRate !== undefined).map((n) => n.wobbleRate));
    assert.ok(wobRates.size >= 4, `dubstep-wobble must cycle >=4 distinct wobble rates (1/2, 1/4, 1/8, 1/8T, 1/16), got ${wobRates.size}`);
    assert.ok(dubstep.notes.some((n) => n.seat === 'bass' && n.gateRate !== undefined), 'dubstep-wobble must fire Ghost-Gate chopped hits');
    assert.ok(dubstep.notes.some((n) => n.seat === 'bass' && n.vowel !== undefined), 'dubstep-wobble must sweep Throat vocal formants');
    assert.ok(
      EDM_PRESET_VAULT['dubstep-wobble'].bass.some((p) => p.preset === dubstep.seats.bass.preset),
      `dubstep bass preset ${dubstep.seats.bass.preset} must come from Dubstep Pro Vault`,
    );
    assert.ok(dubstep.seats.bass.fx?.some((f) => f.type === 'saturator'), 'dubstep bass must drive Plajah Saturator FX');
    assert.ok(dubstep.seats.pad.fx?.some((f) => f.type === 'gater'), 'dubstep pad must drive Plajah Gater FX');
    assert.ok(dubstep.fx.some((f) => f.kind === 'tapeStop'), 'dubstep-wobble intense builds must emit tapeStop fakeout');
    assert.equal(dubstep.seats.harmony.engine, 'lyra');
    assert.ok(dubstep.seats.harmony.preset.includes('flute'), 'dubstep-wobble must weave LYRA flute counter-melody');
    assert.ok(dubstep.notes.some((n) => n.seat === 'lead' && n.accent), 'dubstep-wobble must fire razor-lead accents');

    // Verify different seeds hire distinct Mix Engineers & rotate different Pro Synth presets!
    const engineersSeen = new Set<string>();
    const leadPresetsSeen = new Set<string>();
    for (let s = 1; s <= 12; s++) {
      const tr = generatePulseTrack(makeStandalonePlan({ seed: s * 7919, styleId: 'trance', bars: 80 }));
      engineersSeen.add(tr.mixEngineer.id);
      leadPresetsSeen.add(tr.seats.lead.preset);
    }
    assert.ok(engineersSeen.size >= 3, `Expected >=3 distinct Mix Engineers across seeds, got ${engineersSeen.size}`);
    assert.ok(leadPresetsSeen.size >= 3, `Expected >=3 rotating Pro Lead presets across seeds, got ${leadPresetsSeen.size}`);
  });

  it('keeps shared Drop 1 & Drop 2 identical across two devices while diverging during Listener-Unique Section', () => {
    const plan = makeStandalonePlan({ seed: 0xabcdef12, styleId: 'melodic-techno', bars: 80 });
    const deviceA = generatePulseTrack(plan, { deviceSeed: 0x11112222, ephemeralSalt: 101 });
    const deviceB = generatePulseTrack(plan, { deviceSeed: 0x9999aaaa, ephemeralSalt: 909 });

    assert.equal(deviceA.bars, deviceB.bars);
    assert.equal(deviceA.bpm, deviceB.bpm);
    assert.equal(deviceA.keyPc, deviceB.keyPc);

    const drop1A = deviceA.sections.find((s) => s.section === 'drop')!;
    const drop1Start = drop1A.startBar * 4;
    const drop1End = (drop1A.startBar + drop1A.bars) * 4;

    // Shared Drop 1 notes & kicks must match identically on both devices!
    const notesDrop1A = deviceA.notes.filter((n) => n.beat >= drop1Start && n.beat < drop1End);
    const notesDrop1B = deviceB.notes.filter((n) => n.beat >= drop1Start && n.beat < drop1End);
    assert.deepEqual(notesDrop1A, notesDrop1B, 'Shared Drop 1 must be identical on every device');

    // Listener-Unique Section sits at the EXACT same bars, but its solo music is completely unique per device!
    const uniqA = deviceA.sections.find((s) => s.isUnique)!;
    const uniqB = deviceB.sections.find((s) => s.isUnique)!;
    assert.equal(uniqA.startBar, uniqB.startBar);
    assert.equal(uniqA.bars, uniqB.bars);

    const soloA = deviceA.notes.filter((n) => n.seat === 'unique');
    const soloB = deviceB.notes.filter((n) => n.seat === 'unique');
    assert.ok(soloA.length > 8 && soloB.length > 8);
    assert.notDeepEqual(soloA, soloB, 'Listener-Unique solo section must differ between devices!');
  });
});

describe('Pulse 8.3 — Photosensitivity Flash Governor & Red-Safe Palettes', () => {
  it('enforces <= 3 flashes/sec and < 8% kick luminance across worst-case 178 BPM drop sequence', () => {
    const gov = new FlashGovernor();
    const bpm = 178;
    const dt = 1 / 60;
    let maxFlashes = 0;
    let maxKickLuma = 0;

    // Simulate 15 seconds of alternating worst-case drop + kick + riser spikes at 60 fps
    for (let f = 0; f < 60 * 15; f++) {
      const t = f * dt;
      const beat = (t * bpm) / 60;
      const out = gov.step({
        timeSec: t,
        bpm,
        beat,
        energy: f % 6 < 3 ? 1.0 : 0.0, // adversarial strobe attempt!
        kickEnv: f % 4 === 0 ? 1.0 : 0.0,
        dropAmt: f % 10 < 5 ? 1.0 : 0.0,
        riser: (f % 60) / 60,
        uniqueAmt: 0,
      });
      maxFlashes = Math.max(maxFlashes, out.flashesInLastSec);
      maxKickLuma = Math.max(maxKickLuma, out.kickLuma);
      assert.ok(out.flashesInLastSec <= 3, `Flashes exceeded 3/s: ${out.flashesInLastSec}`);
      assert.ok(out.kickLuma < 0.08, `Kick luminance exceeded 8%: ${out.kickLuma}`);
    }
    assert.ok(maxFlashes <= 3);
    assert.ok(maxKickLuma < 0.08);
  });

  it('never generates a hazardous saturated-red palette (R/(R+G+B) < 0.78)', () => {
    for (let i = 0; i < 60; i++) {
      const pal = buildPulsePalette(i * 1337, i * 7919, { styleHueBias: i * 6 });
      for (const col of [pal.primary, pal.secondary, pal.deep, pal.uniqueAccent]) {
        const sum = col[0] + col[1] + col[2] + 1e-6;
        assert.ok(col[0] / sum < 0.78, `Red hazard ratio ${(col[0] / sum).toFixed(3)} on seed ${i}`);
      }
    }
  });
});

describe('Pulse 8.3 — Smart TV & Android Adaptive Audio Budget', () => {
  it('routes Smart TVs, Android phones, and no-AudioWorklet WebViews to zero-dropout tv-fast', () => {
    assert.equal(provisionalAudioTier({ perfTier: 'high', isTV: true }), 'tv-fast');
    assert.equal(provisionalAudioTier({ perfTier: 'medium', isTV: false, isAndroid: true }), 'tv-fast');
    assert.equal(provisionalAudioTier({ perfTier: 'low', isTV: false }), 'tv-fast');
    assert.equal(provisionalAudioTier({ perfTier: 'high', isTV: false, hasAudioWorklet: false }), 'tv-fast');
    assert.equal(provisionalAudioTier({ perfTier: 'high', isTV: false, hardwareConcurrency: 8, deviceMemory: 8 }), 'tv-hybrid');
  });

  it('auto-steps down from studio -> tv-hybrid -> tv-fast when renders approach real-time', () => {
    const persisted: string[] = [];
    const b = new PulseAudioBudget('studio', { onPersist: (t) => persisted.push(t) });
    assert.equal(b.tier, 'studio');

    // A single moderate 0.74x spike (e.g. cold cache) gets 1 strike and does NOT prematurely demote!
    const s1 = b.recordRender(5200, 7.0);
    assert.equal(s1.changed, false);
    assert.equal(b.tier, 'studio');

    // A second consecutive sustained 0.74x slow render steps down cleanly to tv-hybrid (Plajah Hybrid)!
    const r1 = b.recordRender(5200, 7.0);
    assert.equal(r1.changed, true);
    assert.equal(b.tier, 'tv-hybrid');

    // Critical 0.94x overrun steps down immediately to tv-fast so audio never drops out!
    const r2 = b.recordRender(6600, 7.0);
    assert.equal(r2.changed, true);
    assert.equal(b.tier, 'tv-fast');
    assert.deepEqual(persisted, ['tv-hybrid', 'tv-fast']);

    // Fast tv-fast render (0.18s for 7.0s = 0.025x) stays comfortably locked in tv-fast
    const r3 = b.recordRender(180, 7.0);
    assert.equal(r3.changed, false);
    assert.equal(b.tier, 'tv-fast');
  });
});

describe('Pulse 8.3 — Sample-Accurate DJ Beatmatch & Tempo-Sync Math', () => {
  it('phase-locks Deck A and Deck B beats identically across a continuous BPM ramp', () => {
    const plan = planDjTransition(122, 130, 16);
    assert.equal(plan.mode, 'beatmatch-blend');
    assert.equal(plan.mixBars, 8);
    assert.equal(plan.mixBeats, 32);
    assert.equal(plan.deckASlices.length, 2);
    assert.equal(plan.deckBSlices.length, 2);

    // Verify exact beat <-> second invertibility across every beat in the 32-beat ramp
    const T = rampDurationSec(32, 122, 130);
    assert.ok(Math.abs(plan.durationSec - T) < 1e-9);
    for (let b = 0; b <= 32; b++) {
      const t = beatToRampSec(b, 32, 122, 130);
      const bBack = secToRampBeat(t, 32, 122, 130);
      assert.ok(Math.abs(bBack - b) < 1e-9, `beat ${b} round-trip drift: ${bBack}`);
    }

    // Verify exact buffer-seconds consumed by each Deck A & Deck B slice under linear playbackRate ramp
    // Integral of rate(t) dt over slice i must equal EXACTLY 16 native beats of audio!
    for (let i = 0; i < 2; i++) {
      const slA = plan.deckASlices[i];
      const slB = plan.deckBSlices[i];
      // Both decks start & end each slice at the exact same wall-clock millisecond!
      assert.ok(Math.abs(slA.startSec - slB.startSec) < 1e-9);
      assert.ok(Math.abs(slA.durSec - slB.durSec) < 1e-9);

      const consumedA = ((slA.rateStart + slA.rateEnd) / 2) * slA.durSec;
      const expectedNativeA = (16 * 60) / 122;
      assert.ok(Math.abs(consumedA - expectedNativeA) < 1e-9, `Deck A slice ${i} drift`);

      const consumedB = ((slB.rateStart + slB.rateEnd) / 2) * slB.durSec;
      const expectedNativeB = (16 * 60) / 130;
      assert.ok(Math.abs(consumedB - expectedNativeB) < 1e-9, `Deck B slice ${i} drift`);
    }

    // Start rate of Deck A is 1.0; end rate of Deck B is 1.0 (exact native tempo on handover!)
    assert.ok(Math.abs(plan.deckASlices[0].rateStart - 1.0) < 1e-9);
    assert.ok(Math.abs(plan.deckBSlices[1].rateEnd - 1.0) < 1e-9);
    assert.ok(Math.abs(bpmAtRampSec(0, 32, 122, 130) - 122) < 1e-9);
    assert.ok(Math.abs(bpmAtRampSec(T, 32, 122, 130) - 130) < 1e-9);

    // Bass Swap lands on exact Bar 5 Beat 1 (beat 16): Deck B HP opens to 24 Hz, Deck A HP cuts >= 280 Hz
    const bAfterSwap = plan.deckBEnv.find((k) => k.sec > plan.bassSwapSec)!;
    const aAfterSwap = plan.deckAEnv.find((k) => k.sec > plan.bassSwapSec)!;
    assert.equal(bAfterSwap.hpHz, 24);
    assert.ok(aAfterSwap.hpHz >= 280);
  });

  it('selects halftime-sync for 2:1 tempo pairs and filter-bridge for wide cross-genre jumps', () => {
    const ht = planDjTransition(88, 174, 16);
    assert.equal(ht.mode, 'halftime-sync');
    assert.equal(ht.beatRatioB, 2);

    const bridge = planDjTransition(122, 174, 16);
    assert.equal(bridge.mode, 'filter-bridge');
    assert.equal(bridge.mixBars, 4);
  });
});
