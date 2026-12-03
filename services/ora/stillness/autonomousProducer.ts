// The Endless Hour's producer: harmony, breath-pulse and orchestration from one deterministic
// timeline. It emits MIDI-like events; instruments merely perform them.
//
// WHAT CHANGED, AND WHY
//
// The first producer thought in bars and grooves: one chord a bar, a six-scene arrangement, a
// kick with an anticipation, a "driving" mood when arousal ran high. It sounded produced. It
// was also working against the channel. The research on music for down-regulation is fairly
// consistent about what helps, and this version is written to it:
//
//   • Slow, and slower than the heart. Tempi under ~60 BPM, and pauses, lower heart rate and
//     breathing rate; faster music raises them (Bernardi et al., Heart 2006). The unit of time
//     here is the BREATH, not the bar — one musical "bar" is one breath cycle, which the
//     emotional engine already paces toward ~10 s (six breaths a minute, the resonance
//     frequency for heart-rate variability). Four soft beats per breath ≈ 24 BPM.
//   • Slow harmonic rhythm. A chord holds for two to four breaths, never one. Frequent change is
//     information, and information is engagement — the opposite of rest.
//   • Minimal voice motion. Chords are voice-led: common tones are held, other voices move to the
//     nearest note. A pad that leaps between root-position chords is a series of small events;
//     one that glides is a single sound changing colour.
//   • Consonance and openness. Sus2, add9, maj7 and open fifths only; no dominant pull, no
//     "driving" progression. The resolution is deferred indefinitely, which is what lets a mind
//     stop anticipating.
//   • The arpeggio breathes. Notes climb on the inhale and fall on the exhale, so the contour of
//     the music is a cue for the breath without ever being an instruction.
//   • The pulse is a heartbeat, not a kick: once per breath, at the top of the exhale, soft, and
//     absent from Depth. It is felt, not counted.
//
// The listener's intention (from the second-screen check-in) picks the harmonic colour — see
// `Intention` below — but never the tempo. The breath owns the tempo.

import { chordNotes, progressionsFor, type ChordSymbol, type ProgressionMood } from '../../melos/composition/harmony';
import type { SessionState } from './emotionalEngine';

export type ProducerPart = 'chord' | 'bass' | 'arp' | 'kick';
export interface ProducerEvent { at: number; part: ProducerPart; notes: number[]; velocity: number; holdSec: number; bar: number }
export interface ProducerScore {
  progressionId: string;
  events: ReadonlyArray<ProducerEvent>;
  chordAt(t: number): ProducerEvent;
}

/**
 * What the listener said they wanted, if they told us. Each maps to a harmonic colour:
 *
 *   rest     floating fifths, sus chords — nothing asks to resolve
 *   ease     warm major-seventh colour; anxiety settles in consonance it can predict
 *   release  reflective minor-sevenths; meets heaviness rather than cheering it up
 *   clarity  open, bright add9 — awake but unhurried
 *   sleep    the most suspended, lowest register, thinnest texture
 */
export type Intention = 'rest' | 'ease' | 'release' | 'clarity' | 'sleep';

const INTENTION_MOOD: Record<Intention, ProgressionMood> = {
  rest: 'suspended', ease: 'peaceful', release: 'reflective', clarity: 'uplifting', sleep: 'suspended',
};

/** Breaths per chord, by phase. Depth holds longest. */
const BREATHS_PER_CHORD = { arrival: 2, settling: 2, depth: 4, turn: 3, return: 2 } as const;

