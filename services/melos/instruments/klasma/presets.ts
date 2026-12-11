// KLASMA synth presets — growls, wobbles, reese, neuro, vowel/talking basses, stabs, leads, subs
// and ear candy, across dubstep (brostep, riddim, melodic), drum & bass (liquid, neuro, jump-up,
// jungle), glitch-hop, breakbeat, trap/hybrid and IDM. Generic names only (no artists or brands).
// The slicer programs are in ./slicerPrograms.ts.

import { KL, KL_RV, WOB, WOB_RATES, klasmaDefaults, type KlKey } from './params';

export type KlasmaCategory = 'growl' | 'wobble' | 'reese' | 'neuro' | 'vowel' | 'stab' | 'lead' | 'sub' | 'fx';
export type KlasmaGenre = 'brostep' | 'riddim' | 'melodic-dubstep' | 'liquid' | 'neuro-dnb' | 'jump-up' | 'jungle' | 'glitch-hop' | 'breakbeat' | 'trap' | 'idm';

export const KLASMA_CATEGORY_ORDER: KlasmaCategory[] = ['growl', 'wobble', 'reese', 'neuro', 'vowel', 'stab', 'lead', 'sub', 'fx'];
export const KLASMA_CATEGORY_LABELS: Record<KlasmaCategory, string> = {
  growl: 'Growls (FM & wavetable)',
  wobble: 'Wobbles',
  reese: 'Reese',
  neuro: 'Neuro',
  vowel: 'Vowel & talking',
  stab: 'Stabs & chords',
  lead: 'Leads & screeches',
  sub: 'Subs & 808s',
  fx: 'Ear candy (risers, impacts, sweeps)',
};
export const KLASMA_GENRE_LABELS: Record<KlasmaGenre, string> = {
  brostep: 'Brostep', riddim: 'Riddim', 'melodic-dubstep': 'Melodic dubstep', liquid: 'Liquid DnB', 'neuro-dnb': 'Neuro DnB',
  'jump-up': 'Jump-up', jungle: 'Jungle', 'glitch-hop': 'Glitch-hop', breakbeat: 'Breakbeat', trap: 'Trap / hybrid', idm: 'IDM',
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
  return out;
}
