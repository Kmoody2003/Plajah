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
import { AR, CN, orchestraNoteExpressionParams, type OrchestraFamily } from '../melos/instruments/orchestra/params';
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

const MAX_ITD = 32;
const BLOCK = 256;
const IDLE_RETIRE_SEC = 12;

const POOLED_STRING_CHAIRS = new Set<OpusRigId>(['violin1', 'violin2', 'viola', 'cello', 'contrabass']);
const SOLO_MOD_DYN_STRINGS = new Set<OpusRigId>(['violin1', 'violin2', 'viola', 'cello']);
const DETACHED_ARTICS = new Set<string>(['staccato', 'spiccato', 'pizzicato', 'marcato']);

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
  switch (id) {
    // Brass: warm rotary/Vienna bell body + strong glare taming + dynamic acoustic bell radiation rolloff
    case 'trumpet':
      return { bodyHz: 860, bodyQ: 1.0, bodyDb: 2.6, tameHz: 3300, tameQ: 1.1, tameDb: -4.8, lpMinHz: 2500, lpMaxHz: 4200, lpQ: 0.72, breathDepth: 0.14 };
    case 'frenchHorn':
      return { bodyHz: 470, bodyQ: 0.9, bodyDb: 2.5, tameHz: 2350, tameQ: 1.1, tameDb: -3.6, lpMinHz: 1850, lpMaxHz: 2950, lpQ: 0.70, breathDepth: 0.16 };
    case 'trombone':
      return { bodyHz: 410, bodyQ: 0.9, bodyDb: 2.4, tameHz: 2700, tameQ: 1.1, tameDb: -3.8, lpMinHz: 2150, lpMaxHz: 3450, lpQ: 0.70, breathDepth: 0.14 };
    // Bowed Strings: Cremonese wood warmth + carve boxiness + silky rosin air rolloff
    case 'cello':
    case 'contrabass':
      return { bodyHz: 165, bodyQ: 0.85, bodyDb: 2.0, tameHz: 780, tameQ: 1.2, tameDb: -2.4, lpMinHz: 4200, lpMaxHz: 6200, lpQ: 0.68, breathDepth: 0.12 };
    case 'violin1':
    case 'violin2':
    case 'viola':
    case 'stringQuartet':
    case 'stringOrchestra':
    case 'spiccato':
    case 'pizzicato':
      return { bodyHz: 245, bodyQ: 0.85, bodyDb: 1.8, tameHz: 880, tameQ: 1.2, tameDb: -2.4, lpMinHz: 4800, lpMaxHz: 7200, lpQ: 0.68, breathDepth: 0.14 };
    // Woodwinds: warm wooden tube core + gentle reed edge polish + airy hall rolloff
    case 'flute':
      return { bodyHz: 640, bodyQ: 0.9, bodyDb: 1.4, tameHz: 3600, tameQ: 1.2, tameDb: -2.2, lpMinHz: 5200, lpMaxHz: 6900, lpQ: 0.70, breathDepth: 0.14 };
    case 'oboe':
      return { bodyHz: 560, bodyQ: 0.9, bodyDb: 1.6, tameHz: 2850, tameQ: 1.2, tameDb: -3.2, lpMinHz: 4000, lpMaxHz: 5400, lpQ: 0.70, breathDepth: 0.14 };
    case 'clarinet':
      return { bodyHz: 480, bodyQ: 0.9, bodyDb: 1.8, tameHz: 2950, tameQ: 1.2, tameDb: -2.8, lpMinHz: 4200, lpMaxHz: 5600, lpQ: 0.70, breathDepth: 0.14 };
    case 'bassoon':
      return { bodyHz: 310, bodyQ: 0.9, bodyDb: 1.8, tameHz: 2200, tameQ: 1.2, tameDb: -2.6, lpMinHz: 3200, lpMaxHz: 4400, lpQ: 0.70, breathDepth: 0.14 };
    // Concert Grand, Harp, Harpsichord, Lute, Timpani: natural soundboard warmth & clean hall sheen
    default:
      return { bodyHz: 220, bodyQ: 0.8, bodyDb: 1.0, tameHz: 3800, tameQ: 1.2, tameDb: -0.8, lpMinHz: 10500, lpMaxHz: 11800, lpQ: 0.70, breathDepth: 0.0 };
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
  breathGain: number;
  // Per-chair one-pole distance air absorption state
  airStateL: number;
  airStateR: number;
  // Tiny ITD stereo delay ring for physical ear-arrival cue
  itdBufL: Float32Array;
  itdBufR: Float32Array;
  itdIdx: number;
  lastArtic?: OpusArticulation;
  phrases: PhraseArc[];
  phraseCursor: number;
}

