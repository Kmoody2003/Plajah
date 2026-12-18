// edmKnowledge — Shared Plajah EDM Production, Decades Chart Canon, Multi-Engineer Mixing &
// Synth Preset Knowledge Base.
//
// Consumed by BOTH:
//   1. Chora's Music Council (`services/melos/council/musicKnowledge.ts` `knowledgeGrounding()`)
//      so Chora's Producer, Mix, Master, Virtuoso & Composer personas know exact Plajah factory +
//      Pro synth presets, frequency-carving rules, arrangement arcs, and high-end production tricks.
//   2. Pulse 8.3 (`services/pulse/`) so every procedurally broadcast track rotates through real
//      Plajah Pro synth presets across all 6 engines (BAJO, ONDA, AURA, VOLTA, LYRA, VELA), draws
//      from 5 decades of top-charting EDM craft, and is mixed & mastered by 6 distinct studio
//      engineers so no two tracks sound mixed by the same person.
//
// Pure TypeScript data + deterministic selectors; zero DOM, zero network, zero cloud tokens.

import { WIDE_PRESET_VAULT } from './wideVault';

export type EdmEraId =
  | '80s-chicago-detroit'
  | '90s-rave-french-house'
  | '00s-trance-ukg-dubstep'
  | '10s-mainstage-bass'
  | '20s-afterlife-hyperclub';

export interface EdmEraLineage {
  id: EdmEraId;
  decade: string;
  title: string;
  chartIcons: string;
  sonicSignature: string;
  harmonicIdioms: string[];
  productionRules: string[];
  signaturePresets: string[];
}

export const EDM_ERA_LINEAGES: readonly EdmEraLineage[] = [
  {
    id: '80s-chicago-detroit',
    decade: '1980s',
    title: 'Chicago Acid, Detroit Electro & Warehouse Pioneers',
    chartIcons: 'Frankie Knuckles, Juan Atkins, Derrick May, Phuture, Kraftwerk',
    sonicSignature: 'Raw 808/909 analog swing, dripping self-resonant 303 acid lines, chorused Juno/Prophet minor-9th chords, warm 15 IPS console tape.',
    harmonicIdioms: ['i9 | iv9 | bVImaj9 | v7', 'i | i | bVI | bVII', 'i | bII | i | bVII'],
    productionRules: [
      'Leave generous midrange air between kick, 303 bass, and chord stabs — vintage club systems breathe.',
      'Use legato portamento slides + resonant filter accents on offbeat 16ths for hypnotic movement.',
      'Roll top end softly past 14.5 kHz so analog saws sound glossy rather than brittle.',
    ],
    signaturePresets: [
      'aura-edm-acid-303-squelch',
      'volta-acid-303-diode',
      'Synthwave Juno Neon Brass',
      'volta-electro-funk-zap',
      'acid-303-scorched-squelch',
    ],
  },
  {
    id: '90s-rave-french-house',
    decade: '1990s',
    title: '90s Underground House, French Touch, Miami 808 & Jungle',
    chartIcons: 'Daft Punk, Stardust, Masters at Work, Kerri Chandler, LTJ Bukem, 2 Live Crew',
    sonicSignature: 'Pumping filtered house loops, hollow organ basslines, phased minor chords, trunk-rattling TR-808 cowbells & kicks, rolling Amen liquid breaks.',
    harmonicIdioms: ['ii9 | V13 | Imaj9 | vi9', 'i9 | bVImaj9 | iv9 | bVII13', 'i | bII | i | bVII'],
    productionRules: [
      'Pump chords and pads cleanly against the kick with 60–90ms sidechain recovery so the groove breathes.',
      'Layer hollow organ/sub bass tightly under bright swung 909/808 hi-hat pockets.',
      'Use 6-stage phasers and warm tape saturation on chord stabs for classic French-touch motion.',
    ],
    signaturePresets: [
      'Deep House Organ Bass',
      'aura-edm-deep-house-stabs',
      'Warehouse Rave Chord Stab',
      'volta-deep-house-chord',
      'deep-house-warm-organ',
      'spinz-808-punch-master',
    ],
  },
  {
    id: '00s-trance-ukg-dubstep',
    decade: '2000s',
    title: 'Ibiza Euphoric Trance, UK Garage, Prog Plucks & Brixton Dubstep',
    chartIcons: 'Tiësto, Armin van Buuren, Deadmau5, Craig David / MJ Cole, Skream, Benga',
    sonicSignature: '138 BPM gated supersaw anthems, dotted-8th Deadmau5 plucks, heavy shuffled 2-step UKG organ bass, sub-heavy half-time Brixton dubstep wobbles.',
    harmonicIdioms: ['i | bVI | bIII | bVII', 'i9 | bVImaj9 | bIIIadd9 | bVII', 'iv9 | bVII13 | bIIImaj7 | bVImaj7'],
    productionRules: [
      'Build 8-bar euphoric tension with tempo-synced 16th trance gates on pads + climbing filter resonance.',
      'Carve 250–380 Hz out of wide supersaw stacks so the rolling K-B-B-B bass stays laser-tight.',
      'Give half-time dubstep Beat 3 snare massive room punch and keep sub below 120 Hz dead mono.',
    ],
    signaturePresets: [
      'Uplifting Trance Anthem Saw',
      'Classic Trance Gate Supersaw',
      'aura-edm-trance-supersaw',
      'volta-prog-house-pluck',
      'UK Garage 2-Step Warp Bass',
      'UKG 2-Step Shuffle Gate Organ',
      'trance-rolling-saw',
    ],
  },
  {
    id: '10s-mainstage-bass',
    decade: '2010s',
    title: 'Mainstage EDM, Melodic Future Bass & Talking Growl Dubstep',
    chartIcons: 'Avicii, Swedish House Mafia, Calvin Harris, Skrillex, Flume, Illenium, Porter Robinson',
    sonicSignature: 'Singable anthemic drop hooks, massive maj9 sidechained supersaw swells, talking vowel-formant dubstep growls, 3-stage festival builds with pre-drop silence.',
    harmonicIdioms: ['vi9 | IVmaj9 | Imaj9 | V', 'IVmaj9 | V | vi7 | iii7', 'i | i | bVI | bVII'],
    productionRules: [
      'Write hooks in A -> A\' -> B -> Resolve 4-bar call-and-response arcs anchored to chord tones.',
      'Use sub-safe multiband processing on dubstep growls: pure mono sine sub + overdriven talking vowel mids.',
      'Stop everything for 1.5–2 beats + tape-stop brake before Drop 1 so impact feels twice as loud.',
    ],
    signaturePresets: [
      'Future Bass Lush Swell Stack',
      'Future Bass Sidechain Chopper',
      'aura-edm-future-bass-chords',
      'Dubstep Tearout Metal Growl',
      'yeti-growl',
      'tearout-ruin-growl',
      'riddim-vowel-chop',
      'future-bass-wide-subsaw',
    ],
  },
  {
    id: '20s-afterlife-hyperclub',
    decade: '2020s',
    title: 'Afterlife Melodic Techno, Modern UKG, Amapiano & Hyper-Club',
    chartIcons: 'Anyma, Tale of Us, Fred again.., Rufus du Sol, Dom Dolla, Kabza De Small, Knock2',
    sonicSignature: 'Rolling 16th dark warehouse bass, commanding CS-80/unison brass leads, Joburg log-drum syncopation, ultra-clean modern streaming headroom with huge punch.',
    harmonicIdioms: ['i | i | bVI | bVI | bIII | bIII | bVII | bVII', 'i9 | iv9 | bVImaj9 | bVII13', 'i7 | i7 | i7 | bII'],
    productionRules: [
      'Stagger drops: Bars 0–3 lock the bass + kick + chord groove; Bar 4 brings in the lead hook; Bar 8 lifts with ride/pad/arp.',
      'Carve a clean mid-drop 2-beat pocket break on Bar 7 and 1/2–2 beat silence pockets before turns so every return slams back twice as hard.',
      'Stage 3 acoustic-electronic depth planes: ultra-dry front hand percussion/oud/upright attack, tactile sultry vocal/trumpet mids, and wide reverberant lush strings (HPF 220 Hz) + cinema horn braams behind.',
      'On Noir Rodeo / Footwork-GhettoTech hybrids, pair woody upright bass in intros/breakdowns with a stubbornly simple 1–3 note mono portamento rubber sub on drops while trading 4 bars straight stomp with 4 bars frantic broken rhythm.',
      'Keep master true peaks at -1.2 dBFS with zero harsh 3–7 kHz digital fizz — glossy, punchy, and fatigue-free.',
    ],
    signaturePresets: [
      'Afterlife Melodic Techno Lead',
      'aura-edm-melodic-techno-brass',
      'Melodic Techno Stutter Gate',
      'volta-melodic-techno-brass',
      'melodic-techno-warehouse',
      'amapiano-log-drum-bass',
      'Afro House Wooden Pluck',
      'Rage Hyper-Trap Detuned Lead',
      'pulse-rubber-rodeo-sub',
      'pulse-ritual-brass-bass',
      'Pulse Phrygian Oud Arp',
      'Pulse Rodeo Warning Stabs',
      'aura-pulse-velvet-strings',
      'volta-pulse-elohim-braam',
    ],
  },
];

// ── 6 Distinct Studio Mix & Mastering Engineers ──────────────────────────────
// Each Pulse track deterministically hires one engineer whose style matches the genre/seed so
// consecutive tracks have genuinely different punch, stereo width, tonal colour & room depth!

export type MixEngineerId =
  | 'velvet-analog'
  | 'berlin-sub'
  | 'festival-wide'
  | 'brixton-pressure'
  | 'paris-filter'
  | 'crystal-hi-fi'
  | 'apex-cinema-club';

export interface MixEngineerProfile {
  id: MixEngineerId;
  name: string;
  moniker: string;
  creditLabel: string;
  specialty: string;
  /** The Pressing mastering chain era & staff engineer IDs. */
  pressingEraId: string;
  pressingEngineerId: 'ray' | 'nova' | 'kaia' | 'june';
  /** Airwindows studio bus colour (active on Studio WASM tier). */
  airwindowsDrive: 'Mojo' | 'ToTape6' | 'PurestDrive' | 'Tube2';
  airwindowsAmt: number;
  /** Master EQ sculpture — clean, smooth, zero-aliasing studio tone shaping! */
  subPunchHz: number;
  subPunchDb: number;
  mudCarveHz: number;
  mudCarveDb: number;       // negative dB cut clearing 260-360 Hz build-up!
  presenceHz: number;
  presenceDb: number;       // gentle vocal/lead clarity (+/- dB)
  silkAirHz: number;
  silkAirDb: number;        // subtle glossy top shelf (0..+1.2 dB, NEVER harsh!)
  topCapHz: number;         // smooth analog top rolloff preventing brittle digital hiss
  /** Stereo & Dynamics signature */
  stereoWidthPct: number;   // 102..126%
  monoBelowHz: number;      // 95..135 Hz
  glueThresholdDb: number;
  glueRatio: number;
  glueAttackMs: number;
  drumTransientAtk: number; // 0.15..0.48
  drumDrive: number;        // 0.12..0.34 (band-limited warm analog slam)
  sidechainScale: number;   // 0.85..1.15 multiplier on track pumpDepth
  reverbLevel: number;      // 0.34..0.52 (Lexicon-dark silk hall level)
  reverbDampHz: number;     // 3600..5800 Hz dark silk damping — ZERO reverb hiss!
  delayLevel: number;       // 0.24..0.38
  /** Preferred genres for weighted selection */
  affinityGenres: string[];
}

