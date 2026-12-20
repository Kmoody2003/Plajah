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
import { CLAVIS_PRESETS } from '../services/melos/instruments/clavis/presets';
import { ELEKTRA_PRESETS } from '../services/melos/instruments/elektra/presets';
import { GRAVIS_PRESETS } from '../services/melos/instruments/gravis/presets';
import { KLASMA_PRESETS } from '../services/melos/instruments/klasma/presets';
import { FULGUR_PRESETS } from '../services/melos/instruments/fulgur/presets';
import { TONOS_PRESETS } from '../services/melos/instruments/tonos/presets';
import { ARCO_PRESETS, CORNU_PRESETS, AULOS_PRESETS } from '../services/melos/instruments/orchestra/presets';
import { starterEnsemble } from '../services/melos/instruments/modular/ensembles';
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
  canBufferStudio,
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
    const clavisIds = new Set(CLAVIS_PRESETS.map((p) => p.id));
    const elektraIds = new Set(ELEKTRA_PRESETS.map((p) => p.id));
    const gravisIds = new Set(GRAVIS_PRESETS.map((p) => p.id));
    const klasmaIds = new Set(KLASMA_PRESETS.map((p) => p.id));
    const fulgurIds = new Set(FULGUR_PRESETS.map((p) => p.id));
    const tonosIds = new Set(TONOS_PRESETS.map((p) => p.id));
    const arcoIds = new Set(ARCO_PRESETS.map((p) => p.id));
    const cornuIds = new Set(CORNU_PRESETS.map((p) => p.id));
    const aulosIds = new Set(AULOS_PRESETS.map((p) => p.id));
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
      else if (engine === 'clavis') assert.ok(clavisIds.has(preset), `${label}: missing CLAVIS preset "${preset}"`);
      else if (engine === 'elektra') assert.ok(elektraIds.has(preset), `${label}: missing ELEKTRA preset "${preset}"`);
      else if (engine === 'gravis') assert.ok(gravisIds.has(preset), `${label}: missing GRAVIS preset "${preset}"`);
      else if (engine === 'klasma') assert.ok(klasmaIds.has(preset), `${label}: missing KLASMA preset "${preset}"`);
      else if (engine === 'fulgur') assert.ok(fulgurIds.has(preset), `${label}: missing FULGUR preset "${preset}"`);
      else if (engine === 'tonos') assert.ok(tonosIds.has(preset), `${label}: missing TONOS preset "${preset}"`);
      else if (engine === 'arco') assert.ok(arcoIds.has(preset), `${label}: missing ARCO preset "${preset}"`);
      else if (engine === 'cornu') assert.ok(cornuIds.has(preset), `${label}: missing CORNU preset "${preset}"`);
      else if (engine === 'aulos') assert.ok(aulosIds.has(preset), `${label}: missing AULOS preset "${preset}"`);
      else if (engine === 'modular') assert.ok(starterEnsemble(preset), `${label}: missing MODULAR ensemble "${preset}"`);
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

    // Verify all 7 Mix & Mastering Engineers resolve to real Pressing eras, staff engineers & Airwindows
    assert.equal(MIX_ENGINEER_PROFILES.length, 7);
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
        // Records (real songs, spec §8) have their own length and no generated key.
        if (setA.tracks[i].record || setA.tracks[i - 1]?.record) continue;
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
  it('generates rich multi-seat tracks and valid SMF Type-1 MIDI across every Pulse style (EDM, global house and the wider palette)', () => {
    assert.equal(PULSE_STYLES.length, 46);
    for (const style of PULSE_STYLES) {
      const plan = makeStandalonePlan({ seed: 1000 + style.id.length * 97, styleId: style.id, bars: 80 });
      const track = generatePulseTrack(plan, { deviceSeed: 0xdeadbeef, ephemeralSalt: 42 });

      assert.equal(track.bars, 80, `${style.id} bar count`);
      assert.ok(track.hits.length > 200, `${style.id} should have rich MEKA drum hits`);
      assert.ok(track.hits.some((h) => h.drum === 'crash'), `${style.id} should have crash cymbal accents`);
      assert.ok(track.notes.length > 150, `${style.id} should have rich multi-seat synth notes`);
      assert.ok(track.automation.length > 10, `${style.id} should have macro filter automation`);
      if (style.mix === 'band') {
        // A played band record (jazz, soul, rock, funk, boom-bap) carries no club ear candy.
        assert.ok(!track.fx.some((f) => f.kind === 'riser' || f.kind === 'subImpact' || f.kind === 'downlifter' || f.kind === 'reverseCrash'), `${style.id} (band mix) should have no club FX`);
      } else {
        assert.ok(track.fx.some((f) => f.kind === 'riser'), `${style.id} should include risers`);
        assert.ok(track.fx.some((f) => f.kind === 'subImpact'), `${style.id} should include drop sub-impacts`);
        assert.ok(track.fx.some((f) => f.kind === 'downlifter'), `${style.id} should include drop downlifters`);
      }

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
    assert.ok(['aulos', 'lyra'].includes(booty.seats.lead.engine), `booty-bass lead must be AULOS or LYRA flute, got ${booty.seats.lead.engine}`);
    assert.ok(booty.seats.lead.preset.includes('flute'), 'booty-bass lead must be a real physical flute preset');
    assert.ok(booty.kit.kick.patch.params.decay >= 1.3, 'booty-bass 808 kick must have deep sustained boom');

    const dubstep = generatePulseTrack(
      makeStandalonePlan({ seed: 140140, styleId: 'dubstep-wobble', bars: 80 }),
      { deviceSeed: 0x12345678, ephemeralSalt: 9 },
    );
    const wobRates = new Set(dubstep.notes.filter((n) => n.seat === 'bass' && n.wobbleRate !== undefined).map((n) => n.wobbleRate));
    assert.ok(wobRates.size >= 4, `dubstep-wobble must cycle >=4 distinct wobble rates (1/2, 1/4, 1/8, 1/8T, 1/16), got ${wobRates.size}`);
    assert.ok(dubstep.notes.some((n) => n.seat === 'bass' && n.gateRate !== undefined), 'dubstep-wobble must fire Ghost-Gate chopped hits');
    assert.ok(dubstep.notes.some((n) => n.seat === 'bass' && n.vowel !== undefined), 'dubstep-wobble must sweep Throat vocal formants');
    // With KLASMA in the build the channel bass plays KLASMA, and the vault seat stays as its fallback.
    const vaultBass = dubstep.seats.bass.engine === 'klasma' ? dubstep.seats.bass.fallback! : dubstep.seats.bass;
    assert.ok(vaultBass, 'a KLASMA bass seat keeps the vault seat as its fallback');
    assert.ok(
      EDM_PRESET_VAULT['dubstep-wobble'].bass.some((p) => p.preset === vaultBass.preset),
      `dubstep bass preset ${vaultBass.preset} must come from Dubstep Pro Vault`,
    );
    assert.ok(vaultBass.fx?.some((f) => f.type === 'saturator'), 'dubstep bass must drive Plajah Saturator FX');
    assert.ok(dubstep.seats.pad.fx?.some((f) => f.type === 'gater'), 'dubstep pad must drive Plajah Gater FX');
    assert.ok(dubstep.fx.some((f) => f.kind === 'tapeStop'), 'dubstep-wobble intense builds must emit tapeStop fakeout');
    assert.ok(['aulos', 'lyra'].includes(dubstep.seats.harmony.engine), `dubstep-wobble harmony must be AULOS or LYRA flute, got ${dubstep.seats.harmony.engine}`);
    assert.ok(dubstep.seats.harmony.preset.includes('flute'), 'dubstep-wobble must weave physical flute counter-melody');
    assert.ok(dubstep.notes.some((n) => n.seat === 'lead' && n.accent), 'dubstep-wobble must fire razor-lead accents');
    assert.ok(dubstep.notes.some((n) => n.seat === 'bass' && n.croak), 'dubstep-wobble must articulate FM frog croaks');
    assert.ok(dubstep.fx.some((f) => f.kind === 'reverseCroak'), 'dubstep-wobble must emit reverseCroak suction FX');
    assert.ok(dubstep.fx.some((f) => f.kind === 'sparseMarimba'), 'dubstep-wobble must emit sparseMarimba ear candy');

    // Verify all 5 new club genres (Riddim, UK Grime, Glitchcore, Festival Trap, Hardstyle) + House/Techno purity!
    const riddim = generatePulseTrack(makeStandalonePlan({ seed: 145145, styleId: 'riddim', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 11 });
    assert.ok(riddim.notes.some((n) => n.seat === 'bass' && n.croak), 'riddim must fire FM frog croak chops');
    assert.ok(riddim.fx.some((f) => f.kind === 'stutterFade'), 'riddim must emit stutterFade FX');

    const grime = generatePulseTrack(makeStandalonePlan({ seed: 140001, styleId: 'uk-grime', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 12 });
    assert.ok(grime.hits.some((h) => h.drum === 'rim'), 'uk-grime must fire East London Eskibeat wooden rims');
    assert.ok(grime.notes.some((n) => n.seat === 'bass' && n.pitchBend !== undefined), 'uk-grime must emit elastic 808 slides');

    const glitch = generatePulseTrack(makeStandalonePlan({ seed: 154154, styleId: 'glitchcore', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 13 });
    assert.ok(glitch.hits.some((h) => h.drum === 'ghostSnare'), 'glitchcore must fire chopped breakbeat ghost snares');

    const trap = generatePulseTrack(makeStandalonePlan({ seed: 148148, styleId: 'trap-festival', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 14 });
    assert.ok(trap.fx.some((f) => f.kind === 'tapeStop'), 'trap-festival must fire pre-drop tapeStop fakeout');

    const hardstyle = generatePulseTrack(makeStandalonePlan({ seed: 150150, styleId: 'hardstyle', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 15 });
    assert.equal(hardstyle.style.kit.kick, 'hardstyle-tok', 'hardstyle must use hardstyle-tok kick archetype');
    assert.ok(hardstyle.hits.some((h) => h.drum === 'kick' && (h.semis ?? 0) !== 0), 'hardstyle must pitch Tok-Kicks across drop chords');

    const deepHouse = generatePulseTrack(makeStandalonePlan({ seed: 122122, styleId: 'deep-house', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 16 });
    assert.ok(!deepHouse.notes.some((n) => n.croak), 'deep-house must stay pure House (zero dubstep frog croaks)');
    assert.ok(!deepHouse.fx.some((f) => f.kind === 'sparseMarimba'), 'deep-house must have zero synthetic marimba bleeps');
    assert.ok(!deepHouse.fx.some((f) => f.kind === 'stutterFade'), 'deep-house must have zero aggressive stutter chops');
    const melodicTech = generatePulseTrack(makeStandalonePlan({ seed: 128128, styleId: 'melodic-techno', bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 17 });
    assert.ok(!melodicTech.notes.some((n) => n.croak), 'melodic-techno must stay pure Techno (zero dubstep frog croaks)');

    // Verify all 9 Global House traditions (Afro, French, Piano, Latin, Brazilian Bass, Organic, Chicago Acid, Tokyo Deep, SA 3-Step)!
    const globalHouseIds = [
      'afro-house', 'french-house', 'piano-house', 'latin-house',
      'brazilian-bass', 'organic-house', 'chicago-acid', 'tokyo-deep', 'sa-3step',
    ] as const;
    for (let i = 0; i < globalHouseIds.length; i++) {
      const gid = globalHouseIds[i];
      const tr = generatePulseTrack(makeStandalonePlan({ seed: 120000 + i * 331, styleId: gid, bars: 80 }), { deviceSeed: 0x12345678, ephemeralSalt: 20 + i });
      assert.ok(!tr.notes.some((n) => n.croak), `${gid} must stay pure Global House (zero dubstep frog croaks)`);
      assert.ok(!tr.fx.some((f) => f.kind === 'sparseMarimba'), `${gid} must have zero synthetic marimba bleeps`);
      if (gid === 'latin-house') {
        assert.ok(tr.hits.some((h) => h.drum === 'rim'), 'latin-house must fire 3-2 clave rims');
        assert.ok(tr.hits.some((h) => h.drum === 'tom'), 'latin-house must fire rolling conga toms');
      }
      if (gid === 'sa-3step') {
        // Verify authentic South African 3-step dotted-eighth offbeat kicks (beat fractional part near 0.75 or 0.5)!
        assert.ok(tr.kicks.some((k) => Math.abs((k % 1) - 0.75) < 0.08), 'sa-3step must fire dotted-eighth 3-step kicks');
      }
      if (gid === 'french-house') {
        assert.ok(tr.fx.some((f) => f.kind === 'flangerSweep'), 'french-house must emit Paris filter/flanger sweeps');
      }
    }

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
    assert.equal(provisionalAudioTier({ perfTier: 'medium', isTV: false }), 'tv-hybrid');
  });

  it('pre-buffers Studio songs only on capable computers', () => {
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: false, hardwareConcurrency: 22, deviceMemory: 16 }), true);
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: true, hardwareConcurrency: 22, deviceMemory: 16 }), false);
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: false, isAndroid: true, hardwareConcurrency: 8 }), false);
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: false, hardwareConcurrency: 22, deviceMemory: 4 }), false);
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: false, hardwareConcurrency: 6, deviceMemory: 16 }), false);
    assert.equal(canBufferStudio({ perfTier: 'medium', isTV: false, hardwareConcurrency: 22 }), false);
    assert.equal(canBufferStudio({ perfTier: 'high', isTV: false, hasAudioWorklet: false }), false);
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

  it('climbs back toward where Auto started once renders have headroom', () => {
    const b = new PulseAudioBudget('studio');
    b.recordRender(6600, 7.0);
    assert.equal(b.tier, 'tv-hybrid');
    for (let i = 0; i < 3; i++) b.recordRender(700, 7.0);
    assert.equal(b.tier, 'tv-hybrid', 'not on the first clean phrases');
    b.recordRender(700, 7.0);
    assert.equal(b.tier, 'studio', 'back up after four clean phrases, not ten');
    for (let i = 0; i < 20; i++) b.recordRender(700, 7.0);
    assert.equal(b.tier, 'studio', 'never above the starting tier');
  });

  it('waits twice as long after each failed climb, so a slow tier stops bouncing back on air', () => {
    const b = new PulseAudioBudget('tv-hybrid');
    b.recordRender(7000, 7.0);
    assert.equal(b.tier, 'tv-fast');
    for (let i = 0; i < 4; i++) b.recordRender(700, 7.0);
    assert.equal(b.tier, 'tv-hybrid', 'first climb after four clean phrases');
    b.recordRender(14000, 7.0);
    assert.equal(b.tier, 'tv-fast', 'the climb failed');
    for (let i = 0; i < 7; i++) b.recordRender(700, 7.0);
    assert.equal(b.tier, 'tv-fast', 'not after four this time');
    b.recordRender(700, 7.0);
    assert.equal(b.tier, 'tv-hybrid', 'after eight');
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

describe('Pulse 8.3 — Composer: chord-aware hooks, genre grammars & arrangement', () => {
  const GRAMMAR_STYLES = ['deep-house', 'melodic-techno', 'trance', 'dubstep-wobble'] as const;
  const pc = (m: number) => ((m % 12) + 12) % 12;

  it('fits every grammar to the planned bar count, with contiguous sections', () => {
    for (const styleId of GRAMMAR_STYLES) {
      for (const bars of [64, 80, 96, 128]) {
        const t = generatePulseTrack(makeStandalonePlan({ seed: 4242, styleId, bars }));
        assert.equal(t.arrangement, `grammar:${styleId}`);
        assert.equal(t.bars, bars, `${styleId} @ ${bars} bars`);
        let cursor = 0;
        for (const s of t.sections) {
          assert.equal(s.startBar, cursor, `${styleId}: section ${s.label} starts at ${s.startBar}, expected ${cursor}`);
          cursor += s.bars;
        }
        assert.equal(cursor, bars);
      }
    }
  });

  it('keeps held hook notes off the chord (no semitone/tritone against the bass, 3rd or 5th)', () => {
    for (const styleId of GRAMMAR_STYLES) {
      for (let s = 1; s <= 6; s++) {
        const t = generatePulseTrack(makeStandalonePlan({ seed: s * 104729, styleId }));
        assert.ok(t.hookReport, `${styleId}: written hook expected`);
        assert.equal(t.hookReport!.clashes, 0, `${styleId} seed ${s}: critic chose a clashing hook`);
        for (const n of t.notes.filter((x) => x.seat === 'lead' && x.len >= 0.5)) {
          const bass = t.notes.filter((b) => b.seat === 'bass' && b.beat <= n.beat + 0.02 && b.beat + b.len > n.beat + 0.02);
          for (const b of bass) {
            const d = Math.min(Math.abs(pc(n.midi) - pc(b.midi)), 12 - Math.abs(pc(n.midi) - pc(b.midi)));
            assert.ok(d !== 1, `${styleId} seed ${s}: lead ${n.midi} a semitone off bass ${b.midi} at beat ${n.beat}`);
          }
        }
      }
    }
  });

  it('writes a different hook for every seed', () => {
    for (const styleId of GRAMMAR_STYLES) {
      const prints = new Set<string>();
      for (let s = 1; s <= 10; s++) {
        // The hook writer itself (the listening room may later rewrite a hook on a derived seed).
        prints.add(generatePulseTrack(makeStandalonePlan({ seed: s * 7919, styleId }), { review: false }).hookReport!.fingerprint);
      }
      assert.equal(prints.size, 10, `${styleId}: ${prints.size}/10 distinct hooks`);
    }
  });

  it('arranges by phrase: no kick in breakdowns, a gap before each drop, a crash on each drop', () => {
    for (const styleId of GRAMMAR_STYLES) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 777, styleId, bars: 80 }));
      for (const s of t.sections) {
        const b0 = s.startBar * 4;
        const b1 = (s.startBar + s.bars) * 4;
        // The half-time and percussion-break breakdowns (composer/breakdownBeds.ts) play a kick on purpose.
        if (s.section === 'breakdown' && !['halftime', 'perc-break'].includes(t.identity?.bed ?? '')) {
          assert.equal(t.hits.filter((h) => h.drum === 'kick' && h.beat >= b0 && h.beat < b1).length, 0, `${styleId}: kick in breakdown`);
        }
        if (s.section === 'build') {
          const gap = t.hits.filter((h) => h.beat >= b1 - 0.5 && h.beat < b1);
          assert.equal(gap.length, 0, `${styleId}: ${s.label} should breathe for the last half beat`);
        }
        if (s.section === 'drop') {
          assert.ok(t.hits.some((h) => h.drum === 'crash' && Math.abs(h.beat - b0) < 0.05), `${styleId}: crash on ${s.label}`);
          assert.ok(t.notes.some((n) => n.seat === 'lead' && n.beat >= b0 && n.beat < b1), `${styleId}: hook in ${s.label}`);
        }
      }
    }
  });

  it('keeps the groove identity as a loop: kick, backbeat and percussion repeat the template (hats breathe, see hat life)', () => {
    for (const styleId of GRAMMAR_STYLES) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 31337, styleId, bars: 80 }), { council: 'off' });
      const drop = t.sections.find((s) => s.section === 'drop')!;
      const shapes = new Set<string>();
      for (let bar = drop.startBar + 1; bar < drop.startBar + 7; bar++) {
        const shape = t.hits
          .filter((h) => h.beat >= bar * 4 - 0.05 && h.beat < bar * 4 + 3.95 && h.drum !== 'crash' && !['hatC', 'hatO', 'shaker'].includes(h.drum))
          .map((h) => `${h.drum}@${Math.round((h.beat - bar * 4) * 4)}`)
          .sort()
          .join(',');
        shapes.add(shape);
      }
      // 1- or 2-bar templates → at most 2 distinct bar shapes inside a phrase (before its fill bar).
      assert.ok(shapes.size <= 2, `${styleId}: ${shapes.size} different drum bars inside one drop phrase`);
    }
  });

  it('keeps the legacy composer available for A/B (same seed, same key and tempo)', () => {
    const plan = makeStandalonePlan({ seed: 99, styleId: 'deep-house' });
    const a = generatePulseTrack(plan, { composer: 'legacy' });
    const b = generatePulseTrack(plan);
    assert.equal(a.arrangement, 'legacy');
    assert.equal(a.hookReport, null);
    assert.equal(a.bpm, b.bpm);
    assert.equal(a.keyPc, b.keyPc);
  });
});

