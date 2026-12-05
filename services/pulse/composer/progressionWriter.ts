// Pulse 8.3 — progression chooser with real variety (docs/pulse/pulse-composition-plan.md §3.2).
//
// The curated pool (Chora Direct StylePacks + progressionRepo + club charts) is the genre's
// vocabulary, but 5–8 loops per genre means the same chords come back every few tracks. This picks:
//   • 45 % a pool loop as written,
//   • 30 % a pool loop with one chord swapped for a relative that shares two notes
//     (i ↔ bIII/bVI, iv ↔ bVI, v ↔ bVII …) or rotated to start somewhere else,
//   • 25 % a new loop walked from the genre's own chord-to-chord transitions (a Markov chain
//     learned from the pool), so it still sounds like the genre.
// One-chord vamps (techno, acid) are left alone: the vamp IS the style.

import { parseRomanToken, type PulseProgression, type ResolvedChord } from '../harmony';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NUMERAL = /^([b#♭♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)/;
const numeralOf = (roman: string) => roman.trim().match(NUMERAL)?.[0] ?? null;

/** Relatives sharing two chord tones (third-related), by numeral. */
const RELATIVES: Record<string, string[]> = {
  // minor-key numerals
  i: ['bIII', 'bVI'],
  iv: ['bVI', 'ii'],
  v: ['bVII', 'bIII'],
  bVI: ['iv', 'i'],
  bVII: ['v', 'bIII'],
  bIII: ['i', 'v'],
  // major-key numerals
  I: ['vi', 'iii'],
  IV: ['ii', 'vi'],
  V: ['iii', 'bVII'],
  vi: ['I', 'IV'],
  ii: ['IV'],
  iii: ['V', 'I'],
};

function display(chords: ResolvedChord[]): string {
  return chords.map((c) => c.roman).join(' – ');
}

function isVamp(p: PulseProgression): boolean {
  return new Set(p.chords.map((c) => c.rootPc)).size <= 1;
}

function varyLoop(base: PulseProgression, keyPc: number, colour: 0 | 1 | 2 | 3, r: () => number): PulseProgression | null {
  const chords = [...base.chords];
  if (r() < 0.4 && chords.length >= 4) {
    // Rotate: same chords, new starting point (changes where "home" feels like it is).
    const k = 1 + Math.floor(r() * (chords.length - 1));
    const rot = [...chords.slice(k), ...chords.slice(0, k)];
    return { ...base, id: `${base.id}~rot${k}`, name: `${base.name} (turned)`, romanDisplay: display(rot), chords: rot };
  }
  // Swap one chord that is NOT the first (keep the anchor) for a relative.
  const idxs = chords.map((_, i) => i).filter((i) => i > 0 && RELATIVES[numeralOf(chords[i].roman) ?? '']);
  if (!idxs.length) return null;
  const i = idxs[Math.floor(r() * idxs.length)];
  const opts = RELATIVES[numeralOf(chords[i].roman)!];
  const token = opts[Math.floor(r() * opts.length)];
  const swapped = parseRomanToken(token, keyPc, colour);
  if (!swapped) return null;
  if (swapped.rootPc === chords[i - 1].rootPc || swapped.rootPc === chords[(i + 1) % chords.length].rootPc) return null;
  chords[i] = swapped;
  return { ...base, id: `${base.id}~sub${i}`, name: `${base.name} (re-coloured)`, romanDisplay: display(chords), chords };
}

function markovLoop(pool: PulseProgression[], keyPc: number, _colour: 0 | 1 | 2 | 3, r: () => number): PulseProgression | null {
  // Nodes are the chord's root as an interval above the key, never its numeral text: chord packs
  // write minor keys as "i VI III VII" (VI = the b6) while club charts write "bVI", so re-reading a
  // numeral could put a chord a semitone off. Each node keeps the real chords the genre wrote on that
  // root (Fmaj9, F7#11 …), so a walked loop keeps the genre's colour and is always in key.
  const node = (c: ResolvedChord) => (((c.rootPc - keyPc) % 12) + 12) % 12;
  const edges = new Map<number, number[]>();
  const spellings = new Map<number, ResolvedChord[]>();
  const starts: number[] = [];
  for (const p of pool) {
    const nodes = p.chords.map(node);
    p.chords.forEach((c, i) => {
      if (!spellings.has(nodes[i])) spellings.set(nodes[i], []);
      spellings.get(nodes[i])!.push(c);
    });
    if (nodes.length < 2 || new Set(nodes).size < 2) continue;
    starts.push(nodes[0]);
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];
      if (a === b) continue;
      if (!edges.has(a)) edges.set(a, []);
      edges.get(a)!.push(b);
    }
  }
  if (!starts.length) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const len = r() < 0.75 ? 4 : 3;
    const seq = [starts[Math.floor(r() * starts.length)]];
    while (seq.length < len) {
      const nexts = edges.get(seq[seq.length - 1]);
      if (!nexts?.length) break;
      seq.push(nexts[Math.floor(r() * nexts.length)]);
    }
    if (seq.length < len || new Set(seq).size < Math.min(3, len)) continue;
    // The loop must turn around: last chord leads back to the first in the learned grammar.
    if (!(edges.get(seq[seq.length - 1]) ?? []).includes(seq[0])) continue;
    const chords = seq.map((n) => {
      const opts = spellings.get(n)!;
      return opts[Math.floor(r() * opts.length)];
    });
    return {
      id: `walk-${chords.map((c) => c.roman).join('-')}`,
      name: 'Pulse walk',
      source: 'pulse-club',
      romanDisplay: display(chords),
      chords,
    };
  }
  return null;
}

