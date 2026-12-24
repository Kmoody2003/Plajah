// The 8.9 band's strings: four ARCO sections (1st violins, 2nd violins, violas, cellos) written
// as four real parts, the way a pit or studio arranger scores them. The old single "string
// ensemble" chair played every note of a voicing on one patch, so every chord sounded the same
// block. Here each section has its own line: the cellos take the root (or the 3rd/7th when it
// leads better), the upper three share the colour tones in close or open position, and every
// part moves to the nearest note of the next chord (common tones held, steps preferred), so the
// pad breathes the way bowed sections do.

import type { OpusRigId } from '../opus/types';
import { INTERVALS, pc, type Chord } from './harmony';

export const STRING_CHAIRS = ['cello', 'viola', 'violin2', 'violin1'] as const satisfies readonly OpusRigId[];

/** Each section's comfortable writing range for sustained parts (MIDI). */
const RANGE: Record<(typeof STRING_CHAIRS)[number], [number, number]> = {
  cello: [38, 57],
  viola: [50, 72],
  violin2: [55, 79],
  // C6 at the top. The whole-sample pitch snap that set this limit (+12 c at C#6, +25 c at Eb6)
  // is gone for 8.9 scores (ARCO player mode, 2026-12-24: within 3 c up to Eb6), but from E6 up
  // the section still sits 5-20 c sharp for a reason not yet found, so Eb6 (87) is the most this
  // could be raised to. tests/jazzChannel.test.ts holds it at 84.
  violin1: [60, 84],
};

/** Colour tones for the upper three parts, best first: 3rd, 7th/6th, then 9th or 5th. */
function upperTones(c: Chord, modern: boolean): number[] {
  const iv = INTERVALS[c.quality];
  const third = iv[1];
  const sev = iv.find((x) => x === 9 || x === 10 || x === 11);
  const fifth = iv.includes(6) ? 6 : iv.includes(8) ? 8 : 7;
  const ninth = c.quality === '7b9' ? 1 : 2;
  const colour = modern && c.quality !== 'm7b5' && c.quality !== 'o7' ? ninth : fifth;
  return [third, sev ?? fifth, sev === undefined ? 0 : colour].map((x) => pc(c.root + x));
}

/**
 * Voice a chord for the four sections, low to high [cello, viola, violin2, violin1], led from
 * `prev` (the last voicing) or, for the first chord, built around `top` for the 1st violins.
 */
export function voiceStrings(c: Chord, prev: number[] | null, top: number, modern: boolean): number[] {
  const want = upperTones(c, modern);
  const must = new Set(want.slice(0, 2)); // 3rd and 7th always sound
  const pool = new Set(want);
  const [cLo, cHi] = RANGE.cello;
  // cellos: the root, or the 3rd/7th when the root would leap and the line can step instead
  const celloOpts: { n: number; cost: number }[] = [];
  for (let n = cLo; n <= cHi; n++) {
    const p = pc(n);
    const isRoot = p === c.root;
    if (!isRoot && !(prev && must.has(p))) continue;
    const move = prev ? Math.abs(n - prev[0]) : Math.abs(n - 45);
    celloOpts.push({ n, cost: move * 0.6 + (isRoot ? 0 : 2.5) });
  }
  let best: number[] = [];
  let bestCost = Infinity;
  const centre = prev ? prev[3] : top;
  for (let v1 = Math.max(RANGE.violin1[0], centre - 7); v1 <= Math.min(RANGE.violin1[1], centre + 7); v1++) {
    if (!pool.has(pc(v1))) continue;
    for (let v2 = v1 - 1; v2 >= Math.max(RANGE.violin2[0], v1 - 9); v2--) {
      if (!pool.has(pc(v2)) || pc(v2) === pc(v1)) continue;
      for (let va = v2 - 1; va >= Math.max(RANGE.viola[0], v2 - 9); va--) {
        const pa = pc(va);
        if (!pool.has(pa)) continue;
        const pcs = new Set([pc(v1), pc(v2), pa]);
        if (![...must].every((m) => pcs.has(m))) continue;
        for (const co of celloOpts) {
          if (co.n > va - 3) continue;
          // keep the cello and viola from a muddy 2nd or 3rd low down
          const lowMud = va - co.n < 7 && co.n < 50 ? 3 : 0;
          const motion = prev ? Math.abs(va - prev[1]) + Math.abs(v2 - prev[2]) + Math.abs(v1 - prev[3]) : 0;
          // parallel 5ths/octaves between the outer voices are the one thing an ear flags
          const par = prev && pc(v1 - co.n) === pc(prev[3] - prev[0]) && (pc(v1 - co.n) === 7 || pc(v1 - co.n) === 0) && v1 !== prev[3] ? 4 : 0;
          // the pull toward `top` has to outweigh a step of motion, or the line only ever sinks:
          // at 0.15 an after-hours pad asked for C5 sat with the 1st violins on Eb4-G4 and the
          // whole section inside an octave and a half above the cellos
          const cost = motion + co.cost + lowMud + par + Math.abs(v1 - top) * 0.4 + (pcs.size < 3 ? 1.5 : 0);
          if (cost < bestCost) { bestCost = cost; best = [co.n, va, v2, v1]; }
        }
      }
    }
  }
  if (!best.length) {
    // nothing fitted the ranges (an odd chord): a plain close position under `top`
    const t = want.map((p) => { let n = top; while (pc(n) !== p) n--; return n; }).sort((a, b) => a - b);
    let root = cHi; while (pc(root) !== c.root) root--;
    best = [root, ...t];
  }
  return best;
}
