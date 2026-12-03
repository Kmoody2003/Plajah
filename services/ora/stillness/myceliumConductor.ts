// The Mycelial Ensemble — the Endless Hour's arpeggios, conducted rather than looped.
//
// Three seats from the Chora Session Band play the channel's moving parts:
//   Elena (harp)       — flowing, wide, the one who usually starts a thought
//   Theo  (felt piano) — sparse, rubato, answers with fewer notes and more space
//   Nova  (pluck)      — close, even, the pulse of the figure
//
// They are wired like a mycelial network rather than a band chart. Each chord, one player LEADS
// with a gesture (rolling, cascade, pendulum, bloom, ostinato, wide-arch). The gesture then travels
// out along the network's threads: each neighbour picks it up half a breath later per hop, and
// changes it the way a signal changes in transit — inverted, thinned, displaced an octave, slowed.
// So the texture is always one idea being passed around, not three loops running at once. That
// passing is what gives it intention and direction.
//
// The breath is the conductor's beat. One breath = one bar; figures rise on the inhale (first 40%)
// and fall on the exhale, matching the producer. Programming moods:
//   still    (Depth, Sleep)        — one voice, a few notes, every other breath
//   breath   (most of the hour)    — a led figure and its answers, gentle
//   passion  (Turn / Return, Clarity, Release; sparingly) — wider range, more notes, a
//            crescendo across the chord, still never faster than eight notes a breath
//
// Pure and deterministic: (seed, producer chords, state curve) → note events. Unit-testable.

import type { ArcPhase, SessionState } from './emotionalEngine';
import type { Intention, ProducerEvent } from './autonomousProducer';

export type EnsembleSeat = 'harp' | 'piano' | 'pluck';
export type EnsembleMood = 'still' | 'breath' | 'passion';
export type Gesture = 'rolling' | 'cascade' | 'pendulum' | 'bloom' | 'ostinato' | 'arch';

export interface EnsemblePlayer {
  seat: EnsembleSeat;
  /** Chora Session Band player who holds this seat (roster id + display name). */
  bandId: string;
  name: string;
  /** LYRA preset for harp/piano; the pluck seat uses the channel's own ONDA pluck. */
  preset: string;
  range: [number, number];
  /** How many of the gesture's notes this player tends to keep (1 = all). */
  density: number;
  /** Timing looseness, seconds. Theo breathes around the beat; Nova sits on it. */
  rubato: number;
  pan: number;
  /** Relative level. */
  level: number;
}

export const ENSEMBLE: EnsemblePlayer[] = [
  { seat: 'harp', bandId: 'elena', name: 'Elena', preset: 'lyra-orchestral-pedal-harp', range: [48, 88], density: 1.0, rubato: 0.03, pan: -0.42, level: 1.0 },
  { seat: 'piano', bandId: 'theo', name: 'Theo', preset: 'lyra-nordic-cinematic-felt', range: [52, 84], density: 0.55, rubato: 0.11, pan: 0.30, level: 0.85 },
  { seat: 'pluck', bandId: 'nova', name: 'Nova', preset: 'onda-meditation-pluck', range: [57, 81], density: 0.8, rubato: 0.0, pan: 0.05, level: 0.7 },
];

/**
 * The network: who hears whom, and how far apart they are (hops). Signals travel along these
 * threads; a figure reaches a player half a breath per hop after the leader.
 */
const THREADS: Record<EnsembleSeat, Array<{ to: EnsembleSeat; hops: number }>> = {
  harp: [{ to: 'pluck', hops: 1 }, { to: 'piano', hops: 2 }],
  piano: [{ to: 'harp', hops: 1 }, { to: 'pluck', hops: 2 }],
  pluck: [{ to: 'piano', hops: 1 }, { to: 'harp', hops: 1 }],
};

export interface EnsembleEvent {
  at: number;
  seat: EnsembleSeat;
  note: number;
  velocity: number;
  holdSec: number;
  pan: number;
  /** For display and tests: what the conductor asked for. */
  gesture: Gesture;
  mood: EnsembleMood;
  leader: boolean;
}

