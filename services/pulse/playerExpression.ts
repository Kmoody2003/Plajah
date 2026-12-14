// Pulse 8.3 — Session players who play like seasoned musicians, not like a sequencer.
//
// Kenne: "the saxophone is not being played well, it's missing a lot of flavour and expression and
// feels like an amateur just learning how to play; this is true for horns and the other instruments".
// A Pulse note was a key press: fixed pitch, LYRA's own vibrato switching on after the same delay on
// every note, the same level from attack to release.
//
// Two layers, both deterministic from the song seed so every screen hears the same performance:
//   1. Phrase dynamics (on the notes): a phrase leans toward its peak note and relaxes after it,
//      notes after a breath speak a little stronger, short pickups are ghosted, the last note of a
//      line lets go. Every melodic seat (lead, the listener's soloist, guests, the piano).
//   2. Note motion (per-voice pitch bend, every ~10 ms while the note sounds): the 8.9 horn players'
//      habits (services/opus/hornExpression.ts) — scoops into long notes, a vibrato that arrives late
//      and changes speed, falls and doits at phrase ends, slow drift. Horns and reeds get the full
//      jazz feel; synth leads a lighter, modern one (a late vibrato on held notes, an occasional
//      scoop, no falls).

import { DEFAULT_HORN_FEEL, JAZZ_HORN_FEEL, hornAt, hornRng, planHornNote, type HornFeel, type HornNoteShape } from '../opus/hornExpression';
import type { PulseNoteEvent, PulseSeatId } from './algorithms';
import type { SeatRecipe } from './styles';

/** Bend range the renderer sets on an expressive seat (semitones): room for a fall. */
export const EXPRESSION_BEND_SEMIS = 4;
const MELODIC: ReadonlySet<PulseSeatId> = new Set(['lead', 'unique', 'guest', 'keys']);

/** Which 8.9 horn chair's character a Pulse patch plays with, or 'synth', or null (no motion). */
export function expressionRig(recipe: SeatRecipe): string | null {
  const p = `${recipe.preset} ${recipe.credit}`.toLowerCase();
  if (recipe.engine === 'clavis' || recipe.engine === 'elektra') return null; // keys don't bend
  if (/tenor/.test(p)) return 'jzTenor';
  if (/bari/.test(p)) return 'jzBari';
  if (/soprano/.test(p)) return 'jzSoprano';
  if (/sax|alto/.test(p)) return 'jzAlto';
  if (/flugel|cornet/.test(p)) return 'jzCornet';
  if (/harmon|mute/.test(p)) return 'jzHarmon';
  if (/trumpet|brass|horn section/.test(p) && recipe.engine === 'lyra') return 'jzTrumpet';
  if (/trombone/.test(p)) return 'jzTrombone';
  if (/clarinet|flute|whistle|ney|shakuhachi|duduk|oboe/.test(p)) return 'jzClarinet';
  // Plucked, struck and bowed acoustic patches keep their own physics.
  if (/guitar|nylon|strat|harp|kalimba|marimba|bell|piano|rhodes|koto|pluck|vibraphone|steelpan|violin|cello|string/.test(p)) return null;
  if (recipe.engine === 'fulgur' || recipe.engine === 'gravis' || recipe.engine === 'upright' || recipe.engine === 'bajo' || recipe.engine === 'klasma') return null;
  return 'synth';
}

/** Modern synth-lead habits: a late, narrow vibrato on held notes, an occasional scoop, no falls. */
const SYNTH_FEEL: HornFeel = {
  vibCents: 11, vibRateHz: 5.4, vibDelaySec: 0.42, terminal: 0.55,
  scoopChance: 0.1, scoopCents: 35, fallChance: 0, doitChance: 0, swellDb: 0, wobbleDb: 0,
};

export function feelFor(styleId: string, rig: string): HornFeel {
  if (rig === 'synth') return SYNTH_FEEL;
  if (/jazz/.test(styleId)) return JAZZ_HORN_FEEL['after-hours'];
  if (/funk|disco/.test(styleId)) return JAZZ_HORN_FEEL['big-band'];
  if (/soul|trap-soul|boom/.test(styleId)) return JAZZ_HORN_FEEL['classic-blues'];
  if (/latin|reggaeton|afro/.test(styleId)) return JAZZ_HORN_FEEL.kc;
  // Club and pop sax / brass: the smooth after-hours player, a touch more scoop.
  return { ...DEFAULT_HORN_FEEL, scoopChance: 0.24, vibDelaySec: 0.32 };
}

