// Channel 8.9 — writing the tune itself (the head), the way songwriters and arrangers of each era
// did. Three ways in:
//   song  — a singable melody: two-bar phrases on a handful of rhythms songwriters lived on,
//           long notes on colour tones (the 6th, the 9th, the 3rd), stepwise notes between them,
//           phrases that arch, an A section restated, the high point in the bridge or the C
//           section, the last note home. (Broadway, ballads, cool, after hours, New Orleans.)
//   riff  — a two-bar blues riff from the key's blues scale, repeated against the moving chords
//           and answered: the Kansas City and swing-band way, and the 12-bar call and response.
//   bop   — a line written like a solo (vocab.ts), composed once for the A section and played
//           exactly the same each time it comes round, often with the trumpet in unison.
// Every head is a full chorus over the chorus chart (bars 0 … L−1) and is deterministic.

import { chordAt, chordPcs, chordScale, guideTones, nearest, pc, type Chord, type ChordBar } from './harmony';
import { hashSeed, rng, type TunePlan } from './plan';
import type { JazzStyle } from './styles';
import { degree, improvise, type LineContext } from './vocab';

export interface MelodyNote { bar: number; beat: number; len: number; midi: number; vel: number; grace?: number }

type Slot = Array<[number, number]>; // [start beat inside the two bars, length]

/** Two-bar phrase rhythms. The last of each set closes a section. */
const SONG_RHYTHMS: Slot[] = [
  [[0, 1.5], [1.5, 0.5], [2, 1], [3, 1], [4, 3]],
  [[0, 2], [2, 1], [3, 1], [4, 2], [6, 1]],
  [[0.5, 1], [1.5, 0.5], [2, 2], [4, 1], [5, 1], [6, 2]],
  [[0, 1], [1, 1], [2, 1], [3, 1], [4, 4]],
  [[1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 1.5], [4, 4]],
  [[0, 3], [3, 0.5], [3.5, 0.5], [4, 1], [5, 1], [6, 1.5]],
  [[0, 1], [1, 0.5], [1.5, 1.5], [3, 1], [4, 1], [5, 3]],
];
const SONG_CLOSE: Slot[] = [
  [[0, 1], [1, 1], [2, 2], [4, 4]],
  [[0, 2], [2, 2], [4, 4]],
  [[0, 1.5], [1.5, 0.5], [2, 2], [4, 4]],
];
/** New Orleans: marching syncopations, the Charleston figure, more notes. */
const TRAD_RHYTHMS: Slot[] = [
  [[0, 1.5], [1.5, 1], [2.5, 1.5], [4, 1], [5, 0.5], [5.5, 0.5], [6, 2]],
  [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 1], [3.5, 0.5], [4, 2], [6, 1], [7, 1]],
  [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 1], [4, 1.5], [5.5, 2.5]],
  [[0.5, 0.5], [1, 0.5], [1.5, 1], [2.5, 1.5], [4, 1], [5, 1], [6, 2]],
];
const TRAD_CLOSE: Slot[] = [[[0, 1], [1, 1], [2, 1], [3, 1], [4, 3]], [[0, 1.5], [1.5, 0.5], [2, 2], [4, 3]]];

/** Riff rhythms (two bars): short, syncopated, built to repeat. */
const RIFF_RHYTHMS: Slot[] = [
  [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 1], [3, 0.5], [3.5, 1]],
  [[0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 1], [3.5, 1.5]],
  [[0, 1], [1.5, 0.5], [2, 0.5], [2.5, 1.5], [4.5, 0.5], [5, 1]],
  [[0, 0.5], [0.5, 1], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1.5]],
  [[1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1], [4, 0.5], [4.5, 1]],
];
/** Key-relative blues-scale contours for riffs. */
const RIFF_SHAPES: number[][] = [
  [7, 10, 7, 3, 0, 3], [0, 3, 5, 6, 7, 3], [7, 9, 7, 4, 7, 0], [3, 4, 7, 9, 7, 3], [10, 7, 5, 3, 0, 0], [12, 10, 7, 10, 7, 3],
];

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

