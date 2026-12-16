// Pulse 8.3 — in-engine automation lanes (docs/pulse/pulse-composition-plan.md §3.5, Phase 3).
//
// The arrangement writes a cutoff lane per seat (filtered intro, rising build, open drop). Before
// Phase 3 that lane only drove a Web Audio biquad on the rendered stem — a fixed 12 dB filter over
// the whole synth, the "cheap filter on a bounce" sound. Here the same lane drives the instrument's
// OWN filter (ONDA/AURA/BAJO VCF 1, VOLTA's ladder + SVF) with frame-stamped `paramsAt` writes, so
// the sweep happens before the drive, the resonance and the unison stack, the way a producer rides
// a synth's cutoff. The lane is read relative to the preset: 0.85 = the preset as designed, lower
// closes it, the top of a build opens it past the preset. Builds also widen the unison stack.
import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import { CL } from '../melos/instruments/clavis/params';
import { EL } from '../melos/instruments/elektra/params';
import { FG } from '../melos/instruments/fulgur/params';
import { GV } from '../melos/instruments/gravis/params';
import { KL } from '../melos/instruments/klasma/params';
import { P as ONDA_P, F as ONDA_F, flt as ondaFlt } from '../melos/instruments/onda/params';
import { VOLTA } from '../melos/instruments/volta/params';
import type { PulseSeatId } from './algorithms';
import { scheduleParameterAnimators } from './parameterAnimator';
import type { SeatRecipe } from './styles';
import { autoValueAt, sectionAt, type PulseTrack } from './trackGenerator';

/** Lane value at which the preset plays exactly as designed. */
export const LANE_NEUTRAL = 0.85;
/** How far one unit of lane moves the engine cutoff (normalised, log-frequency) knob. */
const LANE_SPAN = 0.78;
/** Updates per beat — 8 keeps a sweep smooth without flooding the worklet queue. */
const STEPS_PER_BEAT = 8;

/** The cutoff/tone params of each engine that has a filter/tone knob the arrangement lane can ride. */
export function cutoffParamsFor(engine: SeatRecipe['engine']): number[] {
  switch (engine) {
    case 'onda': case 'aura': case 'bajo': return [ondaFlt(0, ONDA_F.CUTOFF)];
    case 'volta': return [VOLTA.LADDER_CUTOFF, VOLTA.SVF_CUTOFF];
    case 'klasma': return [KL.CUTOFF];
    case 'elektra': return [EL.TREBLE];
    case 'gravis': return [GV.TONE];
    case 'fulgur': return [FG.TONE];
    default: return []; // LYRA / VELA / TONOS / ARCO / CORNU / AULOS ride parameterAnimator + MPE expression!
  }
}

/** Lowest the lane may push each seat's filter (normalised) — bass never loses its fundamental. */
const FLOOR: Partial<Record<PulseSeatId, number>> = { bass: 0.3, harmony: 0.14, pad: 0.12, lead: 0.18, unique: 0.3 };

export function engineCutoff(base: number, lane: number, seat: PulseSeatId): number {
  const v = base + (lane - LANE_NEUTRAL) * LANE_SPAN;
  return Math.max(FLOOR[seat] ?? 0.12, Math.min(0.99, v));
}

/** Filter-env amount (bipolar, 0.5 = none) scaled by how open the lane is. */
export function envDepthFor(baseEnv: number, lane: number): number {
  const k = Math.max(0.2, Math.min(1, (lane - 0.2) / (LANE_NEUTRAL - 0.2)));
  return 0.5 + (baseEnv - 0.5) * k;
}

/** 0..1 progress through a build section at `beat`, else 0. */
export function buildProgressAt(track: PulseTrack, beat: number): number {
  const bar = beat / 4;
  for (const s of track.sections) {
    if (bar < s.startBar || bar >= s.startBar + s.bars) continue;
    return s.section === 'build' ? Math.max(0, Math.min(1, (bar - s.startBar) / Math.max(1, s.bars))) : 0;
  }
  return 0;
}

/**
 * Schedule the seat's automation lanes into the instrument for beats [b0, b1). Returns true when
 * the engine took the cutoff lane (the stem's post-render filter should then stay static).
 * Also drives real Hammond B3 Leslie Slow/Fast (`CL.ROTARY_FAST`) and expression pedal (`CL.SWELL`)
 * on CLAVIS B3 seats during Gospel breakdowns, builds, and climaxes!
 */