export const MIX_ENGINEER_PROFILES: readonly MixEngineerProfile[] = [
  {
    id: 'velvet-analog',
    name: 'Ray Mercer',
    moniker: 'Velvet Console',
    creditLabel: 'Mix: Ray Mercer (Analog Console)',
    specialty: 'Warm 15 IPS studio low-end, smooth analog silk, unhurried 2.0:1 bus glue & dark velvet hall.',
    pressingEraId: 'e1972',
    pressingEngineerId: 'ray',
    airwindowsDrive: 'ToTape6',
    airwindowsAmt: 0.24,
    subPunchHz: 56,
    subPunchDb: 1.6,
    mudCarveHz: 290,
    mudCarveDb: -2.2,
    presenceHz: 2600,
    presenceDb: 0.0,
    silkAirHz: 11500,
    silkAirDb: 0.0,
    topCapHz: 15200,
    stereoWidthPct: 120,
    monoBelowHz: 110,
    glueThresholdDb: -16.5,
    glueRatio: 2.0,
    glueAttackMs: 20,
    drumTransientAtk: 0.24,
    drumDrive: 0.06,
    sidechainScale: 0.94,
    reverbLevel: 0.44,
    reverbDampHz: 4400,
    delayLevel: 0.34,
    affinityGenres: ['deep-house', 'afro-house', 'organic-house', 'latin-house', 'amapiano', 'liquid-dnb', 'uk-garage'],
  },
  {
    id: 'berlin-sub',
    name: 'Kaia Lindqvist',
    moniker: 'Berlin Sub-Floor',
    creditLabel: 'Mix: Kaia Lindqvist (Berlin Club)',
    specialty: 'Tight 50 Hz chest punch, surgical 280 Hz clearance, crisp dark club hall & sharp drum snap.',
    pressingEraId: 'e2013',
    pressingEngineerId: 'kaia',
    airwindowsDrive: 'PurestDrive',
    airwindowsAmt: 0.26,
    subPunchHz: 50,
    subPunchDb: 2.1,
    mudCarveHz: 280,
    mudCarveDb: -2.6,
    presenceHz: 3000,
    presenceDb: 0.4,
    silkAirHz: 12000,
    silkAirDb: 0.2,
    topCapHz: 16000,
    stereoWidthPct: 126,
    monoBelowHz: 120,
    glueThresholdDb: -15.5,
    glueRatio: 2.4,
    glueAttackMs: 14,
    drumTransientAtk: 0.36,
    drumDrive: 0.08,
    sidechainScale: 1.06,
    reverbLevel: 0.38,
    reverbDampHz: 4800,
    delayLevel: 0.36,
    affinityGenres: ['peak-techno', 'melodic-techno', 'tech-house', 'chicago-acid', 'brazilian-bass', 'sa-3step', 'dubstep-wobble', 'hardstyle'],
  },
  {
    id: 'festival-wide',
    name: 'Nova Vance',
    moniker: 'Mainstage Wide',
    creditLabel: 'Mix: Nova Vance (Mainstage Wide)',
    specialty: 'Ultra-wide holographic stadium stereo, velvety sheen without hiss, breathable sidechain bounce.',
    pressingEraId: 'now',
    pressingEngineerId: 'nova',
    airwindowsDrive: 'Mojo',
    airwindowsAmt: 0.24,
    subPunchHz: 52,
    subPunchDb: 1.8,
    mudCarveHz: 310,
    mudCarveDb: -2.5,
    presenceHz: 2900,
    presenceDb: 0.6,
    silkAirHz: 12000,
    silkAirDb: 0.4,
    topCapHz: 16600,
    stereoWidthPct: 134,
    monoBelowHz: 105,
    glueThresholdDb: -15.5,
    glueRatio: 2.3,
    glueAttackMs: 16,
    drumTransientAtk: 0.34,
    drumDrive: 0.07,
    sidechainScale: 1.10,
    reverbLevel: 0.42,
    reverbDampHz: 5400,
    delayLevel: 0.38,
    affinityGenres: ['trance', 'future-bass', 'vyra-melodic', 'melodic-techno', 'trap-festival', 'hardstyle', 'glitchcore'],
  },
  {
    id: 'brixton-pressure',
    name: 'Marcus Cole',
    moniker: 'UK Sound System',
    creditLabel: 'Mix: Marcus Cole (Sound System)',
    specialty: 'Deep 46 Hz sub weight, clean snare crack, sculpted 330 Hz clearance & dark dub space.',
    pressingEraId: 'e2013',
    pressingEngineerId: 'kaia',
    airwindowsDrive: 'Mojo',
    airwindowsAmt: 0.30,
    subPunchHz: 46,
    subPunchDb: 2.4,
    mudCarveHz: 330,
    mudCarveDb: -2.8,
    presenceHz: 2700,
    presenceDb: 0.6,
    silkAirHz: 12000,
    silkAirDb: 0.2,
    topCapHz: 15800,
    stereoWidthPct: 126,
    monoBelowHz: 125,
    glueThresholdDb: -15.0,
    glueRatio: 2.6,
    glueAttackMs: 12,
    drumTransientAtk: 0.38,
    drumDrive: 0.09,
    sidechainScale: 1.04,
    reverbLevel: 0.38,
    reverbDampHz: 4600,
    delayLevel: 0.34,
    affinityGenres: ['dubstep-wobble', 'riddim', 'uk-grime', 'booty-bass', 'liquid-dnb', 'uk-garage', 'trap-festival'],
  },
  {
    id: 'paris-filter',
    name: 'Chloé Laurent',
    moniker: 'French Touch',
    creditLabel: 'Mix: Chloé Laurent (French Touch)',
    specialty: 'Pumping disco-house groove, warm wide chords, silky analog top & elastic sidechain.',
    pressingEraId: 'e1997',
    pressingEngineerId: 'ray',
    airwindowsDrive: 'Tube2',
    airwindowsAmt: 0.24,
    subPunchHz: 60,
    subPunchDb: 1.9,
    mudCarveHz: 270,
    mudCarveDb: -2.0,
    presenceHz: 2200,
    presenceDb: 0.4,
    silkAirHz: 11500,
    silkAirDb: 0.2,
    topCapHz: 15400,
    stereoWidthPct: 124,
    monoBelowHz: 110,
    glueThresholdDb: -15.5,
    glueRatio: 2.5,
    glueAttackMs: 16,
    drumTransientAtk: 0.28,
    drumDrive: 0.07,
    sidechainScale: 1.12,
    reverbLevel: 0.40,
    reverbDampHz: 4700,
    delayLevel: 0.34,
    affinityGenres: ['deep-house', 'french-house', 'piano-house', 'latin-house', 'tech-house', 'uk-garage', 'booty-bass'],
  },
  {
    id: 'crystal-hi-fi',
    name: 'June Takahashi',
    moniker: 'Tokyo Hi-Fi',
    creditLabel: 'Mix: June Takahashi (Hi-Fi Master)',
    specialty: 'Audiophile transparency, zero-fatigue separation, deep dynamic headroom & panoramic 3D stereo.',
    pressingEraId: 'now',
    pressingEngineerId: 'june',
    airwindowsDrive: 'PurestDrive',
    airwindowsAmt: 0.18,
    subPunchHz: 54,
    subPunchDb: 1.4,
    mudCarveHz: 300,
    mudCarveDb: -2.2,
    presenceHz: 3100,
    presenceDb: 0.3,
    silkAirHz: 12500,
    silkAirDb: 0.4,
    topCapHz: 16800,
    stereoWidthPct: 130,
    monoBelowHz: 100,
    glueThresholdDb: -17.0,
    glueRatio: 1.9,
    glueAttackMs: 24,
    drumTransientAtk: 0.26,
    drumDrive: 0.04,
    sidechainScale: 0.94,
    reverbLevel: 0.44,
    reverbDampHz: 5200,
    delayLevel: 0.34,
    affinityGenres: ['tokyo-deep', 'organic-house', 'afro-house', 'liquid-dnb', 'amapiano', 'melodic-techno', 'future-bass', 'trance'],
  },
  {
    id: 'apex-cinema-club',
    name: 'Dante Reyes',
    moniker: 'Apex 3-Plane Cinema-Club',
    creditLabel: 'Mix: Dante Reyes (Apex 3-Plane)',
    specialty: '28-track Apex bar: dead-dry front percussion/claps/toms, tight 52 Hz kick-to-sub punch, -2.6 dB 340 Hz mud clearance, flared-bell 2.8 kHz brass bite & wide 220 Hz+ cinema strings.',
    pressingEraId: 'now',
    pressingEngineerId: 'nova',
    airwindowsDrive: 'Mojo',
    airwindowsAmt: 0.28,
    subPunchHz: 52,
    subPunchDb: 2.3,
    mudCarveHz: 340,
    mudCarveDb: -2.6,
    presenceHz: 2800,
    presenceDb: 1.0,
    silkAirHz: 12000,
    silkAirDb: 0.7,
    topCapHz: 16800,
    stereoWidthPct: 126,
    monoBelowHz: 130,
    glueThresholdDb: -15.0,
    glueRatio: 2.4,
    glueAttackMs: 18,
    drumTransientAtk: 0.36,
    drumDrive: 0.10,
    sidechainScale: 1.08,
    reverbLevel: 0.38,
    reverbDampHz: 4800,
    delayLevel: 0.28,
    affinityGenres: ['footwork-ghettotech', 'apex-ritual', 'booty-bass', 'trap-festival', 'deep-house', 'afro-house', 'funk-disco', 'neo-soul', 'future-bass', 'melodic-techno', 'boom-bap', 'trap-soul'],
  },
];

/**
 * Pick a distinct Mix & Mastering Engineer for a track based on its genre and seed.
 * Uses a full 32-bit Murmur3 avalanche hash and balances genre-affinity engineers (50%) with
 * creative cross-pollination across all 6 engineers (50%) so consecutive tracks genuinely feel
 * mixed & mastered by different world-class studio engineers!
 */
export function selectMixEngineer(styleId: string, seed: number): MixEngineerProfile {
  let h = (seed ^ 0x6b2f91a3) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  const affinity = MIX_ENGINEER_PROFILES.filter((e) => e.affinityGenres.includes(styleId));
  if (affinity.length > 0 && (h & 1) === 0) {
    return affinity[(h >>> 4) % affinity.length];
  }
  return MIX_ENGINEER_PROFILES[(h >>> 8) % MIX_ENGINEER_PROFILES.length];
}

// ── Curated Plajah Pro Synth Preset Vault (All 12 EDM Genres × 6 Engines) ────
// Unlocks ONDA_PRO_PRESETS, AURA_PRO_PRESETS, VOLTA_PRO_PRESETS, BAJO_PRO_PRESETS, LYRA & VELA
// so every single generated track gets a fresh, verified, producer-matched synth ensemble!

export interface VaultPresetOption {
  engine:
    | 'bajo'
    | 'onda'
    | 'aura'
    | 'volta'
    | 'lyra'
    | 'vela'
    | 'clavis'
    | 'elektra'
    | 'klasma'
    | 'gravis'
    | 'fulgur'
    | 'modular'
    | 'tonos'
    | 'arco'
    | 'cornu'
    | 'aulos';
  /** Exact verified preset ID (BAJO/AURA/VOLTA/LYRA/VELA/CLAVIS/ELEKTRA/KLASMA/GRAVIS/FULGUR/MODULAR/TONOS/ARCO/CORNU/AULOS) or exact name (ONDA). */
  preset: string;
  credit: string;
  /** Optional level tweak multiplier (default 1.0). */
  levelMul?: number;
}

export interface GenrePresetVault {
  styleId: string;
  eraId: EdmEraId;
  structureNotes: string;
  productionTips: string[];
  bass: VaultPresetOption[];
  harmony: VaultPresetOption[];
  lead: VaultPresetOption[];
  pad: VaultPresetOption[];
  uniqueSolo: VaultPresetOption[];
}