const hash = (seed: number, n: number) => {
  let h = Math.imul((seed ^ n) >>> 0, 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * Voice-lead toward a new chord: each target pitch class is placed in the octave nearest the
 * previous voice it replaces, so common tones stay put and everything else moves by a step or two.
 */
export function voiceLead(prev: number[] | null, target: number[]): number[] {
  if (!prev || !prev.length) return [...target].sort((a, b) => a - b);
  const p = [...prev].sort((a, b) => a - b);
  const centre = p.reduce((s, n) => s + n, 0) / p.length;
  const used = new Set<number>();
  const out: number[] = [];
  for (const n of [...target].sort((a, b) => a - b)) {
    const pc = ((n % 12) + 12) % 12;
    // The voice this note should come from: the nearest unused previous voice.
    let best = 0, bestD = Infinity;
    p.forEach((v, i) => {
      if (used.has(i)) return;
      const cand = v + ((((pc - v) % 12) + 18) % 12) - 6;
      const d = Math.abs(cand - v);
      if (d < bestD) { bestD = d; best = i; }
    });
    const anchor = Number.isFinite(bestD) ? p[best] : centre;
    used.add(best);
    out.push(anchor + ((((pc - anchor) % 12) + 18) % 12) - 6);
  }
  // Keep the voicing from drifting out of register over a long arc.
  const mean = out.reduce((s, n) => s + n, 0) / out.length;
  const shift = Math.abs(mean - centre) > 7 ? Math.round((centre - mean) / 12) * 12 : 0;
  return out.map((n) => n + shift).sort((a, b) => a - b);
}

function moodFor(initial: SessionState, intention?: Intention): ProgressionMood {
  if (intention) return INTENTION_MOOD[intention];
  // Never 'driving'. A high-arousal arrival is met with warmth, not momentum.
  return initial.arousal < 0.4 ? 'suspended' : initial.arousal > 0.7 ? 'reflective' : 'peaceful';
}

export function composeProducer(
  seed: number,
  durationSec: number,
  stateAt: (t: number) => SessionState,
  intention?: Intention,
): ProducerScore {
  const initial = stateAt(0);
  const mood = moodFor(initial, intention);
  const choices = progressionsFor(mood).filter((p) => !p.mood.includes('driving'));
  const progression = choices[Math.floor(hash(seed, 1) * choices.length)] ?? progressionsFor('peaceful')[0];
  // Tonic in the low-middle of the keyboard; sleep sits a tone lower.
  const tonic = [0, 2, 5, 7, 9][Math.floor(hash(seed, 2) * 5)] - (intention === 'sleep' ? 2 : 0);
  const events: ProducerEvent[] = [];
  let t = 0, breath = 0, chordIdx = 0, breathsLeft = 0;
  let current: number[] | null = null;

  while (t < durationSec && breath < 4000) {
    const state = stateAt(t);
    // One breath is the bar. Clamp so a malformed state can never produce a fast pulse.
    const breathSec = Math.max(6, Math.min(14, state.breathRate));
    const beat = breathSec / 4;

    if (breathsLeft <= 0) {
      const hold = BREATHS_PER_CHORD[state.phase] ?? 2;
      const symbol: ChordSymbol = progression.chords[chordIdx % progression.chords.length];
      const register = Math.round(46 - state.depth * 4 - (intention === 'sleep' ? 3 : 0));
      current = voiceLead(current, chordNotes(symbol, tonic, register));
      // Hold until the next change plus a little overlap, so the pad never gaps.
      let span = 0, tt = t;
      for (let k = 0; k < hold && tt < durationSec; k++) { const b = Math.max(6, Math.min(14, stateAt(tt).breathRate)); span += b; tt += b; }
      events.push({ at: t, part: 'chord', notes: current, velocity: 0.46, holdSec: span + 1.5, bar: breath });
      // Bass: the root, under the whole chord, once. Absent at the very top of the arc.
      if (state.phase !== 'arrival' || hash(seed, breath + 7) < 0.5) {
        const root = Math.min(...current);
        events.push({ at: t + 0.15, part: 'bass', notes: [root - 12 - (root - 12 > 40 ? 12 : 0)], velocity: 0.42, holdSec: span + 1, bar: breath });
      }
      breathsLeft = hold;
      chordIdx++;
    }

    // The breath-shaped arpeggio. Inhale (first ~40% of the cycle) climbs, exhale falls.
    const density = state.phase === 'depth' ? 0.28 : state.phase === 'turn' ? 0.45
      : state.phase === 'settling' ? 0.62 : 0.55;
    const tones = [...(current ?? [])].sort((a, b) => a - b);
    const lift = tones.map((n) => n + 12);
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      if (hash(seed ^ breath, s + 20) >= density * (intention === 'sleep' ? 0.6 : 1)) continue;
      const frac = s / steps;
      const inhale = frac < 0.4;
      const pool = inhale ? lift : [...lift].reverse();
      const idx = inhale ? Math.floor((frac / 0.4) * pool.length) : Math.floor(((frac - 0.4) / 0.6) * pool.length);
      const n = pool[Math.min(pool.length - 1, idx)];
      if (n === undefined) continue;
      // Softer at the ends of the breath, fullest at the turn from in to out.
      const vel = 0.30 + 0.12 * Math.sin(Math.PI * Math.min(1, frac / 0.4));
      events.push({ at: t + frac * breathSec, part: 'arp', notes: [n], velocity: vel, holdSec: beat * 1.6, bar: breath });
    }

    // The heartbeat: once per breath at the top of the exhale. Not in Depth; quiet in the Turn.
    if (state.phase !== 'depth' && !(intention === 'sleep' && state.phase !== 'arrival')) {
      events.push({ at: t + breathSec * 0.4, part: 'kick', notes: [29], velocity: state.phase === 'turn' ? 0.26 : 0.36, holdSec: 0.6, bar: breath });
    }

    t += breathSec;
    breath++;
    breathsLeft--;
  }
  events.sort((a, b) => a.at - b.at || a.part.localeCompare(b.part));
  const chords = events.filter((e) => e.part === 'chord');
  return {
    progressionId: progression.id,
    events,
    chordAt: (at) => {
      let found = chords[0];
      for (const chord of chords) { if (chord.at <= at) found = chord; else break; }
      return found;
    },
  };
}