describe('Pulse 8.3 — Instrument depth: lanes ride the engines\' own filters', () => {
  it('maps the lane relative to the preset: neutral keeps it, closed lowers it, floors hold', async () => {
    const lanes = await import('../services/pulse/instrumentLanes');
    assert.equal(lanes.engineCutoff(0.6, lanes.LANE_NEUTRAL, 'lead'), 0.6);
    assert.ok(lanes.engineCutoff(0.6, 0.3, 'lead') < 0.3);
    assert.ok(lanes.engineCutoff(0.6, 0.96, 'lead') > 0.6);
    assert.equal(lanes.engineCutoff(0.4, 0.0, 'bass'), 0.3); // bass never loses its fundamental
    assert.deepEqual(lanes.cutoffParamsFor('lyra'), []);
    assert.equal(lanes.cutoffParamsFor('onda').length, 1);
    assert.equal(lanes.cutoffParamsFor('volta').length, 2);
  });

  it('gives back the level a closed filter takes (open drop = no loss, filtered intro = quieter)', async () => {
    const lanes = await import('../services/pulse/instrumentLanes');
    const plan = makeStandalonePlan({ seed: 11, styleId: 'melodic-techno' });
    // The lane mechanics on the genre's plain form (an artist may filter a drop in or skip the builds).
    const track = generatePulseTrack(plan, { producers: false });
    const drop = track.sections.find((s) => s.section === 'drop')!;
    const build = track.sections.find((s) => s.section === 'build')!;
    const dropLoss = lanes.laneLevelLoss(track, 'harmony', drop.startBar * 4, drop.startBar * 4 + 16);
    const buildLoss = lanes.laneLevelLoss(track, 'harmony', build.startBar * 4, build.startBar * 4 + 16);
    assert.ok(dropLoss > 0.9, `drop loss ${dropLoss}`);
    assert.ok(buildLoss < dropLoss, `build ${buildLoss} vs drop ${dropLoss}`);
    assert.ok(buildLoss >= Math.pow(10, -9 / 20) - 1e-9);
    assert.ok(lanes.buildProgressAt(track, build.startBar * 4 + build.bars * 2) > 0.4);
    assert.equal(lanes.buildProgressAt(track, drop.startBar * 4), 0);
  });
});

