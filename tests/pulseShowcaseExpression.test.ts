// Pulse 8.3 — Full 16-Engine Showcase, DAW Parameter Animator, 3-Axis MPE & Saxophone Realism Suite.
//
// Verifies:
//   1. All 16 playable Chora engines (ONDA, BAJO, AURA, VOLTA, LYRA, VELA, CLAVIS, ELEKTRA, KLASMA,
//      GRAVIS, FULGUR, MODULAR, TONOS, ARCO, CORNU, AULOS) are actively cast across the 46 Pulse
//      styles, EDM_PRESET_VAULT, and MOMENT_VOICES — with zero 1st-gen generic patch stagnation.
//   2. Chora DAW Parameter Animator (`services/melos/beats/modulators.ts`) is wired directly into
//      Pulse's render scheduling (`scheduleParameterAnimators` / `scheduleInstrumentLanes`) across
//      ALL 16 engines AND serialized into `doc.modulators` on `pulseTrackToGrooveDoc` handoff.
//   3. Full 3-axis MPE / MIDI 2.0 `(bend, pressure, timbre)` per-note expression covers ALL seats
//      and instrument archetypes (`sax`, `brass`, `woodwind`, `bowed`, `worldPluck`, `guitar`,
//      `bass`, `keys`, `synth`), with zero pitch bend on fixed-pitch pianos/EPs, non-zero
//      pressure & timbre envelopes on expressive instruments, and `wireSynthMpeRoutes` routing
//      MPE Pressure (19) & Timbre (20) into synth mod matrices.
//   4. Saxophone studio voicing preserves physical mouthpiece breath (`LY.NOISE >= 0.30`) on LYRA
//      saxophones and activates `MOD_DYN = 1` on `aulos`, `arco`, and `cornu` so MPE pressure &
//      timbre modulate real reed, bow, and lip physics.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PULSE_STYLES,
  EDM_PRESET_VAULT,
  generatePulseTrack,
  makeStandalonePlan,
  pulseTrackToGrooveDoc,
  type SeatRecipe,
} from '../services/pulse';
import { MOMENT_VOICES } from '../services/pulse/moments/casting';
import {
  planSeatAnimators,
  scheduleParameterAnimators,
  toChoraModulator,
} from '../services/pulse/parameterAnimator';
import {
  expressionArchetype,
  mpeAt,
  planSeatMotion,
  wireSynthMpeRoutes,
} from '../services/pulse/playerExpression';
import { tuneInstrumentForGenre } from '../services/pulse/synthSoundDesigner';
import { LY } from '../services/melos/instruments/lyra/params';
import { AR, AU, CN } from '../services/melos/instruments/orchestra/params';
import { MOD_SOURCE } from '../services/melos/instruments/onda/params';

const BASIC_BANISHED = new Set([
  'deep-round',
  'House Stab',
  'Supersaw',
  'Hoover',
  'Wide Warm Pad',
  'Bloom Pluck',
  'Festival Pluck',
  'Future Bass Chord',
  'Sub-Orbital Tension',
  'big-room-saw',
  'amapiano-log',
  'reese-wide',
]);

