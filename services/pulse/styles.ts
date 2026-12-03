// Pulse 8.3 — Master Electronic & EDM Style Registry (spec §3.1).
//
// Single source of truth for the broadcast schedule, track composer, renderer, visuals, and UI.
// Every style wires directly into Plajah's real Chora instruments (BAJO, ONDA, AURA, VOLTA, LYRA,
// VELA, MEKA), Chora Direct StylePacks, Chora's chord/progression repo, Airwindows WASM inserts,
// and The Pressing mastering chain.

import type { PulseKitSpec } from './pulseKit';

export type PulseStyleId =
  | 'deep-house'
  | 'tech-house'
  | 'melodic-techno'
  | 'peak-techno'
  | 'trance'
  | 'liquid-dnb'
  | 'future-bass'
  | 'uk-garage'
  | 'amapiano'
  | 'booty-bass'
  | 'dubstep-wobble'
  | 'vyra-melodic';

export type PulseSynthEngine = 'bajo' | 'onda' | 'aura' | 'volta' | 'lyra' | 'vela';
export type PulseFormId = 'club' | 'anthem' | 'roller' | 'hypnotic' | 'halftime';
export type PulseSceneId = 'tunnel' | 'grid' | 'bloom' | 'shards' | 'waveform' | 'stage';

/** One real Plajah FX Rack insert (`services/melos/beats/fx/devices.ts` `FxChainHost`). */
export interface PulseFxInsert {
  type:
    | 'saturator'
    | 'gater'
    | 'comb'
    | 'multiband'
    | 'exciter'
    | 'ensemble'
    | 'chorus'
    | 'phaser'
    | 'flanger'
    | 'bitcrush'
    | 'imager'
    | 'transient'
    | 'gluecomp'
    | 'tape';
  params: Record<string, number>;
}

export interface SeatRecipe {
  engine: PulseSynthEngine;
  /** Exact preset id (BAJO/AURA/VOLTA/LYRA/VELA) or exact preset name (ONDA). */
  preset: string;
  /** Human-readable credit shown on the lower-third & Chora export. */
  credit: string;
  /** Mix bus gain (0..1.2). */
  level: number;
  /** Stereo pan (-1..1). Bass stays 0. */
  pan?: number;
  /** Reverb send (0..1). */
  verbSend?: number;
  /** Ping-pong delay send (0..1). */
  delaySend?: number;
  /** Sidechain ducking depth (0..1) on every kick. */
  sidechain?: number;
  /** Per-seat Plajah FX Rack inserts (native C++ Web Audio — runs on Studio, Hybrid & Smart TV!). */
  fx?: PulseFxInsert[];
}

export interface PulseMasteringRecipe {
  /** Pressing era id in `services/melos/beats/fx/mastering.ts` ('now' | 'e2013' | 'e1972'). */
  eraId: string;
  /** Pressing engineer id ('kaia' | 'nova' | 'ray'). */
  engineerId: string;
  /** Airwindows saturation plugin name in `AIRWINDOWS` ('Mojo' | 'ToTape6' | 'PurestDrive' | 'Tube2'). */
  airwindowsDrive: 'Mojo' | 'ToTape6' | 'PurestDrive' | 'Tube2';
  /** Drive parameter (0..1). */
  driveAmt: number;
  /** Stereo width via Airwindows Wider (0.5 = neutral, 0.65 = lush wide). */
  widthAmt: number;
  /** Drum bus Airwindows DrumSlam drive (0..0.5). */
  drumSlam: number;
  /** Master sidechain depth multiplier (0.5..1.0). */
  pumpDepth: number;
}

export interface PulseStyleDef {
  id: PulseStyleId;
  name: string;
  family: string;
  tagline: string;
  /** Matching Chora Direct StylePack id (`services/melos/direct/styleKnowledge.ts`). */
  stylePackId: string;
  /** Progression ids from `services/melos/progressionRepo.ts` / `theory.ts`. */
  repoProgressions: string[];
  /** Additional signature club Roman-numeral charts. */
  clubCharts: Array<{ name: string; chart: string }>;
  bpm: [number, number];
  defaultBpm: number;
  /** 0 straight .. 0.30 heavy UKG/Amapiano swing on 16th offbeats. */
  swing: number;
  /** True when the track is felt at half-time (Liquid DnB 174, Future Bass 150). */
  halfTime: boolean;
  /** Preferred scale ids from `services/melos/theory.ts`. */
  scales: string[];
  /** Preferred root pitch classes (0=C..11=B). */
  tonics: number[];
  /** Chord extension colour (0=triads, 1=add9, 2=7ths, 3=9ths/11ths). */
  colour: 0 | 1 | 2 | 3;
  form: PulseFormId;
  /** Bassline algorithmic pattern style. */
  bassPattern:
    | 'house-bounce'
    | 'rolling-16'
    | 'acid-303'
    | 'reese-glide'
    | 'sub-halftime'
    | 'ukg-skip'
    | 'log-drum'
    | 'trance-offbeat'
    | 'booty-808'
    | 'wobble-dubstep';
  /** Drum groove archetype. */
  drumGroove:
    | 'four-floor'
    | 'techno-drive'
    | 'dnb-roller'
    | 'halftime-trap'
    | 'ukg-2step'
    | 'amapiano-log'
    | 'booty-808'
    | 'dubstep-heavy';
  /** Chord comping / stab rhythm style. */
  harmonyStyle:
    | 'house-stabs'
    | 'supersaw-swell'
    | 'deadmau-pluck'
    | 'rhodes-wash'
    | 'acid-stabs'
    | 'ukg-organ'
    | 'amapiano-keys'
    | 'flute-counter'
    | 'razor-stabs';
  /** Lead / arp style. */
  leadStyle:
    | 'melodic-hook'
    | 'trance-anthem'
    | 'acid-seq'
    | 'liquid-motif'
    | 'future-arp'
    | 'ukg-chop'
    | 'razor-lead'
    | 'flute-lead'
    | 'vyra-soar';
  /** MEKA Pulse Kit archetype. */
  kit: PulseKitSpec;
  /** The 5 Plajah instrument seats that play this style. */
  seats: {
    bass: SeatRecipe;
    harmony: SeatRecipe;
    lead: SeatRecipe;
    pad: SeatRecipe;
    uniqueSolo: SeatRecipe;
  };
  /** Visual scene preference & OKLCH hue bias. */
  scene: PulseSceneId;
  hueBias: number;
  mastering: PulseMasteringRecipe;
  /** Session Band drummer persona credit for the showcase lower-third. */
  drummerCredit: string;
}