function chorusContext(plan: TunePlan, lo: number, hi: number, centre: number, blues: boolean): LineContext {
  const L = plan.chorus.length;
  return {
    chordAt: (beat) => chordAt(plan.chorus[((Math.floor(beat / 4) % L) + L) % L], beat - Math.floor(beat / 4) * 4),
    keyPc: plan.keyPc, blues, lo, hi, centre, energyAt: () => 0.62,
  };
}

function chordOf(chorus: ChordBar[], bar: number, beat: number): Chord {
  const L = chorus.length;
  return chordAt(chorus[((bar % L) + L) % L], beat);
}

/** Copy notes from one span of bars to another, nudging strong-beat notes onto the new chords. */
function restate(chorus: ChordBar[], notes: MelodyNote[], fromBar: number, bars: number, toBar: number, blues: boolean): MelodyNote[] {
  return notes.filter((n) => n.bar >= fromBar && n.bar < fromBar + bars).map((n) => {
    const bar = n.bar - fromBar + toBar;
    const c = chordOf(chorus, bar, n.beat);
    let midi = n.midi;
    const strong = n.beat % 1 === 0 && (n.beat % 2 === 0 || n.len >= 1);
    if ((strong || n.len >= 1.5) && !chordPcs(c).includes(pc(midi)) && !(blues && n.len < 1)) {
      midi = nearestTone(chordPcs(c), midi);
    }
    return { ...n, bar, midi };
  });
}

function nearestTone(pcs: number[], from: number): number {
  let best = from, bd = 99;
  for (let m = from - 4; m <= from + 4; m++) if (pcs.includes(pc(m)) && Math.abs(m - from) < bd) { bd = Math.abs(m - from); best = m; }
  return best;
}

/** Colour tones a songwriter holds a long note on. */
function colourTones(c: Chord, modern: boolean): number[] {
  const toks = c.quality === '7' || c.quality === '9' || c.quality === '13' || c.quality === '7b9' || c.quality === '7#9' || c.quality === '7alt' || c.quality === '+7'
    ? (modern ? ['3', '13', '9', '5', 'b7'] : ['3', '5', 'b7', '1'])
    : c.quality === '7sus4' || c.quality === '13sus4'
      ? ['4', '9', '13', '5', 'b7']
      : c.quality === 'm7' || c.quality === 'min' || c.quality === 'm6' || c.quality === 'm9' || c.quality === 'm11' || c.quality === 'mMaj7'
        ? (modern ? ['b3', '9', '5', '11', '7'] : ['b3', '5', '1'])
        : c.quality === 'm7b5' || c.quality === 'o7' ? ['b3', 'b5', '1']
          : c.quality === 'maj7#11' ? ['3', '#11', '9', '5', 'maj7']
            : (modern ? ['3', '6', '9', '5', 'maj7'] : ['3', '5', '6', '1']);
  return toks.map((t) => pc(c.root + degree(c, t)));
}

// ── song ──────────────────────────────────────────────────────────────────────────────────────

