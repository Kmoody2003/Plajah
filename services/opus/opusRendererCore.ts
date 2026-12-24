// Opus 8.4 — Continuous-State Chunked WASM Orchestra Renderer (`OpusRendererCore`).
//
// Runs identically inside:
//   1. Browser Web Worker (`opusRender.worker.ts`) — ZERO UI thread load, ZERO audio-thread DSP!
//   2. Node.js offline verification & acoustic quality tests (`tests/opusEngine.test.ts`).
//
// Acoustic Realism Architecture (matching Plajah's `orch_demos.rs` performance discipline):
//   • 100% Real Plajah Flagship Instruments: ARCO (Cremonese deep-body bowed strings), AULOS
//     (physical woodwinds), CORNU (physical brass), LYRA (1926 Steinway & Salzedo Harp),
//     TONOS (1590 Venetian Archlute & plucked continuo), SOMA (1890 Leipzig calfskin timpani).
//   • Smart ARCO Section Pooling: Solo melody (`violin1`, or solo `cello`) runs on its own
//     single-instrument ARCO instance for true `orch_slur()` single-bow finger slurs, while
//     harmonic accompaniment strings (`violin2`/`viola`/`cello`/`contrabass`) route through one
//     shared ARCO String Quartet / Quintet ensemble (`orch.rs` DP `assign_sections`) so all
//     strings stay 100% real ARCO while keeping full-symphony RTF comfortably above real-time.
//   • Automatic Legato Bow/Breath Overlap (`+62 ms`): overlaps singing melodic intervals on
//     single-instrument ARCO/AULOS/CORNU chairs so `engine.rs` fires real `orch_slur()` instead
//     of detached MIDI re-triggering.
//   • Live Musical Conductor CC1 (`pa_set_mod_wheel`): analyzes every chair's musical phrases and
//     drives smooth bow-pressure / breath-pressure crescendo-diminuendo hairpins on every 256-sample
//     block (~5.3 ms) so every sustained note breathes like a human player.

import {
  ChamberAcousticsEngine,
  projectChairToHall,
  type ChairProjection,
} from './chamberAcoustics';
import { OPUS_RIGS } from './orchestraRigs';
import { hornAt, hornRng, isBreathingHorn, planHornNote, type HornFeel, type HornNoteShape } from './hornExpression';
import { LY } from '../melos/instruments/lyra/params';

/** The dynamic LYRA voices a note at (its velocity through the chair's velocity response). */
function hornDyn(h: { velSens: number }, velocity: number): number {
  return 0.7 + (Math.max(0, Math.min(1, velocity)) - 0.7) * h.velSens;
}
import { pickTake, MAX_SAMPLE_SLOTS, type SampledChair, type SampledChairs } from './sampledChairs';
import { AR, AU, CN, MT, orchestraNoteExpressionParams, type OrchestraFamily } from '../melos/instruments/orchestra/params';
import { CL } from '../melos/instruments/clavis/params';
import { appendBlueLanternMicParams } from '../jazz/micChain';
import { evaluatePerformanceAt, type VirtualBandPerformance } from '../jazz/virtualBandDirector';
import type {
  AcousticVenueId,
  OpusArticulation,
  OpusMovement,
  OpusNoteEvent,
  OpusRigId,
  OpusScore,
} from './types';

export interface SerializedOpusScore {
  id: string;
  seed: number;
  venue: AcousticVenueId;
  durationSec: number;
  movements: OpusMovement[];
  events: OpusNoteEvent[];
  /** Steady time (8.9 jazz): no conductor rubato or jitter; see `OpusScore.groove`. */
  groove?: boolean;
  hornFeel?: import('./hornExpression').HornFeel;
  performance?: VirtualBandPerformance;
}

export interface OpusRenderedChunk {
  left: Float32Array;
  right: Float32Array;
  startSec: number;
  durationSec: number;
  frames: number;
  sampleRate: number;
  activeRigs: OpusRigId[];
  chairLevels: Partial<Record<OpusRigId, number>>;
  movementIndex: number;
  dynamicEnergy: number;
  renderMs: number;
  rtf: number;
}

type WasmExports = Record<string, (...args: number[]) => number> & { memory: WebAssembly.Memory };

/** Recorded takes behind a chair (sampledChairs.ts): a second engine playing KERA voices. */
interface ChairKit {
  x: WasmExports;
  eng: number;
  spec: SampledChair;
  gain: number;
  rr: Map<number, number>;
  lenFrames: number[];
  /** Frame the kit engine has rendered up to; it sleeps (no render) between strokes. */
  syncedFrame: number;
  /** Last frame any sampled voice can still sound (incl. release). */
  busyUntil: number;
  maxRingFrames: number;
  mixL: Float32Array;
  mixR: Float32Array;
}

const MAX_PROP = 1024; // covers up to 21 ms front-to-back stage propagation delay + stereo ITD!
const BLOCK = 256;
const IDLE_RETIRE_SEC = 12;

// Every string voice (`violin1`, `violin2`, `viola`, `cello`) runs on its own dedicated physical
// 3D-CT Cremonese LYRA chair (3x faster than section chorus + zero pooling mud!), while explicit
// ensemble scores (`stringOrchestra`/`stringQuartet`/`contrabass`) run on un-chorused ARCO.
const POOLED_INNER_STRINGS = new Set<OpusRigId>([]);

/** How the 8.9 string sections differ from the symphony's (jazz scores only, see `jazzBow`). */
const JAZZ_BOW = {
  /** AR.TIGHTNESS: players of a section land within ~26 ms of each other (symphony desks: ~14 ms). */
  tightness: 0.55,
  /** AR.INTONATION: players sit within about ±4 cents of each other (symphony: ±3). */
  intonation: 0.34,
  /** AR.RELEASE: the bow leaves over ~90 ms (symphony: ~50 ms). */
  release: 0.55,
  /** Depth of the phrase hairpin, in units of the engine's dynamic. */
  swell: 0.13,
  /** AR.PORTAMENTO for an ordinary slurred note (the finger lands in ~20 ms) and for a slide (~130 ms). */
  finger: 0.1,
  slide: 0.42,
  /** Share of slurred 3rds-to-6ths on longer notes that get a slide. */
  slideChance: 0.4,
  /** The chair low-pass for these sections (Hz, soft to loud): out of the way of the body model. */
  airMinHz: 11000,
  airMaxHz: 15000,
  /** How much more of each room's early reflections and tail the sections get than a close-miked
   *  chair. Measured in the Blue Cellar the section sat 11 dB above its room sound (a spot-mic
   *  balance); a section heard as a section sits nearer 6 dB. The big rooms get less extra, so
   *  the band is not washed out. */
  roomSend: { 'blue-cellar': 1.8, 'crescent-dance-hall': 1.55, 'marquee-theatre': 1.4, 'starlight-ballroom': 1.3 } as Record<string, number>,
  /** AR.HAIR: bow-hair noise. AR.SYMPATHETIC: the open strings ringing along. */
  hair: 0.45,
  sympathetic: 0.7,
  /** AR.MAKER for one player alone (chamber scores): Stradivari, del Gesù, Brothers Amati viola, Montagnana cello. */
  soloMaker: { violin1: 1, violin2: 2, viola: 3, cello: 2 } as Partial<Record<string, number>>,
};
const DETACHED_ARTICS = new Set<string>(['staccato', 'spiccato', 'pizzicato', 'marcato', 'sforzando']);

/**
 * Lightweight stereo biquad used for per-chair concert-hall acoustic body & bell-radiation shaping.
 * Zero allocations in the audio loop; models real acoustic wooden bodies and flared brass bells
 * radiating into hall air (eliminating synthetic physical-model upper buzz and nasal glare!).
 */
class StereoBiquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private lx1 = 0; private lx2 = 0; private ly1 = 0; private ly2 = 0;
  private rx1 = 0; private rx2 = 0; private ry1 = 0; private ry2 = 0;
  private lastFreq = -1;

  setPeaking(sr: number, freq: number, q: number, gainDb: number): void {
    const f = Math.max(40, Math.min(sr * 0.44, freq));
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f) / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
    const a0 = 1 + alpha / A;
    this.b0 = (1 + alpha * A) / a0;
    this.b1 = (-2 * cw) / a0;
    this.b2 = (1 - alpha * A) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha / A) / a0;
    this.lastFreq = f;
  }

  setLowpass(sr: number, freq: number, q = 0.7071): void {
    const f = Math.max(400, Math.min(sr * 0.44, freq));
    if (Math.abs(f - this.lastFreq) < 18) return;
    this.lastFreq = f;
    const w0 = (2 * Math.PI * f) / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) * 0.5) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = ((1 - cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  processL(x: number): number {
    const y = this.b0 * x + this.b1 * this.lx1 + this.b2 * this.lx2 - this.a1 * this.ly1 - this.a2 * this.ly2;
    this.lx2 = this.lx1; this.lx1 = x;
    this.ly2 = this.ly1; this.ly1 = y;
    return y;
  }

  processR(x: number): number {
    const y = this.b0 * x + this.b1 * this.rx1 + this.b2 * this.rx2 - this.a1 * this.ry1 - this.a2 * this.ry2;
    this.rx2 = this.rx1; this.rx1 = x;
    this.ry2 = this.ry1; this.ry1 = y;
    return y;
  }
}

interface ChairAcousticProfile {
  bodyHz: number; bodyQ: number; bodyDb: number;
  tameHz: number; tameQ: number; tameDb: number;
  lpMinHz: number; lpMaxHz: number; lpQ: number;
  breathDepth: number; // subtle acoustic swell modulation depth from phrase curve
}

function acousticProfileForChair(id: OpusRigId): ChairAcousticProfile {
  // Warm, organic concert-hall acoustic finishing polish across all 38 Philharmonic chairs!
  switch (id) {
    case 'trumpet':
    case 'piccoloTrumpet':
      return { bodyHz: 780, bodyQ: 0.85, bodyDb: 1.4, tameHz: 3800, tameQ: 1.1, tameDb: -1.6, lpMinHz: 5600, lpMaxHz: 8800, lpQ: 0.70, breathDepth: 0.22 };
    case 'frenchHorn':
      return { bodyHz: 400, bodyQ: 0.80, bodyDb: 2.0, tameHz: 2600, tameQ: 1.1, tameDb: -1.4, lpMinHz: 3800, lpMaxHz: 6200, lpQ: 0.70, breathDepth: 0.24 };
    case 'trombone':
    case 'bassTrombone':
    case 'tuba':
      return { bodyHz: 320, bodyQ: 0.80, bodyDb: 2.0, tameHz: 2800, tameQ: 1.1, tameDb: -1.6, lpMinHz: 3800, lpMaxHz: 6200, lpQ: 0.70, breathDepth: 0.22 };
    case 'cello':
    case 'contrabass':
      return { bodyHz: 175, bodyQ: 0.78, bodyDb: 1.8, tameHz: 2800, tameQ: 1.15, tameDb: -2.2, lpMinHz: 3600, lpMaxHz: 6000, lpQ: 0.68, breathDepth: 0.24 };
    case 'viola':
      return { bodyHz: 230, bodyQ: 0.78, bodyDb: 1.7, tameHz: 3400, tameQ: 1.15, tameDb: -2.2, lpMinHz: 4400, lpMaxHz: 7000, lpQ: 0.68, breathDepth: 0.24 };
    case 'violin1':
    case 'violin2':
    case 'stringQuartet':
    case 'stringOrchestra':
    case 'spiccato':
    case 'pizzicato':
      // Preserve the Stradivari 2.4 kHz bridge-hill singing formant; tame upper bow-hair edge (~4.2 kHz)!
      return { bodyHz: 285, bodyQ: 0.78, bodyDb: 1.6, tameHz: 4200, tameQ: 1.15, tameDb: -2.4, lpMinHz: 5200, lpMaxHz: 8200, lpQ: 0.68, breathDepth: 0.24 };
    case 'piccolo':
    case 'flute':
      return { bodyHz: 620, bodyQ: 0.85, bodyDb: 1.6, tameHz: 3600, tameQ: 1.2, tameDb: -1.6, lpMinHz: 6400, lpMaxHz: 8800, lpQ: 0.70, breathDepth: 0.16 };
    case 'oboe':
    case 'englishHorn':
      return { bodyHz: 540, bodyQ: 0.85, bodyDb: 1.8, tameHz: 3100, tameQ: 1.2, tameDb: -1.8, lpMinHz: 5200, lpMaxHz: 7600, lpQ: 0.70, breathDepth: 0.24 };
    case 'clarinet':
    case 'bassClarinet':
      return { bodyHz: 440, bodyQ: 0.85, bodyDb: 2.0, tameHz: 2950, tameQ: 1.2, tameDb: -1.8, lpMinHz: 5000, lpMaxHz: 7200, lpQ: 0.70, breathDepth: 0.16 };
    case 'bassoon':
    case 'contrabassoon':
      return { bodyHz: 290, bodyQ: 0.85, bodyDb: 2.0, tameHz: 2300, tameQ: 1.2, tameDb: -1.8, lpMinHz: 3800, lpMaxHz: 5600, lpQ: 0.70, breathDepth: 0.16 };
    case 'symphonicChoir':
      return { bodyHz: 340, bodyQ: 0.80, bodyDb: 2.2, tameHz: 2900, tameQ: 1.2, tameDb: -1.6, lpMinHz: 4600, lpMaxHz: 7200, lpQ: 0.68, breathDepth: 0.18 };
    case 'concertGrand':
      return { bodyHz: 190, bodyQ: 0.75, bodyDb: 2.0, tameHz: 3800, tameQ: 1.1, tameDb: -0.8, lpMinHz: 11200, lpMaxHz: 13000, lpQ: 0.70, breathDepth: 0.0 };
    case 'fortepiano':
    case 'harpsichord':
    case 'celesta':
    case 'glockenspiel':
      return { bodyHz: 260, bodyQ: 0.80, bodyDb: 1.4, tameHz: 4400, tameQ: 1.1, tameDb: -1.0, lpMinHz: 10400, lpMaxHz: 12200, lpQ: 0.70, breathDepth: 0.0 };
    case 'pipeOrgan':
      return { bodyHz: 120, bodyQ: 0.75, bodyDb: 2.2, tameHz: 3500, tameQ: 1.1, tameDb: -1.2, lpMinHz: 10200, lpMaxHz: 11800, lpQ: 0.70, breathDepth: 0.06 };
    case 'cymbals':
    case 'tamTam':
    case 'triangle':
      return { bodyHz: 220, bodyQ: 0.80, bodyDb: 1.0, tameHz: 5200, tameQ: 1.1, tameDb: -1.4, lpMinHz: 11500, lpMaxHz: 13500, lpQ: 0.70, breathDepth: 0.0 };
    default:
      return { bodyHz: 185, bodyQ: 0.80, bodyDb: 1.4, tameHz: 3800, tameQ: 1.2, tameDb: -0.8, lpMinHz: 10800, lpMaxHz: 12200, lpQ: 0.70, breathDepth: 0.0 };
  }
}

interface PhraseArc {
  startSec: number;
  endSec: number;
  startDyn: number;
  peakDyn: number;
  peakFrac: number;
  endDyn: number;
}

interface PedalCue {
  at: number;
  down: boolean;
}

interface ActiveChair {
  id: OpusRigId;
  x: WasmExports;
  eng: number;
  isOrchestra: boolean;
  usesWasmModDyn: boolean;
  lastNoteEndSec: number;
  syncedFrame: number;
  nextVoiceId: number;
  proj: ChairProjection;
  profile: ChairAcousticProfile;
  eqBody: StereoBiquad;
  eqTame: StereoBiquad;
  eqRadLp: StereoBiquad;
  /** Blue Lantern studio microphone capsule gain trim (1.0 for Opus classical). */
  micGainTrim: number;
  /** Gentle vintage tube/ribbon mic preamp silk drive (0 for Opus classical). */
  preampDrive: number;
  breathGain: number;
  /** Struck percussion only: level of the latest stroke (the SOMA/METALLON engines move only
   *  ~5 dB between pp and ff, a real timpani 25-35 dB). 1 = mf. */
  strikeGain: number;
  strikeTarget: number;
  strikeFrame: number;
  // Per-chair one-pole distance air absorption state
  airStateL: number;
  airStateR: number;
  // Physical front-to-back stage propagation delay + stereo ITD ring buffer (up to 21 ms!)
  propBufL: Float32Array;
  propBufR: Float32Array;
  propIdx: number;
  lastArtic?: OpusArticulation;
  phrases: PhraseArc[];
  phraseCursor: number;
  pedalCues: PedalCue[];
  /** Recorded takes for this chair, when the score's player loaded them. */
  kit?: ChairKit;
  /** Breathing horn: the notes it is moving now, and the breath level it last played at. */
  /** `breath`: the physical sax/brass takes each note's breath live (LY.BREATH_EXPR); `velSens`
   *  and each voice's `dyn` turn the planned dB into the engine's dynamic. */
  horn?: { voices: Array<{ vid: number; shape: HornNoteShape; dyn: number }>; db: number; breath: boolean; velSens: number };
  /** A bowed section in a jazz score (`hornFeel`): players' mode in the engine, a wide section
   *  on the stand, and deeper swells. Never set for Opus scores. */
  jazzBow?: boolean;
  /** AR.PORTAMENTO as last sent to a jazz string section. */
  jazzPort?: number;
  /** Extra room send of a jazz string section (JAZZ_BOW.roomSend). */
  jazzRoom?: number;
  /** Human ARCO bow-arm state: tracks active note messa di voce bloom, sound-point drift & leap lean. */
  arcoBow?: {
    noteStart: number;
    noteHold: number;
    noteMidi: number;
    prevMidi: number;
    activeVid: number;
    scoopCents: number;
    scoopSec: number;
    baseBowPos: number;
    lastBowPos: number;
    smoothDyn: number;
  };
  pedalCursor: number;
}

interface ScheduledOpusEvent extends OpusNoteEvent {
  /** Underlying WASM chair that renders this note (may pool inner strings into ARCO ensemble). */
  engineRig: OpusRigId;
  /** Wind and brass (scores with `hornFeel`): how the player moves this note once it sounds. */
  horn?: HornNoteShape;
}

/** Pitch-bend range on breathing horns (semitones): room for a fall-off. */
const HORN_BEND_SEMIS = 4;

/** Plan every wind/brass note's vibrato, scoop, fall and breath (deterministic from the seed). */
function assignHornShapes(events: ScheduledOpusEvent[], feel: HornFeel, seed: number): void {
  const byChair = new Map<OpusRigId, number[]>();
  events.forEach((e, i) => {
    if (!isBreathingHorn(e.engineRig)) return;
    const list = byChair.get(e.engineRig);
    if (list) list.push(i); else byChair.set(e.engineRig, [i]);
  });
  for (const idx of byChair.values()) {
    // phrases: runs of notes with less than 0.3 s of air between them
    const phraseOf: number[] = [];
    const bounds: Array<[number, number]> = [];
    let pStart = 0;
    let reach = -1;
    for (let k = 0; k < idx.length; k++) {
      const e = events[idx[k]];
      if (k > 0 && e.at - reach > 0.3) { bounds.push([pStart, k - 1]); pStart = k; }
      phraseOf.push(bounds.length);
      reach = Math.max(reach, e.at + e.holdSec);
    }
    bounds.push([pStart, idx.length - 1]);
    let prevEnd = -99;
    for (let k = 0; k < idx.length; k++) {
      const e = events[idx[k]];
      let nextAt = 1e9;
      for (let j = k + 1; j < idx.length; j++) {
        const n = events[idx[j]];
        if (n.at > e.at + 0.01) { nextAt = n.at; break; }
      }
      const [a, b] = bounds[phraseOf[k]];
      const t0 = events[idx[a]].at;
      const t1 = events[idx[b]].at + events[idx[b]].holdSec;
      const r = hornRng((seed ^ Math.imul(idx[k] + 1, 0x9e3779b1)) >>> 0);
      e.horn = planHornNote(e.rig, {
        at: e.at,
        hold: e.holdSec,
        velocity: e.velocity,
        gapBefore: e.at - prevEnd,
        gapAfter: nextAt - (e.at + e.holdSec),
        phrasePos: b > a ? (e.at - t0) / Math.max(0.05, t1 - t0) : 0,
        phraseSec: t1 - t0,
      }, feel, r);
      prevEnd = Math.max(prevEnd, e.at + e.holdSec);
    }
  }
}

function isChamberScore(score: SerializedOpusScore): boolean {
  const uniqueRigs = new Set(score.movements.flatMap((m) => m.rigs));
  if (uniqueRigs.size === 0) {
    for (const e of score.events) uniqueRigs.add(e.rig);
  }
  return uniqueRigs.size <= 5 && !uniqueRigs.has('trumpet') && !uniqueRigs.has('trombone') && !uniqueRigs.has('tuba');
}

function hashUnit(seed: number, i: number): number {
  let x = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

/**
 * Determine which underlying WASM chair renders each logical orchestral chair.
 * - `violin1` (14-Violin Section in orchestra / Concertmaster solo in chamber) and `cello`
 *   (10-Cello Section in orchestra / Solo Cello in chamber) ALWAYS keep their own dedicated
 *   single-instrument ARCO section chair so BOTH lead melodies AND expressive cello lines
 *   perform TRUE multi-player section legato slurs (`ArcoVoice::slur()`), live bow-pressure
 *   hairpins (`AR.MOD_DYN = 1`), and independent block-accurate articulations!
 * - Inner accompaniment strings (`violin2`, `viola`, `contrabass`) route onto the lush
 *   Philharmonic `stringOrchestra` (or `stringQuartet` in chamber mode), keeping full 48 kHz
 *   symphonies well above 2.0× real-time headroom!
 */
function buildRigRouting(events: OpusNoteEvent[], chamberMode: boolean): Map<OpusRigId, OpusRigId> {
  const present = new Set<OpusRigId>();
  for (const e of events) present.add(e.rig);

  const innerCount = (['violin2', 'viola', 'contrabass'] as OpusRigId[]).filter((r) => present.has(r)).length;
  const route = new Map<OpusRigId, OpusRigId>();

  if (innerCount <= 1) {
    for (const r of present) route.set(r, r);
    return route;
  }

  const ensembleRig: OpusRigId = chamberMode && !present.has('contrabass') ? 'stringQuartet' : 'stringOrchestra';
  for (const r of present) {
    if (POOLED_INNER_STRINGS.has(r)) {
      route.set(r, ensembleRig);
    } else {
      route.set(r, r);
    }
  }
  return route;
}

/**
 * Shared Conductor Elastic Rubato Baton: smoothly breathes time across 4.5 s musical phrases
 * identically for EVERY chair in the orchestra (so strings, winds, brass & piano breathe together
 * as one living ensemble — zero amateur drift!).
 */
function conductorRubatoSec(t: number, seed: number, strength: number): number {
  const phase = (seed & 0xff) * 0.025;
  // Gentle 4.8s phrase push-and-pull + 11.5s broader architectural breathing
  return strength * (0.022 * Math.sin(t * 1.31 + phase) + 0.016 * Math.sin(t * 0.54 + phase * 1.7));
}

/**
 * Prepare any score (masterwork, Mutopia/OpenScore .mxl/.mid, or generative symphony) for
 * warm, breathing, conservatory-grade Philharmonic playback:
 *   1. Shared Conductor Elastic Rubato Baton (whole orchestra breathes together across phrases).
 *   2. Automatic Conservatory Articulation Inference (legato / detache / spiccato / staccato /
 *      marcato / sforzando / sul-tasto) whenever explicit markings are omitted.
 *   3. Automatic +64 ms legato note overlap on dedicated sections (`violin1`, `cello`, winds,
 *      brass, choir) so `engine.rs` fires true single-bow / single-breath `orch_slur()`.
 *   4. Automatic Syncopated Concert Grand Piano Pedaling (`CL.PEDAL`) keyed to harmonic bass changes.
 *   5. Rich wide per-section physical CC1 (`mod_wheel`) bow & breath-pressure phrase hairpins.
 */
function prepareExpressiveScore(score: SerializedOpusScore, chamberMode: boolean): {
  events: ScheduledOpusEvent[];
  phrasesByRig: Map<OpusRigId, PhraseArc[]>;
  pedalByRig: Map<OpusRigId, PedalCue[]>;
  routing: Map<OpusRigId, OpusRigId>;
} {
  const routing = buildRigRouting(score.events, chamberMode);
  const byLogicalRig = new Map<OpusRigId, ScheduledOpusEvent[]>();
  const all: ScheduledOpusEvent[] = [];

  // Subtle conductor rubato depth (richer in chamber/piano works, poised in full symphonies)
  const rubatoStrength = chamberMode ? 0.95 : 0.72;

  for (let i = 0; i < score.events.length; i++) {
    const src = score.events[i];
    const engineRig = routing.get(src.rig) ?? src.rig;
    const isPerc = OPUS_RIGS[engineRig].section === 'Percussion';
    // Groove scores (8.9 jazz) keep strict time: their swing and pocket are already in the notes.
    const rubato = score.groove ? 0 : conductorRubatoSec(src.at, score.seed, rubatoStrength);
    // Virtual Musician + MD live feedback-loop micro-pocket & per-playthrough organic breath!
    const perfSample = score.performance
      ? evaluatePerformanceAt(score.performance, src.rig, src.at, score.durationSec, src.role)
      : null;
    const perfSeed = score.performance
      ? ((score.seed ^ Math.imul(score.performance.performanceSalt, 0x9e3779b1)) >>> 0)
      : score.seed;
    const perfJitter = score.performance
      ? (hashUnit(perfSeed, i * 3 + 7) - 0.5) * (isPerc ? 0.0024 : 0.0044)
      : 0;
    const perfTiming = perfSample ? perfSample.timingShiftSec + perfJitter : 0;
    const perfVel = perfSample ? (0.55 + 0.45 * perfSample.dynScale) : 1.0;
    // Natural human micro-breath (±2.4 ms subtle organic desk feel — warm, never robotic!)
    const tJitter = isPerc || score.groove ? perfTiming : (hashUnit(score.seed, i * 2) - 0.5) * 0.0048;
    const vJitter = (1 + (hashUnit(perfSeed, i * 2 + 1) - 0.5) * 0.06) * perfVel;

    // Conductor role-aware orchestral balancing: melody sings effortlessly, inner voices glow warmly,
    // and brass sits inside its noble golden linear headroom!
    let roleScale = 1.0;
    // Caps only stop runaway velocities; the score's own pp..fff span must survive intact
    // (Phase 3: the old 0.14 floor and 0.78-0.90 caps left strings 2-5 dB between pp and ff).
    let velCap = 0.97;
    if (src.role === 'melody') {
      roleScale = 1.05;
      velCap = 1.0;
    } else if (src.role === 'accompaniment' || src.role === 'harmony') {
      roleScale = 0.90;
      velCap = 0.92;
    } else if (src.role === 'brass' || OPUS_RIGS[engineRig].engine === 'cornu') {
      roleScale = 0.92;
      velCap = 0.95;
    }

    const ev: ScheduledOpusEvent = {
      ...src,
      engineRig,
      at: Math.max(0, src.at + rubato + tJitter),
      velocity: Math.max(0.04, Math.min(velCap, src.velocity * roleScale * vJitter)),
      holdSec: Math.max(0.06, src.holdSec),
    };
    all.push(ev);
    let bucket = byLogicalRig.get(src.rig);
    if (!bucket) {
      bucket = [];
      byLogicalRig.set(src.rig, bucket);
    }
    bucket.push(ev);
  }

  // Pass 1: Musical phrasing, conservatory articulation inference & true section legato overlap!
  const pedalByRig = new Map<OpusRigId, PedalCue[]>();

  for (const [logicalRig, list] of byLogicalRig.entries()) {
    const engineRig = routing.get(logicalRig) ?? logicalRig;
    const spec = OPUS_RIGS[engineRig];
    const isSustainedLyra = spec.engine === 'lyra' && engineRig !== 'pedalHarp' && !spec.plucked;
    const isOrchLine = spec.engine === 'arco' || spec.engine === 'aulos' || spec.engine === 'cornu' || spec.engine === 'chorus' || isSustainedLyra;
    const isPiano = engineRig === 'concertGrand' || engineRig === 'fortepiano';
    if ((!isOrchLine && !isPiano) || list.length < 2) continue;

    list.sort((a, b) => a.at - b.at || a.note - b.note);

    // 1a. Phrase-aware dynamic arching, agogic apex linger & tender cadence taper
    let pStart = 0;
    while (pStart < list.length) {
      let pEnd = pStart;
      let maxNote = list[pStart].note;
      while (pEnd + 1 < list.length) {
        const cur = list[pEnd];
        const nxt = list[pEnd + 1];
        if (nxt.at - (cur.at + cur.holdSec) > 0.34 || nxt.at - list[pStart].at > 6.0) break;
        pEnd++;
        if (nxt.note > maxNote) maxNote = nxt.note;
      }
      const pLen = pEnd - pStart + 1;
      if (pLen >= 3) {
        for (let k = pStart; k <= pEnd; k++) {
          const frac = (k - pStart) / (pLen - 1);
          // Warm human musical arch: crescendo into phrase apex, tender breath taper at phrase end
          const arch = 0.89 + 0.17 * Math.sin(frac * Math.PI);
          const apexLift = list[k].note >= maxNote - 1 && list[k].role === 'melody' ? 1.07 : 1.0;
          const endTaper = k === pEnd ? 0.84 : k === pEnd - 1 ? 0.93 : 1.0;
          const cap = list[k].role === 'brass' ? 0.95 : 1.0;
          list[k].velocity = Math.max(0.04, Math.min(cap, list[k].velocity * arch * apexLift * endTaper));
          if (apexLift > 1.0 && !DETACHED_ARTICS.has(list[k].articulation ?? '')) {
            list[k].holdSec += 0.018;
          }
        }
      }
      pStart = pEnd + 1;
    }

    // 1b. Syncopated Concert Grand Piano Pedaling (`CL.PEDAL` changes cleanly on every bass harmony!)
    if (isPiano) {
      const cues: PedalCue[] = [];
      let lastChangeAt = -10;
      let lastBassPc = -1;
      const isConcert = engineRig === 'concertGrand';
      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const isBassAnchor = ev.note <= (isConcert ? 57 : 54);
        const dt = ev.at - lastChangeAt;
        const pc = ((Math.round(ev.note) % 12) + 12) % 12;
        if ((isBassAnchor && dt >= 0.24 && (pc !== lastBassPc || dt >= 1.15)) || dt >= 2.2) {
          // Classic syncopated concert pedaling: lift dampers right at chord onset to clear old resonance,
          // then smoothly depress damper pedal 38 ms later to catch the new chord in full sympathetic bloom!
          if (lastChangeAt >= 0) {
            cues.push({ at: Math.max(0, ev.at - 0.015), down: false });
          }
          if (ev.holdSec >= 0.14) {
            cues.push({ at: ev.at + 0.038, down: true });
          }
          lastChangeAt = ev.at;
          lastBassPc = pc;
        }
      }
      // Lift pedal cleanly at end of piano line
      const lastEv = list[list.length - 1];
      if (lastEv) {
        cues.push({ at: lastEv.at + lastEv.holdSec + 0.35, down: false });
      }
      if (cues.length > 0) pedalByRig.set(engineRig, cues);
      continue;
    }

    // 1c. Automatic Conservatory Articulation Inference & True Section Legato Overlap!
    if (engineRig === 'pizzicato' || engineRig === 'spiccato') continue;
    const isPooledStrings = engineRig === 'stringQuartet' || engineRig === 'stringOrchestra';
    const overlapSec = isPooledStrings ? 0.042 : 0.068;

    for (let i = 0; i < list.length; i++) {
      const cur = list[i];
      const prev = i > 0 ? list[i - 1] : null;
      const next = i < list.length - 1 ? list[i + 1] : null;
      const gapBefore = prev ? cur.at - (prev.at + prev.holdSec) : 1.0;
      const gapAfter = next ? next.at - (cur.at + cur.holdSec) : 0.5;
      const dtNext = next ? next.at - cur.at : 1.0;

      // Infer natural orchestral articulation when not explicitly engraved in score
      if (!cur.articulation) {
        if (cur.velocity >= 0.78 && gapBefore >= 0.14 && cur.holdSec >= 0.16) {
          cur.articulation = spec.engine === 'cornu' ? 'sforzando' : 'marcato';
        } else if (cur.holdSec < 0.145 && gapAfter > 0.03) {
          cur.articulation = spec.engine === 'arco' ? 'spiccato' : 'staccato';
        } else if (cur.velocity <= 0.34 && cur.holdSec >= 0.95 && spec.engine === 'arco') {
          cur.articulation = 'sul-tasto';
        } else if (cur.holdSec < 0.25 && gapAfter > 0.045) {
          cur.articulation = 'detache';
        } else {
          cur.articulation = 'legato';
        }
      }

      // Connect legato phrases with genuine bow/breath overlap so WASM `orch_slur()` fires!
      if (next && !DETACHED_ARTICS.has(cur.articulation) && !DETACHED_ARTICS.has(next.articulation ?? '')) {
        const semi = Math.abs(next.note - cur.note);
        if (dtNext >= 0.055 && gapAfter <= 0.13 && semi >= 1 && semi <= 12) {
          const slurredHold = dtNext + overlapSec;
          if (slurredHold > cur.holdSec) cur.holdSec = slurredHold;
        }
      }
    }
  }

  // Re-sort combined timeline after conductor rubato & phrasing
  all.sort((a, b) => a.at - b.at || a.note - b.note);

  // Pass 1b: Deduplicate identical simultaneous MIDI pitches inside pooled inner strings
  const deduped: ScheduledOpusEvent[] = [];
  const lastPoolNote = new Map<string, ScheduledOpusEvent>();
  for (const ev of all) {
    if (ev.engineRig === 'stringQuartet' || ev.engineRig === 'stringOrchestra') {
      const key = `${ev.engineRig}:${ev.note}`;
      const prev = lastPoolNote.get(key);
      if (prev && ev.at - prev.at < 0.04) {
        prev.velocity = Math.max(prev.velocity, ev.velocity);
        prev.holdSec = Math.max(prev.holdSec, (ev.at + ev.holdSec) - prev.at);
        continue;
      }
      lastPoolNote.set(key, ev);
    }
    deduped.push(ev);
  }

  // Pass 2: Build rich wide per-section CC1 phrase hairpins (pp -> mf -> ff -> tender taper)
  const byEngineRig = new Map<OpusRigId, ScheduledOpusEvent[]>();
  for (const ev of deduped) {
    let list = byEngineRig.get(ev.engineRig);
    if (!list) {
      list = [];
      byEngineRig.set(ev.engineRig, list);
    }
    list.push(ev);
  }

  const phrasesByRig = new Map<OpusRigId, PhraseArc[]>();
  for (const [rig, list] of byEngineRig.entries()) {
    const eng = OPUS_RIGS[rig].engine;
    const isSustainedLyra = eng === 'lyra' && rig !== 'pedalHarp' && !OPUS_RIGS[rig].plucked;
    const struckMetal = eng === 'metallon' && OPUS_RIGS[rig].plucked; // jazz ride/hat/crash: no swells
    if ((eng !== 'arco' && eng !== 'aulos' && eng !== 'cornu' && eng !== 'chorus' && eng !== 'metallon' && !isSustainedLyra) || struckMetal) continue;

    const arcs: PhraseArc[] = [];
    let idx = 0;
    while (idx < list.length) {
      const startSec = list[idx].at;
      let endSec = list[idx].at + list[idx].holdSec;
      let maxVel = list[idx].velocity;
      let peakTime = startSec + list[idx].holdSec * 0.5;
      let sumVel = list[idx].velocity;
      let count = 1;
      let maxPitch = list[idx].note;

      let j = idx + 1;
      while (j < list.length) {
        const n = list[j];
        const gap = n.at - endSec;
        const span = (n.at + n.holdSec) - startSec;
        if (gap > 0.40 || span > 6.4) break;
        endSec = Math.max(endSec, n.at + n.holdSec);
        sumVel += n.velocity;
        count++;
        if (n.velocity > maxVel + 0.03 || (n.note > maxPitch && n.velocity >= maxVel - 0.06)) {
          maxVel = Math.max(maxVel, n.velocity);
          maxPitch = Math.max(maxPitch, n.note);
          peakTime = n.at + Math.min(0.50, n.holdSec * 0.55);
        }
        j++;
      }

      const avgVel = sumVel / count;
      const span = Math.max(0.25, endSec - startSec);
      const peakFrac = Math.max(0.25, Math.min(0.78, (peakTime - startSec) / span));
      // Expressive messa di voce hairpin: blooms genuinely from soft start into radiant climax!
      // The arc follows the written level: a pp phrase stays pp with a small swell, an ff phrase
      // starts loud. (The old floors and +0.18 minimum swell pinned every phrase to 0.57-0.76.)
      const baseDyn = Math.max(0.05, Math.min(0.92, avgVel * 0.92));
      const peakDyn = Math.min(1.0, Math.max(baseDyn + 0.06, maxVel * 1.04 + 0.03));
      const endDyn = Math.max(0.04, baseDyn * 0.78);

      if (score.hornFeel && eng === 'arco' && rig !== 'pizzicato' && rig !== 'spiccato') {
        // 8.9 string sections phrase like a dance-band section: a real hairpin over each phrase
        // (about 5 dB with the bow's own response), cresting late so it leans into the next chord.
        const swell = JAZZ_BOW.swell * (span >= 2.4 ? 1 : span / 2.4);
        arcs.push({
          startSec, endSec: endSec + 0.28,
          startDyn: Math.max(0.05, baseDyn - 0.25 * swell),
          peakDyn: Math.min(1.0, Math.max(peakDyn, baseDyn + swell)),
          peakFrac: Math.max(0.5, Math.min(0.8, peakFrac + 0.12)),
          endDyn: Math.max(0.04, baseDyn * 0.74),
        });
        idx = j;
        continue;
      }
      arcs.push({ startSec, endSec: endSec + 0.28, startDyn: baseDyn, peakDyn, peakFrac, endDyn });
      idx = j;
    }
    phrasesByRig.set(rig, arcs);
  }

  return { events: deduped, phrasesByRig, pedalByRig, routing };
}

/** Smooth S-curve dynamics arc matching `rust/plajah-audio/src/orch_demos.rs::arc`. */
function evaluatePhraseCC1(chair: ActiveChair, sec: number): number {
  const arcs = chair.phrases;
  if (arcs.length === 0) return 0.62;

  let c = chair.phraseCursor;
  if (c >= arcs.length) c = arcs.length - 1;
  while (c > 0 && sec < arcs[c].startSec) c--;
  while (c < arcs.length - 1 && sec > arcs[c].endSec) c++;
  chair.phraseCursor = c;

  const p = arcs[c];
  if (sec <= p.startSec) return p.startDyn;
  if (sec >= p.endSec) return p.endDyn;

  const x = (sec - p.startSec) / Math.max(0.05, p.endSec - p.startSec);
  let dyn: number;
  if (x < p.peakFrac) {
    const u = x / Math.max(0.05, p.peakFrac);
    dyn = p.startDyn + (p.peakDyn - p.startDyn) * (u * u * (3 - 2 * u));
  } else {
    const u = (x - p.peakFrac) / Math.max(0.05, 1 - p.peakFrac);
    dyn = p.peakDyn + (p.endDyn - p.peakDyn) * (u * u * (3 - 2 * u));
  }
  // Subtle organic breath/bow undulation (~0.35 Hz) so long tones never freeze statically
  const breath = Math.sin(sec * 2.15 + p.startSec) * 0.032 * (0.35 + 0.65 * dyn);
  return Math.max(0.04, Math.min(1.0, dyn + breath));
}

/**
 * Pre-rendered audio placed on a score's timeline: `channels` (1 or 2, channel-major) at their own
 * `sampleRate`, starting at score time `startSec`. Mixed after the hall, so it is heard exactly where
 * the score says, whatever the playback device does (underruns move band and stem together).
 */
export interface AudioStem {
  startSec: number;
  sampleRate: number;
  channels: Float32Array[];
  /** Linear gain (default 1). */
  gain?: number;
}

function mixStem(stem: AudioStem, left: Float32Array, right: Float32Array, startSec: number, sr: number): void {
  const L = stem.channels[0];
  const R = stem.channels[1] ?? L;
  if (!L?.length) return;
  const g = stem.gain ?? 1;
  const ratio = stem.sampleRate / sr;
  const n = left.length;
  // position in the stem (its frames) of this chunk's first sample
  const p0 = (startSec - stem.startSec) * stem.sampleRate;
  if (p0 + n * ratio < 0 || p0 >= L.length) return;
  for (let i = 0; i < n; i++) {
    const p = p0 + i * ratio;
    if (p < 0) continue;
    const k = p | 0;
    if (k + 1 >= L.length) break;
    const f = p - k;
    left[i] += (L[k] + (L[k + 1] - L[k]) * f) * g;
    right[i] += (R[k] + (R[k + 1] - R[k]) * f) * g;
  }
}

export class OpusRendererCore {
  readonly sampleRate: number;
  private readonly mod: WebAssembly.Module;
  private readonly score: SerializedOpusScore;
  private readonly events: ScheduledOpusEvent[];
  private readonly phrasesByRig: Map<OpusRigId, PhraseArc[]>;
  private readonly pedalByRig: Map<OpusRigId, PedalCue[]>;
  private readonly routing: Map<OpusRigId, OpusRigId>;
  private readonly hall: ChamberAcousticsEngine;
  private readonly chairs = new Map<OpusRigId, ActiveChair>();
  private readonly chamberMode: boolean;
  private readonly samples: SampledChairs | undefined;
  /** Pre-rendered audio laid on the score's own clock (8.9: the singer). */
  private readonly stems: AudioStem[];

  private cursorFrame: number;
  private nextEventIdx = 0;
  private disposed = false;

  // Zero-allocation per-block mixing buffers
  private readonly dryL = new Float32Array(BLOCK);
  private readonly dryR = new Float32Array(BLOCK);
  private readonly wetL = new Float32Array(BLOCK);
  private readonly wetR = new Float32Array(BLOCK);
  private readonly mixOutL = new Float32Array(BLOCK);
  private readonly mixOutR = new Float32Array(BLOCK);

  constructor(
    wasmModule: WebAssembly.Module,
    score: SerializedOpusScore,
    sampleRate: number,
    startSec = 0,
    opts: { venue?: AcousticVenueId; hallMix?: number; roomAir?: boolean; samples?: SampledChairs; stems?: AudioStem[] } = {},
  ) {
    this.mod = wasmModule;
    this.samples = opts.samples;
    this.stems = opts.stems ?? [];
    this.score = score;
    this.sampleRate = sampleRate;
    this.chamberMode = isChamberScore(score);

    const prepared = prepareExpressiveScore(score, this.chamberMode);
    this.events = prepared.events;
    this.phrasesByRig = prepared.phrasesByRig;
    this.pedalByRig = prepared.pedalByRig;
    this.routing = prepared.routing;
    if (score.hornFeel) assignHornShapes(this.events, score.hornFeel, score.seed);

    this.venueId = opts.venue ?? score.venue;
    this.hall = new ChamberAcousticsEngine({
      sampleRate,
      venue: opts.venue ?? score.venue,
      // 8.9 Blue Lantern (`score.groove`) is a 4–6 piece jazz combo in dry clubs; lift nominal
      // drive + gentle stereo broadcast glue so channel loudness matches Pulse 8.3 without altering
      // Opus 8.4 classical dynamics!
      masterGain: this.score.groove ? 4.2 : (this.chamberMode ? 1.20 : 1.14),
      hallMix: opts.hallMix ?? 1.0,
      roomAir: opts.roomAir ?? true,
      broadcastGlue: Boolean(this.score.groove),
    });

    // Mid-work join: silently pre-roll 1.5 s so sustained strings and the 16-ch hall bloom smoothly!
    const clampedStart = Math.max(0, Math.min(score.durationSec, startSec));
    const preRollSec = clampedStart >= 1.8 ? 1.5 : 0;
    const renderOriginSec = clampedStart - preRollSec;
    this.cursorFrame = Math.round(renderOriginSec * sampleRate);

    this.nextEventIdx = this.events.findIndex((e) => e.at >= renderOriginSec - 1e-6);
    if (this.nextEventIdx < 0) this.nextEventIdx = this.events.length;

    // Pre-instantiate opening chairs (builds ARCO/CLAVIS FFTs once at init, not during chunk 0!)
    const warmUntil = renderOriginSec + 6.0;
    for (let i = this.nextEventIdx; i < this.events.length; i++) {
      const e = this.events[i];
      if (e.at > warmUntil) break;
      this.ensureChair(e.engineRig, renderOriginSec);
    }

    if (preRollSec > 0) {
      for (const e of this.events) {
        if (e.at >= renderOriginSec) break;
        const left = e.at + e.holdSec - renderOriginSec;
        if (left < 0.6) continue;
        const chair = this.ensureChair(e.engineRig, renderOriginSec);
        const vid = chair.nextVoiceId++;
        chair.x.pa_schedule_note_on(chair.eng, e.note, e.velocity * 0.85, vid, this.cursorFrame);
        if (chair.horn && e.horn) chair.horn.voices.push({ vid, shape: e.horn, dyn: hornDyn(chair.horn, e.velocity * 0.85) });
        chair.x.pa_schedule_note_off(chair.eng, vid, Math.round((e.at + e.holdSec) * sampleRate));
        chair.lastNoteEndSec = Math.max(chair.lastNoteEndSec, e.at + e.holdSec);
      }
      this.renderChunk(preRollSec);
    }
  }

  get currentTimeSec(): number {
    return this.cursorFrame / this.sampleRate;
  }

  get isFinished(): boolean {
    return this.currentTimeSec >= this.score.durationSec;
  }

  /** The room in use, for the jazz string sections' room send. */
  private venueId: AcousticVenueId | undefined;

  setVenue(venueId: AcousticVenueId): void {
    this.venueId = venueId;
    for (const ch of this.chairs.values()) if (ch.jazzBow) ch.jazzRoom = JAZZ_BOW.roomSend[venueId] ?? 1.3;
    this.hall.setVenue(venueId);
  }

  setAcousticOptions(opts: { hallMix?: number; roomAir?: boolean }): void {
    this.hall.setOptions(opts);
  }

  private movementIndexAt(sec: number): number {
    const movs = this.score.movements;
    for (let i = 0; i < movs.length; i++) {
      if (sec >= movs[i].at - 0.1 && sec < movs[i].end) return i;
    }
    return Math.max(0, movs.length - 1);
  }

  private ensureChair(id: OpusRigId, nowSec: number): ActiveChair {
    let chair = this.chairs.get(id);
    if (chair) return chair;

    const spec = OPUS_RIGS[id];
    const inst = new WebAssembly.Instance(this.mod, {});
    const x = inst.exports as unknown as WasmExports;
    const eng = x.pa_create(this.sampleRate);
    x.pa_set_layout(eng, 0); // stereo
    // 8.9 string sections sit centred in their own engine: the players' own seats spread the
    // section, and the stand position below (`proj`) places it. The engine's position pan is close
    // to hard left/right for the bowed sound but leaves the deep body where it was, which put the
    // two against each other (violas: left and right 40-66 % out of phase).
    const jazzBow = Boolean(this.score.hornFeel) && spec.engine === 'arco' && id !== 'pizzicato' && id !== 'spiccato';
    x.pa_set_position(eng, jazzBow ? 0 : spec.stageX * 0.55, 0.08, -spec.stageDepth);

    const params = spec.buildParams({ chamber: this.chamberMode });
    // Blue Lantern 8.9 (`score.groove`): route every chair through Plajah's in-model studio
    // microphone locker (`micfield.rs`, param block 3400..3412) + matched capsule/preamp voicing!
    const micCh = this.score.groove ? appendBlueLanternMicParams(id, params) : null;
    for (let i = 0; i < params.length; i++) {
      x.pa_set_param(eng, params[i][0], params[i][1]);
    }
    x.pa_reset_transport(eng, this.cursorFrame);
    x.pa_clear_schedule(eng);

    const isSustainedLyra = spec.engine === 'lyra' && id !== 'pedalHarp' && !spec.plucked;
    const isOrchestra =
      spec.engine === 'arco' ||
      spec.engine === 'aulos' ||
      spec.engine === 'cornu' ||
      spec.engine === 'chorus' ||
      (spec.engine === 'metallon' && !spec.plucked) ||
      isSustainedLyra;
    // Real physical MOD_DYN hairpins across ARCO/AULOS/CORNU/CHORUS/METALLON; LYRA uses smooth
    // acoustic breath/bow swell + subtle human vibrato bloom (`pa_set_mod_wheel` kept gentle!)
    const usesWasmModDyn =
      isOrchestra && !isSustainedLyra && id !== 'pizzicato' && id !== 'spiccato';
    const phrases = this.phrasesByRig.get(id) ?? [];
    const pedalCues = this.pedalByRig.get(id) ?? [];
    let pedalCursor = 0;
    while (pedalCursor < pedalCues.length && pedalCues[pedalCursor].at < nowSec) {
      pedalCursor++;
    }
    // 8.9 strings: the chair's dynamic low-pass (5-8 kHz on a violin) is a third low-pass on top
    // of the body's own roll-off and takes the bow's edge with it; the body model carries the top.
    // This holds for the instrument wherever it plays (Opus 8.4 as much as 8.9). The double bass
    // has no maker body yet and keeps its own chair filter.
    const bowed = spec.engine === 'arco' && id !== 'pizzicato' && id !== 'spiccato' && id !== 'contrabass';
    const profile = bowed ? { ...acousticProfileForChair(id), lpMinHz: JAZZ_BOW.airMinHz, lpMaxHz: JAZZ_BOW.airMaxHz } : acousticProfileForChair(id);
    const eqBody = new StereoBiquad();
    const eqTame = new StereoBiquad();
    const eqRadLp = new StereoBiquad();
    if (micCh) {
      eqBody.setPeaking(this.sampleRate, micCh.capsule.bodyHz, micCh.capsule.bodyQ, micCh.capsule.bodyDb);
      eqTame.setPeaking(this.sampleRate, micCh.capsule.tameHz, micCh.capsule.tameQ, micCh.capsule.tameDb);
    } else {
      eqBody.setPeaking(this.sampleRate, profile.bodyHz, profile.bodyQ, profile.bodyDb);
      eqTame.setPeaking(this.sampleRate, profile.tameHz, profile.tameQ, profile.tameDb);
    }
    eqRadLp.setLowpass(this.sampleRate, (profile.lpMinHz + profile.lpMaxHz) * 0.5, profile.lpQ);

    chair = {
      id,
      x,
      eng,
      isOrchestra,
      usesWasmModDyn,
      lastNoteEndSec: nowSec - 99,
      syncedFrame: this.cursorFrame,
      nextVoiceId: 1,
      proj: projectChairToHall(spec.stageX, spec.stageDepth, this.sampleRate, this.chamberMode),
      profile,
      eqBody,
      eqTame,
      eqRadLp,
      micGainTrim: micCh ? micCh.capsule.gainTrim : 1.0,
      preampDrive: micCh ? micCh.capsule.preampDrive : 0,
      breathGain: 1.0,
      strikeGain: 1.0,
      strikeTarget: 1.0,
      strikeFrame: -1,
      airStateL: 0,
      airStateR: 0,
      propBufL: new Float32Array(MAX_PROP),
      propBufR: new Float32Array(MAX_PROP),
      propIdx: 0,
      phrases,
      phraseCursor: 0,
      pedalCues,
      pedalCursor,
    };

    if (isOrchestra) {
      x.pa_set_mod_wheel(eng, usesWasmModDyn ? 0.48 : 0);
    }
    if (this.score.hornFeel && isBreathingHorn(id) && spec.engine === 'lyra') {
      // the renderer plays the vibrato and bends per note; the engine's fixed vibrato steps aside
      x.pa_set_param(eng, 3, HORN_BEND_SEMIS / 24); // P_BEND_RANGE
      x.pa_set_param(eng, LY.VIB_DEPTH, 0);
      x.pa_set_mod_wheel(eng, 0);
      // The physical sax (MODEL 3) and physical brass (PHYS) take the breath through the
      // instrument itself: a swell blows harder and opens the tone, a fade darkens it.
      const pm = new Map(spec.buildParams());
      const breath = pm.get(LY.MODEL) === 3 || ((pm.get(LY.MODEL) === 4 || pm.get(LY.MODEL) === 9) && (pm.get(LY.PHYS) ?? 0) > 0.5);
      if (breath) x.pa_set_param(eng, LY.BREATH_EXPR, 1);
      chair.horn = { voices: [], db: 0, breath, velSens: pm.get(LY.VEL_SENS) ?? 0.85 };
    }
    if (jazzBow) {
      // 8.9 string sections: the engine's player mode (high notes stay in tune, soft notes speak,
      // the soft end keeps some top), players a little less together than a symphony desk, and a
      // bow that leaves the string more slowly so pads ring into the next chord.
      chair.jazzBow = true;
      chair.jazzRoom = JAZZ_BOW.roomSend[this.venueId as string] ?? 1.3;
      x.pa_set_param(eng, AR.TIGHTNESS, JAZZ_BOW.tightness);
      x.pa_set_param(eng, AR.INTONATION, JAZZ_BOW.intonation);
      x.pa_set_param(eng, AR.RELEASE, JAZZ_BOW.release);
    }
    if (bowed) {
      // Whose instruments: a section is a mix of makers (the engine's default); one player alone
      // gets one instrument. The player's bowing, bow-hair noise and sympathetic strings are the
      // engine's defaults too. `stringMaker` etc. on the score (bench and labs) override them.
      const { stringMaker: asked, stringHair, stringSympathetic } = this.score as { stringMaker?: number; stringHair?: number; stringSympathetic?: number };
      if (asked != null) x.pa_set_param(eng, AR.MAKER, asked);
      else if (this.chamberMode) x.pa_set_param(eng, AR.MAKER, JAZZ_BOW.soloMaker[id as 'violin1'] ?? 1);
      if (stringHair != null) x.pa_set_param(eng, AR.HAIR, stringHair);
      if (stringSympathetic != null) x.pa_set_param(eng, AR.SYMPATHETIC, stringSympathetic);
    }
    if (spec.engine === 'arco' && id !== 'pizzicato' && id !== 'spiccato') {
      const bpPair = params.find(([pid]) => pid === AR.BOW_POS);
      const baseBowPos = bpPair ? bpPair[1] : 0.40;
      chair.arcoBow = {
        noteStart: -99, noteHold: 0.5, noteMidi: 60, prevMidi: -1,
        activeVid: 0, scoopCents: 0, scoopSec: 0, baseBowPos, lastBowPos: baseBowPos, smoothDyn: 0.52,
      };
    }
    const kitSpec = this.samples?.[id];
    if (kitSpec && kitSpec.takes.length) chair.kit = this.buildKit(kitSpec, spec);

    this.chairs.set(id, chair);
    return chair;
  }

  /** A second engine for a chair's recorded takes: the KERA sample voice with the filter out of
   *  the way and the amp envelope wide open, so a take plays as recorded. */
  private buildKit(spec: SampledChair, rig: (typeof OPUS_RIGS)[OpusRigId]): ChairKit {
    const inst = new WebAssembly.Instance(this.mod, {});
    const x = inst.exports as unknown as WasmExports;
    const eng = x.pa_create(this.sampleRate);
    x.pa_set_layout(eng, 0);
    x.pa_set_position(eng, rig.stageX * 0.55, 0.08, -rig.stageDepth);
    x.pa_set_param(eng, 500, 0); // filter 1 off
    x.pa_set_param(eng, 600, 0); // filter 2 off
    x.pa_set_param(eng, 700, 0); // attack
    x.pa_set_param(eng, 701, 1); // decay (long)
    x.pa_set_param(eng, 702, 1); // sustain
    x.pa_set_param(eng, 703, Math.cbrt(0.25 / 12)); // release: a ring fading under the next stroke
    const lenFrames: number[] = [];
    const cap = x.pa_upload_capacity(eng);
    spec.takes.forEach((t, slot) => {
      if (slot >= MAX_SAMPLE_SLOTS) return;
      const frames = t.channels[0]?.length ?? 0;
      const chs = t.channels.length;
      lenFrames.push(Math.ceil((frames / t.sampleRate) * this.sampleRate));
      if (!frames || !chs || cap <= 0) return;
      x.pa_sample_begin(eng, slot, frames, chs, t.sampleRate, 60, 0, 0, 0);
      const total = frames * chs;
      for (let off = 0; off < total; off += cap) {
        const len = Math.min(cap, total - off);
        // channel-major: copy the piece of each channel that falls in [off, off + len)
        const view = new Float32Array(x.memory.buffer, x.pa_upload_ptr(eng), len);
        let w = 0;
        while (w < len) {
          const at = off + w;
          const c = Math.floor(at / frames);
          const i = at - c * frames;
          const n = Math.min(len - w, frames - i);
          view.set(t.channels[c].subarray(i, i + n), w);
          w += n;
        }
        x.pa_sample_chunk(eng, slot, off, len);
      }
      x.pa_sample_end(eng, slot);
    });
    x.pa_reset_transport(eng, this.cursorFrame);
    x.pa_clear_schedule(eng);
    return {
      x, eng, spec, gain: Math.pow(10, (spec.gainDb ?? 0) / 20), rr: new Map(), lenFrames,
      syncedFrame: this.cursorFrame, busyUntil: -1,
      maxRingFrames: Math.round((spec.maxRingSec ?? 1e4) * this.sampleRate),
      mixL: new Float32Array(BLOCK), mixR: new Float32Array(BLOCK),
    };
  }

  /**
   * Block-accurate (5.8 ms) full orchestral articulation switching across ARCO strings,
   * CORNU brass, AULOS woodwinds & METALLON cymbals!
   */
  private applyArticulationIfChanged(chair: ActiveChair, artic?: OpusArticulation): void {
    if (!artic || artic === chair.lastArtic) return;
    const eng = OPUS_RIGS[chair.id].engine;
    chair.lastArtic = artic;

    if (eng === 'metallon' && chair.id === 'cymbals') {
      const isRoll = artic === 'tremolo';
      chair.x.pa_set_param(chair.eng, MT.MODEL, isRoll ? 1 : 0);
      chair.x.pa_set_param(chair.eng, MT.ROLL, isRoll ? 1 : 0);
      chair.x.pa_set_param(chair.eng, MT.MALLET, isRoll ? 0.32 : 0.62);
      return;
    }

    if (eng !== 'arco' && eng !== 'aulos' && eng !== 'cornu') return;

    // Pooled accompaniment ensemble switches cleanly between sustain, spiccato, pizzicato,
    // tremolo, sul-tasto, and con-sordino without clobbering individual legato flags!
    if (eng === 'arco') {
      const isPooled = chair.id === 'stringQuartet' || chair.id === 'stringOrchestra';
      chair.x.pa_set_param(chair.eng, AR.MUTE, artic === 'con-sordino' ? 1 : 0);
      switch (artic) {
        case 'legato':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 0);
          chair.x.pa_set_param(chair.eng, AR.BOW_POS, 0.31);
          if (!isPooled) chair.x.pa_set_param(chair.eng, AR.LEGATO, 1);
          return;
        case 'detache':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 1);
          chair.x.pa_set_param(chair.eng, AR.BOW_POS, 0.38);
          if (!isPooled) chair.x.pa_set_param(chair.eng, AR.LEGATO, 0);
          return;
        case 'spiccato':
        case 'staccato':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 2);
          if (!isPooled) chair.x.pa_set_param(chair.eng, AR.LEGATO, 0);
          return;
        case 'pizzicato':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 3);
          return;
        case 'tremolo':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 5);
          return;
        case 'sul-ponticello':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 7);
          chair.x.pa_set_param(chair.eng, AR.BOW_POS, 0.72);
          return;
        case 'sul-tasto':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 8);
          chair.x.pa_set_param(chair.eng, AR.BOW_POS, 0.16);
          if (!isPooled) chair.x.pa_set_param(chair.eng, AR.LEGATO, 1);
          return;
        case 'marcato':
        case 'sforzando':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 9); // Schelleng-guarded pro concertmaster marcato!
          if (!isPooled) chair.x.pa_set_param(chair.eng, AR.LEGATO, 0);
          return;
        case 'con-sordino':
          chair.x.pa_set_param(chair.eng, AR.ARTIC, 0);
          return;
      }
    }

    // CORNU brass: ALL pro brass articulations unlocked now that cornu.rs has pro zero-scoop centering!
    if (eng === 'cornu') {
      chair.x.pa_set_param(chair.eng, CN.MUTE, artic === 'con-sordino' ? 1 : 0);
      switch (artic) {
        case 'legato':
        case 'sul-tasto':
        case 'con-sordino':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 1); // ART_LEGATO
          chair.x.pa_set_param(chair.eng, CN.LEGATO, 1);
          return;
        case 'detache':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 0); // ART_SUSTAIN (clean orchestral tongue)
          chair.x.pa_set_param(chair.eng, CN.LEGATO, 0);
          return;
        case 'staccato':
        case 'spiccato':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 2); // ART_STACCATO
          chair.x.pa_set_param(chair.eng, CN.LEGATO, 0);
          return;
        case 'marcato':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 3); // ART_ACCENT
          chair.x.pa_set_param(chair.eng, CN.LEGATO, 0);
          return;
        case 'sforzando':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 4); // ART_SFZ (dramatic Beethoven/Mahler fp/sfz!)
          chair.x.pa_set_param(chair.eng, CN.LEGATO, 0);
          return;
        case 'tremolo':
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 5); // ART_FLUTTER
          return;
        default:
          chair.x.pa_set_param(chair.eng, CN.ARTIC, 1);
          return;
      }
    }

    // AULOS woodwinds: legato / detache / staccato / accent / flutter / breath attack
    if (eng === 'aulos') {
      switch (artic) {
        case 'legato':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 1);
          chair.x.pa_set_param(chair.eng, AU.LEGATO, 1);
          return;
        case 'detache':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 0);
          chair.x.pa_set_param(chair.eng, AU.LEGATO, 0);
          return;
        case 'staccato':
        case 'spiccato':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 2);
          chair.x.pa_set_param(chair.eng, AU.LEGATO, 0);
          return;
        case 'marcato':
        case 'sforzando':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 3);
          chair.x.pa_set_param(chair.eng, AU.LEGATO, 0);
          return;
        case 'tremolo':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 4);
          return;
        case 'sul-tasto':
        case 'con-sordino':
          chair.x.pa_set_param(chair.eng, AU.ARTIC, 6); // soft breath attack
          chair.x.pa_set_param(chair.eng, AU.LEGATO, 1);
          return;
        default: {
          const pairs = orchestraNoteExpressionParams('aulos', artic);
          for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === AU.DYNAMICS) continue;
            chair.x.pa_set_param(chair.eng, pairs[i][0], pairs[i][1]);
          }
        }
      }
    }
  }

  /**
   * Render the next `durationSec` seconds of continuous stereo concert audio from `this.cursorFrame`.
   * Dispatches note events, articulations, syncopated piano pedal cues, and live physical CC1
   * bow/breath hairpins BLOCK-BY-BLOCK (every 256 samples ≈ 5.3 ms) for true orchestral expression!
   */
  renderChunk(durationSec: number): OpusRenderedChunk {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sr = this.sampleRate;
    const startFrame = this.cursorFrame;
    const startSec = startFrame / sr;
    const remaining = Math.max(0.25, this.score.durationSec - startSec + 1.5);
    const clampedDur = Math.max(0.25, Math.min(durationSec, remaining));
    const frames = Math.round(clampedDur * sr);
    const endFrame = startFrame + frames;
    const endSec = endFrame / sr;

    const left = new Float32Array(frames);
    const right = new Float32Array(frames);

    if (this.disposed) {
      return {
        left, right, startSec, durationSec: frames / sr, frames, sampleRate: sr,
        activeRigs: [], chairLevels: {}, movementIndex: 0, dynamicEnergy: 0, renderMs: 0, rtf: 999,
      };
    }

    const events = this.events;
    const logicalActiveByEngine = new Map<OpusRigId, Set<OpusRigId>>();
    const activeMap = new Map<OpusRigId, { chair: ActiveChair; gain: number; sumSq: number }>();

    // Seed active list with any chairs still ringing their acoustic tail from the previous chunk
    for (const chair of this.chairs.values()) {
      const spec = OPUS_RIGS[chair.id];
      const tailEnd = chair.lastNoteEndSec + spec.tailSec;
      if (startSec <= tailEnd) {
        if (chair.syncedFrame < startFrame) {
          chair.x.pa_reset_transport(chair.eng, startFrame);
          chair.syncedFrame = startFrame;
        }
        activeMap.set(chair.id, { chair, gain: spec.gain, sumSq: 0 });
      }
    }

    let done = 0;
    let chunkEnergySq = 0;

    while (done < frames) {
      const n = Math.min(BLOCK, frames - done);
      const blockStartFrame = startFrame + done;
      const blockEndFrame = blockStartFrame + n;
      const blockSec = blockStartFrame / sr;
      const blockEndSec = blockEndFrame / sr;

      // 1. Block-accurate (5.3 ms) event, articulation & note-off scheduling!
      while (this.nextEventIdx < events.length) {
        const e = events[this.nextEventIdx];
        if (e.at >= blockEndSec) break;
        this.nextEventIdx++;
        if (e.at < startSec - 0.05) continue;

        const chair = this.ensureChair(e.engineRig, blockSec);
        if (chair.syncedFrame < blockStartFrame) {
          chair.x.pa_reset_transport(chair.eng, blockStartFrame);
          chair.syncedFrame = blockStartFrame;
        }
        if (e.articulation) this.applyArticulationIfChanged(chair, e.articulation);

        const onFrame = Math.max(blockStartFrame, Math.round(e.at * sr));
        const offFrame = Math.max(onFrame + 64, Math.round((e.at + e.holdSec) * sr));
        const vid = chair.nextVoiceId++;
        const tune = OPUS_RIGS[chair.id].tuneCents;
        const kit = chair.kit;
        const pad = kit?.spec.pads[e.note];
        const hit = kit && pad ? pickTake(kit.spec, pad, e.velocity, kit.rr.get(e.note) ?? 0) : null;
        if (kit && hit) {
          // a recorded one-shot: it rings for its own length, not the written note's
          kit.rr.set(e.note, (kit.rr.get(e.note) ?? 0) + 1);
          if (kit.syncedFrame < blockStartFrame) {
            // waking from sleep: bring the kit engine's clock up to now before queueing
            kit.x.pa_reset_transport(kit.eng, blockStartFrame);
            kit.syncedFrame = blockStartFrame;
          }
          const end = onFrame + Math.min(kit.lenFrames[hit.take], kit.maxRingFrames);
          kit.busyUntil = Math.max(kit.busyUntil, end + Math.round(0.4 * sr));
          kit.x.pa_schedule_note_on_sampled(kit.eng, 60, hit.engineVelocity, vid, onFrame, hit.take, 0, 0);
          kit.x.pa_schedule_note_off(kit.eng, vid, end);
          chair.lastNoteEndSec = Math.max(chair.lastNoteEndSec, end / sr);
        } else {
          const perfNote = this.score.performance
            ? evaluatePerformanceAt(this.score.performance, e.rig, e.at, this.score.durationSec, e.role)
            : null;
          const totalCents = (tune ? tune(e.note) : 0) + (perfNote ? perfNote.pitchCents : 0);
          if (chair.jazzBow && chair.arcoBow) {
            // 8.9 strings: fingers land cleanly on most slurred notes; a slide is saved for some
            // of the wider intervals on longer notes (the rig's own setting glides ~90 ms into
            // every slurred note, steps included).
            const ab = chair.arcoBow;
            const leap = ab.prevMidi >= 0 ? Math.abs(e.note - ab.prevMidi) : 0;
            const joined = e.at - (ab.noteStart + ab.noteHold) < 0.06;
            const slide = joined && leap >= 3 && leap <= 9 && e.holdSec >= 0.45 && hashUnit(this.score.seed ^ 0x51d3, this.nextEventIdx) < JAZZ_BOW.slideChance;
            const port = slide ? JAZZ_BOW.slide : JAZZ_BOW.finger;
            if (port !== chair.jazzPort) {
              chair.x.pa_set_param(chair.eng, AR.PORTAMENTO, port);
              chair.jazzPort = port;
            }
          }
          chair.x.pa_schedule_note_on(chair.eng, totalCents !== 0 ? e.note + totalCents / 100 : e.note, e.velocity, vid, onFrame);
          chair.x.pa_schedule_note_off(chair.eng, vid, offFrame);
          if (chair.horn && e.horn) chair.horn.voices.push({ vid, shape: e.horn, dyn: hornDyn(chair.horn, e.velocity) });
          if (chair.arcoBow && !DETACHED_ARTICS.has(e.articulation ?? '')) {
            const ab = chair.arcoBow;
            const leap = ab.prevMidi >= 0 ? e.note - ab.prevMidi : 0;
            // Romantic upward melodic leap (>= 4 st) on sustained violin/cello: gentle finger-shift lean!
            const canLean = (chair.id === 'violin1' || chair.id === 'cello') && e.holdSec >= 0.38 && leap >= 4 && leap <= 14;
            const slurMul = perfNote ? 1 + perfNote.slurBoost * 0.40 : 1.0;
            ab.noteStart = e.at;
            ab.noteHold = e.holdSec;
            ab.prevMidi = e.note;
            ab.noteMidi = e.note;
            ab.activeVid = vid;
            ab.scoopCents = canLean ? -Math.min(32, (12 + leap * 1.4) * slurMul) : 0;
            ab.scoopSec = canLean ? Math.min(0.105, e.holdSec * 0.24) : 0;
          }
        }
        const eng0 = OPUS_RIGS[chair.id].engine;
        if (eng0 === 'soma' || eng0 === 'metallon') {
          // mf = 1; pp ~ -15 dB, ff ~ +4 dB on top of the engine's own strike response.
          const target = Math.max(0.06, Math.min(1.9, Math.pow(Math.max(0.04, e.velocity) / 0.62, 1.4)));
          chair.strikeTarget = chair.strikeFrame === blockStartFrame ? Math.max(chair.strikeTarget, target) : target;
          chair.strikeFrame = blockStartFrame;
        }
        chair.lastNoteEndSec = Math.max(chair.lastNoteEndSec, e.at + e.holdSec);

        if (!activeMap.has(chair.id)) {
          activeMap.set(chair.id, { chair, gain: OPUS_RIGS[chair.id].gain, sumSq: 0 });
        }
        let logSet = logicalActiveByEngine.get(e.engineRig);
        if (!logSet) {
          logSet = new Set<OpusRigId>();
          logicalActiveByEngine.set(e.engineRig, logSet);
        }
        logSet.add(e.rig);
      }

      this.dryL.fill(0, 0, n);
      this.dryR.fill(0, 0, n);
      this.wetL.fill(0, 0, n);
      this.wetR.fill(0, 0, n);

      // Gentle automatic tutti headroom ride when >4 orchestral chairs play simultaneously
      // (preserves wide solo/chamber clarity while keeping full 12-chair fortissimo tuttis 100% clean!)
      const activeCount = activeMap.size;
      const tuttiScale = activeCount > 4 ? 1.0 / (1.0 + 0.03 * (activeCount - 4)) : 1.0;

      for (const entry of activeMap.values()) {
        const ch = entry.chair;
        const { x, eng, proj, profile, eqBody, eqTame, eqRadLp } = ch;

        // 2. Syncopated Concert Grand Piano sustain pedal automation (`CL.PEDAL`)
        if (ch.pedalCues.length > 0) {
          while (ch.pedalCursor < ch.pedalCues.length && ch.pedalCues[ch.pedalCursor].at <= blockEndSec) {
            x.pa_set_param(eng, CL.PEDAL, ch.pedalCues[ch.pedalCursor].down ? 1 : 0);
            ch.pedalCursor++;
          }
        }

        // 3. Live physical musical phrasing (`pa_set_mod_wheel`) on every 256-sample block!
        let targetBreath = 1.0;
        // Breathing horns: each sounding note's own bend (scoop, vibrato, fall) and the breath
        // level of the newest one. After a release the level holds, so the tail doesn't swell.
        let hornDb = 0;
        const hz = ch.horn;
        if (hz) {
          const mid = blockSec + n / (2 * sr);
          let newest = -1;
          let k = 0;
          for (const v of hz.voices) {
            if (mid > v.shape.start + v.shape.hold + 0.8) continue;
            hz.voices[k++] = v;
            if (mid < v.shape.start) continue;
            const h = hornAt(v.shape, Math.min(mid, v.shape.start + v.shape.hold));
            // Breath as dynamic: ~22 dB of level per unit of the engine's dynamic around mf.
            const breathDyn = hz.breath ? Math.max(0.04, Math.min(1, v.dyn + (v.shape.section ? h.db * 0.7 : h.db) / 22)) : 0;
            x.pa_set_expression(eng, v.vid, Math.max(-1, Math.min(1, h.cents / (100 * HORN_BEND_SEMIS))), 0, breathDyn);
            if (mid <= v.shape.start + v.shape.hold && v.vid > newest) {
              newest = v.vid;
              hz.db = v.shape.section ? h.db * 0.7 : h.db;
            }
          }
          hz.voices.length = k;
          // A breath-driven horn already moves its level and tone through the instrument.
          hornDb = hz.breath ? 0 : Math.max(-14, Math.min(6, hz.db));
        }
        const perfBlock = this.score.performance
          ? evaluatePerformanceAt(this.score.performance, ch.id, blockSec, this.score.durationSec)
          : null;
        if (ch.isOrchestra && ch.phrases.length > 0) {
          const phraseDyn = evaluatePhraseCC1(ch, blockSec);
          const engType = OPUS_RIGS[ch.id].engine;
          let effDyn = phraseDyn;
          // Human ARCO bow-arm messa di voce + live bow contact-point drift + lyrical leap lean!
          if (engType === 'arco' && ch.arcoBow) {
            const ab = ch.arcoBow;
            const age = blockSec - ab.noteStart;
            let rawDyn = phraseDyn;
            if (age >= 0 && age <= ab.noteHold + 0.15) {
              // On sustained notes (>= 0.45 s), bow catches softly, blooms through the heart of the note,
              // then eases tenderly into the release/next harmony — energy-neutral around the written dynamic!
              if (ab.noteHold >= 0.45) {
                const u = Math.max(0, Math.min(1, age / ab.noteHold));
                const onset = u < 0.16 ? 0.80 + 0.20 * (u / 0.16) : 1.0;
                const bloom = (Math.sin(u * Math.PI) - 0.55) * 0.14;
                const taper = u > 0.78 ? 1.0 - 0.16 * ((u - 0.78) / 0.22) : 1.0;
                rawDyn = Math.max(0.08, Math.min(1.0, phraseDyn * onset * taper + bloom * (0.45 + 0.55 * phraseDyn)));
              }
              // Gentle lyrical finger-shift scoop on romantic upward leaps
              if (ab.scoopCents < -0.5 && ab.scoopSec > 0.01 && ab.activeVid > 0) {
                const k = Math.min(1, age / ab.scoopSec);
                const smooth = k * k * (3 - 2 * k);
                const cents = ab.scoopCents * (1 - smooth);
                x.pa_set_expression(eng, ab.activeVid, Math.max(-1, Math.min(1, cents / 200)), 0, 0);
                if (k >= 1) ab.scoopCents = 0;
              }
            }
            // One-pole bow-arm slew across 256-sample blocks prevents any abrupt step across note or chunk seams
            ab.smoothDyn += (rawDyn - ab.smoothDyn) * 0.35;
            effDyn = ab.smoothDyn;
            // Real players float the bow over the fingerboard when soft (lower AR.BOW_POS) and draw
            // toward the bridge on radiant forte peaks (higher AR.BOW_POS)!
            const dynBowPos = Math.max(0.18, Math.min(0.54, ab.baseBowPos + (effDyn - 0.52) * 0.22));
            if (Math.abs(dynBowPos - ab.lastBowPos) > 0.015) {
              x.pa_set_param(eng, AR.BOW_POS, dynBowPos);
              ab.lastBowPos = dynBowPos;
            }
          }
          if (ch.usesWasmModDyn) {
            // Full singing acoustic bow/breath range (never choked down to dry sine-wave ppp!)
            // The wheel IS the dynamic on these engines (velocity only voices the attack), so it
            // gets the live expressive phrase + bow-swell curve straight, pp to fff.
            x.pa_set_mod_wheel(eng, Math.max(0.08, Math.min(1.0, effDyn)));
          } else if (engType === 'lyra' && !hz) {
            // Subtle warm vibrato bloom at phrase peaks on LYRA bowed strings/reeds (never synth wobble!)
            x.pa_set_mod_wheel(eng, Math.max(0.0, Math.min(0.22, (effDyn - 0.35) * 0.32)));
          }
          const normDyn = Math.max(0, Math.min(1, (effDyn - 0.18) / 0.74 + hornDb / 14));
          const lpHz = (profile.lpMinHz + (profile.lpMaxHz - profile.lpMinHz) * normDyn) * (perfBlock ? perfBlock.brightnessScale : 1.0);
          eqRadLp.setLowpass(sr, Math.max(1200, Math.min(sr * 0.44, lpHz)), profile.lpQ);
          if (engType === 'arco') {
            // ARCO's bow speed spans only ~12 dB over a pp..ff phrase (its speed curve has a
            // floor). Ride the level smoothly with the live bow-arm curve!
            targetBreath = Math.pow(10, ((effDyn - 0.60) * 10.5) / 20);
          } else if (profile.breathDepth > 0 && !ch.usesWasmModDyn) {
            targetBreath = (1 - profile.breathDepth * 0.55) + normDyn * profile.breathDepth;
          }
        }
        if (perfBlock) targetBreath *= (0.55 + 0.45 * perfBlock.dynScale);

        if (hornDb !== 0) targetBreath *= Math.pow(10, hornDb / 20);
        x.pa_render(eng, n);
        ch.syncedFrame += n;
        const pL = x.pa_out_ptr(eng, 0);
        const pR = x.pa_out_ptr(eng, 1);
        const mem = x.memory.buffer;
        let vL = new Float32Array(mem, pL, n);
        let vR = new Float32Array(mem, pR, n);
        if (ch.kit && ch.kit.busyUntil > blockStartFrame) {
          // the recorded takes join the physical engine before the chair's EQ, air and stage
          const k = ch.kit;
          if (k.syncedFrame !== blockStartFrame) {
            k.x.pa_reset_transport(k.eng, blockStartFrame);
            k.syncedFrame = blockStartFrame;
          }
          k.x.pa_render(k.eng, n);
          k.syncedFrame += n;
          const kL = new Float32Array(k.x.memory.buffer, k.x.pa_out_ptr(k.eng, 0), n);
          const kR = new Float32Array(k.x.memory.buffer, k.x.pa_out_ptr(k.eng, 1), n);
          for (let i = 0; i < n; i++) {
            k.mixL[i] = vL[i] + kL[i] * k.gain;
            k.mixR[i] = vR[i] + kR[i] * k.gain;
          }
          vL = k.mixL.subarray(0, n);
          vR = k.mixR.subarray(0, n);
        }

        const g = entry.gain * tuttiScale * ch.micGainTrim;
        let bg = ch.breathGain;
        const bgStep = (targetBreath - bg) / Math.max(1, n);
        const dL = proj.directL;
        const dR = proj.directR;
        // 8.9 strings sit further back in the room than the close-miked horns (see JAZZ_BOW.roomSend)
        const hSend = ch.jazzRoom ? proj.hallSend * ch.jazzRoom : proj.hallSend;
        const air = Math.min(0.85, proj.airDamp * (this.score.performance ? this.score.performance.climate.airDampScale : 1.0));
        const keep = 1 - air;
        const prop = proj.propSamples;
        const itd = proj.itdSamples;
        const delayL = Math.min(MAX_PROP - 2, prop + (itd < 0 ? -itd : 0));
        const delayR = Math.min(MAX_PROP - 2, prop + (itd > 0 ? itd : 0));
        let aL = ch.airStateL;
        let aR = ch.airStateR;
        let pi = ch.propIdx;
        let localSq = 0;

        // Wide orchestral sections preserve rich internal stereo stage width!
        const stereoW =
          ch.id === 'stringQuartet' ||
          ch.id === 'stringOrchestra' ||
          ch.id === 'violin1' ||
          ch.id === 'cello' ||
          ch.id === 'symphonicChoir' ||
          ch.id === 'pizzicato' ||
          ch.jazzBow
            ? 0.86
            : 0.52;
        const monoW = 1 - stereoW;

        let sg = ch.strikeGain;
        const sgT = ch.strikeTarget;
        // rise in ~1 ms with the new stroke, let a louder ring settle over ~100 ms
        const sgK = sgT > sg ? 0.02 : 0.0002;
        const preDrive = ch.preampDrive;
        if (preDrive > 0) {
          const pd = preDrive * 0.35;
          for (let i = 0; i < n; i++) {
            bg += bgStep;
            sg += (sgT - sg) * sgK;
            const sc = g * bg * sg;
            let inL = vL[i] * sc;
            let inR = vR[i] * sc;
            // Vintage studio mic preamp transformer silk (zero-DC soft saturation, zero aliasing!)
            inL /= 1 + pd * Math.abs(inL);
            inR /= 1 + pd * Math.abs(inR);
            const shapedL = eqRadLp.processL(eqTame.processL(eqBody.processL(inL)));
            const shapedR = eqRadLp.processR(eqTame.processR(eqBody.processR(inR)));
            aL = keep * shapedL + air * aL;
            aR = keep * shapedR + air * aR;
            localSq += aL * aL + aR * aR;
            const mono = (aL + aR) * 0.5;
            const stageL = (mono * monoW + aL * stereoW) * dL;
            const stageR = (mono * monoW + aR * stereoW) * dR;
            ch.propBufL[pi] = stageL;
            ch.propBufR[pi] = stageR;
            const rL = (pi - delayL + MAX_PROP) & (MAX_PROP - 1);
            const rR = (pi - delayR + MAX_PROP) & (MAX_PROP - 1);
            pi = (pi + 1) & (MAX_PROP - 1);
            const outDirectL = ch.propBufL[rL];
            const outDirectR = ch.propBufR[rR];
            this.dryL[i] += outDirectL;
            this.dryR[i] += outDirectR;
            this.wetL[i] += outDirectL * hSend;
            this.wetR[i] += outDirectR * hSend;
          }
        } else {
          for (let i = 0; i < n; i++) {
            bg += bgStep;
            sg += (sgT - sg) * sgK;
            const sc = g * bg * sg;
            const shapedL = eqRadLp.processL(eqTame.processL(eqBody.processL(vL[i] * sc)));
            const shapedR = eqRadLp.processR(eqTame.processR(eqBody.processR(vR[i] * sc)));
            // Real hall air absorption proportional to chair distance
            aL = keep * shapedL + air * aL;
            aR = keep * shapedR + air * aR;
            localSq += aL * aL + aR * aR;
            const mono = (aL + aR) * 0.5;
            const stageL = (mono * monoW + aL * stereoW) * dL;
            const stageR = (mono * monoW + aR * stereoW) * dR;
            // Physical front-to-back stage propagation delay + ear ITD
            ch.propBufL[pi] = stageL;
            ch.propBufR[pi] = stageR;
            const rL = (pi - delayL + MAX_PROP) & (MAX_PROP - 1);
            const rR = (pi - delayR + MAX_PROP) & (MAX_PROP - 1);
            pi = (pi + 1) & (MAX_PROP - 1);
            const outDirectL = ch.propBufL[rL];
            const outDirectR = ch.propBufR[rR];
            this.dryL[i] += outDirectL;
            this.dryR[i] += outDirectR;
            this.wetL[i] += outDirectL * hSend;
            this.wetR[i] += outDirectR * hSend;
          }
        }

        ch.breathGain = bg;
        ch.strikeGain = sg;
        ch.airStateL = aL;
        ch.airStateR = aR;
        ch.propIdx = pi;
        entry.sumSq += localSq;
      }

      this.hall.processBlock(
        this.dryL, this.dryR,
        this.wetL, this.wetR,
        this.mixOutL, this.mixOutR,
        n,
      );

      for (let i = 0; i < n; i++) {
        chunkEnergySq += this.mixOutL[i] * this.mixOutL[i] + this.mixOutR[i] * this.mixOutR[i];
      }

      left.set(this.mixOutL.subarray(0, n), done);
      right.set(this.mixOutR.subarray(0, n), done);
      done += n;
    }

    this.cursorFrame = endFrame;

    // Retire idle WASM chairs that haven't played recently and aren't needed soon
    const soonIdx = this.movementIndexAt(endSec + 10);
    const soonEngineRigs = new Set<OpusRigId>();
    for (const r of this.score.movements[soonIdx]?.rigs ?? []) {
      soonEngineRigs.add(this.routing.get(r) ?? r);
    }
    for (const [id, chair] of this.chairs.entries()) {
      if (soonEngineRigs.has(id)) continue;
      if (endSec - chair.lastNoteEndSec > IDLE_RETIRE_SEC) {
        try { chair.x.pa_destroy(chair.eng); } catch { /* gone */ }
        if (chair.kit) try { chair.kit.x.pa_destroy(chair.kit.eng); } catch { /* gone */ }
        this.chairs.delete(id);
      }
    }

    const renderMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const chunkSec = frames / sr;
    const rtf = renderMs > 0.1 ? (chunkSec * 1000) / renderMs : 999;

    const chairLevels: Partial<Record<OpusRigId, number>> = {};
    const activeLogicalRigs = new Set<OpusRigId>();
    for (const entry of activeMap.values()) {
      const rms = Math.sqrt(entry.sumSq / Math.max(1, frames * 2));
      const level = Math.min(1, rms * 5.2);
      const mappedLogical = logicalActiveByEngine.get(entry.chair.id);
      if (mappedLogical && mappedLogical.size > 0) {
        for (const lr of mappedLogical) {
          chairLevels[lr] = level;
          activeLogicalRigs.add(lr);
        }
      } else {
        chairLevels[entry.chair.id] = level;
        activeLogicalRigs.add(entry.chair.id);
      }
    }

    // pre-rendered stems (a singer) ride the score clock, after the hall: they carry their own room
    if (this.stems.length > 0) {
      for (const stem of this.stems) mixStem(stem, left, right, startSec, sr);
      // C1 soft-knee true-peak guard so band + vocal stem never clips above 0 dBFS
      const sk = 0.88, span = 0.07;
      for (let i = 0; i < frames; i++) {
        const l = left[i], r = right[i];
        if (l > sk) left[i] = sk + span * Math.tanh((l - sk) / span);
        else if (l < -sk) left[i] = -(sk + span * Math.tanh((-l - sk) / span));
        if (r > sk) right[i] = sk + span * Math.tanh((r - sk) / span);
        else if (r < -sk) right[i] = -(sk + span * Math.tanh((-r - sk) / span));
      }
    }

    const totalRms = Math.sqrt(chunkEnergySq / Math.max(1, frames * 2));
    const dynamicEnergy = Math.min(1, Math.max(0, totalRms * 4.2));

    return {
      left,
      right,
      startSec,
      durationSec: chunkSec,
      frames,
      sampleRate: sr,
      activeRigs: [...activeLogicalRigs],
      chairLevels,
      movementIndex: this.movementIndexAt(startSec + chunkSec * 0.25),
      dynamicEnergy,
      renderMs,
      rtf,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const chair of this.chairs.values()) {
      try { chair.x.pa_destroy(chair.eng); } catch { /* gone */ }
      if (chair.kit) try { chair.kit.x.pa_destroy(chair.kit.eng); } catch { /* gone */ }
    }
    this.chairs.clear();
  }
}