export function scheduleInstrumentLanes(opts: {
  inst: Instrument;
  track: PulseTrack;
  seatId: PulseSeatId;
  recipe: SeatRecipe;
  b0: number;
  b1: number;
  frameAt: (beat: number) => number;
}): boolean {
  const { inst, track, seatId, recipe, b0, b1, frameAt } = opts;

  // Hammond B3 Organ (CLAVIS b3-*): automate real Leslie Slow (Chorale) <-> Fast (Tremolo)
  // and foot-pedal expression swell (`CL.SWELL`) across phrases, builds, and Gospel climaxes!
  if (recipe.engine === 'clavis' && /^b3-/.test(recipe.preset)) {
    const step = 0.5;
    let lastFast = -1;
    let lastSwell = -1;
    for (let b = b0; b < b1 + 1e-6; b += step) {
      const sec = sectionAt(track, b);
      const driveLane = autoValueAt(track, seatId, 'drive', b, -1);
      const isClimax =
        driveLane >= 0.72 ||
        (sec.span.section === 'build' && sec.progress01 >= 0.5) ||
        (sec.span.section === 'drop' && sec.progress01 >= 0.5) ||
        (sec.span.section === 'breakdown' && track.identity?.breakdown === 'gospel' && sec.progress01 >= 0.5);
      const fast = isClimax ? 1 : 0;
      const baseSwell = driveLane >= 0 ? 0.55 + driveLane * 0.42 : 0.62 + sec.energy * 0.34;
      // Gentle breathing expression-pedal swell inside each 2-bar cycle
      const breath = 0.05 * Math.sin(((b % 8) / 8) * Math.PI);
      const swell = Math.max(0.45, Math.min(0.99, baseSwell + breath));
      const entries: Array<[number, number]> = [];
      if (fast !== lastFast) { entries.push([CL.ROTARY_ON, 1], [CL.ROTARY_FAST, fast]); lastFast = fast; }
      if (Math.abs(swell - lastSwell) >= 0.015) { entries.push([CL.SWELL, swell]); lastSwell = swell; }
      if (entries.length) inst.paramsAt(Math.max(0, frameAt(b)), entries);
    }
    return false;
  }

  // Run Chora's unified Parameter Animator across ALL 16 engines (waves + curves from modulators.ts)!
  scheduleParameterAnimators(opts);

  const ids = cutoffParamsFor(recipe.engine);
  if (!ids.length) return false;
  const bases = ids.map((id) => inst.paramValue(id));
  if (bases.some((b) => b === undefined)) return false;
  const hasLane = track.automation.some((pt) => pt.seat === seatId && pt.target === 'cutoff');
  if (!hasLane) return false;

  // Ride the filter envelope with the cutoff: a closed lane with the preset's full Env 2 amount
  // still opens on every note (the filter "quacks" brighter than the lane wants). Scale the env
  // depth toward zero as the lane closes — the way a producer pulls Env Amt down for a filtered intro.
  const envId = recipe.engine === 'onda' || recipe.engine === 'aura' || recipe.engine === 'bajo'
    ? ondaFlt(0, ONDA_F.ENV_AMT)
    : undefined;
  const baseEnv = envId !== undefined ? inst.paramValue(envId) : undefined;

  // Unison widening across builds (ONDA-family stacks only; the lead and chords carry the lift).
  const stack = (recipe.engine === 'onda' || recipe.engine === 'aura') && (seatId === 'harmony' || seatId === 'lead' || seatId === 'pad');
  const baseDetune = stack ? inst.paramValue(ONDA_P.UNISON_DETUNE) : undefined;
  const baseWidth = stack ? inst.paramValue(ONDA_P.UNISON_WIDTH) : undefined;

  const step = 1 / STEPS_PER_BEAT;
  let last: number[] = [];
  for (let b = b0; b < b1 + 1e-6; b += step) {
    const lane = autoValueAt(track, seatId, 'cutoff', b, LANE_NEUTRAL);
    const entries: Array<[number, number]> = ids.map((id, i) => [id, engineCutoff(bases[i]!, lane, seatId)]);
    if (envId !== undefined && baseEnv !== undefined) entries.push([envId, envDepthFor(baseEnv, lane)]);
    if (baseDetune !== undefined && baseWidth !== undefined) {
      const lift = buildProgressAt(track, b);
      entries.push([ONDA_P.UNISON_DETUNE, Math.min(1, baseDetune + lift * 0.14)]);
      entries.push([ONDA_P.UNISON_WIDTH, Math.min(1, baseWidth + lift * 0.22)]);
    }
    const values = entries.map((e) => e[1]);
    // Skip writes that would not move anything (long flat drops).
    if (last.length === values.length && values.every((v, i) => Math.abs(v - last[i]) < 0.002)) continue;
    last = values;
    inst.paramsAt(Math.max(0, frameAt(b)), entries);
  }
  return true;
}

/**
 * Linear gain that approximates the level a closed filter removes over beats [b0, b1): about
 * 12 dB per unit of lane below neutral on bright seats, 5 dB on bass (its energy is the
 * fundamental, which the floor keeps), never more than 9 dB.
 */
export function laneLevelLoss(track: PulseTrack, seatId: PulseSeatId, b0: number, b1: number): number {
  let sum = 0, n = 0;
  for (let b = b0; b < b1; b += 0.5) { sum += Math.max(0, LANE_NEUTRAL - autoValueAt(track, seatId, 'cutoff', b, LANE_NEUTRAL)); n++; }
  if (!n) return 1;
  const dbPerUnit = seatId === 'bass' ? 5 : 12;
  const lossDb = Math.min(9, (sum / n) * dbPerUnit);
  return Math.pow(10, -lossDb / 20);
}