function songHead(plan: TunePlan, st: JazzStyle | null, centre: number, trad: boolean): MelodyNote[] {
  const r = rng(hashSeed(plan.seed, 'song'));
  const chorus = plan.chorus;
  const L = chorus.length;
  const modern = st?.modernHarmony ?? true;
  const rhythms = trad ? TRAD_RHYTHMS : SONG_RHYTHMS;
  const closes = trad ? TRAD_CLOSE : SONG_CLOSE;
  const out: MelodyNote[] = [];
  let prev = centre;

  /** Write a section of `slots` two-bar phrases starting at `bar`, rising to `peakAt` slot. */
  const section = (bar: number, rh: Slot[], lift: number) => {
    rh.forEach((slot, si) => {
      const phraseBar = bar + si * 2;
      // the arch: up through the first phrases of the section, down to its close
      const archTarget = centre + lift + (si === 0 ? 0 : si === 1 ? 2 : si === 2 ? 4 : -1);
      const longIdx = slot.map((x, k) => (x[1] >= 1.5 ? k : -1)).filter((k) => k >= 0);
      const notes: MelodyNote[] = [];
      slot.forEach(([at, len], k) => {
        const b = phraseBar + Math.floor(at / 4);
        const beat = at % 4;
        if (b >= L) return;
        const c = chordOf(chorus, b, beat);
        const isLong = len >= 1.5 || k === slot.length - 1;
        const strong = beat % 1 === 0 && (beat % 2 === 0 || len >= 1);
        let m: number;
        if (isLong) {
          const tgt = archTarget + (longIdx.indexOf(k) === 0 ? 1 : -1) + Math.round((r() - 0.5) * 3);
          m = nearest(pick(r, colourTones(c, modern)), tgt);
        } else if (strong) {
          const toward = archTarget + (k < slot.length / 2 ? 2 : -1);
          m = nearestTone(chordPcs(c), prev + Math.sign(toward - prev) * 2);
        } else {
          const scale = chordScale(c, plan.keyPc, !!st?.blues);
          const dir = Math.sign(archTarget - prev) || (r() < 0.5 ? 1 : -1);
          m = prev + dir;
          for (let g = 0; g < 3 && !scale.includes(pc(m)); g++) m += dir;
          if (r() < 0.2) m = prev; // a repeated note, the way lyrics sit
        }
        while (m < centre - 9) m += 12;
        while (m > centre + 11) m -= 12;
        notes.push({ bar: b, beat, len, midi: m, vel: 0.58 + (strong ? 0.04 : 0) + (isLong ? 0.02 : 0) });
        prev = m;
      });
      out.push(...notes);
    });
  };

  const R1 = pick(r, rhythms), R2 = pick(r, rhythms), R4 = pick(r, rhythms), R5 = pick(r, rhythms);
  const C1 = pick(r, closes), C2 = pick(r, closes);
  if (plan.shape === 'blues' || L === 12) {
    section(0, [R1, R1, R2, C1, R4, C2], 0);
  } else if (plan.shape === 'strain') {
    section(0, [R1, R1, R2, C1], 0);
    section(8, [R4, R4, R5, C2], 2);
    section(16, [R1, R1, R2, C1], 0);
    section(24, [R4, R4, R5, C2], 3);
  } else if (plan.shape === 'abac') {
    section(0, [R1, R1, R2, C1], 0);
    section(8, [R4, R4, R5, C2], 2);
    out.push(...restate(chorus, out, 0, 8, 16, false));
    section(24, [R4, R1, R5, C1], 4);
  } else {
    // AABA: the A once, restated; a bridge with its own rhythm, higher
    section(0, [R1, R1, R2, C1], 0);
    out.push(...restate(chorus, out, 0, 8, 8, false));
    section(16, [R4, R4, R5, C2], 4);
    out.push(...restate(chorus, out, 0, 8, 24, false));
  }
  return home(plan, out.filter((n) => n.bar < L));
}

/** The last note of the chorus goes home: the tonic chord's root, 3rd or 6th, held. */
function home(plan: TunePlan, notes: MelodyNote[]): MelodyNote[] {
  if (!notes.length) return notes;
  notes.sort((a, b) => a.bar - b.bar || a.beat - b.beat);
  const last = notes[notes.length - 1];
  const L = plan.chorus.length;
  const c = chordOf(plan.chorus, L - 1, 3.9);
  const tones = [c.root, ...guideTones(c).slice(0, 1)];
  last.midi = nearestTone(tones, last.midi);
  return notes;
}

// ── riff ──────────────────────────────────────────────────────────────────────────────────────

