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
  | 'crystal-hi-fi';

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
  engine: 'bajo' | 'onda' | 'aura' | 'volta' | 'lyra' | 'vela';
  /** Exact verified preset ID (BAJO/AURA/VOLTA/LYRA/VELA) or exact name (ONDA). */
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
      'Micro-strum Rhodes & Wurli 9th/13th chords (6–12 ms) so harmony breathes like human hands on a Fender Suitcase.',
      'Pair hollow 90s house organ bass or round sub with smoky minor-9th chorused Rhodes and warm analog silk (<15 kHz).',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Sub Organ)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Deep House Round)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (90s House Organ Bass)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Velvet Warm Sub)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Chorus Suitcase Rhodes)' },
      { engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)" },
      { engine: 'lyra', preset: 'lyra-tine-reed-wurli', credit: 'LYRA (Warm Reed Wurli EP)' },
      { engine: 'aura', preset: 'aura-rhodes-suitcase-72', credit: "AURA ('72 Analog Suitcase)" },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (90s Phased House Chords)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (Subharmonic House Hook)' },
      { engine: 'aura', preset: 'aura-rnb-neosoul-tine-poly', credit: 'AURA (Velvet Tine Poly)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Poly Lead)' },
      { engine: 'lyra', preset: 'lyra-tine-dyno-80s', credit: 'LYRA (80s Dyno Bell EP)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (1977 Warm Sunset)' },
      { engine: 'onda', preset: 'Trap Soul Underwater Pad', credit: 'ONDA (Underwater Velvet Pad)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Submerged Analog Pad)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-rnb-midnight-sax', credit: 'LYRA (Midnight Velvet Sax)' },
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)' },
      { engine: 'lyra', preset: 'lyra-mark-vi-jazz-tenor', credit: 'LYRA (Mark VI Tenor Sax)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
    ],
  },
  'afro-house': {
    styleId: 'afro-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic shaker & wooden rim intro -> 8-bar tribal conga groove -> 8-bar organic swell -> 16-bar Keinemusik rolling bass drop -> 8-bar Afro marimba/flute Private Room break -> Drop 2.',
    productionTips: [
      'Layer polyrhythmic organic shakers, wooden rims, and tuned conga toms over a warm subby 4x4 kick.',
      'Let wooden marimbas, kalimbas, and sunset Solina strings breathe in wide call-and-response pockets.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Afro Deep Rolling Sub)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Sunset Velvet Sub)' },
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg Deep Log Bass)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Afro Wooden Pluck)' },
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Sunset Chorus Rhodes)' },
      { engine: 'onda', preset: 'Neo-Soul Detuned Poly Chords', credit: 'ONDA (Keinemusik Warm Poly)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (Afro Marimba Lead)' },
      { engine: 'vela', preset: 'vela-edm-afro-log-marimba', credit: 'VELA (Afro Log Marimba)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Organic Thumb Kalimba)' },
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Tribal Wood Pluck)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Sunset Solina)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (1977 Warm Sunset)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'vela-edm-afro-log-marimba', credit: 'VELA (Afro Log Marimba)' },
      { engine: 'vela', preset: 'rosewood-marimba-arch', credit: 'VELA (Rosewood Marimba Arch)' },
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Wooden Traverso Flute)' },
    ],
  },
  'french-house': {
    styleId: 'french-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar filtered 909 disco loop intro -> 8-bar Nile funk guitar groove -> 8-bar Small Stone phaser build -> 16-bar pumping French Touch drop -> 8-bar Strat/Sax Private Room break -> Drop 2.',
    productionTips: [
      'Engage AURA 6-stage Small Stone analog phaser + Juno II BBD chorus + heavy SSL kick sidechain pump.',
      'Pair funky octave-popping disco slap bass with crisp 16th chicken-scratch Nile guitar chops and warm 70s disco strings.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Paris Slap Disco Sub)' },
      { engine: 'aura', preset: 'aura-rnb-boogie-funk-bass', credit: 'AURA (Boogie Disco Funk Bass)' },
      { engine: 'aura', preset: 'aura-flashlight-77', credit: "AURA ('77 P-Funk Disco Bass)" },
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Paris Organ Bass)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-funk-chop', credit: 'LYRA (Paris Funk Guitar Chop)' },
      { engine: 'lyra', preset: 'lyra-62-strat-quack', credit: "LYRA ('62 Nile Funk Strat)" },
      { engine: 'aura', preset: 'aura-clavinet-d6-73', credit: "AURA ('73 Disco Clavinet D6)" },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Phased Roulé Chords)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-oxygene-phaser', credit: 'AURA (Small Stone Filter Lead)' },
      { engine: 'aura', preset: 'aura-cerrone-disco-77', credit: "AURA ('77 Paris Disco Synth)" },
      { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (Filtered French Hook)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-cerrone-disco-77', credit: "AURA ('77 Paris Disco Strings)" },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Phased Solina)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Analog Console Pad)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-62-strat-quack', credit: "LYRA ('62 Nile Funk Strat)" },
      { engine: 'aura', preset: 'aura-oxygene-phaser', credit: 'AURA (Small Stone Phaser Solo)' },
      { engine: 'lyra', preset: 'lyra-rnb-midnight-sax', credit: 'LYRA (Midnight Paris Sax)' },
    ],
  },
  'piano-house': {
    styleId: 'piano-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar piano tease intro -> 8-bar euphoric 909 build -> 16-bar bright grand piano anthem Drop 1 -> 12-bar solo grand piano Private Room break -> 4-bar rush -> 24-bar hands-up octave Drop 2.',
    productionTips: [
      'Give the bright acoustic grand piano sharp hammer punch and syncopated 90s M1 bounce with octave top notes.',
      'Pair driving 909 open hats and wide stereo claps with hollow 90s house organ bass.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Organ Sub)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (M1 Hollow Organ Bass)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Classic Club Round Sub)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-gospel-bright-grand', credit: 'LYRA (Bright House Grand Piano)' },
      { engine: 'aura', preset: 'aura-cp70-electric-grand-78', credit: "AURA ('78 CP-70 Electric Grand)" },
      { engine: 'lyra', preset: 'lyra-studio-grand', credit: 'LYRA (Concert Studio Grand)' },
      { engine: 'lyra', preset: 'lyra-tine-dyno-gospel', credit: 'LYRA (Gospel Dyno House Keys)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-cp70-electric-grand-78', credit: "AURA ('78 CP-70 Electric Grand)" },
      { engine: 'lyra', preset: 'lyra-gospel-bright-grand', credit: 'LYRA (Euphoric Octave Piano)' },
      { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (90s Rave Chord Hook)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Euphoric Strings)' },
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Euphoric House Choir)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (Warm Anthem Poly)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-gospel-bright-grand', credit: 'LYRA (Cathedral Piano Solo)' },
      { engine: 'lyra', preset: 'lyra-rnb-midnight-sax', credit: 'LYRA (Euphoric Alto Sax)' },
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Cathedral Glass Choir)' },
    ],
  },
  'latin-house': {
    styleId: 'latin-house',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar 3-2 clave & nylon guitar intro -> 8-bar conga & montuno groove -> 8-bar brass swell build -> 16-bar Havana club drop -> 8-bar Bossa Flugelhorn/Flamenco Private Room break -> Drop 2.',
    productionTips: [
      'Anchor percussion on an authentic 3-2 clave rim pattern, TR-808 cowbell accents, and rolling tuned congas.',
      'Pair crisp Spanish flamenco/bossa nylon guitars with offbeat montuno comping and bright Latin brass call-and-response.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Tumbao Warm Sub)' },
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Miami Organ Sub)' },
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Ibiza Fiesta Bass)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-flamenco-rasgueado', credit: 'LYRA (Spanish Nylon Guitar)' },
      { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Rio Bossa Nylon)' },
      { engine: 'lyra', preset: 'lyra-gospel-bright-grand', credit: 'LYRA (Montuno Latin Piano)' },
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Warm Salsa Rhodes)' },
    ],
    lead: [
      { engine: 'lyra', preset: 'lyra-trumpet-mariachi-brilliant', credit: 'LYRA (Latin Brass Trumpet)' },
      { engine: 'lyra', preset: 'lyra-flugelhorn-bossa', credit: 'LYRA (Warm Bossa Flugelhorn)' },
      { engine: 'aura', preset: 'aura-prophet-brass-78', credit: "AURA ('78 Latin Prophet Brass)" },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Charanga Silver Flute)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Tropical Sunset)' },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Latin Strings)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-flugelhorn-bossa', credit: 'LYRA (Warm Bossa Flugelhorn)' },
      { engine: 'lyra', preset: 'lyra-flamenco-rasgueado', credit: 'LYRA (Flamenco Solo Guitar)' },
      { engine: 'lyra', preset: 'lyra-trumpet-mariachi-brilliant', credit: 'LYRA (Fiesta Trumpet Solo)' },
    ],
  },
  'brazilian-bass': {
    styleId: 'brazilian-bass',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar dark minimal perc intro -> 8-bar slap-bass tease groove -> 8-bar tension build -> 16-bar São Paulo octave slap drop -> 8-bar Rio nylon/flugelhorn break -> Drop 2.',
    productionTips: [
      'Leave massive clean midrange headroom around the signature octave-jumping slap sub-bass.',
      'Keep kick, clap, and closed hats razor-short and punchy with tight sidechain pump.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (São Paulo Slap Sub)' },
      { engine: 'bajo', preset: 'berlin-minimal-acid', credit: 'BAJO (Dark Slap Minimal Bass)' },
      { engine: 'volta', preset: 'volta-tech-house-punch', credit: 'VOLTA (BJT Slap Punch Bass)' },
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Octave Organ Slap)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'House Stab', credit: 'ONDA (Dark Club Stab)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Minimal Slap Stab)' },
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (São Paulo Dark Chord)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (São Paulo Dark Pluck)' },
      { engine: 'onda', preset: 'Progressive Deadmau Pluck', credit: 'ONDA (Hypnotic Slap Pluck)' },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Dark Phased Pluck)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Dark Horizon Pad)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (Minimal Night Poly)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Rio Intimate Nylon)' },
      { engine: 'lyra', preset: 'lyra-flugelhorn-bossa', credit: 'LYRA (Rio Sunset Flugelhorn)' },
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (Dark Cinema Brass)' },
    ],
  },
  'organic-house': {
    styleId: 'organic-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar acoustic breeze & harp intro -> 8-bar organic sunset build -> 16-bar Balearic groove Drop 1 -> 12-bar Pedal Harp / Wooden Flute Private Room break -> 4-bar swell -> 24-bar sunset euphoria Drop 2.',
    productionTips: [
      'Blend organic acoustic models (nylon guitar, 12-string, pedal harp, wooden traverso flute, steelpan) with warm deep kicks.',
      'Use generous micro-strumming (8–14 ms) and Solina 3-phase ensemble chorus for effortless Ibiza sunset breath.',
    ],
    bass: [
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Sunset Velvet Sub)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Warm Balearic Sub)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-bossa-intimo', credit: 'LYRA (Balearic Nylon Guitar)' },
      { engine: 'lyra', preset: 'lyra-12string-sparkle', credit: 'LYRA (Sunset 12-String Acoustic)' },
      { engine: 'lyra', preset: 'lyra-neosoul-clean-9ths', credit: 'LYRA (Warm Clean 9ths Guitar)' },
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Golden Hour Rhodes)' },
    ],
    lead: [
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Sunset Wooden Flute)' },
      { engine: 'vela', preset: 'steelpan-island-harmonics', credit: 'VELA (Balearic Island Steelpan)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Organic Kalimba)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Ibiza Silver Flute)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Balearic Solina)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
      { engine: 'aura', preset: 'aura-mellotron-flute', credit: 'AURA (Mellotron Sunset Flute)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Balearic Pedal Harp)' },
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Wooden Traverso Solo)' },
      { engine: 'vela', preset: 'steelpan-island-harmonics', credit: 'VELA (Sunset Steelpan Solo)' },
    ],
  },
  'chicago-acid': {
    styleId: 'chicago-acid',
    eraId: '80s-chicago-detroit',
    structureNotes: "8-bar raw swung 909 intro -> 16-bar jackin' clavinet/303 lock -> 8-bar squelching acid resonance build -> 16-bar Warehouse Peak 1 -> 8-bar Vox Organ break -> 16-bar screaming Acid Peak 2.",
    productionTips: [
      "Dial heavy 22% MPC/909 swing on jackin' hi-hats & claps while 303 diode basslines slide and accent across 16ths.",
      'Contrast gritty 303 acid resonance with raw funk Clavinet D6 and vintage Vox Continental warehouse organ chords.',
    ],
    bass: [
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (1987 Acid 303 Squelch)' },
      { engine: 'volta', preset: 'volta-acid-303-diode', credit: 'VOLTA (303 Diode Ladder Acid)' },
      { engine: 'bajo', preset: 'acid-warehouse-303', credit: 'BAJO (Chicago Warehouse 303)' },
      { engine: 'aura', preset: 'aura-odyssey-acid-72', credit: "AURA ('72 Odyssey Acid Bass)" },
    ],
    harmony: [
      { engine: 'aura', preset: 'aura-clavinet-d6-73', credit: "AURA ('73 Jackin' Clavinet D6)" },
      { engine: 'aura', preset: 'aura-vox-continental-66', credit: "AURA ('66 Warehouse Organ)" },
      { engine: 'aura', preset: 'aura-wurli-200a-74', credit: "AURA ('74 Jackin' Wurlitzer)" },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (1988 Warehouse Stabs)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (Chicago 303 Diode Lead)' },
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Acid Screamer)' },
      { engine: 'aura', preset: 'aura-chameleon-73', credit: "AURA ('73 Funk Acid Lead)" },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 Warehouse Poly)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (South Side Analog Bed)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-vox-continental-66', credit: "AURA ('66 Warehouse Organ)" },
      { engine: 'aura', preset: 'aura-chameleon-73', credit: 'AURA (South Side Funk Lead)' },
      { engine: 'aura', preset: 'aura-clavinet-d6-73', credit: "AURA ('73 Clavinet Solo)" },
    ],
  },
  'tokyo-deep': {
    styleId: 'tokyo-deep',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar crystalline Dyno EP & rain bell intro -> 8-bar Shibuya pocket groove -> 8-bar neon swell -> 16-bar Tokyo Deep drop -> 8-bar Kyoto Rin / Koto Private Room break -> Drop 2.',
    productionTips: [
      'Highlight shimmering 80s Dyno FM tines, Juno II stereo chorus, and audiophile high-headroom separation.',
      'Pair glossy city-pop major-9th/13th voice-leading with delicate Kyoto temple bells and wooden koto accents.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (Shibuya Sub Organ)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Tokyo Round Sub)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (Far East Organ Bass)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-tine-dyno-80s', credit: "LYRA ('80s Shibuya Dyno EP)" },
      { engine: 'aura', preset: 'aura-sakamoto-ymo-79', credit: "AURA ('79 YMO Poly Keys)" },
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Ginza Chorus Rhodes)' },
      { engine: 'onda', preset: 'Silk Electric Tines', credit: 'ONDA (Silk Tokyo Tines)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-tokyo-79-lead', credit: "AURA ('79 Tokyo Neon Lead)" },
      { engine: 'aura', preset: 'aura-celesta-bell-69', credit: "AURA ('69 Shibuya Celesta)" },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (City Night Glitter Keys)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-sakamoto-ymo-79', credit: "AURA ('79 YMO Velvet Pad)" },
      { engine: 'vela', preset: 'aurora', credit: 'VELA (Shibuya Neon Aurora)' },
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Midnight Tokyo Rain Pad)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'kyoto-temple-rin', credit: 'VELA (Kyoto Temple Rin Bell)' },
      { engine: 'vela', preset: 'koto-bamboo-bridge', credit: 'VELA (Kyoto Bamboo Koto)' },
      { engine: 'lyra', preset: 'lyra-mark-vi-jazz-tenor', credit: 'LYRA (Shibuya Jazz Tenor Sax)' },
    ],
  },
  'sa-3step': {
    styleId: 'sa-3step',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic 3-step shaker intro -> 8-bar Durban dotted-eighth kick lock -> 8-bar dark ritual build -> 16-bar cavernous 3-step Drop 1 -> 8-bar Ancestral Choir Private Room break -> Drop 2.',
    productionTips: [
      'Drive the dancefloor with South Africa’s signature 3-step dotted-eighth kick pulse [0, 3, 6, 8, 11, 14] / [0, 3, 6, 12] instead of plain 4-on-the-floor.',
      'Contrast dark menacing sub pressure and metallic percussive hooks with haunting ancestral choir pads.',
    ],
    bass: [
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Joburg 3-Step Sub)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Durban Cavernous Sub)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Soweto Deep Pressure)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-rnb-chorus-rhodes', credit: 'LYRA (Soweto Deep Rhodes)' },
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Durban Dark Wood Pluck)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Joburg Velvet Poly)' },
    ],
    lead: [
      { engine: 'vela', preset: 'javanese-bonang-kettle', credit: 'VELA (Hypnotic Metal Perc)' },
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (3-Step Marimba Lead)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Soweto Kalimba Hook)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Dark Joburg Haze)' },
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Durban Horizon Pad)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Ancestral Mist Choir)' },
      { engine: 'vela', preset: 'vela-arp-kalimba-organic', credit: 'VELA (Organic Kalimba Solo)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Haunting Alto Flute)' },
    ],
  },
  'tech-house': {
    styleId: 'tech-house',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar swung percussion intro -> 8-bar bass lock groove -> 8-bar tension roll -> 16-bar peak club drop with Bar 7 2-beat pocket break -> 8-bar minimal break -> Drop 2.',
    productionTips: [
      'Anchor on a snappy monophonic rubber/punch bass with short 90–140ms filter decay so kicks cut clean.',
      'Use Warehouse Rave minor-triad stabs and dry acid squelches on Euclidean syncopated pockets.',
    ],
    bass: [
      { engine: 'bajo', preset: 'tech-house-rubber-roller', credit: 'BAJO (Tech House Rubber Roller)' },
      { engine: 'bajo', preset: 'berlin-minimal-acid', credit: 'BAJO (Tresor Minimal Acid)' },
      { engine: 'aura', preset: 'aura-edm-tech-house-punch', credit: 'AURA (Tech House Ladder Punch)' },
      { engine: 'volta', preset: 'volta-tech-house-punch', credit: 'VOLTA (Tech House BJT Punch)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)' },
      { engine: 'onda', preset: 'House Stab', credit: 'ONDA (House Stab)' },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (Underground Phased Stab)' },
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (Club Analog Stab)' },
    ],
    lead: [
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Hyper Acid)' },
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (1988 Acid 303 Squelch)' },
      { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA (Afterlife Techno Hook)' },
      { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (Tech Analog Pluck)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Wide Warm Pad)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Warm Pad)' },
      { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Sidechain Pump Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Buchla 259 Wavefold)' },
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)' },
    ],
  },
  'melodic-techno': {
    styleId: 'melodic-techno',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar hypnotic intro -> 8-bar cinematic build -> 16-bar Afterlife rolling drop -> 12-bar cathedral/brass breakdown -> 4-bar tension slam -> 24-bar peak anthem drop 2.',
    productionTips: [
      'Contrast relentless K-B-B-B rolling 16th bass with soaring wide CS-80/Afterlife saw brass & progressive plucks.',
      'Open the drop filter gradually across 16 bars and bloom ethereal VELA choir in Breakdown & Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Melodic Techno Warehouse)' },
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Afterlife Rolling 16th)' },
      { engine: 'bajo', preset: 'arp-melodic-techno-seq', credit: 'BAJO (Melodic Techno 16th Seq)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Progressive Deadmau Pluck', credit: 'ONDA (Progressive Pluck)' },
      { engine: 'volta', preset: 'volta-prog-house-pluck', credit: 'VOLTA (Progressive Analog Pluck)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Chord Stab)' },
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
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Starfield Horizon Pad)' },
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Blade Rain Analog Swell)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Lead)' },
    ],
  },
  'peak-techno': {
    styleId: 'peak-techno',
    eraId: '80s-chicago-detroit',
    structureNotes: '8-bar industrial rumble intro -> 16-bar hypnotic lock -> 8-bar 3-stage acid build -> 16-bar warehouse peak 1 -> 8-bar dark break -> 16-bar peak 2 -> 8-bar DJ outro.',
    productionTips: [
      'Anchor on low-passed Berghain kick rumble (34–128 Hz) ducked on every transient so it swells between kicks.',
      'Pair diode 303 acid squelch with tight dark warehouse stabs and Phrygian flat-2 hypnotic hooks.',
    ],
    bass: [
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (Acid 303 Scorched Squelch)' },
      { engine: 'bajo', preset: 'acid-warehouse-303', credit: 'BAJO (Warehouse 303 Squelch)' },
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Berlin Warehouse Bass)' },
      { engine: 'volta', preset: 'volta-acid-303-diode', credit: 'VOLTA (303 Diode Acid)' },
    ],
    harmony: [
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (Warehouse Analog Stab)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)' },
      { engine: 'onda', preset: 'House Stab', credit: 'ONDA (Dark Techno Stab)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (Warehouse 303 Squelch)' },
      { engine: 'onda', preset: 'Cyberpunk 16th Pulse', credit: 'ONDA (Cyberpunk 16th Pulse)' },
      { engine: 'aura', preset: 'aura-edm-psytrance-pluck', credit: 'AURA (Buchla Laser Acid Pluck)' },
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Cytomic Acid Lead)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)' },
      { engine: 'aura', preset: 'aura-cine-blade-rain-swell', credit: 'AURA (Warehouse Rain Swell)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Dark Submerge Pad)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (CS-80 Warehouse Lead)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Brass)' },
    ],
  },
  trance: {
    styleId: 'trance',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar intro -> 8-bar euphoric 3-stage build -> 16-bar anthem drop 1 -> 12-bar emotional harp/choir breakdown -> 4-bar slam build -> 24-bar soaring octave drop 2.',
    productionTips: [
      'Stack 10–13 voice unison supersaws with wide stereo chorus pads and rolling 16th K-B-B-B saw bass.',
      'Always resolve Breakdown chords cleanly into a euphoric high-register anthem melody on Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Uplifting Trance Saw)' },
      { engine: 'bajo', preset: 'big-room-saw', credit: 'BAJO (Big Room Saw)' },
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Rolling 16th Trance Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Supersaw Stack)' },
      { engine: 'aura', preset: 'aura-edm-trance-supersaw', credit: 'AURA (2001 10-Voice Supersaw)' },
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Uplifting Supersaw)' },
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Euphoric Supersaw Swell)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Anthem Hypersaw)' },
      { engine: 'onda', preset: 'Festival Pluck', credit: 'ONDA (Festival Pluck)' },
      { engine: 'aura', preset: 'aura-edm-melodic-techno-brass', credit: 'AURA (Anthem Analog Saw)' },
      { engine: 'volta', preset: 'volta-super-monolith', credit: 'VOLTA (Dual-Era Anthem Lead)' },
    ],
    pad: [
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Glass Choir)' },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 Solina Strings)' },
      { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Euphoric Stadium Pad)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Grand Pedal Harp)' },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
    ],
  },
  'liquid-dnb': {
    styleId: 'liquid-dnb',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar crisp 174 break intro -> 8-bar roll-in -> 24-bar liquid roller 1 -> 8-bar soulful Rhodes/Vibraphone break -> 4-bar snare lift -> 20-bar ride-shimmer roller 2.',
    productionTips: [
      'Tune the DnB kick +1 octave (73–138 Hz) so it punches cleanly ABOVE the 40–65 Hz gliding Reese/Butter sub.',
      'Layer ghost snares at 35–42% velocity inside the 16th hat/shaker shuffle for authentic Amen flow.',
    ],
    bass: [
      { engine: 'bajo', preset: 'liquid-dnb-butter-sub', credit: 'BAJO (Liquid Butter Reese)' },
      { engine: 'bajo', preset: 'reese-wide', credit: 'BAJO (Reese Wide Sub)' },
      { engine: 'bajo', preset: 'neurofunk-foghorn-ripper', credit: 'BAJO (UK Foghorn Reese)' },
      { engine: 'aura', preset: 'aura-edm-liquid-dnb-reese', credit: 'AURA (Liquid Analog Reese)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)" },
      { engine: 'onda', preset: '90s Quiet Storm Bell Pad', credit: 'ONDA (90s Crystal Bell Pad)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Liquid Chords)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Bloom Pluck', credit: 'ONDA (Bloom Pluck)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Liquid Silver Flute)' },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (Glitter Liquid Keys)' },
    ],
    pad: [
      { engine: 'vela', preset: 'solstice-horizon', credit: 'VELA (Solstice Horizon)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Vocal Wash)' },
      { engine: 'aura', preset: 'aura-cine-scifi-horizon', credit: 'AURA (Horizon Analog Pad)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Vibraphone)' },
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)' },
    ],
  },
  'future-bass': {
    styleId: 'future-bass',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar atmospheric intro -> 8-bar emotional 3-stage build + tapeStop -> 16-bar lush maj9 supersaw drop 1 -> 8-bar intimate break -> 8-bar build 2 -> 24-bar sparkling arp drop 2.',
    productionTips: [
      'Voice chords in lush open Drop-2 maj9 / add9 voicings and pump them cleanly with sidechain & stereo chorus.',
      'Pair warm sustained 808 cathedral sub with glistening glass-mallet / FM bell counter-arps in Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'future-bass-wide-subsaw', credit: 'BAJO (Future Bass Wide Sub-Saw)' },
      { engine: 'bajo', preset: '808-cathedral', credit: 'BAJO (808 Cathedral)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Deep Round Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Future Bass Lush Swell)' },
      { engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Lush Supersaw Stack)' },
      { engine: 'aura', preset: 'aura-edm-future-bass-chords', credit: 'AURA (Future Bass Analog Chords)' },
      { engine: 'volta', preset: 'volta-future-bass-chords', credit: 'VOLTA (Future Bass Poly Stack)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Kalimba Glass Mallet', credit: 'ONDA (Kalimba Glass Mallet)' },
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (Euphoric Hypersaw Lead)' },
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Euphoric Supersaw Lead)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Sunset Analog Pad)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Glass Wash)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Thru-Zero Phase Bell)' },
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Grand Pedal Harp)' },
    ],
  },
  'uk-garage': {
    styleId: 'uk-garage',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar 24% swung skippy intro -> 8-bar organ bounce groove -> 8-bar build -> 16-bar South London 2-step drop -> 8-bar soulful EP break -> Drop 2.',
    productionTips: [
      'Apply 22–26% 16th-note MPC swing on hats, rims, and staccato organ chops while keeping kicks rock-tight.',
      'Pair rubbery FM-warped garage sub bass with crisp 2-step shuffled organ chords and midnight dyno EP hooks.',
    ],
    bass: [
      { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (UKG 2-Step Bounce Organ)' },
      { engine: 'bajo', preset: 'ukg-organ-donk', credit: 'BAJO (UKG Organ Sub)' },
      { engine: 'onda', preset: 'UK Garage 2-Step Warp Bass', credit: 'ONDA (UKG 2-Step Warp Bass)' },
      { engine: 'aura', preset: 'aura-edm-ukg-organ-bass', credit: 'AURA (UKG Analog Organ Bass)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (UKG Organ Pluck)' },
      { engine: 'onda', preset: 'Subharmonic House Chord', credit: 'ONDA (2-Step House Chord)' },
      { engine: 'volta', preset: 'volta-ukg-organ-bass', credit: 'VOLTA (UKG Organ Chords)' },
    ],
    lead: [
      { engine: 'lyra', preset: 'lyra-tine-dyno-gospel', credit: 'LYRA (Midnight Dyno EP)' },
      { engine: 'aura', preset: 'aura-rnb-neosoul-tine-poly', credit: 'AURA (South London Tines)' },
      { engine: 'volta', preset: 'volta-modern-rnb-glitter-keys', credit: 'VOLTA (2-Step Glitter Keys)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 OB-X Poly)' },
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Pirate Radio Night Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-thermal-tube-keys', credit: 'VOLTA (Thermal Tube Keys)' },
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (South London Alto Sax)' },
    ],
  },
  amapiano: {
    styleId: 'amapiano',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar swung shaker intro -> 8-bar soulful piano groove -> 8-bar tension percussion build -> 16-bar Joburg log-drum drop -> 8-bar koto/flute break -> Drop 2.',
    productionTips: [
      'Hold back the bouncy pitched log-drum riff on bars 1–2, then unleash the syncopated Joburg bounce on bars 3–4.',
      'Weave continuous 16th-note dynamic shakers with warm Afro wooden marimba/kalimba plucks and Rhodes 9ths.',
    ],
    bass: [
      { engine: 'bajo', preset: 'amapiano-log-drum-bass', credit: 'BAJO (Amapiano Deep Log Drum)' },
      { engine: 'bajo', preset: 'amapiano-log', credit: 'BAJO (Amapiano Log Drum)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)" },
      { engine: 'onda', preset: 'Neo-Soul Detuned Poly Chords', credit: 'ONDA (Private School Poly)' },
      { engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Joburg Velvet Keys)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Afro House Wooden Pluck', credit: 'ONDA (Afro Wooden Marimba)' },
      { engine: 'volta', preset: 'volta-afro-house-marimba-lead', credit: 'VOLTA (Afro Marimba Lead)' },
      { engine: 'onda', preset: 'Silk Electric Tines', credit: 'ONDA (Silk Electric Tines)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (1974 ARP Solina)' },
      { engine: 'aura', preset: 'aura-soft-77-pad', credit: 'AURA (Warm Sunset Strings)' },
    ],
    uniqueSolo: [
      { engine: 'vela', preset: 'koto-bamboo-bridge', credit: 'VELA (Wooden Koto Harp)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
    ],
  },
  'booty-bass': {
    styleId: 'booty-bass',
    eraId: '90s-rave-french-house',
    structureNotes: '8-bar 808 trunk intro -> 8-bar cowbell & stab groove -> 8-bar 3-stage rush + tapeStop -> 16-bar 808/Flute drop 1 -> 8-bar Concert Flute break -> Drop 2.',
    productionTips: [
      'Lock deep sustained key-tuned 808 sub booms with octave-up glide turnarounds and classic TR-808 cowbells.',
      'Contrast dark trunk 808 weight with airy, haunting high-register flutes (C5–A6) and biting Hoover/Rage rave stabs.',
    ],
    bass: [
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz 808 Punch Master)' },
      { engine: 'bajo', preset: 'atlanta-spinz-808', credit: 'BAJO (Spinz Deep 808)' },
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Octave-Slide Deep 808)' },
      { engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Rage Blown 808)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Miami Rave Stabs)' },
      { engine: 'onda', preset: 'Hoover', credit: 'ONDA (Razor Hoover Stabs)' },
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Rage Detuned Stabs)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Hyper-Trap Razor Stabs)' },
    ],
    lead: [
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
      { engine: 'lyra', preset: 'lyra-wooden-baroque-traverso', credit: 'LYRA (Wooden Traverso Flute)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-cytomic-acid', credit: 'VOLTA (Razor Acid Counter)' },
      { engine: 'aura', preset: 'aura-obx-warm-poly', credit: 'AURA (1979 Dark Poly Bed)' },
      { engine: 'onda', preset: 'Memphis Phonk Cowbell FM', credit: 'ONDA (Phonk FM Counter)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
      { engine: 'aura', preset: 'aura-hh-gfunk-worm', credit: 'AURA (West Coast Glide Lead)' },
    ],
  },
  'dubstep-wobble': {
    styleId: 'dubstep-wobble',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar dark tension intro -> 8-bar 3-stage rush + 2-beat silence/tapeStop -> 16-bar Talking Wobble & Flute Drop 1 -> 8-bar Haunted Flute/Riddim Break -> 8-bar Build 2 -> 24-bar Ghost-Gate Drop 2.',
    productionTips: [
      'Separate sub (<125 Hz pure mono sine) from overdriven talking vowel growl so wobbles hit with clarity, not white noise.',
      'Trade call-and-response punches: Wobble + Ghost-Gate owns beats 1–3; haunting Alto Flute & Razor Lead answer cleanly in the gaps!',
    ],
    bass: [
      { engine: 'bajo', preset: 'yeti-growl', credit: 'BAJO (Yeti Formant Wobble)' },
      { engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Tearout Ruin Growl)' },
      { engine: 'bajo', preset: 'riddim-vowel-chop', credit: 'BAJO (Riddim Vowel Chop)' },
      { engine: 'bajo', preset: 'reese-wide', credit: 'BAJO (Brixton Reese Growl)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-subtone', credit: 'LYRA (Dark Subtone Flute)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Rage Razor Lead)' },
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Rage Hard-Sync Razor)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Hyper-Trap Razor Lead)' },
      { engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Razor Glitch Synth)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Dark Horizon Pad)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Dark Submerge Bed)' },
    ],
    uniqueSolo: [
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Gate)' },
      { engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Tearout Metal Growl)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
    ],
  },
  riddim: {
    styleId: 'riddim',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar eerie rolling intro -> 8-bar fakeout build + reverse croak -> 16-bar swung quarter-note Riddim stomp -> 8-bar dark chimes break -> 16-bar frantic double-time trench Drop 2.',
    productionTips: [
      'Lock quarter-note swung vowel-chop bass and FM frog croaks tightly around the monstrous Beat-3 snare/clap stomp.',
      'Use bass-disappears-beneath-breakbeat dropouts and pre-drop silence fakeouts to make every drop slam twice as hard.',
    ],
    bass: [
      { engine: 'bajo', preset: 'riddim-vowel-chop', credit: 'BAJO (Riddim Vowel Chop)' },
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl)' },
      { engine: 'bajo', preset: 'yeti-growl', credit: 'BAJO (Yeti Frog Formant)' },
      { engine: 'bajo', preset: 'tearout-ruin-growl', credit: 'BAJO (Trench Tearout Growl)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Trench Metallic Stabs)' },
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Dark Trench Drones)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-subtone', credit: 'LYRA (Dark Subtone Flute)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Trench Metal Growl)' },
      { engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Razor Trench Lead)' },
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Hard-Sync Trench Lead)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Trench Razor Synth)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Dark Horizon Pad)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Subterranean Bed)' },
    ],
    uniqueSolo: [
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Solo)' },
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Eerie Trench Bell)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
    ],
  },
  'uk-grime': {
    styleId: 'uk-grime',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar East London 140 skippy intro -> 8-bar Eski brass/square tease -> 8-bar tension build -> 16-bar elastic 808 Grime drop -> 8-bar Pirate Radio break -> 16-bar frantic Grime Drop 2.',
    productionTips: [
      'Pair razor icy square/sync Eskibeat leads with elastic octave-sliding 808 sub bass and crisp 140 BPM wooden rims & 32nd hats.',
      'Leave gritty open midrange pockets for call-and-response syncopation and dark delayed percussive accents.',
    ],
    bass: [
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Grime Octave-Slide 808)' },
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (East London Spinz 808)' },
      { engine: 'bajo', preset: 'ukg-2step-organ-donk', credit: 'BAJO (Eski Bounce Organ Bass)' },
      { engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Blown Pirate 808)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (East London Eski Pluck)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Dark Grime Brass Stab)' },
      { engine: 'volta', preset: 'volta-ukg-organ-bass', credit: 'VOLTA (Grime Organ Stabs)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Icy Eskibeat Lead)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Bow E3 Square Lead)' },
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Grime Brass Lead)' },
      { engine: 'onda', preset: 'Memphis Phonk Cowbell FM', credit: 'ONDA (Eski Metallic Bell)' },
    ],
    pad: [
      { engine: 'aura', preset: 'aura-rnb-trapsoul-underwater', credit: 'AURA (Pirate Radio Haze)' },
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Dark London Tension)' },
      { engine: 'volta', preset: 'volta-trapsoul-underwater-pad', credit: 'VOLTA (Submerged Night Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Eski Metallic Solo)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Dark Silver Flute)' },
      { engine: 'aura', preset: 'aura-hh-gfunk-worm', credit: 'AURA (Eski Glide Lead)' },
    ],
  },
  glitchcore: {
    styleId: 'glitchcore',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar fractured hyper-perc intro -> 8-bar stutter-flanger build -> 16-bar Glitchcore chop drop -> 8-bar glass-bell ethereal break -> 16-bar frantic hyper-breakbeat Drop 2.',
    productionTips: [
      'Contrast shattered 32nd-note chopped breakbeats and blown bass stutters against shimmering glass-mallet arps and lush chorus walls.',
      'Use aggressive L/R stereo stutter fades, elastic pitch jumps, and rapid micro-percussion across the panorama.',
    ],
    bass: [
      { engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Hyper-Glitch Blown 808)' },
      { engine: 'bajo', preset: 'neurofunk-foghorn-ripper', credit: 'BAJO (Glitch Neuro Reese)' },
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Elastic Slide 808)' },
      { engine: 'bajo', preset: 'yeti-growl', credit: 'BAJO (Glitch Formant Croak)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Hyperclub Saw Wall)' },
      { engine: 'volta', preset: 'volta-future-bass-chords', credit: 'VOLTA (Hyper Poly Stack)' },
      { engine: 'aura', preset: 'aura-edm-future-bass-chords', credit: 'AURA (Glossy Hyper Chords)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Hyperpop Glitch Lead)' },
      { engine: 'onda', preset: 'Kalimba Glass Mallet', credit: 'ONDA (Glitch Glass Mallet)' },
      { engine: 'volta', preset: 'volta-rage-hypertrap-lead', credit: 'VOLTA (Razor Hyper Lead)' },
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Detuned Hyper Lead)' },
    ],
    pad: [
      { engine: 'vela', preset: 'aurora', credit: 'VELA (Aurora Glass Shimmer)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Hyper Wash)' },
      { engine: 'aura', preset: 'aura-cine-scifi-horizon', credit: 'AURA (Cyber Horizon Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-tzfm-bell', credit: 'VOLTA (Hyper FM Glass Bell)' },
      { engine: 'vela', preset: 'bowed-vibraphone-halo', credit: 'VELA (Bowed Glass Halo)' },
    ],
  },
  'trap-festival': {
    styleId: 'trap-festival',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar cinematic horn intro -> 8-bar 3-stage festival trap rush + tapeStop -> 16-bar seismic 808/brass Drop 1 -> 8-bar cathedral choir break -> 16-bar furious Trap Drop 2.',
    productionTips: [
      'Anchor the low end on sustained Spinz & octave-slide 808 sub booms while slicing tops with 32nd pitch-drop trap hat rolls.',
      'Make Beat-3 snare + wide crowd clap feel stadium-sized, and pull everything dead silent for 2 beats before Drop Beat 1.',
    ],
    bass: [
      { engine: 'bajo', preset: 'spinz-808-punch-master', credit: 'BAJO (Spinz Festival 808)' },
      { engine: 'bajo', preset: 'rage-hypertrap-distort-808', credit: 'BAJO (Distorted Stadium 808)' },
      { engine: 'bajo', preset: 'uk-drill-octave-slide', credit: 'BAJO (Octave-Slide Trap 808)' },
      { engine: 'bajo', preset: '808-cathedral', credit: 'BAJO (Cathedral Sub 808)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Synthwave Juno Neon Brass', credit: 'ONDA (Stadium Trap Brass)' },
      { engine: 'aura', preset: 'aura-edm-melodic-techno-brass', credit: 'AURA (Mainstage Brass Wall)' },
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Festival Saw Swell)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Festival Trap Lead)' },
      { engine: 'volta', preset: 'volta-melodic-techno-brass', credit: 'VOLTA (Stadium Horn Lead)' },
      { engine: 'aura', preset: 'aura-cs80-bladerunner', credit: 'AURA (Cinematic Trap Brass)' },
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (Mainstage Trap Saw)' },
    ],
    pad: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Cathedral Trap Choir)' },
      { engine: 'onda', preset: 'Cloud Rap Ethereal Wash', credit: 'ONDA (Ethereal Vocal Wash)' },
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno Stadium Strings)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Stadium Brass Solo)' },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Solo)' },
    ],
  },
  hardstyle: {
    styleId: 'hardstyle',
    eraId: '10s-mainstage-bass',
    structureNotes: '8-bar 150 BPM reverse-bass intro -> 8-bar euphoric supersaw build -> 16-bar pitched Tok-Kick anthem Drop 1 -> 12-bar harp/choir cathedral break -> 24-bar raw climax Drop 2.',
    productionTips: [
      'Pitch the Hardstyle Tok-Kick tail cleanly with the chord root on Drop climaxes while keeping sub dead mono.',
      'Contrast aggressive 150 BPM distorted tok-kicks with soaring 13-voice euphoric supersaw hooks and lush cathedral choir breaks.',
    ],
    bass: [
      { engine: 'bajo', preset: 'big-room-saw', credit: 'BAJO (Reverse Saw Bass)' },
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (150 BPM Rolling Saw)' },
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (Rawstyle Acid Bass)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Hardstyle Supersaw Wall)' },
      { engine: 'aura', preset: 'aura-edm-trance-supersaw', credit: 'AURA (10-Voice Euphoric Saw)' },
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Anthem Supersaw)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Euphoric Lead)' },
      { engine: 'volta', preset: 'volta-super-monolith', credit: 'VOLTA (Defqon Monolith Lead)' },
      { engine: 'aura', preset: 'aura-edm-melodic-techno-brass', credit: 'AURA (Raw Euphoric Brass)' },
      { engine: 'onda', preset: 'Afterlife Melodic Techno Lead', credit: 'ONDA (Dark Hardstyle Saw)' },
    ],
    pad: [
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Defqon Glass Choir)' },
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Cathedral Rave Choir)' },
      { engine: 'aura', preset: 'aura-solina-74', credit: 'AURA (Euphoric Solina Strings)' },
    ],
    uniqueSolo: [
      { engine: 'lyra', preset: 'lyra-orchestral-pedal-harp', credit: 'LYRA (Cathedral Break Harp)' },
      { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Euphoric Anthem Brass)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Lead)' },
    ],
  },
  'vyra-melodic': {
    styleId: 'vyra-melodic',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar mainstage intro -> 8-bar 3-stage festival build + tapeStop -> 16-bar future rave drop 1 -> 12-bar cathedral/brass Only Yours -> 4-bar slam -> 24-bar peak euphoria drop 2.',
    productionTips: [
      'Combine Afterlife dark rolling bass with Tomorrowland supersaw chord walls and soaring cinematic brass/monolith leads.',
      'Use automated stereo flangers, ping-pong delay throws, and stutter fades across builds and mid-drop lifts.',
    ],
    bass: [
      { engine: 'bajo', preset: 'afterlife-rolling-16th', credit: 'BAJO (Melodic Rave Bass)' },
      { engine: 'bajo', preset: 'melodic-techno-warehouse', credit: 'BAJO (Mainstage Warehouse Bass)' },
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Festival Rolling Saw)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Supersaw Wall)' },
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Stadium Supersaw Swell)' },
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
      { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Mainstage Warm Choir)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Starfield Horizon)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Prophet-5 Rev 1 Brass)' },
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
      'Plajah Pro & Discovered by Pulse Preset Highlights: ' +
        'BAJO (yeti-growl, tearout-ruin-growl, riddim-vowel-chop, spinz-808-punch-master, melodic-techno-warehouse, trance-rolling-saw, liquid-dnb-butter-sub, amapiano-log-drum-bass, pulse-rubber-rodeo-sub, pulse-ritual-brass-bass, pulse-apex-tribal-punch), ' +
        'ONDA (Uplifting Trance Anthem Saw, Afterlife Melodic Techno Lead, Warehouse Rave Chord Stab, Future Bass Lush Swell Stack, Classic Trance Gate Supersaw, Afro House Wooden Pluck, Pulse Phrygian Oud Arp, Pulse Rodeo Warning Stabs, Pulse Velvet Noir Strings), ' +
        'AURA (aura-edm-deep-house-stabs, aura-edm-melodic-techno-brass, aura-edm-trance-supersaw, aura-edm-acid-303-squelch, aura-hh-rage-sync-lead, aura-pulse-velvet-strings, aura-pulse-scarred-brass), ' +
        'VOLTA (volta-uplifting-trance-supersaw, volta-prog-house-pluck, volta-hardstyle-screech, volta-gate-ibiza-trance, volta-pulse-elohim-braam, volta-pulse-racer-womp), ' +
        'GRAVIS (pulse-sultry-upright), KLASMA (pulse-ducking-rodeo-stab, pulse-ritual-scat-chop), SOMA (pulse-heckler-conga-slap, pulse-ritual-taiko-boom), ' +
        'LYRA (lyra-alto-flute-haunting, lyra-73-neosoul-suitcase, lyra-alto-smooth-jazz, lyra-pulse-velvet-upright, lyra-pulse-noir-trumpet, lyra-pulse-spiccato-chase, lyra-pulse-velvet-strings), ' +
        'VELA (nordic-choir-fjord, glass-choir, vela-pulse-temple-oud, vela-pulse-noir-harp).',
    );
  }
  return parts.join('\n');
}