describe('Pulse 8.3 — Instrument depth: filter envelope follows the lane', () => {
  it('keeps the preset env when open and pulls it toward none when closed', async () => {
    const lanes = await import('../services/pulse/instrumentLanes');
    assert.equal(lanes.envDepthFor(0.8, lanes.LANE_NEUTRAL), 0.8);
    assert.ok(Math.abs(lanes.envDepthFor(0.8, 0.22) - 0.5) < 0.07);
    assert.ok(lanes.envDepthFor(0.2, 0.22) > 0.4); // negative env shrinks toward 0.5 too
  });
});

describe('Pulse 8.3 — Mix: limiter, saturation curves, snare designs', () => {
  it('limits to the true-peak ceiling and leaves quiet audio untouched', async () => {
    const { limitInPlace, truePeakEnvelope } = await import('../services/pulse/masterLimiter');
    const sr = 44100, n = sr;
    const loud = new Float32Array(n), quiet = new Float32Array(n);
    for (let i = 0; i < n; i++) { const s = Math.sin((2 * Math.PI * 55 * i) / sr) + 0.6 * Math.sin((2 * Math.PI * 3100 * i) / sr); loud[i] = s * 1.3; quiet[i] = s * 0.2; }
    const q0 = Float32Array.from(quiet);
    const rep = limitInPlace([loud, Float32Array.from(loud)], sr, { ceilingDb: -1 });
    limitInPlace([quiet], sr, { ceilingDb: -1 });
    const tp = Math.max(...truePeakEnvelope(loud));
    assert.ok(tp <= Math.pow(10, -1 / 20) + 0.01, `true peak ${tp}`);
    assert.ok(rep.maxGrDb > 3);
    assert.deepEqual(Array.from(quiet.slice(0, 64)), Array.from(q0.slice(0, 64)));
  });

  it('gives every saturation type a bounded curve that passes zero', async () => {
    const { satCurve } = await import('../services/pulse/mixChains');
    for (const t of ['tube', 'tape', 'diode', 'fold', 'clean'] as const) {
      const c = satCurve(t, 0.5);
      assert.ok(Math.max(...Array.from(c, Math.abs)) <= 1.0001, t);
      assert.ok(Math.abs(c[Math.floor(c.length / 2)]) < 0.01, `${t} zero`);
    }
  });

  it('picks a snare design per track from its genre, deterministically and with variety', async () => {
    const { snareCharacterFor } = await import('../services/pulse/snareDesigns');
    assert.equal(snareCharacterFor('crack', 42), snareCharacterFor('crack', 42));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => snareCharacterFor('crack', i * 7919)));
    assert.ok(seen.size >= 4, `only ${seen.size} designs`);
    assert.ok(!seen.has('dubstep-stomp'));
    for (let i = 0; i < 20; i++) assert.ok(['fat-808', 'trap-snap', 'garage-rim'].includes(snareCharacterFor('808-snap', i)));
  });
});