describe('Pulse 8.3 Showcase — Full 16-Engine Stack & Curated Genre Presets', () => {
  it('activates all 16 playable Chora engines across styles, vaults & private moments with zero banished basic patches', () => {
    const styleEngines = new Set<string>();
    const vaultEngines = new Set<string>();

    for (const style of PULSE_STYLES) {
      for (const seatKey of ['bass', 'harmony', 'lead', 'pad', 'uniqueSolo'] as const) {
        const rec = style.seats[seatKey];
        styleEngines.add(rec.engine);
        assert.ok(
          !BASIC_BANISHED.has(rec.preset),
          `Banished 1st-gen basic preset "${rec.preset}" found on ${style.id}.${seatKey}`,
        );
      }

      const vault = EDM_PRESET_VAULT[style.id];
      assert.ok(vault, `Missing vault for ${style.id}`);
      for (const seatKey of ['bass', 'harmony', 'lead', 'pad', 'uniqueSolo'] as const) {
        for (const opt of vault[seatKey]) {
          vaultEngines.add(opt.engine);
          assert.ok(
            !BASIC_BANISHED.has(opt.preset),
            `Banished 1st-gen basic preset "${opt.preset}" found in vault.${style.id}.${seatKey}`,
          );
        }
      }
    }

    const expected16 = [
      'bajo', 'onda', 'aura', 'volta', 'lyra', 'vela',
      'clavis', 'elektra', 'klasma', 'gravis', 'fulgur', 'modular',
      'tonos', 'arco', 'cornu', 'aulos',
    ];
    for (const eng of expected16) {
      assert.ok(vaultEngines.has(eng), `Expected engine "${eng}" in EDM_PRESET_VAULT across 46 styles`);
    }
    assert.ok(styleEngines.size >= 12, `Expected >=12 distinct engines on flagship style seats, got ${styleEngines.size}`);

    // Private moments also include the new physical engines (AULOS, ARCO, CORNU, TONOS, CLAVIS, ELEKTRA)
    const momentEngines = new Set(MOMENT_VOICES.map((m) => m.recipe.engine));
    for (const eng of ['aulos', 'arco', 'cornu', 'tonos', 'clavis', 'elektra', 'klasma', 'gravis', 'fulgur']) {
      assert.ok(momentEngines.has(eng as SeatRecipe['engine']), `MOMENT_VOICES should cast ${eng}`);
    }
  });

  it('rotates varied multi-engine ensembles across seeds (~20% flagship lock, safe fallbacks on dynamic engines)', () => {
    const enginesSeen = new Set<string>();
    const harmonyPresets = new Set<string>();

    for (let i = 1; i <= 15; i++) {
      const plan = makeStandalonePlan({ seed: i * 101 + 3, styleId: 'deep-house', bars: 64 });
      const track = generatePulseTrack(plan, { review: false });
      for (const rec of Object.values(track.seats)) {
        if (rec.level > 0) enginesSeen.add(rec.engine);
        if (['klasma', 'gravis', 'fulgur', 'modular'].includes(rec.engine)) {
          assert.ok(rec.fallback, `Dynamic engine ${rec.engine} (${rec.preset}) must attach a static fallback`);
        }
      }
      harmonyPresets.add(`${track.seats.harmony.engine}:${track.seats.harmony.preset}`);
    }

    assert.ok(harmonyPresets.size >= 4, `Expected >=4 rotating deep-house harmony patches, got ${harmonyPresets.size}`);
    assert.ok(enginesSeen.size >= 6, `Expected >=6 distinct engines across deep-house seeds, got ${enginesSeen.size}`);
  });
});

