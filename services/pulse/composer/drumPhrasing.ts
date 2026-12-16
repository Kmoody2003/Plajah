// The drummer: grooves phrased over 2, 4, 8 and 16 bars instead of one bar copied.
//
// Measured 2026-12-13: inside every 8-bar phrase the kick, percussion, rim, tom and cowbell lanes
// repeated one bar exactly; only the hats moved a little, and the only event was the fill on bar 8. It
// read as a 4-bar loop. A player phrases: bar 2 answers bar 1, bar 4 turns the phrase around, the
// second 8 of a drop lifts, ghost notes grow as the song warms up.
//
// Each song hires one drummer (seeded) with a way of phrasing:
//   • tight session    kick pickup into every 4th bar, open-hat turnarounds, snare flam on 4
//   • funk pocket      ghost-snare conversation that grows through the drop, percussion answers on bar 2
//   • hypnotic         the colour lane evolves one hit per bar and resets at the phrase, kick pickup on 8 only
//   • broken           the colour lane rotates on answer bars, a displaced kick on bars 2 and 6
//   • big room         crash-ride lift for the second half, 16th hats on the last 2 bars of each 8
//
// Only drop and groove sections are phrased (intros, builds, breakdowns and outros already have their
// own shapes), the listener's own section is left alone, and every added hit is placed on the song's
// swing. Deterministic per track seed.

import { mulberry32, type PulseDrumHit, type PulseSectionKind } from '../algorithms';
import { bandStepBeat } from './bandGroove';
import type { PulseDrumVoice } from '../pulseKit';

interface Span { section: PulseSectionKind; startBar: number; bars: number; isUnique?: boolean }

export type DrummerId = 'tight-session' | 'funk-pocket' | 'hypnotic' | 'broken' | 'big-room' | 'heckler';
export const DRUMMERS: Record<DrummerId, string> = {
  'tight-session': 'tight session drummer: pickups into every 4th bar, open-hat turnarounds',
  'funk-pocket': 'funk pocket drummer: a ghost-note conversation that grows, percussion that answers',
  hypnotic: 'hypnotic drummer: the percussion evolves a hit a bar and resets each phrase',
  broken: 'broken-beat drummer: displaced kicks and percussion that turns on the answer bars',
  'big-room': 'big-room drummer: a ride lift in the second half, 16th hats into every phrase end',
  heckler: 'mischievous heckler drummer: escalating chopped breaks, stereo handclaps, sharp rims & rolling toms',
};

const COLOUR: PulseDrumVoice[] = ['perc', 'rim', 'tom', 'cowbell', 'shaker'];