describe('Pulse 8.3 — Council room: Producer Council leads, Composer Council at a lighter vote', () => {
  it('convenes all 16 seats, composers lighter, one producer leading, deterministically', async () => {
    const { conveneCouncil, COMPOSER_WEIGHT, LEAD_WEIGHT } = await import('../services/pulse/composer/councilRoom');
    const a = conveneCouncil({ seed: 1234, bpm: 124 });
    const b = conveneCouncil({ seed: 1234, bpm: 124 });
    assert.deepEqual(a, b);
    assert.equal(a.seats.filter((s) => s.council === 'producer').length, 8);
    assert.equal(a.seats.filter((s) => s.council === 'composer').length, 8);
    const lead = a.seats.find((s) => s.id === a.lead!.id)!;
    assert.equal(lead.council, 'producer');
    const maxComposer = Math.max(...a.seats.filter((s) => s.council === 'composer').map((s) => s.weight));
    const minProducer = Math.min(...a.seats.filter((s) => s.council === 'producer').map((s) => s.weight));
    assert.ok(maxComposer < minProducer, `composer ${maxComposer} vs producer ${minProducer}`);
    assert.ok(COMPOSER_WEIGHT < 1 && LEAD_WEIGHT > 1);
    assert.equal(conveneCouncil({ seed: 1, bpm: 124, mode: 'producers' }).seats.length, 8);
    assert.equal(conveneCouncil({ seed: 1, bpm: 124, mode: 'off' }).lead, null);
    // Every producer leads some songs.
    const leads = new Set(Array.from({ length: 400 }, (_, i) => conveneCouncil({ seed: i * 7919, bpm: 124 }).lead!.id));
    assert.equal(leads.size, 8);
  });

  it('changes the songs it produces and says what it changed', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    let differs = 0, changes = 0;
    for (const styleId of ['deep-house', 'melodic-techno', 'trance', 'dubstep-wobble'] as const) {
      for (let k = 0; k < 4; k++) {
        const plan = makeStandalonePlan({ seed: 9001 + k * 131, styleId });
        const on = generatePulseTrack(plan);
        const off = generatePulseTrack(plan, { council: 'off' });
        assert.equal(on.bars, off.bars, 'the council never changes the song length');
        assert.ok(on.creditsLine.includes('Producer Council'));
        assert.ok(!off.creditsLine.includes('Producer Council'));
        assert.ok(on.council.lead && on.council.changes.length > 0);
        for (const c of on.council.changes) assert.ok(c.what.length > 0);
        changes += on.council.changes.length;
        if (JSON.stringify(on.notes.slice(0, 400)) !== JSON.stringify(off.notes.slice(0, 400)) || on.hits.length !== off.hits.length) differs++;
        // Silence before each drop when the room voted for space.
        if (on.council.levers.space >= 0.58) {
          for (const d of on.sections.filter((s) => s.section === 'drop' && s.startBar > 0)) {
            assert.ok(!on.hits.some((h) => h.beat >= d.startBar * 4 - 1 + 0.01 && h.beat < d.startBar * 4 - 0.02), `hits in the gap before bar ${d.startBar}`);
          }
        }
      }
    }
    assert.equal(differs, 16);
    assert.ok(changes >= 32);
  });

  it('keeps the hook free of clashes with the council taste', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    for (let i = 0; i < 12; i++) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 500 + i * 977, styleId: 'deep-house' }));
      assert.equal(t.hookReport?.clashes ?? 0, 0);
    }
  });
});