function riffHead(plan: TunePlan, st: JazzStyle | null, centre: number): MelodyNote[] {
  const r = rng(hashSeed(plan.seed, 'riff'));
  const L = plan.chorus.length;
  const key = plan.keyPc;
  const makeRiff = () => {
    const rh = pick(r, RIFF_RHYTHMS);
    const shape = pick(r, RIFF_SHAPES);
    const base = nearest(key, centre - 3);
    return rh.map(([at, len], k) => ({ at, len, midi: base + shape[k % shape.length], accent: at % 1 !== 0 }));
  };
  const riff = makeRiff();
  const answer = makeRiff();
  const out: MelodyNote[] = [];
  const put = (cell: typeof riff, bar: number, lift = 0) => {
    for (const n of cell) {
      const b = bar + Math.floor(n.at / 4);
      if (b >= L) continue;
      const beat = n.at % 4;
      let midi = n.midi + lift;
      // a riff rides the changes untouched except where it would grind: a half step above a
      // chord tone, held, on a strong beat
      const c = chordOf(plan.chorus, b, beat);
      const tones = chordPcs(c);
      if (n.len >= 1 && !tones.includes(pc(midi)) && tones.includes(pc(midi - 1)) && pc(midi - key) !== 3) midi -= 1;
      out.push({ bar: b, beat, len: n.len, midi, vel: n.accent ? 0.66 : 0.58, grace: pc(midi - key) === 4 && r() < 0.5 ? midi - 1 : undefined });
    }
  };
  if (L === 12) {
    put(riff, 0); put(riff, 4); put(answer, 8);
    if (r() < 0.5) put(riff, 10, 0);
  } else {
    const ctx = chorusContext(plan, centre - 8, centre + 10, centre, false);
    const A = (bar: number) => { put(riff, bar); put(riff, bar + 2); put(riff, bar + 4); put(answer, bar + 6); };
    A(0); A(8);
    if (plan.shape === 'abac') { put(answer, 16); put(riff, 18); put(answer, 20); put(riff, 22); }
    else {
      const bridge = improvise(ctx, 16 * 4, 24 * 4, 'swing', rng(hashSeed(plan.seed, 'bridge')), { prev: centre, lastPhrase: [] }, 0.75);
      for (const n of bridge) { const b = Math.floor(n.at / 4 + 1e-6); out.push({ bar: b, beat: n.at - b * 4, len: n.len, midi: n.midi, vel: n.vel }); }
    }
    A(24);
  }
  return home(plan, out.filter((n) => n.bar < L));
}

/** The shout chorus: a fresh riff, pitched for the trumpets' top, the whole band on it. */
export function shoutRiff(plan: TunePlan, st: JazzStyle | null, centre: number): MelodyNote[] {
  return riffHead({ ...plan, seed: (plan.seed ^ 0x5047) >>> 0 }, st, centre);
}

// ── bop ───────────────────────────────────────────────────────────────────────────────────────

function bopHead(plan: TunePlan, centre: number): MelodyNote[] {
  const L = plan.chorus.length;
  const ctx = chorusContext(plan, centre - 9, centre + 11, centre, L === 12);
  const line = (fromBar: number, bars: number, dens: number, tag: string) =>
    improvise(ctx, fromBar * 4, (fromBar + bars) * 4, 'bop', rng(hashSeed(plan.seed, 'bop', tag)), { prev: centre, lastPhrase: [] }, dens)
      .map((n) => { const b = Math.floor(n.at / 4 + 1e-6); return { bar: b, beat: n.at - b * 4, len: n.len, midi: n.midi, vel: n.vel }; });
  const out: MelodyNote[] = [];
  if (L === 12) out.push(...line(0, 12, 1.4, 'blues'));
  else {
    out.push(...line(0, 8, 1.4, 'A'));
    out.push(...restate(plan.chorus, out, 0, 8, 8, false));
    if (plan.shape === 'abac') {
      out.push(...line(8, 8, 1.2, 'B'));
      out.push(...restate(plan.chorus, out, 0, 8, 16, false));
      out.push(...line(24, 8, 1.3, 'C'));
    } else {
      out.push(...line(16, 8, 0.9, 'bridge'));
      out.push(...restate(plan.chorus, out, 0, 8, 24, false));
    }
  }
  return home(plan, out.filter((n) => n.bar < L));
}

// ── modal & fusion heads ──────────────────────────────────────────────────────────────────────

/** Spacious singing modal theme: long colour tones, quartal leaps, wide Miles/Shorter silence! */
function modalHead(plan: TunePlan, st: JazzStyle | null, centre: number): MelodyNote[] {
  const r = rng(hashSeed(plan.seed, 'modal'));
  const L = plan.chorus.length;
  const MODAL_RHYTHMS: Slot[] = [
    [[0, 2.5], [3, 1], [4, 3.5]],
    [[0.5, 1.5], [2, 2], [4.5, 3]],
    [[0, 1.5], [1.5, 2.5], [5, 2.5]],
    [[1, 3], [4, 1.5], [5.5, 2]],
  ];
  const out: MelodyNote[] = [];
  const R1 = pick(r, MODAL_RHYTHMS);
  const R2 = pick(r, MODAL_RHYTHMS);
  let prev = centre;
  for (let phraseBar = 0; phraseBar < L; phraseBar += 4) {
    const slot = phraseBar % 8 === 0 ? R1 : R2;
    for (let k = 0; k < slot.length; k++) {
      const [at, len] = slot[k];
      const b = phraseBar + Math.floor(at / 4);
      if (b >= L) continue;
      const beat = at % 4;
      const c = chordOf(plan.chorus, b, beat);
      const col = colourTones(c, true);
      // Modal quartal gesture: leap a 4th or 5th on the opening of bar 2, settle onto a singing colour tone.
      const leap = k === 1 ? (r() < 0.5 ? 5 : -5) : 0;
      let m = nearest(pick(r, col), prev + leap);
      while (m < centre - 7) m += 12;
      while (m > centre + 10) m -= 12;
      out.push({ bar: b, beat, len, midi: m, vel: 0.62 + (k === 0 ? 0.05 : 0) });
      prev = m;
    }
  }
  void st;
  return home(plan, out.filter((n) => n.bar < L));
}