export function phraseDrums(opts: {
  hits: PulseDrumHit[];
  kicks?: number[];
  sections: Span[];
  seed: number;
  swing: number;
  swing8?: number;
  /** Half-time / trap / dubstep kicks are written, not four on the floor: no kick pickups there. */
  fourOnFloor: boolean;
  /** Pin a specific drummer style when the genre demands it (e.g. 'heckler' for footwork-ghettotech). */
  preferDrummer?: DrummerId;
}): { drummer: DrummerId; label: string; barsPhrased: number } {
  const { hits, sections, swing } = opts;
  const swing8 = opts.swing8 ?? 0;
  const r = mulberry32((opts.seed ^ 0x0d2a_77) >>> 0);
  const ids = Object.keys(DRUMMERS) as DrummerId[];
  const drummer = opts.preferDrummer ?? ids[Math.floor(r() * ids.length) % ids.length];

  const byBar = new Map<number, number[]>();
  hits.forEach((h, i) => {
    const b = Math.floor(h.beat / 4);
    const l = byBar.get(b);
    if (l) l.push(i); else byBar.set(b, [i]);
  });
  const stepOf = (h: PulseDrumHit, bar: number) => Math.max(0, Math.min(15, Math.round((h.beat - bar * 4) * 4)));
  const has = (bar: number, drum: PulseDrumVoice) => (byBar.get(bar) ?? []).some((i) => hits[i].drum === drum);
  const at = (bar: number, step: number) => bar * 4 + bandStepBeat(step, swing, swing8);
  const remove = new Set<number>();
  const add: PulseDrumHit[] = [];
  const put = (bar: number, step: number, drum: PulseDrumVoice, vel: number, extra?: { pan?: number; semis?: number; exactBeat?: number }) => {
    if (extra?.exactBeat === undefined && (byBar.get(bar) ?? []).some((i) => hits[i].drum === drum && stepOf(hits[i], bar) === step)) return;
    const beat = extra?.exactBeat ?? at(bar, step);
    add.push({
      beat,
      drum,
      vel,
      ...(extra?.pan !== undefined ? { pan: extra.pan } : {}),
      ...(extra?.semis !== undefined ? { semis: extra.semis } : {}),
    });
    if (drum === 'kick' && opts.kicks) opts.kicks.push(beat);
  };
  // Ghost-note growth across the song: later drops talk more.
  let dropNo = 0;
  let phrased = 0;

  for (const s of sections) {
    if (s.isUnique || (s.section !== 'drop' && s.section !== 'groove')) continue;
    if (s.section === 'drop') dropNo++;
    const colour = COLOUR.find((v) => has(s.startBar, v));
    const hatOpen = has(s.startBar, 'hatO');
    for (let k = 0; k < s.bars; k++) {
      const bar = s.startBar + k;
      const inPh = k % 8;
      const last = k === s.bars - 1;
      if (last) continue; // the section's last bar belongs to the fill / transition already written
      const secondHalf = s.bars >= 16 && k >= s.bars / 2;
      const idx = byBar.get(bar) ?? [];
      let touched = false;

      // Call and response inside the phrase (the groove-lock contract: even bars are the statement and
      // stay the beat; odd bars answer it, all alike; bar 8 turns the phrase). Development happens
      // between phrases: `ph` grows through the section and the song.
      const role = inPh === 7 ? 'turn' : inPh % 2 === 1 ? 'answer' : 'statement';
      const ph = Math.floor(k / 8) + Math.max(0, dropNo - 1);
      switch (drummer) {
        case 'tight-session': {
          if (role !== 'statement') { put(bar, 15, 'ghostSnare', 0.4); touched = true; }
          if (role === 'turn') {
            if (opts.fourOnFloor && !has(bar, 'subKick')) put(bar, 14, 'kick', 0.5);
            if (hatOpen) put(bar, 14, 'hatO', 0.72);
          }
          if (role === 'answer' && hatOpen && ph >= 1) put(bar, 14, 'hatO', 0.6);
          break;
        }
        case 'funk-pocket': {
          const talk = Math.min(3, ph + (secondHalf ? 1 : 0));
          if (role !== 'statement') {
            for (const st of [7, 9, 15, 6, 11].slice(0, 1 + talk)) put(bar, st, 'ghostSnare', 0.3 + 0.03 * talk);
            if (colour) for (const i of idx) if (hits[i].drum === colour) { remove.add(i); add.push({ ...hits[i], beat: hits[i].beat + 0.25, vel: hits[i].vel * 0.9 }); }
            touched = true;
          }
          break;
        }
        case 'hypnotic': {
          // one more colour hit per phrase on every bar: the loop grows across the song, not inside a phrase
          if (colour && ph > 0) {
            const extra = [3, 11, 6, 14, 9, 1, 13];
            for (let q = 0; q < Math.min(ph, extra.length); q++) put(bar, extra[q], colour, 0.32 + 0.04 * q);
            touched = true;
          }
          if (role === 'turn' && opts.fourOnFloor) { put(bar, 15, 'kick', 0.45); touched = true; }
          break;
        }
        case 'broken': {
          if (role === 'answer') {
            if (colour) for (const i of idx) if (hits[i].drum === colour) { remove.add(i); const st = (stepOf(hits[i], bar) + 3) % 16; add.push({ ...hits[i], beat: at(bar, st) }); }
            if (opts.fourOnFloor) put(bar, 10, 'kick', 0.55);
            touched = true;
          }
          if (role === 'turn') { put(bar, 13, 'ghostSnare', 0.38); touched = true; }
          break;
        }
        case 'big-room': {
          if (secondHalf && !has(bar, 'ride')) { for (let st = 0; st < 16; st += 2) put(bar, st, 'ride', st % 4 === 0 ? 0.42 : 0.3); touched = true; }
          if (inPh >= 6) { for (let st = 1; st < 16; st += 2) put(bar, st, 'hatC', 0.26 + 0.01 * st); touched = true; }
          if (role === 'answer' && hatOpen) { put(bar, 14, 'hatO', 0.7); touched = true; }
          break;
        }
        case 'heckler': {
          // Escalating ridiculous drums while obeying the groove-lock contract: even bars hold the
          // statement, odd bars answer alike within each 8-bar phrase, and escalation (`tier = ph`)
          // ratchets up phrase by phrase and into Drop 2 (stereo claps, sharp rims, rolling toms & chopped breaks)!
          const tier = Math.min(3, ph);
          if (role !== 'statement') {
            // Mischievous stereo-bouncing handclaps & sharp rimshots answering across the stereo field
            // (placed before beat 3.5 so phrase-end silence pockets stay razor-clean!)
            const clapPan = tier % 2 === 0 ? -0.74 : 0.74;
            put(bar, 11, 'clap', 0.62 + 0.06 * tier, { pan: clapPan });
            put(bar, 13, 'rim', 0.64 + 0.06 * tier, { pan: -clapPan * 0.9, semis: tier >= 2 ? 3 : 0 });
            if (tier >= 1) {
              // Rolling toms sweeping L -> R on answer bars from Phrase 2 onward
              put(bar, 9, 'tom', 0.56 + 0.07 * tier, { pan: -0.58, semis: 5 });
              put(bar, 12, 'tom', 0.62 + 0.07 * tier, { pan: 0.62, semis: -3 });
            }
            if (tier >= 2) {
              // Chopped breakbeat 32nd ghost-snare fragments in Drop 2
              const baseB = bar * 4;
              put(bar, 7, 'ghostSnare', 0.50 + 0.05 * tier, { exactBeat: baseB + 1.875, pan: -0.35 });
              put(bar, 10, 'ghostSnare', 0.54 + 0.05 * tier, { exactBeat: baseB + 2.625, pan: 0.38 });
            }
            touched = true;
          }
          if (role === 'turn') {
            const baseB = bar * 4;
            put(bar, 6, 'clap', 0.78, { pan: 0.78 });
            put(bar, 12, 'snare', 0.74, { exactBeat: baseB + 3.125, pan: -0.25 });
            put(bar, 13, 'tom', 0.80, { exactBeat: baseB + 3.375, pan: 0.68, semis: -6 });
            touched = true;
          }
          break;
        }
      }
      if (touched) phrased++;
    }
  }

  if (remove.size || add.length) {
    const kept = hits.filter((_, i) => !remove.has(i));
    hits.length = 0;
    hits.push(...kept, ...add);
    hits.sort((a, b) => a.beat - b.beat);
  }
  return { drummer, label: DRUMMERS[drummer], barsPhrased: phrased };
}