describe('Pulse 8.3 — Hat life: hi-hats that breathe instead of looping', () => {
  it('varies the hats across a drop (accents, endings, thinned bars) and keeps the pre-drop breath', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    for (const styleId of ['deep-house', 'melodic-techno', 'trance', 'tech-house', 'uk-garage'] as const) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 2024, styleId, bars: 96 }));
      const drops = t.sections.filter((s) => s.section === 'drop');
      const shapes = new Set<string>();
      const levels: number[] = [];
      for (const d of drops) for (let bar = d.startBar; bar < d.startBar + d.bars; bar++) {
        const hats = t.hits.filter((h) => ['hatC', 'hatO', 'shaker'].includes(h.drum) && h.beat >= bar * 4 && h.beat < bar * 4 + 4);
        shapes.add(hats.map((h) => `${h.drum}@${Math.round((h.beat - bar * 4) * 8)}:${Math.round(h.vel * 5)}`).sort().join(','));
        if (hats.length) levels.push(hats.reduce((a, h) => a + h.vel, 0) / hats.length);
      }
      assert.ok(shapes.size >= 5, `${styleId}: only ${shapes.size} different hat bars across the drops`);
      const spread = Math.max(...levels) - Math.min(...levels);
      assert.ok(spread > 0.08, `${styleId}: hat level barely moves (${spread.toFixed(3)})`);
    }
  });
});

describe('Pulse 8.3 — Influences: the rest of music inside the EDM, played by Session Band guests', () => {
  it('gives every council song an influence that changes drums, feel, hook scale and players', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const { INFLUENCES } = await import('../services/pulse/composer/influences');
    const seen = new Set<string>();
    let guestNotes = 0, guestSongs = 0, shuffled = 0;
    for (const style of PULSE_STYLES) {
      for (let k = 0; k < 6; k++) {
        const plan = makeStandalonePlan({ seed: 31 + k * 7717, styleId: style.id });
        const t = generatePulseTrack(plan);
        assert.ok(t.influences.length >= 1 && t.influences.length <= 2, `${style.id}: ${t.influences.length} influences`);
        t.influences.forEach((i) => seen.add(i));
        assert.ok(t.creditsLine.includes('Influences:'));
        // Its rhythm cell is in the drums.
        const voices = Object.keys(INFLUENCES[t.influences[0]].drums);
        const drop = t.sections.find((s) => s.section === 'drop')!;
        assert.ok(t.hits.some((h) => voices.includes(h.drum) && h.beat >= drop.startBar * 4 && h.beat < (drop.startBar + drop.bars) * 4), `${style.id}: ${t.influences[0]} drums missing`);
        const melodic = t.guests.find((g) => g.kind === 'melodic');
        if (melodic) {
          guestSongs++;
          const n = t.notes.filter((x) => x.seat === 'guest').length;
          assert.ok(n > 16, `${style.id}: ${melodic.name} barely played (${n})`);
          assert.ok(t.seats.guest.preset && t.seats.guest.level > 0);
          guestNotes += n;
        }
        assert.ok(t.council.seats.some((s) => s.council === 'band'), 'the band sits in the room');
        if (t.feel.swing8 > 0) shuffled++;
        // Same plan, same everything (deterministic).
        assert.equal(JSON.stringify(generatePulseTrack(plan).influences), JSON.stringify(t.influences));
      }
    }
    assert.ok(seen.size >= 10, `only ${seen.size} influences across the channel`);
    assert.ok(guestSongs > 100 && guestNotes > 0);
    assert.ok(shuffled > 10, `${shuffled} shuffled songs`);
  });

  it('seats every guest on a real Plajah instrument preset', async () => {
    const { INFLUENCES, chooseGuests, INFLUENCE_IDS } = await import('../services/pulse/composer/influences');
    for (const id of INFLUENCE_IDS) {
      for (let s = 0; s < 24; s++) {
        for (const g of chooseGuests([id], s * 977, 0.1, 0)) {
          if (g.kind !== 'melodic') continue;
          const r = g.recipe!;
          const known = r.engine === 'lyra' ? LYRA_PRESETS.some((p) => p.id === r.preset)
            : r.engine === 'onda' ? ONDA_PRESETS.some((p) => p.name === r.preset)
              : r.engine === 'aura' ? AURA_PRESETS.some((p) => p.id === r.preset)
                : r.engine === 'bajo' ? BAJO_PRESETS.some((p) => p.id === r.preset) : true;
          assert.ok(known, `${id}: ${g.player.name} on unknown ${r.engine} preset ${r.preset}`);
        }
      }
      assert.ok(INFLUENCES[id].guests.length > 0);
    }
  });

  it('swings for real: house 16ths land late by a real MPC amount, jazz/country/reggae shuffle the 8ths', async () => {
    const { swungStepBeat } = await import('../services/pulse/algorithms');
    const pct = (sw: number) => 50 + ((swungStepBeat(1, sw) - 0.25) / 0.25) * 50;
    assert.ok(pct(0.26) > 57 && pct(0.26) < 60, `deep house ${pct(0.26).toFixed(1)} %`);
    const { applyShuffle } = await import('../services/pulse/composer/influences');
    const hits = [{ beat: 0.5, drum: 'hatC' as const, vel: 1 }, { beat: 1, drum: 'kick' as const, vel: 1 }];
    applyShuffle(hits, [], 0.5);
    assert.ok(Math.abs(hits[0].beat - (0.5 + 0.5 * (2 / 3 - 0.5))) < 1e-9);
    assert.equal(hits[1].beat, 1);
  });
});

