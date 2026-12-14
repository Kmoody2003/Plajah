// Blue Lantern 8.9 — Modern Jazz Expansion (1960–2026) unit & real-WASM verification suite.
//   npm run test:jazz-modern
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BOSSA_CHARTS, COLTRANE_CHARTS, FUSION_CHARTS, HARD_BOP_CHARTS, MODAL_CHARTS, MODERN_JAZZ_CHARTS,
  HOUR_STOPS, JAZZ_STYLES, JAZZ_STYLE_IDS, NIGHT_STOPS,
  composeTune, gospelJazzVoicing, parseChart, parseRoman, pc, planHour, planTune,
  quartalVoicing, tuneToOpusScore, tynerFifths, type JazzStyleId,
} from '../services/jazz';
import { OPUS_RIGS } from '../services/opus/orchestraRigs';
import { OpusRendererCore } from '../services/opus/opusRendererCore';
import { appendBlueLanternMicParams, BLUE_LANTERN_MIC_CHAIN, MF } from '../services/jazz/micChain';
import { evaluatePerformanceAt } from '../services/jazz/virtualBandDirector';
import { ORCHESTRA_PLAYKIT_LOOK_IDS, pickOrchestraLook } from '../services/opus/orchestraAvatarCast';
import { stringMidiToStringAndPos, trumpetMidiToValves } from '../services/opus/liveNoteTracker';

const MODERN_STOP_IDS: JazzStyleId[] = ['hard-bop', 'modal', 'bossa', 'spiritual', 'fusion', 'modern-jazz'];

describe('Blue Lantern 8.9 — Modern Jazz Harmony (1960–2026)', () => {
  it('parses all modern chord qualities, quartal So-What voicings, Tyner fifths, and modern charts across all 12 keys', () => {
    const dm11 = parseRoman('i11', 2); // Dm11
    assert.equal(dm11.quality, 'm11');
    const q = quartalVoicing(dm11, 62);
    // Exact Bill Evans "So What" stack: 4th, 4th, 4th, M3 (+5, +5, +5, +4)
    assert.equal(q.length, 5);
    assert.equal(q[1] - q[0], 5);
    assert.equal(q[2] - q[1], 5);
    assert.equal(q[3] - q[2], 5);
    assert.equal(q[4] - q[3], 4);

    const fLyd = parseRoman('IVmaj7#11', 0);
    assert.equal(fLyd.quality, 'maj7#11');
    const gSus = parseRoman('V13sus4', 0);
    assert.equal(gSus.quality, '13sus4');
    const gAlt = parseRoman('V7alt', 0);
    assert.equal(gAlt.quality, '7alt');

    const fifths = tynerFifths(dm11, 36);
    assert.equal(fifths.length, 2);
    assert.equal(fifths[1] - fifths[0], 7);

    const gj = gospelJazzVoicing(dm11, 62);
    assert.ok(gj.length >= 4);

    const allModernCharts = [
      ...MODAL_CHARTS, ...COLTRANE_CHARTS, ...HARD_BOP_CHARTS,
      ...BOSSA_CHARTS, ...FUSION_CHARTS, ...MODERN_JAZZ_CHARTS,
    ];
    for (const chart of allModernCharts) {
      for (let key = 0; key < 12; key++) {
        const bars = parseChart(chart, key);
        assert.ok(bars.length === 8 || bars.length === 16 || bars.length === 32, `unexpected length ${bars.length}`);
        for (const b of bars) {
          assert.equal(b.chords.reduce((s, x) => s + x.beats, 0), 4, chart);
        }
      }
    }
  });
});