const C = 0, D = 2, Eb = 3, E = 4, F = 5, Fs = 6, G = 7, Ab = 8, A = 9, Bb = 10, B = 11;

export const PULSE_STYLES: readonly PulseStyleDef[] = [
  {
    id: 'deep-house',
    name: 'Deep House',
    family: 'House',
    tagline: 'Warm Rhodes 9ths, rolling round sub, swung 909 pocket.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['house', 'neo-soul', 'lofi', 'prog-house'],
    clubCharts: [
      { name: 'Velvet Dorian Vamp', chart: 'i9 | i9 | iv9 | bVII13' },
      { name: 'Midnight Rhodes Lift', chart: 'i9 | bVImaj9 | iv9 | v7' },
      { name: '90s French Touch Loop', chart: 'ii9 | V13 | Imaj9 | vi9' },
      { name: 'Kerri 1996 Deep Glide', chart: 'i9 | bIIImaj9 | iv9 | bVII9' },
    ],
    bpm: [118, 124],
    defaultBpm: 122,
    swing: 0.14,
    halfTime: false,
    scales: ['dorian', 'minor'],
    tonics: [F, G, A, D, C],
    colour: 3,
    form: 'club',
    bassPattern: 'house-bounce',
    drumGroove: 'four-floor',
    harmonyStyle: 'rhodes-wash',
    leadStyle: 'melodic-hook',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'membrane' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Deep House Round)', level: 0.96, sidechain: 0.65,
        fx: [{ type: 'tape', params: { drive: 0.28, bump: 3.5, bumpFreq: 75, wow: 0.05, flutter: 0.04, tone: 9000, hiss: 0, mix: 55 } }],
      },
      harmony: {
        engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)", level: 0.66, pan: -0.10, verbSend: 0.34, delaySend: 0.24, sidechain: 0.55,
        fx: [{ type: 'ensemble', params: { rate: 0.45, depth: 0.40, width: 85, mix: 36 } }],
      },
      lead: { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (Subharmonic Chord)', level: 0.44, pan: 0.14, verbSend: 0.30, delaySend: 0.34, sidechain: 0.45 },
      pad: { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (1977 Warm Sunset)', level: 0.52, verbSend: 0.48, delaySend: 0.14, sidechain: 0.62 },
      uniqueSolo: { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)', level: 0.68, pan: 0.06, verbSend: 0.46, delaySend: 0.28, sidechain: 0.25 },
    },
    scene: 'bloom',
    hueBias: 278,
    mastering: { eraId: 'e1972', engineerId: 'ray', airwindowsDrive: 'ToTape6', driveAmt: 0.42, widthAmt: 0.62, drumSlam: 0.12, pumpDepth: 0.68 },
    drummerCredit: 'Marcus (Pocket 909)',
  },
  {
    id: 'tech-house',
    name: 'Tech House',
    family: 'House',
    tagline: 'Punchy tuned kick, swung micro-percussion, tight rolling bass.',
    stylePackId: 'edm-tech-house',
    repoProgressions: ['house', 'phrygian', 'synthwave'],
    clubCharts: [
      { name: 'Ibiza Warehouse Lock', chart: 'i7 | i7 | i7 | bII' },
      { name: 'Minimal Roller', chart: 'i7 | i7 | bVImaj7 | bVII' },
    ],
    bpm: [124, 130],
    defaultBpm: 127,
    swing: 0.16,
    halfTime: false,
    scales: ['minor', 'phrygian', 'dorian'],
    tonics: [A, G, F, E, D],
    colour: 1,
    form: 'club',
    bassPattern: 'house-bounce',
    drumGroove: 'four-floor',
    harmonyStyle: 'house-stabs',
    leadStyle: 'acid-seq',
    kit: { kick: 'club', snare: 'tight', clap: 'club', hatStyle: 'tight', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'berlin-minimal-acid', credit: 'BAJO (Tresor Minimal Acid)', level: 0.98, sidechain: 0.72,
        fx: [{ type: 'saturator', params: { drive: 0.38, warmth: 0.20, mix: 0.46, output: 0.8 } }],
      },
      harmony: {
        engine: 'onda', preset: 'House Stab', credit: 'ONDA (House Stab)', level: 0.48, pan: -0.14, verbSend: 0.24, delaySend: 0.36, sidechain: 0.58,
        fx: [{ type: 'chorus', params: { rate: 0.75, depth: 0.45, spread: 0.75, mix: 34 } }],
      },
      lead: {
        engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Hyper Acid)', level: 0.48, pan: 0.18, verbSend: 0.22, delaySend: 0.38, sidechain: 0.45,
        fx: [
          { type: 'saturator', params: { drive: 0.44, warmth: 0.18, mix: 0.50, output: 0.6 } },
          { type: 'exciter', params: { freq: 3400, amount: 0.44, blend: 0.32, tone: 8500, character: 2.0 } },
        ],
      },
      pad: { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Wide Warm Pad)', level: 0.50, verbSend: 0.44, sidechain: 0.66 },
      uniqueSolo: { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Buchla 259 Wavefold)', level: 0.58, verbSend: 0.34, delaySend: 0.42, sidechain: 0.35 },
    },
    scene: 'tunnel',
    hueBias: 312,
    mastering: { eraId: 'now', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.54, widthAmt: 0.60, drumSlam: 0.24, pumpDepth: 0.78 },
    drummerCredit: 'Marcus (Clockwork)',
  },
  {
    id: 'melodic-techno',
    name: 'Melodic Techno',
    family: 'Techno',
    tagline: 'Afterlife 16th rolling bass, progressive plucks, ethereal VELA breaks.',
    stylePackId: 'edm-progressive',
    repoProgressions: ['epic-minor', 'prog-house', 'cinematic-min', 'synthwave'],
    clubCharts: [
      { name: 'Afterlife Horizon', chart: 'i | i | bVI | bVI | bIII | bIII | bVII | bVII' },
      { name: 'Tale of Dusk', chart: 'i9 | bVImaj7 | iv9 | bVII' },
      { name: 'Deadmau5 Strobe Arc', chart: 'i9 | bVImaj9 | bIIIadd9 | bVII' },
    ],
    bpm: [122, 128],
    defaultBpm: 125,
    swing: 0.0,
    halfTime: false,
    scales: ['minor', 'harmonic-minor', 'dorian'],
    tonics: [D, F, G, A, C],
    colour: 2,
    form: 'anthem',
    bassPattern: 'rolling-16',
    drumGroove: 'techno-drive',
    harmonyStyle: 'deadmau-pluck',
    leadStyle: 'melodic-hook',
    kit: { kick: 'rumble', snare: 'tight', clap: 'wide', rumble: 0.34, hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Melodic Techno Driver)', level: 0.96, sidechain: 0.72,
        fx: [{ type: 'saturator', params: { drive: 0.34, warmth: 0.18, mix: 0.42, output: 0.5 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Progressive Deadmau Pluck', credit: 'ONDA (Progressive Pluck)', level: 0.56, pan: -0.08, verbSend: 0.38, delaySend: 0.40, sidechain: 0.60,
        fx: [{ type: 'exciter', params: { freq: 3800, amount: 0.40, blend: 0.30, tone: 9200, character: 2.0 } }],
      },
      lead: {
        engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (CS-80 Vangelis Brass)', level: 0.56, pan: 0.10, verbSend: 0.46, delaySend: 0.32, sidechain: 0.42,
        fx: [{ type: 'ensemble', params: { rate: 0.38, depth: 0.48, width: 95, mix: 38 } }],
      },
      pad: { engine: 'vela', preset: 'aurora', credit: 'VELA (Aurora Shimmer)', level: 0.62, verbSend: 0.52, sidechain: 0.68 },
      uniqueSolo: { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)', level: 0.72, verbSend: 0.58, delaySend: 0.24, sidechain: 0.30 },
    },
    scene: 'shards',
    hueBias: 210,
    mastering: { eraId: 'now', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.56, widthAmt: 0.68, drumSlam: 0.22, pumpDepth: 0.76 },
    drummerCredit: 'Marcus (Afterlife Engine)',
  },
  {
    id: 'peak-techno',
    name: 'Peak Techno',
    family: 'Techno',
    tagline: 'Warehouse rumble kick, screaming 303 acid, hypnotic dark tension.',
    stylePackId: 'edm-techno',
    repoProgressions: ['phrygian', 'synthwave', 'andalusian'],
    clubCharts: [
      { name: 'Berghain Phrygian Lock', chart: 'i | i | i | i | bII | bII | i | i' },
      { name: 'Industrial Pulse', chart: 'i | i | bVI | bVII' },
    ],
    bpm: [130, 138],
    defaultBpm: 134,
    swing: 0.0,
    halfTime: false,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [F, E, Fs, G, D],
    colour: 0,
    form: 'hypnotic',
    bassPattern: 'acid-303',
    drumGroove: 'techno-drive',
    harmonyStyle: 'acid-stabs',
    leadStyle: 'acid-seq',
    kit: { kick: 'rumble', snare: 'tight', clap: 'club', rumble: 0.52, hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'acid-warehouse-303', credit: 'BAJO (Warehouse 303 Squelch)', level: 0.98, sidechain: 0.78,
        fx: [
          { type: 'saturator', params: { drive: 0.52, warmth: 0.22, mix: 0.58, output: 1.0 } },
          { type: 'bitcrush', params: { bits: 10, rateHz: 9500, mix: 18 } },
        ],
      },
      harmony: {
        engine: 'volta', preset: 'volta-serge-wave-bass', credit: 'VOLTA (Serge Wavefold Stab)', level: 0.52, pan: -0.16, verbSend: 0.30, delaySend: 0.36, sidechain: 0.64,
        fx: [{ type: 'saturator', params: { drive: 0.46, warmth: 0.16, mix: 0.48, output: 0.5 } }],
      },
      lead: {
        engine: 'onda', preset: 'Cyberpunk 16th Pulse', credit: 'ONDA (Cyberpunk 16th Pulse)', level: 0.52, pan: 0.16, verbSend: 0.28, delaySend: 0.42, sidechain: 0.55,
        fx: [
          { type: 'saturator', params: { drive: 0.42, warmth: 0.15, mix: 0.46, output: 0.6 } },
          { type: 'exciter', params: { freq: 3200, amount: 0.52, blend: 0.38, tone: 8600, character: 2.8 } },
        ],
      },
      pad: {
        engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)', level: 0.54, verbSend: 0.52, sidechain: 0.72,
        fx: [
          { type: 'gater', params: { division: 2, depth: 0.68 } },
          { type: 'phaser', params: { rate: 0.35, depth: 0.55, center: 1000, stages: 6, feedback: 35, mix: 40 } },
        ],
      },
      uniqueSolo: { engine: 'aura', preset: 'aura-sync-screamer-78', credit: "AURA (Prophet Hard-Sync '78)", level: 0.58, verbSend: 0.38, delaySend: 0.46, sidechain: 0.35 },
    },
    scene: 'tunnel',
    hueBias: 332,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'PurestDrive', driveAmt: 0.62, widthAmt: 0.62, drumSlam: 0.32, pumpDepth: 0.84 },
    drummerCredit: 'Marcus (Warehouse 909)',
  },
  {
    id: 'trance',
    name: 'Uplifting Trance',
    family: 'Trance',
    tagline: 'Soaring supersaw anthems, rolling KBBB bass, cathedral choir breakdowns.',
    stylePackId: 'edm-trance',
    repoProgressions: ['epic-minor', 'prog-house', 'cinematic-min', 'sad-pop'],
    clubCharts: [
      { name: 'Euphoric Anthem', chart: 'i | bVI | bIII | bVII' },
      { name: 'Sunrise Uplift', chart: 'bVI | bVII | i | bIII' },
      { name: 'Ibiza 2001 Hands-Up', chart: 'i | bVII | bVI | bVII' },
      { name: 'Avicii Festival Lift', chart: 'vi | IV | I | V' },
    ],
    bpm: [134, 140],
    defaultBpm: 138,
    swing: 0.0,
    halfTime: false,
    scales: ['minor', 'harmonic-minor'],
    tonics: [A, F, G, D, E],
    colour: 1,
    form: 'anthem',
    bassPattern: 'trance-offbeat',
    drumGroove: 'four-floor',
    harmonyStyle: 'supersaw-swell',
    leadStyle: 'trance-anthem',
    kit: { kick: 'anthem', snare: 'anthem', clap: 'wide', hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: { engine: 'bajo', preset: 'big-room-saw', credit: 'BAJO (Big Room Saw)', level: 0.94, sidechain: 0.76 },
      harmony: {
        engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Supersaw Stack)', level: 0.56, pan: -0.06, verbSend: 0.44, delaySend: 0.36, sidechain: 0.72,
        fx: [
          { type: 'exciter', params: { freq: 3800, amount: 0.48, blend: 0.36, tone: 9500, character: 2.5 } },
          { type: 'imager', params: { width: 142, monoBelow: 160 } },
        ],
      },
      lead: {
        engine: 'onda', preset: 'Festival Pluck', credit: 'ONDA (Festival Pluck)', level: 0.56, pan: 0.08, verbSend: 0.40, delaySend: 0.44, sidechain: 0.52,
        fx: [{ type: 'exciter', params: { freq: 3400, amount: 0.46, blend: 0.34, tone: 9000, character: 2.2 } }],
      },
      pad: {
        engine: 'vela', preset: 'glass-choir', credit: 'VELA (Glass Choir)', level: 0.66, verbSend: 0.58, sidechain: 0.70,
        fx: [{ type: 'gater', params: { division: 2, depth: 0.60 } }],
      },
      uniqueSolo: { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Grand Pedal Harp)', level: 0.66, verbSend: 0.54, delaySend: 0.36, sidechain: 0.20 },
    },
    scene: 'stage',
    hueBias: 196,
    mastering: { eraId: 'e2013', engineerId: 'nova', airwindowsDrive: 'Mojo', driveAmt: 0.52, widthAmt: 0.72, drumSlam: 0.22, pumpDepth: 0.80 },
    drummerCredit: 'Marcus (Mainstage 138)',
  },
  {
    id: 'liquid-dnb',
    name: 'Liquid Drum & Bass',
    family: 'Drum & Bass',
    tagline: '174 BPM rolling breakbeat, warm gliding Reese sub, soulful Rhodes 9ths.',
    stylePackId: 'edm-liquid-dnb',
    repoProgressions: ['house', 'neo-soul', 'lofi', 'epic-minor'],
    clubCharts: [
      { name: 'Hospital Liquid Roller', chart: 'i9 | i9 | bVImaj7 | bVII6' },
      { name: 'Soulful 174 Cascade', chart: 'iv9 | bVII13 | bIIImaj9 | bVImaj7' },
    ],
    bpm: [170, 176],
    defaultBpm: 174,
    swing: 0.0,
    halfTime: true,
    scales: ['dorian', 'minor'],
    tonics: [F, Ab, Eb, G, C, Bb],
    colour: 3,
    form: 'roller',
    bassPattern: 'reese-glide',
    drumGroove: 'dnb-roller',
    harmonyStyle: 'rhodes-wash',
    leadStyle: 'liquid-motif',
    kit: { kick: 'dnb', snare: 'crack', clap: 'club', hatStyle: 'tight', percStyle: 'membrane' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'reese-wide', credit: 'BAJO (Reese Wide Sub)', level: 0.96, sidechain: 0.50,
        fx: [
          { type: 'phaser', params: { rate: 0.32, depth: 0.52, center: 620, stages: 6, feedback: 34, mix: 32 } },
          { type: 'saturator', params: { drive: 0.34, warmth: 0.22, mix: 0.42, output: 0.5 } },
          { type: 'imager', params: { width: 132, monoBelow: 120 } },
        ],
      },
      harmony: {
        engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)", level: 0.66, pan: -0.10, verbSend: 0.42, delaySend: 0.28, sidechain: 0.38,
        fx: [{ type: 'ensemble', params: { rate: 0.42, depth: 0.42, width: 90, mix: 34 } }],
      },
      lead: { engine: 'onda', preset: 'Bloom Pluck', credit: 'ONDA (Bloom Pluck)', level: 0.50, pan: 0.14, verbSend: 0.40, delaySend: 0.38, sidechain: 0.32 },
      pad: { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)', level: 0.62, verbSend: 0.54, sidechain: 0.46 },
      uniqueSolo: { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Vibraphone)', level: 0.68, verbSend: 0.52, delaySend: 0.34, sidechain: 0.22 },
    },
    scene: 'waveform',
    hueBias: 172,
    mastering: { eraId: 'now', engineerId: 'nova', airwindowsDrive: 'ToTape6', driveAmt: 0.44, widthAmt: 0.66, drumSlam: 0.26, pumpDepth: 0.55 },
    drummerCredit: 'Marcus (Amen Roller)',
  },
  {
    id: 'future-bass',
    name: 'Future Bass',
    family: 'Future Bass',
    tagline: 'Half-time anthem snares, lush maj9 supersaw swells, glistening arps.',
    stylePackId: 'edm-future-bass',
    repoProgressions: ['future-bass', 'optimistic-axis', 'sad-pop', 'dream-pop'],
    clubCharts: [
      { name: 'Yearning Supersaw', chart: 'IVmaj9 | V | vi7 | iii7' },
      { name: 'Neon Horizon', chart: 'vi9 | IVmaj9 | Imaj9 | V' },
    ],
    bpm: [142, 156],
    defaultBpm: 150,
    swing: 0.0,
    halfTime: true,
    scales: ['major', 'minor'],
    tonics: [F, Eb, Ab, C, G],
    colour: 3,
    form: 'halftime',
    bassPattern: 'sub-halftime',
    drumGroove: 'halftime-trap',
    harmonyStyle: 'supersaw-swell',
    leadStyle: 'future-arp',
    kit: { kick: 'sub', snare: 'anthem', clap: 'wide', hatStyle: 'tight', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: '808-cathedral', credit: 'BAJO (808 Cathedral)', level: 0.96, sidechain: 0.72,
        fx: [{ type: 'saturator', params: { drive: 0.36, warmth: 0.24, mix: 0.48, output: 0.8 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Future Bass Chord', credit: 'ONDA (Future Bass Chord)', level: 0.60, verbSend: 0.42, delaySend: 0.30, sidechain: 0.78,
        fx: [
          { type: 'multiband', params: { crossLow: 180, crossHigh: 2800, loThresh: -22, midThresh: -22, hiThresh: -20, ratio: 3.4, attack: 8, release: 120 } },
          { type: 'exciter', params: { freq: 3800, amount: 0.48, blend: 0.36, tone: 9600, character: 2.5 } },
          { type: 'imager', params: { width: 145, monoBelow: 160 } },
        ],
      },
      lead: { engine: 'onda', preset: 'Kalimba Glass Mallet', credit: 'ONDA (Kalimba Glass Mallet)', level: 0.54, pan: 0.14, verbSend: 0.42, delaySend: 0.42, sidechain: 0.45 },
      pad: { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)', level: 0.56, verbSend: 0.48, sidechain: 0.62 },
      uniqueSolo: { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Thru-Zero Phase Bell)', level: 0.62, verbSend: 0.48, delaySend: 0.44, sidechain: 0.30 },
    },
    scene: 'bloom',
    hueBias: 295,
    mastering: { eraId: 'e2013', engineerId: 'nova', airwindowsDrive: 'Mojo', driveAmt: 0.50, widthAmt: 0.72, drumSlam: 0.20, pumpDepth: 0.80 },
    drummerCredit: 'Marcus (Half-Time Snap)',
  },
  {
    id: 'uk-garage',
    name: 'UK Garage / 2-Step',
    family: 'UK Garage',
    tagline: 'Heavy shuffled 2-step skip, organ bass bounce, South London night air.',
    stylePackId: 'edm-garage',
    repoProgressions: ['house', 'neo-soul', 'rnb-jam'],
    clubCharts: [
      { name: 'South London 2-Step', chart: 'i9 | i9 | bVImaj7 | bVII' },
      { name: 'Pirate Radio Keys', chart: 'iv9 | bVII13 | bIIImaj7 | bVImaj7' },
    ],
    bpm: [130, 136],
    defaultBpm: 132,
    swing: 0.24,
    halfTime: false,
    scales: ['dorian', 'minor'],
    tonics: [G, F, C, D, Bb],
    colour: 3,
    form: 'club',
    bassPattern: 'ukg-skip',
    drumGroove: 'ukg-2step',
    harmonyStyle: 'ukg-organ',
    leadStyle: 'ukg-chop',
    kit: { kick: 'club', snare: 'garage', clap: 'club', hatStyle: 'dusty', percStyle: 'membrane' },
    seats: {
      bass: { engine: 'bajo', preset: 'ukg-organ-donk', credit: 'BAJO (UKG Organ Sub)', level: 0.96, sidechain: 0.60 },
      harmony: { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (UKG Organ Pluck)', level: 0.56, pan: -0.12, verbSend: 0.30, delaySend: 0.34, sidechain: 0.52 },
      lead: { engine: 'lyra', preset: 'lyra-tine-dyno-gospel', credit: 'LYRA (Midnight Dyno EP)', level: 0.56, pan: 0.14, verbSend: 0.34, delaySend: 0.28, sidechain: 0.42 },
      pad: { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Poly)', level: 0.50, verbSend: 0.44, sidechain: 0.55 },
      uniqueSolo: { engine: 'volta', preset: 'volta-thermal-tube-keys', credit: 'VOLTA (Thermal Tube Keys)', level: 0.62, verbSend: 0.38, delaySend: 0.34, sidechain: 0.30 },
    },
    scene: 'grid',
    hueBias: 245,
    mastering: { eraId: 'now', engineerId: 'kaia', airwindowsDrive: 'Tube2', driveAmt: 0.48, widthAmt: 0.62, drumSlam: 0.24, pumpDepth: 0.66 },
    drummerCredit: 'Marcus (2-Step Shuffle)',
  },
  {
    id: 'amapiano',
    name: 'Amapiano / Afro',
    family: 'Amapiano',
    tagline: 'Hypnotic swung shakers, pitched log-drum bass riffs, lush Rhodes 9ths.',
    stylePackId: 'edm-amapiano',
    repoProgressions: ['amapiano', 'afroswing', 'neo-soul'],
    clubCharts: [
      { name: 'Johannesburg Groove', chart: 'i9 | iv9 | bVImaj9 | bVII13' },
      { name: 'Private School Piano', chart: 'i9 | i9 | bVImaj7 | v7' },
    ],
    bpm: [112, 120],
    defaultBpm: 114,
    swing: 0.20,
    halfTime: false,
    scales: ['dorian', 'minor'],
    tonics: [F, G, D, C, A],
    colour: 3,
    form: 'club',
    bassPattern: 'log-drum',
    drumGroove: 'amapiano-log',
    harmonyStyle: 'amapiano-keys',
    leadStyle: 'liquid-motif',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'log' },
    seats: {
      bass: { engine: 'bajo', preset: 'amapiano-log', credit: 'BAJO (Amapiano Log Drum)', level: 1.0, sidechain: 0.42 },
      harmony: { engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)", level: 0.66, pan: -0.08, verbSend: 0.36, delaySend: 0.26, sidechain: 0.42 },
      lead: { engine: 'onda', preset: 'Silk Electric Tines', credit: 'ONDA (Silk Electric Tines)', level: 0.48, pan: 0.16, verbSend: 0.34, delaySend: 0.36, sidechain: 0.35 },
      pad: { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 ARP Solina)', level: 0.50, verbSend: 0.46, sidechain: 0.45 },
      uniqueSolo: { engine: 'vela', preset: 'koto-bamboo-bridge', credit: 'VELA (Wooden Koto Harp)', level: 0.66, verbSend: 0.44, delaySend: 0.36, sidechain: 0.20 },
    },
    scene: 'grid',
    hueBias: 155,
    mastering: { eraId: 'e1972', engineerId: 'kaia', airwindowsDrive: 'ToTape6', driveAmt: 0.45, widthAmt: 0.64, drumSlam: 0.16, pumpDepth: 0.56 },
    drummerCredit: 'Amara (Shaker Ghost)',
  },
  {
    id: 'booty-bass',
    name: 'Booty Bass / 808',
    family: '808 Bass',
    tagline: 'Trunk-rattling Detroit & Miami 808 booms, TR-808 cowbells, haunting flutes & razor synths.',
    stylePackId: 'edm-electro',
    repoProgressions: ['phrygian', 'trap-minor', 'drill', 'synthwave'],
    clubCharts: [
      { name: 'Detroit 808 Trunk', chart: 'i | i | bVI | bVII' },
      { name: 'Miami Phrygian Bounce', chart: 'i | bII | i | bVII' },
    ],
    bpm: [128, 136],
    defaultBpm: 132,
    swing: 0.08,
    halfTime: false,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [F, E, G, D, C],
    colour: 1,
    form: 'club',
    bassPattern: 'booty-808',
    drumGroove: 'booty-808',
    harmonyStyle: 'razor-stabs',
    leadStyle: 'flute-lead',
    kit: { kick: '808-booty', snare: '808-snap', clap: '808-crisp', hatStyle: '808', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'atlanta-spinz-808', credit: 'BAJO (Spinz Deep 808)', level: 1.0, sidechain: 0.56,
        fx: [
          { type: 'saturator', params: { drive: 0.48, warmth: 0.28, mix: 0.62, output: 1.4 } },
          { type: 'imager', params: { width: 100, monoBelow: 145 } },
        ],
      },
      harmony: {
        engine: 'onda', preset: 'Hoover', credit: 'ONDA (Razor Hoover Stabs)', level: 0.54, pan: -0.14, verbSend: 0.24, delaySend: 0.34, sidechain: 0.58,
        fx: [
          { type: 'saturator', params: { drive: 0.54, warmth: 0.18, mix: 0.56, output: 0.8 } },
          { type: 'chorus', params: { rate: 0.85, depth: 0.58, spread: 0.85, mix: 42 } },
          { type: 'exciter', params: { freq: 3200, amount: 0.54, blend: 0.38, tone: 8800, character: 3.0 } },
        ],
      },
      lead: {
        engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)', level: 0.68, pan: 0.10, verbSend: 0.44, delaySend: 0.38, sidechain: 0.28,
        fx: [
          { type: 'exciter', params: { freq: 3800, amount: 0.42, blend: 0.32, tone: 9400, character: 2.2 } },
          { type: 'ensemble', params: { rate: 0.42, depth: 0.38, width: 82, mix: 28 } },
        ],
      },
      pad: {
        engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Razor Acid Counter)', level: 0.46, verbSend: 0.32, delaySend: 0.34, sidechain: 0.52,
        fx: [
          { type: 'gater', params: { division: 2, depth: 0.72 } },
          { type: 'saturator', params: { drive: 0.42, warmth: 0.20, mix: 0.45, output: 0.4 } },
        ],
      },
      uniqueSolo: { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)', level: 0.70, verbSend: 0.50, delaySend: 0.36, sidechain: 0.20 },
    },
    scene: 'grid',
    hueBias: 325,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.60, widthAmt: 0.66, drumSlam: 0.32, pumpDepth: 0.72 },
    drummerCredit: 'Marcus (808 Miami/Detroit)',
  },
  {
    id: 'dubstep-wobble',
    name: 'Dubstep / Wobble',
    family: 'Dubstep',
    tagline: 'Talking formant growl & Ghost-Gate wobble, overdriven comb/OTT FX, flutes & razor leads.',
    stylePackId: 'edm-dubstep',
    repoProgressions: ['drill', 'phrygian', 'trap-minor', 'epic-minor'],
    clubCharts: [
      { name: 'Filth Wobble Lock', chart: 'i | i | bVI | bVII' },
      { name: 'Brixton Phrygian Drop', chart: 'i | i | i | bII' },
    ],
    bpm: [138, 146],
    defaultBpm: 140,
    swing: 0.0,
    halfTime: true,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [F, E, Fs, G, D],
    colour: 0,
    form: 'halftime',
    bassPattern: 'wobble-dubstep',
    drumGroove: 'dubstep-heavy',
    harmonyStyle: 'flute-counter',
    leadStyle: 'razor-lead',
    kit: { kick: 'dubstep-heavy', snare: 'dubstep', clap: 'wide', hatStyle: '808', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'yeti-growl', credit: 'BAJO (Yeti Formant Wobble)', level: 1.0, sidechain: 0.74,
        fx: [
          { type: 'saturator', params: { drive: 0.52, warmth: 0.24, mix: 0.60, output: 1.4 } },
          { type: 'comb', params: { freq: 148, feedback: 44, mix: 24 } },
          { type: 'multiband', params: { crossLow: 145, crossHigh: 2500, loThresh: -18, midThresh: -22, hiThresh: -20, ratio: 4.0, attack: 6, release: 90 } },
          { type: 'imager', params: { width: 130, monoBelow: 135 } },
        ],
      },
      harmony: {
        engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)', level: 0.66, pan: -0.10, verbSend: 0.46, delaySend: 0.40, sidechain: 0.34,
        fx: [
          { type: 'exciter', params: { freq: 3600, amount: 0.45, blend: 0.34, tone: 9200, character: 2.5 } },
          { type: 'ensemble', params: { rate: 0.45, depth: 0.42, width: 88, mix: 34 } },
        ],
      },
      lead: {
        engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Razor Glitch Synth)', level: 0.58, pan: 0.14, verbSend: 0.32, delaySend: 0.36, sidechain: 0.50,
        fx: [
          { type: 'saturator', params: { drive: 0.58, warmth: 0.18, mix: 0.62, output: 1.0 } },
          { type: 'phaser', params: { rate: 0.55, depth: 0.52, center: 1400, stages: 6, feedback: 40, mix: 36 } },
          { type: 'exciter', params: { freq: 3000, amount: 0.60, blend: 0.42, tone: 8800, character: 3.5 } },
        ],
      },
      pad: {
        engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)', level: 0.52, verbSend: 0.52, sidechain: 0.64,
        fx: [
          { type: 'gater', params: { division: 2, depth: 0.78 } },
          { type: 'imager', params: { width: 146, monoBelow: 180 } },
        ],
      },
      uniqueSolo: {
        engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Gate)', level: 0.90, verbSend: 0.28, delaySend: 0.32, sidechain: 0.45,
        fx: [
          { type: 'saturator', params: { drive: 0.54, warmth: 0.22, mix: 0.58, output: 1.2 } },
          { type: 'comb', params: { freq: 192, feedback: 48, mix: 26 } },
        ],
      },
    },
    scene: 'shards',
    hueBias: 268,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'PurestDrive', driveAmt: 0.64, widthAmt: 0.68, drumSlam: 0.34, pumpDepth: 0.84 },
    drummerCredit: 'Marcus (Half-Time Sub Smash)',
  },
  {
    id: 'vyra-melodic',
    name: 'VYRA: Lights On',
    family: 'VYRA Set',
    tagline: 'Future rave & melodic bass — huge emotional builds, clean punchy drops, visor key hues.',
    stylePackId: 'edm-festival',
    repoProgressions: ['epic-minor', 'future-bass', 'cinematic-min', 'prog-house'],
    clubCharts: [
      { name: 'Lights On Anthem', chart: 'i | bVI | bIII | bVII' },
      { name: 'Main Stage Rave', chart: 'bVImaj9 | bVII | i9 | bIII' },
    ],
    bpm: [128, 144],
    defaultBpm: 132,
    swing: 0.0,
    halfTime: false,
    scales: ['minor', 'harmonic-minor'],
    tonics: [F, G, D, A, Eb],
    colour: 2,
    form: 'anthem',
    bassPattern: 'rolling-16',
    drumGroove: 'four-floor',
    harmonyStyle: 'supersaw-swell',
    leadStyle: 'vyra-soar',
    kit: { kick: 'anthem', snare: 'anthem', clap: 'wide', rumble: 0.24, hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Melodic Rave Bass)', level: 0.98, sidechain: 0.78,
        fx: [{ type: 'saturator', params: { drive: 0.38, warmth: 0.20, mix: 0.46, output: 0.8 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Supersaw Wall)', level: 0.58, verbSend: 0.42, delaySend: 0.34, sidechain: 0.76,
        fx: [
          { type: 'multiband', params: { crossLow: 180, crossHigh: 2800, loThresh: -22, midThresh: -22, hiThresh: -20, ratio: 3.4, attack: 8, release: 120 } },
          { type: 'exciter', params: { freq: 3600, amount: 0.50, blend: 0.36, tone: 9400, character: 2.6 } },
          { type: 'imager', params: { width: 145, monoBelow: 160 } },
        ],
      },
      lead: {
        engine: 'volta', preset: 'volta-super-monolith', credit: 'VOLTA (Dual-Era Monolith)', level: 0.56, pan: 0.08, verbSend: 0.40, delaySend: 0.40, sidechain: 0.50,
        fx: [
          { type: 'saturator', params: { drive: 0.40, warmth: 0.16, mix: 0.44, output: 0.6 } },
          { type: 'exciter', params: { freq: 3400, amount: 0.46, blend: 0.34, tone: 9000, character: 2.4 } },
        ],
      },
      pad: {
        engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)', level: 0.64, verbSend: 0.56, sidechain: 0.70,
        fx: [{ type: 'gater', params: { division: 2, depth: 0.58 } }],
      },
      uniqueSolo: { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Prophet-5 Rev 1 Brass)', level: 0.62, verbSend: 0.46, delaySend: 0.36, sidechain: 0.32 },
    },
    scene: 'stage',
    hueBias: 302,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.58, widthAmt: 0.72, drumSlam: 0.28, pumpDepth: 0.84 },
    drummerCredit: 'VYRA · MEKA Pulse Kit',
  },
];

export const PULSE_STYLE_MAP: Record<PulseStyleId, PulseStyleDef> = Object.fromEntries(
  PULSE_STYLES.map((s) => [s.id, s]),
) as Record<PulseStyleId, PulseStyleDef>;

export function pulseStyleById(id: string | undefined): PulseStyleDef {
  return PULSE_STYLE_MAP[id as PulseStyleId] ?? PULSE_STYLES[0];
}
