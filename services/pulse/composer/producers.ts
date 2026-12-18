// Pulse 8.3 — The artists' room: every song is one of twelve artists' records, each with their own
// way of building one, and the booth books them across the hour so the set has many voices but one
// journey. (The Producer Council still shapes each record's sound; the artist owns its structure.)
//
// Kenne (2026-12-11): "we need to expand the song structure variety and capability significantly, no
// string or arc of song should feel repetitive or formulaic, it should feel like different producers
// and artists and DJs are making the individual songs, and we bring diverse creative voices into a
// cohesive set."
//
// Until now a style had one form (five templates for the legacy styles, one per grammar), so every
// deep-house song was intro 16 · build 8 · drop 16 · breakdown · build 8 · drop 16 · outro 8. Now:
//   • a producer writes the song's skeleton: which sections, in what order, how long (4…32 bars), and
//     how each one is treated (a drop that filters in, a stripped second drop, a switch-up, a false
//     drop, a half-time drop, an atmospheric opening, layers added one by one, a drum break)
//   • the skeleton is built from the genre's own material (its grammar's phrases, grooves and fills),
//     so a deep-house song by the trickster is still deep house
//   • each producer has their own fill palette for section endings
//   • the booth (schedule.ts) books producers by the song's job in the hour and never the same one
//     within three songs; a song made outside a set picks one from its seed
// Everything is drawn from the song seed and the set plan: every screen hears the same song.
//
// The producers are original characters. None of them is, or is named after, a real person.

import { mulberry32 } from '../algorithms';
import type { PulseSectionKind } from '../algorithms';
import type { TrackRole } from '../djCouncil';
import type { FillId, GenreGrammar, Layer, LayerMode, PhraseSpec, SectionSpec } from './grammar';
import { UNIQUE_MIN_BARS } from '../uniqueMoment';
import { pulseStyleById, type PulseFormId } from '../styles';

export type Treatment =
  | 'plain'
  | 'layered'      // layers come in one by one across the section (the minimalist's way)
  | 'atmos'        // an opening with no drums at first: pad, swelling chords
  | 'filtered-in'  // a drop that arrives filtered and opens on its second phrase
  | 'stripped'     // a drop with the chords filtered, no perc, the hook held back
  | 'switch'       // a drop on the other groove, hook up an octave
  | 'halftime'     // a drop that halves the kick and hats under the full band
  | 'false-drop'   // four bars of kick and a teasing bass where the drop should be
  | 'long-build'   // a build that starts calm and only rolls in its last phrase
  | 'drum-break'   // drums and a bass pedal, the harmony out
  | 'cold';        // a drop with no build before it: straight in on a crash

export interface FormStep {
  kind: PulseSectionKind;
  bars: number;
  energy: [number, number];
  treat?: Treatment;
  /** The listener's slot (the first breakdown): never shorter than UNIQUE_MIN_BARS. */
  mid?: boolean;
  /** Can be dropped whole when the song is short. */
  optional?: boolean;
  label?: string;
}

interface SkelCtx {
  r: () => number;
  pick: <T>(xs: readonly T[]) => T;
  /** Song forms (pop / band): verse, pre-chorus, chorus, bridge. */
  song: boolean;
}

export interface ProducerPersona {
  id: string;
  name: string;
  /** How they make a record, one line (council notes, credits panel). */
  approach: string;
  /** The jobs in the hour the booth books them for. */
  roles: readonly TrackRole[];
  /** The genre forms their records suit (absent = every form). */
  forms?: readonly PulseFormId[];
  /** Fills they end sections with (builds keep their own drop-in fill). */
  fills: readonly FillId[];
  skeleton: (c: SkelCtx) => FormStep[];
}

const S = (kind: PulseSectionKind, bars: number, e0: number, e1: number, more: Partial<FormStep> = {}): FormStep => ({ kind, bars, energy: [e0, e1], ...more });