describe('Blue Lantern 8.9 — Six Modern Stops & Full 1920–2026 Clock', () => {
  it('registers all 14 stops and travels chronologically from 1920 to 2026 across 24 UTC hours', () => {
    assert.equal(JAZZ_STYLE_IDS.length, 14);
    for (const id of MODERN_STOP_IDS) {
      assert.ok(JAZZ_STYLES[id], `missing style ${id}`);
    }
    const baseHour = 486_000;
    for (let h = 0; h < 24; h++) {
      const hour = baseHour + h;
      const stops = h < 6 ? NIGHT_STOPS : HOUR_STOPS;
      const tunes = planHour(hour);
      const last = tunes[tunes.length - 1];
      assert.ok(Math.abs(last.startSec + last.plan.durationSec - 3600) < 30, `hour ${h} ends at ${last.startSec + last.plan.durationSec}`);
      const order = tunes.map((t) => t.plan.style).filter((s) => s !== 'intermission');
      const firstSeen = stops.map((s) => order.indexOf(s.style));
      assert.ok(firstSeen.every((i) => i >= 0), `hour ${h} missing stops: ${stops.filter((_, k) => firstSeen[k] < 0).map((s) => s.style)}`);
      for (let k = 1; k < firstSeen.length; k++) {
        assert.ok(firstSeen[k] > firstSeen[k - 1], `hour ${h} stops out of order`);
      }
      const years = tunes.filter((t) => t.plan.year > 0).map((t) => t.plan.year);
      assert.ok(years[0] <= 1925, `hour ${h} starts at ${years[0]}`);
      assert.ok(years[years.length - 1] >= 1990, `hour ${h} ends at ${years[years.length - 1]}`);
      assert.equal(new Set(tunes.map((t) => t.plan.title)).size, tunes.length, `hour ${h} repeated a tune title`);
    }
  });

  it('composes all 6 modern stops with authentic instruments, Dilla lag on modern-jazz, and strict compass safety', () => {
    for (const id of MODERN_STOP_IDS) {
      const plan = planTune(2026 + id.length * 41, id);
      const composed = composeTune(plan);
      const st = JAZZ_STYLES[id];
      const rigs = new Set(composed.events.map((e) => e.rig));

      assert.ok(composed.events.length > 300, `${id} should produce rich multi-chair score`);
      assert.ok(rigs.has(st.bass.rig), `${id} missing bass rig ${st.bass.rig}`);
      assert.ok(rigs.has(st.comp.rig), `${id} missing comp rig ${st.comp.rig}`);
      assert.ok(rigs.has(st.lead), `${id} missing lead rig ${st.lead}`);

      for (const e of composed.events) {
        const spec = OPUS_RIGS[e.rig];
        assert.ok(e.note >= spec.floor && e.note <= spec.ceiling, `${id} ${e.rig} note ${e.note} out of [${spec.floor}, ${spec.ceiling}]`);
        assert.ok(Number.isFinite(e.at) && e.at >= 0 && e.at < plan.durationSec);
        assert.ok(e.holdSec > 0 && e.velocity > 0 && e.velocity <= 1);
      }
    }

    // Verify Dilla unquantized late snare backbeat on modern-jazz!
    const modPlan = planTune(202601, 'modern-jazz');
    const modScore = composeTune(modPlan);
    const beatSec = 60 / modPlan.bpm;
    const head = modPlan.sections.find((s) => s.kind === 'head')!;
    const snareBeats = modScore.events
      .filter((e) => e.rig === 'jzSnare' && e.at >= head.startBar * 4 * beatSec && e.at < (head.startBar + 4) * 4 * beatSec)
      .map((e) => (e.at / beatSec) % 4);
    const backbeats = snareBeats.filter((b) => (b > 0.95 && b < 1.2) || (b > 2.95 && b < 3.2));
    assert.ok(backbeats.length >= 4, 'Expected modern-jazz Dilla snare backbeats');
    const avgLag = backbeats.reduce((sum, b) => sum + (b - Math.round(b)), 0) / backbeats.length;
    assert.ok(avgLag > 0.03, `Expected Dilla late snare pocket (>+0.03 beats), got ${avgLag.toFixed(4)}`);
  });
});

describe('Blue Lantern 8.9 — Modern Jazz Real WASM Audio Render', () => {
  it('renders B3 Organ (hard-bop), Quartal Piano (modal), Suitcase Rhodes + GRAVIS Bass (fusion & modern-jazz) cleanly on plajah_audio.wasm', () => {
    const wasm = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
    const mod = new WebAssembly.Module(fs.readFileSync(wasm));
    for (const id of ['hard-bop', 'modal', 'bossa', 'fusion', 'modern-jazz'] as JazzStyleId[]) {
      const plan = planTune(9001, id);
      const score = tuneToOpusScore(plan);
      const head = plan.sections.find((s) => s.kind === 'head')!;
      const startSec = (head.startBar * 4 * 60) / plan.bpm;
      const core = new OpusRendererCore(mod, score, 22050, startSec, { venue: score.venue });
      const chunk = core.renderChunk(2.5);
      let sum = 0;
      let peak = 0;
      for (let k = 0; k < chunk.frames; k++) {
        assert.ok(Number.isFinite(chunk.left[k]) && Number.isFinite(chunk.right[k]), `${id} non-finite sample`);
        sum += chunk.left[k] ** 2;
        peak = Math.max(peak, Math.abs(chunk.left[k]), Math.abs(chunk.right[k]));
      }
      const rms = Math.sqrt(sum / chunk.frames);
      assert.ok(rms > 0.005, `${id} rendered too quiet: rms=${rms}`);
      assert.ok(peak < 1.0, `${id} clipped: peak=${peak}`);
    }
    // Verify pc helper stays exact
    assert.equal(pc(-1), 11);
  });
});