/** Crisp 16th-syncopated Jazz-Funk / Fusion unison head (Head Hunters / Weather Report pocket!). */
function fusionHead(plan: TunePlan, centre: number): MelodyNote[] {
  const r = rng(hashSeed(plan.seed, 'fusion'));
  const L = plan.chorus.length;
  const FUSION_RHYTHMS: Slot[] = [
    [[0, 0.5], [0.75, 0.5], [1.5, 0.75], [2.5, 0.5], [3.25, 0.75], [4, 1.5], [6, 1]],
    [[0, 0.75], [0.75, 0.75], [1.5, 1], [3, 0.5], [3.5, 0.5], [4, 2]],
    [[0.5, 0.5], [1, 0.75], [2, 0.5], [2.75, 0.75], [4, 1], [5.5, 1.5]],
  ];
  const cellA = pick(r, FUSION_RHYTHMS);
  const cellB = pick(r, FUSION_RHYTHMS);
  const out: MelodyNote[] = [];
  let prev = centre;
  for (let bar = 0; bar < L; bar += 2) {
    const slot = (bar / 2) % 2 === 0 ? cellA : cellB;
    for (const [at, len] of slot) {
      const b = bar + Math.floor(at / 4);
      if (b >= L) continue;
      const beat = at % 4;
      const c = chordOf(plan.chorus, b, beat);
      const scale = chordScale(c, plan.keyPc, true);
      const tones = chordPcs(c);
      const strong = beat % 1 === 0 && (beat % 2 === 0 || len >= 1);
      let m = strong ? nearestTone(tones, prev + (r() < 0.5 ? 2 : -2)) : nearestTone(scale, prev + (r() < 0.5 ? 3 : -2));
      while (m < centre - 7) m += 12;
      while (m > centre + 10) m -= 12;
      out.push({ bar: b, beat, len, midi: m, vel: strong ? 0.72 : 0.64 });
      prev = m;
    }
  }
  return home(plan, out.filter((n) => n.bar < L));
}

// ── which ─────────────────────────────────────────────────────────────────────────────────────

export function writeHead(plan: TunePlan, st: JazzStyle | null, centre: number): MelodyNote[] {
  const r = rng(hashSeed(plan.seed, 'which-head'));
  if (!st) return songHead(plan, st, centre, false);
  switch (st.id) {
    case 'bebop': return bopHead(plan, centre);
    case 'hard-bop': return plan.shape === 'blues' || r() < 0.5 ? riffHead(plan, st, centre) : bopHead(plan, centre);
    case 'modal': case 'spiritual': return modalHead(plan, st, centre);
    case 'bossa': return songHead(plan, st, centre, false);
    case 'fusion': return fusionHead(plan, centre);
    case 'modern-jazz': return r() < 0.55 ? modalHead(plan, st, centre) : songHead(plan, st, centre, false);
    case 'nola': return plan.shape === 'blues' ? riffHead(plan, st, centre) : songHead(plan, st, centre, true);
    case 'classic-blues': return riffHead(plan, st, centre);
    case 'kc': return riffHead(plan, st, centre);
    case 'big-band': return plan.shape === 'blues' || r() < 0.55 ? riffHead(plan, st, centre) : songHead(plan, st, centre, false);
    case 'cool': return plan.form === 'ballad' ? songHead(plan, st, centre, false) : r() < 0.4 ? bopHead(plan, centre) : songHead(plan, st, centre, false);
    default: return songHead(plan, st, centre, false);
  }
}