interface ScheduledOpusEvent extends OpusNoteEvent {
  /** Underlying WASM chair that renders this note (may pool inner strings into ARCO ensemble). */
  engineRig: OpusRigId;
}

function isChamberScore(score: SerializedOpusScore): boolean {
  const uniqueRigs = new Set(score.movements.flatMap((m) => m.rigs));
  if (uniqueRigs.size === 0) {
    for (const e of score.events) uniqueRigs.add(e.rig);
  }
  return uniqueRigs.size <= 5 && !uniqueRigs.has('trumpet') && !uniqueRigs.has('trombone');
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
 * - Solo string work (e.g., Bach Cello Suite): plays directly on its dedicated solo ARCO chair.
 * - Multi-string quartet / orchestra: `violin1` gets its own solo/section ARCO chair (enabling
 *   true single-bow `orch_slur` melody slurs!), while `violin2`/`viola`/`cello`/`contrabass`
 *   share one ARCO String Quartet / Quintet ensemble so 100% of strings use real ARCO deep-body
 *   physics at high real-time factor!
 */
function buildRigRouting(events: OpusNoteEvent[], chamberMode: boolean): Map<OpusRigId, OpusRigId> {
  const present = new Set<OpusRigId>();
  for (const e of events) present.add(e.rig);

  const bowedPresent: OpusRigId[] = [];
  for (const r of ['violin1', 'violin2', 'viola', 'cello', 'contrabass'] as OpusRigId[]) {
    if (present.has(r)) bowedPresent.push(r);
  }

  const route = new Map<OpusRigId, OpusRigId>();
  if (bowedPresent.length <= 2) {
    // Intimate solo or duo (e.g., Solo Cello, Violin+Cello): every chair gets its own dedicated ARCO instance
    for (const r of present) route.set(r, r);
    return route;
  }

  // Symphonic works route all bowed string parts through the full 12-10-8-6-4 Philharmonic
  // `stringOrchestra` (`AR.ENSEMBLE = 4`) so every string passage sounds like a lush section, not
  // lonely soloists. True chamber quartets use intimate `stringQuartet` (`AR.ENSEMBLE = 1`).
  const ensembleRig: OpusRigId = chamberMode && !present.has('contrabass') ? 'stringQuartet' : 'stringOrchestra';
  for (const r of present) {
    if (POOLED_STRING_CHAIRS.has(r)) {
      route.set(r, ensembleRig);
    } else {
      route.set(r, r);
    }
  }
  return route;
}

/**
 * Prepare any score (masterwork, Mutopia/OpenScore .mxl/.mid, or generative symphony) for
 * conservatory-grade Philharmonic playback:
 *   1. Razor-tight ensemble timing (±1.2 ms breath — zero amateur flams; Plajah's `perform.rs`
 *      handles authentic bow/breath wander & vibrato organically inside WASM!).
 *   2. Automatic +62 ms legato note overlap on single-instrument ARCO/AULOS/CORNU lines so
 *      `engine.rs` fires true single-bow / single-breath `orch_slur()`.
 *   3. Deduplication of identical unison pitches inside pooled string sections.
 */
function prepareExpressiveScore(score: SerializedOpusScore, chamberMode: boolean): {
  events: ScheduledOpusEvent[];
  phrasesByRig: Map<OpusRigId, PhraseArc[]>;
  routing: Map<OpusRigId, OpusRigId>;
} {
  const routing = buildRigRouting(score.events, chamberMode);
  const byLogicalRig = new Map<OpusRigId, ScheduledOpusEvent[]>();
  const all: ScheduledOpusEvent[] = [];

  for (let i = 0; i < score.events.length; i++) {
    const src = score.events[i];
    const engineRig = routing.get(src.rig) ?? src.rig;
    const isPerc = src.rig === 'timpani';
    // Philharmonic ensemble precision: ±1.0 ms subtle natural breath (never sloppy amateur flams!)
    const tJitter = isPerc ? 0 : (hashUnit(score.seed, i * 2) - 0.5) * 0.0020;
    const vJitter = 1 + (hashUnit(score.seed, i * 2 + 1) - 0.5) * 0.04;

    // Conductor role-aware orchestral balancing: melody projects cleanly, inner voices yield warmly,
    // and brass stays noble & blended strictly below overdrive threshold!
    let roleScale = 1.0;
    let velCap = 0.90;
    if (src.role === 'melody') {
      roleScale = 1.04;
      velCap = 0.92;
    } else if (src.role === 'accompaniment' || src.role === 'harmony') {
      roleScale = 0.91;
      velCap = 0.80;
    } else if (src.role === 'brass' || engineRig === 'trumpet' || engineRig === 'frenchHorn' || engineRig === 'trombone') {
      roleScale = 0.92;
      velCap = 0.80; // keeps CORNU lip-reed strictly in noble golden linear zone!
    }

    const ev: ScheduledOpusEvent = {
      ...src,
      engineRig,
      at: Math.max(0, src.at + tJitter),
      velocity: Math.max(0.16, Math.min(velCap, src.velocity * roleScale * vJitter)),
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

  // Pass 1: World-class musical phrasing — cantabile contour arching, phrase-end taper,
  // and seamless legato note overlap on BOTH solo chairs (`+62 ms` `orch_slur`) AND pooled
  // Philharmonic string sections (`+38 ms` continuous bow connection)!
  for (const [logicalRig, list] of byLogicalRig.entries()) {
    const engineRig = routing.get(logicalRig) ?? logicalRig;
    const spec = OPUS_RIGS[engineRig];
    const isOrchLine = spec.engine === 'arco' || spec.engine === 'aulos' || spec.engine === 'cornu';
    const isPiano = engineRig === 'concertGrand' || engineRig === 'fortepiano';
    if ((!isOrchLine && !isPiano) || list.length < 2) continue;

    list.sort((a, b) => a.at - b.at || a.note - b.note);

    // 1a. Phrase-aware dynamic arching & tender phrase-end taper (like conservatory musicians!)
    let pStart = 0;
    while (pStart < list.length) {
      let pEnd = pStart;
      let maxNote = list[pStart].note;
      while (pEnd + 1 < list.length) {
        const cur = list[pEnd];
        const nxt = list[pEnd + 1];
        if (nxt.at - (cur.at + cur.holdSec) > 0.32 || nxt.at - list[pStart].at > 5.8) break;
        pEnd++;
        if (nxt.note > maxNote) maxNote = nxt.note;
      }
      const pLen = pEnd - pStart + 1;
      if (pLen >= 4) {
        for (let k = pStart; k <= pEnd; k++) {
          const frac = (k - pStart) / (pLen - 1);
          // Natural musical arch: gentle crescendo to middle/climax, tender taper on final note
          const arch = 0.93 + 0.12 * Math.sin(frac * Math.PI);
          const apexLift = list[k].note >= maxNote - 1 && list[k].role === 'melody' ? 1.05 : 1.0;
          const endTaper = k === pEnd ? 0.88 : k === pEnd - 1 ? 0.95 : 1.0;
          const cap = list[k].role === 'brass' ? 0.80 : 0.92;
          list[k].velocity = Math.max(0.16, Math.min(cap, list[k].velocity * arch * apexLift * endTaper));
          // Subtle expressive agogic linger (+10 ms) on singing melodic apex notes
          if (apexLift > 1.0 && !DETACHED_ARTICS.has(list[k].articulation ?? '')) {
            list[k].holdSec += 0.012;
          }
        }
      }
      pStart = pEnd + 1;
    }

    // 1b. Legato overlap for single-bow / single-breath slurs & seamless section singing!
    if (!isOrchLine || engineRig === 'pizzicato' || engineRig === 'spiccato') continue;
    const isPooledStrings = engineRig === 'stringQuartet' || engineRig === 'stringOrchestra';
    const overlapSec = isPooledStrings ? 0.038 : 0.062;
    for (let i = 0; i < list.length - 1; i++) {
      const cur = list[i];
      const next = list[i + 1];
      if (cur.articulation && DETACHED_ARTICS.has(cur.articulation)) continue;
      if (next.articulation && DETACHED_ARTICS.has(next.articulation)) continue;
      const dt = next.at - cur.at;
      if (dt < 0.055) continue;
      const gap = next.at - (cur.at + cur.holdSec);
      const semi = Math.abs(next.note - cur.note);
      if (gap <= 0.11 && semi >= 1 && semi <= 12) {
        const slurredHold = dt + overlapSec;
        if (slurredHold > cur.holdSec) cur.holdSec = slurredHold;
      }
    }
  }

  // Re-sort combined timeline after micro-humanization
  all.sort((a, b) => a.at - b.at || a.note - b.note);

  // Pass 1b: Deduplicate identical simultaneous MIDI pitches inside pooled ARCO ensembles
  // (e.g. cello + contrabass doubling G2 in unison) to avoid comb-filtering and extra voice slots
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

  // Pass 2: Build smooth per-engine-rig CC1 phrase arcs (crescendo -> apex -> breath taper)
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
    if (eng !== 'arco' && eng !== 'aulos' && eng !== 'cornu') continue;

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
        if (gap > 0.38 || span > 6.2) break;
        endSec = Math.max(endSec, n.at + n.holdSec);
        sumVel += n.velocity;
        count++;
        // Place the musical phrase apex near the highest/loudest singing note
        if (n.velocity > maxVel + 0.04 || (n.note > maxPitch && n.velocity >= maxVel - 0.06)) {
          maxVel = Math.max(maxVel, n.velocity);
          maxPitch = Math.max(maxPitch, n.note);
          peakTime = n.at + Math.min(0.45, n.holdSec * 0.5);
        }
        j++;
      }

      const avgVel = sumVel / count;
      const span = Math.max(0.25, endSec - startSec);
      const peakFrac = Math.max(0.28, Math.min(0.76, (peakTime - startSec) / span));
      const baseDyn = Math.max(0.28, Math.min(0.68, avgVel * 0.72));
      const peakDyn = Math.max(baseDyn + 0.14, Math.min(0.95, maxVel * 1.08 + 0.08));
      const endDyn = Math.max(0.24, baseDyn * 0.78);

      arcs.push({ startSec, endSec: endSec + 0.25, startDyn: baseDyn, peakDyn, peakFrac, endDyn });
      idx = j;
    }
    phrasesByRig.set(rig, arcs);
  }

  return { events: deduped, phrasesByRig, routing };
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
  const breath = Math.sin(sec * 2.15 + p.startSec) * 0.032;
  return Math.max(0.18, Math.min(0.98, dyn + breath));
}