export const EDM_PRESET_VAULT: Record<string, GenrePresetVault> = {
  'deep-house': {
    styleId: 'deep-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar restrained DJ intro (only 2 elements) -> 8-bar pocket groove -> 8-bar filtered swell -> 16-bar warm drop (Lead enters Bar 4) -> 8-bar Private Room Rhodes/Sax break -> Drop 2 + callback -> 8-bar DJ outro.',
    productionTips: [
      'Micro-strum ELEKTRA Suitcase & Wurli 9th/13th chords (6–12 ms) so harmony breathes like human hands on real tines.',
      'Pair hollow 90s house organ bass or velvet sub with smoky minor-9th chorused Rhodes, Hammond B3 warmth, and expressive AULOS/LYRA saxes.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Sub Organ)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (90s House Organ Bass)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Velvet Warm Sub)' },
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Deep Rubber Sub)' },
      { engine: 'gravis', preset: 'neosoul-neck-pocket', credit: 'GRAVIS (Deep Neck Pocket)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Suitcase Autopan)" },
      { engine: 'elektra', preset: 'rhodes-dyno-neosoul', credit: 'ELEKTRA (Dyno Neo-Soul EP)' },
      { engine: 'elektra', preset: 'wurli-200a-soul', credit: 'ELEKTRA (Wurlitzer 200A Bark)' },
      { engine: 'clavis', preset: 'b3-soul-rnb-c3', credit: 'CLAVIS (Hammond C3 Deep Warmth)' },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (90s Phased House Chords)' },
      { engine: 'modular', preset: 'edm-deep-house-chord', credit: 'MODULAR (Deep House Chord)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Poly Lead)' },
      { engine: 'elektra', preset: 'rhodes-phased-fusion', credit: 'ELEKTRA (Phased Fusion Rhodes)' },
      { engine: 'aura', preset: 'aura-rnb-neosoul-tine-poly', credit: 'AURA (Velvet Tine Poly)' },
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Noir Deep Tenor Lead)' },
      { engine: 'onda', preset: 'Neo-Soul Glide Sine', credit: 'ONDA (Velvet Glide Sine Lead)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (1977 Warm Sunset)' },
      { engine: 'arco', preset: 'arco-rnb-90s-silk-violins', credit: 'ARCO (90s Silk Studio Strings)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Submerged Analog Pad)' },
      { engine: 'modular', preset: 'soul-velvet-pad', credit: 'MODULAR (Velvet Analog Pad)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Noir Jazz Tenor Sax)' },
      { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (Soul / R&B Alto Sax)' },
      { engine: 'lyra', preset: 'lyra-rnb-midnight-sax', credit: 'LYRA (Midnight Velvet Sax)' },
      { engine: 'lyra', preset: 'lyra-mark-vi-jazz-tenor', credit: 'LYRA (Mark VI Tenor Sax)' },
      { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Velvet Jazz Flugelhorn)' },
    ],
  },
  'afro-house': {
    styleId: 'afro-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic shaker & wooden rim intro -> 8-bar tribal conga groove -> 8-bar organic swell -> 16-bar Keinemusik rolling bass drop -> 8-bar Afro Kora/Marimba Private Room break -> Drop 2.',
    productionTips: [
      'Layer polyrhythmic organic shakers, wooden rims, and tuned conga toms over a warm subby 4x4 kick.',
      'Weave TONOS West African Kora, Kamale Ngoni, and VELA log marimbas over sunset Solina & warm Rhodes pockets.',
    ],
    bass: [
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg Deep Log Bass)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Sunset Velvet Sub)' },
      { engine: 'bajo', preset: 'pulse-apex-tribal-punch', credit: 'BAJO (Pulse Apex Tribal Punch)' },
      { engine: 'gravis', preset: 'reggae-one-drop', credit: 'GRAVIS (Warm Roots Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Afro Wooden Pluck)' },
      { engine: 'tonos', preset: 'tonos-mande-griot-kora', credit: 'TONOS (Griot Calabash Kora)' },
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Sunset Suitcase)" },
      { engine: 'onda', preset: 'Neo-Soul Detuned Poly Chords', credit: 'ONDA (Keinemusik Warm Poly)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (Afro Marimba Lead)' },
      { engine: 'tonos', preset: 'tonos-kamale-ngoni', credit: 'TONOS (Kamale Ngoni Harp)' },
      { engine: 'vela', preset: 'vela-edm-afro-log-marimba', credit: 'VELA (Afro Log Marimba)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Organic Thumb Kalimba)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Sunset Solina)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
      { engine: 'arco', preset: 'arco-sul-tasto-film', credit: 'ARCO (Sul Tasto Sunset Strings)' },
      { engine: 'modular', preset: 'scape-desert-night', credit: 'MODULAR (Desert Night Pad)' },
    ],
    uniqueSolo: [
      { engine: 'tonos', preset: 'tonos-kora-sesse', credit: 'TONOS (Kora with Sesse Shimmer)' },
      { engine: 'vela', preset: 'rosewood-marimba-arch', credit: 'VELA (Rosewood Marimba Arch)' },
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Cinema Alto Flute)' },
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Wooden Traverso Flute)' },
    ],
  },
  'french-house': {
    styleId: 'french-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar filtered 909 disco loop intro -> 8-bar FULGUR Nile funk guitar groove -> 8-bar Small Stone phaser build -> 16-bar pumping French Touch drop -> 8-bar Strat/Sax Private Room break -> Drop 2.',
    productionTips: [
      'Engage AURA 6-stage Small Stone analog phaser + ELEKTRA auto-wah Clavinet + heavy SSL kick sidechain pump.',
      'Pair funky octave-popping GRAVIS/BAJO slap bass with crisp 16th FULGUR Nile guitar chops and ARCO disco strings.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Paris Slap Disco Sub)' },
      { engine: 'gravis', preset: 'funk-thumb-seventies', credit: 'GRAVIS (70s Paris Thumb Funk)' },
      { engine: 'aura', preset: 'aura-rnb-boogie-funk-bass', credit: 'AURA (Boogie Disco Funk Bass)' },
      { engine: 'bajo', preset: 'arp-disco-boogie-octave', credit: 'BAJO (Disco Boogie Octave Arp)' },
    ],
    harmony: [
      { engine: 'fulgur', preset: 'funk-scratch', credit: 'FULGUR (Paris Funk Scratch)' },
      { engine: 'elektra', preset: 'clavinet-d6-autowah', credit: 'ELEKTRA (Clavinet D6 Auto-Wah)' },
      { engine: 'lyra', preset: 'lyra-62-strat-quack', credit: "LYRA ('62 Nile Funk Strat)" },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Phased Roulé Chords)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-oxygene-phaser', credit: 'AURA (Small Stone Filter Lead)' },
      { engine: 'elektra', preset: 'clavinet-d6-superstition', credit: 'ELEKTRA (Brilliant Clavinet D6)' },
      { engine: 'aura', preset: 'aura-cerrone-disco-77', credit: "AURA ('77 Paris Disco Synth)" },
      { engine: 'volta', preset: 'volta-electro-funk-zap', credit: 'VOLTA (Paris Electro Funk Lead)' },
    ],
    pad: [
      { engine: 'arco', preset: 'arco-rnb-90s-silk-violins', credit: 'ARCO (Paris Disco Silk Strings)' },
      { engine: 'aura', preset: 'aura-cerrone-disco-77', credit: "AURA ('77 Paris Disco Strings)" },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Phased Solina)' },
      { engine: 'modular', preset: 'edm-deep-house-chord', credit: 'MODULAR (Filtered Disco Bed)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (Paris Soul Alto Sax)' },
      { engine: 'fulgur', preset: 'blues-texas-single', credit: 'FULGUR (Single-Coil Disco Solo)' },
      { engine: 'cornu', preset: 'cornu-big-band-stabs', credit: 'CORNU (Paris Disco Horn Stabs)' },
      { engine: 'lyra', preset: 'lyra-rnb-midnight-sax', credit: 'LYRA (Midnight Paris Sax)' },
    ],
  },
  'piano-house': {
    styleId: 'piano-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar CLAVIS piano tease intro -> 8-bar euphoric 909 build -> 16-bar Fazioli grand piano anthem Drop 1 -> 12-bar solo grand piano Private Room break -> 4-bar rush -> 24-bar hands-up octave Drop 2.',
    productionTips: [
      'Showcase CLAVIS Fazioli F308 & Concert Grand D hammer brilliance with syncopated 90s M1 bounce and Hammond B3 shout swells.',
      'Pair driving 909 open hats and wide stereo claps with hollow 90s house organ bass and ARCO euphoric strings.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Organ Sub)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (M1 Hollow Organ Bass)' },
      { engine: 'gravis', preset: 'studio-split-coil-di', credit: 'GRAVIS (90s Club Fingered Bass)' },
      { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (Hacienda Organ Bass)' },
    ],
    harmony: [
      { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Fazioli F308 Italian Grand)' },
      { engine: 'clavis', preset: 'concert-grand-d', credit: 'CLAVIS (1926 Concert Grand D)' },
      { engine: 'clavis', preset: 'b3-gospel-full', credit: 'CLAVIS (Hammond B3 Gospel Shout)' },
      { engine: 'elektra', preset: 'cp70-electric-grand', credit: 'ELEKTRA (Yamaha CP-70 Grand)' },
      { engine: 'lyra', preset: 'lyra-gospel-bright-grand', credit: 'LYRA (Bright House Grand Piano)' },
    ],
    lead: [
      { engine: 'elektra', preset: 'cp70-electric-grand', credit: 'ELEKTRA (CP-70 Anthem Lead)' },
      { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Euphoric Octave Fazioli)' },
      { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (90s Rave Chord Hook)' },
      { engine: 'onda', preset: 'Progressive House Chord Pluck Arp', credit: 'ONDA (House Pluck Arp)' },
    ],
    pad: [
      { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Full Anthem Strings)' },
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Euphoric House Choir)' },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Euphoric Strings)' },
      { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (House Sidechain Pad)' },
    ],
    uniqueSolo: [
      { engine: 'clavis', preset: 'bosendorfer-imperial', credit: 'CLAVIS (Bösendorfer Solo Break)' },
      { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (Euphoric Soul Alto Sax)' },
      { engine: 'clavis', preset: 'b3-gospel-full', credit: 'CLAVIS (Hammond B3 Solo)' },
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Cathedral Glass Choir)' },
    ],
  },
  'latin-house': {
    styleId: 'latin-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar 3-2 clave & nylon guitar intro -> 8-bar conga & montuno piano groove -> 8-bar CORNU brass swell build -> 16-bar Havana club drop -> 8-bar Flugelhorn/Flamenco Private Room break -> Drop 2.',
    productionTips: [
      'Anchor percussion on an authentic 3-2 clave rim pattern, TR-808 cowbell accents, and rolling tuned congas.',
      'Pair CLAVIS montuno grand piano, Spanish nylon & TONOS Portuguese guitar with real CORNU Latin trumpet & big-band brass stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Ibiza Tumbao Sub)' },
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Miami Organ Sub)' },
      { engine: 'bajo', preset: 'pulse-apex-tribal-punch', credit: 'BAJO (Pulse Latin Tribal Sub)' },
      { engine: 'gravis', preset: 'studio-five-string-active', credit: 'GRAVIS (5-String Tumbao Bass)' },
    ],
    harmony: [
      { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Havana Montuno Grand)' },
      { engine: 'lyra', preset: 'lyra-flamenco-rasgueado', credit: 'LYRA (Spanish Nylon Guitar)' },
      { engine: 'tonos', preset: 'tonos-portuguese-guitar', credit: 'TONOS (Iberian 12-String Guitar)' },
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: 'ELEKTRA (Warm Salsa Rhodes)' },
    ],
    lead: [
      { engine: 'cornu', preset: 'cornu-concert-trumpet', credit: 'CORNU (Latin Concert Trumpet)' },
      { engine: 'cornu', preset: 'cornu-big-band-stabs', credit: 'CORNU (Salsa Big-Band Brass)' },
      { engine: 'aulos', preset: 'aulos-concert-flute', credit: 'AULOS (Charanga Silver Flute)' },
      { engine: 'lyra', preset: 'lyra-trumpet-mariachi-brilliant', credit: 'LYRA (Fiesta Trumpet Lead)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Tropical Sunset)' },
      { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Tropical Cinema Strings)' },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Latin Strings)' },
    ],
    uniqueSolo: [
      { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Velvet Bossa Flugelhorn)' },
      { engine: 'lyra', preset: 'lyra-flamenco-rasgueado', credit: 'LYRA (Flamenco Solo Guitar)' },
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Havana Tenor Sax)' },
      { engine: 'tonos', preset: 'tonos-bouzouki-tremolo', credit: 'TONOS (Mediterranean Tremolo)' },
    ],
  },
  'brazilian-bass': {
    styleId: 'brazilian-bass',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar dark minimal perc intro -> 8-bar slap-bass tease groove -> 8-bar tension build -> 16-bar São Paulo octave slap drop -> 8-bar Rio nylon/flugelhorn break -> Drop 2.',
    productionTips: [
      'Leave massive clean midrange headroom around the signature octave-jumping slap sub-bass.',
      'Keep kick, clap, and closed hats razor-short and punchy with tight sidechain pump and KLASMA/VOLTA dark stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (São Paulo Slap Sub)' },
      { engine: 'bajo', preset: 'slap-house', credit: 'BAJO (Slap House Octave Pluck)' },
      { engine: 'bajo', preset: 'berlin-minimal-acid', credit: 'BAJO (Dark Slap Minimal Bass)' },
      { engine: 'volta', preset: 'volta-tech-house-punch', credit: 'VOLTA (BJT Slap Punch Bass)' },
      { engine: 'klasma', preset: 'sub-808-punch', credit: 'KLASMA (São Paulo Punch Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Minimal Slap Stab)' },
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (São Paulo Dark Chord)' },
      { engine: 'klasma', preset: 'stab-house-chord', credit: 'KLASMA (Dark Slap Stab)' },
      { engine: 'modular', preset: 'edm-detroit-chord', credit: 'MODULAR (Dark Club Chord)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (São Paulo Dark Pluck)' },
      { engine: 'onda', preset: 'Progressive Deadmau Pluck', credit: 'ONDA (Hypnotic Slap Pluck)' },
      { engine: 'klasma', preset: 'arp-pluck-house', credit: 'KLASMA (Slap Pluck Arp)' },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Dark Phased Pluck)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Slap Sidechain Pad)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (Minimal Night Poly)' },
      { engine: 'volta', preset: 'volta-noir-rain-pad', credit: 'VOLTA (São Paulo Noir Pad)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Rio Intimate Nylon)' },
      { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Rio Sunset Flugelhorn)' },
      { engine: 'tonos', preset: 'tonos-portuguese-guitar', credit: 'TONOS (Lusophone 12-String)' },
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (Dark Cinema Brass)' },
    ],
  },
  'organic-house': {
    styleId: 'organic-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar acoustic breeze & TONOS world-string intro -> 8-bar organic sunset build -> 16-bar Balearic groove Drop 1 -> 12-bar Oud/Santoor/Flute Private Room break -> 4-bar swell -> 24-bar sunset euphoria Drop 2.',
    productionTips: [
      'Blend TONOS world acoustics (Oud, Santoor, Kora, Guzheng) and AULOS/LYRA wooden flutes with warm deep kicks.',
      'Use generous micro-strumming (8–14 ms) and Solina / ARCO sul-tasto strings for effortless Tulum sunset breath.',
    ],
    bass: [
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Sunset Velvet Sub)' },
      { engine: 'gravis', preset: 'fusion-fretless-singing', credit: 'GRAVIS (Balearic Fretless Bass)' },
      { engine: 'bajo', preset: 'pulse-apex-tribal-punch', credit: 'BAJO (Organic Tribal Sub)' },
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Warm Balearic Organ Sub)' },
    ],
    harmony: [
      { engine: 'tonos', preset: 'tonos-aleppo-walnut-oud', credit: 'TONOS (1920 Aleppo Walnut Oud)' },
      { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Balearic Nylon Guitar)' },
      { engine: 'tonos', preset: 'tonos-srinagar-walnut-santoor', credit: 'TONOS (Kashmiri Walnut Santoor)' },
      { engine: 'elektra', preset: 'rhodes-velvet-lofi', credit: 'ELEKTRA (Golden Hour Velvet EP)' },
      { engine: 'lyra', preset: 'lyra-12string-sparkle', credit: 'LYRA (Sunset 12-String Acoustic)' },
    ],
    lead: [
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Sunset Alto Flute)' },
      { engine: 'tonos', preset: 'tonos-erhu-singing', credit: 'TONOS (Singing Bowed Erhu)' },
      { engine: 'vela', preset: 'steelpan-island-harmonics', credit: 'VELA (Balearic Island Steelpan)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Organic Kalimba)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Balearic Solina)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
      { engine: 'arco', preset: 'arco-sul-tasto-film', credit: 'ARCO (Sul Tasto Sunset Strings)' },
      { engine: 'modular', preset: 'med-alpha-shimmer', credit: 'MODULAR (Sunset Shimmer Pad)' },
    ],
    uniqueSolo: [
      { engine: 'tonos', preset: 'tonos-suzhou-heritage-guzheng', credit: 'TONOS (Suzhou Rosewood Guzheng)' },
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Balearic Pedal Harp)' },
      { engine: 'tonos', preset: 'tonos-oud-taqsim', credit: 'TONOS (Sunset Oud Taqsim)' },
      { engine: 'aulos', preset: 'aulos-cor-anglais-elegy', credit: 'AULOS (Pastoral Cor Anglais)' },
    ],
  },
  'chicago-acid': {
    styleId: 'chicago-acid',
    eraId: '80s-chicago-detroit',
    structureNotes: "8-bar raw swung 909 intro -> 16-bar jackin' ELEKTRA clavinet/303 lock -> 8-bar squelching acid resonance build -> 16-bar Warehouse Peak 1 -> 8-bar CLAVIS Vox Organ break -> 16-bar screaming Acid Peak 2.",
    productionTips: [
      "Dial heavy 22% MPC/909 swing on jackin' hi-hats & claps while 303 diode basslines slide and accent across 16ths.",
      'Contrast gritty 303 acid resonance with raw ELEKTRA Clavinet D6 auto-wah and CLAVIS 1965 Vox Continental warehouse chords.',
    ],
    bass: [
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (1987 Acid 303 Squelch)' },
      { engine: 'bajo', preset: 'arp-acid-303-step', credit: 'BAJO (Acid 303 Glide Step Arp)' },
      { engine: 'volta', preset: 'volta-acid-303-diode', credit: 'VOLTA (303 Diode Ladder Acid)' },
      { engine: 'modular', preset: 'edm-acid-303', credit: 'MODULAR (Hardware Acid 303)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'clavinet-d6-autowah', credit: 'ELEKTRA (Clavinet D6 Auto-Wah)' },
      { engine: 'clavis', preset: 'vox-continental-65', credit: "CLAVIS ('65 Vox Continental)" },
      { engine: 'elektra', preset: 'wurli-200a-soul', credit: "ELEKTRA ('74 Jackin' Wurlitzer)" },
      { engine: 'clavis', preset: 'b3-jazz-888', credit: 'CLAVIS (South Side B3 Organ)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-arp-acid-303-seq', credit: 'AURA (Acid 303 16th Sequencer)' },
      { engine: 'volta', preset: 'volta-arp-acid-303-seq', credit: 'VOLTA (Acid 303 Glide Seq)' },
      { engine: 'onda', preset: 'Psytrance Acid 303 Arp', credit: 'ONDA (Warehouse 303 Arp)' },
      { engine: 'aura', preset: 'aura-chameleon-73', credit: "AURA ('73 Funk Acid Lead)" },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 Warehouse Poly)' },
      { engine: 'volta', preset: 'volta-gate-warehouse-techno', credit: 'VOLTA (Warehouse Dark Gate)' },
      { engine: 'modular', preset: 'edm-detroit-chord', credit: 'MODULAR (Detroit Chord Memory)' },
    ],
    uniqueSolo: [
      { engine: 'clavis', preset: 'vox-continental-65', credit: "CLAVIS ('65 Warehouse Vox Organ)" },
      { engine: 'clavis', preset: 'farfisa-compact-66', credit: "CLAVIS ('66 Farfisa Compact)" },
      { engine: 'aura', preset: 'aura-chameleon-73', credit: 'AURA (South Side Funk Lead)' },
      { engine: 'elektra', preset: 'clavinet-d6-superstition', credit: 'ELEKTRA (Clavinet D6 Solo)' },
    ],
  },
  'tokyo-deep': {
    styleId: 'tokyo-deep',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar crystalline ELEKTRA Dyno EP & rain bell intro -> 8-bar Shibuya pocket groove -> 8-bar neon swell -> 16-bar Tokyo Deep drop -> 8-bar TONOS Koto / Kyoto Rin Private Room break -> Drop 2.',
    productionTips: [
      'Highlight shimmering ELEKTRA Dyno Neo-Soul tines, Juno II stereo chorus, and audiophile high-headroom separation.',
      'Pair glossy city-pop major-9th/13th voice-leading with TONOS aged Paulownia Koto, Guzheng, and Kyoto temple bells.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Shibuya Sub Organ)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (Far East Organ Bass)' },
      { engine: 'gravis', preset: 'studio-five-string-active', credit: 'GRAVIS (Tokyo City-Pop Bass)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Ginza Velvet Sub)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'rhodes-dyno-neosoul', credit: 'ELEKTRA (Shibuya Dyno Rhodes)' },
      { engine: 'elektra', preset: 'cp80-arena-chorus', credit: 'ELEKTRA (CP-80 City-Pop Chorus)' },
      { engine: 'aura', preset: 'aura-sakamoto-ymo-79', credit: "AURA ('79 YMO Poly Keys)" },
      { engine: 'onda', preset: 'Silk Electric Tines', credit: 'ONDA (Silk Tokyo Tines)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-tokyo-79-lead', credit: "AURA ('79 Tokyo Neon Lead)" },
      { engine: 'clavis', preset: 'orchestral-celesta', credit: 'CLAVIS (Shibuya Glass Celesta)' },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (City Night Glitter Keys)' },
      { engine: 'tonos', preset: 'tonos-guzheng-bridge-crystal', credit: 'TONOS (Crystal Bridge Guzheng)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-sakamoto-ymo-79', credit: "AURA ('79 YMO Velvet Pad)" },
      { engine: 'vela', preset: 'aurora', credit: 'VELA (Shibuya Neon Aurora)' },
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Midnight Tokyo Rain Pad)' },
      { engine: 'modular', preset: 'scape-aurora', credit: 'MODULAR (Shibuya Aurora Drift)' },
    ],
    uniqueSolo: [
      { engine: 'tonos', preset: 'tonos-fukuyama-kiri-koto', credit: 'TONOS (Fukuyama Yaki-Sugi Koto)' },
      { engine: 'vela', preset: 'kyoto-temple-rin', credit: 'VELA (Kyoto Temple Rin Bell)' },
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Shibuya Noir Tenor Sax)' },
      { engine: 'cornu', preset: 'cornu-miles-harmon-trumpet', credit: 'CORNU (Ginza Harmon Trumpet)' },
    ],
  },
  'sa-3step': {
    styleId: 'sa-3step',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic 3-step shaker intro -> 8-bar Durban dotted-eighth kick lock -> 8-bar dark ritual build -> 16-bar cavernous 3-step Drop 1 -> 8-bar Ancestral Choir / Gimbri Private Room break -> Drop 2.',
    productionTips: [
      'Drive the dancefloor with South Africa’s signature 3-step dotted-eighth kick pulse [0, 3, 6, 8, 11, 14] / [0, 3, 6, 12] instead of plain 4-on-the-floor.',
      'Contrast dark menacing sub pressure and TONOS African string hooks with haunting ancestral choir pads.',
    ],
    bass: [
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg 3-Step Sub)' },
      { engine: 'bajo', preset: 'pulse-apex-tribal-punch', credit: 'BAJO (Pulse Tribal 3-Step Sub)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Durban Cavernous Sub)' },
      { engine: 'tonos', preset: 'tonos-essaouira-gnawa-gimbri', credit: 'TONOS (Gnawa Bass Gimbri)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'rhodes-velvet-lofi', credit: 'ELEKTRA (Soweto Midnight EP)' },
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Durban Dark Wood Pluck)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Joburg Velvet Poly)' },
      { engine: 'tonos', preset: 'tonos-kora', credit: 'TONOS (African Calabash Kora)' },
    ],
    lead: [
      { engine: 'vela', preset: 'javanese-bonang-kettle', credit: 'VELA (Hypnotic Metal Perc)' },
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (3-Step Marimba Lead)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Soweto Kalimba Hook)' },
      { engine: 'tonos', preset: 'tonos-kamale-ngoni', credit: 'TONOS (Kamale Ngoni Groove)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Dark Joburg Haze)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Durban Horizon Pad)' },
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Ancestral Choir Wash)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Ancestral Mist Choir)' },
      { engine: 'tonos', preset: 'tonos-mande-griot-kora', credit: 'TONOS (Griot Kora Solo)' },
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Dark Ritual Alto Flute)' },
      { engine: 'cornu', preset: 'cornu-solo-horn', credit: 'CORNU (Deep Ritual French Horn)' },
    ],
  },
  'tech-house': {
    styleId: 'tech-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar swung percussion intro -> 8-bar bass lock groove -> 8-bar tension roll -> 16-bar peak club drop with Bar 7 2-beat pocket break -> 8-bar minimal break -> Drop 2.',
    productionTips: [
      'Anchor on a snappy monophonic rubber/punch bass with short 90–140ms filter decay so kicks cut clean.',
      'Use Warehouse Rave minor-triad stabs, KLASMA house stabs, and dry acid squelches on Euclidean syncopated pockets.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Tech House Rubber Roller)' },
      { engine: 'bajo', preset: 'berlin-minimal-acid', credit: 'BAJO (Tresor Minimal Acid)' },
      { engine: 'aura', preset: 'aura-edm-tech-house-punch', credit: 'AURA (Tech House Ladder Punch)' },
      { engine: 'volta', preset: 'volta-tech-house-punch', credit: 'VOLTA (Tech House BJT Punch)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)' },
      { engine: 'klasma', preset: 'stab-house-chord', credit: 'KLASMA (Tech House Chord Stab)' },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Underground Phased Stab)' },
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (Club Analog Stab)' },
      { engine: 'modular', preset: 'edm-detroit-chord', credit: 'MODULAR (Detroit Chord Stab)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Hyper Acid)' },
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (1988 Acid 303 Squelch)' },
      { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA (Afterlife Techno Hook)' },
      { engine: 'klasma', preset: 'arp-pluck-house', credit: 'KLASMA (Tech House Arp Pluck)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Sidechain Pump Pad)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Warm Pad)' },
      { engine: 'modular', preset: 'edm-pumping-pad', credit: 'MODULAR (Club Pumping Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Buchla 259 Wavefold)' },
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)' },
      { engine: 'klasma', preset: 'lead-vowel-sing', credit: 'KLASMA (Vocal Formant Hook)' },
    ],
  },
  'melodic-techno': {
    styleId: 'melodic-techno',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic intro -> 8-bar cinematic build -> 16-bar Afterlife rolling drop -> 12-bar ARCO/cathedral brass breakdown -> 4-bar tension slam -> 24-bar peak anthem drop 2.',
    productionTips: [
      'Contrast relentless K-B-B-B rolling 16th bass with soaring wide CS-80/Afterlife saw brass, hypnotic arps, and progressive plucks.',
      'Open the drop filter gradually across 16 bars and bloom ARCO full strings + ethereal VELA choir in Breakdown & Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Melodic Techno Warehouse)' },
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Afterlife Rolling 16th)' },
      { engine: 'bajo', preset: 'arp-melodic-techno-seq', credit: 'BAJO (Melodic Techno 16th Seq)' },
      { engine: 'aura', preset: 'aura-arp-techno-960-bass', credit: 'AURA (Techno 960 Bassline)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Melodic Techno Hypnotic Arp', credit: 'ONDA (Afterlife Hypnotic Arp)' },
      { engine: 'onda', preset: 'Melodic Techno Stutter Gate', credit: 'ONDA (Melodic Stutter Gate)' },
      { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (Progressive Analog Pluck)' },
      { engine: 'onda', preset: 'Synthwave Juno Neon Brass', credit: 'ONDA (Juno Neon Brass)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA (Afterlife Detuned Saw)' },
      { engine: 'aura', preset: 'aura-edm-melodic-techno-brass', credit: 'AURA (Afterlife Analog Brass)' },
      { engine: 'volta', preset: 'volta-melodic-techno-brass', credit: 'VOLTA (Melodic Techno Brass)' },
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (CS-80 Vangelis Brass)' },
    ],
    pad: [
      { engine: 'vela', preset: 'aurora', credit: 'VELA (Aurora Shimmer)' },
      { engine: 'arco', preset: 'arco-sul-tasto-film', credit: 'ARCO (Afterlife Cinema Strings)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Starfield Horizon Pad)' },
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Blade Rain Analog Swell)' },
    ],
    uniqueSolo: [
      { engine: 'arco', preset: 'arco-solo-cello-expressive', credit: 'ARCO (Expressive Cinema Cello)' },
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Lead)' },
      { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (8-Horn Cinema Choir)' },
    ],
  },
  'peak-techno': {
    styleId: 'peak-techno',
    eraId: '80s-chicago-detroit',
    structureNotes: '8-bar industrial rumble intro -> 16-bar hypnotic lock -> 8-bar 3-stage acid build -> 16-bar warehouse peak 1 -> 8-bar dark break -> 16-bar peak 2 -> 8-bar DJ outro.',
    productionTips: [
      'Anchor on low-passed Berghain kick rumble (34–128 Hz) ducked on every transient so it swells between kicks.',
      'Pair gated polyrhythmic Berlin bass, diode 303 acid squelch, and dark KLASMA/VOLTA warehouse stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (Acid 303 Scorched Squelch)' },
      { engine: 'bajo', preset: 'gate-berlin-techno-poly', credit: 'BAJO (Berlin Polyrhythm Gate)' },
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Berlin Warehouse Bass)' },
      { engine: 'volta', preset: 'volta-acid-303-diode', credit: 'VOLTA (303 Diode Acid)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)' },
      { engine: 'volta', preset: 'volta-gate-warehouse-techno', credit: 'VOLTA (Warehouse Dark Gate)' },
      { engine: 'klasma', preset: 'stab-rave-hoover', credit: 'KLASMA (Berghain Rave Hoover)' },
      { engine: 'aura', preset: 'aura-gate-warehouse-techno', credit: 'AURA (Warehouse Pulse Gate)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (Warehouse 303 Squelch)' },
      { engine: 'onda', preset: 'Cyberpunk 16th Pulse', credit: 'ONDA (Cyberpunk 16th Pulse)' },
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Acid Lead)' },
      { engine: 'modular', preset: 'edm-hoover', credit: 'MODULAR (Warehouse Modular Hoover)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Warehouse Rain Swell)' },
      { engine: 'onda', preset: 'Dark Cinema Tension Gate', credit: 'ONDA (Dark Tension Gate)' },
      { engine: 'volta', preset: 'volta-scifi-notch-horizon', credit: 'VOLTA (Cytomic Dark Horizon)' },
      { engine: 'modular', preset: 'scape-rust-machines', credit: 'MODULAR (Rust Belt Machines)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (CS-80 Warehouse Lead)' },
      { engine: 'cornu', preset: 'cornu-trailer-low-braam', credit: 'CORNU (Warehouse Low Brass)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Brass)' },
    ],
  },
  trance: {
    styleId: 'trance',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar intro -> 8-bar euphoric 3-stage build -> 16-bar anthem drop 1 -> 12-bar ARCO/harp/choir breakdown -> 4-bar slam build -> 24-bar soaring octave drop 2.',
    productionTips: [
      'Stack gated Ibiza supersaws, 16th euphoric trance arps, and rolling 4-band K-B-B-B saw bass.',
      'Resolve Breakdown chords with ARCO symphonic strings, VELA shimmer choir, or CLAVIS concert grand before Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Uplifting Trance Saw)' },
      { engine: 'bajo', preset: 'gate-trance-4band-bass', credit: 'BAJO (Ibiza 4-Band Gate Bass)' },
      { engine: 'bajo', preset: 'arp-trance-rolling-16th', credit: 'BAJO (Trance Rolling 16th Arp)' },
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Rolling 16th Trance Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Classic Trance Gate Saw)' },
      { engine: 'volta', preset: 'volta-gate-ibiza-trance', credit: 'VOLTA (Ibiza Trance Gate)' },
      { engine: 'aura', preset: 'aura-gate-ibiza-trance', credit: 'AURA (Ibiza Supersaw Gate)' },
      { engine: 'modular', preset: 'edm-supersaw-anthem', credit: 'MODULAR (Supersaw Anthem)' },
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Uplifting Supersaw)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Anthem Hypersaw)' },
      { engine: 'onda', preset: 'Uplifting Trance 16th Arp', credit: 'ONDA (Uplifting Trance 16th Arp)' },
      { engine: 'volta', preset: 'volta-arp-trance-euphoria', credit: 'VOLTA (Trance Euphoria 16th Arp)' },
      { engine: 'aura', preset: 'aura-arp-trance-euphoria', credit: 'AURA (Analog Euphoria Arp)' },
      { engine: 'klasma', preset: 'arp-trance-pluck', credit: 'KLASMA (Trance Pluck Arp)' },
    ],
    pad: [
      { engine: 'vela', preset: 'vela-edm-trance-shimmer-pad', credit: 'VELA (Euphoric Trance Glass Pad)' },
      { engine: 'onda', preset: 'Euro-Trance Euphoric Gate Pad', credit: 'ONDA (Euro-Trance Gate Pad)' },
      { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Symphonic Trance Strings)' },
      { engine: 'vela', preset: 'vela-gate-trance-shimmer', credit: 'VELA (Trance Shimmer Gate)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Grand Pedal Harp)' },
      { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Euphoric Breakdown Grand)' },
      { engine: 'arco', preset: 'arco-solo-violin', credit: 'ARCO (Soaring Solo Violin)' },
      { engine: 'aulos', preset: 'aulos-concert-flute', credit: 'AULOS (Silver Concert Flute)' },
    ],
  },
  'liquid-dnb': {
    styleId: 'liquid-dnb',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar crisp 174 break intro -> 8-bar roll-in -> 24-bar liquid roller 1 -> 8-bar soulful ELEKTRA Rhodes/AULOS Sax break -> 4-bar snare lift -> 20-bar ride-shimmer roller 2.',
    productionTips: [
      'Tune the DnB kick +1 octave (73–138 Hz) so it punches cleanly ABOVE the 40–65 Hz gliding KLASMA/BAJO Butter Reese sub.',
      'Layer ghost snares at 35–42% velocity inside the 16th hat/shaker shuffle under ELEKTRA Rhodes & ARCO silk strings.',
    ],
    bass: [
      { engine: 'bajo', preset: 'liquid-dnb-butter-sub', credit: 'BAJO (Liquid Butter Reese)' },
      { engine: 'klasma', preset: 'reese-liquid', credit: 'KLASMA (Liquid DnB Reese)' },
      { engine: 'aura', preset: 'aura-edm-liquid-dnb-reese', credit: 'AURA (Liquid Analog Reese)' },
      { engine: 'onda', preset: 'Liquid DnB Reese', credit: 'ONDA (Liquid DnB Reese)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Liquid Suitcase)" },
      { engine: 'elektra', preset: 'rhodes-phased-fusion', credit: 'ELEKTRA (Phased Fusion Rhodes)' },
      { engine: 'clavis', preset: 'nordic-felt-upright', credit: 'CLAVIS (Liquid Felt Piano)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Liquid Chords)' },
    ],
    lead: [
      { engine: 'klasma', preset: 'arp-liquid-roll', credit: 'KLASMA (Liquid Roll Arp)' },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (Glitter Liquid Keys)' },
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Liquid Cinema Flute)' },
      { engine: 'onda', preset: 'Neo-Soul Broken Harp Arp', credit: 'ONDA (Liquid Broken Harp)' },
    ],
    pad: [
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
      { engine: 'arco', preset: 'arco-rnb-90s-silk-violins', credit: 'ARCO (Liquid Silk Strings)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Vocal Wash)' },
      { engine: 'aura', preset: 'aura-cine-scifi-horizon', credit: 'AURA (Horizon Analog Pad)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (Liquid Soul Alto Sax)' },
      { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Vibraphone)' },
      { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Liquid Velvet Flugelhorn)' },
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)' },
    ],
  },
  'future-bass': {
    styleId: 'future-bass',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar atmospheric intro -> 8-bar emotional 3-stage build + tapeStop -> 16-bar lush maj9 sidechain-chop drop 1 -> 8-bar intimate break -> 8-bar build 2 -> 24-bar sparkling arp drop 2.',
    productionTips: [
      'Voice chords in lush open Drop-2 maj9 / add9 voicings and pump them cleanly with sidechain chopper gates & stereo chorus.',
      'Pair warm sustained sub-saw with glistening VELA crystal keys, KLASMA sparkle arps, and ONDA Future Bass Sparkle Arps.',
    ],
    bass: [
      { engine: 'bajo', preset: 'future-bass-wide-subsaw', credit: 'BAJO (Future Bass Wide Sub-Saw)' },
      { engine: 'bajo', preset: 'gate-future-sidechain-sub', credit: 'BAJO (Sidechain Gate Sub)' },
      { engine: 'klasma', preset: 'wob-future-chord', credit: 'KLASMA (Future Chord Bass)' },
      { engine: 'bajo', preset: '808-cathedral', credit: 'BAJO (808 Cathedral)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Future Bass Lush Swell)' },
      { engine: 'onda', preset: 'Future Bass Sidechain Chopper', credit: 'ONDA (Future Sidechain Chopper)' },
      { engine: 'volta', preset: 'volta-gate-future-bass-chop', credit: 'VOLTA (Future Super-Chord Chop)' },
      { engine: 'aura', preset: 'aura-gate-future-sidechain', credit: 'AURA (Future Saw-Ramp Pump)' },
      { engine: 'klasma', preset: 'stab-future-chord', credit: 'KLASMA (Future Bass Chord Stab)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Future Bass Crystal Sparkle Arp', credit: 'ONDA (Future Crystal Sparkle Arp)' },
      { engine: 'volta', preset: 'volta-arp-future-sparkle', credit: 'VOLTA (Future Crystal Chord Arp)' },
      { engine: 'aura', preset: 'aura-arp-future-shimmer', credit: 'AURA (Future Crystal Cascade)' },
      { engine: 'vela', preset: 'vela-edm-future-crystal-keys', credit: 'VELA (Future Crystal Keys)' },
      { engine: 'klasma', preset: 'lead-future-pluck', credit: 'KLASMA (Future Pluck Lead)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)' },
      { engine: 'vela', preset: 'vela-gate-future-glass', credit: 'VELA (Future Crystal Chop Gate)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Glass Wash)' },
      { engine: 'modular', preset: 'edm-future-chords', credit: 'MODULAR (Future Bass Chords)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'vela-arp-future-chime', credit: 'VELA (Future Sparkle Chime)' },
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Thru-Zero Phase Bell)' },
      { engine: 'tonos', preset: 'tonos-guzheng-bridge-crystal', credit: 'TONOS (Crystal Bridge Guzheng)' },
      { engine: 'clavis', preset: 'orchestral-celesta', credit: 'CLAVIS (Orchestral Celesta)' },
    ],
  },
  'uk-garage': {
    styleId: 'uk-garage',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar 24% swung skippy intro -> 8-bar organ bounce groove -> 8-bar build -> 16-bar South London 2-step drop -> 8-bar soulful ELEKTRA EP/AULOS Sax break -> Drop 2.',
    productionTips: [
      'Apply 22–26% 16th-note MPC swing on hats, rims, and staccato shuffle-gate organ chords while keeping kicks rock-tight.',
      'Pair rubbery FM-warped garage sub bass with ELEKTRA Dyno EP hooks and CLAVIS Hammond B3 stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (UKG 2-Step Bounce Organ)' },
      { engine: 'onda', preset: 'UK Garage 2-Step Warp Bass', credit: 'ONDA (UKG 2-Step Warp Bass)' },
      { engine: 'aura', preset: 'aura-edm-ukg-organ-bass', credit: 'AURA (UKG Analog Organ Bass)' },
      { engine: 'klasma', preset: 'sub-wobble', credit: 'KLASMA (South London Warp Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'UKG 2-Step Shuffle Gate Organ', credit: 'ONDA (UKG Shuffle Gate Organ)' },
      { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (UKG Organ Pluck)' },
      { engine: 'elektra', preset: 'rhodes-dyno-neosoul', credit: 'ELEKTRA (South London Dyno EP)' },
      { engine: 'clavis', preset: 'b3-soul-rnb-c3', credit: 'CLAVIS (2-Step Soul B3 Organ)' },
      { engine: 'volta', preset: 'volta-ukg-organ-bass', credit: 'VOLTA (UKG Organ Chords)' },
    ],
    lead: [
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: 'ELEKTRA (Midnight 2-Step Suitcase)' },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (2-Step Glitter Keys)' },
      { engine: 'klasma', preset: 'stab-organ', credit: 'KLASMA (Pirate Radio Organ Stab)' },
      { engine: 'aura', preset: 'aura-rnb-neosoul-tine-poly', credit: 'AURA (South London Tines)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Poly)' },
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Pirate Radio Night Pad)' },
      { engine: 'volta', preset: 'volta-gate-rnb-velvet-pulse', credit: 'VOLTA (Velvet R&B Gate Pad)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-alto-sax-soul', credit: 'AULOS (South London Alto Sax)' },
      { engine: 'volta', preset: 'volta-thermal-tube-keys', credit: 'VOLTA (Thermal Tube Keys)' },
      { engine: 'cornu', preset: 'cornu-soul-cup-trumpet', credit: 'CORNU (Cup-Mute Soul Trumpet)' },
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (South London Velvet Sax)' },
    ],
  },
  amapiano: {
    styleId: 'amapiano',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar swung shaker intro -> 8-bar soulful ELEKTRA Rhodes groove -> 8-bar tension percussion build -> 16-bar Joburg log-drum drop -> 8-bar TONOS Kora / AULOS Sax break -> Drop 2.',
    productionTips: [
      'Hold back the bouncy pitched log-drum riff on bars 1–2, then unleash the syncopated Joburg bounce on bars 3–4.',
      'Weave continuous 16th-note dynamic shakers with ELEKTRA velvet Rhodes 9ths, TONOS Kora/Ngoni plucks, and AULOS soulful sax.',
    ],
    bass: [
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Amapiano Deep Log Drum)' },
      { engine: 'bajo', preset: 'pulse-apex-tribal-punch', credit: 'BAJO (Pulse Joburg Log Sub)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Private School Sub)' },
    ],
    harmony: [
      { engine: 'elektra', preset: 'rhodes-velvet-lofi', credit: 'ELEKTRA (Joburg Velvet Rhodes)' },
      { engine: 'elektra', preset: 'rhodes-73-suitcase', credit: "ELEKTRA ('73 Private School EP)" },
      { engine: 'onda', preset: 'Neo-Soul Detuned Poly Chords', credit: 'ONDA (Private School Poly)' },
      { engine: 'clavis', preset: 'b3-soul-rnb-c3', credit: 'CLAVIS (Soweto Warm B3 Chords)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Afro Wooden Marimba)' },
      { engine: 'tonos', preset: 'tonos-kora', credit: 'TONOS (West African Kora Lead)' },
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (Afro Marimba Lead)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Joburg Organic Kalimba)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 ARP Solina)' },
      { engine: 'arco', preset: 'arco-rnb-90s-silk-violins', credit: 'ARCO (Private School Strings)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Sunset Strings)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-tenor-sax-noir', credit: 'AULOS (Joburg Tenor Sax)' },
      { engine: 'tonos', preset: 'tonos-mande-griot-kora', credit: 'TONOS (Griot Kora Solo)' },
      { engine: 'vela', preset: 'koto-bamboo-bridge', credit: 'VELA (Wooden Koto Harp)' },
      { engine: 'cornu', preset: 'cornu-flugelhorn-ballad', credit: 'CORNU (Private School Flugelhorn)' },
    ],
  },
  'booty-bass': {
    styleId: 'booty-bass',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar 808 trunk intro -> 8-bar cowbell & stab groove -> 8-bar 3-stage rush + tapeStop -> 16-bar 808/AULOS Flute drop 1 -> 8-bar Concert Flute / Brass break -> Drop 2.',
    productionTips: [
      'Lock deep sustained key-tuned KLASMA/BAJO 808 sub booms with octave-up glide turnarounds and classic TR-808 cowbells.',
      'Contrast dark trunk 808 weight with breathy AULOS trap flutes (C5–A6) and biting Warehouse Rave / CORNU brass stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'pulse-apex-808-slide', credit: 'BAJO (Pulse Apex 808 Slide Sub)' },
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz 808 Punch Master)' },
      { engine: 'klasma', preset: 'sub-808-punch', credit: 'KLASMA (Detroit Trunk 808)' },
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Octave-Slide Deep 808)' },
    ],
    harmony: [
      { engine: 'cornu', preset: 'cornu-pulse-apex-horn-stabs', credit: 'CORNU (Pulse Apex Brass Stabs)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Miami Rave Stabs)' },
      { engine: 'klasma', preset: 'stab-rave-hoover', credit: 'KLASMA (Detroit Rave Hoover)' },
      { engine: 'cornu', preset: 'cornu-trap-brass-hits', credit: 'CORNU (Trunk Brass Staccato)' },
    ],
    lead: [
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Breath Attack Trap Flute)' },
      { engine: 'aulos', preset: 'aulos-concert-flute', credit: 'AULOS (Silver Concert Flute)' },
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Cinema Alto Flute)' },
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Wooden Traverso Flute)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Razor Acid Counter)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 Dark Poly Bed)' },
      { engine: 'klasma', preset: 'stab-fifth-brass', credit: 'KLASMA (Fifth Brass Counter)' },
    ],
    uniqueSolo: [
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Trap Breath Flute Solo)' },
      { engine: 'aura', preset: 'aura-hh-gfunk-worm', credit: 'AURA (West Coast Glide Lead)' },
      { engine: 'cornu', preset: 'cornu-blues-plunger-trombone', credit: 'CORNU (Growl Plunger Trombone)' },
    ],
  },
  'dubstep-wobble': {
    styleId: 'dubstep-wobble',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar dark tension intro -> 8-bar 3-stage rush + 2-beat silence/tapeStop -> 16-bar KLASMA/BAJO Talking Wobble & Flute Drop 1 -> 8-bar Haunted Flute/Riddim Break -> 8-bar Build 2 -> 24-bar Ghost-Gate Drop 2.',
    productionTips: [
      'Separate sub (<125 Hz pure mono sine) from overdriven talking KLASMA/BAJO vowel growl so wobbles hit with surgical clarity.',
      'Trade call-and-response punches: Wobble + Ghost-Gate owns beats 1–3; haunting AULOS Flute & KLASMA/VOLTA Razor Lead answer cleanly!',
    ],
    bass: [
      { engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Tearout Ruin Monster)' },
      { engine: 'klasma', preset: 'wob-classic-18', credit: 'KLASMA (Classic 1/8 Wobble)' },
      { engine: 'bajo', preset: 'yeti-growl', credit: 'BAJO (Yeti Formant Wobble)' },
      { engine: 'klasma', preset: 'growl-fm-yoi', credit: 'KLASMA (Talking FM Yoi Growl)' },
      { engine: 'volta', preset: 'volta-dubstep-wavefold-growl', credit: 'VOLTA (Wavefold Dubstep Growl)' },
    ],
    harmony: [
      { engine: 'aulos', preset: 'aulos-alto-flute-cinema', credit: 'AULOS (Haunted Cinema Flute)' },
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Dark Breath Flute)' },
      { engine: 'klasma', preset: 'stab-growl-chord', credit: 'KLASMA (Dark Wobble Chord)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-subtone', credit: 'LYRA (Dark Subtone Flute)' },
    ],
    lead: [
      { engine: 'klasma', preset: 'lead-sync-scream', credit: 'KLASMA (Hard-Sync Screamer)' },
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Rage Razor Lead)' },
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Rage Hard-Sync Razor)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Hyper-Trap Razor Lead)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-gate-cyber-ring-strobe', credit: 'AURA (Cyber Ring-Mod Strobe)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Dark Horizon Pad)' },
      { engine: 'volta', preset: 'volta-scifi-notch-horizon', credit: 'VOLTA (Cytomic Dark Horizon)' },
      { engine: 'modular', preset: 'hvy-metal-choir', credit: 'MODULAR (Dark Metal Choir)' },
    ],
    uniqueSolo: [
      { engine: 'klasma', preset: 'glitch-stutter-growl', credit: 'KLASMA (Stutter Growl Solo)' },
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Gate)' },
      { engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Tearout Metal Growl)' },
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Haunted Breath Flute)' },
    ],
  },
  riddim: {
    styleId: 'riddim',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar eerie rolling intro -> 8-bar fakeout build + reverse croak -> 16-bar swung quarter-note Riddim stomp -> 8-bar dark chimes break -> 16-bar frantic double-time trench Drop 2.',
    productionTips: [
      'Lock quarter-note swung KLASMA/BAJO vowel-chop bass and FM frog croaks tightly around the monstrous Beat-3 snare/clap stomp.',
      'Use bass-disappears-beneath-breakbeat dropouts and pre-drop silence fakeouts to make every drop slam twice as hard.',
    ],
    bass: [
      { engine: 'bajo', preset: 'riddim-vowel-chop', credit: 'BAJO (Riddim Vowel Chop)' },
      { engine: 'klasma', preset: 'vowel-riddim-ah', credit: 'KLASMA (Riddim Vowel Ah)' },
      { engine: 'bajo', preset: 'gate-riddim-sub-solid', credit: 'BAJO (Riddim Sub-Solid Chop)' },
      { engine: 'klasma', preset: 'wob-gated', credit: 'KLASMA (Gated Trench Wobble)' },
      { engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Trench Tearout Growl)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Trench Metallic Stabs)' },
      { engine: 'klasma', preset: 'stab-growl-chord', credit: 'KLASMA (Trench Growl Chord)' },
      { engine: 'vela', preset: 'vela-gate-cyber-metal', credit: 'VELA (Cyber Metal Strobe Gate)' },
      { engine: 'aulos', preset: 'aulos-bass-clarinet-thriller', credit: 'AULOS (Dark Trench Clarinet)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Trench Metal Growl)' },
      { engine: 'klasma', preset: 'vowel-chatter', credit: 'KLASMA (Riddim Vowel Chatter)' },
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Hard-Sync Trench Lead)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Trench Razor Synth)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-gate-cyberpunk-wavefold', credit: 'VOLTA (Cyber Wavefold Strobe)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Dark Horizon Pad)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Subterranean Bed)' },
    ],
    uniqueSolo: [
      { engine: 'klasma', preset: 'glitch-machine-wob', credit: 'KLASMA (Machine Wobble Solo)' },
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Solo)' },
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Eerie Trench Bell)' },
    ],
  },
  'uk-grime': {
    styleId: 'uk-grime',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar East London 140 skippy intro -> 8-bar Eski brass/square tease -> 8-bar tension build -> 16-bar elastic 808 Grime drop -> 8-bar Pirate Radio ARCO/Strings break -> 16-bar frantic Grime Drop 2.',
    productionTips: [
      'Pair razor icy square/sync Eskibeat leads with elastic octave-sliding 808 sub bass, ARCO spiccato stabs, and crisp 140 BPM rims.',
      'Leave gritty open midrange pockets for call-and-response syncopation and CORNU dark brass hits.',
    ],
    bass: [
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Grime Octave-Slide 808)' },
      { engine: 'klasma', preset: 'growl-snarl-hip', credit: 'KLASMA (East London Grime Snarl)' },
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (East London Spinz 808)' },
      { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (Eski Bounce Organ Bass)' },
    ],
    harmony: [
      { engine: 'arco', preset: 'arco-pizzicato-chamber', credit: 'ARCO (Grime Pizzicato Stabs)' },
      { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (East London Eski Pluck)' },
      { engine: 'cornu', preset: 'cornu-trap-brass-hits', credit: 'CORNU (Bow E3 Brass Hits)' },
      { engine: 'volta', preset: 'volta-ukg-organ-bass', credit: 'VOLTA (Grime Organ Stabs)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Icy Eskibeat Lead)' },
      { engine: 'klasma', preset: 'lead-electro-square', credit: 'KLASMA (Bow E3 Square Lead)' },
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Grime Brass Lead)' },
      { engine: 'onda', preset: 'Memphis Phonk Cowbell FM', credit: 'ONDA (Eski Metallic Bell)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Pirate Radio Haze)' },
      { engine: 'arco', preset: 'arco-sul-tasto-film', credit: 'ARCO (Dark London Strings)' },
      { engine: 'volta', preset: 'volta-noir-rain-pad', credit: 'VOLTA (East London Noir Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Eski Metallic Solo)' },
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Dark Grime Flute)' },
      { engine: 'aura', preset: 'aura-hh-gfunk-worm', credit: 'AURA (Eski Glide Lead)' },
    ],
  },
  glitchcore: {
    styleId: 'glitchcore',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar fractured hyper-perc intro -> 8-bar stutter-flanger build -> 16-bar KLASMA/ONDA Glitchcore chop drop -> 8-bar glass-bell ethereal break -> 16-bar frantic hyper-breakbeat Drop 2.',
    productionTips: [
      'Contrast shattered 32nd-note chopped breakbeats and KLASMA digital-chew bass stutters against shimmering glass-mallet arps.',
      'Use aggressive L/R stereo stutter gates, hyperpop ratchet arps, and rapid micro-percussion across the panorama.',
    ],
    bass: [
      { engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Hyper-Glitch Blown 808)' },
      { engine: 'klasma', preset: 'growl-digital-chew', credit: 'KLASMA (Digital Chew Glitch Bass)' },
      { engine: 'klasma', preset: 'neuro-bitgrind', credit: 'KLASMA (Neuro Bitgrind Bass)' },
      { engine: 'bajo', preset: 'neurofunk-foghorn-ripper', credit: 'BAJO (Glitch Neuro Reese)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Hyperclub Saw Wall)' },
      { engine: 'onda', preset: 'Glitch Formant Stutter Gate', credit: 'ONDA (Formant Stutter Gate)' },
      { engine: 'volta', preset: 'volta-gate-hyperpop-tzfm', credit: 'VOLTA (Hyperpop TZ-FM Gate)' },
      { engine: 'aura', preset: 'aura-gate-hyperpop-stutter', credit: 'AURA (Hyperpop Shimmer Gate)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Hyperpop Glitch Ratchet Arp', credit: 'ONDA (Hyperpop Ratchet Arp)' },
      { engine: 'klasma', preset: 'arp-hyperpop-chirp', credit: 'KLASMA (Hyperpop Chirp Arp)' },
      { engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Hyperpop Glitch Lead)' },
      { engine: 'klasma', preset: 'glitch-broken-arp', credit: 'KLASMA (Broken Glitch Arp)' },
    ],
    pad: [
      { engine: 'vela', preset: 'aurora', credit: 'VELA (Aurora Glass Shimmer)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Hyper Wash)' },
      { engine: 'aura', preset: 'aura-cine-scifi-horizon', credit: 'AURA (Cyber Horizon Pad)' },
    ],
    uniqueSolo: [
      { engine: 'klasma', preset: 'glitch-vowel-stutter', credit: 'KLASMA (Vowel Stutter Solo)' },
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Hyper FM Glass Bell)' },
      { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Glass Halo)' },
    ],
  },
  'trap-festival': {
    styleId: 'trap-festival',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar cinematic CORNU horn intro -> 8-bar 3-stage festival trap rush + tapeStop -> 16-bar seismic 808/brass Drop 1 -> 8-bar cathedral choir break -> 16-bar furious Trap Drop 2.',
    productionTips: [
      'Anchor the low end on sustained Spinz & KLASMA distorted 808 booms while slicing tops with 32nd pitch-drop trap hat rolls.',
      'Pair real CORNU Trap Brass & Trailer Braams with AULOS breath flute and dead-silent 2-beat drop fakeouts.',
    ],
    bass: [
      { engine: 'bajo', preset: 'pulse-apex-808-slide', credit: 'BAJO (Pulse Apex 808 Slide Sub)' },
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz Festival 808)' },
      { engine: 'klasma', preset: 'sub-808-distorted', credit: 'KLASMA (Distorted Festival 808)' },
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Octave-Slide Trap 808)' },
    ],
    harmony: [
      { engine: 'cornu', preset: 'cornu-pulse-apex-horn-stabs', credit: 'CORNU (Pulse Apex Brass Stabs)' },
      { engine: 'cornu', preset: 'cornu-pulse-rodeo-braam', credit: 'CORNU (Pulse Apex Subterranean Braam)' },
      { engine: 'cornu', preset: 'cornu-trap-brass-hits', credit: 'CORNU (Atlanta Trap Brass Hits)' },
      { engine: 'volta', preset: 'volta-gate-trailer-brass-pulse', credit: 'VOLTA (Trailer Brass Pulse)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Festival Trap Lead)' },
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Atlanta Trap Breath Flute)' },
      { engine: 'volta', preset: 'volta-arp-trap-dark-bell', credit: 'VOLTA (Dark Trap Bell Arp)' },
      { engine: 'onda', preset: 'Trap Dark Music-Box Arp', credit: 'ONDA (Trap Dark Music-Box)' },
    ],
    pad: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Cathedral Trap Choir)' },
      { engine: 'arco', preset: 'arco-trailer-marcato', credit: 'ARCO (Epic Marcato Strings)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Vocal Wash)' },
    ],
    uniqueSolo: [
      { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (8-Horn Stadium Choir)' },
      { engine: 'aulos', preset: 'aulos-trap-breath-flute', credit: 'AULOS (Trap Breath Flute Solo)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Solo)' },
    ],
  },
  hardstyle: {
    styleId: 'hardstyle',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar 150 BPM reverse-bass intro -> 8-bar euphoric supersaw build -> 16-bar pitched Tok-Kick anthem Drop 1 -> 12-bar ARCO/cathedral choir break -> 24-bar raw climax Drop 2.',
    productionTips: [
      'Pitch the Hardstyle Tok-Kick tail cleanly with the chord root on Drop climaxes while driving real BAJO Reverse Bass.',
      'Contrast aggressive 150 BPM distorted tok-kicks with ONDA Hardstyle Screamer, VOLTA Diode Screech, and ARCO/VELA choir breaks.',
    ],
    bass: [
      { engine: 'bajo', preset: 'hardstyle-reverse-bass', credit: 'BAJO (Hardstyle Reverse Bass)' },
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (150 BPM Rolling Saw)' },
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (Rawstyle Acid Bass)' },
      { engine: 'bajo', preset: 'gate-trance-4band-bass', credit: 'BAJO (Euphoric 4-Band Bass)' },
    ],
    harmony: [
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Anthem Supersaw)' },
      { engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Defqon Gate Supersaw)' },
      { engine: 'aura', preset: 'aura-edm-trance-supersaw', credit: 'AURA (10-Voice Euphoric Saw)' },
      { engine: 'modular', preset: 'edm-supersaw-anthem', credit: 'MODULAR (Supersaw Wall)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Hardstyle Euphoric Screamer', credit: 'ONDA (Hardstyle Screamer)' },
      { engine: 'volta', preset: 'volta-hardstyle-screech', credit: 'VOLTA (Hardstyle Diode Screech)' },
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Euphoric Lead)' },
      { engine: 'klasma', preset: 'lead-hyper-saw', credit: 'KLASMA (Rawstyle Hyper Saw)' },
    ],
    pad: [
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Defqon Glass Choir)' },
      { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Cathedral Anthem Strings)' },
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Cathedral Rave Choir)' },
      { engine: 'clavis', preset: 'cathedral-grand-tutti', credit: 'CLAVIS (Cathedral Pipe Organ)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Cathedral Break Harp)' },
      { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (Defqon Epic Horns)' },
      { engine: 'clavis', preset: 'fazioli-f308', credit: 'CLAVIS (Euphoric Breakdown Piano)' },
    ],
  },
  'vyra-melodic': {
    styleId: 'vyra-melodic',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar mainstage intro -> 8-bar 3-stage festival build + tapeStop -> 16-bar future rave drop 1 -> 12-bar ARCO/cathedral brass Only Yours -> 4-bar slam -> 24-bar peak euphoria drop 2.',
    productionTips: [
      'Combine Afterlife dark rolling bass with Tomorrowland gated supersaw walls and soaring VOLTA Monolith / CORNU cinema brass leads.',
      'Use automated stereo flangers, ping-pong delay throws, and Chora DAW parameter animators across builds and mid-drop lifts.',
    ],
    bass: [
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Melodic Rave Bass)' },
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Mainstage Warehouse Bass)' },
      { engine: 'bajo', preset: 'gate-trance-4band-bass', credit: 'BAJO (Mainstage 4-Band Gate)' },
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Festival Rolling Saw)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Future Rave Gate Saw)' },
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Stadium Supersaw Swell)' },
      { engine: 'volta', preset: 'volta-gate-ibiza-trance', credit: 'VOLTA (Mainstage Gate Saw)' },
      { engine: 'aura', preset: 'aura-edm-trance-supersaw', credit: 'AURA (10-Voice Mainstage Saw)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-super-monolith', credit: 'VOLTA (Dual-Era Monolith)' },
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Anthem Saw)' },
      { engine: 'aura', preset: 'aura-edm-melodic-techno-brass', credit: 'AURA (Mainstage Rave Brass)' },
      { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA (Afterlife Anthem Lead)' },
    ],
    pad: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)' },
      { engine: 'arco', preset: 'arco-full-strings', credit: 'ARCO (Mainstage Cinema Strings)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Starfield Horizon)' },
      { engine: 'vela', preset: 'vela-edm-trance-shimmer-pad', credit: 'VELA (Mainstage Shimmer Glass)' },
    ],
    uniqueSolo: [
      { engine: 'cornu', preset: 'cornu-epic-horn-ensemble', credit: 'CORNU (Mainstage 8-Horn Choir)' },
      { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Prophet-5 Rev 1 Brass)' },
      { engine: 'arco', preset: 'arco-solo-cello-expressive', credit: 'ARCO (Expressive Cinema Cello)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Brass)' },
    ],
  },
  // The wider palette (hip-hop, R&B, rock, jazz, pop, latin, afro, funk, dark house, tribal).
  ...WIDE_PRESET_VAULT,
};

