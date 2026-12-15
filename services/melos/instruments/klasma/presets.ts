// KLASMA synth presets — growls, wobbles, reese, neuro, vowel/talking basses, stabs, leads, subs
// and ear candy, across dubstep (brostep, riddim, melodic), drum & bass (liquid, neuro, jump-up,
// jungle), glitch-hop, breakbeat, trap/hybrid and IDM. Generic names only (no artists or brands).
// The slicer programs are in ./slicerPrograms.ts.

import { KL, KL_RV, WOB, WOB_RATES, klasmaDefaults, type KlKey } from './params';

export type KlasmaCategory = 'growl' | 'wobble' | 'reese' | 'neuro' | 'vowel' | 'stab' | 'lead' | 'arp' | 'glitch' | 'sub' | 'fx' | 'pulse';
export type KlasmaGenre = 'brostep' | 'riddim' | 'melodic-dubstep' | 'liquid' | 'neuro-dnb' | 'jump-up' | 'jungle' | 'glitch-hop' | 'breakbeat' | 'trap' | 'idm' | 'future-bass' | 'hyperpop' | 'trance' | 'house' | 'electro';

export const KLASMA_CATEGORY_ORDER: KlasmaCategory[] = ['growl', 'wobble', 'reese', 'neuro', 'vowel', 'stab', 'lead', 'arp', 'glitch', 'sub', 'fx', 'pulse'];
export const KLASMA_CATEGORY_LABELS: Record<KlasmaCategory, string> = {
  growl: 'Growls (FM & wavetable)',
  wobble: 'Wobbles',
  reese: 'Reese',
  neuro: 'Neuro',
  vowel: 'Vowel & talking',
  stab: 'Stabs & chords',
  lead: 'Leads & screeches',
  arp: 'Arps & plucks',
  glitch: 'Computer glitch',
  sub: 'Subs & 808s',
  fx: 'Ear candy (risers, lasers, chirps, impacts)',
  pulse: 'Discovered by Pulse',
};
export const KLASMA_GENRE_LABELS: Record<KlasmaGenre, string> = {
  brostep: 'Brostep', riddim: 'Riddim', 'melodic-dubstep': 'Melodic dubstep', liquid: 'Liquid DnB', 'neuro-dnb': 'Neuro DnB',
  'jump-up': 'Jump-up', jungle: 'Jungle', 'glitch-hop': 'Glitch-hop', breakbeat: 'Breakbeat', trap: 'Trap / hybrid', idm: 'IDM',
  'future-bass': 'Future bass', hyperpop: 'Hyperpop', trance: 'Trance', house: 'House', electro: 'Electro',
};

export type KlasmaMacro = 'growl' | 'wobble' | 'drive' | 'ott' | 'width' | 'space';
export const KLASMA_MACRO_ORDER: KlasmaMacro[] = ['growl', 'wobble', 'drive', 'ott', 'width', 'space'];
export const KLASMA_MACRO_LABELS: Record<KlasmaMacro, string> = {
  growl: 'Growl', wobble: 'Wobble', drive: 'Drive', ott: 'OTT', width: 'Width', space: 'Space',
};

export interface KlasmaPreset {
  id: string;
  name: string;
  category: KlasmaCategory;
  genres: KlasmaGenre[];
  description: string;
  /** Suggested note for auditions (MIDI). */
  note: number;
  params: Record<number, number>;
  macros: Record<KlasmaMacro, number>;
}

type Sh = Partial<Record<KlKey | 'RV_MIX' | 'RV_SIZE' | 'RV_DECAY', number>>;

function ids(o: Sh): Record<number, number> {
  const out: Record<number, number> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (k === 'RV_MIX') out[KL_RV.MIX] = v;
    else if (k === 'RV_SIZE') out[KL_RV.SIZE] = v;
    else if (k === 'RV_DECAY') out[KL_RV.DECAY] = v;
    else out[KL[k as KlKey]] = v;
  }
  return out;
}

function mk(id: string, name: string, category: KlasmaCategory, genres: KlasmaGenre[], description: string, o: Sh & { steps?: number[] }, note = 36): KlasmaPreset {
  const { steps: st, ...rest } = o;
  const params = { ...klasmaDefaults(), ...ids(rest) };
  if (st) { st.slice(0, 8).forEach((v, i) => { params[KL.WOB_STEP0 + i] = v; }); params[KL.WOB_STEPS] = st.length; }
  return {
    id, name, category, genres, description, note, params,
    macros: { growl: 0.5, wobble: 0.5, drive: 0.5, ott: 0.5, width: 0.5, space: 0.5 },
  };
}

const R = WOB_RATES;
const W = WOB;
// Engines: 0 Wavetable, 1 FM, 2 Reese, 3 Neuro, 4 Vowel, 5 Stab, 6 FX, 7 Sub.
// Banks: 0 Analog, 1 Growl, 2 Metal, 3 Digital, 4 Vocal, 5 Harsh. Filters: 0 LP24, 1 LP12, 2 BP, 3 HP, 4 Notch, 5 Off.
// Wobble shapes: 0 sine, 1 tri, 2 saw dn, 3 saw up, 4 square, 5 S&H, 6 smooth rnd, 7 steps, 8 wub.
// Distortion: 0 soft, 1 hard, 2 fold, 3 crush, 4 rectify, 5 tube.
const MONO = { MONO: 1, GLIDE: 0.04 };
const OTT = (d: number): Sh => ({ OTT_DEPTH: d, OTT_TIME: 0.45 });