describe('Pulse 8.3 — Only yours: longer, and sometimes a whole verse or chorus', () => {
  it('draws all three shapes, breakdown most often', async () => {
    const { uniqueShapeFor } = await import('../services/pulse/uniqueMoment');
    const n = { breakdown: 0, verse: 0, chorus: 0 };
    for (let i = 0; i < 2000; i++) n[uniqueShapeFor((i * 2654435761) >>> 0)]++;
    assert.ok(n.breakdown > n.verse && n.verse > n.chorus && n.chorus > 250, JSON.stringify(n));
  });

  it('gives the listener 16+ bars in every shape and genre, without moving the song length or the shared intro', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const { UNIQUE_MIN_BARS } = await import('../services/pulse/uniqueMoment');
    const seen = new Set<string>();
    for (const styleId of ['deep-house', 'trance', 'dubstep-wobble', 'melodic-techno', 'tech-house', 'liquid-dnb'] as const) {
      for (let d = 0; d < 24; d++) {
        const plan = makeStandalonePlan({ seed: 4242, styleId });
        const shared = generatePulseTrack(plan);
        const t = generatePulseTrack(plan, { deviceSeed: 1000 + d * 37, ephemeralSalt: 7 });
        const yours = t.sections.filter((s) => s.isUnique);
        assert.equal(yours.length, 1, `${styleId}: one section of your own`);
        assert.ok(yours[0].bars >= UNIQUE_MIN_BARS, `${styleId}: ${yours[0].bars} bars`);
        assert.equal(t.bars, shared.bars, `${styleId}: the song keeps its length`);
        const shape = t.uniqueMoment!.shape;
        seen.add(shape);
        if (shape === 'chorus') {
          const lastDrop = [...t.sections].reverse().find((s) => s.section === 'drop' || s.isUnique)!;
          assert.ok(lastDrop.isUnique, `${styleId}: the chorus is the last drop`);
        }
        if (shape === 'verse') assert.equal(yours[0].section, 'groove');
        // The soloist plays all the way through and the hook steps aside in a verse or chorus.
        const y0 = yours[0].startBar * 4, y1 = (yours[0].startBar + yours[0].bars) * 4;
        const solo = t.notes.filter((n) => n.seat === 'unique' && n.beat >= y0 && n.beat < y1);
        assert.ok(solo.some((n) => n.beat >= y1 - 16), `${styleId}: soloist reaches the end`);
        if (shape !== 'breakdown') assert.ok(!t.notes.some((n) => n.seat === 'lead' && n.beat >= y0 + 0.1 && n.beat < y1 - 0.1), `${styleId}: lead out of the way`);
      }
    }
    assert.equal(seen.size, 3);
  });
});

describe('Pulse 8.3 — Dares: bite, rule-breaking and odd moves', () => {
  it('keeps dares rare on club songs, at most one gentle lift on pop, none on band genres', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const club = ['deep-house', 'trance', 'dubstep-wobble', 'melodic-techno', 'tech-house', 'liquid-dnb'] as const;
    const edges: number[] = [];
    const used = new Set<string>();
    let none = 0;
    for (let i = 0; i < 48; i++) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 900 + i * 13, styleId: club[i % club.length] }));
      edges.push(t.character.edge);
      for (const d of t.character.dares) used.add(d.id);
      assert.ok(t.character.dares.length <= 2, 'a club song takes at most two dares');
      if (!t.character.dares.length) { none++; assert.ok(!t.creditsLine.includes('Dares:')); }
      else assert.ok(t.creditsLine.includes('Dares:'));
    }
    assert.ok(Math.min(...edges) < 0.35 && Math.max(...edges) > 0.8, `edge ${Math.min(...edges)}..${Math.max(...edges)}`);
    assert.ok(none >= 8 && none <= 40, `${none} of 48 club songs take no dare`);
    assert.ok(used.size >= 6, `${used.size} dares still in use on club songs`);
    const gentle = new Set(['modulate', 'gospelLift', 'fakeDrop', 'tapeStop', 'beatSwitch', 'bite']);
    for (let i = 0; i < 24; i++) {
      const pop = generatePulseTrack(makeStandalonePlan({ seed: 400 + i * 7, styleId: (['kpop', 'anime-jpop', 'reggaeton', 'afrobeats'] as const)[i % 4] }));
      assert.ok(pop.character.dares.length <= 1 && pop.character.dares.every((d) => gentle.has(d.id)), `pop ${pop.style.id}`);
      const band = generatePulseTrack(makeStandalonePlan({ seed: 400 + i * 7, styleId: (['jazz-club', 'neo-soul', 'boom-bap', 'rock-drive', 'funk-disco', 'trap-soul'] as const)[i % 6] }));
      assert.equal(band.character.dares.length, 0, `band ${band.style.id}`);
    }
  });

  it('takes no dares with the council off, and the same dares on every device', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const plan = makeStandalonePlan({ seed: 31337, styleId: 'tech-house' });
    assert.equal(generatePulseTrack(plan, { council: 'off' }).character.dares.length, 0);
    const a = generatePulseTrack(plan, { deviceSeed: 11 });
    const b = generatePulseTrack(plan, { deviceSeed: 9001 });
    assert.deepEqual(a.character, b.character);
    assert.deepEqual(a.mixEngineer, b.mixEngineer);
  });

  it('every dare changes the music itself', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const { applyDares, DARES, DARE_IDS } = await import('../services/pulse/composer/dares');
    for (const id of DARE_IDS) {
      const base = generatePulseTrack(makeStandalonePlan({ seed: 2024, styleId: 'trance' }), { council: 'off' });
      const before = JSON.stringify([base.hits, base.notes, base.kicks, base.fx, base.mixEngineer]);
      const t = { sections: base.sections, hits: base.hits, notes: base.notes, kicks: base.kicks, fx: base.fx, mixEngineer: base.mixEngineer, seed: base.seed };
      const eng = applyDares({ edge: 1, dares: [{ id, label: DARES[id].label, by: [] }] }, t);
      assert.notEqual(JSON.stringify([t.hits, t.notes, t.kicks, t.fx, eng]), before, `${id} changed nothing`);
    }
  });

  it('keeps the breath before every drop', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    for (let i = 0; i < 24; i++) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 5000 + i * 7, styleId: (['trance', 'tech-house', 'dubstep-wobble'] as const)[i % 3] }));
      for (const d of t.sections.filter((s) => s.section === 'drop')) {
        const e = d.startBar * 4;
        const late = t.hits.filter((h) => (h.drum === 'kick' || h.drum === 'subKick') && h.beat > e - 0.5 && h.beat < e - 0.01);
        assert.equal(late.length, 0, `seed ${t.seed}: kick in the half beat before a drop (${t.character.dares.map((x) => x.id)})`);
      }
    }
  });
});

