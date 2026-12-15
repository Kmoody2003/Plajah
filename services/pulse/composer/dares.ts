// Pulse 8.3 — Dares: bite, rule-breaking and odd moves, so songs have character, not just polish.
//
// A well-made song can still be polite. Every Pulse song gets an edge level, and the edgier club
// songs take one or two dares (pop at most one gentle lift, band genres none), each championed by
// the seats whose taste it is. Every dare changes the music itself:
//
//   modulate    the last drop jumps up a step: the oldest trick in pop, still a lift
//   beatSwitch  four bars of the last drop drop into half-time, then snap back
//   stutter     the end of a drop phrase chops into 16th repeats (the glitch edit)
//   fakeDrop    drop 1 hits for a bar, cuts out to the hook alone, then lands for real
//   retrograde  the hook plays backwards over the end of the last drop
//   polymeter   a dotted-8th percussion cycle (3 against 4) runs through the drops
//   diveBomb    the hook's last note of every 8 bars dives an octave
//   cluster     phrase-end stabs turn into crunchy semitone clusters
//   deadStop    the whole track stops dead for two beats in the middle of the last drop
//   tapeStop    the music winds down like a tape machine into the last drop
//   bite        the mix gets grit: hotter drum drive and tube colour on the bus
//
// Pure and deterministic per track seed (never the device), so shared sections stay shared.

import type { MixEngineerProfile } from '../../melos/council/edmKnowledge';
import type { PulseDrumHit, PulseFxEvent, PulseNoteEvent, PulseSectionKind } from '../algorithms';
import type { CouncilSession } from './councilRoom';
import type { PulseTaste } from '../taste';

export type DareId =
  | 'modulate' | 'beatSwitch' | 'stutter' | 'fakeDrop' | 'retrograde' | 'polymeter'
  | 'diveBomb' | 'cluster' | 'deadStop' | 'tapeStop' | 'bite'
  | 'gospelLift' | 'djentBreak' | 'rodeoTrade' | 'silencePockets';

interface DareDef { label: string; champions: string[] }

export const DARES: Record<DareId, DareDef> = {
  modulate: { label: 'Key change up for the last drop', champions: ['ezra-bloom', 'kip-marrow', 'aldric-vane', 'brannoch-hale', 'lio-marchetti'] },
  beatSwitch: { label: 'Half-time beat switch in the last drop', champions: ['juno-ratchett', 'kai-rennick', 'kip-marrow'] },
  stutter: { label: 'Stutter edits on drop phrase ends', champions: ['juno-ratchett', 'severin-kade', 'kip-marrow'] },
  fakeDrop: { label: 'Fake drop: one bar, a cut to the hook alone, then the real one', champions: ['kai-rennick', 'kip-marrow', 'abbot-lane'] },
  retrograde: { label: 'The hook played backwards at the end', champions: ['severin-kade', 'aldric-vane', 'elsbeth-moor', 'mortimer-glass'] },
  polymeter: { label: '3-against-4 percussion cycle through the drops', champions: ['severin-kade', 'tavi-rook', 'juno-ratchett'] },
  diveBomb: { label: 'Octave dive-bombs on the hook', champions: ['rook-hollis', 'dorian-vale', 'kip-marrow'] },
  cluster: { label: 'Dissonant cluster stabs on phrase ends', champions: ['severin-kade', 'dorian-vale', 'brannoch-hale', 'iris-calder'] },
  deadStop: { label: 'A dead stop in the middle of the last drop', champions: ['abbot-lane', 'rook-hollis', 'brannoch-hale'] },
  tapeStop: { label: 'Tape-stop into the last drop', champions: ['rook-hollis', 'kip-marrow', 'kai-rennick'] },
  bite: { label: 'Grit on the mix: hotter drum drive and tube colour', champions: ['rook-hollis', 'dorian-vale', 'juno-ratchett', 'kai-rennick'] },
  gospelLift: { label: 'Gospel stairway modulation (+1 st) with church-clap climax on the last drop', champions: ['ezra-bloom', 'lio-marchetti', 'aldric-vane'] },
  djentBreak: { label: 'Djent 3+3+2+3+2+3 polyrhythmic kick/bass breakdown inside the last drop', champions: ['severin-kade', 'kai-rennick', 'rook-hollis'] },
  rodeoTrade: { label: 'Rodeo groove trade: 4-bar straight stomp vs 4-bar frantic footwork, both colliding on the finale', champions: ['juno-ratchett', 'kai-rennick', 'kip-marrow', 'rook-hollis'] },
  silencePockets: { label: 'Crisp pockets of silence before 4-bar drop returns so every comeback hits harder', champions: ['abbot-lane', 'rook-hollis', 'juno-ratchett', 'severin-kade'] },
};
export const DARE_IDS = Object.keys(DARES) as DareId[];

