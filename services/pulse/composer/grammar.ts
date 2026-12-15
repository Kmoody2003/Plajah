// Pulse 8.3 — Genre grammar: a genre as data, not as if-chains (docs/pulse/pulse-composition-plan.md §3.1, §3.3).
//
// A grammar says how a genre is built:
//   • groove templates: real drum loops written on a 16th grid, one lane per voice
//   • fills by phrase position, and the build roll
//   • the arrangement: sections made of phrases, each phrase switching layers on/off with a mode
//   • swing and per-voice pocket (micro-timing)
//
// Lanes are written as step strings so they read like a drum machine:
//   'x...x...x...x...'  →  x = full hit, 1–9 = velocity 0.1–0.9, '.' = rest.
//   16 characters = a 1-bar loop, 32 characters = a 2-bar loop.

import type { PulseSectionKind } from '../algorithms';
import type { PulseDrumVoice } from '../pulseKit';

export type DrumLayer = 'kick' | 'backbeat' | 'hats' | 'perc' | 'ride';
export type MusicLayer = 'bass' | 'chords' | 'pad' | 'lead';
export type Layer = DrumLayer | MusicLayer;

/**
 * Layer modes:
 *   drums  — 'on' | 'thin' (kick: beats 1+3 only; hats: off-beat closed hats only) | 'roll' (backbeat: build roll)
 *   bass   — 'on' | 'tease' (first note of each half bar, filtered) | 'filtered' | 'pedal' (one long root per bar)
 *   chords — 'on' | 'filtered' | 'rising' (filter opens across the phrase) | 'swell' (sustained breakdown chords)
 *   pad    — 'on'
 *   lead   — 'on' | 'soft' | 'answer' (bars 3–4 of every 4) | 'tease' (first note per bar, quiet) | 'octave'
 *   any    — 'off' (or simply absent)
 */
export type LayerMode =
  | 'off' | 'on' | 'thin' | 'roll'
  | 'tease' | 'filtered' | 'pedal'
  | 'rising' | 'swell'
  | 'soft' | 'answer' | 'octave';

export type FillId =
  | 'none'
  | 'snare16'
  | 'tom'
  | 'kickDrop'
  | 'openHat'
  | 'ratchet'
  | 'snareFlam'
  | 'gospelChops'
  | 'simmons80s'
  | 'prydaSnare'
  | 'djentPoly'
  | 'heckler'
  | 'footworkChaos';

export interface PhraseSpec {
  bars: number;
  layers: Partial<Record<Layer, LayerMode>>;
  /** Groove template id to use (defaults to the grammar's first main template). */
  groove?: string;
  /** Fill in the last bar of the phrase. */
  fill?: FillId;
  /** Crash cymbal on beat 1 of the phrase. */
  crash?: boolean;
  /** Delay throw on the last beat of the phrase. */
  throwAtEnd?: boolean;
  /** Reverse crash leading into the next phrase. */
  reverseCrashAtEnd?: boolean;
}

export interface SectionSpec {
  section: PulseSectionKind;
  label: string;
  phrases: PhraseSpec[];
  energy: [number, number];
  /** This section belongs to the listener alone (Listener-Unique "only yours"). */
  unique?: boolean;
  /** Song forms: the first section dropped whole when the slot is too short (e.g. the second pre-chorus). */
  optional?: boolean;
}

export interface GrooveTemplate {
  id: string;
  lanes: Partial<Record<PulseDrumVoice, string>>;
}

export interface GenreGrammar {
  styleId: string;
  /** 16th-note swing 0..0.3 applied to off-beat 16ths. */
  swing: number;
  /** 8th-note swing 0..1 for jazz, shuffles and boom-bap: 1 puts the off-beat 8th on the last
   *  triplet (a third of a beat late, minus nothing: 0.667 of the beat). Applied on top of `swing`. */
  swing8?: number;
  /** Per-voice pocket in beats (+ = late / laid back). */
  pocket: Partial<Record<PulseDrumVoice, number>>;
  /** J Dilla / Soulquarian asymmetric human pocket: straight/early hats rubbing against a heavy
   *  relaxed snare lag and breathing off-grid kicks across a 2-bar cycle. */
  dillaPocket?: boolean;
  /** UK / NY Drill snare displacement: shifts the backbeat snare on odd bars from Beat 3 (step 8)
   *  to Beat 4 (step 12) for authentic syncopated tension. */
  drillSnare?: boolean;
  /** Optional per-voice stereo pan bounce sequence (cycles L/R across hits for bouncing claps, rims & toms). */
  panBounce?: Partial<Record<PulseDrumVoice, number[]>>;
  grooves: GrooveTemplate[];
  /** Thin groove for intros/outros when a phrase asks for thin layers without naming a template. */
  thinGroove?: string;
  /** Voice used by the backbeat lane (clap for house/trance/techno, snare for dubstep). */
  backbeatVoice: PulseDrumVoice;
  /** Voice used for build rolls. */
  rollVoice: PulseDrumVoice;
  /** The arrangement. A 'breakdown' section becomes the listener's 'unique' section when enabled. */
  form: SectionSpec[];
}