export const KLASMA_PRESETS: KlasmaPreset[] = [
  // ── Growls ───────────────────────────────────────────────────────────────
  mk('growl-fm-classic', 'FM Growl Classic', 'growl', ['brostep'], 'Two-op FM growl, index wobbling at 1/8 with fold and a tube push.', { ENGINE: 1, WT_BANK: 0, WT_POS: 0, FM_RATIO: 1, FM_INDEX: 0.35, FM_FEEDBACK: 0.3, FOLD: 0.2, CUTOFF: 0.6, RES: 0.35, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.FM | W.CUTOFF, DIST_TYPE: 5, DIST_DRIVE: 0.5, ...OTT(0.6), ...MONO }),
  mk('growl-fm-yoi', 'FM Yoi', 'growl', ['brostep', 'riddim'], 'Ratio-2 FM with a sharp wub shape on index and fold: the vowel-ish “yoi”.', { ENGINE: 1, WT_POS: 0, FM_RATIO: 2, FM_INDEX: 0.25, FM_FEEDBACK: 0.15, FOLD: 0.15, CUTOFF: 0.55, RES: 0.4, WOB_SHAPE: 8, WOB_RATE: R['1/4'], WOB_DEPTH: 0.9, WOB_DEST: W.FM | W.FOLD, DIST_DRIVE: 0.4, ...OTT(0.7), ...MONO }),
  mk('growl-fm-metal', 'Metal Throat', 'growl', ['brostep'], 'Inharmonic 3.5 ratio FM through a comb for clangy metallic growls.', { ENGINE: 1, FM_RATIO: 3.5, FM_INDEX: 0.4, FM_FEEDBACK: 0.2, COMB: 0.4, COMB_RATIO: 2, CUTOFF: 0.7, WOB_RATE: R['1/16'], WOB_DEPTH: 0.6, WOB_DEST: W.FM | W.COMB, DIST_TYPE: 1, DIST_DRIVE: 0.35, ...OTT(0.7), ...MONO }),
  mk('growl-wt-formant', 'Formant Growl', 'growl', ['brostep', 'melodic-dubstep'], 'Window-sync growl table sweeping through its formants on a 1/8 triangle.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.3, CUTOFF: 0.7, RES: 0.3, WOB_SHAPE: 1, WOB_RATE: R['1/8'], WOB_DEPTH: 0.7, WOB_DEST: W.WT_POS | W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('growl-wt-sync', 'Sync Gnash', 'growl', ['brostep'], 'Hard-sync table position chewed by S&H steps — every cycle a new bite.', { ENGINE: 0, WT_BANK: 2, WT_POS: 0.4, CUTOFF: 0.8, WOB_SHAPE: 5, WOB_RATE: R['1/16'], WOB_DEPTH: 0.8, WOB_DEST: W.WT_POS, DIST_TYPE: 1, DIST_DRIVE: 0.45, ...OTT(0.8), ...MONO }),
  mk('growl-harsh-fold', 'Harsh Fold', 'growl', ['brostep', 'trap'], 'Folded saw table with the fold itself wobbling; aggressive and bright.', { ENGINE: 0, WT_BANK: 5, WT_POS: 0.5, CUTOFF: 0.85, WOB_RATE: R['1/8T'], WOB_DEPTH: 0.7, WOB_DEST: W.FOLD | W.WT_POS, DIST_DRIVE: 0.35, ...OTT(0.8), ...MONO }),
  mk('growl-digital-chew', 'Digital Chew', 'growl', ['glitch-hop', 'idm'], 'PWM + bit-step table with a crusher; gritty and computer-ish.', { ENGINE: 0, WT_BANK: 3, WT_POS: 0.6, CUTOFF: 0.65, RES: 0.3, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 0.8, WOB_DEST: W.WT_POS | W.CUTOFF, DIST_TYPE: 3, DIST_DRIVE: 0.45, DIST_MIX: 0.6, steps: [1, 0.1, 0.6, 0.2, 0.9, 0, 0.4, 0.7], ...MONO }),
  mk('growl-hybrid-gnarl', 'Hybrid Gnarl', 'growl', ['trap', 'brostep'], 'FM on a growl table, unison 3 and heavy OTT for festival-size mids.', { ENGINE: 1, WT_BANK: 1, WT_POS: 0.5, FM_RATIO: 1, FM_INDEX: 0.2, UNISON: 3, DETUNE: 0.15, WIDTH: 0.6, CUTOFF: 0.7, WOB_RATE: R['1/8'], WOB_DEPTH: 0.6, WOB_DEST: W.FM | W.WT_POS, DIST_TYPE: 5, DIST_DRIVE: 0.5, ...OTT(0.9), STEREO_MODE: 3, STEREO_AMT: 0.4, ...MONO }),
  mk('growl-roar', 'Low Roar', 'growl', ['brostep'], 'Slow FM roar on 1/2 notes; best held under a drop.', { ENGINE: 1, FM_RATIO: 0.5, FM_INDEX: 0.45, FM_FEEDBACK: 0.4, CUTOFF: 0.5, RES: 0.45, WOB_RATE: R['1/2'], WOB_DEPTH: 0.7, WOB_DEST: W.FM | W.CUTOFF, DIST_TYPE: 5, DIST_DRIVE: 0.55, ...OTT(0.7), ...MONO }),
  mk('growl-gargle', 'Gargle', 'growl', ['riddim', 'brostep'], 'Fast 1/16T formant table motion; sounds like it is talking with its mouth full.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.6, CUTOFF: 0.6, RES: 0.5, WOB_RATE: R['1/16T'], WOB_DEPTH: 0.6, WOB_DEST: W.WT_POS | W.CUTOFF, DIST_DRIVE: 0.4, ...OTT(0.7), ...MONO }),
  mk('growl-snarl-hip', 'Snarl Hop', 'growl', ['glitch-hop'], 'Mid-tempo FM snarl, stepped index and a short decay for bouncy lines.', { ENGINE: 1, FM_RATIO: 2, FM_INDEX: 0.3, AMP_D: 0.25, AMP_S: 0.6, CUTOFF: 0.6, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 0.7, WOB_DEST: W.FM, steps: [0.2, 1, 0.5, 0, 0.8, 0.3, 1, 0.1], DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('growl-chainsaw', 'Chainsaw', 'growl', ['brostep'], 'Hard-clipped sync stack with square gating; brutal.', { ENGINE: 0, WT_BANK: 2, WT_POS: 0.8, UNISON: 2, DETUNE: 0.1, CUTOFF: 0.9, WOB_SHAPE: 4, WOB_RATE: R['1/16'], WOB_DEPTH: 0.5, WOB_DEST: W.AMP, DIST_TYPE: 1, DIST_DRIVE: 0.7, ...OTT(0.9), ...MONO }),
  mk('growl-melodic-soft', 'Soft Growl', 'growl', ['melodic-dubstep'], 'Rounded formant growl that sits under supersaws without fighting them.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.25, CUTOFF: 0.5, RES: 0.2, WOB_SHAPE: 0, WOB_RATE: R['1/4'], WOB_DEPTH: 0.5, WOB_DEST: W.CUTOFF | W.WT_POS, DIST_DRIVE: 0.15, ...OTT(0.4), RV_MIX: 0.08, ...MONO }),
  mk('growl-trap-bark', 'Trap Bark', 'growl', ['trap'], 'Short FM bark with a pitch drop; plays like an instrument, not a wobble.', { ENGINE: 1, FM_RATIO: 1, FM_INDEX: 0.4, PENV_AMT: 12, PENV_TIME: 0.03, AMP_D: 0.3, AMP_S: 0.2, CUTOFF: 0.75, DIST_TYPE: 5, DIST_DRIVE: 0.45, ...OTT(0.6) }),
  mk('growl-idm-shard', 'Shard Growl', 'growl', ['idm'], 'Smooth-random FM index and table position; never repeats the same bite.', { ENGINE: 1, WT_BANK: 3, WT_POS: 0.3, FM_RATIO: 1.5, FM_INDEX: 0.3, CUTOFF: 0.65, WOB_SHAPE: 6, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.FM | W.WT_POS, DIST_TYPE: 3, DIST_DRIVE: 0.3, DIST_MIX: 0.5, ...MONO }),

  // ── Wobbles ──────────────────────────────────────────────────────────────
  mk('wob-classic-18', 'Classic Wobble 1/8', 'wobble', ['brostep'], 'Saw + square layer through a resonant LP24, sine wobble at 1/8.', { ENGINE: 0, WT_POS: 0.8, UNISON: 2, DETUNE: 0.1, CUTOFF: 0.2, RES: 0.55, WOB_RATE: R['1/8'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-triplet', 'Triplet Wobble', 'wobble', ['brostep', 'glitch-hop'], '1/8 triplet wobble with a touch of fold on the peaks.', { ENGINE: 0, WT_POS: 0.7, CUTOFF: 0.2, RES: 0.5, FOLD: 0.1, WOB_RATE: R['1/8T'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF | W.FOLD, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-slow-half', 'Half-note Wob', 'wobble', ['brostep', 'riddim'], 'Slow open-close on half notes; the 70 BPM half-time feel.', { ENGINE: 0, WT_POS: 0.75, CUTOFF: 0.15, RES: 0.5, WOB_RATE: R['1/2'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.35, ...OTT(0.5), ...MONO }),
  mk('wob-sixteenth', 'Machine Wob 1/16', 'wobble', ['brostep'], 'Fast 1/16 wub shape, tight and percussive.', { ENGINE: 0, WT_POS: 0.85, CUTOFF: 0.25, RES: 0.45, WOB_SHAPE: 8, WOB_RATE: R['1/16'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_TYPE: 1, DIST_DRIVE: 0.35, ...OTT(0.6), ...MONO }),
  mk('wob-stepped', 'Stepped Wob', 'wobble', ['brostep', 'riddim'], 'Eight-step sequenced cutoff, slightly slewed — the classic programmed wobble.', { ENGINE: 0, WT_POS: 0.8, CUTOFF: 0.15, RES: 0.5, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, WOB_SMOOTH: 0.25, steps: [1, 0.3, 0.8, 0, 1, 0.6, 0.2, 0.9], DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('wob-saw-down', 'Saw-down Wob', 'wobble', ['brostep'], 'Opens on the beat and closes — every cycle a pluck.', { ENGINE: 0, WT_POS: 0.7, CUTOFF: 0.15, RES: 0.5, WOB_SHAPE: 2, WOB_RATE: R['1/8'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-saw-up', 'Reverse Wob', 'wobble', ['brostep', 'glitch-hop'], 'Saw-up cutoff: sucks in towards each beat.', { ENGINE: 0, WT_POS: 0.7, CUTOFF: 0.15, RES: 0.5, WOB_SHAPE: 3, WOB_RATE: R['1/4'], WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-gated', 'Gated Wob', 'wobble', ['riddim'], 'Square amp gate over a fat saw — chopped rather than swept.', { ENGINE: 0, WT_POS: 0.75, UNISON: 2, DETUNE: 0.12, CUTOFF: 0.5, WOB_SHAPE: 4, WOB_RATE: R['1/16'], WOB_DEPTH: 1, WOB_DEST: W.AMP, DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('wob-bp-yoyo', 'Band-pass Yoyo', 'wobble', ['glitch-hop'], 'Band-pass wobble on a growl table for a hollow, vocal yo-yo.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.4, FILTER_TYPE: 2, CUTOFF: 0.3, RES: 0.6, WOB_RATE: R['1/8'], WOB_DEPTH: 0.9, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.25, ...OTT(0.5), ...MONO }),
  mk('wob-random', 'Random Wob', 'wobble', ['glitch-hop', 'idm'], 'Sample-and-hold cutoff at 1/16: a different shape every step.', { ENGINE: 0, WT_POS: 0.8, CUTOFF: 0.2, RES: 0.45, WOB_SHAPE: 5, WOB_RATE: R['1/16'], WOB_DEPTH: 0.9, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-smooth-rnd', 'Drunk Wob', 'wobble', ['glitch-hop', 'idm'], 'Smooth random wobble that wanders between open and shut.', { ENGINE: 0, WT_POS: 0.75, CUTOFF: 0.2, RES: 0.4, WOB_SHAPE: 6, WOB_RATE: R['1/8'], WOB_DEPTH: 0.9, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.25, ...MONO }),
  mk('wob-pitch', 'Pitch Wob', 'wobble', ['idm', 'glitch-hop'], 'Wobble on pitch (up to an octave) and cutoff — a siren that plays in key.', { ENGINE: 0, WT_POS: 0.7, CUTOFF: 0.4, RES: 0.3, WOB_RATE: R['1/8'], WOB_DEPTH: 0.5, WOB_DEST: W.PITCH | W.CUTOFF, DIST_DRIVE: 0.2, ...MONO }),
  mk('wob-free-lfo', 'Free Wob', 'wobble', ['idm'], 'Unsynced 3.3 Hz wobble that drifts against the beat on purpose.', { ENGINE: 0, WT_POS: 0.8, CUTOFF: 0.2, RES: 0.5, WOB_SYNC: 0, WOB_RATE: 3.3, WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.25, ...MONO }),
  mk('wob-songlock', 'Bar-locked Wob', 'wobble', ['brostep'], 'Wobble locked to the song clock, so every note lands in the same phase.', { ENGINE: 0, WT_POS: 0.8, CUTOFF: 0.15, RES: 0.5, WOB_RATE: R['1/8'], WOB_RETRIG: 0, WOB_DEPTH: 1, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-melodic', 'Melodic Wob', 'wobble', ['melodic-dubstep'], 'Gentle 1/4 wobble under a unison saw, wide and clean.', { ENGINE: 0, WT_POS: 0.66, UNISON: 4, DETUNE: 0.25, WIDTH: 0.8, CUTOFF: 0.35, RES: 0.3, WOB_RATE: R['1/4'], WOB_DEPTH: 0.6, WOB_DEST: W.CUTOFF, ...OTT(0.3), RV_MIX: 0.12 }),
  mk('wob-jungle-dub', 'Dub Wob', 'wobble', ['jungle'], 'Deep sine-ish wob for jungle dub sections, half notes, no grit.', { ENGINE: 0, WT_POS: 0.2, SUB: 0.6, CUTOFF: 0.25, RES: 0.3, WOB_RATE: R['1/2'], WOB_DEPTH: 0.8, WOB_DEST: W.CUTOFF, ...MONO }),
  mk('wob-breaks', 'Breaks Wob', 'wobble', ['breakbeat'], 'Acid-flavoured resonant wob with filter envelope snap.', { ENGINE: 0, WT_POS: 0.9, CUTOFF: 0.25, RES: 0.7, FENV_AMT: 0.3, FENV_D: 0.15, WOB_RATE: R['1/16'], WOB_DEPTH: 0.5, WOB_DEST: W.CUTOFF, DIST_TYPE: 5, DIST_DRIVE: 0.35, ...MONO }),
  mk('wob-trap', 'Trap Wob', 'wobble', ['trap'], '1/8T wobble on a folded 808-ish body.', { ENGINE: 0, WT_BANK: 5, WT_POS: 0.2, SUB: 0.6, CUTOFF: 0.3, RES: 0.35, WOB_RATE: R['1/8T'], WOB_DEPTH: 0.8, WOB_DEST: W.CUTOFF | W.FOLD, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('wob-fm-index', 'Index Wob', 'wobble', ['brostep'], 'The wobble moves FM index, not a filter — the spectrum itself pulses.', { ENGINE: 1, FM_RATIO: 1, FM_INDEX: 0.1, CUTOFF: 0.8, WOB_RATE: R['1/8'], WOB_DEPTH: 1, WOB_DEST: W.FM, DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),

  // ── Reese ────────────────────────────────────────────────────────────────
  mk('reese-classic', 'Classic Reese', 'reese', ['jungle', 'liquid'], 'Two detuned saws beating slowly, phaser drift, LP to keep it round.', { ENGINE: 2, WT_POS: 0.66, UNISON: 2, DETUNE: 0.3, WIDTH: 0.6, CUTOFF: 0.45, RES: 0.2, PHASER: 0.3, DRIFT: 0.3, SUB: 0.5, ...MONO }),
  mk('reese-wide', 'Wide Reese', 'reese', ['liquid', 'neuro-dnb'], 'Four-voice reese with dimension width; bass stays mono below 120 Hz.', { ENGINE: 2, WT_POS: 0.66, UNISON: 4, DETUNE: 0.35, WIDTH: 1, CUTOFF: 0.5, PHASER: 0.4, DRIFT: 0.4, SUB: 0.5, STEREO_MODE: 3, STEREO_AMT: 0.6, ...MONO }),
  mk('reese-dark', 'Dark Reese', 'reese', ['neuro-dnb'], 'Closed-down LP24 reese with drive: menace, no top.', { ENGINE: 2, WT_POS: 0.7, UNISON: 3, DETUNE: 0.4, CUTOFF: 0.3, RES: 0.3, FILTER_DRIVE: 0.6, PHASER: 0.5, DRIFT: 0.5, SUB: 0.5, DIST_TYPE: 5, DIST_DRIVE: 0.3, ...MONO }),
  mk('reese-hoover', 'Hoover Reese', 'reese', ['jungle', 'breakbeat'], 'PWM-ish digital table stacked wide with a pitch dip on attack.', { ENGINE: 2, WT_BANK: 3, WT_POS: 0.2, UNISON: 5, DETUNE: 0.5, WIDTH: 0.9, PENV_AMT: -5, PENV_TIME: 0.08, CUTOFF: 0.6, PHASER: 0.3, ...OTT(0.3), ...MONO }),
  mk('reese-liquid', 'Liquid Reese', 'reese', ['liquid'], 'Smooth, slow-beating reese for rollers; low distortion, a little space.', { ENGINE: 2, WT_POS: 0.6, UNISON: 2, DETUNE: 0.22, CUTOFF: 0.4, RES: 0.15, PHASER: 0.25, DRIFT: 0.3, SUB: 0.6, RV_MIX: 0.06, ...MONO }),
  mk('reese-neuro-tear', 'Tearing Reese', 'reese', ['neuro-dnb'], 'Reese through fold and OTT; the phaser tears across the stereo field.', { ENGINE: 2, WT_POS: 0.7, UNISON: 3, DETUNE: 0.45, WIDTH: 0.8, FOLD: 0.2, CUTOFF: 0.6, PHASER: 0.8, DRIFT: 0.5, DIST_DRIVE: 0.35, ...OTT(0.8), ...MONO }),
  mk('reese-jump', 'Jump-up Reese', 'reese', ['jump-up'], 'Bouncy filtered reese with an LFO on cutoff at 1/8.', { ENGINE: 2, WT_POS: 0.7, UNISON: 2, DETUNE: 0.3, CUTOFF: 0.3, RES: 0.4, WOB_RATE: R['1/8'], WOB_DEPTH: 0.6, WOB_DEST: W.CUTOFF, PHASER: 0.3, DIST_DRIVE: 0.3, ...OTT(0.5), ...MONO }),
  mk('reese-growl-hybrid', 'Reese Growl', 'reese', ['neuro-dnb', 'brostep'], 'Reese stack with FM bite on the growl table.', { ENGINE: 2, WT_BANK: 1, WT_POS: 0.4, UNISON: 3, DETUNE: 0.35, FM_INDEX: 0.15, FM_RATIO: 1, CUTOFF: 0.55, PHASER: 0.4, DIST_DRIVE: 0.4, ...OTT(0.7), ...MONO }),
  mk('reese-metal', 'Metal Reese', 'reese', ['neuro-dnb'], 'Hard-sync reese, cold and ringing.', { ENGINE: 2, WT_BANK: 2, WT_POS: 0.5, UNISON: 3, DETUNE: 0.35, CUTOFF: 0.55, PHASER: 0.5, DRIFT: 0.4, DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('reese-sub-heavy', 'Sub Reese', 'reese', ['liquid', 'jungle'], 'Reese mostly for low-mid movement with a strong sine sub under it.', { ENGINE: 2, WT_POS: 0.66, UNISON: 2, DETUNE: 0.28, CUTOFF: 0.3, SUB: 0.9, PHASER: 0.2, ...MONO }),
  mk('reese-glide', 'Gliding Reese', 'reese', ['neuro-dnb', 'jump-up'], 'Long portamento reese for slide-heavy lines.', { ENGINE: 2, WT_POS: 0.7, UNISON: 3, DETUNE: 0.35, CUTOFF: 0.45, PHASER: 0.4, DRIFT: 0.3, MONO: 1, GLIDE: 0.18, DIST_DRIVE: 0.2, ...OTT(0.4) }),
  mk('reese-breaks', 'Breaks Reese', 'reese', ['breakbeat'], 'Mid-forward reese with tube grit for breaks bass lines.', { ENGINE: 2, WT_POS: 0.75, UNISON: 2, DETUNE: 0.3, CUTOFF: 0.55, RES: 0.3, DIST_TYPE: 5, DIST_DRIVE: 0.35, PHASER: 0.3, ...MONO }),

  // ── Neuro ────────────────────────────────────────────────────────────────
  mk('neuro-comb-snarl', 'Comb Snarl', 'neuro', ['neuro-dnb'], 'FM into a tuned comb with the comb pitch wobbling — a moving metallic snarl.', { ENGINE: 3, FM_RATIO: 1, FM_INDEX: 0.25, COMB: 0.5, COMB_RATIO: 2, CUTOFF: 0.7, WOB_RATE: R['1/16'], WOB_DEPTH: 0.7, WOB_DEST: W.COMB | W.FM, DIST_DRIVE: 0.4, ...OTT(0.8), ...MONO }),
  mk('neuro-tech', 'Tech Neuro', 'neuro', ['neuro-dnb'], 'Stepped comb + fold sequence; machinery with a pulse.', { ENGINE: 3, FM_RATIO: 2, FM_INDEX: 0.2, FOLD: 0.2, COMB: 0.6, COMB_RATIO: 1.5, CUTOFF: 0.65, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 0.8, WOB_DEST: W.COMB | W.FOLD, steps: [0, 1, 0.3, 0.8, 0.1, 0.6, 1, 0.2], DIST_DRIVE: 0.4, ...OTT(0.8), ...MONO }),
  mk('neuro-hollow', 'Hollow Neuro', 'neuro', ['neuro-dnb', 'idm'], 'Notch filter and comb leave a hollow, phasey core.', { ENGINE: 3, FM_INDEX: 0.2, COMB: 0.45, COMB_RATIO: 3, FILTER_TYPE: 4, CUTOFF: 0.55, RES: 0.5, WOB_RATE: R['1/8'], WOB_DEPTH: 0.6, WOB_DEST: W.CUTOFF | W.COMB, DIST_DRIVE: 0.3, ...OTT(0.7), ...MONO }),
  mk('neuro-screw', 'Screwface', 'neuro', ['neuro-dnb'], 'Rectified FM with comb resonance; nasty, forward and loud.', { ENGINE: 3, FM_RATIO: 1, FM_INDEX: 0.35, FM_FEEDBACK: 0.3, COMB: 0.5, CUTOFF: 0.75, DIST_TYPE: 4, DIST_DRIVE: 0.4, DIST_MIX: 0.6, WOB_RATE: R['1/16T'], WOB_DEPTH: 0.5, WOB_DEST: W.FM, ...OTT(0.9), ...MONO }),
  mk('neuro-liquid-metal', 'Liquid Metal', 'neuro', ['neuro-dnb'], 'Smooth-random comb sweeps over a reese base; flowing chrome.', { ENGINE: 3, WT_BANK: 2, WT_POS: 0.3, UNISON: 2, DETUNE: 0.2, COMB: 0.5, COMB_RATIO: 2, CUTOFF: 0.6, WOB_SHAPE: 6, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.COMB, DIST_DRIVE: 0.3, ...OTT(0.7), ...MONO }),
  mk('neuro-bitgrind', 'Bitgrind', 'neuro', ['neuro-dnb', 'idm'], 'Comb into a crusher; dirty digital neuro.', { ENGINE: 3, WT_BANK: 3, WT_POS: 0.5, FM_INDEX: 0.2, COMB: 0.4, CUTOFF: 0.7, DIST_TYPE: 3, DIST_DRIVE: 0.5, DIST_MIX: 0.7, WOB_RATE: R['1/16'], WOB_DEPTH: 0.5, WOB_DEST: W.COMB, ...OTT(0.7), ...MONO }),
  mk('neuro-foghorn', 'Foghorn', 'neuro', ['neuro-dnb', 'brostep'], 'Low-ratio comb and a slow half-note sweep; enormous and slow.', { ENGINE: 3, FM_RATIO: 0.5, FM_INDEX: 0.3, COMB: 0.6, COMB_RATIO: 1, CUTOFF: 0.45, RES: 0.4, WOB_RATE: R['1/2'], WOB_DEPTH: 0.8, WOB_DEST: W.CUTOFF | W.COMB, DIST_TYPE: 5, DIST_DRIVE: 0.5, ...OTT(0.8), ...MONO }),
  mk('neuro-ripper', 'Ripper', 'neuro', ['neuro-dnb'], 'Sync table + comb + hard clip; tears through any mix.', { ENGINE: 3, WT_BANK: 2, WT_POS: 0.7, COMB: 0.55, COMB_RATIO: 2.5, CUTOFF: 0.8, DIST_TYPE: 1, DIST_DRIVE: 0.55, WOB_SHAPE: 5, WOB_RATE: R['1/16'], WOB_DEPTH: 0.6, WOB_DEST: W.WT_POS | W.COMB, ...OTT(0.9), ...MONO }),
  mk('neuro-glitch-hop', 'Neuro Hop', 'neuro', ['glitch-hop'], 'Comb neuro tuned for 100–110 BPM, with a stepped rhythm.', { ENGINE: 3, FM_INDEX: 0.2, COMB: 0.45, CUTOFF: 0.6, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 0.7, WOB_DEST: W.COMB | W.CUTOFF, steps: [1, 0, 0.6, 0, 1, 0.3, 0, 0.8], DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('neuro-chord-stab', 'Neuro Stab', 'neuro', ['neuro-dnb'], 'One-shot comb stab with a fast filter envelope.', { ENGINE: 3, FM_INDEX: 0.25, COMB: 0.5, AMP_D: 0.2, AMP_S: 0, AMP_R: 0.1, CUTOFF: 0.4, FENV_AMT: 0.5, FENV_D: 0.12, DIST_DRIVE: 0.35, ...OTT(0.7) }, 48),

  // ── Vowel / talking ──────────────────────────────────────────────────────
  mk('vowel-yoi', 'Talking Yoi', 'vowel', ['brostep', 'riddim'], 'Formant bank sweeping A→O on a wub shape: the talking “yoi”.', { ENGINE: 4, WT_POS: 0.8, VOWEL: 0.1, CUTOFF: 0.85, WOB_SHAPE: 8, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.VOWEL, DIST_DRIVE: 0.3, ...OTT(0.7), ...MONO }),
  mk('vowel-aeiou', 'Vowel Run', 'vowel', ['brostep'], 'Saw-up through every vowel each beat.', { ENGINE: 4, WT_POS: 0.8, VOWEL: 0, CUTOFF: 0.9, WOB_SHAPE: 3, WOB_RATE: R['1/4'], WOB_DEPTH: 1, WOB_DEST: W.VOWEL, DIST_DRIVE: 0.25, ...OTT(0.6), ...MONO }),
  mk('vowel-wow', 'Wow Bass', 'vowel', ['glitch-hop', 'brostep'], 'Slow U→A sweep: “wow”, tuned to sit at 70–110 BPM.', { ENGINE: 4, WT_POS: 0.75, VOWEL: 1, CUTOFF: 0.85, WOB_SHAPE: 2, WOB_RATE: R['1/2'], WOB_DEPTH: 1, WOB_DEST: W.VOWEL, DIST_DRIVE: 0.25, ...OTT(0.6), ...MONO }),
  mk('vowel-chatter', 'Chatter', 'vowel', ['riddim', 'glitch-hop'], 'S&H vowel jumps at 1/16 — a bass that babbles.', { ENGINE: 4, WT_POS: 0.85, CUTOFF: 0.9, WOB_SHAPE: 5, WOB_RATE: R['1/16'], WOB_DEPTH: 1, WOB_DEST: W.VOWEL, DIST_DRIVE: 0.3, ...OTT(0.7), ...MONO }),
  mk('vowel-growl-tbl', 'Vocal Table Growl', 'vowel', ['brostep', 'melodic-dubstep'], 'Vocal formant table position plus formant filter; very mouth-like.', { ENGINE: 4, WT_BANK: 4, WT_POS: 0.2, VOWEL: 0.3, CUTOFF: 0.9, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.VOWEL | W.WT_POS, DIST_DRIVE: 0.3, ...OTT(0.6), ...MONO }),
  mk('vowel-riddim-ah', 'Riddim Ah', 'vowel', ['riddim'], 'Stepped “ah-oh” riddim pattern with gated amp.', { ENGINE: 4, WT_POS: 0.9, CUTOFF: 0.9, WOB_SHAPE: 7, WOB_RATE: R['1/4'], WOB_DEPTH: 1, WOB_DEST: W.VOWEL, steps: [0, 0.75, 0, 0.75, 0.25, 1, 0.25, 0.5], DIST_TYPE: 1, DIST_DRIVE: 0.4, ...OTT(0.8), ...MONO }),
  mk('vowel-fm-mouth', 'FM Mouth', 'vowel', ['brostep'], 'FM into the formant bank; the index and vowel move together.', { ENGINE: 4, FM_RATIO: 1, FM_INDEX: 0.25, VOWEL: 0.2, CUTOFF: 0.9, WOB_RATE: R['1/8T'], WOB_DEPTH: 0.8, WOB_DEST: W.VOWEL | W.FM, DIST_DRIVE: 0.35, ...OTT(0.7), ...MONO }),
  mk('vowel-melodic', 'Singing Bass', 'vowel', ['melodic-dubstep'], 'Slow vowel morph with unison and space — a bass that sings the chords.', { ENGINE: 4, WT_POS: 0.7, UNISON: 3, DETUNE: 0.2, WIDTH: 0.6, VOWEL: 0.3, CUTOFF: 0.8, WOB_RATE: R['1/1'], WOB_DEPTH: 0.6, WOB_DEST: W.VOWEL, RV_MIX: 0.12, ...OTT(0.3) }),
  mk('vowel-idm-whisper', 'Whisper Formant', 'vowel', ['idm'], 'Noise-rich formant pad-bass with smooth random vowels.', { ENGINE: 4, WT_POS: 0.6, NOISE: 0.4, CUTOFF: 0.9, WOB_SHAPE: 6, WOB_RATE: R['1/4'], WOB_DEPTH: 0.8, WOB_DEST: W.VOWEL, RV_MIX: 0.2 }, 48),
  mk('vowel-trap-oi', 'Trap Oi', 'vowel', ['trap'], 'Short O→I vowel flick on each note, with a sub underneath.', { ENGINE: 4, WT_POS: 0.8, VOWEL: 0.75, SUB: 0.6, CUTOFF: 0.9, AMP_D: 0.35, AMP_S: 0.4, WOB_SHAPE: 2, WOB_RATE: R['1/4'], WOB_DEPTH: 0.5, WOB_DEST: W.VOWEL, DIST_DRIVE: 0.3, ...OTT(0.5) }),

  // ── Stabs ────────────────────────────────────────────────────────────────
  mk('stab-minor-saw', 'Minor Saw Stab', 'stab', ['melodic-dubstep', 'liquid'], 'Minor-triad supersaw stab, short and wide.', { ENGINE: 5, WT_POS: 0.66, CHORD: 3, UNISON: 4, DETUNE: 0.3, WIDTH: 0.9, AMP_D: 0.25, AMP_S: 0, AMP_R: 0.2, CUTOFF: 0.75, ...OTT(0.4), RV_MIX: 0.15, BASS_MONO: 0 }, 60),
  mk('stab-min7-pluck', 'Minor 7 Pluck', 'stab', ['liquid', 'melodic-dubstep'], 'Soft minor-7 chord pluck with a filter envelope — liquid DnB keys.', { ENGINE: 5, WT_POS: 0.5, CHORD: 5, UNISON: 2, DETUNE: 0.15, AMP_D: 0.4, AMP_S: 0, AMP_R: 0.3, CUTOFF: 0.35, FENV_AMT: 0.4, FENV_D: 0.2, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('stab-rave-hoover', 'Rave Stab', 'stab', ['jungle', 'breakbeat'], 'Classic rave minor stab with a pitch dip and a short room.', { ENGINE: 5, WT_BANK: 3, WT_POS: 0.25, CHORD: 3, UNISON: 4, DETUNE: 0.4, PENV_AMT: -3, PENV_TIME: 0.06, AMP_D: 0.3, AMP_S: 0.1, CUTOFF: 0.8, RV_MIX: 0.18, BASS_MONO: 0 }, 60),
  mk('stab-organ', 'Organ Stab', 'stab', ['breakbeat', 'jungle'], 'Octave stack on a soft square: house-organ stab.', { ENGINE: 5, WT_POS: 0.95, CHORD: 1, UNISON: 1, AMP_D: 0.3, AMP_S: 0.2, CUTOFF: 0.6, RV_MIX: 0.1, BASS_MONO: 0 }, 60),
  mk('stab-fifth-brass', 'Fifth Brass Stab', 'stab', ['brostep', 'trap'], 'Power-fifth stab with tube drive; hybrid-trap hits.', { ENGINE: 5, WT_POS: 0.7, CHORD: 2, UNISON: 3, DETUNE: 0.2, AMP_D: 0.35, AMP_S: 0.1, CUTOFF: 0.55, FENV_AMT: 0.3, FENV_D: 0.15, DIST_TYPE: 5, DIST_DRIVE: 0.35, ...OTT(0.6), BASS_MONO: 0 }, 48),
  mk('stab-sus-chord', 'Sus Chord', 'stab', ['melodic-dubstep'], 'Sustaining sus4 supersaw chord with side-chain-friendly envelope.', { ENGINE: 5, WT_POS: 0.66, CHORD: 6, UNISON: 4, DETUNE: 0.3, WIDTH: 1, AMP_A: 0.01, AMP_S: 0.8, AMP_R: 0.4, CUTOFF: 0.7, RV_MIX: 0.2, ...OTT(0.3), BASS_MONO: 0 }, 60),
  mk('stab-min9-pad', 'Minor 9 Swell', 'stab', ['liquid', 'idm'], 'Slow-attack minor-9 stack; lush liquid pads from one key.', { ENGINE: 5, WT_POS: 0.4, CHORD: 7, UNISON: 3, DETUNE: 0.25, WIDTH: 0.9, AMP_A: 0.3, AMP_S: 0.9, AMP_R: 1.2, CUTOFF: 0.5, WOB_SYNC: 0, WOB_RATE: 0.2, WOB_DEPTH: 0.2, WOB_DEST: W.CUTOFF, RV_MIX: 0.3, BASS_MONO: 0 }, 60),
  mk('stab-glitch-blip', 'Glitch Blip', 'stab', ['glitch-hop', 'idm'], 'Digital-table chord blip, crushed, very short.', { ENGINE: 5, WT_BANK: 3, WT_POS: 0.7, CHORD: 4, AMP_D: 0.08, AMP_S: 0, AMP_R: 0.05, CUTOFF: 0.8, DIST_TYPE: 3, DIST_DRIVE: 0.4, DIST_MIX: 0.6, BASS_MONO: 0 }, 72),
  mk('stab-growl-chord', 'Growl Chord', 'stab', ['brostep'], 'Minor chord on the growl table with FM; a stab that growls.', { ENGINE: 5, WT_BANK: 1, WT_POS: 0.5, CHORD: 3, UNISON: 2, FM_INDEX: 0.15, AMP_D: 0.3, AMP_S: 0.2, CUTOFF: 0.7, DIST_DRIVE: 0.35, ...OTT(0.7), BASS_MONO: 0 }, 48),
  mk('stab-trap-bell', 'Dark Bell Stab', 'stab', ['trap'], 'FM bell chord with a long tail: trap melody bells.', { ENGINE: 5, WT_POS: 0, FM_RATIO: 3.5, FM_INDEX: 0.25, CHORD: 3, AMP_D: 1.2, AMP_S: 0, AMP_R: 1, CUTOFF: 0.85, RV_MIX: 0.2, BASS_MONO: 0 }, 72),
  mk('stab-dnb-skank', 'Skank Stab', 'stab', ['jump-up', 'jungle'], 'Offbeat reggae-style skank chord, tight and dry.', { ENGINE: 5, WT_POS: 0.85, CHORD: 3, UNISON: 2, DETUNE: 0.1, AMP_D: 0.1, AMP_S: 0, AMP_R: 0.06, FILTER_TYPE: 2, CUTOFF: 0.65, RES: 0.3, BASS_MONO: 0 }, 60),
  mk('stab-vowel-choir', 'Choir Stab', 'stab', ['melodic-dubstep', 'jungle'], 'Vocal-table minor chord stab — a cheap-and-cheerful choir hit.', { ENGINE: 5, WT_BANK: 4, WT_POS: 0.15, CHORD: 3, UNISON: 3, DETUNE: 0.2, AMP_D: 0.5, AMP_S: 0.2, CUTOFF: 0.9, RV_MIX: 0.25, BASS_MONO: 0 }, 60),

  // ── Leads & screeches ────────────────────────────────────────────────────
  mk('lead-screech', 'Screech', 'lead', ['brostep'], 'High FM screech with a pitch wobble; cuts through anything.', { ENGINE: 1, FM_RATIO: 3, FM_INDEX: 0.5, FM_FEEDBACK: 0.4, CUTOFF: 0.95, WOB_RATE: R['1/16'], WOB_DEPTH: 0.3, WOB_DEST: W.PITCH | W.FM, DIST_TYPE: 1, DIST_DRIVE: 0.4, ...OTT(0.7), ...MONO, BASS_MONO: 0 }, 72),
  mk('lead-supersaw', 'Supersaw Lead', 'lead', ['melodic-dubstep', 'trap'], 'Seven-voice supersaw with dimension width and a plate.', { ENGINE: 0, WT_POS: 0.66, UNISON: 7, DETUNE: 0.35, WIDTH: 1, CUTOFF: 0.8, STEREO_MODE: 3, STEREO_AMT: 0.4, RV_MIX: 0.2, ...OTT(0.4), BASS_MONO: 0 }, 72),
  mk('lead-saw-mono', 'Mono Saw Lead', 'lead', ['breakbeat', 'jungle'], 'Gliding mono saw with resonance; acid-adjacent.', { ENGINE: 0, WT_POS: 0.7, CUTOFF: 0.5, RES: 0.55, FENV_AMT: 0.3, FENV_D: 0.2, MONO: 1, GLIDE: 0.06, DIST_TYPE: 5, DIST_DRIVE: 0.3, BASS_MONO: 0 }, 60),
  mk('lead-sine-whistle', 'Whistle Lead', 'lead', ['trap', 'liquid'], 'Pure sine lead with vibrato-ish pitch wobble and a glide.', { ENGINE: 0, WT_POS: 0, SUB: 0, CUTOFF: 1, WOB_SYNC: 0, WOB_RATE: 5.5, WOB_DEPTH: 0.04, WOB_DEST: W.PITCH, MONO: 1, GLIDE: 0.08, RV_MIX: 0.2, BASS_MONO: 0 }, 76),
  mk('lead-sync-scream', 'Sync Scream', 'lead', ['brostep', 'breakbeat'], 'Hard-sync sweep on the filter envelope with drive.', { ENGINE: 0, WT_BANK: 2, WT_POS: 0.2, CUTOFF: 0.85, FENV_AMT: 0, WOB_SHAPE: 2, WOB_RATE: R['1/4'], WOB_DEPTH: 0.8, WOB_DEST: W.WT_POS, DIST_DRIVE: 0.4, ...OTT(0.6), MONO: 1, GLIDE: 0.03, BASS_MONO: 0 }, 72),
  mk('lead-chip', 'Chip Lead', 'lead', ['idm', 'glitch-hop'], 'Square PWM chip lead with bit grit and fast vibrato.', { ENGINE: 0, WT_BANK: 3, WT_POS: 0.5, CUTOFF: 1, WOB_SYNC: 0, WOB_RATE: 7, WOB_DEPTH: 0.03, WOB_DEST: W.PITCH, DIST_TYPE: 3, DIST_DRIVE: 0.3, DIST_MIX: 0.5, BASS_MONO: 0 }, 72),
  mk('lead-glitch-arp', 'Arp Glass', 'lead', ['idm'], 'Bright FM pluck for arpeggios, short with a dotted echo feel.', { ENGINE: 1, FM_RATIO: 2, FM_INDEX: 0.3, AMP_D: 0.18, AMP_S: 0, AMP_R: 0.15, CUTOFF: 0.9, RV_MIX: 0.25, BASS_MONO: 0 }, 72),
  mk('lead-neuro-shriek', 'Shriek', 'lead', ['neuro-dnb'], 'High comb lead with a fast stepped comb pitch.', { ENGINE: 3, FM_INDEX: 0.25, COMB: 0.6, COMB_RATIO: 2, CUTOFF: 0.9, WOB_SHAPE: 5, WOB_RATE: R['1/16'], WOB_DEPTH: 0.6, WOB_DEST: W.COMB, DIST_DRIVE: 0.4, ...OTT(0.7), ...MONO, BASS_MONO: 0 }, 72),
  mk('lead-vowel-sing', 'Formant Lead', 'lead', ['melodic-dubstep'], 'Vowel-bank lead that opens on every note.', { ENGINE: 4, WT_POS: 0.75, VOWEL: 0.9, CUTOFF: 0.95, WOB_SHAPE: 2, WOB_RATE: R['1/2'], WOB_DEPTH: 0.9, WOB_DEST: W.VOWEL, RV_MIX: 0.2, MONO: 1, GLIDE: 0.05, BASS_MONO: 0 }, 67),
  mk('lead-trap-flute', 'Breathy Lead', 'lead', ['trap'], 'Triangle with noise breath and slow attack — dark-trap flute lead.', { ENGINE: 0, WT_POS: 0.33, NOISE: 0.15, AMP_A: 0.06, CUTOFF: 0.65, RV_MIX: 0.25, MONO: 1, GLIDE: 0.05, BASS_MONO: 0 }, 76),

  // ── Subs & 808s ──────────────────────────────────────────────────────────
  mk('sub-pure', 'Pure Sub', 'sub', ['brostep', 'riddim', 'liquid', 'neuro-dnb', 'jump-up', 'jungle'], 'Clean sine sub, mono, no frills.', { ENGINE: 7, CUTOFF: 1, FILTER_TYPE: 5, ...MONO }, 33),
  mk('sub-warm', 'Warm Sub', 'sub', ['liquid', 'jungle'], 'Sine sub with a little tube harmonics so small speakers hear it.', { ENGINE: 7, FILTER_TYPE: 5, DIST_TYPE: 5, DIST_DRIVE: 0.2, ...MONO }, 33),
  mk('sub-808-long', '808 Long', 'sub', ['trap'], 'Long 808 with a +12 st pitch drop and soft clip.', { ENGINE: 7, PENV_AMT: 12, PENV_TIME: 0.04, AMP_D: 2.5, AMP_S: 0, AMP_R: 0.3, FILTER_TYPE: 5, DIST_DRIVE: 0.3, MONO: 1, GLIDE: 0.06 }, 33),
  mk('sub-808-punch', '808 Punch', 'sub', ['trap', 'breakbeat'], 'Short punchy 808 with a hard pitch drop and drive.', { ENGINE: 7, PENV_AMT: 24, PENV_TIME: 0.02, AMP_D: 0.6, AMP_S: 0, AMP_R: 0.1, FILTER_TYPE: 5, DIST_TYPE: 1, DIST_DRIVE: 0.35 }, 33),
  mk('sub-808-distorted', '808 Distorted', 'sub', ['trap'], 'Folded and clipped 808 that reads as a lead on phones.', { ENGINE: 7, PENV_AMT: 12, PENV_TIME: 0.03, AMP_D: 1.8, AMP_S: 0, FILTER_TYPE: 5, DIST_TYPE: 2, DIST_DRIVE: 0.45, ...OTT(0.4), MONO: 1, GLIDE: 0.08 }, 33),
  mk('sub-808-slide', '808 Slide', 'sub', ['trap'], '808 with long legato glide for slides.', { ENGINE: 7, PENV_AMT: 7, PENV_TIME: 0.03, AMP_S: 0.8, FILTER_TYPE: 5, DIST_DRIVE: 0.25, MONO: 1, GLIDE: 0.2 }, 33),
  mk('sub-dnb-tuned', 'Tuned Kick Sub', 'sub', ['jump-up', 'neuro-dnb'], 'Short sine with a pitch flick for kick-tuned DnB subs.', { ENGINE: 7, PENV_AMT: 18, PENV_TIME: 0.015, AMP_D: 0.35, AMP_S: 0.5, FILTER_TYPE: 5, ...MONO }, 33),
  mk('sub-wobble', 'Wobbling Sub', 'sub', ['riddim', 'brostep'], 'Sub with an amplitude wobble that follows the mid-bass.', { ENGINE: 7, FILTER_TYPE: 5, WOB_RATE: R['1/8'], WOB_SHAPE: 8, WOB_DEPTH: 0.5, WOB_DEST: W.AMP, ...MONO }, 33),
  mk('sub-jungle-boom', 'Jungle Boom', 'sub', ['jungle'], 'Sine with a slow downward pitch bend on every hit — roots-style boom.', { ENGINE: 7, PENV_AMT: 3, PENV_TIME: 0.3, AMP_D: 1.5, AMP_S: 0.3, FILTER_TYPE: 5, DIST_TYPE: 5, DIST_DRIVE: 0.15 }, 33),
  mk('sub-triangle', 'Triangle Sub', 'sub', ['breakbeat', 'glitch-hop'], 'Triangle-shaped sub for a little more mid presence.', { ENGINE: 0, WT_POS: 0.33, SUB: 0.6, CUTOFF: 0.5, ...MONO }, 33),

  // ── Ear candy ────────────────────────────────────────────────────────────
  mk('fx-riser-8', 'Riser 8 Bars', 'fx', ['brostep', 'neuro-dnb', 'trap'], 'Noise + saw riser climbing for 8 bars at 140 (13.7 s); hold the note.', { ENGINE: 6, FX_MODE: 0, FX_TIME: 13.7, AMP_S: 1, AMP_R: 0.4, CUTOFF: 1, FILTER_TYPE: 5, ...OTT(0.5), STEREO_MODE: 3, STEREO_AMT: 0.6, RV_MIX: 0.25, BASS_MONO: 0 }, 60),
  mk('fx-riser-4', 'Riser 4 Bars', 'fx', ['brostep', 'riddim', 'jump-up'], 'Four-bar riser (6.9 s at 140).', { ENGINE: 6, FX_MODE: 0, FX_TIME: 6.9, AMP_R: 0.3, FILTER_TYPE: 5, ...OTT(0.5), STEREO_MODE: 3, STEREO_AMT: 0.6, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('fx-riser-2-dnb', 'Riser 2 Bars DnB', 'fx', ['liquid', 'neuro-dnb', 'jump-up', 'jungle'], 'Two bars at 174 (2.76 s).', { ENGINE: 6, FX_MODE: 0, FX_TIME: 2.76, AMP_R: 0.2, FILTER_TYPE: 5, STEREO_MODE: 2, STEREO_AMT: 0.6, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('fx-downlifter', 'Downlifter', 'fx', ['brostep', 'neuro-dnb', 'trap'], 'Falling noise and tone, 2 s.', { ENGINE: 6, FX_MODE: 1, FX_TIME: 2, FILTER_TYPE: 5, STEREO_MODE: 3, STEREO_AMT: 0.6, RV_MIX: 0.3, BASS_MONO: 0 }, 60),
  mk('fx-downlifter-long', 'Long Downlifter', 'fx', ['melodic-dubstep', 'liquid'], 'Six-second fall into a breakdown.', { ENGINE: 6, FX_MODE: 1, FX_TIME: 6, FILTER_TYPE: 5, RV_MIX: 0.35, BASS_MONO: 0 }, 60),
  mk('fx-impact', 'Sub Impact', 'fx', ['brostep', 'trap', 'neuro-dnb'], 'Boom: pitch-dropping sub, noise burst and click.', { ENGINE: 6, FX_MODE: 2, FX_TIME: 1.5, FILTER_TYPE: 5, RV_MIX: 0.25, ...OTT(0.4) }, 33),
  mk('fx-impact-short', 'Short Impact', 'fx', ['breakbeat', 'glitch-hop'], 'Tight 400 ms hit for fills.', { ENGINE: 6, FX_MODE: 2, FX_TIME: 0.4, FILTER_TYPE: 5, RV_MIX: 0.15 }, 36),
  mk('fx-sweep-up-down', 'Noise Sweep', 'fx', ['idm', 'breakbeat', 'liquid'], 'Resonant noise sweeping up and back down, 4 s.', { ENGINE: 6, FX_MODE: 3, FX_TIME: 4, FILTER_TYPE: 5, STEREO_MODE: 3, STEREO_AMT: 0.8, RV_MIX: 0.3, BASS_MONO: 0 }, 60),
  mk('fx-sweep-fast', 'Whoosh', 'fx', ['trap', 'brostep'], 'One-second whoosh for transitions.', { ENGINE: 6, FX_MODE: 3, FX_TIME: 1, FILTER_TYPE: 5, STEREO_MODE: 2, STEREO_AMT: 0.8, BASS_MONO: 0 }, 60),
  mk('fx-laser', 'Laser', 'fx', ['brostep', 'glitch-hop'], 'Pitch-diving FM zap.', { ENGINE: 6, FX_MODE: 4, FX_TIME: 0.5, FILTER_TYPE: 5, RV_MIX: 0.2, BASS_MONO: 0 }, 72),
  mk('fx-laser-long', 'Laser Long', 'fx', ['idm', 'jump-up'], 'Slower laser that falls further.', { ENGINE: 6, FX_MODE: 4, FX_TIME: 1.6, FILTER_TYPE: 5, RV_MIX: 0.25, BASS_MONO: 0 }, 72),
  mk('fx-reverse-swell', 'Reverse Swell', 'fx', ['melodic-dubstep', 'liquid', 'trap'], 'Reverse-cymbal style swell that cuts dead on the downbeat (2 s).', { ENGINE: 6, FX_MODE: 5, FX_TIME: 2, FILTER_TYPE: 5, STEREO_MODE: 3, STEREO_AMT: 0.7, BASS_MONO: 0 }, 60),
  mk('fx-reverse-swell-1', 'Reverse Swell Short', 'fx', ['neuro-dnb', 'jump-up'], 'One-beat suck-in at 174.', { ENGINE: 6, FX_MODE: 5, FX_TIME: 0.69, FILTER_TYPE: 5, BASS_MONO: 0 }, 60),
  mk('fx-drop-tapestop', 'Power-down Drop', 'fx', ['brostep', 'riddim'], 'Saw that slows to a stop — the power-down before a drop.', { ENGINE: 6, FX_MODE: 6, FX_TIME: 1.2, FILTER_TYPE: 5, DIST_DRIVE: 0.3 }, 48),
  mk('fx-siren', 'Dub Siren', 'fx', ['jungle', 'jump-up'], 'Speeding-up siren, the soundsystem classic.', { ENGINE: 6, FX_MODE: 7, FX_TIME: 4, FILTER_TYPE: 0, CUTOFF: 0.8, RV_MIX: 0.3, BASS_MONO: 0 }, 72),
  mk('fx-riser-crushed', 'Crushed Riser', 'fx', ['idm', 'glitch-hop'], 'Riser through the crusher — digital grit on the way up.', { ENGINE: 6, FX_MODE: 0, FX_TIME: 4, FILTER_TYPE: 5, DIST_TYPE: 3, DIST_DRIVE: 0.5, DIST_MIX: 0.6, BASS_MONO: 0 }, 60),
  mk('fx-impact-metal', 'Metal Impact', 'fx', ['neuro-dnb'], 'Impact through the comb for a clanging hit.', { ENGINE: 6, FX_MODE: 2, FX_TIME: 1.2, COMB: 0.5, COMB_RATIO: 3, FILTER_TYPE: 5, RV_MIX: 0.2 }, 36),
  mk('fx-wide-sweep', 'Haas Sweep', 'fx', ['trap', 'melodic-dubstep'], 'Sweep with Haas widening — huge on headphones, safe in mono.', { ENGINE: 6, FX_MODE: 3, FX_TIME: 2.5, FILTER_TYPE: 5, STEREO_MODE: 1, STEREO_AMT: 0.6, BASS_MONO: 0 }, 60),
  // ── Arps & plucks (the built-in arpeggiator plays the Chord's notes over N octaves on the song grid) ──
  mk('arp-trance-pluck', 'Trance Pluck Arp', 'arp', ['trance', 'melodic-dubstep'], 'Detuned supersaw pluck rolling a minor chord over two octaves in 16ths, with air and shimmer.', { ENGINE: 0, WT_BANK: 0, WT_POS: 0.85, UNISON: 5, DETUNE: 0.35, WIDTH: 0.8, CHORD: 3, ARP_RATE: 4, ARP_OCT: 2, ARP_MODE: 0, ARP_GATE: 0.45, CUTOFF: 0.42, RES: 0.3, FENV_AMT: 0.45, FENV_D: 0.16, SUB: 0, AIR: 0.4, SHIMMER: 0.2, STEREO_MODE: 3, STEREO_AMT: 0.5, RV_MIX: 0.22, BASS_MONO: 0 }, 60),
  mk('arp-hyperpop-chirp', 'Hyper Chirp Arp', 'arp', ['hyperpop', 'future-bass'], 'Glassy FM blips up and down three octaves in 32nds — the bubbly hyperpop top line.', { ENGINE: 1, FM_RATIO: 2, FM_INDEX: 0.22, CHORD: 4, ARP_RATE: 8, ARP_OCT: 3, ARP_MODE: 2, ARP_GATE: 0.3, AMP_R: 0.08, CUTOFF: 0.9, SUB: 0, AIR: 0.6, SHIMMER: 0.25, STEREO_MODE: 2, STEREO_AMT: 0.5, BASS_MONO: 0 }, 72),
  mk('arp-random-glass', 'Random Glass Arp', 'arp', ['idm', 'glitch-hop'], 'Bell-like FM picking random notes from a minor 9th in 16th triplets, with the odd glitch.', { ENGINE: 1, FM_RATIO: 3.5, FM_INDEX: 0.18, CHORD: 7, ARP_RATE: 6, ARP_OCT: 3, ARP_MODE: 3, ARP_GATE: 0.25, AMP_R: 0.2, SUB: 0, GLITCH: 0.15, GLITCH_RATE: 8, SHIMMER: 0.3, AIR: 0.3, RV_MIX: 0.25, BASS_MONO: 0 }, 72),
  mk('arp-liquid-roll', 'Liquid Rolling Arp', 'arp', ['liquid'], 'Soft minor-7 triplet arp, warm filter, long shimmer tail for rollers.', { ENGINE: 0, WT_POS: 0.4, UNISON: 3, DETUNE: 0.2, CHORD: 5, ARP_RATE: 3, ARP_OCT: 2, ARP_MODE: 2, ARP_GATE: 0.7, CUTOFF: 0.5, FENV_AMT: 0.25, FENV_D: 0.3, SUB: 0, SHIMMER: 0.35, AIR: 0.25, RV_MIX: 0.3, BASS_MONO: 0 }, 60),
  mk('arp-octave-bounce', 'Octave Bounce', 'arp', ['house', 'electro'], 'Root and octave bouncing in 16ths — the classic house bassline.', { ENGINE: 0, WT_POS: 0.7, CHORD: 1, ARP_RATE: 4, ARP_OCT: 1, ARP_GATE: 0.4, CUTOFF: 0.35, RES: 0.45, FENV_AMT: 0.35, FENV_D: 0.12, SUB: 0.35, DIST_DRIVE: 0.15, ...MONO }, 36),
  mk('arp-electro-down', 'Electro Down Arp', 'arp', ['electro', 'breakbeat'], 'Major chord falling over two octaves through the hard clipper.', { ENGINE: 0, WT_BANK: 3, WT_POS: 0.5, CHORD: 4, ARP_RATE: 4, ARP_OCT: 2, ARP_MODE: 1, ARP_GATE: 0.5, CUTOFF: 0.55, FENV_AMT: 0.3, DIST_TYPE: 1, DIST_DRIVE: 0.3, SUB: 0, AIR: 0.2, BASS_MONO: 0 }, 60),
  mk('arp-neuro-step', 'Neuro Step Arp', 'arp', ['neuro-dnb'], 'Neuro bass jumping root–fifth–octave at random in 16ths.', { ENGINE: 3, COMB: 0.45, COMB_RATIO: 2, CHORD: 2, ARP_RATE: 4, ARP_OCT: 2, ARP_MODE: 3, ARP_GATE: 0.65, CUTOFF: 0.6, DIST_DRIVE: 0.35, ...OTT(0.6), ...MONO }, 36),
  mk('arp-sparkle-bells', 'Sparkle Bells', 'arp', ['future-bass', 'trance', 'melodic-dubstep'], 'Tiny FM bells in 16th triplets over three octaves, drenched in shimmer.', { ENGINE: 1, FM_RATIO: 3.5, FM_INDEX: 0.14, CHORD: 4, ARP_RATE: 6, ARP_OCT: 3, ARP_GATE: 0.2, AMP_R: 0.3, SUB: 0, SHIMMER: 0.55, AIR: 0.5, STEREO_MODE: 3, STEREO_AMT: 0.6, RV_MIX: 0.3, BASS_MONO: 0 }, 72),
  mk('arp-trance-gate', 'Gated Supersaw', 'arp', ['trance', 'future-bass'], 'Seven-voice supersaw minor 9th chopped in 16ths by a square gate.', { ENGINE: 0, WT_POS: 0.9, UNISON: 7, DETUNE: 0.45, WIDTH: 1, CHORD: 7, CUTOFF: 0.75, SUB: 0, WOB_SHAPE: 4, WOB_RATE: R['1/16'], WOB_DEPTH: 1, WOB_DEST: W.AMP, WOB_RETRIG: 0, WOB_SMOOTH: 0.05, AIR: 0.5, SHIMMER: 0.25, STEREO_MODE: 3, STEREO_AMT: 0.5, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('arp-pluck-house', 'Deep Pluck Arp', 'arp', ['house'], 'Rounded sus-4 pluck in 8th triplets — deep-house stab arp.', { ENGINE: 0, WT_POS: 0.3, CHORD: 6, ARP_RATE: 3, ARP_OCT: 2, ARP_GATE: 0.35, CUTOFF: 0.4, FENV_AMT: 0.35, FENV_D: 0.14, SUB: 0, RV_MIX: 0.25, BASS_MONO: 0 }, 60),

  // ── Computer glitch (KLASMA's own Glitch engine: tempo-synced repeats, pitch-up repeats, reverse, crush, gate) ──
  mk('glitch-stutter-growl', 'Stutter Growl', 'glitch', ['brostep', 'glitch-hop'], 'FM growl that randomly repeats, reverses and crushes itself on the 16th grid.', { ENGINE: 1, FM_RATIO: 1, FM_INDEX: 0.3, FM_FEEDBACK: 0.2, CUTOFF: 0.6, WOB_SHAPE: 8, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.FM | W.CUTOFF, DIST_DRIVE: 0.35, GLITCH: 0.35, GLITCH_RATE: 4, ...OTT(0.7), ...MONO }),
  mk('glitch-machine-wob', 'Machine Glitch Wob', 'glitch', ['riddim', 'idm'], 'Riddim wob chopped into 32nd-note buzz rolls and pitch-up repeats.', { ENGINE: 0, WT_BANK: 3, WT_POS: 0.5, CUTOFF: 0.45, WOB_SHAPE: 4, WOB_RATE: R['1/8'], WOB_DEPTH: 0.8, WOB_DEST: W.CUTOFF, DIST_DRIVE: 0.3, GLITCH: 0.3, GLITCH_RATE: 8, ...OTT(0.6), ...MONO }),
  mk('glitch-broken-lead', 'Broken Lead', 'glitch', ['idm', 'hyperpop'], 'Bright saw lead that stutters and bit-crushes itself like a failing computer.', { ENGINE: 0, WT_POS: 0.9, UNISON: 3, DETUNE: 0.2, CUTOFF: 0.8, SUB: 0, GLITCH: 0.4, GLITCH_RATE: 8, AIR: 0.4, BASS_MONO: 0, ...MONO }, 72),
  mk('glitch-sub', 'Glitch Sub', 'glitch', ['trap', 'glitch-hop'], 'Clean 808-style sub with occasional repeats and reverse sucks.', { ENGINE: 7, CUTOFF: 1, FILTER_TYPE: 5, DIST_DRIVE: 0.2, GLITCH: 0.2, GLITCH_RATE: 4, ...MONO }),
  mk('glitch-reese-chop', 'Chopped Reese', 'glitch', ['neuro-dnb', 'jungle'], 'Wide reese cut up by 16th-note repeats and gates — rolling and broken.', { ENGINE: 2, DETUNE: 0.4, PHASER: 0.5, CUTOFF: 0.55, GLITCH: 0.3, GLITCH_RATE: 4, ...OTT(0.5), ...MONO }),
  mk('glitch-vowel-stutter', 'Stuttering Vowel', 'glitch', ['glitch-hop', 'riddim'], 'Talking bass that stammers its vowels in 32nds.', { ENGINE: 4, VOWEL: 0.3, WOB_SHAPE: 6, WOB_RATE: R['1/4'], WOB_DEPTH: 0.8, WOB_DEST: W.VOWEL, GLITCH: 0.35, GLITCH_RATE: 8, DIST_DRIVE: 0.2, ...OTT(0.5), ...MONO }),
  mk('glitch-data-bleeps', 'Data Bleeps', 'glitch', ['idm', 'electro'], 'The computer talking: random square tones on a 32nd-note grid. Hold a note.', { ENGINE: 6, FX_MODE: 9, FX_TIME: 2, FILTER_TYPE: 5, AMP_R: 0.05, STEREO_MODE: 1, STEREO_AMT: 0.3, RV_MIX: 0.12, BASS_MONO: 0 }, 72),
  mk('glitch-chatter', 'Computer Chatter', 'glitch', ['idm', 'glitch-hop'], 'Faster, crushed bleeps — a machine mid-calculation.', { ENGINE: 6, FX_MODE: 9, FX_TIME: 1, FILTER_TYPE: 5, DIST_TYPE: 3, DIST_DRIVE: 0.3, DIST_MIX: 0.5, AMP_R: 0.05, BASS_MONO: 0 }, 60),
  mk('glitch-modem', 'Modem Tones', 'glitch', ['electro', 'idm'], 'Slow band-passed bleeps in 16ths, like an old modem handshake.', { ENGINE: 6, FX_MODE: 9, FX_TIME: 4, FILTER_TYPE: 2, CUTOFF: 0.8, RES: 0.5, AMP_R: 0.05, RV_MIX: 0.15, BASS_MONO: 0 }, 84),
  mk('glitch-broken-arp', 'Broken Arp', 'glitch', ['idm', 'hyperpop'], 'A 16th arp that keeps glitching: repeats, reverse blips and crushed steps.', { ENGINE: 1, FM_RATIO: 2, FM_INDEX: 0.2, CHORD: 5, ARP_RATE: 4, ARP_OCT: 2, ARP_MODE: 2, ARP_GATE: 0.4, SUB: 0, GLITCH: 0.3, GLITCH_RATE: 8, AIR: 0.4, RV_MIX: 0.2, BASS_MONO: 0 }, 60),

  // ── Sheen: modern bright leads and chords (Air exciter + Shimmer) ──
  mk('lead-supersaw-sheen', 'Supersaw Sheen', 'lead', ['trance', 'future-bass', 'melodic-dubstep'], 'Seven-voice supersaw with an excited top end and an octave-up shimmer tail.', { ENGINE: 0, WT_POS: 0.95, UNISON: 7, DETUNE: 0.45, WIDTH: 1, CUTOFF: 0.85, SUB: 0, AIR: 0.6, SHIMMER: 0.25, STEREO_MODE: 3, STEREO_AMT: 0.5, RV_MIX: 0.2, BASS_MONO: 0 }, 72),
  mk('lead-future-pluck', 'Future Pluck', 'lead', ['future-bass', 'hyperpop'], 'Pitch-snapping pluck (an octave flick into each note), glassy and wide.', { ENGINE: 0, WT_POS: 0.8, UNISON: 5, DETUNE: 0.3, CUTOFF: 0.5, FENV_AMT: 0.45, FENV_D: 0.15, AMP_D: 0.35, AMP_S: 0.2, PENV_AMT: 12, PENV_TIME: 0.012, SUB: 0, AIR: 0.5, SHIMMER: 0.3, STEREO_MODE: 3, STEREO_AMT: 0.5, BASS_MONO: 0 }, 72),
  mk('lead-hyper-saw', 'Hyper Saw', 'lead', ['hyperpop'], 'Overdriven, pitch-flicked saw with blinding air and a little glitch.', { ENGINE: 0, WT_POS: 1, UNISON: 5, DETUNE: 0.35, CUTOFF: 0.9, PENV_AMT: 7, PENV_TIME: 0.02, DIST_TYPE: 5, DIST_DRIVE: 0.4, SUB: 0, AIR: 0.75, GLITCH: 0.1, GLITCH_RATE: 8, BASS_MONO: 0 }, 72),
  mk('lead-shimmer-bell', 'Shimmer Bell', 'lead', ['melodic-dubstep', 'future-bass', 'trance'], 'Clear FM bell whose tail climbs in octaves.', { ENGINE: 1, FM_RATIO: 3.5, FM_INDEX: 0.16, AMP_D: 1.2, AMP_S: 0, AMP_R: 0.8, SUB: 0, SHIMMER: 0.7, AIR: 0.35, RV_MIX: 0.25, BASS_MONO: 0 }, 72),
  mk('lead-electro-square', 'Electro Square Lead', 'lead', ['electro', 'house'], 'Hollow pulse lead with a bright bite.', { ENGINE: 0, WT_BANK: 3, WT_POS: 0.3, CUTOFF: 0.7, RES: 0.3, FENV_AMT: 0.2, SUB: 0, AIR: 0.3, DIST_DRIVE: 0.15, BASS_MONO: 0, ...MONO }, 72),
  mk('stab-future-chord', 'Future Chord', 'stab', ['future-bass'], 'Wide supersaw minor-9 chord, pumping on the beat, with air and shimmer.', { ENGINE: 5, WT_POS: 0.9, UNISON: 5, DETUNE: 0.4, WIDTH: 1, CHORD: 7, CUTOFF: 0.8, SUB: 0, WOB_SHAPE: 3, WOB_RATE: R['1/4'], WOB_DEPTH: 0.65, WOB_DEST: W.AMP, WOB_RETRIG: 0, AIR: 0.55, SHIMMER: 0.3, STEREO_MODE: 3, STEREO_AMT: 0.5, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('stab-house-chord', 'House Chord Stab', 'stab', ['house'], 'Short minor-7 organ-ish stab with a filter snap.', { ENGINE: 5, WT_POS: 0.5, CHORD: 5, CUTOFF: 0.45, FENV_AMT: 0.4, FENV_D: 0.12, AMP_D: 0.25, AMP_S: 0, AMP_R: 0.12, SUB: 0, AIR: 0.25, RV_MIX: 0.2, BASS_MONO: 0 }, 60),
  mk('wob-future-chord', 'Future Wobble Chord', 'wobble', ['future-bass', 'melodic-dubstep'], 'Minor-9 supersaw chord wobbling in 8th triplets, bright and wide.', { ENGINE: 0, WT_POS: 0.85, UNISON: 5, DETUNE: 0.35, CHORD: 7, CUTOFF: 0.45, RES: 0.35, WOB_SHAPE: 0, WOB_RATE: R['1/8T'], WOB_DEPTH: 0.7, WOB_DEST: W.CUTOFF, SUB: 0, AIR: 0.45, SHIMMER: 0.15, STEREO_MODE: 3, STEREO_AMT: 0.4, BASS_MONO: 0 }, 48),
  mk('growl-glassy', 'Glassy Growl', 'growl', ['melodic-dubstep', 'future-bass'], 'Formant growl polished with air and a touch of shimmer — clean enough to carry a melody.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.4, CUTOFF: 0.65, WOB_SHAPE: 8, WOB_RATE: R['1/4'], WOB_DEPTH: 0.6, WOB_DEST: W.WT_POS, DIST_DRIVE: 0.2, AIR: 0.5, SHIMMER: 0.15, ...OTT(0.6), ...MONO }),

  // ── Lasers, zaps, chirps, glitter ──
  mk('fx-zap', 'Zap', 'fx', ['brostep', 'electro', 'glitch-hop'], 'A fraction-of-a-second FM zap with a click.', { ENGINE: 6, FX_MODE: 10, FX_TIME: 0.4, FILTER_TYPE: 5, RV_MIX: 0.15, BASS_MONO: 0 }, 72),
  mk('fx-laser-gun', 'Laser Gun', 'fx', ['brostep', 'riddim', 'hyperpop'], 'Short, bright, slightly driven pew — play it in 16ths.', { ENGINE: 6, FX_MODE: 10, FX_TIME: 0.22, FILTER_TYPE: 5, DIST_TYPE: 1, DIST_DRIVE: 0.2, AIR: 0.3, BASS_MONO: 0 }, 84),
  mk('fx-laser-pew', 'Pew Laser', 'fx', ['electro', 'idm'], 'Quick pitch-diving laser with sheen.', { ENGINE: 6, FX_MODE: 4, FX_TIME: 0.25, FILTER_TYPE: 5, AIR: 0.3, RV_MIX: 0.15, BASS_MONO: 0 }, 84),
  mk('fx-laser-dive', 'Dive-bomb Laser', 'fx', ['brostep', 'trap'], 'A long laser falling three octaves into the drop.', { ENGINE: 6, FX_MODE: 4, FX_TIME: 3, FILTER_TYPE: 5, SHIMMER: 0.2, RV_MIX: 0.25, BASS_MONO: 0 }, 60),
  mk('fx-chirp', 'Chirp', 'fx', ['hyperpop', 'idm', 'future-bass'], 'A bright FM blip that shoots up four octaves.', { ENGINE: 6, FX_MODE: 8, FX_TIME: 0.4, FILTER_TYPE: 5, RV_MIX: 0.15, BASS_MONO: 0 }, 72),
  mk('fx-robot-bird', 'Robot Bird', 'fx', ['idm', 'glitch-hop'], 'Tiny fast chirps — play them in rolls.', { ENGINE: 6, FX_MODE: 8, FX_TIME: 0.14, FILTER_TYPE: 5, SHIMMER: 0.2, BASS_MONO: 0 }, 84),
  mk('fx-bass-chirp', 'Bass Chirp', 'fx', ['riddim', 'trap'], 'A sub-to-mid chirp for drop fills.', { ENGINE: 6, FX_MODE: 8, FX_TIME: 0.8, FILTER_TYPE: 5, DIST_DRIVE: 0.25 }, 36),
  mk('fx-glitter', 'Glitter', 'fx', ['future-bass', 'trance', 'melodic-dubstep'], 'Random high pings scattered across the stereo field. Hold a note under a chorus.', { ENGINE: 6, FX_MODE: 11, FX_TIME: 1, FILTER_TYPE: 5, SHIMMER: 0.5, AIR: 0.4, RV_MIX: 0.25, BASS_MONO: 0 }, 72),
  mk('fx-star-dust', 'Star Dust', 'fx', ['future-bass', 'hyperpop'], 'Dense glitter with a long shimmer tail.', { ENGINE: 6, FX_MODE: 11, FX_TIME: 0.3, FILTER_TYPE: 5, SHIMMER: 0.65, AIR: 0.5, RV_MIX: 0.3, BASS_MONO: 0 }, 72),
  mk('fx-sparkle-riser', 'Sparkle Riser', 'fx', ['future-bass', 'trance'], 'Four-bar riser with heavy air and shimmer on top.', { ENGINE: 6, FX_MODE: 0, FX_TIME: 6.9, FILTER_TYPE: 5, AIR: 0.7, SHIMMER: 0.5, STEREO_MODE: 3, STEREO_AMT: 0.6, RV_MIX: 0.2, BASS_MONO: 0 }, 60),

  // ── Discovered by Pulse (Apex Elohim & Noir Rodeo) ──
  mk('pulse-ducking-rodeo-stab', 'Pulse Ducking Rodeo Stab', 'pulse', ['breakbeat', 'house', 'glitch-hop'], 'Gritty mid-bass club stab engineered to duck cleanly around heavy kicks with a locked mono sub.', { ENGINE: 0, WT_BANK: 1, WT_POS: 0.34, CUTOFF: 0.58, RES: 0.32, AMP_A: 0.002, AMP_D: 0.28, AMP_S: 0.14, AMP_R: 0.12, DIST_TYPE: 5, DIST_DRIVE: 0.44, BASS_MONO: 1, RV_MIX: 0.04, RV_DECAY: 0.15, ...OTT(0.45), ...MONO }, 36),
  mk('pulse-ritual-scat-chop', 'Pulse Ritual Scat Chop', 'pulse', ['breakbeat', 'glitch-hop', 'house'], 'Short percussive talking-vowel chop that pops between hand drums like a mischievous heckler hook.', { ENGINE: 4, WT_BANK: 4, WT_POS: 0.48, CUTOFF: 0.72, RES: 0.28, AMP_A: 0.003, AMP_D: 0.22, AMP_S: 0.08, AMP_R: 0.10, WOB_SHAPE: 1, WOB_RATE: R['1/16'], WOB_DEPTH: 0.42, WOB_DEST: W.VOWEL, STEREO_MODE: 3, STEREO_AMT: 0.38, BASS_MONO: 0, RV_MIX: 0.08, RV_DECAY: 0.18 }, 60),
];

export const DEFAULT_KLASMA_PRESET = KLASMA_PRESETS[0];

/** Macros nudge the preset's own values: 0.5 = exactly as designed. */
export function expandKlasmaMacros(base: Record<number, number>, m: Record<KlasmaMacro, number>): Record<number, number> {
  const c = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const out = { ...klasmaDefaults(), ...base };
  const d = (k: KlasmaMacro) => (m[k] ?? 0.5) - 0.5;
  out[KL.WT_POS] = c(out[KL.WT_POS] + d('growl') * 0.6);
  out[KL.FM_INDEX] = c(out[KL.FM_INDEX] + d('growl') * 0.4);
  out[KL.WOB_DEPTH] = c(out[KL.WOB_DEPTH] + d('wobble'));
  out[KL.DIST_DRIVE] = c(out[KL.DIST_DRIVE] + d('drive') * 0.8);
  out[KL.OTT_DEPTH] = c(out[KL.OTT_DEPTH] + d('ott'));
  out[KL.STEREO_AMT] = c(out[KL.STEREO_AMT] + d('width'));
  if (d('width') > 0 && out[KL.STEREO_MODE] === 0) out[KL.STEREO_MODE] = 3;
  out[KL_RV.MIX] = c(out[KL_RV.MIX] + d('space') * 0.5, 0, 0.8);
  // Tight ~1.5 s tail by default (bass music); turning Space up also lengthens it, up to ~8 s.
  out[KL_RV.DECAY] = c(out[KL_RV.DECAY] + Math.max(0, d('space')) * 0.3, 0, 0.6);
  return out;
}