describe('Blue Lantern 8.9 & Opus 8.4 — Mic Modeling, Virtual Musician MD Feedback Loop, Photo Head Rigs & Live Instrument Mechanics', () => {
  it('wires native Rust/WASM MicField params (3400..3412) and vintage capsule voicing across Blue Lantern chairs', () => {
    const trumpetParams: Array<[number, number]> = [];
    const trpMic = appendBlueLanternMicParams('jzTrumpet', trumpetParams);
    assert.ok(trpMic && trpMic.nativeMicField, 'jzTrumpet should use native WASM MicField');
    assert.ok(trumpetParams.some(([id, v]) => id === MF.ON && v === 1), 'MF.ON should be enabled');
    assert.ok(trumpetParams.some(([id]) => id === MF.MIC_A), 'MF.MIC_A should be configured');

    const pianoParams: Array<[number, number]> = [];
    const pnoMic = appendBlueLanternMicParams('jzPiano', pianoParams);
    assert.ok(pnoMic && pnoMic.nativeMicField && (pnoMic.field?.micB ?? -1) >= 0, 'jzPiano should run stereo MicField pair');
    assert.ok(BLUE_LANTERN_MIC_CHAIN.jzBass && !BLUE_LANTERN_MIC_CHAIN.jzBass.nativeMicField, 'BANDSTAND upright bass uses matched capsule voicing');
  });

  it('builds Virtual Musician MD feedback plans that warm room climate and subtly vary live playthroughs while staying deterministic at salt 0', () => {
    const plan = planTune(777, 'hard-bop');
    const comp = composeTune(plan);
    const sA = tuneToOpusScore(plan, comp, 0);
    const sB = tuneToOpusScore(plan, comp, 0);
    const sLive = tuneToOpusScore(plan, comp, 987654);

    assert.ok(sA.performance && sB.performance && sLive.performance);
    assert.equal(sA.performance.mdRosterId, 'hez', 'Hard-bop organ set should cast Hezekiah Banks as MD');
    assert.deepEqual(sA.performance, sB.performance, 'salt=0 should stay 100% deterministic');
    assert.notEqual(sA.performance.climate.startTempC, sLive.performance.climate.startTempC, 'live salt should vary room temperature');
    assert.ok(sA.performance.cues.length >= 2, 'MD should emit live coaching cues across the tune');

    const early = evaluatePerformanceAt(sLive.performance, 'jzTrumpet', 1.0, sLive.durationSec, 'melody');
    const late = evaluatePerformanceAt(sLive.performance, 'jzTrumpet', sLive.durationSec * 0.9, sLive.durationSec, 'melody');
    assert.ok(late.tempC > early.tempC, 'Club air temperature should warm naturally over the set');
    assert.ok(late.pitchCents > early.pitchCents - 1.5, 'Warm air should shift horn thermal pitch naturally');
  });

  it('upgrades 100% of 34 musician look slots to photographic delighted turntable Head Rigs and maps exact trumpet valves & string stops', () => {
    for (let i = 0; i < ORCHESTRA_PLAYKIT_LOOK_IDS.length; i++) {
      const look = pickOrchestraLook(i, 'city-woman');
      assert.ok(look.head && look.head.tex, `Slot ${i} (${look.id}) must have an upgraded photographic head texture`);
      if (i !== 2) assert.notEqual(look.head.tex, 'city-woman.webp', `Slot ${i} should respect Vesper head exclusion`);
    }
    // Authentic Bb trumpet valve fingerings:
    // concert Bb4 (70, written C5) = open [0,0,0]; concert A4 (69, written B4) = v2 [0,1,0];
    // concert G4 (67, written A4) = v1+2 [1,1,0]; concert F#4 (66, written G#4) = v2+3 [0,1,1]!
    assert.deepEqual(trumpetMidiToValves(70), [0, 0, 0]);
    assert.deepEqual(trumpetMidiToValves(69), [0, 1, 0]);
    assert.deepEqual(trumpetMidiToValves(67), [1, 1, 0]);
    assert.deepEqual(trumpetMidiToValves(66), [0, 1, 1]);
    // Upright bass string mapping: E1 (28) -> string 0 pos 0; A1 (33) -> string 1 pos 0; G2 (43) -> string 3 pos 0; D3 (50) -> string 3 mid-neck
    assert.equal(stringMidiToStringAndPos(28, 'jzBass').stringIndex, 0);
    assert.equal(stringMidiToStringAndPos(33, 'jzBass').stringIndex, 1);
    assert.equal(stringMidiToStringAndPos(43, 'jzBass').stringIndex, 3);
    assert.ok(stringMidiToStringAndPos(50, 'jzBass').fingerPos > 0.45);
  });
});