export class OpusRendererCore {
  readonly sampleRate: number;
  private readonly mod: WebAssembly.Module;
  private readonly score: SerializedOpusScore;
  private readonly events: ScheduledOpusEvent[];
  private readonly phrasesByRig: Map<OpusRigId, PhraseArc[]>;
  private readonly routing: Map<OpusRigId, OpusRigId>;
  private readonly hall: ChamberAcousticsEngine;
  private readonly chairs = new Map<OpusRigId, ActiveChair>();
  private readonly chamberMode: boolean;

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
    opts: { venue?: AcousticVenueId; hallMix?: number; roomAir?: boolean } = {},
  ) {
    this.mod = wasmModule;
    this.score = score;
    this.sampleRate = sampleRate;
    this.chamberMode = isChamberScore(score);

    const prepared = prepareExpressiveScore(score, this.chamberMode);
    this.events = prepared.events;
    this.phrasesByRig = prepared.phrasesByRig;
    this.routing = prepared.routing;

    this.hall = new ChamberAcousticsEngine({
      sampleRate,
      venue: opts.venue ?? score.venue,
      masterGain: this.chamberMode ? 1.38 : 1.28,
      hallMix: opts.hallMix ?? 1.0,
      roomAir: opts.roomAir ?? true,
    });

    // Mid-work join: silently pre-roll 1.5 s so sustained strings and the 16-ch hall bloom smoothly!
    const clampedStart = Math.max(0, Math.min(score.durationSec, startSec));
    const preRollSec = clampedStart >= 1.8 ? 1.5 : 0;
    const renderOriginSec = clampedStart - preRollSec;
    this.cursorFrame = Math.round(renderOriginSec * sampleRate);

    this.nextEventIdx = this.events.findIndex((e) => e.at >= renderOriginSec - 1e-6);
    if (this.nextEventIdx < 0) this.nextEventIdx = this.events.length;

    // Pre-instantiate opening chairs (builds ARCO deep-body FFTs once at init, not during chunk 0!)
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

  setVenue(venueId: AcousticVenueId): void {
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
    x.pa_set_position(eng, spec.stageX * 0.55, 0.08, -spec.stageDepth);

    const params = spec.buildParams({ chamber: this.chamberMode });
    for (let i = 0; i < params.length; i++) {
      x.pa_set_param(eng, params[i][0], params[i][1]);
    }
    x.pa_reset_transport(eng, this.cursorFrame);
    x.pa_clear_schedule(eng);

    const isOrchestra = spec.engine === 'arco' || spec.engine === 'aulos' || spec.engine === 'cornu';
    const usesWasmModDyn = spec.engine === 'arco' && SOLO_MOD_DYN_STRINGS.has(id);
    const phrases = this.phrasesByRig.get(id) ?? [];
    const profile = acousticProfileForChair(id);
    const eqBody = new StereoBiquad();
    const eqTame = new StereoBiquad();
    const eqRadLp = new StereoBiquad();
    eqBody.setPeaking(this.sampleRate, profile.bodyHz, profile.bodyQ, profile.bodyDb);
    eqTame.setPeaking(this.sampleRate, profile.tameHz, profile.tameQ, profile.tameDb);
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
      breathGain: 1.0,
      airStateL: 0,
      airStateR: 0,
      itdBufL: new Float32Array(MAX_ITD),
      itdBufR: new Float32Array(MAX_ITD),
      itdIdx: 0,
      phrases,
      phraseCursor: 0,
    };

    if (isOrchestra) {
      // Solo ARCO strings use real Schelleng-window `AR.MOD_DYN = 1` hairpins (zero wheel vibrato!);
      // CORNU, AULOS & pooled ARCO stay at 0 so pitch lock & per-voice balance stay rock solid!
      x.pa_set_mod_wheel(eng, usesWasmModDyn ? 0.46 : 0);
    }

    this.chairs.set(id, chair);
    return chair;
  }

  private applyArticulationIfChanged(chair: ActiveChair, artic?: OpusArticulation): void {
    if (!artic || artic === chair.lastArtic) return;
    const eng = OPUS_RIGS[chair.id].engine;
    if (eng !== 'arco' && eng !== 'aulos' && eng !== 'cornu') return;
    // Keep pooled ensemble on smooth sustain so simultaneous voices don't clobber each other
    if (chair.id === 'stringQuartet' || chair.id === 'stringOrchestra') return;
    chair.lastArtic = artic;

    // Acoustic safety guard:
    //  • CORNU: NEVER leave ART_LEGATO (CN.ARTIC = 1), because non-legato articulations inject
    //    a -6..-24 cent beginner pitch scoop + attack buzz spike (`cornu.rs:643,929`).
    //  • ARCO: NEVER switch to A_MARCATO (AR.ARTIC = 9), because its 2.5×1.5 = 3.75× bow-force
    //    spike drives strings past Schelleng's scratch threshold (`arco.rs:904,911`).
    if (eng === 'cornu') {
      if (artic === 'con-sordino') chair.x.pa_set_param(chair.eng, CN.MUTE, 1);
      else chair.x.pa_set_param(chair.eng, CN.MUTE, 0);
      chair.x.pa_set_param(chair.eng, CN.ARTIC, 1);
      return;
    }
    if (eng === 'arco' && artic === 'marcato') {
      chair.x.pa_set_param(chair.eng, AR.ARTIC, 1); // clean Détaché without scratch crunch!
      return;
    }

    const mapped = artic === 'detache' ? 'legato' : artic;
    const pairs = orchestraNoteExpressionParams(eng as OrchestraFamily, mapped);
    for (let i = 0; i < pairs.length; i++) {
      // Never allow an articulation helper to overwrite our de-overdriven DYNAMICS or BRASSINESS ceiling!
      const pid = pairs[i][0];
      if (pid === AR.DYNAMICS || pid === CN.DYNAMICS || pid === CN.BRASSINESS) continue;
      chair.x.pa_set_param(chair.eng, pid, pairs[i][1]);
    }
  }

  /**
   * Render the next `durationSec` seconds of continuous stereo concert audio from `this.cursorFrame`.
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

    const chunkEngineActive = new Set<OpusRigId>();
    const logicalActiveByEngine = new Map<OpusRigId, Set<OpusRigId>>();
    const events = this.events;

    while (this.nextEventIdx < events.length) {
      const e = events[this.nextEventIdx];
      if (e.at >= endSec) break;
      this.nextEventIdx++;
      if (e.at < startSec - 0.05) continue;

      const chair = this.ensureChair(e.engineRig, startSec);
      if (chair.syncedFrame < startFrame) {
        chair.x.pa_reset_transport(chair.eng, startFrame);
        chair.syncedFrame = startFrame;
      }
      if (e.articulation) this.applyArticulationIfChanged(chair, e.articulation);

      const onFrame = Math.max(startFrame, Math.round(e.at * sr));
      const offFrame = Math.max(onFrame + 64, Math.round((e.at + e.holdSec) * sr));
      const vid = chair.nextVoiceId++;
      chair.x.pa_schedule_note_on(chair.eng, e.note, e.velocity, vid, onFrame);
      chair.x.pa_schedule_note_off(chair.eng, vid, offFrame);
      chair.lastNoteEndSec = Math.max(chair.lastNoteEndSec, e.at + e.holdSec);
      chunkEngineActive.add(e.engineRig);

      let logSet = logicalActiveByEngine.get(e.engineRig);
      if (!logSet) {
        logSet = new Set<OpusRigId>();
        logicalActiveByEngine.set(e.engineRig, logSet);
      }
      logSet.add(e.rig);
    }

    // Collect ONLY chairs that have active notes or ringing acoustic release tails in [startSec, endSec)
    const activeList: Array<{ chair: ActiveChair; gain: number; sumSq: number }> = [];
    for (const chair of this.chairs.values()) {
      const spec = OPUS_RIGS[chair.id];
      const tailEnd = chair.lastNoteEndSec + spec.tailSec;
      if (!chunkEngineActive.has(chair.id) && startSec > tailEnd) continue;
      if (chair.syncedFrame < startFrame) {
        chair.x.pa_reset_transport(chair.eng, startFrame);
        chair.syncedFrame = startFrame;
      }
      activeList.push({ chair, gain: spec.gain, sumSq: 0 });
    }

    // Block-by-block render with live CC1 musical phrasing + per-chair 3D distance air absorption & ITD -> Shoebox Hall
    let done = 0;
    let chunkEnergySq = 0;

    while (done < frames) {
      const n = Math.min(BLOCK, frames - done);
      const blockSec = (startFrame + done) / sr;
      this.dryL.fill(0, 0, n);
      this.dryR.fill(0, 0, n);
      this.wetL.fill(0, 0, n);
      this.wetR.fill(0, 0, n);

      for (let cIdx = 0; cIdx < activeList.length; cIdx++) {
        const entry = activeList[cIdx];
        const ch = entry.chair;
        const { x, eng, proj, profile, eqBody, eqTame, eqRadLp } = ch;

        // Live musical phrasing on every 256-sample block (~5.3 ms):
        //  1. Solo ARCO chairs drive real Schelleng-window bow speed+force (`pa_set_mod_wheel` in [0.28..0.66]).
        //  2. All orchestral chairs smoothly open/close acoustic bell/body radiation LPF & gentle breath swell!
        let targetBreath = 1.0;
        if (ch.isOrchestra && ch.phrases.length > 0) {
          const phraseDyn = evaluatePhraseCC1(ch, blockSec);
          if (ch.usesWasmModDyn) {
            const safeBowDyn = 0.28 + Math.max(0, Math.min(1, phraseDyn)) * 0.38;
            x.pa_set_mod_wheel(eng, safeBowDyn);
          }
          const normDyn = Math.max(0, Math.min(1, (phraseDyn - 0.22) / 0.72));
          const lpHz = profile.lpMinHz + (profile.lpMaxHz - profile.lpMinHz) * normDyn;
          eqRadLp.setLowpass(sr, lpHz, profile.lpQ);
          if (profile.breathDepth > 0 && !ch.usesWasmModDyn) {
            targetBreath = (1 - profile.breathDepth * 0.55) + normDyn * profile.breathDepth;
          }
        }

        x.pa_render(eng, n);
        ch.syncedFrame += n;
        const pL = x.pa_out_ptr(eng, 0);
        const pR = x.pa_out_ptr(eng, 1);
        const mem = x.memory.buffer;
        const vL = new Float32Array(mem, pL, n);
        const vR = new Float32Array(mem, pR, n);

        const g = entry.gain;
        let bg = ch.breathGain;
        const bgStep = (targetBreath - bg) / Math.max(1, n);
        const dL = proj.directL;
        const dR = proj.directR;
        const hSend = proj.hallSend;
        const air = proj.airDamp;
        const keep = 1 - air;
        const itd = proj.itdSamples;
        const delayL = itd < 0 ? Math.min(MAX_ITD - 2, -itd) : 0;
        const delayR = itd > 0 ? Math.min(MAX_ITD - 2, itd) : 0;
        let aL = ch.airStateL;
        let aR = ch.airStateR;
        let ii = ch.itdIdx;
        let localSq = 0;

        // Wide orchestral ensembles (ARCO Quartet/Quintet) already encode physical stage panning
        // internally — preserve their full stereo spread while still applying distance air & hall send!
        const stereoW = (ch.id === 'stringQuartet' || ch.id === 'stringOrchestra' || ch.id === 'pizzicato') ? 0.92 : 0.48;
        const monoW = 1 - stereoW;

        for (let i = 0; i < n; i++) {
          bg += bgStep;
          const sc = g * bg;
          // Acoustic wooden body / brass bell radiation shaper (zero-latency biquad cascade)
          const shapedL = eqRadLp.processL(eqTame.processL(eqBody.processL(vL[i] * sc)));
          const shapedR = eqRadLp.processR(eqTame.processR(eqBody.processR(vR[i] * sc)));

          aL = keep * shapedL + air * aL;
          aR = keep * shapedR + air * aR;
          localSq += aL * aL + aR * aR;

          const mono = (aL + aR) * 0.5;
          const stageL = (mono * monoW + aL * stereoW) * dL;
          const stageR = (mono * monoW + aR * stereoW) * dR;

          ch.itdBufL[ii] = stageL;
          ch.itdBufR[ii] = stageR;
          const rL = (ii - delayL + MAX_ITD) & (MAX_ITD - 1);
          const rR = (ii - delayR + MAX_ITD) & (MAX_ITD - 1);
          ii = (ii + 1) & (MAX_ITD - 1);

          const outDirectL = ch.itdBufL[rL];
          const outDirectR = ch.itdBufR[rR];

          this.dryL[i] += outDirectL;
          this.dryR[i] += outDirectR;
          this.wetL[i] += outDirectL * hSend;
          this.wetR[i] += outDirectR * hSend;
        }

        ch.breathGain = bg;
        ch.airStateL = aL;
        ch.airStateR = aR;
        ch.itdIdx = ii;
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
        this.chairs.delete(id);
      }
    }

    const renderMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const chunkSec = frames / sr;
    const rtf = renderMs > 0.1 ? (chunkSec * 1000) / renderMs : 999;

    // Report RMS meters per logical chair so the Grand Concert Hall 3D Stage Radar lights up
    // every playing string, woodwind, brass, keyboard, and percussion seat accurately!
    const chairLevels: Partial<Record<OpusRigId, number>> = {};
    const activeLogicalRigs = new Set<OpusRigId>();
    for (const entry of activeList) {
      const rms = Math.sqrt(entry.sumSq / Math.max(1, frames * 2));
      const level = Math.min(1, rms * 4.5);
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

    const totalRms = Math.sqrt(chunkEnergySq / Math.max(1, frames * 2));
    const dynamicEnergy = Math.min(1, Math.max(0, totalRms * 3.8));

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
    }
    this.chairs.clear();
  }
}