/** How much each lead producer pushes the edge up (or down). */
const LEAD_EDGE: Record<string, number> = {
  'juno-ratchett': 0.18, 'rook-hollis': 0.12, 'dorian-vale': 0.1, 'kip-marrow': 0.1, 'kai-rennick': 0.1,
  'abbot-lane': 0.05, 'ezra-bloom': 0, 'marlowe-crane': -0.08,
};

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

export interface Character {
  /** 0 polite … 1 wild. */
  edge: number;
  dares: Array<{ id: DareId; label: string; by: string[] }>;
}

/** Pop songs only take the dares a listener hears as a lift, never as a mistake. */
const POP_DARES: DareId[] = ['modulate', 'gospelLift', 'fakeDrop', 'tapeStop', 'beatSwitch', 'bite'];

/**
 * Decide how far this song goes and which dares the room takes. Dares are rare on purpose: on
 * every song they stopped sounding like character and started sounding like random phrases.
 *   club — none below edge 0.6, one up to 0.9, two above (about a third of songs take none)
 *   pop  — at most one, from the gentle lifts, and only on the edgier half of songs
 *   band — none: a backwards hook or a cluster stab in jazz, soul or boom-bap is just wrong
 */
export function chooseDares(session: CouncilSession, seed: number, hasTwoDrops: boolean, taste?: PulseTaste | null, mix: 'club' | 'pop' | 'band' = 'club'): Character {
  if (session.mode === 'off' || !session.lead) return { edge: 0, dares: [] };
  const r = rng(seed ^ 0x4cf5ad43);
  const edge = Math.max(0.1, Math.min(1, 0.12 + 0.88 * Math.pow(r(), 0.85) + (LEAD_EDGE[session.lead.id] ?? 0) + (taste?.edgeShift ?? 0)));
  const count = mix === 'band' ? 0 : mix === 'pop' ? (edge < 0.75 ? 0 : 1) : edge < 0.6 ? 0 : edge < 0.9 ? 1 : 2;
  const room = session.seats.filter((s) => s.council !== 'band');
  const total = room.reduce((a, s) => a + s.weight, 0) || 1;
  const weightOf = (id: DareId) => {
    const champs = room.filter((s) => DARES[id].champions.includes(s.id));
    const push = champs.reduce((a, s) => a + s.weight, 0) / total;
    const leadBonus = DARES[id].champions.includes(session.lead!.id) ? 1.5 : 0;
    return (0.25 + push * 5 + leadBonus) * (taste ? taste.w(`dare:${id}`) : 1);
  };
  const pool = DARE_IDS
    .filter((d) => mix !== 'pop' || POP_DARES.includes(d))
    .filter((d) => hasTwoDrops || !['modulate', 'gospelLift', 'beatSwitch', 'djentBreak', 'retrograde', 'deadStop', 'tapeStop'].includes(d));
  const picked: DareId[] = [];
  while (picked.length < count && picked.length < pool.length) {
    const left = pool.filter((d) => !picked.includes(d));
    let pick = r() * left.reduce((a, d) => a + weightOf(d), 0);
    let chosen = left[left.length - 1];
    for (const d of left) { pick -= weightOf(d); if (pick <= 0) { chosen = d; break; } }
    picked.push(chosen);
  }
  return {
    edge: Math.round(edge * 100) / 100,
    dares: picked.map((id) => ({
      id,
      label: DARES[id].label,
      by: room.filter((s) => DARES[id].champions.includes(s.id)).sort((a, b) => b.weight - a.weight).slice(0, 2).map((s) => s.name),
    })),
  };
}