export interface EnsembleScore {
  events: EnsembleEvent[];
  /** One entry per chord: who led, what gesture, which mood — the conductor's log. */
  plan: Array<{ at: number; leader: EnsembleSeat; gesture: Gesture; mood: EnsembleMood }>;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function moodFor(phase: ArcPhase, intention: Intention | undefined, roll: number): EnsembleMood {
  if (phase === 'depth' || intention === 'sleep') return 'still';
  if (phase === 'arrival') return roll < 0.5 ? 'still' : 'breath';
  const passionate = phase === 'turn' || phase === 'return';
  const openTo = intention === 'clarity' || intention === 'release' || intention === undefined;
  if (passionate && openTo && roll < (intention ? 0.55 : 0.35)) return 'passion';
  return 'breath';
}

/** The chord spread across a player's range, low to high. */
function ladder(chord: number[], range: [number, number]): number[] {
  const pcs = [...new Set(chord.map((n) => ((n % 12) + 12) % 12))];
  const out: number[] = [];
  for (let n = range[0]; n <= range[1]; n++) if (pcs.includes(n % 12)) out.push(n);
  return out;
}

/** A gesture as indices into a ladder, `steps` long. */
function shape(g: Gesture, steps: number, len: number, start: number): number[] {
  const idx: number[] = [];
  const clamp = (i: number) => Math.max(0, Math.min(len - 1, i));
  const rise = Math.max(1, Math.round(steps * 0.4));
  for (let i = 0; i < steps; i++) {
    const up = i < rise ? i : rise - (i - rise) * (rise / Math.max(1, steps - rise));
    switch (g) {
      case 'rolling': idx.push(clamp(start + Math.round(up))); break;
      case 'cascade': idx.push(clamp(start + rise - i)); break;
      case 'pendulum': idx.push(clamp(i % 2 === 0 ? start : start + 2 + Math.floor(i / 2))); break;
      case 'bloom': idx.push(clamp(start + (i % 2 === 0 ? i : -Math.floor(i / 2)))); break;
      case 'ostinato': idx.push(clamp(start + [0, 2, 1][i % 3])); break;
      case 'arch': idx.push(clamp(start + Math.round(up * 1.6))); break;
    }
  }
  return idx;
}

/** How a figure changes as it travels one thread to a neighbour. */
function transform(idx: number[], hops: number, r: () => number, len: number): number[] {
  let out = idx.slice();
  const pick = r();
  if (pick < 0.35) { const top = Math.max(...out); out = out.map((i) => top - i + Math.min(...idx)); } // inversion
  else if (pick < 0.6) out = out.filter((_, i) => i % 2 === 0);                                       // thinned
  else if (pick < 0.8) out = out.map((i) => i + 2);                                                   // displaced up
  if (hops > 1) out = out.filter((_, i) => i % 2 === 0 || r() < 0.3);                                 // fades with distance
  return out.map((i) => Math.max(0, Math.min(len - 1, i)));
}

const GESTURES: Gesture[] = ['rolling', 'cascade', 'pendulum', 'bloom', 'ostinato', 'arch'];

/**
 * Score the ensemble for a whole session, given the producer's chords.
 * `stateAt` is the session's own state curve, so breath length and phase are the real ones.
 */
export function composeEnsemble(
  seed: number,
  chords: ReadonlyArray<ProducerEvent>,
  stateAt: (t: number) => SessionState,
  intention?: Intention,
): EnsembleScore {
  const r = rng(seed ^ 0x6d7963);
  const events: EnsembleEvent[] = [];
  const plan: EnsembleScore['plan'] = [];
  let lastGesture: Gesture | null = null;
  let leaderIdx = Math.floor(r() * ENSEMBLE.length);

  for (const ch of chords) {
    if (ch.part !== 'chord') continue;
    const st = stateAt(ch.at);
    const B = Math.max(6, Math.min(14, st.breathRate));
    const mood = moodFor(st.phase, intention, r());
    // The conductor never asks for the same gesture twice running.
    let g = GESTURES[Math.floor(r() * GESTURES.length)];
    if (g === lastGesture) g = GESTURES[(GESTURES.indexOf(g) + 1 + Math.floor(r() * 4)) % GESTURES.length];
    lastGesture = g;
    // Leadership passes around the network, but not every chord — a voice keeps a thought a while.
    if (r() < 0.45) leaderIdx = (leaderIdx + 1 + Math.floor(r() * 2)) % ENSEMBLE.length;
    const leader = ENSEMBLE[leaderIdx];
    plan.push({ at: ch.at, leader: leader.seat, gesture: g, mood });

    const breaths = Math.max(1, Math.round(ch.holdSec / B));
    const steps = mood === 'still' ? 3 : mood === 'passion' ? 8 : 6;
    const baseVel = mood === 'still' ? 0.16 : mood === 'passion' ? 0.30 : 0.22;

    const voices: Array<{ p: EnsemblePlayer; delayBreaths: number; hops: number }> = [{ p: leader, delayBreaths: 0, hops: 0 }];
    if (mood !== 'still') {
      for (const th of THREADS[leader.seat]) {
        const p = ENSEMBLE.find((e) => e.seat === th.to)!;
        voices.push({ p, delayBreaths: 0.5 * th.hops, hops: th.hops });
      }
    }

    for (const v of voices) {
      const lad = ladder(ch.notes, v.p.range);
      if (lad.length < 3) continue;
      const start = Math.floor(lad.length * (mood === 'passion' ? 0.15 : 0.3) + r() * 2);
      const base = shape(g, steps, lad.length, start);
      const fig = v.hops === 0 ? base : transform(base, v.hops, r, lad.length);
      for (let b = 0; b < breaths; b++) {
        const bStart = ch.at + (b + v.delayBreaths) * B;
        if (bStart >= ch.at + ch.holdSec) break;
        // A chord can run on into Depth: the mood is re-read every breath, so Depth is always still.
        const m: EnsembleMood = stateAt(bStart).phase === 'depth' ? 'still' : mood;
        if (m === 'still' && v.hops > 0) continue;
        // Still: every other breath only. Breath: answers skip some breaths, so space opens up.
        if (m === 'still' && b % 2 === 1) continue;
        if (v.hops > 0 && m === 'breath' && r() < 0.35) continue;
        const swell = mood === 'passion' ? 0.75 + 0.5 * (b / Math.max(1, breaths - 1)) : 1;
        const n = fig.length;
        for (let i = 0; i < n; i++) {
          if (m === 'still' && i % 2 === 1) continue;
          if (v.p.density < 1 && r() > v.p.density) continue;
          // Rising notes spread over the inhale (40%), falling over the exhale.
          const frac = i < n * 0.4 ? (i / (n * 0.4)) * 0.4 : 0.4 + ((i - n * 0.4) / (n * 0.6)) * 0.55;
          const at = bStart + frac * B + (r() - 0.5) * 2 * v.p.rubato;
          if (at >= ch.at + ch.holdSec) continue;
          if (m !== 'still' && stateAt(at).phase === 'depth') continue;   // the breath crossed into Depth
          const peak = 1 - Math.abs(frac - 0.4) * 0.9;            // the top of the breath is loudest
          events.push({
            at, seat: v.p.seat, note: lad[fig[i]],
            velocity: Math.min(0.55, (m === 'still' ? 0.16 : baseVel) * swell * (0.75 + 0.35 * peak) * v.p.level * (v.hops ? 0.85 : 1)),
            // How long the string is excited, not how long it rings (the body rings on regardless).
            // Short: long holds stacked dozens of live voices and overran the audio thread.
            holdSec: v.p.seat === 'piano' ? 0.6 : v.p.seat === 'harp' ? 0.4 : 0.3,
            pan: v.p.pan + (r() - 0.5) * 0.15,
            gesture: g, mood: m, leader: v.hops === 0,
          });
        }
      }
    }
  }
  events.sort((a, b) => a.at - b.at);
  return { events, plan };
}