/**
 * Compact, grounded EDM production & preset reference string for Chora's Music Council
 * (`services/melos/council/musicKnowledge.ts` `knowledgeGrounding()`).
 */
export function edmCouncilGrounding(genreHint?: string): string {
  const q = (genreHint ?? '').toLowerCase();
  const matchedVault = Object.values(EDM_PRESET_VAULT).find(
    (v) => q && (v.styleId.includes(q) || q.includes(v.styleId.replace('-', ' '))),
  );
  const parts: string[] = [];
  parts.push(
    'EDM Chart Lineages (1980s–2020s): ' +
      EDM_ERA_LINEAGES.map((e) => `${e.decade} ${e.title} (${e.chartIcons})`).join(' | '),
  );
  parts.push(
    'EDM Mix Engineers: ' +
      MIX_ENGINEER_PROFILES.map((m) => `${m.name} [${m.moniker}]: ${m.specialty}`).join(' | '),
  );
  if (matchedVault) {
    parts.push(
      `EDM Genre Blueprint (${matchedVault.styleId}): ${matchedVault.structureNotes} ` +
        `Bass presets: ${matchedVault.bass.map((p) => `${p.engine}:${p.preset}`).join(', ')}; ` +
        `Harmony: ${matchedVault.harmony.map((p) => `${p.engine}:${p.preset}`).join(', ')}; ` +
        `Lead: ${matchedVault.lead.map((p) => `${p.engine}:${p.preset}`).join(', ')}. ` +
        `Production rules: ${matchedVault.productionTips.join(' ')}`,
    );
  } else {
    parts.push(
      'Plajah Full 16-Engine Pro & Discovered by Pulse Preset Highlights: ' +
        'BAJO (tearout-ruin-growl, yeti-growl, riddim-vowel-chop, spinz-808-punch-master, melodic-techno-warehouse, trance-rolling-saw, hardstyle-reverse-bass, psytrance-142-machinegun, liquid-dnb-butter-sub, amapiano-log-drum-bass, pulse-rubber-rodeo-sub, pulse-apex-808-slide, pulse-ritual-brass-bass, pulse-apex-tribal-punch), ' +
        'ONDA (Uplifting Trance Anthem Saw, Classic Trance Gate Supersaw, Afterlife Melodic Techno Lead, Hardstyle Euphoric Screamer, Psytrance FM Squelch Acid, Warehouse Rave Chord Stab, Future Bass Lush Swell Stack, Future Bass Sidechain Chopper, Pulse Phrygian Oud Arp, Pulse Rodeo Warning Stabs, Pulse Velvet Noir Strings), ' +
        'AURA (aura-edm-deep-house-stabs, aura-edm-melodic-techno-brass, aura-gate-ibiza-trance, aura-arp-acid-303-seq, aura-hh-rage-sync-lead, aura-pulse-velvet-strings, aura-pulse-scarred-brass), ' +
        'VOLTA (volta-uplifting-trance-supersaw, volta-prog-house-pluck, volta-hardstyle-screech, volta-gate-ibiza-trance, volta-gate-future-bass-chop, volta-pulse-elohim-braam, volta-pulse-racer-womp), ' +
        'CLAVIS (fazioli-f308, concert-grand-d, jazz-club-grand, b3-gospel-full, b3-soul-rnb-c3, vox-continental-65), ' +
        'ELEKTRA (rhodes-73-suitcase, rhodes-dyno-neosoul, wurli-200a-soul, clavinet-d6-autowah, cp70-electric-grand), ' +
        'KLASMA (wob-classic-18, growl-fm-yoi, vowel-riddim-ah, neuro-foghorn, reese-liquid, arp-trance-pluck, pulse-ducking-rodeo-stab, pulse-ritual-scat-chop), ' +
        'GRAVIS (pulse-sultry-upright, neosoul-neck-pocket, funk-thumb-seventies, fusion-fretless-singing), ' +
        'FULGUR (funk-scratch, funk-neosoul-neck, clean-glass-single, jazz-archtop, lead-singing-neck), ' +
        'TONOS (tonos-aleppo-walnut-oud, tonos-miraj-1948-sitar, tonos-mande-griot-kora, tonos-fukuyama-kiri-koto, tonos-suzhou-heritage-guzheng, tonos-erhu-singing, tonos-srinagar-walnut-santoor), ' +
        'ARCO (arco-pulse-apex-lush-strings, arco-pulse-apex-spiccato, arco-pulse-noir-quartet, arco-full-strings, arco-spiccato-strings, arco-rnb-90s-silk-violins, arco-solo-cello-expressive, arco-trailer-marcato), ' +
        'CORNU (cornu-pulse-apex-horn-stabs, cornu-pulse-rodeo-braam, cornu-pulse-horn-riser-swell, cornu-trailer-low-braam, cornu-epic-horn-ensemble, cornu-big-band-stabs, cornu-miles-harmon-trumpet, cornu-flugelhorn-ballad, cornu-trap-brass-hits), ' +
        'LYRA (lyra-pulse-velvet-upright, lyra-pulse-noir-trumpet, lyra-pulse-apex-brass-fanfare, lyra-pulse-spiccato-chase, lyra-pulse-velvet-strings, lyra-mark-vi-jazz-tenor, lyra-1715-cremona-titian), ' +
        'SOMA (pulse-heckler-conga-slap, pulse-ritual-taiko-boom, pulse-apex-rodeo-tom, conga-habana-open, timpani-29-dresden), ' +
        'AULOS (aulos-tenor-sax-noir, aulos-alto-sax-soul, aulos-bari-sax-funk, aulos-bigband-sax-section, aulos-trap-breath-flute, aulos-alto-flute-cinema), ' +
        'MODULAR (edm-supersaw-anthem, edm-detroit-chord, psy-kaleido-pad, soul-velvet-pad, scape-aurora), ' +
        'SOMA (pulse-heckler-conga-slap, pulse-ritual-taiko-boom), ' +
        'LYRA (lyra-mark-vi-jazz-tenor, lyra-alto-smooth-jazz, lyra-pulse-velvet-upright, lyra-pulse-noir-trumpet, lyra-pulse-spiccato-chase), ' +
        'VELA (nordic-choir-fjord, glass-choir, vela-edm-trance-shimmer-pad, vela-pulse-temple-oud, vela-pulse-noir-harp).',
    );
  }
  return parts.join('\n');
}