interface SectionLike { section: PulseSectionKind; startBar: number; bars: number }

/** Apply the dares to the written song. Returns the mix engineer (a gritty copy when `bite`). */
export function applyDares(
  ch: Character,
  t: { sections: SectionLike[]; hits: PulseDrumHit[]; notes: PulseNoteEvent[]; kicks: number[]; fx: PulseFxEvent[]; mixEngineer: MixEngineerProfile; seed: number },
): MixEngineerProfile {
  let eng = t.mixEngineer;
  if (!ch.dares.length) return eng;
  const r = rng(t.seed ^ 0x7b2a1c35);
  const drops = t.sections.filter((s) => s.section === 'drop');
  const last = drops[drops.length - 1];
  const first = drops[0];
  const edges = t.sections.map((s) => s.startBar * 4);
  const nearEdge = (beat: number) => edges.some((e) => beat > e - 1.02 && beat < e + 0.02);

  const clearWindow = (a: number, b: number, keep?: (n: PulseNoteEvent) => boolean) => {
    for (let i = t.hits.length - 1; i >= 0; i--) if (t.hits[i].beat >= a - 0.01 && t.hits[i].beat < b - 0.01) t.hits.splice(i, 1);
    for (let i = t.kicks.length - 1; i >= 0; i--) if (t.kicks[i] >= a - 0.01 && t.kicks[i] < b - 0.01) t.kicks.splice(i, 1);
    for (let i = t.notes.length - 1; i >= 0; i--) {
      const n = t.notes[i];
      if (keep?.(n)) continue;
      if (n.beat >= a - 0.01 && n.beat < b - 0.01) t.notes.splice(i, 1);
      else if (n.beat < a && n.beat + n.len > a) n.len = Math.max(0.05, a - n.beat);
    }
  };

  for (const { id } of ch.dares) {
    switch (id) {
      case 'modulate': {
        if (!last || last === first) break;
        const step = r() < 0.7 ? 1 : 2;
        const a = last.startBar * 4, b = (last.startBar + last.bars) * 4;
        for (const n of t.notes) if (n.beat >= a - 0.01 && n.beat < b) n.midi += step;
        break;
      }
      case 'beatSwitch': {
        if (!last || last.bars < 8) break;
        const from = last.startBar + Math.floor(last.bars / 2);
        for (let bar = from; bar < from + 4 && bar < last.startBar + last.bars - 1; bar++) {
          const t0 = bar * 4;
          for (let i = t.hits.length - 1; i >= 0; i--) {
            const h = t.hits[i];
            if (h.beat < t0 - 0.01 || h.beat >= t0 + 4 - 0.01) continue;
            const pos = h.beat - t0;
            if ((h.drum === 'kick' || h.drum === 'subKick') && !(pos < 0.1 || Math.abs(pos - 2.5) < 0.1)) t.hits.splice(i, 1);
            else if (['clap', 'snare'].includes(h.drum)) t.hits.splice(i, 1);
          }
          for (let i = t.kicks.length - 1; i >= 0; i--) {
            const pos = t.kicks[i] - t0;
            if (pos >= -0.01 && pos < 3.99 && !(pos < 0.1)) t.kicks.splice(i, 1);
          }
          t.hits.push({ beat: t0 + 2.5, drum: 'kick', vel: 0.86 }, { beat: t0 + 2, drum: 'snare', vel: 0.95 }, { beat: t0 + 2, drum: 'clap', vel: 0.8 });
          t.kicks.push(t0 + 2.5);
        }
        break;
      }
      case 'stutter': {
        for (const d of drops) {
          for (let k = 7; k < d.bars; k += 8) {
            const t0 = (d.startBar + k) * 4;
            if (nearEdge(t0 + 3.9)) continue; // the breath before a section change stays clean
            const a = t0 + 2;
            const sliceHits = t.hits.filter((h) => h.beat >= a - 0.01 && h.beat < a + 0.24);
            const sliceNotes = t.notes.filter((n) => n.beat >= a - 0.01 && n.beat < a + 0.24);
            clearWindow(a, t0 + 4);
            for (let j = 0; j < 8; j++) {
              const off = j * 0.25;
              const g = 0.55 + j * 0.06;
              for (const h of sliceHits) t.hits.push({ ...h, beat: h.beat + off, vel: Math.min(1, h.vel * g) });
              for (const n of sliceNotes) t.notes.push({ ...n, beat: n.beat + off, len: Math.min(n.len, 0.2), vel: Math.min(1, n.vel * g) });
              if (j % 2 === 0 && sliceHits.some((h) => h.drum === 'kick')) t.kicks.push(a + off);
            }
          }
        }
        break;
      }
      case 'fakeDrop': {
        if (!first || first.bars < 4) break;
        const t0 = (first.startBar + 1) * 4;
        clearWindow(t0, t0 + 4, (n) => n.seat === 'lead');
        break;
      }
      case 'retrograde': {
        if (!last || last.bars < 8) break;
        const end = last.startBar + last.bars;
        for (let bar = end - 8; bar < end; bar++) {
          const t0 = bar * 4;
          for (const n of t.notes) {
            if (n.seat !== 'lead' || n.beat < t0 - 0.01 || n.beat >= t0 + 4 - 0.01) continue;
            const mirrored = t0 + 4 - (n.beat - t0) - Math.min(n.len, 1);
            n.beat = Math.max(t0, Math.min(t0 + 3.9, mirrored));
          }
        }
        break;
      }
      case 'polymeter': {
        for (const d of drops) {
          const a = d.startBar * 4, b = (d.startBar + d.bars) * 4;
          let k = 0;
          for (let beat = a + 0.25; beat < b - 1.05; beat += 0.75, k++) {
            t.hits.push({ beat, drum: 'perc', vel: k % 4 === 0 ? 0.62 : 0.4, semis: k % 4 === 0 ? 7 : 3 });
          }
        }
        break;
      }
      case 'diveBomb': {
        // A guitar-style dive: the last hook note of each 8 bars falls an octave in a fast run.
        const add: PulseNoteEvent[] = [];
        for (const d of drops) {
          for (let k = 7; k < d.bars; k += 8) {
            const t0 = (d.startBar + k - 1) * 4, t1 = (d.startBar + k + 1) * 4;
            const leads = t.notes.filter((n) => n.seat === 'lead' && n.beat >= t0 && n.beat < t1).sort((x, y) => x.beat - y.beat);
            const top = leads[leads.length - 1];
            if (!top) continue;
            const start = top.beat + Math.min(top.len, 0.5);
            if (nearEdge(start + 0.8)) continue;
            top.len = Math.min(top.len, 0.5);
            for (let j = 1; j <= 6; j++) add.push({ ...top, beat: start + (j - 1) * 0.125, len: 0.14, midi: top.midi - j * 2, vel: Math.max(0.2, top.vel * (1 - j * 0.1)), accent: false });
          }
        }
        t.notes.push(...add);
        break;
      }
      case 'cluster': {
        const add: PulseNoteEvent[] = [];
        for (const d of drops) {
          for (let k = 3; k < d.bars; k += 4) {
            const t0 = (d.startBar + k) * 4;
            const chord = t.notes.filter((n) => n.seat === 'harmony' && n.beat >= t0 - 0.01 && n.beat < t0 + 4);
            const groups = new Map<number, PulseNoteEvent[]>();
            for (const n of chord) { const key = Math.round(n.beat * 8); groups.set(key, [...(groups.get(key) ?? []), n]); }
            for (const g of groups.values()) {
              if (g.length < 2) continue;
              const top = g.reduce((m, n) => (n.midi > m.midi ? n : m));
              add.push({ ...top, midi: top.midi + 1, vel: top.vel * 0.8 }, { ...top, midi: top.midi - 1, vel: top.vel * 0.7 });
            }
          }
        }
        t.notes.push(...add);
        break;
      }
      case 'deadStop': {
        if (!last || last.bars < 8) break;
        const t0 = (last.startBar + 5) * 4 + 2;
        if (!nearEdge(t0 + 2)) clearWindow(t0, t0 + 2);
        break;
      }
      case 'tapeStop': {
        if (!last) break;
        // The music winds down and goes silent for the last two beats before the last drop.
        const a = last.startBar * 4 - 2;
        clearWindow(a, last.startBar * 4);
        t.fx.push({ kind: 'tapeStop', beat: a - 1, len: 2.6, intensity: 0.85 });
        break;
      }
      case 'bite': {
        eng = {
          ...eng,
          drumDrive: Math.min(0.3, eng.drumDrive + 0.12),
          airwindowsDrive: 'Tube2',
          airwindowsAmt: Math.min(1, eng.airwindowsAmt + 0.35),
          creditLabel: `${eng.creditLabel} · with grit`,
        };
        break;
      }
      case 'gospelLift': {
        // Gospel Stairway Modulation: lift last drop +1 semitone, and add a second +1 semitone lift
        // on the final 8 bars if the drop is ≥ 16 bars, backed by jubilant tambourine/clap accents!
        if (!last || last === first) break;
        const a = last.startBar * 4, b = (last.startBar + last.bars) * 4;
        const mid = last.bars >= 16 ? (last.startBar + last.bars - 8) * 4 : b;
        for (const n of t.notes) {
          if (n.beat >= a - 0.01 && n.beat < mid) n.midi += 1;
          else if (n.beat >= mid - 0.01 && n.beat < b) n.midi += 2;
        }
        for (let bar = last.startBar; bar < last.startBar + last.bars - 1; bar++) {
          const t0 = bar * 4;
          t.hits.push({ beat: t0 + 1, drum: 'shaker', vel: 0.72 }, { beat: t0 + 3, drum: 'shaker', vel: 0.76 });
        }
        break;
      }
      case 'djentBreak': {
        // Meshuggah / Periphery asymmetric 3+3+2+3+2+3 polyrhythmic kick/bass chug over steady 4/4 crash!
        if (!last || last.bars < 8) break;
        const from = last.startBar + Math.floor(last.bars / 2);
        const steps = [0, 3, 6, 8, 11, 13];
        for (let bar = from; bar < from + 4 && bar < last.startBar + last.bars - 1; bar++) {
          const t0 = bar * 4;
          for (let i = t.hits.length - 1; i >= 0; i--) {
            const h = t.hits[i];
            if (h.beat >= t0 - 0.01 && h.beat < t0 + 4 - 0.01 && (h.drum === 'kick' || h.drum === 'subKick' || h.drum === 'snare' || h.drum === 'clap')) {
              t.hits.splice(i, 1);
            }
          }
          for (let i = t.kicks.length - 1; i >= 0; i--) {
            if (t.kicks[i] >= t0 - 0.01 && t.kicks[i] < t0 + 4 - 0.01) t.kicks.splice(i, 1);
          }
          for (const s of steps) {
            const bt = t0 + s * 0.25;
            t.hits.push({ beat: bt, drum: 'kick', vel: s === 0 || s === 8 ? 0.98 : 0.88 });
            t.kicks.push(bt);
          }
          t.hits.push(
            { beat: t0 + 2, drum: 'snare', vel: 0.98 },
            { beat: t0, drum: 'crash', vel: 0.72 },
            { beat: t0 + 2, drum: 'crash', vel: 0.76 },
          );
        }
        break;
      }
      case 'rodeoTrade': {
        // Trade 4 bars of straight booty-house stomp with 4 bars of frantic broken footwork rhythm
        // in Drop 1, then collide BOTH grooves at full force in the final drop's climax!
        if (first && first.bars >= 8) {
          for (let k = 0; k < first.bars; k++) {
            const bar = first.startBar + k;
            const t0 = bar * 4;
            const isBroken = Math.floor(k / 4) % 2 === 1;
            const isLastOfDrop = k === first.bars - 1;
            if (!isBroken) {
              // Straight booty-house stomp: stereo-bouncing claps on 2 & 4
              t.hits.push(
                { beat: t0 + 1, drum: 'clap', vel: 0.86, pan: k % 2 === 0 ? -0.74 : 0.74 },
                { beat: t0 + 3, drum: 'clap', vel: 0.88, pan: k % 2 === 0 ? 0.76 : -0.76 },
              );
              continue;
            }
            // Frantic broken footwork 4-bar block: replace kicks & add chopped breakbeat snare, rolling toms, sharp rims & stereo claps!
            for (let i = t.hits.length - 1; i >= 0; i--) {
              const h = t.hits[i];
              if (h.beat >= t0 - 0.01 && h.beat < t0 + 4 - 0.01 && (h.drum === 'kick' || h.drum === 'subKick')) t.hits.splice(i, 1);
            }
            for (let i = t.kicks.length - 1; i >= 0; i--) {
              if (t.kicks[i] >= t0 - 0.01 && t.kicks[i] < t0 + 4 - 0.01) t.kicks.splice(i, 1);
            }
            for (const s of [0, 3, 6, 10, 13]) {
              const bt = t0 + s * 0.25;
              if (isLastOfDrop && bt >= t0 + 3.48) continue;
              t.hits.push({ beat: bt, drum: 'kick', vel: s === 0 ? 0.98 : 0.88 });
              t.kicks.push(bt);
            }
            t.hits.push(
              { beat: t0 + 0.75, drum: 'rim', vel: 0.76, pan: 0.68 },
              { beat: t0 + 1.5, drum: 'clap', vel: 0.84, pan: -0.78 },
              { beat: t0 + 1.75, drum: 'ghostSnare', vel: 0.64, pan: 0.34 },
              { beat: t0 + 2.5, drum: 'tom', vel: 0.82, pan: -0.58, semis: 5 },
              { beat: t0 + 2.75, drum: 'clap', vel: 0.88, pan: 0.78 },
              { beat: t0 + 3.0, drum: 'tom', vel: 0.86, pan: 0.58, semis: -4 },
            );
            if (!isLastOfDrop) t.hits.push({ beat: t0 + 3.25, drum: 'rim', vel: 0.80, pan: -0.68, semis: 3 });
          }
        }
        if (last && last !== first && last.bars >= 8) {
          // Final section combines BOTH straight 4/4 stomp AND frantic footwork broken accents at full force!
          const from = last.startBar + Math.max(0, last.bars - 8);
          for (let bar = from; bar < last.startBar + last.bars; bar++) {
            const t0 = bar * 4;
            const isLastOfDrop = bar === last.startBar + last.bars - 1;
            for (const s of [3, 6, 10, 13]) {
              const bt = t0 + s * 0.25;
              if (isLastOfDrop && bt >= t0 + 3.48) continue;
              t.hits.push({ beat: bt, drum: 'subKick', vel: 0.78 });
            }
            t.hits.push(
              { beat: t0 + 1.5, drum: 'clap', vel: 0.84, pan: -0.78 },
              { beat: t0 + 2.5, drum: 'tom', vel: 0.80, pan: -0.54, semis: 5 },
              { beat: t0 + 2.75, drum: 'clap', vel: 0.86, pan: 0.80 },
              { beat: t0 + 3.0, drum: 'tom', vel: 0.84, pan: 0.60, semis: -5 },
            );
            if (!isLastOfDrop) t.hits.push({ beat: t0 + 3.25, drum: 'rim', vel: 0.82, pan: -0.66, semis: 2 });
          }
        }
        break;
      }
      case 'silencePockets': {
        // Carve crisp ½-beat total silence pockets before 4-bar phrase returns inside drops
        // so every return hits harder (never violating pre-drop section breaths).
        for (const d of drops) {
          for (let k = 3; k < d.bars - 1; k += 4) {
            const a = (d.startBar + k) * 4 + 3.5;
            const b = (d.startBar + k + 1) * 4;
            if (nearEdge(b - 0.05)) continue;
            clearWindow(a, b);
            if (k % 8 === 7) {
              t.fx.push({ kind: 'reverseMoan', beat: a - 1.25, len: 1.2, intensity: 0.76, hz: 165, pan: k % 16 === 7 ? -0.35 : 0.35 });
            }
          }
        }
        break;
      }
    }
  }
  return eng;
}
