// Pulse 8.3 — Hat life: hi-hats that breathe like a drummer's, not a loop.
//
// The groove templates write one hat pattern per genre, and played bar after bar it turns into a
// metronome. This pass keeps the written pattern (the genre's identity) and plays it like a person:
//
//   • every 8-bar phrase gets its own accent shape (off-beat lift, driving, gallop, soft)
//   • the level drifts slowly across 16 bars, the way a hand relaxes and digs back in
//   • 8-bar phrase ends get the song's own habit: an open-hat release, a push on the last 16th,
//     or (at 16 bars) an even 32nd roll into the downbeat
//   • inside long drops a bar now and then thins to 8ths for air
//
// Deterministic per track (bar + seed, never the device), and it never adds a hit in the last beat
// before a section change, so the breath before a drop stays clean.

import type { PulseDrumHit, PulseSectionKind } from '../algorithms';

const HATS = new Set(['hatC', 'hatO', 'shaker']);

/** Accent multipliers by position inside the beat (16ths 0–3). */
const SHAPES: Record<string, [number, number, number, number]> = {
  offbeat: [0.74, 0.84, 1.12, 0.84],
  drive: [1.04, 0.7, 0.94, 0.72],
  gallop: [0.82, 0.96, 1.04, 1.02],
  soft: [0.68, 0.78, 0.9, 0.78],
};
const SHAPE_IDS = Object.keys(SHAPES);

type Ending = 'skip' | 'roll' | 'open' | 'push' | 'none';

function hash(seed: number, a: number, b = 0): number {
  let x = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export interface HatLifeReport { phrases: number; endings: Record<Ending, number>; thinned: number }

export function hatLife(
  hits: PulseDrumHit[],
  sections: Array<{ section: PulseSectionKind; startBar: number; bars: number }>,
  seed: number,
): HatLifeReport {
  const report: HatLifeReport = { phrases: 0, endings: { skip: 0, roll: 0, open: 0, push: 0, none: 0 }, thinned: 0 };
  const edges = sections.map((s) => s.startBar * 4);
  const nearEdge = (beat: number) => edges.some((e) => beat > e - 1.02 && beat < e + 0.02);
  const sectionOf = (bar: number) => sections.find((s) => bar >= s.startBar && bar < s.startBar + s.bars);

  // Group hat hits by bar.
  const byBar = new Map<number, PulseDrumHit[]>();
  for (const h of hits) {
    if (!HATS.has(h.drum)) continue;
    const bar = Math.floor(h.beat / 4 + 1e-6);
    const list = byBar.get(bar) ?? [];
    list.push(h);
    byBar.set(bar, list);
  }
  // This song's drummer habits: the 8-bar ending and the bigger 16-bar one.
  const habits: Array<[Ending, Ending]> = [['open', 'roll'], ['push', 'open'], ['open', 'open'], ['push', 'roll']];
  const [songSmall, songBig] = habits[Math.floor(hash(seed, 0, 9) * habits.length)];
  const remove = new Set<PulseDrumHit>();
  const add: PulseDrumHit[] = [];

  for (const [bar, list] of byBar) {
    const sec = sectionOf(bar);
    if (!sec) continue;
    const barInSec = bar - sec.startBar;
    const phrase = Math.floor(barInSec / 8); // one accent feel per 8-bar phrase
    const posInPhrase = barInSec % 4;
    if (posInPhrase === 0) report.phrases++;
    const shape = SHAPES[SHAPE_IDS[Math.floor(hash(seed, sec.startBar * 64 + phrase, 1) * SHAPE_IDS.length)]];
    const drift = 1 + 0.12 * Math.sin((2 * Math.PI * bar) / 16 + hash(seed, 0, 2) * 6.28);
    const stepOf = (h: PulseDrumHit) => Math.max(0, Math.min(15, Math.floor((h.beat - bar * 4 + 0.06) / 0.25)));

    for (const h of list) {
      const st = stepOf(h);
      const lift = st >= 12 ? 1.05 : 1; // the hand leans into beat 4
      h.vel = Math.max(0.06, Math.min(1, h.vel * shape[st % 4] * drift * lift * (0.94 + hash(seed, bar * 16 + st, 3) * 0.12)));
    }

    // Air inside long drops: once in a while (bar 6 of a 16-bar run) the 16ths drop out for a bar.
    const longDrop = (sec.section === 'drop' || sec.section === 'groove') && sec.bars >= 16;
    if (longDrop && barInSec % 16 === 5 && hash(seed, bar, 4) < 0.25) {
      for (const h of list) if (h.drum === 'hatC' && stepOf(h) % 2 === 1) remove.add(h);
      report.thinned++;
    }

    // Phrase endings: only on the 8-bar line, the way a drummer marks a phrase. Each song has its
    // own habit (one ending it plays at 8 bars, a bigger one at 16), so the endings sound like a
    // player's choices, not dice. No "skip": a hole in the hats on beat 4 reads as a dropout.
    if (barInSec % 8 !== 7 || sec.section === 'breakdown') continue;
    const sixteen = barInSec % 16 === 15;
    if (hash(seed, bar, 5) > (sixteen ? 0.8 : 0.45)) { report.endings.none++; continue; }
    const ending: Ending = sixteen ? songBig : songSmall;
    const closed = list.filter((h) => h.drum === 'hatC');
    const t0 = bar * 4;
    if (ending === 'roll') {
      // An even 32nd roll over the last half beat, climbing into the downbeat.
      for (const h of closed) if (stepOf(h) >= 14) remove.add(h);
      const base = closed.find((h) => stepOf(h) === 12) ?? closed[closed.length - 1];
      const v0 = base ? base.vel : 0.55;
      for (let k = 0; k < 4; k++) {
        const beat = t0 + 3.5 + k * 0.125;
        if (nearEdge(beat)) break;
        add.push({ beat, drum: 'hatC', vel: Math.min(1, v0 * (0.7 + k * 0.1)) });
      }
    } else if (ending === 'open') {
      const last = closed.find((h) => stepOf(h) === 14);
      if (last && !nearEdge(last.beat)) {
        last.drum = 'hatO';
        last.vel = Math.min(1, last.vel * 1.15);
        for (const h of closed) if (stepOf(h) === 15) remove.add(h);
      }
    } else {
      const beat = t0 + 15 * 0.25;
      if (!nearEdge(beat) && !closed.some((h) => stepOf(h) === 15)) add.push({ beat, drum: 'hatC', vel: 0.72 });
    }
    report.endings[ending]++;
  }

  if (remove.size) {
    for (let i = hits.length - 1; i >= 0; i--) if (remove.has(hits[i])) hits.splice(i, 1);
  }
  hits.push(...add);
  return report;
}
