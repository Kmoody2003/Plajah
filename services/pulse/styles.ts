// Pulse 8.3 — Master Electronic & EDM Style Registry (spec §3.1).
//
// Single source of truth for the broadcast schedule, track composer, renderer, visuals, and UI.
// Every style wires directly into Plajah's real Chora instruments (BAJO, ONDA, AURA, VOLTA, LYRA,
// VELA, MEKA), Chora Direct StylePacks, Chora's chord/progression repo, Airwindows WASM inserts,
// and The Pressing mastering chain.

import type { PulseKitSpec } from './pulseKit';
import { MODERN_EDM_STYLES } from './stylesModern';
import { WIDE_STYLES } from './stylesWide';

export type PulseStyleId =
  | 'deep-house'
  | 'tech-house'
  | 'afro-house'
  | 'french-house'
  | 'piano-house'
  | 'latin-house'
  | 'brazilian-bass'
  | 'organic-house'
  | 'chicago-acid'
  | 'tokyo-deep'
  | 'sa-3step'
  | 'melodic-techno'
  | 'peak-techno'
  | 'trance'
  | 'liquid-dnb'
  | 'future-bass'
  | 'uk-garage'
  | 'amapiano'
  | 'booty-bass'
  | 'dubstep-wobble'
  | 'riddim'
  | 'uk-grime'
  | 'glitchcore'
  | 'trap-festival'
  | 'hardstyle'
  | 'vyra-melodic'
  // Modern 2020s EDM expansion (stylesModern.ts)
  | 'stutter-house'
  | 'hard-techno'
  | 'psytrance'
  | 'neurofunk'
  | 'jungle'
  | 'jersey-club'
  | 'footwork-ghettotech'
  | 'apex-ritual'
  // The wider palette (stylesWide.ts)
  | 'boom-bap'
  | 'trap-soul'
  | 'neo-soul'
  | 'rock-drive'
  | 'jazz-club'
  | 'dark-house'
  | 'anime-jpop'
  | 'kpop'
  | 'tribal-techno'
  | 'reggaeton'
  | 'afrobeats'
  | 'funk-disco';

/** The synth seats, plus the channel basses (services/fast/channelBass.ts): the physical upright,
 *  GRAVIS electric bass and KLASMA glitch bass. A channel-bass seat keeps the style's own seat as
 *  `fallback` for renderers that can't load that engine. */
export type PulseSynthEngine =
  | 'bajo'
  | 'onda'
  | 'aura'
  | 'volta'
  | 'lyra'
  | 'vela'
  | 'upright'
  | 'gravis'
  | 'klasma'
  | 'fulgur'
  | 'clavis'
  | 'elektra'
  | 'modular'
  | 'tonos'
  | 'arco'
  | 'cornu'
  | 'aulos';
export type PulseFormId = 'club' | 'anthem' | 'roller' | 'hypnotic' | 'halftime';
export type PulseSceneId = 'tunnel' | 'grid' | 'bloom' | 'shards' | 'waveform' | 'stage' | 'mandala' | 'plasma';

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
    | 'tape'
    // Chora's Rig Rack (fx/rigRack.ts, params = a named rig) and a modular FX ensemble
    // (instruments/modular/fxDevice.ts, params = its preset): studio tier only.
    | 'rigrack'
    | 'modular';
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
  /** A channel-bass seat (upright/gravis/klasma): the style's own seat, played when that engine
   *  can't be loaded (TV-native tier, a build without it). */
  fallback?: SeatRecipe;
  /** Channel engines only (KLASMA/GRAVIS/FULGUR): raw [paramId, value] set after the preset. */
  engineParams?: Array<[number, number]>;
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
    | 'afro-rolling'
    | 'french-slap'
    | 'brazilian-octave'
    | 'sa-3step-sub'
    | 'rolling-16'
    | 'acid-303'
    | 'reese-glide'
    | 'sub-halftime'
    | 'ukg-skip'
    | 'log-drum'
    | 'trance-offbeat'
    | 'booty-808'
    | 'wobble-dubstep'
    | 'riddim-chop'
    | 'grime-eski'
    | 'glitch-stutter'
    | 'hardstyle-reverse'
    | 'walking-jazz'
    | 'rock-eighths'
    | 'boom-bap-sub'
    | '808-glide'
    | 'dembow-bass'
    | 'pop-octave'
    | 'neo-soul-slide'
    | 'psy-kbbb'
    | 'disco-octave'
    | 'jersey-bounce'
    | 'footwork-rubber';
  /** Drum groove archetype. */
  drumGroove:
    | 'four-floor'
    | 'afro-tribal'
    | 'latin-clave'
    | 'french-disco'
    | 'piano-909'
    | 'sa-3step'
    | 'techno-drive'
    | 'dnb-roller'
    | 'halftime-trap'
    | 'ukg-2step'
    | 'amapiano-log'
    | 'booty-808'
    | 'dubstep-heavy'
    | 'riddim-stomp'
    | 'grime-eski'
    | 'glitch-break'
    | 'hardstyle-tok';
  /** Chord comping / stab rhythm style. */
  harmonyStyle:
    | 'house-stabs'
    | 'piano-riff'
    | 'latin-montuno'
    | 'french-funk'
    | 'supersaw-swell'
    | 'deadmau-pluck'
    | 'rhodes-wash'
    | 'acid-stabs'
    | 'ukg-organ'
    | 'amapiano-keys'
    | 'flute-counter'
    | 'razor-stabs'
    | 'jazz-comp'
    | 'rock-power'
    | 'soul-keys'
    | 'pop-piano-drive'
    | 'boom-bap-chop'
    | 'dembow-plucks'
    | 'braam-stabs';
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
  /**
   * How the record is mixed. 'club' (default): kick-locked pumping with a fixed minimum depth,
   * risers, sub drops and downlifters. 'pop': lighter pumping, risers kept. 'band': a played record
   * (soul, jazz, rock, funk, boom-bap): no forced pump, the lead never ducks, no club ear candy.
   */
  mix?: 'club' | 'pop' | 'band';
  mastering: PulseMasteringRecipe;
  /** Session Band drummer persona credit for the showcase lower-third. */
  drummerCredit: string;
}

const C = 0, D = 2, Eb = 3, E = 4, F = 5, Fs = 6, G = 7, Ab = 8, A = 9, Bb = 10, B = 11;