export const PRODUCERS: readonly ProducerPersona[] = [
  {
    id: 'slow-burner', name: 'Marlow Vance',
    approach: 'Lets a record breathe: a long layered intro, one long drop, a stripped return.',
    forms: ['club', 'anthem', 'roller', 'hypnotic'], roles: ['opener', 'closer', 'breather'], fills: ['none', 'openHat', 'snareFlam'],
    skeleton: ({ pick }) => [
      S('intro', pick([16, 16, 24]), 0.24, 0.44, { treat: 'layered' }),
      S('groove', 16, 0.5, 0.66, { treat: 'layered' }),
      S('build', 8, 0.6, 0.94, { treat: 'long-build' }),
      S('drop', pick([24, 32]), 0.92, 0.98),
      S('breakdown', 16, 0.28, 0.46, { mid: true }),
      S('build', 4, 0.6, 0.92),
      S('drop', 16, 0.86, 0.94, { treat: 'stripped' }),
      S('outro', 16, 0.44, 0.18),
    ],
  },
  {
    id: 'double-drop', name: 'Kiko Arden',
    approach: 'Festival logic: two drops, then a switch-up nobody saw coming.',
    forms: ['anthem', 'halftime', 'club'], roles: ['peak', 'lifter'], fills: ['snare16', 'tom', 'ratchet'],
    skeleton: ({ pick, song }) => song ? [
      S('intro', 8, 0.32, 0.5),
      S('groove', 8, 0.58, 0.7),
      S('build', 8, 0.7, 0.9),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.4, 0.56, { mid: true }),
      S('build', 4, 0.72, 0.92),
      S('drop', 16, 0.98, 1, { treat: 'switch' }),
      S('drop', 16, 1, 1, { optional: true }),
      S('outro', 8, 0.5, 0.24),
    ] : [
      S('intro', 8, 0.28, 0.46),
      S('build', 8, 0.52, 0.96),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', pick([4, 8]), 0.56, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('drop', 16, 1, 1, { optional: true, label: 'drop 3' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'storyteller', name: 'Juno Okafor',
    approach: 'Writes songs, not tracks: verses that move, a bridge that earns the last chorus.',
    roles: ['lifter', 'breather', 'turn'], fills: ['snareFlam', 'tom', 'snare16'],
    skeleton: ({ pick, song }) => song ? [
      S('intro', pick([4, 8]), 0.3, 0.48),
      S('groove', 16, 0.56, 0.7),
      S('build', 8, 0.7, 0.88),
      S('drop', 16, 0.94, 1),
      S('groove', 8, 0.6, 0.72),
      S('build', 4, 0.72, 0.88, { optional: true }),
      S('drop', 8, 0.95, 1),
      S('breakdown', 16, 0.38, 0.54, { mid: true }),
      S('drop', 16, 1, 1, { treat: 'switch', label: 'final chorus' }),
      S('outro', 8, 0.48, 0.22),
    ] : [
      S('intro', 8, 0.28, 0.46),
      S('groove', 16, 0.52, 0.68),
      S('build', 8, 0.6, 0.94),
      S('drop', 16, 0.95, 1),
      S('groove', 8, 0.56, 0.7, { optional: true }),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', 4, 0.56, 0.96),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'hypnotist', name: 'Tess Morrow',
    approach: 'One idea, sixteen bars at a time: no big builds, one short lift, the peak emerges from the groove.',
    forms: ['hypnotic', 'roller', 'club'], roles: ['opener', 'turn', 'closer'], fills: ['none', 'openHat', 'none'],
    skeleton: ({ pick }) => [
      S('intro', 16, 0.3, 0.46, { treat: 'layered' }),
      S('groove', 16, 0.56, 0.72, { treat: 'layered' }),
      S('drop', pick([24, 16]), 0.88, 0.96, { treat: 'filtered-in' }),
      S('breakdown', 16, 0.34, 0.5, { mid: true }),
      S('build', 4, 0.56, 0.9, { label: 'lift' }),
      S('drop', 24, 0.94, 1, { treat: 'layered' }),
      S('outro', 16, 0.46, 0.22),
    ],
  },
  {
    id: 'trickster', name: 'Dax Ruelle',
    approach: 'Plays with the crowd: a false drop, a half-time turn, then the real thing.',
    roles: ['peak', 'turn'], fills: ['kickDrop', 'ratchet', 'snare16'],
    skeleton: () => [
      S('intro', 8, 0.28, 0.46),
      S('build', 8, 0.52, 0.94),
      S('groove', 4, 0.6, 0.62, { treat: 'false-drop', label: 'false drop' }),
      S('build', 4, 0.7, 1),
      S('drop', 16, 0.98, 1),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', 8, 0.56, 1),
      S('drop', 8, 0.9, 0.94, { treat: 'halftime', label: 'half-time' }),
      S('drop', 16, 1, 1),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'dawn-painter', name: 'Selah Brooks',
    approach: 'Starts in the clouds and lands the drop like a sunrise; the breakdown is the heart.',
    forms: ['anthem', 'club', 'hypnotic', 'roller'], roles: ['opener', 'breather', 'lifter'], fills: ['snareFlam', 'openHat', 'none'],
    skeleton: ({ pick }) => [
      S('intro', 16, 0.18, 0.42, { treat: 'atmos' }),
      S('build', 8, 0.5, 0.94),
      S('drop', 16, 0.94, 1),
      S('breakdown', pick([16, 24]), 0.26, 0.5, { mid: true }),
      S('build', 8, 0.56, 1, { treat: 'long-build' }),
      S('drop', 24, 1, 1),
      S('outro', 8, 0.42, 0.18),
    ],
  },
  {
    id: 'three-peaks', name: 'Rio Castell',
    approach: 'Short, punchy arcs: three peaks, never more than sixteen bars between them.',
    forms: ['anthem', 'halftime', 'club', 'roller'], roles: ['peak', 'lifter'], fills: ['tom', 'snare16', 'snareFlam'],
    skeleton: () => [
      S('intro', 8, 0.3, 0.48),
      S('build', 4, 0.56, 0.9),
      S('drop', 8, 0.9, 0.96),
      S('groove', 8, 0.6, 0.72),
      S('build', 4, 0.66, 0.96),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', 4, 0.56, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'journey', name: 'Nadia Fern',
    approach: 'Progressive patience: a sixteen-bar build that climbs the whole way.',
    roles: ['lifter', 'opener', 'turn'], fills: ['openHat', 'snareFlam', 'tom'],
    skeleton: ({ pick }) => [
      S('intro', 16, 0.28, 0.46),
      S('groove', 8, 0.52, 0.64),
      S('build', 16, 0.56, 0.98, { treat: 'long-build' }),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.3, 0.5, { mid: true }),
      S('build', pick([8, 4]), 0.58, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'groove-tool', name: 'Otis Kale',
    approach: 'A DJ\'s record: long grooves, a drum break in the middle, the peak is a groove at full tilt.',
    forms: ['hypnotic', 'roller', 'club'], roles: ['opener', 'turn', 'closer'], fills: ['none', 'openHat', 'snareFlam'],
    skeleton: () => [
      S('intro', 16, 0.3, 0.48, { treat: 'layered' }),
      S('groove', 16, 0.58, 0.72),
      S('drop', 16, 0.86, 0.94, { treat: 'stripped' }),
      S('breakdown', 16, 0.42, 0.56, { mid: true, treat: 'drum-break' }),
      S('groove', 8, 0.62, 0.74, { optional: true }),
      S('build', 4, 0.66, 0.94, { label: 'lift' }),
      S('drop', 16, 0.94, 1),
      S('outro', 16, 0.46, 0.22),
    ],
  },
  {
    id: 'cold-open', name: 'Lumi Sato',
    approach: 'No warm-up: the hook hits after eight bars, then the record takes its time.',
    roles: ['peak', 'lifter'], fills: ['snare16', 'tom', 'kickDrop'],
    skeleton: ({ pick }) => [
      S('intro', 8, 0.36, 0.56),
      S('drop', 16, 0.94, 1, { treat: 'cold' }),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', pick([8, 16]), 0.56, 1, { treat: pick(['plain', 'long-build'] as const) }),
      S('drop', 24, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'half-timer', name: 'Wren Halloway',
    approach: 'Bends time: the second drop starts in half-time and snaps back.',
    roles: ['turn', 'peak'], fills: ['ratchet', 'tom', 'snareFlam'],
    skeleton: () => [
      S('intro', 8, 0.28, 0.46),
      S('build', 8, 0.52, 0.96),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.3, 0.48, { mid: true }),
      S('build', 8, 0.56, 1),
      S('drop', 8, 0.88, 0.94, { treat: 'halftime', label: 'half-time' }),
      S('drop', 16, 1, 1),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'call-response', name: 'Cass Devereaux',
    approach: 'Conversations: short drops answered by grooves, eight bars each way.',
    roles: ['lifter', 'turn', 'breather'], fills: ['snareFlam', 'snare16', 'openHat'],
    skeleton: () => [
      S('intro', 8, 0.3, 0.48),
      S('drop', 8, 0.88, 0.94, { treat: 'cold' }),
      S('groove', 8, 0.6, 0.7),
      S('drop', 8, 0.92, 0.98),
      S('breakdown', 16, 0.32, 0.5, { mid: true }),
      S('build', 8, 0.56, 1),
      S('drop', 8, 0.96, 1),
      S('groove', 4, 0.62, 0.7, { treat: 'drum-break', optional: true }),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.2),
    ],
  },
  {
    id: 'rodeo-switch', name: 'Sable Cortez',
    approach: 'Sultry noir dance-floor rodeo: lures in with lush strings and woody upright warmth, trades straight stomp with frantic footwork, cuts into an abrupt stripped breakdown, then collides both at full force.',
    forms: ['club', 'halftime'], roles: ['peak', 'turn', 'lifter'], fills: ['heckler', 'footworkChaos', 'kickDrop'],
    skeleton: () => [
      S('intro', 8, 0.24, 0.52, { treat: 'atmos' }),
      S('build', 8, 0.58, 0.98),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.20, 0.44, { mid: true }),
      S('build', 8, 0.60, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.16),
    ],
  },
  {
    id: 'ritual-racer', name: 'Zara Kestrel',
    approach: 'High-speed cinema ritual: opens on dry hand percussion and a hypnotic 16th plucked ostinato, pivots into an intimate noir trumpet and lush-string breakdown, then detonates brass and breakbeats at full tilt.',
    forms: ['club', 'anthem'], roles: ['peak', 'lifter', 'turn'], fills: ['heckler', 'tom', 'ratchet'],
    skeleton: () => [
      S('intro', 8, 0.30, 0.56),
      S('build', 8, 0.58, 0.96),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.24, 0.48, { mid: true }),
      S('build', 4, 0.66, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.46, 0.18),
    ],
  },
  {
    id: 'apex-block-party', name: 'Maren Sterling',
    approach: 'Apex cinema-club anthem: 8-bar hook-tease cold-open, tight sparse verse, lush string pre-chorus lift, brass-and-sub chorus drop, abrupt dry tom/noir breakdown, and full-force combined finale.',
    forms: ['club', 'anthem', 'halftime'], roles: ['peak', 'lifter', 'turn', 'opener'], fills: ['tom', 'heckler', 'kickDrop'],
    skeleton: ({ song }) => song ? [
      S('intro', 8, 0.34, 0.56),
      S('groove', 8, 0.54, 0.66, { treat: 'stripped' }),
      S('build', 4, 0.70, 0.94),
      S('drop', 16, 0.96, 1),
      S('groove', 8, 0.56, 0.68, { optional: true }),
      S('breakdown', 16, 0.22, 0.46, { mid: true, treat: 'drum-break' }),
      S('build', 4, 0.68, 0.98),
      S('drop', 16, 1, 1, { treat: 'switch', label: 'final chorus' }),
      S('outro', 8, 0.44, 0.16),
    ] : [
      S('intro', 8, 0.34, 0.58),
      S('groove', 8, 0.54, 0.68, { treat: 'stripped' }),
      S('build', 4, 0.68, 0.96),
      S('drop', 16, 0.96, 1),
      S('breakdown', 16, 0.22, 0.46, { mid: true, treat: 'drum-break' }),
      S('build', 4, 0.68, 1),
      S('drop', 16, 1, 1, { treat: 'switch' }),
      S('outro', 8, 0.44, 0.16),
    ],
  },
];

const BY_ID = new Map(PRODUCERS.map((p) => [p.id, p]));
export const producerById = (id: string | undefined): ProducerPersona | undefined => (id ? BY_ID.get(id) : undefined);

/** The booth books a producer for a song: fits the song's job, not one of the last three. */
export function bookProducer(role: TrackRole | undefined, recent: readonly string[], seed: number, styleId?: string): ProducerPersona {
  const r = mulberry32((seed ^ 0x2f6b_a1c3) >>> 0);
  const form = styleId ? pulseStyleById(styleId)?.form : undefined;
  const suits = PRODUCERS.filter((p) => !form || !p.forms || p.forms.includes(form));
  const fresh = suits.filter((p) => !recent.slice(-3).includes(p.id));
  const fits = role ? fresh.filter((p) => p.roles.includes(role)) : fresh;
  const pool = fits.length ? fits : fresh.length ? fresh : suits.length ? suits : PRODUCERS;
  return pool[Math.floor(r() * pool.length) % pool.length];
}

/** The producer of a song: the one the booth booked, else one drawn from the song seed. */
export function producerFor(plan: { producer?: string; role?: TrackRole; seed: number; styleId?: string }): ProducerPersona {
  return producerById(plan.producer) ?? bookProducer(plan.role, [], plan.seed, plan.styleId);
}

/** The artist and their structure for a song. When the song is too short or long for the booked
 *  artist's shape, the next artist who suits the genre takes it (all drawn from the plan). */
export function castSongForm(plan: { producer?: string; role?: TrackRole; seed: number; styleId?: string; bars: number }, song: boolean): { producer: ProducerPersona; steps: FormStep[] } | null {
  const first = producerFor(plan);
  const form = plan.styleId ? pulseStyleById(plan.styleId).form : undefined;
  const rest = PRODUCERS.filter((p) => p !== first && (!form || !p.forms || p.forms.includes(form)));
  const off = (plan.seed >>> 3) % Math.max(1, rest.length);
  for (const p of [first, ...rest.slice(off), ...rest.slice(0, off)]) {
    const steps = planForm(p, plan.bars, plan.seed, song);
    if (steps) return { producer: p, steps };
  }
  return null;
}

// ── The skeleton, fitted to the song's length ────────────────────────────────

const MIN: Record<PulseSectionKind, number> = { intro: 8, outro: 8, drop: 8, build: 4, groove: 4, breakdown: 8, unique: UNIQUE_MIN_BARS };

export function planForm(p: ProducerPersona, targetBars: number, seed: number, song: boolean): FormStep[] | null {
  const r = mulberry32((seed ^ 0x7d1e_0b25) >>> 0);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length) % xs.length];
  const steps = p.skeleton({ r, pick, song }).map((s) => ({ ...s, energy: [...s.energy] as [number, number] }));
  // The last drop is the payoff (and can be the listener's chorus): never under UNIQUE_MIN_BARS.
  const lastDrop = () => steps.map((s) => s.kind).lastIndexOf('drop');
  const minOf = (s: FormStep) => (s.mid || (s.kind === 'drop' && steps[lastDrop()] === s) ? UNIQUE_MIN_BARS : MIN[s.kind]);
  const total = () => steps.reduce((a, s) => a + s.bars, 0);
  // Drops, breakdowns, grooves and the outro start on the 8-bar line (the groove lock, the fills and
  // the DJ's phrase count all live on it). A 4-bar build is a pickup: the section before it runs 4
  // bars longer (a 12-bar breakdown and a 4-bar build), so the drop still lands on the line.
  const anchored = (s: FormStep) => s.kind === 'drop' || s.kind === 'breakdown' || s.kind === 'outro' || (s.kind === 'groove' && !s.treat);
  const align = () => {
    for (let pass = 0; pass < 24; pass++) {
      let cum = 0, fixed = false;
      for (let i = 0; i < steps.length; i++) {
        if (anchored(steps[i]) && cum % 8 !== 0 && i > 0) {
          const p = steps[i - 1], pp = steps[i - 2];
          // The pickup comes out of the section before it when that one has room (a 4-bar groove
          // tail), else that section runs 4 bars longer (a 20-bar breakdown).
          if (p.bars % 8 === 4 && pp && p.bars <= 4) {
            if (pp.bars % 8 === 0 && pp.bars - 4 >= minOf(pp) && pp.kind !== 'intro') pp.bars -= 4; else pp.bars += 4;
          } else p.bars += 4;
          fixed = true;
          break;
        }
        cum += steps[i].bars;
      }
      if (!fixed) return;
    }
  };
  align();
  let guard = 0;
  while (total() > targetBars && guard++ < 64) {
    // An optional section that fits inside the excess goes first, before anything gets cramped.
    const over = total() - targetBars;
    const fitOpt = steps.findIndex((s) => s.optional && s.bars <= over && s.bars % 8 === 0);
    if (fitOpt >= 0) { steps.splice(fitOpt, 1); align(); continue; }
    // Their signature sections (a long atmospheric intro, a layered groove, a long build) are the
    // last to give up bars; the plain ones shorten first.
    let best = -1, room = 0;
    for (const sig of [false, true]) {
      steps.forEach((s, i) => {
        if (Boolean(s.treat && s.treat !== 'plain' && s.treat !== 'switch' && s.treat !== 'cold') !== sig) return;
        const rm = s.bars - minOf(s);
        if (rm >= 8 && rm > room) { room = rm; best = i; }
      });
      if (best >= 0) break;
    }
    if (best >= 0) { steps[best].bars -= 8; continue; }
    // Short songs: the in-between grooves, then the extra builds, go whole.
    let cut = steps.findIndex((s, i) => s.kind === 'groove' && !s.mid && i > 0 && s.bars % 8 === 0);
    if (cut < 0 && steps.filter((s) => s.kind === 'build').length > 1) {
      cut = steps.map((s, i) => (s.kind === 'build' && s.bars % 8 === 0 ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
    }
    if (cut < 0) {
      // A pickup build goes, with the 4 bars its section ran long for it.
      const pk = steps.findIndex((s, i) => s.kind === 'build' && s.bars === 4 && i > 0 && steps[i - 1].bars % 8 === 4 && steps[i - 1].bars - 4 >= minOf(steps[i - 1]) && steps.filter((x) => x.kind === 'build').length > 1);
      if (pk < 0) break;
      steps[pk - 1].bars -= 4;
      steps.splice(pk, 1);
      align();
      continue;
    }
    steps.splice(cut, 1);
    align();
  }
  const growable = steps.map((s, i) => ((s.kind === 'drop' || s.kind === 'groove') && s.treat !== 'false-drop' && s.treat !== 'drum-break' && s.treat !== 'halftime' && s.bars % 8 === 0 ? i : -1)).filter((i) => i >= 0);
  let k = 0;
  guard = 0;
  while (total() < targetBars && growable.length && guard++ < 64) {
    steps[growable[k++ % growable.length]].bars += Math.min(8, targetBars - total());
  }
  if (total() !== targetBars) return null;
  return labelSteps(steps, song);
}

function labelSteps(steps: FormStep[], song: boolean): FormStep[] {
  const count: Partial<Record<PulseSectionKind, number>> = {};
  const drops = steps.filter((s) => s.kind === 'drop').length;
  let dropN = 0;
  return steps.map((s) => {
    const n = (count[s.kind] = (count[s.kind] ?? 0) + 1);
    if (s.kind === 'drop') dropN++;
    if (s.label) return s;
    let label: string;
    if (song) {
      label = s.kind === 'intro' ? 'intro'
        : s.kind === 'groove' ? (s.treat === 'drum-break' ? 'drum break' : `verse ${n}`)
        : s.kind === 'build' ? 'pre-chorus'
        : s.kind === 'drop' ? (dropN === drops && drops > 1 ? 'final chorus' : 'chorus')
        : s.kind === 'breakdown' ? 'bridge'
        : s.kind;
    } else {
      label = s.kind === 'groove' ? (s.treat === 'drum-break' ? 'drum break' : n === 1 ? 'groove' : `groove ${n}`)
        : s.kind === 'build' ? `build ${n}`
        : s.kind === 'drop' ? (s.treat === 'switch' ? `drop ${dropN} · switch-up` : s.treat === 'stripped' ? `drop ${dropN} · stripped` : `drop ${dropN}`)
        : s.kind === 'breakdown' ? (n === 1 ? 'breakdown' : `breakdown ${n}`)
        : s.kind;
    }
    return { ...s, label };
  });
}

/** One line for the council notes: who made it and the shape they gave it. */
export function formSummary(p: ProducerPersona, steps: FormStep[]): string {
  return `${p.name}'s structure: ${steps.map((s) => `${s.label} ${s.bars}`).join(' · ')}`;
}

// ── The skeleton in the genre's own material (grammar styles) ────────────────

const MUSIC: readonly Layer[] = ['bass', 'chords', 'pad', 'lead'];
const LAYER_ORDER: readonly Layer[] = ['kick', 'hats', 'bass', 'perc', 'backbeat', 'chords', 'pad', 'lead', 'ride'];

const clonePhrase = (p: PhraseSpec): PhraseSpec => ({ ...p, layers: { ...p.layers } });

/** A section the grammar doesn't write, made from its drop the way a producer would. */
function derive(g: GenreGrammar, kind: PulseSectionKind): PhraseSpec[] {
  const drop = g.form.find((s) => s.section === 'drop')?.phrases[0] ?? g.form[0].phrases[0];
  const base = clonePhrase(drop);
  base.crash = false;
  switch (kind) {
    case 'groove': return [{ ...base, layers: { ...base.layers, lead: 'off', chords: 'filtered', pad: 'off' }, fill: 'snareFlam' }];
    case 'breakdown': return [{ ...base, groove: g.thinGroove ?? base.groove, layers: { hats: 'thin', bass: 'pedal', chords: 'swell', pad: 'on', lead: 'soft' }, fill: 'none', reverseCrashAtEnd: true }];
    case 'build': return [{ ...base, layers: { kick: 'on', backbeat: 'roll', hats: 'on', chords: 'rising', pad: 'on', lead: 'tease' }, fill: 'kickDrop' }];
    case 'intro': return [{ ...base, groove: g.thinGroove ?? base.groove, layers: { kick: 'on', hats: 'thin', perc: 'on', chords: 'filtered' }, fill: 'openHat' }];
    case 'outro': return [{ ...base, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', chords: 'filtered' }, fill: 'none' }];
    default: return [base];
  }
}

/** The phrases of a section of `bars`, from material written at another length: the material's
 *  ending stays the ending, its opening stays the opening, the middle repeats. */
function resize(material: PhraseSpec[], bars: number): PhraseSpec[] {
  const src = material.map(clonePhrase);
  const end = src[src.length - 1];
  const first = src[0];
  if (bars <= end.bars) return [{ ...end, bars, crash: first.crash || end.crash }];
  const out: PhraseSpec[] = [];
  // Alternating 4-bar groove trades (e.g. stomp / juke / stomp / juke): cycle the full pair cleanly
  // across any drop length so two identical 4-bar grooves never land back-to-back.
  const isAlternatingTrade =
    src.length >= 4 &&
    src.every((p) => p.bars === 4) &&
    src[0].groove !== undefined &&
    src[1].groove !== undefined &&
    src[0].groove !== src[1].groove &&
    src[0].groove === src[2].groove &&
    src[1].groove === src[3].groove;
  if (isAlternatingTrade) {
    let left = bars;
    let i = 0;
    while (left > 0) {
      const p = src[i % src.length];
      const b = Math.min(p.bars, left);
      const isLast = left - b <= 0;
      out.push({
        ...clonePhrase(isLast ? end : p),
        bars: b,
        crash: i === 0 ? Boolean(first.crash) : false,
        throwAtEnd: isLast ? end.throwAtEnd : false,
      });
      left -= b;
      i++;
    }
    return out;
  }
  const body = src.length > 1 ? src.slice(0, -1) : [{ ...end, fill: 'none' as FillId }];
  let left = bars - end.bars;
  let i = 0;
  while (left > 0) {
    const p = body[i % body.length];
    const b = Math.min(p.bars, left);
    out.push({ ...clonePhrase(p), bars: b, ...(i > 0 ? { crash: false } : {}), ...(i >= body.length - 1 && left - b > 0 ? { fill: 'none' as FillId } : {}) });
    left -= b;
    i++;
  }
  out.push(end);
  if (first.crash) out[0] = { ...out[0], crash: true };
  return out;
}

function treat(phrases: PhraseSpec[], t: Treatment | undefined, g: GenreGrammar): PhraseSpec[] {
  if (!t || t === 'plain' || t === 'cold') {
    if (t === 'cold' && phrases[0]) phrases[0] = { ...phrases[0], crash: true };
    return phrases;
  }
  const n = phrases.length;
  const otherGroove = g.grooves.find((x) => x.id !== g.thinGroove && x.id !== phrases[0]?.groove)?.id;
  return phrases.map((p, i) => {
    const L = { ...p.layers };
    const set = (k: Layer, m: LayerMode) => { L[k] = m; };
    switch (t) {
      case 'layered': {
        // Layers arrive in order across the section; the last phrase has everything it was written with.
        const written = LAYER_ORDER.filter((k) => L[k] && L[k] !== 'off');
        const keep = Math.max(1, Math.ceil(written.length * ((i + 1) / n)));
        written.forEach((k, j) => { if (j >= keep) L[k] = 'off'; });
        break;
      }
      case 'atmos':
        if (i < Math.max(1, n - 1)) {
          for (const k of ['kick', 'backbeat', 'hats', 'perc', 'ride'] as Layer[]) L[k] = 'off';
          set('pad', 'on'); set('chords', 'swell'); set('bass', 'off');
          if (L.lead && L.lead !== 'off') set('lead', 'soft');
        } else {
          set('hats', 'thin'); if (L.backbeat) set('backbeat', 'off');
        }
        return { ...p, layers: L, groove: i < n - 1 ? (g.thinGroove ?? p.groove) : p.groove, fill: i < n - 1 ? 'none' : p.fill, crash: false };
      case 'filtered-in':
        if (i === 0) { set('bass', 'filtered'); set('chords', 'filtered'); if (L.lead && L.lead !== 'off') set('lead', 'tease'); }
        break;
      case 'stripped':
        set('perc', 'off'); set('chords', 'filtered'); set('pad', 'off');
        if (L.lead && L.lead !== 'off') set('lead', 'soft');
        break;
      case 'switch':
        if (L.lead && L.lead !== 'off') set('lead', 'octave');
        return {
          ...p,
          layers: L,
          // Keep Drop 2's own distinct groove (e.g. a combined full-force groove) rather than reverting to groove 0!
          groove: p.groove && p.groove !== g.grooves[0]?.id ? p.groove : (otherGroove ?? p.groove),
          crash: i === 0 ? true : p.crash,
        };
      case 'halftime':
        set('kick', 'thin'); set('hats', 'thin');
        break;
      case 'false-drop':
        for (const k of LAYER_ORDER) if (k !== 'kick') L[k] = 'off';
        set('kick', 'on'); set('bass', 'tease');
        return { ...p, layers: L, crash: true, fill: 'kickDrop' };
      case 'long-build':
        if (i < n - 1) { set('backbeat', L.backbeat ? 'on' : 'off'); set('chords', 'filtered'); set('kick', 'on'); }
        break;
      case 'drum-break':
        for (const k of MUSIC) L[k] = 'off';
        set('bass', 'pedal');
        for (const k of ['kick', 'backbeat', 'hats', 'perc'] as Layer[]) L[k] = 'on';
        return { ...p, layers: L, groove: g.grooves.find((x) => x.id !== g.thinGroove)?.id ?? p.groove };
    }
    return { ...p, layers: L };
  });
}

/** The genre's grammar, re-formed by the producer: same grooves, fills and phrase idioms, their
 *  structure. `form` sums to the song's bars exactly. */
export function producerGrammar(g: GenreGrammar, p: ProducerPersona, steps: FormStep[], seed: number): GenreGrammar {
  const r = mulberry32((seed ^ 0x13c5_7e91) >>> 0);
  const bank = new Map<PulseSectionKind, SectionSpec[]>();
  for (const s of g.form) {
    const k = s.section === 'unique' ? 'breakdown' : s.section;
    const list = bank.get(k);
    if (list) list.push(s); else bank.set(k, [s]);
  }
  const seen: Partial<Record<PulseSectionKind, number>> = {};
  const form: SectionSpec[] = steps.map((st, idx) => {
    const n = (seen[st.kind] = (seen[st.kind] ?? 0) + 1) - 1;
    const mats = bank.get(st.kind);
    // The nth drop uses the grammar's nth drop (the last one written repeats): drop 2 keeps its lift.
    const material = mats?.length ? mats[Math.min(n, mats.length - 1)].phrases : derive(g, st.kind);
    let phrases = treat(resize(material, st.bars), st.treat, g);
    // Their ending: the fill at the end of the section, unless it's a build's drop-in.
    const next = steps[idx + 1];
    const last = phrases[phrases.length - 1];
    if (st.kind !== 'build' && st.treat !== 'false-drop' && last.fill !== 'kickDrop') {
      const fill = next && (next.kind === 'drop' || next.kind === 'build') ? p.fills[Math.floor(r() * p.fills.length) % p.fills.length] : last.fill;
      phrases = [...phrases.slice(0, -1), { ...last, fill }];
    }
    return { section: st.kind, label: st.label ?? st.kind, energy: [...st.energy] as [number, number], phrases };
  });
  return { ...g, form };
}