/** 1. Phrase dynamics on the melodic seats (in place, before rendering; deterministic). */
export function shapePhraseDynamics(notes: PulseNoteEvent[], seed: number, sectionStarts?: readonly number[]): number {
  let shaped = 0;
  const boundaries = sectionStarts && sectionStarts.length > 1 ? [...sectionStarts].sort((a, b) => a - b) : null;
  const crossesBoundary = (b0: number, b1: number) => {
    if (!boundaries) return false;
    for (const cut of boundaries) {
      if (cut > b0 + 0.001 && cut <= b1 + 0.001) return true;
    }
    return false;
  };
  for (const seat of MELODIC) {
    const line = notes.filter((n) => n.seat === seat).sort((a, b) => a.beat - b.beat);
    if (line.length < 3) continue;
    const r = hornRng((seed ^ seat.length * 0x51ed27) >>> 0);
    // Phrases: runs of notes with less than a beat of air between them (never crossing section boundaries).
    let a = 0;
    for (let i = 1; i <= line.length; i++) {
      const prevEnd = line[i - 1].beat + line[i - 1].len;
      if (
        i < line.length &&
        !crossesBoundary(line[i - 1].beat, line[i].beat) &&
        line[i].beat - prevEnd < 1 &&
        line[i].beat - line[a].beat < 16
      ) continue;
      const ph = line.slice(a, i);
      a = i;
      if (ph.length < 3) continue;
      // The peak: the highest note (the line leans toward it, then relaxes).
      let peak = 0;
      for (let k = 1; k < ph.length; k++) if (ph[k].midi > ph[peak].midi) peak = k;
      ph.forEach((n, k) => {
        const toPeak = k <= peak ? k / Math.max(1, peak) : 1 - (k - peak) / Math.max(1, ph.length - 1 - peak);
        let m = 0.86 + 0.2 * toPeak;
        if (k === 0) m *= 1.05;                                // speaks after the breath
        if (n.len < 0.3 && k > 0 && k < ph.length - 1) m *= 0.86; // passing notes and pickups lighter
        if (k === ph.length - 1) m *= n.len >= 1 ? 0.94 : 0.9; // the line lets go
        m *= 0.97 + r() * 0.06;                               // never the same twice
        n.vel = Math.max(0.08, Math.min(1, n.vel * m));
        shaped++;
      });
    }
  }
  return shaped;
}

/** 2. Per-note motion for one seat, planned across the whole song (gaps cross phrase renders). */
const planCache = new WeakMap<PulseNoteEvent[], Map<string, Map<PulseNoteEvent, HornNoteShape>>>();

export function planSeatMotion(
  notes: PulseNoteEvent[], seatId: PulseSeatId, recipe: SeatRecipe, styleId: string, bpm: number, seed: number,
): Map<PulseNoteEvent, HornNoteShape> | null {
  if (!MELODIC.has(seatId)) return null;
  const rig = expressionRig(recipe);
  if (!rig) return null;
  const key = `${seatId}|${recipe.preset}`;
  let byKey = planCache.get(notes);
  if (!byKey) planCache.set(notes, (byKey = new Map()));
  const hit = byKey.get(key);
  if (hit) return hit;
  const spb = 60 / bpm;
  const feel = feelFor(styleId, rig);
  const line = notes.filter((n) => n.seat === seatId && n.len * spb >= 0.12).sort((a, b) => a.beat - b.beat);
  const out = new Map<PulseNoteEvent, HornNoteShape>();
  const chair = rig === 'synth' ? 'jzAlto' : rig;
  let prevEnd = -99;
  let pStart = 0;
  for (let k = 0; k < line.length; k++) {
    const n = line[k];
    const at = n.beat * spb;
    const hold = n.len * spb;
    if (k > 0 && at - prevEnd > 0.3) pStart = k;
    let pEnd = k;
    while (pEnd + 1 < line.length && line[pEnd + 1].beat * spb - (line[pEnd].beat + line[pEnd].len) * spb <= 0.3) pEnd++;
    const t0 = line[pStart].beat * spb;
    const t1 = (line[pEnd].beat + line[pEnd].len) * spb;
    const next = line[k + 1];
    const r = hornRng((seed ^ Math.imul(k + 1, 0x9e3779b1) ^ seatId.length) >>> 0);
    const shape = planHornNote(chair, {
      at, hold, velocity: n.vel,
      gapBefore: at - prevEnd,
      gapAfter: next ? next.beat * spb - (at + hold) : 9,
      phrasePos: pEnd > pStart ? (at - t0) / Math.max(0.05, t1 - t0) : 0,
      phraseSec: t1 - t0,
    }, feel, r);
    // Synth leads: half the drift, no breath shapes.
    if (rig === 'synth') { shape.tuneCents *= 0.4; shape.driftCents *= 0.5; shape.endCents = 0; shape.endSec = 0; }
    // A slide (portamento) already moves the pitch: no scoop on top of it.
    if (n.slide || n.pitchBend !== undefined) { shape.scoopCents = 0; shape.scoopSec = 0; }
    out.set(n, shape);
    prevEnd = Math.max(prevEnd, at + hold);
  }
  byKey.set(key, out);
  return out;
}

/** The bend (−1..1 of EXPRESSION_BEND_SEMIS) a shape asks for at song time `sec`. */
export function bendAt(shape: HornNoteShape, sec: number): number {
  const h = hornAt(shape, Math.min(sec, shape.start + shape.hold));
  return Math.max(-1, Math.min(1, h.cents / (100 * EXPRESSION_BEND_SEMIS)));
}