describe('Pulse 8.3 — Groove lock: a loop through the phrase, changes on the 8-bar line', () => {
  it('older genres keep their 2-bar beat inside each 8-bar phrase (was a new beat in up to 76 % of bars)', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const DR = ['kick', 'snare', 'clap', 'tom', 'ghostSnare', 'rim', 'perc', 'cowbell'];
    for (const styleId of ['liquid-dnb', 'future-bass', 'uk-garage', 'booty-bass', 'trap-festival', 'hardstyle', 'amapiano', 'vyra-melodic', 'tech-house'] as const) {
      let changed = 0, bars = 0;
      for (const seed of [3, 17, 41]) {
        const t = generatePulseTrack(makeStandalonePlan({ seed, styleId }), { dares: false });
        const sig = (bar: number) => t.hits
          .filter((x) => x.beat >= bar * 4 - 0.05 && x.beat < bar * 4 + 3.95 && DR.includes(x.drum))
          .map((x) => x.drum + Math.round((x.beat - bar * 4) * 4)).sort().join(',');
        for (const sec of t.sections.filter((x) => x.section === 'drop' || x.section === 'groove')) {
          for (let b = 2; b < sec.bars; b++) {
            // Phrase start, the fill bar and the half-phrase pickup (a 4-bar turnaround fill) may change.
            if (b % 8 === 7 || b % 8 < 2 || b % 8 === 3) continue;
            bars++;
            if (sig(sec.startBar + b) !== sig(sec.startBar + b - 2)) changed++;
          }
        }
      }
      assert.ok(changed / bars <= 0.15, `${styleId}: beat changed mid-phrase in ${(100 * changed / bars).toFixed(0)} % of bars`);
    }
  });

  it('keeps sidechain kicks in step with the kick hits', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const t = generatePulseTrack(makeStandalonePlan({ seed: 9, styleId: 'liquid-dnb' }), { dares: false });
    const kickBeats = new Set(t.hits.filter((h) => h.drum === 'kick').map((h) => h.beat.toFixed(3)));
    const orphan = t.kicks.filter((k) => !kickBeats.has(k.toFixed(3)));
    assert.ok(orphan.length <= t.kicks.length * 0.05, `${orphan.length}/${t.kicks.length} sidechain kicks with no kick hit`);
  });
});

describe('Pulse 8.3 — New instruments on the channel: FULGUR guitar, channel basses', () => {
  it('puts FULGUR on the guitar seats with the old LYRA guitar kept as the fallback', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const { FULGUR_PRESETS } = await import('../services/melos/instruments/fulgur/presets');
    const { PULSE_GUITAR } = await import('../services/fast/channelGuitar');
    for (const c of Object.values(PULSE_GUITAR).flat()) {
      for (const p of c.presets) assert.ok(FULGUR_PRESETS.some((f) => f.id === p), `unknown FULGUR preset ${p}`);
    }
    for (const styleId of ['funk-disco', 'rock-drive', 'neo-soul', 'afrobeats'] as const) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 5, styleId }));
      const g = Object.values(t.seats).find((s) => s.engine === 'fulgur');
      assert.ok(g, `${styleId}: no FULGUR seat`);
      assert.equal(g!.fallback?.engine, 'lyra', `${styleId}: FULGUR seat has no LYRA fallback`);
    }
  });

  it('the Thru-Zero bell no longer folds into noise (fold macro tamed)', () => {
    const p = VOLTA_PRESETS.find((x) => x.id === 'volta-tzfm-bell')!;
    assert.ok(p.macros.fold <= 0.3, `volta-tzfm-bell fold ${p.macros.fold}: measured as broadband noise above ~0.35`);
  });
});