const EDM_STYLES: readonly PulseStyleDef[] = [
  {
    id: 'deep-house',
    name: 'Deep House',
    family: 'Global House',
    tagline: 'Velvet Chorus Rhodes 9ths, rolling round sub, midnight sax breaks & swung 909 pocket.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['house', 'neo-soul', 'lofi', 'prog-house'],
    clubCharts: [
      { name: 'Velvet Dorian Vamp', chart: 'i9 | i9 | iv9 | bVII13' },
      { name: 'Midnight Rhodes Lift', chart: 'i9 | bVImaj9 | iv9 | v7' },
      { name: 'Kerri 1996 Deep Glide', chart: 'i9 | bIIImaj9 | iv9 | bVII9' },
      { name: 'Larry Heard Nocturne', chart: 'ii9 | V13 | Imaj9 | vi9' },
    ],
    bpm: [118, 124],
    defaultBpm: 122,
    swing: 0.15,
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
        engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Sub Organ)', level: 0.96, sidechain: 0.65,
        fx: [{ type: 'tape', params: { drive: 0.28, bump: 3.5, bumpFreq: 75, wow: 0.05, flutter: 0.04, tone: 9000, hiss: 0, mix: 55 } }],
      },
      harmony: {
        engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Suitcase Autopan)", level: 0.68, pan: -0.10, verbSend: 0.36, delaySend: 0.24, sidechain: 0.54,
        fx: [{ type: 'ensemble', params: { rate: 0.45, depth: 0.40, width: 85, mix: 36 } }],
      },
      lead: { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Deep Lead)', level: 0.54, pan: 0.14, verbSend: 0.32, delaySend: 0.34, sidechain: 0.42 },
      pad: { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (1977 Warm Sunset)', level: 0.52, verbSend: 0.48, delaySend: 0.14, sidechain: 0.62 },
      uniqueSolo: { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Noir Jazz Tenor Sax)', level: 0.70, pan: 0.06, verbSend: 0.48, delaySend: 0.30, sidechain: 0.22 },
    },
    scene: 'bloom',
    hueBias: 278,
    mastering: { eraId: 'e1972', engineerId: 'ray', airwindowsDrive: 'ToTape6', driveAmt: 0.42, widthAmt: 0.62, drumSlam: 0.12, pumpDepth: 0.68 },
    drummerCredit: 'Marcus (Pocket 909)',
  },
  {
    id: 'afro-house',
    name: 'Afro House / Keinemusik',
    family: 'Global House',
    tagline: 'Hypnotic tribal shakers & congas, wooden marimbas, rolling sub & Berlin-to-Joburg sunset warmth.',
    stylePackId: 'edm-amapiano',
    repoProgressions: ['amapiano', 'afroswing', 'house', 'neo-soul'],
    clubCharts: [
      { name: 'Keinemusik Sunset Lock', chart: 'i9 | i9 | bVImaj9 | iv9' },
      { name: 'Black Coffee Midnight', chart: 'i9 | bVII13 | bVImaj9 | v7' },
      { name: 'Tulum Drum Ritual', chart: 'i9 | iv9 | i9 | bVII9' },
    ],
    bpm: [118, 123],
    defaultBpm: 120,
    swing: 0.15,
    halfTime: false,
    scales: ['dorian', 'minor'],
    tonics: [F, G, D, A, C],
    colour: 3,
    form: 'club',
    bassPattern: 'afro-rolling',
    drumGroove: 'afro-tribal',
    harmonyStyle: 'amapiano-keys',
    leadStyle: 'liquid-motif',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'log' },
    seats: {
      bass: { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg Deep Log Bass)', level: 0.96, sidechain: 0.56 },
      harmony: { engine: 'tonos', preset: 'tonos-mande-griot-kora', credit: 'TONOS (Griot Calabash Kora)', level: 0.62, pan: -0.10, verbSend: 0.34, delaySend: 0.32, sidechain: 0.46 },
      lead: { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (Afro Marimba Lead)', level: 0.58, pan: 0.14, verbSend: 0.36, delaySend: 0.38, sidechain: 0.36 },
      pad: { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Sunset Solina)', level: 0.52, verbSend: 0.48, delaySend: 0.16, sidechain: 0.52 },
      uniqueSolo: { engine: 'vela', preset: 'vela-edm-afro-log-marimba', credit: 'VELA (Afro Log Marimba)', level: 0.70, pan: 0.04, verbSend: 0.46, delaySend: 0.36, sidechain: 0.22 },
    },
    scene: 'bloom',
    hueBias: 36,
    mastering: { eraId: 'e1972', engineerId: 'ray', airwindowsDrive: 'ToTape6', driveAmt: 0.40, widthAmt: 0.66, drumSlam: 0.16, pumpDepth: 0.62 },
    drummerCredit: 'Amara (Tribal Shaker)',
  },
  {
    id: 'french-house',
    name: 'French Touch / Filter',
    family: 'Global House',
    tagline: 'Paris 6-stage Small Stone phaser sweeps, Nile funk guitar chops, disco slap bass & SSL pump.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['house', 'neo-soul', 'prog-house'],
    clubCharts: [
      { name: 'Roulé Filter Loop', chart: 'ii9 | V13 | Imaj9 | vi9' },
      { name: 'Stardust Midnight Lift', chart: 'IVmaj9 | V13 | iii7 | vi9' },
      { name: 'Crydamoure Disco Funk', chart: 'i9 | bVII13 | bVImaj9 | V7' },
    ],
    bpm: [120, 126],
    defaultBpm: 123,
    swing: 0.16,
    halfTime: false,
    scales: ['dorian', 'major', 'minor'],
    tonics: [D, G, A, F, E],
    colour: 3,
    form: 'club',
    bassPattern: 'french-slap',
    drumGroove: 'french-disco',
    harmonyStyle: 'french-funk',
    leadStyle: 'melodic-hook',
    kit: { kick: 'club', snare: 'tight', clap: 'wide', hatStyle: '909', percStyle: 'membrane' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Paris Slap Disco Sub)', level: 0.98, sidechain: 0.74,
        fx: [{ type: 'saturator', params: { drive: 0.34, warmth: 0.24, mix: 0.42, output: 0.6 } }],
      },
      harmony: { engine: 'lyra', preset: 'lyra-funk-chop', credit: 'LYRA (Paris Funk Guitar Chop)', level: 0.64, pan: -0.14, verbSend: 0.26, delaySend: 0.26, sidechain: 0.72 },
      lead: { engine: 'aura', preset: 'aura-oxygene-phaser', credit: 'AURA (Small Stone Filter Lead)', level: 0.56, pan: 0.14, verbSend: 0.34, delaySend: 0.36, sidechain: 0.64 },
      pad: { engine: 'aura', preset: 'aura-cerrone-disco-77', credit: "AURA ('77 Paris Disco Strings)", level: 0.54, verbSend: 0.46, delaySend: 0.18, sidechain: 0.76 },
      uniqueSolo: { engine: 'lyra', preset: 'lyra-62-strat-quack', credit: "LYRA ('62 Nile Funk Strat)", level: 0.70, pan: 0.06, verbSend: 0.42, delaySend: 0.32, sidechain: 0.30 },
    },
    scene: 'stage',
    hueBias: 338,
    mastering: { eraId: 'e1997', engineerId: 'ray', airwindowsDrive: 'Tube2', driveAmt: 0.46, widthAmt: 0.66, drumSlam: 0.22, pumpDepth: 0.84 },
    drummerCredit: 'Chloé (Paris 909 Pump)',
  },
  {
    id: 'piano-house',
    name: 'Italo / UK Piano House',
    family: 'Global House',
    tagline: 'Euphoric 90s bright grand piano riffs, driving 909 open hats, warm organ sub & hands-up joy.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['house', 'prog-house', 'optimistic-axis', 'epic-minor'],
    clubCharts: [
      { name: '90s Hacienda Euphoria', chart: 'vi9 | IVmaj9 | Imaj9 | V' },
      { name: 'Italo Piano Anthem', chart: 'i9 | bVImaj9 | bIIImaj9 | bVII13' },
      { name: 'UK Piano Sunrise', chart: 'ii9 | V13 | Imaj9 | vi7' },
    ],
    bpm: [122, 128],
    defaultBpm: 125,
    swing: 0.12,
    halfTime: false,
    scales: ['minor', 'major', 'dorian'],
    tonics: [A, F, G, C, D],
    colour: 2,
    form: 'anthem',
    bassPattern: 'house-bounce',
    drumGroove: 'piano-909',
    harmonyStyle: 'piano-riff',
    leadStyle: 'melodic-hook',
    kit: { kick: 'club', snare: 'anthem', clap: 'wide', hatStyle: '909', percStyle: 'membrane' },
    seats: {
      bass: { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Organ Sub)', level: 0.96, sidechain: 0.72 },
      harmony: { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Fazioli F308 Italian Grand)', level: 0.70, pan: -0.08, verbSend: 0.36, delaySend: 0.28, sidechain: 0.62 },
      lead: { engine: 'elektra', preset: 'cp70-electric-grand', credit: 'ELEKTRA (Yamaha CP-70 Grand)', level: 0.56, pan: 0.12, verbSend: 0.38, delaySend: 0.36, sidechain: 0.48 },
      pad: { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Full Anthem Strings)', level: 0.54, verbSend: 0.48, delaySend: 0.18, sidechain: 0.66 },
      uniqueSolo: { engine: 'clavis', preset: 'b3-gospel-full', credit: 'CLAVIS (Hammond B3 Gospel Shout)', level: 0.72, verbSend: 0.48, delaySend: 0.30, sidechain: 0.24 },
    },
    scene: 'stage',
    hueBias: 48,
    mastering: { eraId: 'now', engineerId: 'nova', airwindowsDrive: 'Mojo', driveAmt: 0.48, widthAmt: 0.70, drumSlam: 0.24, pumpDepth: 0.78 },
    drummerCredit: 'Marcus (Hacienda 909)',
  },
  {
    id: 'latin-house',
    name: 'Latin / Tropical House',
    family: 'Global House',
    tagline: '3-2 clave & rolling congas, Spanish nylon guitar, offbeat montuno piano & Latin brass horns.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['andalusian', 'house', 'neo-soul'],
    clubCharts: [
      { name: 'Havana 3-2 Montuno', chart: 'i9 | bVII | bVI | V7' },
      { name: 'Ibiza Fiesta Groove', chart: 'i9 | iv9 | bVII13 | bIIImaj9' },
      { name: 'Miami Salsa Club', chart: 'i9 | i9 | iv9 | V7' },
    ],
    bpm: [122, 127],
    defaultBpm: 125,
    swing: 0.14,
    halfTime: false,
    scales: ['minor', 'harmonic-minor', 'dorian'],
    tonics: [A, D, G, E, F],
    colour: 2,
    form: 'club',
    bassPattern: 'afro-rolling',
    drumGroove: 'latin-clave',
    harmonyStyle: 'latin-montuno',
    leadStyle: 'melodic-hook',
    kit: { kick: 'club', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'log' },
    seats: {
      bass: { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Ibiza Tumbao Sub)', level: 0.96, sidechain: 0.62 },
      harmony: { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Havana Montuno Grand)', level: 0.66, pan: -0.14, verbSend: 0.30, delaySend: 0.26, sidechain: 0.50 },
      lead: { engine: 'cornu', preset: 'cornu-concert-trumpet', credit: 'CORNU (Latin Concert Trumpet)', level: 0.62, pan: 0.12, verbSend: 0.38, delaySend: 0.34, sidechain: 0.36 },
      pad: { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Tropical Sunset)', level: 0.48, verbSend: 0.46, delaySend: 0.16, sidechain: 0.58 },
      uniqueSolo: { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Velvet Bossa Flugelhorn)', level: 0.72, pan: 0.04, verbSend: 0.48, delaySend: 0.32, sidechain: 0.20 },
    },
    scene: 'bloom',
    hueBias: 18,
    mastering: { eraId: 'now', engineerId: 'ray', airwindowsDrive: 'ToTape6', driveAmt: 0.44, widthAmt: 0.66, drumSlam: 0.20, pumpDepth: 0.70 },
    drummerCredit: 'Amara (3-2 Clave & Congas)',
  },
  {
    id: 'brazilian-bass',
    name: 'Brazilian Bass / Slap',
    family: 'Global House',
    tagline: 'São Paulo minimalist dark groove, signature octave-jumping slap sub-bass & hypnotic dark plucks.',
    stylePackId: 'edm-tech-house',
    repoProgressions: ['house', 'phrygian', 'epic-minor'],
    clubCharts: [
      { name: 'São Paulo Dark Slap', chart: 'i7 | i7 | bVI | bVII' },
      { name: 'Rio Afterdark Lock', chart: 'i7 | bII | i7 | bVII' },
      { name: 'Minimal Slap Bounce', chart: 'i7 | bVI | iv7 | V7' },
    ],
    bpm: [122, 126],
    defaultBpm: 124,
    swing: 0.10,
    halfTime: false,
    scales: ['minor', 'phrygian', 'harmonic-minor'],
    tonics: [F, G, E, D, A],
    colour: 1,
    form: 'club',
    bassPattern: 'brazilian-octave',
    drumGroove: 'four-floor',
    harmonyStyle: 'house-stabs',
    leadStyle: 'melodic-hook',
    kit: { kick: 'club', snare: 'tight', clap: 'club', hatStyle: 'tight', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (São Paulo Slap Sub)', level: 1.0, sidechain: 0.76,
        fx: [{ type: 'saturator', params: { drive: 0.42, warmth: 0.22, mix: 0.48, output: 0.9 } }],
      },
      harmony: { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Minimal Slap Stab)', level: 0.52, pan: -0.14, verbSend: 0.26, delaySend: 0.34, sidechain: 0.64 },
      lead: { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (São Paulo Dark Pluck)', level: 0.56, pan: 0.14, verbSend: 0.32, delaySend: 0.38, sidechain: 0.48 },
      pad: { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Slap Sidechain Pad)', level: 0.48, verbSend: 0.44, sidechain: 0.68 },
      uniqueSolo: { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Rio Intimate Nylon)', level: 0.68, pan: 0.04, verbSend: 0.48, delaySend: 0.34, sidechain: 0.24 },
    },
    scene: 'tunnel',
    hueBias: 144,
    mastering: { eraId: 'now', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.54, widthAmt: 0.64, drumSlam: 0.26, pumpDepth: 0.80 },
    drummerCredit: 'Marcus (São Paulo Slap)',
  },
  {
    id: 'organic-house',
    name: 'Organic / Balearic',
    family: 'Global House',
    tagline: 'Tulum & Ibiza golden hour — pedal harp, nylon guitar, wooden traverso flutes & warm sunset kicks.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['prog-house', 'neo-soul', 'dream-pop', 'house'],
    clubCharts: [
      { name: 'Ibiza Sunset Drift', chart: 'i9 | bVImaj9 | bIIImaj9 | bVII13' },
      { name: 'Tulum Golden Hour', chart: 'iv9 | i9 | bVImaj9 | bVII9' },
      { name: 'Balearic Horizon', chart: 'Imaj9 | vi9 | IVmaj9 | V13' },
    ],
    bpm: [116, 122],
    defaultBpm: 119,
    swing: 0.15,
    halfTime: false,
    scales: ['dorian', 'minor', 'major'],
    tonics: [D, G, F, A, C],
    colour: 3,
    form: 'anthem',
    bassPattern: 'afro-rolling',
    drumGroove: 'afro-tribal',
    harmonyStyle: 'rhodes-wash',
    leadStyle: 'liquid-motif',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'membrane' },
    seats: {
      bass: { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Sunset Velvet Sub)', level: 0.94, sidechain: 0.52 },
      harmony: { engine: 'tonos', preset: 'tonos-aleppo-walnut-oud', credit: 'TONOS (1920 Aleppo Walnut Oud)', level: 0.66, pan: -0.12, verbSend: 0.40, delaySend: 0.30, sidechain: 0.44 },
      lead: { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Sunset Cinema Flute)', level: 0.64, pan: 0.12, verbSend: 0.48, delaySend: 0.38, sidechain: 0.28 },
      pad: { engine: 'arco', preset: 'arco-sul-tasto-film', credit: 'ARCO (Sul Tasto Sunset Strings)', level: 0.56, verbSend: 0.52, delaySend: 0.18, sidechain: 0.52 },
      uniqueSolo: { engine: 'tonos', preset: 'tonos-srinagar-walnut-santoor', credit: 'TONOS (Kashmiri Walnut Santoor)', level: 0.72, verbSend: 0.56, delaySend: 0.38, sidechain: 0.18 },
    },
    scene: 'bloom',
    hueBias: 32,
    mastering: { eraId: 'e1972', engineerId: 'june', airwindowsDrive: 'ToTape6', driveAmt: 0.36, widthAmt: 0.70, drumSlam: 0.12, pumpDepth: 0.58 },
    drummerCredit: 'Amara (Balearic Acoustic)',
  },
  {
    id: 'chicago-acid',
    name: "Chicago Acid / Jackin'",
    family: 'Global House',
    tagline: "1987 Warehouse jackin' 909 swing, dripping TB-303 diode squelch, D6 Clavinet & raw Vox organ.",
    stylePackId: 'edm-techno',
    repoProgressions: ['house', 'phrygian', 'synthwave'],
    clubCharts: [
      { name: 'Warehouse 1987 Acid', chart: 'i7 | i7 | iv7 | i7' },
      { name: "South Side Jackin'", chart: 'i7 | bVII | bVI | V7' },
      { name: 'Phuture Acid Lock', chart: 'i | i | bII | i' },
    ],
    bpm: [122, 128],
    defaultBpm: 125,
    swing: 0.22,
    halfTime: false,
    scales: ['dorian', 'minor', 'phrygian'],
    tonics: [F, G, D, E, C],
    colour: 1,
    form: 'hypnotic',
    bassPattern: 'acid-303',
    drumGroove: 'piano-909',
    harmonyStyle: 'french-funk',
    leadStyle: 'acid-seq',
    kit: { kick: 'club', snare: 'tight', clap: 'club', hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (1987 Acid 303 Squelch)', level: 0.98, sidechain: 0.72,
        fx: [{ type: 'saturator', params: { drive: 0.48, warmth: 0.24, mix: 0.54, output: 0.8 } }],
      },
      harmony: { engine: 'elektra', preset: 'clavinet-d6-autowah', credit: 'ELEKTRA (Clavinet D6 Auto-Wah)', level: 0.58, pan: -0.14, verbSend: 0.28, delaySend: 0.34, sidechain: 0.58 },
      lead: { engine: 'aura', preset: 'aura-arp-acid-303-seq', credit: 'AURA (Acid 303 16th Seq)', level: 0.56, pan: 0.16, verbSend: 0.28, delaySend: 0.40, sidechain: 0.50 },
      pad: { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 Warehouse Poly)', level: 0.48, verbSend: 0.42, sidechain: 0.62 },
      uniqueSolo: { engine: 'clavis', preset: 'vox-continental-65', credit: "CLAVIS ('65 Warehouse Vox Organ)", level: 0.66, pan: 0.04, verbSend: 0.40, delaySend: 0.34, sidechain: 0.30 },
    },
    scene: 'grid',
    hueBias: 74,
    mastering: { eraId: 'e1997', engineerId: 'kaia', airwindowsDrive: 'Tube2', driveAmt: 0.56, widthAmt: 0.60, drumSlam: 0.28, pumpDepth: 0.78 },
    drummerCredit: 'Marcus (Chicago Jackin 909)',
  },
  {
    id: 'tokyo-deep',
    name: 'Tokyo / Shibuya Deep',
    family: 'Global House',
    tagline: 'Soichi Terada & YMO city-night house — glossy 80s Dyno FM tines, neon synths & Kyoto temple bells.',
    stylePackId: 'edm-deep-house',
    repoProgressions: ['neo-soul', 'house', 'lofi', 'dream-pop'],
    clubCharts: [
      { name: 'Shibuya Rain 9ths', chart: 'ii9 | V13 | Imaj9 | vi9' },
      { name: 'Far East Deep Glide', chart: 'IVmaj9 | iii7 | ii9 | Imaj9' },
      { name: 'Ginza Late Night', chart: 'i9 | bVImaj9 | iv9 | bVII13' },
    ],
    bpm: [118, 124],
    defaultBpm: 121,
    swing: 0.14,
    halfTime: false,
    scales: ['dorian', 'major', 'minor'],
    tonics: [F, Eb, G, D, C],
    colour: 3,
    form: 'club',
    bassPattern: 'house-bounce',
    drumGroove: 'four-floor',
    harmonyStyle: 'rhodes-wash',
    leadStyle: 'liquid-motif',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'tight', percStyle: 'membrane' },
    seats: {
      bass: { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Shibuya Sub Organ)', level: 0.94, sidechain: 0.62 },
      harmony: { engine: 'elektra', preset: 'rhodes-dyno-neosoul', credit: 'ELEKTRA (Shibuya Dyno Rhodes)', level: 0.66, pan: -0.10, verbSend: 0.38, delaySend: 0.30, sidechain: 0.50 },
      lead: { engine: 'aura', preset: 'aura-tokyo-79-lead', credit: "AURA ('79 Tokyo Neon Lead)", level: 0.56, pan: 0.14, verbSend: 0.42, delaySend: 0.38, sidechain: 0.38 },
      pad: { engine: 'aura', preset: 'aura-sakamoto-ymo-79', credit: "AURA ('79 YMO Velvet Pad)", level: 0.56, verbSend: 0.50, delaySend: 0.18, sidechain: 0.56 },
      uniqueSolo: { engine: 'tonos', preset: 'tonos-fukuyama-kiri-koto', credit: 'TONOS (Fukuyama Yaki-Sugi Koto)', level: 0.70, verbSend: 0.56, delaySend: 0.38, sidechain: 0.20 },
    },
    scene: 'waveform',
    hueBias: 188,
    mastering: { eraId: 'now', engineerId: 'june', airwindowsDrive: 'PurestDrive', driveAmt: 0.34, widthAmt: 0.70, drumSlam: 0.14, pumpDepth: 0.64 },
    drummerCredit: 'June (Shibuya Hi-Fi)',
  },
  {
    id: 'sa-3step',
    name: 'SA 3-Step / Gqom',
    family: 'Global House',
    tagline: 'Durban & Joburg hypnotic 3-step dotted-eighth kicks, dark menacing sub pressure & ancestral choir breaks.',
    stylePackId: 'edm-amapiano',
    repoProgressions: ['amapiano', 'phrygian', 'afroswing', 'neo-soul'],
    clubCharts: [
      { name: 'Durban 3-Step Ritual', chart: 'i9 | i9 | bVImaj9 | v7' },
      { name: 'Joburg Dark Sunset', chart: 'i9 | bII | i9 | bVII9' },
      { name: 'Soweto Deep 3-Step', chart: 'i9 | iv9 | bVImaj9 | bVII13' },
    ],
    bpm: [116, 123],
    defaultBpm: 119,
    swing: 0.18,
    halfTime: false,
    scales: ['dorian', 'phrygian', 'minor'],
    tonics: [F, G, D, E, C],
    colour: 3,
    form: 'club',
    bassPattern: 'sa-3step-sub',
    drumGroove: 'sa-3step',
    harmonyStyle: 'amapiano-keys',
    leadStyle: 'liquid-motif',
    kit: { kick: 'deep', snare: 'tight', clap: 'club', hatStyle: 'dusty', percStyle: 'log' },
    seats: {
      bass: { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg 3-Step Sub)', level: 1.0, sidechain: 0.54 },
      harmony: { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Soweto Deep Rhodes)', level: 0.64, pan: -0.10, verbSend: 0.38, delaySend: 0.28, sidechain: 0.46 },
      lead: { engine: 'vela', preset: 'javanese-bonang-kettle', credit: 'VELA (Hypnotic Metal Perc)', level: 0.56, pan: 0.14, verbSend: 0.36, delaySend: 0.36, sidechain: 0.36 },
      pad: { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Dark Joburg Haze)', level: 0.52, verbSend: 0.48, delaySend: 0.18, sidechain: 0.56 },
      uniqueSolo: { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Ancestral Mist Choir)', level: 0.72, verbSend: 0.58, delaySend: 0.28, sidechain: 0.24 },
    },
    scene: 'shards',
    hueBias: 26,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.50, widthAmt: 0.64, drumSlam: 0.24, pumpDepth: 0.68 },
    drummerCredit: 'Amara (Durban 3-Step)',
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
        engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)', level: 0.50, pan: -0.14, verbSend: 0.24, delaySend: 0.36, sidechain: 0.58,
        fx: [{ type: 'chorus', params: { rate: 0.75, depth: 0.45, spread: 0.75, mix: 34 } }],
      },
      lead: {
        engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Hyper Acid)', level: 0.48, pan: 0.18, verbSend: 0.22, delaySend: 0.38, sidechain: 0.45,
        fx: [
          { type: 'saturator', params: { drive: 0.44, warmth: 0.18, mix: 0.50, output: 0.6 } },
          { type: 'exciter', params: { freq: 3400, amount: 0.44, blend: 0.32, tone: 8500, character: 2.0 } },
        ],
      },
      pad: { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Sidechain Pump Pad)', level: 0.50, verbSend: 0.44, sidechain: 0.66 },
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
        engine: 'onda', preset: 'Dark Cinema Tension Gate', credit: 'ONDA (Dark Cinema Tension Gate)', level: 0.54, verbSend: 0.52, sidechain: 0.72,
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
      bass: { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Uplifting Trance Saw)', level: 0.94, sidechain: 0.76 },
      harmony: {
        engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Classic Trance Gate Saw)', level: 0.58, pan: -0.06, verbSend: 0.44, delaySend: 0.36, sidechain: 0.72,
        fx: [
          { type: 'exciter', params: { freq: 3800, amount: 0.48, blend: 0.36, tone: 9500, character: 2.5 } },
          { type: 'imager', params: { width: 142, monoBelow: 160 } },
        ],
      },
      lead: {
        engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Anthem Hypersaw)', level: 0.56, pan: 0.08, verbSend: 0.40, delaySend: 0.44, sidechain: 0.52,
        fx: [{ type: 'exciter', params: { freq: 3400, amount: 0.46, blend: 0.34, tone: 9000, character: 2.2 } }],
      },
      pad: {
        engine: 'vela', preset: 'vela-edm-trance-shimmer-pad', credit: 'VELA (Euphoric Trance Glass Pad)', level: 0.66, verbSend: 0.58, sidechain: 0.70,
        fx: [{ type: 'gater', params: { division: 2, depth: 0.60 } }],
      },
      uniqueSolo: { engine: 'arco', preset: 'arco-solo-violin', credit: 'ARCO (Soaring Solo Violin)', level: 0.66, verbSend: 0.54, delaySend: 0.36, sidechain: 0.20 },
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
        engine: 'bajo', preset: 'liquid-dnb-butter-sub', credit: 'BAJO (Liquid Butter Reese)', level: 0.96, sidechain: 0.50,
        fx: [
          { type: 'phaser', params: { rate: 0.32, depth: 0.52, center: 620, stages: 6, feedback: 34, mix: 32 } },
          { type: 'saturator', params: { drive: 0.34, warmth: 0.22, mix: 0.42, output: 0.5 } },
          { type: 'imager', params: { width: 132, monoBelow: 120 } },
        ],
      },
      harmony: {
        engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Liquid Suitcase)", level: 0.66, pan: -0.10, verbSend: 0.42, delaySend: 0.28, sidechain: 0.38,
        fx: [{ type: 'ensemble', params: { rate: 0.42, depth: 0.42, width: 90, mix: 34 } }],
      },
      lead: { engine: 'onda', preset: 'Neo-Soul Broken Harp Arp', credit: 'ONDA (Liquid Broken Harp)', level: 0.50, pan: 0.14, verbSend: 0.40, delaySend: 0.38, sidechain: 0.32 },
      pad: { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)', level: 0.62, verbSend: 0.54, sidechain: 0.46 },
      uniqueSolo: { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (Liquid Soul Alto Sax)', level: 0.68, verbSend: 0.52, delaySend: 0.34, sidechain: 0.22 },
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
      // Minor-key future bass, so minor songs get charts written for a minor tonic.
      { name: 'Midnight Supersaw', chart: 'i9 | bVImaj9 | bIIImaj9 | bVII' },
      { name: 'Glass Heart', chart: 'bVImaj9 | bVII | i9 | v7' },
      { name: 'Rainy Signal', chart: 'i9 | iv9 | bVIImaj7 | bIIImaj9' },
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
        engine: 'bajo', preset: 'future-bass-wide-subsaw', credit: 'BAJO (Future Bass Wide Sub-Saw)', level: 0.96, sidechain: 0.72,
        fx: [{ type: 'saturator', params: { drive: 0.36, warmth: 0.24, mix: 0.48, output: 0.8 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Future Bass Lush Swell)', level: 0.60, verbSend: 0.42, delaySend: 0.30, sidechain: 0.78,
        fx: [
          { type: 'multiband', params: { crossLow: 180, crossHigh: 2800, loThresh: -22, midThresh: -22, hiThresh: -20, ratio: 3.4, attack: 8, release: 120 } },
          { type: 'exciter', params: { freq: 3800, amount: 0.48, blend: 0.36, tone: 9600, character: 2.5 } },
          { type: 'imager', params: { width: 145, monoBelow: 160 } },
        ],
      },
      lead: { engine: 'onda', preset: 'Future Bass Crystal Sparkle Arp', credit: 'ONDA (Future Crystal Sparkle Arp)', level: 0.54, pan: 0.14, verbSend: 0.42, delaySend: 0.42, sidechain: 0.45 },
      pad: { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)', level: 0.56, verbSend: 0.48, sidechain: 0.62 },
      uniqueSolo: { engine: 'vela', preset: 'vela-arp-future-chime', credit: 'VELA (Future Sparkle Chime)', level: 0.62, verbSend: 0.48, delaySend: 0.44, sidechain: 0.30 },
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
      bass: { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (UKG 2-Step Bounce Organ)', level: 0.96, sidechain: 0.60 },
      harmony: { engine: 'onda', preset: 'UKG 2-Step Shuffle Gate Organ', credit: 'ONDA (UKG Shuffle Gate Organ)', level: 0.56, pan: -0.12, verbSend: 0.30, delaySend: 0.34, sidechain: 0.52 },
      lead: { engine: 'elektra', preset: 'rhodes-dyno-neosoul', credit: 'ELEKTRA (South London Dyno EP)', level: 0.56, pan: 0.14, verbSend: 0.34, delaySend: 0.28, sidechain: 0.42 },
      pad: { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Poly)', level: 0.50, verbSend: 0.44, sidechain: 0.55 },
      uniqueSolo: { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (South London Alto Sax)', level: 0.62, verbSend: 0.38, delaySend: 0.34, sidechain: 0.30 },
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
      bass: { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Amapiano Deep Log Drum)', level: 1.0, sidechain: 0.42 },
      harmony: { engine: 'elektra', preset: 'rhodes-velvet-lofi', credit: 'ELEKTRA (Joburg Velvet Rhodes)', level: 0.66, pan: -0.08, verbSend: 0.36, delaySend: 0.26, sidechain: 0.42 },
      lead: { engine: 'tonos', preset: 'tonos-kora', credit: 'TONOS (West African Kora)', level: 0.52, pan: 0.16, verbSend: 0.34, delaySend: 0.36, sidechain: 0.35 },
      pad: { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 ARP Solina)', level: 0.50, verbSend: 0.46, sidechain: 0.45 },
      uniqueSolo: { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Joburg Tenor Sax)', level: 0.66, verbSend: 0.44, delaySend: 0.36, sidechain: 0.20 },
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
        engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz 808 Punch Master)', level: 1.0, sidechain: 0.56,
        fx: [
          { type: 'saturator', params: { drive: 0.48, warmth: 0.28, mix: 0.62, output: 1.4 } },
          { type: 'imager', params: { width: 100, monoBelow: 145 } },
        ],
      },
      harmony: {
        engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Miami Rave Stabs)', level: 0.54, pan: -0.14, verbSend: 0.24, delaySend: 0.34, sidechain: 0.58,
        fx: [
          { type: 'saturator', params: { drive: 0.54, warmth: 0.18, mix: 0.56, output: 0.8 } },
          { type: 'chorus', params: { rate: 0.85, depth: 0.58, spread: 0.85, mix: 42 } },
          { type: 'exciter', params: { freq: 3200, amount: 0.54, blend: 0.38, tone: 8800, character: 3.0 } },
        ],
      },
      lead: {
        engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Breath Attack Trap Flute)', level: 0.68, pan: 0.10, verbSend: 0.44, delaySend: 0.38, sidechain: 0.28,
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
      uniqueSolo: { engine: 'cornu', preset: 'cornu-trap-brass-hits', credit: 'CORNU (Trunk Brass Staccato)', level: 0.70, verbSend: 0.50, delaySend: 0.36, sidechain: 0.20 },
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
        engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Tearout Ruin Monster)', level: 1.0, sidechain: 0.74,
        fx: [
          { type: 'saturator', params: { drive: 0.52, warmth: 0.24, mix: 0.60, output: 1.4 } },
          { type: 'comb', params: { freq: 148, feedback: 44, mix: 24 } },
          { type: 'multiband', params: { crossLow: 145, crossHigh: 2500, loThresh: -18, midThresh: -22, hiThresh: -20, ratio: 4.0, attack: 6, release: 90 } },
          { type: 'imager', params: { width: 130, monoBelow: 135 } },
        ],
      },
      harmony: {
        engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Haunted Cinema Flute)', level: 0.66, pan: -0.10, verbSend: 0.46, delaySend: 0.40, sidechain: 0.34,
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
        engine: 'aura', preset: 'aura-gate-cyber-ring-strobe', credit: 'AURA (Cyber Ring-Mod Strobe)', level: 0.52, verbSend: 0.52, sidechain: 0.64,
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
    id: 'riddim',
    name: 'Riddim / Trench',
    family: 'Riddim',
    tagline: 'Hypnotic swung quarter-note trench stomp, FM frog croaks, vowel-chop bass & fakeout drops.',
    stylePackId: 'edm-dubstep',
    repoProgressions: ['phrygian', 'drill', 'trap-minor', 'epic-minor'],
    clubCharts: [
      { name: 'Trench Stomp Lock', chart: 'i | i | i | bII' },
      { name: 'Subterranean Wonk', chart: 'i | bII | i | bVII' },
    ],
    bpm: [140, 150],
    defaultBpm: 145,
    swing: 0.14,
    halfTime: true,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [E, F, Fs, G, D],
    colour: 0,
    form: 'halftime',
    bassPattern: 'riddim-chop',
    drumGroove: 'riddim-stomp',
    harmonyStyle: 'razor-stabs',
    leadStyle: 'razor-lead',
    kit: { kick: 'dubstep-heavy', snare: 'dubstep', clap: 'wide', hatStyle: '808', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'riddim-vowel-chop', credit: 'BAJO (Riddim Vowel Chop)', level: 1.0, sidechain: 0.78,
        fx: [{ type: 'saturator', params: { drive: 0.56, warmth: 0.24, mix: 0.60, output: 1.2 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Trench Metallic Stabs)', level: 0.56, pan: -0.14, verbSend: 0.34, delaySend: 0.36, sidechain: 0.62,
      },
      lead: {
        engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Trench FM Growl)', level: 0.62, pan: 0.12, verbSend: 0.28, delaySend: 0.34, sidechain: 0.48,
      },
      pad: {
        engine: 'volta', preset: 'volta-gate-cyberpunk-wavefold', credit: 'VOLTA (Cyber Wavefold Strobe)', level: 0.48, verbSend: 0.48, sidechain: 0.66,
      },
      uniqueSolo: { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Solo)', level: 0.88, verbSend: 0.28, delaySend: 0.34, sidechain: 0.42 },
    },
    scene: 'shards',
    hueBias: 155,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'PurestDrive', driveAmt: 0.62, widthAmt: 0.68, drumSlam: 0.36, pumpDepth: 0.86 },
    drummerCredit: 'Marcus (Riddim Quarter Stomp)',
  },
  {
    id: 'uk-grime',
    name: 'UK Grime / Eski',
    family: 'Grime',
    tagline: 'East London 140 BPM Eskibeat — icy square hooks, elastic 808 slides, skippy rims & laser hats.',
    stylePackId: 'edm-dubstep',
    repoProgressions: ['drill', 'phrygian', 'trap-minor', 'epic-minor'],
    clubCharts: [
      { name: 'Bow E3 Eskibeat', chart: 'i | i | bVI | bVII' },
      { name: 'Pirate Radio Minor', chart: 'i | bVI | bII | i' },
    ],
    bpm: [138, 142],
    defaultBpm: 140,
    swing: 0.16,
    halfTime: true,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [F, G, D, E, C],
    colour: 0,
    form: 'halftime',
    bassPattern: 'grime-eski',
    drumGroove: 'grime-eski',
    harmonyStyle: 'ukg-organ',
    leadStyle: 'razor-lead',
    kit: { kick: '808-booty', snare: '808-snap', clap: '808-crisp', hatStyle: '808', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Grime Slide 808)', level: 1.0, sidechain: 0.64,
        fx: [{ type: 'saturator', params: { drive: 0.48, warmth: 0.24, mix: 0.54, output: 1.0 } }],
      },
      harmony: {
        engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (East London Eski Pluck)', level: 0.58, pan: -0.14, verbSend: 0.32, delaySend: 0.34, sidechain: 0.56,
      },
      lead: {
        engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Icy Eskibeat Lead)', level: 0.64, pan: 0.12, verbSend: 0.30, delaySend: 0.38, sidechain: 0.40,
      },
      pad: {
        engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Pirate Radio Haze)', level: 0.46, verbSend: 0.48, sidechain: 0.62,
      },
      uniqueSolo: { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Eski Metallic Solo)', level: 0.68, verbSend: 0.34, delaySend: 0.38, sidechain: 0.30 },
    },
    scene: 'grid',
    hueBias: 205,
    mastering: { eraId: 'e2013', engineerId: 'kaia', airwindowsDrive: 'Mojo', driveAmt: 0.58, widthAmt: 0.64, drumSlam: 0.34, pumpDepth: 0.78 },
    drummerCredit: 'Marcus (East London 140)',
  },
  {
    id: 'glitchcore',
    name: 'Glitchcore / Hyper',
    family: 'Glitchcore',
    tagline: 'Shattered 32nd-note chopped breakbeats, hyperpop glass leads, bass stutters & stereo chaos.',
    stylePackId: 'edm-festival',
    repoProgressions: ['future-bass', 'epic-minor', 'drill', 'trap-minor'],
    clubCharts: [
      { name: 'Hyperclub Fracture', chart: 'vi9 | IVmaj9 | Imaj9 | V' },
      { name: 'Glitch Cathedral', chart: 'i | bVI | bIII | bVII' },
    ],
    bpm: [146, 162],
    defaultBpm: 154,
    swing: 0.08,
    halfTime: false,
    scales: ['minor', 'harmonic-minor', 'dorian'],
    tonics: [F, G, A, D, Eb],
    colour: 2,
    form: 'anthem',
    bassPattern: 'glitch-stutter',
    drumGroove: 'glitch-break',
    harmonyStyle: 'supersaw-swell',
    leadStyle: 'future-arp',
    kit: { kick: 'dnb', snare: 'crack', clap: '808-crisp', hatStyle: 'tight', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Hyper-Glitch 808)', level: 1.0, sidechain: 0.74,
        fx: [{ type: 'saturator', params: { drive: 0.56, warmth: 0.22, mix: 0.58, output: 1.1 } }],
      },
      harmony: {
        engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Hyperclub Saw Wall)', level: 0.56, pan: -0.10, verbSend: 0.36, delaySend: 0.36, sidechain: 0.78,
      },
      lead: {
        engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Hyperpop Glitch Lead)', level: 0.62, pan: 0.14, verbSend: 0.34, delaySend: 0.42, sidechain: 0.46,
      },
      pad: {
        engine: 'vela', preset: 'aurora', credit: 'VELA (Aurora Glass Shimmer)', level: 0.54, verbSend: 0.52, sidechain: 0.68,
      },
      uniqueSolo: { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Hyper FM Glass Bell)', level: 0.66, verbSend: 0.42, delaySend: 0.44, sidechain: 0.28 },
    },
    scene: 'shards',
    hueBias: 315,
    mastering: { eraId: 'now', engineerId: 'nova', airwindowsDrive: 'Mojo', driveAmt: 0.58, widthAmt: 0.74, drumSlam: 0.34, pumpDepth: 0.84 },
    drummerCredit: 'Marcus (Glitchcore Chop)',
  },
  {
    id: 'trap-festival',
    name: 'Festival Trap',
    family: 'Trap',
    tagline: 'Stadium brass horn hooks, seismic octave-slide 808s, 32nd trap hat rolls & fakeout drops.',
    stylePackId: 'edm-festival',
    repoProgressions: ['trap-minor', 'drill', 'epic-minor', 'phrygian'],
    clubCharts: [
      { name: 'Mainstage Horn Drop', chart: 'i | bVI | bVII | i' },
      { name: 'Warehouse 808 Trap', chart: 'i | i | bVI | bII' },
    ],
    bpm: [142, 154],
    defaultBpm: 148,
    swing: 0.10,
    halfTime: true,
    scales: ['phrygian', 'minor', 'harmonic-minor'],
    tonics: [F, G, E, D, C],
    colour: 1,
    form: 'halftime',
    bassPattern: 'booty-808',
    drumGroove: 'halftime-trap',
    harmonyStyle: 'razor-stabs',
    leadStyle: 'vyra-soar',
    kit: { kick: '808-booty', snare: '808-snap', clap: 'wide', hatStyle: '808', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz Festival 808)', level: 1.0, sidechain: 0.68,
        fx: [{ type: 'saturator', params: { drive: 0.52, warmth: 0.28, mix: 0.54, output: 1.0 } }],
      },
      harmony: {
        engine: 'cornu', preset: 'cornu-trap-brass-hits', credit: 'CORNU (Atlanta Trap Brass Hits)', level: 0.62, pan: -0.10, verbSend: 0.38, delaySend: 0.34, sidechain: 0.70,
      },
      lead: {
        engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Festival Trap Lead)', level: 0.62, pan: 0.10, verbSend: 0.36, delaySend: 0.38, sidechain: 0.48,
      },
      pad: {
        engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Cathedral Trap Choir)', level: 0.56, verbSend: 0.52, sidechain: 0.68,
      },
      uniqueSolo: { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (8-Horn Stadium Choir)', level: 0.66, verbSend: 0.44, delaySend: 0.38, sidechain: 0.30 },
    },
    scene: 'stage',
    hueBias: 24,
    mastering: { eraId: 'now', engineerId: 'nova', airwindowsDrive: 'Mojo', driveAmt: 0.60, widthAmt: 0.72, drumSlam: 0.34, pumpDepth: 0.84 },
    drummerCredit: 'Marcus (Festival 808 Trap)',
  },
  {
    id: 'hardstyle',
    name: 'Hardstyle / Raw',
    family: 'Hardstyle',
    tagline: '150 BPM pitched Tok-Kick slams, reverse bass punch, euphoric supersaw anthems & choir breaks.',
    stylePackId: 'edm-festival',
    repoProgressions: ['epic-minor', 'cinematic-min', 'prog-house', 'future-bass'],
    clubCharts: [
      { name: 'Defqon Euphoric Climax', chart: 'i | bVI | bIII | bVII' },
      { name: 'Rawstyle Cathedral', chart: 'bVI | bVII | i | i' },
    ],
    bpm: [150, 155],
    defaultBpm: 150,
    swing: 0.04,
    halfTime: false,
    scales: ['minor', 'harmonic-minor'],
    tonics: [F, G, D, A, Eb],
    colour: 1,
    form: 'anthem',
    bassPattern: 'hardstyle-reverse',
    drumGroove: 'hardstyle-tok',
    harmonyStyle: 'supersaw-swell',
    leadStyle: 'trance-anthem',
    kit: { kick: 'hardstyle-tok', snare: 'anthem', clap: 'wide', hatStyle: '909', percStyle: 'fm' },
    seats: {
      bass: {
        engine: 'bajo', preset: 'hardstyle-reverse-bass', credit: 'BAJO (Hardstyle Reverse Bass)', level: 0.96, sidechain: 0.84,
        fx: [{ type: 'saturator', params: { drive: 0.48, warmth: 0.22, mix: 0.54, output: 0.9 } }],
      },
      harmony: {
        engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Anthem Supersaw)', level: 0.58, verbSend: 0.42, delaySend: 0.34, sidechain: 0.80,
      },
      lead: {
        engine: 'onda', preset: 'Hardstyle Euphoric Screamer', credit: 'ONDA (Hardstyle Screamer)', level: 0.64, pan: 0.06, verbSend: 0.42, delaySend: 0.40, sidechain: 0.48,
      },
      pad: {
        engine: 'vela', preset: 'glass-choir', credit: 'VELA (Defqon Glass Choir)', level: 0.58, verbSend: 0.54, sidechain: 0.72,
      },
      uniqueSolo: { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (Defqon Epic Horns)', level: 0.66, verbSend: 0.50, delaySend: 0.38, sidechain: 0.20 },
    },
    scene: 'tunnel',
    hueBias: 350,
    mastering: { eraId: 'now', engineerId: 'kaia', airwindowsDrive: 'PurestDrive', driveAmt: 0.62, widthAmt: 0.72, drumSlam: 0.36, pumpDepth: 0.88 },
    drummerCredit: 'Kaia (150 BPM Tok-Kick)',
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
        engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Future Rave Gate Saw)', level: 0.58, verbSend: 0.42, delaySend: 0.34, sidechain: 0.76,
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

/** Every style: the EDM registry, 2020s modern EDM expansion, and the wider palette (hip-hop, R&B, rock, jazz, pop, latin…). */
export const PULSE_STYLES: readonly PulseStyleDef[] = [...EDM_STYLES, ...MODERN_EDM_STYLES, ...WIDE_STYLES];

export const PULSE_STYLE_MAP: Record<PulseStyleId, PulseStyleDef> = Object.fromEntries(
  PULSE_STYLES.map((s) => [s.id, s]),
) as Record<PulseStyleId, PulseStyleDef>;

export function pulseStyleById(id: string | undefined): PulseStyleDef {
  return PULSE_STYLE_MAP[id as PulseStyleId] ?? PULSE_STYLES[0];
}