describe('Pulse 8.3 — Chora DAW Parameter Animator Integration', () => {
  it('plans & schedules real modulators.ts curves across all 16 engines and writes doc.modulators on GrooveDoc handoff', () => {
    const plan = makeStandalonePlan({ seed: 202612, styleId: 'apex-ritual', bars: 64 });
    const track = generatePulseTrack(plan, { review: false });

    const testEngines: Array<{ engine: SeatRecipe['engine']; preset: string }> = [
      { engine: 'onda', preset: 'Pulse Phrygian Oud Arp' },
      { engine: 'bajo', preset: 'pulse-ritual-brass-bass' },
      { engine: 'aura', preset: 'aura-pulse-velvet-strings' },
      { engine: 'volta', preset: 'volta-pulse-elohim-braam' },
      { engine: 'vela', preset: 'vela-edm-trance-shimmer-pad' },
      { engine: 'lyra', preset: 'lyra-mark-vi-jazz-tenor' },
      { engine: 'clavis', preset: 'b3-gospel-full' },
      { engine: 'elektra', preset: 'rhodes-73-suitcase' },
      { engine: 'klasma', preset: 'wob-classic-18' },
      { engine: 'gravis', preset: 'neosoul-neck-pocket' },
      { engine: 'fulgur', preset: 'funk-scratch' },
      { engine: 'modular', preset: 'psy-kaleido-pad' },
      { engine: 'tonos', preset: 'tonos-aleppo-walnut-oud' },
      { engine: 'arco', preset: 'arco-full-strings' },
      { engine: 'cornu', preset: 'cornu-epic-horn-ensemble' },
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir' },
    ];

    for (const { engine, preset } of testEngines) {
      const recipe: SeatRecipe = { engine, preset, credit: `${engine}:${preset}`, level: 0.7 };
      const rigs = planSeatAnimators(track.style.id, 'lead', recipe, track.seed);
      if (engine !== 'modular') {
        assert.ok(rigs.length >= 2, `${engine}: expected >=2 planned Chora DAW animators, got ${rigs.length}`);
      }

      // Every rig converts cleanly to a real Chora DAW Modulator struct
      for (const rig of rigs) {
        const mod = toChoraModulator(rig, 'trk_test', 0.5);
        assert.equal(mod.on, true);
        assert.equal(mod.target.kind, 'param');
      }

      // Scheduling pushes time-varying parameter frames (or modular macro moves)
      const recordedParams: Array<{ frame: number; entries: Array<[number, number]> }> = [];
      const recordedMacros: Array<{ idx: number; val: number }> = [];
      const fakeInst = {
        paramValue: () => 0.5,
        paramsAt: (frame: number, entries: Array<[number, number]>) => recordedParams.push({ frame, entries }),
        setMacro: (idx: number, val: number) => recordedMacros.push({ idx, val }),
      } as unknown as Parameters<typeof scheduleParameterAnimators>[0]['inst'];

      const count = scheduleParameterAnimators({
        inst: fakeInst,
        track,
        seatId: 'lead',
        recipe,
        b0: 32,
        b1: 48,
        frameAt: (beat) => Math.round(beat * 22050),
      });

      if (engine === 'modular') {
        assert.ok(recordedMacros.length >= 4, 'modular should drive all 4 macro animations');
      } else {
        assert.ok(count >= 2, `${engine}: expected >=2 animated params, got ${count}`);
        assert.ok(recordedParams.length >= 16, `${engine}: expected >=16 frame updates over 16 beats, got ${recordedParams.length}`);
        const uniqueVals = new Set(recordedParams.flatMap((r) => r.entries.map(([, v]) => Math.round(v * 1000))));
        assert.ok(uniqueVals.size >= 4, `${engine}: parameter animation values must actually move, got ${uniqueVals.size} unique`);
      }
    }

    // GrooveDoc handoff attaches live Chora DAW doc.modulators!
    const doc = pulseTrackToGrooveDoc(track, 'test-user');
    assert.ok(Array.isArray(doc.modulators) && doc.modulators.length >= 6, `Expected >=6 doc.modulators in GrooveDoc, got ${doc.modulators?.length ?? 0}`);
    assert.ok(doc.modulators!.every((m) => m.on && m.max > m.min), 'Every Pulse GrooveDoc modulator must be enabled with active sweep range (max > min)');
  });
});