/** Which grammar lane each drum voice belongs to. */
export const VOICE_LAYER: Record<PulseDrumVoice, DrumLayer> = {
  kick: 'kick',
  subKick: 'kick',
  snare: 'backbeat',
  clap: 'backbeat',
  snareRoll: 'backbeat',
  hatC: 'hats',
  hatO: 'hats',
  shaker: 'hats',
  ride: 'ride',
  crash: 'ride',
  ghostSnare: 'perc',
  rim: 'perc',
  cowbell: 'perc',
  perc: 'perc',
  tom: 'perc',
};

export interface LaneHit { step: number; vel: number; }

/** Parse a step string into hits. Returns steps 0..(len-1) (16 or 32). */
export function parseLane(lane: string): LaneHit[] {
  const out: LaneHit[] = [];
  for (let i = 0; i < lane.length; i++) {
    const ch = lane[i];
    if (ch === '.' || ch === ' ') continue;
    const vel = ch === 'x' || ch === 'X' ? 1 : Number(ch) / 10;
    if (vel > 0) out.push({ step: i, vel });
  }
  return out;
}

/** Total bars in a form. */
export function formBars(form: SectionSpec[]): number {
  return form.reduce((s, sec) => s + sec.phrases.reduce((a, p) => a + p.bars, 0), 0);
}

/**
 * Fit a form to `targetBars` (multiple of 4): add 8-bar phrases to the drops (copying each drop's
 * last phrase), or remove phrases from the longest section that has more than one.
 */
export function fitForm(form: SectionSpec[], targetBars: number): SectionSpec[] {
  const out = form.map((s) => ({ ...s, phrases: s.phrases.map((p) => ({ ...p, layers: { ...p.layers } })) }));
  const drops = out.map((s, i) => (s.section === 'drop' ? i : -1)).filter((i) => i >= 0);
  let total = formBars(out);
  let cursor = 0;
  const grow = () => {
    while (total < targetBars && drops.length) {
      const sec = out[drops[cursor++ % drops.length]];
      const last = sec.phrases[sec.phrases.length - 1];
      const add = Math.min(8, targetBars - total);
      // Insert before the drop's last phrase so the drop still ends the way it was written.
      sec.phrases.splice(Math.max(0, sec.phrases.length - 1), 0, { ...last, bars: add, layers: { ...last.layers }, fill: 'none' });
      total += add;
    }
  };
  grow();
  let guard = 0;
  while (total > targetBars && guard++ < 64) {
    let best = -1;
    let bestBars = 0;
    out.forEach((s, i) => {
      const b = s.phrases.reduce((a, p) => a + p.bars, 0);
      if (s.phrases.length > 1 && b > bestBars) { best = i; bestBars = b; }
    });
    if (best < 0) {
      // Every section is down to one phrase: drop an optional section whole (song forms).
      const opt = out.findIndex((s) => s.optional);
      if (opt < 0) break;
      total -= out[opt].phrases.reduce((a, p) => a + p.bars, 0);
      out.splice(opt, 1);
      const d = drops.indexOf(opt);
      if (d >= 0) drops.splice(d, 1);
      for (let k = 0; k < drops.length; k++) if (drops[k] > opt) drops[k]--;
      continue;
    }
    const sec = out[best];
    // Remove the second-to-last phrase so the section keeps its ending (fill / drop-in).
    const idx = Math.max(0, sec.phrases.length - 2);
    total -= sec.phrases[idx].bars;
    sec.phrases.splice(idx, 1);
  }
  grow(); // removing an 8-bar phrase can undershoot a 4-bar remainder
  return out;
}