/**
 * Which tonic a progression is written around: 'major' (has I, or leans on ii/iii/vi), 'minor' (has
 * i, or leans on iv/v/bIII/bVI/bVII), or null when it can't tell. Club charts are parsed against the
 * song's key note whatever its scale, so a major chart in a minor song would put the melody's b3 on
 * top of a major tonic chord; the pool is filtered with this first.
 */
export function progressionMode(p: PulseProgression): 'major' | 'minor' | null {
  const nums = p.chords.map((c) => numeralOf(c.roman)).filter((x): x is string => Boolean(x));
  if (nums.includes('I')) return 'major';
  if (nums.includes('i')) return 'minor';
  let maj = 0;
  let min = 0;
  for (const n of nums) {
    if (n === 'ii' || n === 'iii' || n === 'vi' || n === 'IV' || n === 'V') maj++;
    if (n === 'iv' || n === 'v' || n === 'bIII' || n === 'bVI' || n === 'bVII') min++;
  }
  return maj > min ? 'major' : min > maj ? 'minor' : null;
}

/** The song's scale by its third: minor-third modes want minor-tonic loops, major-third modes major. */
export function scaleTonicMode(scaleId: string): 'major' | 'minor' | null {
  if (/^(minor|aeolian|dorian|phrygian|locrian|harmonic-minor|melodic-minor|minor-pentatonic|blues)/.test(scaleId)) return 'minor';
  if (/^(major|ionian|lydian|mixolydian|major-pentatonic)/.test(scaleId)) return 'major';
  return null;
}

/** The pool narrowed to loops whose tonic fits the song's scale (falls back to all if none fit). */
export function poolForScale(pool: PulseProgression[], scaleId: string): PulseProgression[] {
  const want = scaleTonicMode(scaleId);
  if (!want) return pool;
  const fit = pool.filter((p) => {
    const m = progressionMode(p);
    return m === null || m === want;
  });
  return fit.length ? fit : pool;
}

/**
 * Pick this track's progression from the genre pool, with variation. Deterministic per seed.
 * `recent` (optional) holds romanDisplay strings aired recently; they are avoided when possible.
 */
export function chooseProgression(opts: {
  pool: PulseProgression[];
  keyPc: number;
  colour: 0 | 1 | 2 | 3;
  seed: number;
  recent?: Set<string>;
}): PulseProgression {
  const { pool, keyPc, colour } = opts;
  const r = rng(opts.seed ^ 0x2c1b3c6d);
  const pick = (): PulseProgression => {
    const base = pool[Math.floor(r() * pool.length)];
    if (isVamp(base)) return base;
    const roll = r();
    if (roll < 0.45) return base;
    if (roll < 0.75) return varyLoop(base, keyPc, colour, r) ?? base;
    return markovLoop(pool, keyPc, colour, r) ?? varyLoop(base, keyPc, colour, r) ?? base;
  };
  let chosen = pick();
  for (let i = 0; i < 6 && opts.recent?.has(chosen.romanDisplay); i++) chosen = pick();
  return chosen;
}