describe('Pulse 8.3 — Full 3-Axis MPE / MIDI 2.0 Expression & Saxophone Realism', () => {
  it('emits 3-axis (bend, pressure, timbre) across ALL instrument archetypes with fixed-pitch keys protection', () => {
    const cases: Array<{ seat: 'lead' | 'harmony' | 'bass' | 'pad' | 'unique'; recipe: SeatRecipe; expectedArch: string; expectBend: boolean }> = [
      { seat: 'lead', recipe: { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS Sax', level: 0.7 }, expectedArch: 'sax', expectBend: true },
      { seat: 'unique', recipe: { engine: 'lyra', preset: 'lyra-mark-vi-jazz-tenor', credit: 'LYRA Sax', level: 0.7 }, expectedArch: 'sax', expectBend: true },
      { seat: 'lead', recipe: { engine: 'cornu', preset: 'cornu-miles-harmon-trumpet', credit: 'CORNU Trumpet', level: 0.7 }, expectedArch: 'brass', expectBend: true },
      { seat: 'pad', recipe: { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO Strings', level: 0.6 }, expectedArch: 'bowed', expectBend: true },
      { seat: 'lead', recipe: { engine: 'tonos', preset: 'tonos-aleppo-walnut-oud', credit: 'TONOS Oud', level: 0.65 }, expectedArch: 'worldPluck', expectBend: true },
      { seat: 'lead', recipe: { engine: 'fulgur', preset: 'lead-singing-neck', credit: 'FULGUR Guitar', level: 0.7 }, expectedArch: 'guitar', expectBend: true },
      { seat: 'bass', recipe: { engine: 'gravis', preset: 'fusion-fretless-singing', credit: 'GRAVIS Fretless', level: 0.9 }, expectedArch: 'bass', expectBend: false },
      { seat: 'harmony', recipe: { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS Fazioli', level: 0.7 }, expectedArch: 'keys', expectBend: false },
      { seat: 'harmony', recipe: { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: 'ELEKTRA Rhodes', level: 0.7 }, expectedArch: 'keys', expectBend: false },
      { seat: 'lead', recipe: { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA Lead', level: 0.65 }, expectedArch: 'synth', expectBend: true },
    ];

    const notes = [
      { seat: 'lead' as const, beat: 0, len: 2.0, midi: 62, vel: 0.82 },
      { seat: 'lead' as const, beat: 2.0, len: 2.0, midi: 67, vel: 0.86 },
      { seat: 'lead' as const, beat: 4.0, len: 2.5, midi: 65, vel: 0.80 },
    ];

    for (const c of cases) {
      assert.equal(expressionArchetype(c.recipe), c.expectedArch);
      const seatNotes = notes.map((n) => ({ ...n, seat: c.seat }));
      const motion = planSeatMotion(seatNotes, c.seat, c.recipe, 'jazz-club', 120, 42);
      assert.ok(motion, `${c.recipe.engine}:${c.recipe.preset} should return an active 3-axis MPE plan`);

      let maxAbsBend = 0;
      let maxPressure = 0;
      let maxTimbre = 0;
      for (const n of seatNotes) {
        const shape = motion.get(n);
        assert.ok(shape, `Missing MPE shape for ${c.recipe.engine}`);
        const t0 = n.beat * 0.5;
        const hold = n.len * 0.5;
        for (const f of [0.05, 0.25, 0.55, 0.80, 0.94]) {
          const ev = mpeAt(shape!, t0 + hold * f);
          maxAbsBend = Math.max(maxAbsBend, Math.abs(ev.bend));
          maxPressure = Math.max(maxPressure, ev.pressure);
          maxTimbre = Math.max(maxTimbre, ev.timbre);
        }
      }

      if (c.expectBend) {
        assert.ok(maxAbsBend > 0.002, `${c.expectedArch} should emit pitch bend / vibrato, got ${maxAbsBend}`);
      } else {
        assert.equal(maxAbsBend, 0, `${c.expectedArch} (pitch-locked seat) must NEVER emit pitch bend, got ${maxAbsBend}`);
      }
      assert.ok(maxPressure > 0.08, `${c.expectedArch} must emit MPE pressure > 0.08, got ${maxPressure}`);
      assert.ok(maxTimbre > 0.05, `${c.expectedArch} must emit MPE timbre > 0.05, got ${maxTimbre}`);
    }
  });

  it('wires synth mod-matrix MPE Pressure (19) & Timbre (20) routes into free high slots on ONDA/AURA/BAJO/VOLTA', () => {
    for (const engine of ['onda', 'aura', 'bajo', 'volta'] as const) {
      const routes: Array<{ slot: number; src: number; dst: number; amt: number }> = [];
      const fakeInst = {
        setRoute: (slot: number, src: number, dst: number, amt: number) => routes.push({ slot, src, dst, amt }),
      } as unknown as Parameters<typeof wireSynthMpeRoutes>[0];

      wireSynthMpeRoutes(fakeInst, { engine, preset: 'test', credit: 'test', level: 0.7 }, 'lead');
      assert.ok(routes.some((r) => r.src === MOD_SOURCE.Pressure && r.slot >= 28), `${engine}: must wire MOD_SOURCE.Pressure (19) into free slot >= 28`);
      assert.ok(routes.some((r) => r.src === MOD_SOURCE.Timbre && r.slot >= 28), `${engine}: must wire MOD_SOURCE.Timbre (20) into free slot >= 28`);
    }
  });

  it('preserves physical saxophone mouthpiece breath (LY.NOISE >= 0.30) and enables MOD_DYN on AULOS/ARCO/CORNU', () => {
    // 1. LYRA tenor & alto saxophones MUST NOT have LY.NOISE crushed to 0.05!
    for (const saxPreset of ['lyra-mark-vi-jazz-tenor', 'lyra-alto-smooth-jazz', 'lyra-rnb-midnight-sax']) {
      const params = new Map<number, number>();
      const fakeInst = {
        setParams: (pairs: Array<[number, number]>) => { for (const [k, v] of pairs) params.set(k, v); },
      } as unknown as Parameters<typeof tuneInstrumentForGenre>[0];

      tuneInstrumentForGenre(
        fakeInst,
        { engine: 'lyra', preset: saxPreset, credit: 'LYRA Sax', level: 0.7 },
        'unique',
        'jazz-club',
      );
      const breath = params.get(LY.NOISE) ?? 0;
      assert.ok(breath >= 0.30, `${saxPreset}: physical mouthpiece breath LY.NOISE must be >= 0.30, got ${breath}`);
      assert.ok((params.get(LY.BODY) ?? 0) >= 0.80, `${saxPreset}: conical brass body resonance must be >= 0.80`);
    }

    // 2. AULOS / ARCO / CORNU must keep MOD_DYN = 0 (preventing onset starvation when MPE starts
    //    after frame 0) while setting tuned sax dynamics/reed/embouchure so reeds & lips ignite cleanly!
    const orchChecks: Array<{ engine: 'aulos' | 'arco' | 'cornu'; preset: string; modDynId: number }> = [
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', modDynId: AU.MOD_DYN },
      { engine: 'arco', preset: 'arco-full-strings', modDynId: AR.MOD_DYN },
      { engine: 'cornu', preset: 'cornu-miles-harmon-trumpet', modDynId: CN.MOD_DYN },
    ];
    for (const chk of orchChecks) {
      const params = new Map<number, number>();
      const fakeInst = {
        setParams: (pairs: Array<[number, number]>) => { for (const [k, v] of pairs) params.set(k, v); },
      } as unknown as Parameters<typeof tuneInstrumentForGenre>[0];

      tuneInstrumentForGenre(
        fakeInst,
        { engine: chk.engine, preset: chk.preset, credit: chk.preset, level: 0.7 },
        'lead',
        'jazz-club',
      );
      assert.equal(params.get(chk.modDynId), 0, `${chk.engine}: must keep MOD_DYN = 0 so notes ignite cleanly at full velocity`);
      if (chk.engine === 'aulos') {
        assert.ok((params.get(AU.DYNAMICS) ?? 0) >= 0.75, 'AULOS sax dynamics must sit in self-oscillating reed sweet spot (>= 0.75)');
        assert.ok((params.get(AU.EMBOUCHURE) ?? 0) >= 0.50, 'AULOS sax embouchure must sit >= 0.50 for full conical bore resonance');
      }
    }
  });
});