describe('Pulse 8.3 — Only yours: a different idea every time, cast from the best patches', () => {
  it('every moment voice and fallback is a real preset, and every discovery waits for the probe', async () => {
    const { MOMENT_VOICES } = await import('../services/pulse/moments/casting');
    const { DISCOVERIES } = await import('../services/pulse/moments/discoveries');
    const { KLASMA_PRESETS } = await import('../services/melos/instruments/klasma/presets');
    const { FULGUR_PRESETS } = await import('../services/melos/instruments/fulgur/presets');
    const { GRAVIS_PRESETS } = await import('../services/melos/instruments/gravis/presets');
    const ids: Record<string, Set<string>> = {
      lyra: new Set(LYRA_PRESETS.map((p) => p.id)), vela: new Set(VELA_PRESETS.map((p) => p.id)),
      volta: new Set(VOLTA_PRESETS.map((p) => p.id)), aura: new Set(AURA_PRESETS.map((p) => p.id)),
      bajo: new Set(BAJO_PRESETS.map((p) => p.id)),
      clavis: new Set(CLAVIS_PRESETS.map((p) => p.id)),
      elektra: new Set(ELEKTRA_PRESETS.map((p) => p.id)),
      tonos: new Set(TONOS_PRESETS.map((p) => p.id)),
      arco: new Set(ARCO_PRESETS.map((p) => p.id)),
      cornu: new Set(CORNU_PRESETS.map((p) => p.id)),
      aulos: new Set(AULOS_PRESETS.map((p) => p.id)),
      klasma: new Set((KLASMA_PRESETS as Array<{ id: string }>).map((p) => p.id)),
      fulgur: new Set((FULGUR_PRESETS as Array<{ id: string }>).map((p) => p.id)),
      gravis: new Set((GRAVIS_PRESETS as Array<{ id: string }>).map((p) => p.id)),
    };
    const check = (r: { engine: string; preset: string; credit: string }) =>
      assert.ok(ids[r.engine]?.has(r.preset), `${r.credit}: no ${r.engine} preset "${r.preset}"`);
    const all = [...MOMENT_VOICES, ...DISCOVERIES.map((d) => d.voice)];
    for (const v of all) {
      check(v.recipe);
      if (['klasma', 'fulgur', 'gravis'].includes(v.recipe.engine)) {
        assert.ok(v.recipe.fallback, `${v.recipe.credit}: a new-engine voice needs a fallback`);
        check(v.recipe.fallback!);
      }
      assert.ok(v.range[0] < v.range[1] && v.range[1] - v.range[0] >= 18, `${v.recipe.credit}: range`);
    }
    assert.equal(new Set(MOMENT_VOICES.map((v) => v.recipe.credit)).size, MOMENT_VOICES.length, 'credits are unique');
    // Nothing airs until the render probe has passed it.
    for (const d of DISCOVERIES) if (d.status === 'candidate') assert.ok(!MOMENT_VOICES.includes(d.voice), `${d.name} aired before the probe`);
  });

  it('a screen hears a different idea and voice from song to song', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const { PULSE_STYLES: styles } = await import('../services/pulse/styles');
    const forms = new Set<string>();
    for (const dev of [0x1234, 0xbeef]) {
      let recent = { forms: [] as string[], voices: [] as string[] };
      for (let i = 0; i < 16; i++) {
        const styleId = styles[(i * 7) % styles.length].id;
        const t = generatePulseTrack(makeStandalonePlan({ seed: 1000 + i * 31, styleId }), { deviceSeed: dev, ephemeralSalt: i + 1, recentMoments: recent });
        const m = t.uniqueMoment!;
        forms.add(m.form);
        assert.ok(!recent.forms.slice(0, 3).includes(m.form), `${dev}/${i}: ${m.form} again`);
        assert.ok(!recent.voices.includes(m.soloist.credit), `${dev}/${i}: ${m.soloist.credit} again`);
        recent = { forms: [m.form, ...recent.forms].slice(0, 6), voices: [m.soloist.credit, ...recent.voices].slice(0, 6) };
      }
    }
    assert.ok(forms.size >= 8, `only ${forms.size} forms`);
  });

  it('the band under a moment keeps the sidechain on its kicks, and a bass solo has the bass to itself', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    let bassLead = 0;
    for (const styleId of ['deep-house', 'melodic-techno', 'liquid-dnb', 'neo-soul'] as const) {
      for (let d = 0; d < 20; d++) {
        const t = generatePulseTrack(makeStandalonePlan({ seed: 777, styleId }), { deviceSeed: 9000 + d * 101, ephemeralSalt: 3 });
        const y = t.sections.find((s) => s.isUnique)!;
        const y0 = y.startBar * 4, y1 = (y.startBar + y.bars) * 4;
        const inY = (b: number) => b >= y0 && b < y1;
        const kickHits = t.hits.filter((h) => h.drum === 'kick' && inY(h.beat)).map((h) => h.beat).sort((a, b) => a - b);
        const side = t.kicks.filter(inY).sort((a, b) => a - b);
        assert.deepEqual(side, kickHits, `${styleId}/${d} ${t.uniqueMoment!.band}: sidechain follows the kicks`);
        if (t.uniqueMoment!.band === 'air') assert.ok(!t.hits.some((h) => inY(h.beat) && h.drum === 'kick'), 'air has no kick');
        if (t.uniqueMoment!.form === 'bass-lead') {
          bassLead++;
          assert.ok(!t.notes.some((n) => n.seat === 'bass' && inY(n.beat)), `${styleId}/${d}: bass seat out`);
          assert.ok(t.notes.some((n) => n.seat === 'unique' && inY(n.beat) && n.midi < 64), 'the solo is in the bass register');
        }
      }
    }
    assert.ok(bassLead >= 1, 'no bass solo drawn in 80 songs');
  });
});

describe('Pulse 8.3 — Artists: every song is someone\'s record, the hour is one journey', () => {
  it('fits every artist to every length on the 8-bar line, with a full final drop and a room for the listener', async () => {
    const { PRODUCERS, planForm } = await import('../services/pulse/composer/producers');
    const { UNIQUE_MIN_BARS } = await import('../services/pulse/uniqueMoment');
    for (const p of PRODUCERS) for (const song of [false, true]) for (let bars = 80; bars <= 160; bars += 8) {
      const f = planForm(p, bars, bars * 13 + 1, song);
      if (!f) continue; // too short or long for this artist: the next one takes the song
      assert.equal(f.reduce((a, s) => a + s.bars, 0), bars, `${p.id}/${bars}`);
      let cum = 0;
      for (const s of f) {
        if (s.kind === 'drop' || s.kind === 'breakdown' || s.kind === 'outro') assert.equal(cum % 8, 0, `${p.id}/${bars}: ${s.label} off the phrase line`);
        cum += s.bars;
      }
      assert.ok(f[f.map((s) => s.kind).lastIndexOf('drop')].bars >= UNIQUE_MIN_BARS, `${p.id}/${bars}: short final drop`);
      assert.ok((f.find((s) => s.mid)?.bars ?? 0) >= UNIQUE_MIN_BARS, `${p.id}/${bars}: no room for the listener`);
    }
  });

  it('books a fitting artist for every song, never the same one within three songs', async () => {
    const { planSet } = await import('../services/pulse/schedule');
    const { castSongForm } = await import('../services/pulse/composer/producers');
    const { pulseStyleById } = await import('../services/pulse/styles');
    const seen = new Set<string>();
    for (let h = 0; h < 24; h++) {
      const set = planSet(Date.UTC(2026, 11, 1) + h * 3_600_000);
      set.tracks.forEach((t, i) => {
        if (t.record) return; // a real song, not a Pulse production
        assert.ok(t.producer, 'booked');
        seen.add(t.producer!);
        for (let k = 1; k <= 3 && i - k >= 0; k++) assert.notEqual(set.tracks[i - k].producer, t.producer, `hour ${h} track ${i}`);
        assert.ok(castSongForm(t, (pulseStyleById(t.styleId).mix ?? 'club') !== 'club'), `hour ${h} track ${i}: no form`);
      });
    }
    assert.ok(seen.size >= 10, `only ${seen.size} artists in a day`);
  });

  it('gives one genre many shapes: deep house by different artists is built differently', async () => {
    const { makeStandalonePlan, generatePulseTrack } = await import('../services/pulse/trackGenerator');
    const shapes = new Set<string>();
    const artists = new Set<string>();
    for (let s = 1; s <= 12; s++) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: s * 4099, styleId: 'deep-house', bars: 88 }), { review: false });
      shapes.add(t.sections.map((x) => `${x.section}${x.bars}`).join(' '));
      artists.add(t.artist!.name);
      assert.ok(t.creditsLine.includes(`Artist: ${t.artist!.name}`));
    }
    assert.ok(shapes.size >= 7, `only ${shapes.size} shapes`);
    assert.ok(artists.size >= 6, `only ${artists.size} artists`);
  });
});
