// Pulse 8.3 — Groove lock: the older (pre-grammar) genres play a loop, not a new beat every bar.
//
// The legacy bar-by-bar drum writer draws from the song's random stream on every bar, so in the
// bass-music genres (DnB, riddim, grime, glitch, trap, future bass, garage, hardstyle, amapiano)
// the kick/snare pattern changed in 44–76 % of bars mid-phrase. Records don't do that: a drummer or
// producer plays a 2-bar loop through the phrase and only changes on the phrase line, with one fill
// at the end of it.
//
// This pass keeps each 8-bar phrase's first two bars as its loop and replays them through bars 3–7,
// leaving bar 8 (the turnaround / fill) as written. The beat can still change, but only on an 8-bar
// line, where a listener expects it. Grammar genres already loop (composer/grooveEngine.ts) and
// are not touched.

import type { PulseDrumHit, PulseSectionKind } from '../algorithms';

/** Voices that make up "the beat". Crashes, risers and roll voices stay where they were written. */
const LOOP_VOICES = new Set([
  'kick', 'subKick', 'snare', 'ghostSnare', 'clap', 'hatC', 'hatO', 'ride', 'shaker', 'rim', 'cowbell', 'perc', 'tom',
]);

/** Sections that are a steady groove. Builds, breakdowns, intros and outros evolve on purpose. */
const LOCK_SECTIONS: ReadonlySet<PulseSectionKind> = new Set<PulseSectionKind>(['drop', 'groove']);

export const LOOP_BARS = 2;
export const PHRASE_BARS = 8;

function hash01(seed: number, a: number): number {
  let x = (seed ^ Math.imul(a + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export interface GrooveLockReport { barsLocked: number }

/**
 * Replays each phrase's 2-bar loop through the phrase. Mutates `hits` and `kicks` in place.
 * `kicks` (the sidechain triggers) are rebuilt for every bar that was replaced.
 */
export function lockLegacyGroove(
  hits: PulseDrumHit[],
  kicks: number[],
  sections: Array<{ section: PulseSectionKind; startBar: number; bars: number; isUnique?: boolean }>,
  seed: number,
): GrooveLockReport {
  const report: GrooveLockReport = { barsLocked: 0 };
  const barOf = (beat: number) => Math.floor(beat / 4 + 1e-6);

  // Index the loop voices by bar once.
  const byBar = new Map<number, PulseDrumHit[]>();
  for (const h of hits) {
    if (!LOOP_VOICES.has(h.drum)) continue;
    const bar = barOf(h.beat);
    const list = byBar.get(bar);
    if (list) list.push(h); else byBar.set(bar, [h]);
  }

  const replaceBars = new Set<number>();
  const added: PulseDrumHit[] = [];
  for (const sec of sections) {
    // The listener's own section keeps its writing (its sparkle percussion is part of the moment).
    if (!LOCK_SECTIONS.has(sec.section) || sec.isUnique || sec.bars < 4) continue;
    for (let p = 0; p < sec.bars; p += PHRASE_BARS) {
      const phraseLen = Math.min(PHRASE_BARS, sec.bars - p);
      if (phraseLen < 4) continue;
      const loopStart = sec.startBar + p;
      // Bars LOOP_BARS .. phraseLen-2 replay the loop; the last bar keeps its fill.
      for (let i = LOOP_BARS; i < phraseLen - 1; i++) {
        const bar = loopStart + i;
        const src = loopStart + (i % LOOP_BARS);
        const shift = (bar - src) * 4;
        replaceBars.add(bar);
        for (const h of byBar.get(src) ?? []) {
          // A touch of level life so the copy isn't a sample-identical repeat.
          const hum = 1 + (hash01(seed, bar * 64 + Math.round((h.beat - src * 4) * 16)) - 0.5) * 0.06;
          added.push({ ...h, beat: h.beat + shift, vel: Math.max(0.05, Math.min(1, h.vel * hum)) });
        }
      }
    }
  }
  if (!replaceBars.size) return report;
  report.barsLocked = replaceBars.size;

  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (LOOP_VOICES.has(h.drum) && replaceBars.has(barOf(h.beat))) hits.splice(i, 1);
  }
  hits.push(...added);
  for (let i = kicks.length - 1; i >= 0; i--) if (replaceBars.has(barOf(kicks[i]))) kicks.splice(i, 1);
  for (const h of added) if (h.drum === 'kick') kicks.push(h.beat);
  kicks.sort((a, b) => a - b);
  return report;
}
