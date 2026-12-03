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
      'Carve a clean mid-drop 2-beat pocket break on Bar 7 so Bar 8 slams back in with fresh adrenaline.',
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
    specialty: 'Warm 15 IPS studio low-end, silky airy highs, unhurried 2.0:1 bus glue & wide lush hall.',
    pressingEraId: 'e1972',
    pressingEngineerId: 'ray',
    airwindowsDrive: 'ToTape6',
    airwindowsAmt: 0.28,
    subPunchHz: 56,
    subPunchDb: 1.5,
    mudCarveHz: 290,
    mudCarveDb: -2.2,
    presenceHz: 2600,
    presenceDb: 0.2,
    silkAirHz: 12000,
    silkAirDb: 0.9,
    topCapHz: 18600,
    stereoWidthPct: 120,
    monoBelowHz: 110,
    glueThresholdDb: -16.5,
    glueRatio: 2.0,
    glueAttackMs: 20,
    drumTransientAtk: 0.24,
    drumDrive: 0.06,
    sidechainScale: 0.92,
    reverbLevel: 0.46,
    reverbDampHz: 7200,
    delayLevel: 0.34,
    affinityGenres: ['deep-house', 'amapiano', 'liquid-dnb', 'uk-garage'],
  },
  {
    id: 'berlin-sub',
    name: 'Kaia Lindqvist',
    moniker: 'Berlin Sub-Floor',
    creditLabel: 'Mix: Kaia Lindqvist (Berlin Club)',
    specialty: 'Tight 50 Hz chest punch, surgical 280 Hz clearance, crystal-clean highs & crisp drum snap.',
    pressingEraId: 'e2013',
    pressingEngineerId: 'kaia',
    airwindowsDrive: 'PurestDrive',
    airwindowsAmt: 0.30,
    subPunchHz: 50,
    subPunchDb: 2.0,
    mudCarveHz: 280,
    mudCarveDb: -2.6,
    presenceHz: 3100,
    presenceDb: 0.7,
    silkAirHz: 12500,
    silkAirDb: 1.0,
    topCapHz: 19200,
    stereoWidthPct: 126,
    monoBelowHz: 120,
    glueThresholdDb: -15.5,
    glueRatio: 2.4,
    glueAttackMs: 14,
    drumTransientAtk: 0.38,
    drumDrive: 0.09,
    sidechainScale: 1.06,
    reverbLevel: 0.40,
    reverbDampHz: 7800,
    delayLevel: 0.36,
    affinityGenres: ['peak-techno', 'melodic-techno', 'tech-house', 'dubstep-wobble'],
  },
  {
    id: 'festival-wide',
    name: 'Nova Vance',
    moniker: 'Mainstage Wide',
    creditLabel: 'Mix: Nova Vance (Mainstage Wide)',
    specialty: 'Ultra-wide holographic stadium stereo, glossy 12 kHz sheen, breathable sidechain bounce.',
    pressingEraId: 'now',
    pressingEngineerId: 'nova',
    airwindowsDrive: 'Mojo',
    airwindowsAmt: 0.28,
    subPunchHz: 52,
    subPunchDb: 1.7,
    mudCarveHz: 310,
    mudCarveDb: -2.5,
    presenceHz: 2900,
    presenceDb: 0.9,
    silkAirHz: 12000,
    silkAirDb: 1.4,
    topCapHz: 19600,
    stereoWidthPct: 136,
    monoBelowHz: 105,
    glueThresholdDb: -15.5,
    glueRatio: 2.3,
    glueAttackMs: 16,
    drumTransientAtk: 0.34,
    drumDrive: 0.08,
    sidechainScale: 1.10,
    reverbLevel: 0.45,
    reverbDampHz: 8800,
    delayLevel: 0.40,
    affinityGenres: ['trance', 'future-bass', 'vyra-melodic', 'melodic-techno'],
  },
  {
    id: 'brixton-pressure',
    name: 'Marcus Cole',
    moniker: 'UK Sound System',
    creditLabel: 'Mix: Marcus Cole (Sound System)',
    specialty: 'Deep 46 Hz sub weight, clean snare crack, sculpted 330 Hz clearance & wide dub space.',
    pressingEraId: 'e2013',
    pressingEngineerId: 'kaia',
    airwindowsDrive: 'Mojo',
    airwindowsAmt: 0.34,
    subPunchHz: 46,
    subPunchDb: 2.3,
    mudCarveHz: 330,
    mudCarveDb: -2.8,
    presenceHz: 2700,
    presenceDb: 0.9,
    silkAirHz: 12500,
    silkAirDb: 0.9,
    topCapHz: 19000,
    stereoWidthPct: 128,
    monoBelowHz: 125,
    glueThresholdDb: -15.0,
    glueRatio: 2.6,
    glueAttackMs: 12,
    drumTransientAtk: 0.40,
    drumDrive: 0.11,
    sidechainScale: 1.04,
    reverbLevel: 0.40,
    reverbDampHz: 7500,
    delayLevel: 0.36,
    affinityGenres: ['dubstep-wobble', 'booty-bass', 'liquid-dnb', 'uk-garage'],
  },
  {
    id: 'paris-filter',
    name: 'Chloé Laurent',
    moniker: 'French Touch',
    creditLabel: 'Mix: Chloé Laurent (French Touch)',
    specialty: 'Pumping disco-house groove, crisp wide chords, glossy open sparkle & elastic sidechain.',
    pressingEraId: 'e1997',
    pressingEngineerId: 'ray',
    airwindowsDrive: 'Tube2',
    airwindowsAmt: 0.28,
    subPunchHz: 60,
    subPunchDb: 1.8,
    mudCarveHz: 270,
    mudCarveDb: -2.0,
    presenceHz: 2200,
    presenceDb: 0.6,
    silkAirHz: 11500,
    silkAirDb: 1.1,
    topCapHz: 18800,
    stereoWidthPct: 124,
    monoBelowHz: 110,
    glueThresholdDb: -15.5,
    glueRatio: 2.5,
    glueAttackMs: 16,
    drumTransientAtk: 0.28,
    drumDrive: 0.08,
    sidechainScale: 1.12,
    reverbLevel: 0.42,
    reverbDampHz: 7600,
    delayLevel: 0.36,
    affinityGenres: ['deep-house', 'tech-house', 'uk-garage', 'booty-bass'],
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
    airwindowsAmt: 0.20,
    subPunchHz: 54,
    subPunchDb: 1.3,
    mudCarveHz: 300,
    mudCarveDb: -2.2,
    presenceHz: 3200,
    presenceDb: 0.5,
    silkAirHz: 13000,
    silkAirDb: 1.2,
    topCapHz: 19800,
    stereoWidthPct: 130,
    monoBelowHz: 100,
    glueThresholdDb: -17.0,
    glueRatio: 1.9,
    glueAttackMs: 24,
    drumTransientAtk: 0.26,
    drumDrive: 0.04,
    sidechainScale: 0.94,
    reverbLevel: 0.46,
    reverbDampHz: 9200,
    delayLevel: 0.36,
    affinityGenres: ['liquid-dnb', 'amapiano', 'melodic-techno', 'future-bass', 'trance'],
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
    structureNotes: '8-bar clean DJ intro -> 8-bar pocket groove -> 8-bar filtered swell -> 16-bar warm drop (Lead enters Bar 4, Lift Bar 8) -> 8-bar Rhodes/Sax break -> Drop 2 -> 8-bar DJ outro.',
    productionTips: [
      'Pair hollow 90s house organ bass or round sub with smoky minor-9th phased Rhodes or analog poly stabs.',
      'Keep high end warm and rolled (~15 kHz) — deep house lives in 60 Hz bounce and 400–2500 Hz warmth.',
    ],
    bass: [
      { engine: 'bajo', preset: 'deep-house-warm-organ', credit: 'BAJO (90s Warm Sub Organ)' },
      { engine: 'bajo', preset: 'deep-round', credit: 'BAJO (Deep House Round)' },
      { engine: 'onda', preset: 'Deep House Organ Bass', credit: 'ONDA (90s House Organ Bass)' },
      { engine: 'bajo', preset: 'trapsoul-velvet-sub', credit: 'BAJO (Velvet Warm Sub)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-73-neosoul-suitcase', credit: "LYRA ('73 Dyno Suitcase)" },
      { engine: 'aura', preset: 'aura-edm-deep-house-stabs', credit: 'AURA (90s Phased House Chords)' },
      { engine: 'volta', preset: 'volta-deep-house-chord', credit: 'VOLTA (Deep House Analog Chord)' },
      { engine: 'onda', preset: 'Neo-Soul Detuned Poly Chords', credit: 'ONDA (Neo-Soul Analog Poly)' },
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
      { engine: 'lyra', preset: 'lyra-alto-smooth-jazz', credit: 'LYRA (Velvet Alto Sax)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
      { engine: 'aura', preset: 'aura-rnb-90s-quiet-storm', credit: 'AURA (90s Quiet Storm Bell)' },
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
      { engine: 'onda', preset: 'Psytrance FM Squelch Acid', credit: 'ONDA (FM Acid Squelch)' },
      { engine: 'volta', preset: 'volta-electro-funk-zap', credit: 'VOLTA (Electro Funk Zap)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Wide Warm Pad', credit: 'ONDA (Wide Warm Pad)' },
      { engine: 'aura', preset: 'aura-gate-warehouse-techno', credit: 'AURA (Warehouse Gate Pad)' },
      { engine: 'onda', preset: 'Progressive House Sidechain Pad', credit: 'ONDA (Sidechain Pump Pad)' },
    ],
    uniqueSolo: [
      { engine: 'volta', preset: 'volta-buchla-pluck', credit: 'VOLTA (Buchla 259 Wavefold)' },
      { engine: 'volta', preset: 'volta-gate-warehouse-techno', credit: 'VOLTA (Warehouse Gate Synth)' },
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
      { engine: 'onda', preset: 'Melodic Techno Stutter Gate', credit: 'ONDA (Afterlife Stutter Gate)' },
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
      'Pair diode 303 acid squelch with tempo-gated warehouse tension pads and Phrygian flat-2 dark hooks.',
    ],
    bass: [
      { engine: 'bajo', preset: 'acid-303-scorched-squelch', credit: 'BAJO (Acid 303 Scorched Squelch)' },
      { engine: 'bajo', preset: 'acid-warehouse-303', credit: 'BAJO (Warehouse 303 Squelch)' },
      { engine: 'bajo', preset: 'gate-berlin-techno-poly', credit: 'BAJO (Berlin Polyrhythm Gate)' },
      { engine: 'volta', preset: 'volta-acid-303-diode', credit: 'VOLTA (303 Diode Acid)' },
    ],
    harmony: [
      { engine: 'volta', preset: 'volta-serge-wave-bass', credit: 'VOLTA (Serge Wavefold Stab)' },
      { engine: 'onda', preset: 'Warehouse Rave Chord Stab', credit: 'ONDA (Warehouse Rave Stab)' },
      { engine: 'onda', preset: 'Cyberpunk Matrix 16th Gate', credit: 'ONDA (Cyberpunk 16th Gate)' },
    ],
    lead: [
      { engine: 'aura', preset: 'aura-edm-acid-303-squelch', credit: 'AURA (Warehouse 303 Squelch)' },
      { engine: 'onda', preset: 'Cyberpunk 16th Pulse', credit: 'ONDA (Cyberpunk 16th Pulse)' },
      { engine: 'aura', preset: 'aura-edm-psytrance-pluck', credit: 'AURA (Buchla Laser Acid Pluck)' },
      { engine: 'volta', preset: 'volta-gate-cyberpunk-wavefold', credit: 'VOLTA (Cyberpunk Wavefold)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)' },
      { engine: 'aura', preset: 'aura-gate-warehouse-techno', credit: 'AURA (Warehouse Gate Tension)' },
      { engine: 'volta', preset: 'volta-gate-warehouse-techno', credit: 'VOLTA (Gated Warehouse Pad)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-sync-screamer-78', credit: "AURA (Prophet Hard-Sync '78)" },
      { engine: 'volta', preset: 'volta-hardstyle-screech', credit: 'VOLTA (Hardstyle Rave Screamer)' },
    ],
  },
  trance: {
    styleId: 'trance',
    eraId: '00s-trance-ukg-dubstep',
    structureNotes: '8-bar intro -> 8-bar euphoric 3-stage build -> 16-bar anthem drop 1 -> 12-bar emotional harp/choir breakdown -> 4-bar slam build -> 24-bar soaring octave drop 2.',
    productionTips: [
      'Stack 10–13 voice unison supersaws with tempo-synced Ibiza trance gate pads and rolling 16th K-B-B-B saw bass.',
      'Always resolve Breakdown chords cleanly into a euphoric high-register anthem melody on Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'trance-rolling-saw', credit: 'BAJO (Uplifting Trance Saw)' },
      { engine: 'bajo', preset: 'big-room-saw', credit: 'BAJO (Big Room Saw)' },
      { engine: 'bajo', preset: 'gate-trance-4band-bass', credit: 'BAJO (Ibiza 4-Band Gate Bass)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Classic Trance Gate Supersaw', credit: 'ONDA (Ibiza Trance Gate Saw)' },
      { engine: 'onda', preset: 'Supersaw', credit: 'ONDA (Supersaw Stack)' },
      { engine: 'aura', preset: 'aura-edm-trance-supersaw', credit: 'AURA (2001 10-Voice Supersaw)' },
      { engine: 'volta', preset: 'volta-uplifting-trance-supersaw', credit: 'VOLTA (Uplifting Supersaw)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (13-Voice Anthem Hypersaw)' },
      { engine: 'onda', preset: 'Festival Pluck', credit: 'ONDA (Festival Pluck)' },
      { engine: 'aura', preset: 'aura-gate-ibiza-trance', credit: 'AURA (Ibiza Gated Anthem)' },
      { engine: 'volta', preset: 'volta-gate-ibiza-trance', credit: 'VOLTA (Ibiza Trance Gate Lead)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Euro-Trance Euphoric Gate Pad', credit: 'ONDA (Euro-Trance Gate Pad)' },
      { engine: 'vela', preset: 'glass-choir', credit: 'VELA (Glass Choir)' },
      { engine: 'aura', preset: 'aura-gate-synthwave-solina', credit: 'AURA (Solina Gated Strings)' },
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
      'Voice chords in lush open Drop-2 maj9 / add9 voicings and pump them cleanly with sidechain & swell gating.',
      'Pair warm sustained 808 cathedral sub with glistening glass-mallet / FM bell counter-arps in Drop 2.',
    ],
    bass: [
      { engine: 'bajo', preset: 'future-bass-wide-subsaw', credit: 'BAJO (Future Bass Wide Sub-Saw)' },
      { engine: 'bajo', preset: '808-cathedral', credit: 'BAJO (808 Cathedral)' },
      { engine: 'bajo', preset: 'gate-future-sidechain-sub', credit: 'BAJO (Future Sidechain Sub)' },
    ],
    harmony: [
      { engine: 'onda', preset: 'Future Bass Lush Swell Stack', credit: 'ONDA (Future Bass Lush Swell)' },
      { engine: 'onda', preset: 'Future Bass Sidechain Chopper', credit: 'ONDA (Future Sidechain Chopper)' },
      { engine: 'aura', preset: 'aura-edm-future-bass-chords', credit: 'AURA (Future Bass Analog Chords)' },
      { engine: 'volta', preset: 'volta-future-bass-chords', credit: 'VOLTA (Future Bass Poly Stack)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Kalimba Glass Mallet', credit: 'ONDA (Kalimba Glass Mallet)' },
      { engine: 'onda', preset: 'Uplifting Trance Anthem Saw', credit: 'ONDA (Euphoric Hypersaw Lead)' },
      { engine: 'volta', preset: 'volta-gate-future-bass-chop', credit: 'VOLTA (Future Bass Gate Lead)' },
    ],
    pad: [
      { engine: 'volta', preset: 'volta-juno-strings', credit: 'VOLTA (Juno MN3009 Ensemble)' },
      { engine: 'aura', preset: 'aura-gate-future-sidechain', credit: 'AURA (Future Sidechain Pad)' },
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
      { engine: 'onda', preset: 'UKG 2-Step Shuffle Gate Organ', credit: 'ONDA (UKG Shuffle Gate Organ)' },
      { engine: 'onda', preset: 'UKG 2-Step Organ Pluck', credit: 'ONDA (UKG Organ Pluck)' },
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
      { engine: 'aura', preset: 'aura-gate-hyperpop-stutter', credit: 'AURA (Hyper Stutter Gate)' },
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
      { engine: 'bajo', preset: 'gate-riddim-sub-solid', credit: 'BAJO (Riddim Sub-Solid Gate)' },
    ],
    harmony: [
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
      { engine: 'lyra', preset: 'lyra-flute-silver-orchestral', credit: 'LYRA (Concert Silver Flute)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-subtone', credit: 'LYRA (Dark Subtone Flute)' },
    ],
    lead: [
      { engine: 'onda', preset: 'Rage Hyper-Trap Detuned Lead', credit: 'ONDA (Rage Razor Lead)' },
      { engine: 'aura', preset: 'aura-hh-rage-sync-lead', credit: 'AURA (Rage Hard-Sync Razor)' },
      { engine: 'volta', preset: 'volta-hardstyle-screech', credit: 'VOLTA (Razor Rave Screech)' },
      { engine: 'onda', preset: 'Hyperpop Glitch Lead', credit: 'ONDA (Razor Glitch Synth)' },
    ],
    pad: [
      { engine: 'onda', preset: 'Sub-Orbital Tension', credit: 'ONDA (Sub-Orbital Tension)' },
      { engine: 'onda', preset: 'Cyberpunk Matrix 16th Gate', credit: 'ONDA (Cyberpunk Gate Pad)' },
      { engine: 'volta', preset: 'volta-gate-cyberpunk-wavefold', credit: 'VOLTA (Cyberpunk Gate Bed)' },
    ],
    uniqueSolo: [
      { engine: 'bajo', preset: 'riddim-snarl', credit: 'BAJO (Riddim Snarl Gate)' },
      { engine: 'onda', preset: 'Dubstep Tearout Metal Growl', credit: 'ONDA (Tearout Metal Growl)' },
      { engine: 'lyra', preset: 'lyra-alto-flute-haunting', credit: 'LYRA (Silver Alto Flute)' },
    ],
  },
  'vyra-melodic': {
    styleId: 'vyra-melodic',
    eraId: '20s-afterlife-hyperclub',
    structureNotes: '8-bar mainstage intro -> 8-bar 3-stage festival build + tapeStop -> 16-bar future rave drop 1 -> 12-bar cathedral/brass Only Yours -> 4-bar slam -> 24-bar peak euphoria drop 2.',
    productionTips: [
      'Combine Afterlife dark rolling bass with Tomorrowland supersaw chord walls and soaring cinematic brass/monolith leads.',
      'Use tempo-synced 16th-note trance gates on VELA choir pads to keep tension driving right into every drop.',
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
      { engine: 'onda', preset: 'Hardstyle Euphoric Screamer', credit: 'ONDA (Euphoric Rave Lead)' },
    ],
    pad: [
      { engine: 'vela', preset: 'nordic-choir-fjord', credit: 'VELA (Fjord Mist Choir)' },
      { engine: 'onda', preset: 'Euro-Trance Euphoric Gate Pad', credit: 'ONDA (Euphoric Gate Choir)' },
      { engine: 'onda', preset: 'Sci-Fi Starfield Horizon', credit: 'ONDA (Starfield Horizon)' },
    ],
    uniqueSolo: [
      { engine: 'aura', preset: 'aura-prophet5-rev1', credit: 'AURA (Prophet-5 Rev 1 Brass)' },
      { engine: 'volta', preset: 'volta-blade-runner-cs80', credit: 'VOLTA (CS-80 Cinema Brass)' },
    ],
  },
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
      'Plajah Pro EDM Preset Highlights: ' +
        'BAJO (yeti-growl, tearout-ruin-growl, riddim-vowel-chop, spinz-808-punch-master, melodic-techno-warehouse, trance-rolling-saw, liquid-dnb-butter-sub, amapiano-log-drum-bass), ' +
        'ONDA (Uplifting Trance Anthem Saw, Afterlife Melodic Techno Lead, Warehouse Rave Chord Stab, Future Bass Lush Swell Stack, Classic Trance Gate Supersaw, Afro House Wooden Pluck), ' +
        'AURA (aura-edm-deep-house-stabs, aura-edm-melodic-techno-brass, aura-edm-trance-supersaw, aura-edm-acid-303-squelch, aura-hh-rage-sync-lead), ' +
        'VOLTA (volta-uplifting-trance-supersaw, volta-prog-house-pluck, volta-hardstyle-screech, volta-gate-ibiza-trance), ' +
        'LYRA (lyra-alto-flute-haunting, lyra-73-neosoul-suitcase, lyra-alto-smooth-jazz), VELA (nordic-choir-fjord, glass-choir).',
    );
  }
  return parts.join('\n');
}
