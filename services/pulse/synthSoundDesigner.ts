// Pulse 8.3 — Genre-Aware Chora Synth Sound-Designer, Acoustic Realism Tuner & Studio Mic Field.
//
// Implements the `chora-synth-sound-designer` skill in real time across ALL 16 playable Chora engines:
//   • Acoustic Realism & Studio Mic Placement (ABI v30 `MIC_BASE = 3400`): turns dry raw physical
//     waveguides (LYRA sax/violin/cello/flute/guitar, ARCO, CORNU, AULOS) into studio-miked
//     acoustic recordings using omni/wide-cardioid tube condensers + spaced stereo room pairs,
//     unlocks Chora's true physical `brass.rs` lip-valve model (`LY.PHYS = 1`) on LYRA brass, and
//     preserves real bow-hair rosin, piano felt knock, breath chiff, and sympathetic resonance!
//   • Full-Spectrum Modal & Keyboard Calibration: fixes VELA partial richness (48–64 partials +
//     responsive swell + level calibration), CLAVIS concert-grand sympathetic bloom, ELEKTRA
//     CP-70/Clavinet/Rhodes gain & width, TONOS world-string heritage body & stereo projection,
//     and FULGUR cabinet room presence!
//   • Synth & Club Discipline: ONDA/Massive X unison & drift, BAJO mono-sub & Scorch, VOLTA
//     Monark/303 diode ladder, AURA Juno/Solina BBD chorus & Small Stone phaser (plus curing mono
//     underwater pads), with 100% zero-hiss studio noise hygiene!

import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import { A as AURA_A } from '../melos/instruments/aura/params';
import { MONO_BELOW, SC as BAJO_SC, scorch as bajoScorch } from '../melos/instruments/bajo/params';
import { CL } from '../melos/instruments/clavis/params';
import { EL } from '../melos/instruments/elektra/params';
import { FG } from '../melos/instruments/fulgur/params';
import { GV, RV as GV_RV } from '../melos/instruments/gravis/params';
import { LY, RV as LY_RV } from '../melos/instruments/lyra/params';
import { F as ONDA_F, P as ONDA_P, flt as ondaFlt } from '../melos/instruments/onda/params';
import { AR, AU, CN, RV as ORCH_RV } from '../melos/instruments/orchestra/params';
import { TN, RV as TN_RV } from '../melos/instruments/tonos/params';
import { M as VELA_M, MASTER_GAIN } from '../melos/instruments/vela/params';
import { VOLTA } from '../melos/instruments/volta/params';
import type { PulseSeatId } from './algorithms';
import type { PulseStyleId, SeatRecipe } from './styles';

// ABI v29/v30 In-Model Physical Studio Microphones (`rust/plajah-audio/src/micfield.rs`, block 3400).
// Models multi-radiator acoustic taps (soundboard/bridge/bell/tone-holes), time-of-flight,
// directivity, diaphragm off-axis response, floor reflection & spaced stereo room pair B!
const MF = {
  ON: 3400,
  SPOT: 3401,
  DIST_A: 3402,
  MIC_A: 3403,
  PATTERN_A: 3404,
  ANGLE_A: 3405,
  MIC_B: 3406,
  DIST_B: 3407,
  PATTERN_B: 3408,
  BLEND: 3409,
  ALIGN: 3410,
  SPACING_B: 3411,
  FLOOR: 3412,
} as const;

/** Build an open, un-boomy studio mic field (omni/wide-cardioid bright tube condenser + spaced stereo room pair). */
function studioMicEntries(opts: {
  spot: number;
  distCm: number;
  micA: number;
  patA?: number;
  micB?: number;
  distM?: number;
  blend?: number;
  spacingM?: number;
  floor?: number;
}): Array<[number, number]> {
  return [
    [MF.ON, 1],
    [MF.SPOT, opts.spot],
    [MF.DIST_A, opts.distCm],
    [MF.MIC_A, opts.micA],
    [MF.PATTERN_A, opts.patA ?? 0], // 0 = Omni (zero proximity boom!), 1 = Wide cardioid
    [MF.ANGLE_A, 0],
    [MF.MIC_B, opts.micB ?? 1], // 1 = Tube LDC Silk stereo room pair
    [MF.DIST_B, opts.distM ?? 2.4],
    [MF.PATTERN_B, 0],
    [MF.BLEND, opts.blend ?? 0.38],
    [MF.ALIGN, 0],
    [MF.SPACING_B, opts.spacingM ?? 0.78],
    [MF.FLOOR, opts.floor ?? 0.26],
  ];
}

// Quiet VELA preset IDs whose factory MASTER_GAIN trim (0.08..0.49) or multi-second swell buries them
// inside 4–16 bar broadcast slices unless lifted cleanly into studio headroom.
const VELA_QUIET_BOOST: Readonly<Record<string, number>> = {
  glasshouse: 0.78,
  'solstice-horizon': 0.78,
  'slow-tide': 0.82,
  aurora: 0.76,
  cathedral: 0.72,
  'cristal-baschet': 0.84,
  'bowed-vibraphone-halo': 0.82,
  'nordic-choir-fjord': 0.92,
  'amber-sanctuary-swell': 0.82,
  'vela-rnb-trapsoul-glass': 0.95,
  'vela-edm-trance-shimmer-pad': 0.88,
  'cello-harmonic-cloud': 0.84,
  vespers: 0.80,
  'vela-arp-crystal-harp': 1.25,
  'vela-arp-future-chime': 1.25,
  'vela-edm-future-crystal-keys': 1.30,
};

/**
 * Apply genre-calibrated Rust/WASM DSP sound-design & acoustic-realism tuning on top of a loaded
 * Chora preset across ALL 16 engines. Keeps every preset's identity intact while making acoustic
 * instruments sound genuinely studio-recorded, "For You" soloists rich and commanding, and synths
 * wide, warm, and zero-hiss!
 */
export function tuneInstrumentForGenre(
  inst: Instrument,
  recipe: SeatRecipe,
  styleId: PulseStyleId,
  seatId: PulseSeatId,
  bpm: number,
): void {
  const isBass = seatId === 'bass';
  const isUnique = seatId === 'unique';
  const lowerPreset = `${recipe.preset} ${recipe.credit}`.toLowerCase();
  const entries: Array<[number, number]> = [];

  if (recipe.engine === 'bajo') {
    const tightSub =
      styleId === 'brazilian-bass' ||
      styleId === 'dubstep-wobble' ||
      styleId === 'riddim' ||
      styleId === 'uk-grime' ||
      styleId === 'glitchcore' ||
      styleId === 'hardstyle' ||
      styleId === 'hard-techno' ||
      styleId === 'psytrance' ||
      styleId === 'neurofunk' ||
      styleId === 'jersey-club' ||
      styleId === 'footwork-ghettotech' ||
      styleId === 'apex-ritual';
    entries.push(
      [MONO_BELOW, tightSub ? 0.62 : 0.54],
      [ONDA_P.NOISE_LEVEL, 0],
      [1102, 0],
      [ONDA_P.ANALOG_DRIFT, styleId === 'deep-house' || styleId === 'organic-house' || styleId === 'stutter-house' || styleId === 'jungle' ? 0.16 : 0.11],
    );
    if (styleId === 'footwork-ghettotech') {
      const isRubberSlide = /rubber|808-slide|rodeo/.test(lowerPreset);
      entries.push(
        [ONDA_P.GLIDE, isRubberSlide ? 0.14 : 0.055],
        [bajoScorch(0, BAJO_SC.DRIVE), isRubberSlide ? 0.34 : 0.46],
      );
    } else if (styleId === 'apex-ritual') {
      entries.push(
        [ONDA_P.GLIDE, /808-slide|rubber/.test(lowerPreset) ? 0.12 : 0.035],
        [bajoScorch(0, BAJO_SC.DRIVE), 0.44],
      );
    } else if (styleId === 'brazilian-bass' || styleId === 'sa-3step' || styleId === 'neurofunk') {
      entries.push([bajoScorch(0, BAJO_SC.DRIVE), 0.44]);
    } else if (styleId === 'chicago-acid' || styleId === 'peak-techno' || styleId === 'hard-techno') {
      entries.push([bajoScorch(0, BAJO_SC.DRIVE), 0.48]);
    } else if (styleId === 'french-house' || styleId === 'stutter-house') {
      entries.push([bajoScorch(0, BAJO_SC.DRIVE), 0.30]);
    }
  } else if (recipe.engine === 'onda') {
    const wideClub =
      styleId === 'piano-house' ||
      styleId === 'trance' ||
      styleId === 'hardstyle' ||
      styleId === 'future-bass' ||
      styleId === 'vyra-melodic' ||
      styleId === 'french-house';
    entries.push(
      [ONDA_P.NOISE_LEVEL, 0],
      [1102, 0],
      [ONDA_P.ANALOG_DRIFT, styleId === 'deep-house' || styleId === 'organic-house' || styleId === 'tokyo-deep' ? 0.18 : 0.14],
    );
    if (!isBass) {
      entries.push([ONDA_P.UNISON_WIDTH, wideClub ? 0.90 : 0.84]);
      // Cure mono organ pluck / quiet sparkle arp so upper ONDA patches always sit wide & present
      if (/ukg 2-step organ pluck/i.test(recipe.preset)) {
        entries.push([ONDA_P.UNISON_COUNT, 2 / 15], [ONDA_P.UNISON_DETUNE, 0.14], [ONDA_P.UNISON_WIDTH, 0.82]);
      } else if (/crystal sparkle arp/i.test(recipe.preset)) {
        entries.push([MASTER_GAIN, 1.35]);
      }
    }
  } else if (recipe.engine === 'aura') {
    entries.push(
      [ONDA_P.NOISE_LEVEL, 0],
      [AURA_A.HUM, 0],
      [AURA_A.CRACKLE, 0],
      [ONDA_P.ANALOG_DRIFT, 0.16],
    );
    if (!isBass) entries.push([ONDA_P.UNISON_WIDTH, 0.86]);

    // Cure mono sub-350Hz `aura-rnb-trapsoul-underwater` pad & dark quiet psy pluck!
    if (recipe.preset === 'aura-rnb-trapsoul-underwater') {
      entries.push(
        [ondaFlt(0, ONDA_F.CUTOFF), 0.44],
        [AURA_A.ENS_ON, 1],
        [AURA_A.ENS_MODE, 1],
        [AURA_A.ENS_MIX, 0.48],
        [AURA_A.WARMTH, 0.44],
      );
    } else if (recipe.preset === 'aura-edm-psytrance-pluck') {
      entries.push([MASTER_GAIN, 1.45]);
    }

    if (styleId === 'french-house') {
      const phRate = Math.max(0.16, Math.min(0.36, bpm / 520));
      entries.push(
        [AURA_A.PH_ON, 1],
        [AURA_A.PH_RATE, phRate],
        [AURA_A.PH_DEPTH, 0.68],
        [AURA_A.PH_FEEDBACK, 0.54],
        [AURA_A.PH_MIX, seatId === 'harmony' || seatId === 'pad' ? 0.46 : 0.30],
        [AURA_A.ENS_ON, 1],
        [AURA_A.ENS_MODE, 2],
        [AURA_A.ENS_MIX, 0.36],
        [AURA_A.WARMTH, 0.44],
        [AURA_A.TAPE_SAT, 0.34],
      );
    } else if (styleId === 'deep-house' || styleId === 'amapiano' || styleId === 'afro-house' || styleId === 'neo-soul' || styleId === 'trap-soul' || styleId === 'boom-bap') {
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 1],
        [AURA_A.ENS_MIX, 0.36],
        [AURA_A.WARMTH, 0.44],
        [AURA_A.TAPE_SAT, 0.26],
      );
    } else if (styleId === 'organic-house' || styleId === 'liquid-dnb' || styleId === 'melodic-techno') {
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 0],
        [AURA_A.ENS_MIX, 0.42],
        [AURA_A.WARMTH, 0.40],
        [AURA_A.TAPE_SAT, 0.22],
      );
    } else if (styleId === 'tokyo-deep') {
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 2],
        [AURA_A.ENS_MIX, 0.40],
        [AURA_A.WARMTH, 0.32],
      );
    } else if (styleId === 'chicago-acid' || styleId === 'peak-techno' || styleId === 'hard-techno' || styleId === 'psytrance') {
      entries.push(
        [ondaFlt(0, ONDA_F.RES), styleId === 'psytrance' ? 0.66 : 0.60],
        [ondaFlt(0, ONDA_F.DRIVE), 0.34],
        [AURA_A.WARMTH, 0.46],
        [AURA_A.TAPE_SAT, 0.32],
      );
    } else if (!isBass) {
      // Ensure non-bass AURA pads/leads/unique across ALL remaining genres carry lush analog ensemble warmth!
      entries.push(
        [AURA_A.ENS_ON, 1],
        [AURA_A.ENS_MODE, seatId === 'pad' ? 0 : 1],
        [AURA_A.ENS_MIX, seatId === 'pad' ? 0.40 : 0.28],
        [AURA_A.WARMTH, 0.38],
      );
    }
  } else if (recipe.engine === 'lyra') {
    // LYRA = Physical acoustic modeling (Sax, Brass, Strings, Flutes, Reeds, Guitars, Pianos, Tines, Harp)!
    const isSax = /sax|tenor|alto-smooth|alto-bebop|lyra-alto|bari|soprano/.test(lowerPreset);
    const isBrass = /trumpet|flugel|cornet|harmon|trombone|horn|brass|tuba|braam|cuivre/.test(lowerPreset) && !/english-horn/.test(lowerPreset);
    const isFluteOrReed = /flute|piccolo|traverso|whistle|clarinet|oboe|english-horn|cor-anglais|bassoon/.test(lowerPreset);
    const isBowed = /violin|viola|cello|quartet|cremona|guarneri|silk-strings|velvet-strings|spiccato|strings|sul-tasto|fiddle|contrabass|double-bass/.test(lowerPreset);
    const isUprightBass = /velvet-upright|upright-bass/.test(lowerPreset);
    const isAcousticPiano = /piano|grand|steinway|felt|upright/.test(lowerPreset) && !isUprightBass && !/tine|rhodes|wurli|dyno|suitcase/.test(lowerPreset);
    const isAcousticGuitarOrPluck = /nylon|bossa|flamenco|dreadnought|parlor|torres|12string|jumbo|harp|mandolin|banjo|ukulele|pizzicato/.test(lowerPreset);

    if (isSax) {
      const isHonk = /honk|bebop|funk/.test(lowerPreset);
      entries.push(
        [LY.NOISE, isHonk ? 0.34 : 0.48],           // authentic physical mouthpiece breath / subtone
        [LY.BRIGHTNESS, isHonk ? 0.62 : 0.50],      // warm large-chamber jazz mouthpiece with clear projection
        [LY.EXCITE_HARD, isHonk ? 0.62 : 0.42],
        [LY.EXCITE_POS, isHonk ? 0.48 : 0.43],
        [LY.BODY, 0.86],                            // rich hand-hammered conical brass bore resonance
        [LY.HERITAGE_AGE, 0.86],
        [LY.CRAFT_CHARACTER, 0.64],
        [LY.ATTACK, isHonk ? 0.08 : 0.20],
        [LY.DRIVE, isHonk ? 0.32 : 0.16],
        [LY.VEL_SENS, 0.86],
        [MASTER_GAIN, 1.28],
        // ABI v30 in-model studio condenser over bell + tone holes + spaced stereo room pair!
        ...studioMicEntries({ spot: 2, distCm: 42, micA: 3, patA: 0, micB: 1, distM: 2.3, blend: 0.38 }),
      );
    } else if (isBrass) {
      // Unlock Chora's true physical `brass.rs` lip-valve + flared bell model (`LY.PHYS = 1`)!
      // Keep MIC_BASE OFF (`MF.ON = 0`) because `brass_live` writes straight to stereo (taps omitted in lyra.rs:2201).
      const isHarmon = /harmon|mute|cup|noir-trumpet/.test(lowerPreset);
      entries.push(
        [MF.ON, 0],
        [LY.PHYS, 1],
        [LY.BRIGHTNESS, isHarmon ? 0.74 : 0.66],
        [LY.BODY, 0.84],
        [LY.HERITAGE_AGE, 0.82],
        [LY.CRAFT_CHARACTER, 0.58],
        [LY.VEL_SENS, 0.86],
        [LY_RV.MIX, 0.24],
        [MASTER_GAIN, isHarmon ? 3.6 : 1.45],
      );
    } else if (isBowed) {
      // NEVER strip `LY.NOISE` on bowed strings — it IS physical bow-hair rosin stick-slip!
      const isCelloOrBass = /cello|double-bass|contrabass/.test(lowerPreset);
      const isPulseBowed = /pulse-spiccato|pulse-velvet-strings/.test(lowerPreset);
      entries.push(
        [LY.NOISE, 0.34],
        [LY.BODY, 0.88],
        [LY.HERITAGE_AGE, 0.92],
        [LY.CRAFT_CHARACTER, 0.66],
        [LY.SYMPATHETIC, 0.58],
        [LY.VEL_SENS, 0.86],
        [LY.LEGATO, 1],
        [MASTER_GAIN, isPulseBowed ? 0.58 : 1.25],
        ...studioMicEntries({ spot: isCelloOrBass ? 1 : 0, distCm: 55, micA: 3, patA: 0, micB: 1, distM: 2.6, blend: 0.42 }),
      );
    } else if (isFluteOrReed) {
      // Preserve real embouchure breath chiff & air turbulence!
      entries.push(
        [LY.BODY, 0.84],
        [LY.HERITAGE_AGE, 0.84],
        [LY.CRAFT_CHARACTER, 0.58],
        [LY.VEL_SENS, 0.86],
        [LY.LEGATO, 1],
        [MASTER_GAIN, 1.25],
        ...studioMicEntries({ spot: 2, distCm: 40, micA: 3, patA: 0, micB: 1, distM: 2.4, blend: 0.36 }),
      );
    } else if (isUprightBass) {
      // Woody acoustic upright double bass: dead-center low chest, crisp finger pluck, dry front-plane!
      entries.push(
        [LY.BRIGHTNESS, 0.44],
        [LY.BODY, 0.90],
        [LY.BODY_SIZE, 0.88],
        [LY.EXCITE_HARD, 0.48],
        [LY.SYMPATHETIC, 0.58],
        [LY.HERITAGE_AGE, 0.86],
        [LY.WIDTH, 0.14],
        [LY.VEL_SENS, 0.86],
        [LY_RV.MIX, 0.05],
        [MASTER_GAIN, 1.85],
      );
    } else if (isAcousticPiano) {
      // Preserve real wool hammer felt & soundboard knock (`LY.NOISE` untouched!) + duplex sympathetic harp!
      entries.push(
        [LY.BODY, 0.78],
        [LY.SYMPATHETIC, 0.64],
        [LY.HERITAGE_AGE, 0.84],
        [LY.CRAFT_CHARACTER, 0.56],
        [LY.WIDTH, 0.84],
        [LY.VEL_SENS, 0.86],
      );
    } else if (isAcousticGuitarOrPluck) {
      const isQuietNylon = /bossa|flamenco|nylon|parlor|torres/.test(lowerPreset);
      const isHarp = /harp/.test(lowerPreset);
      entries.push(
        [LY.BODY, 0.82],
        [LY.SYMPATHETIC, isHarp ? 0.76 : 0.56],
        [LY.HERITAGE_AGE, 0.84],
        [LY.CRAFT_CHARACTER, 0.58],
        [LY.WIDTH, isHarp ? 0.88 : 0.76],
        [LY.VEL_SENS, 0.86],
        [MASTER_GAIN, isQuietNylon ? 1.75 : 1.30],
      );
      if (!isHarp && /guitar|bossa|flamenco|nylon|dreadnought|parlor|torres|12string|jumbo/.test(lowerPreset)) {
        entries.push(...studioMicEntries({ spot: 0, distCm: 40, micA: 5, patA: 0, micB: 1, distM: 2.2, blend: 0.36 }));
      }
    } else {
      // Electric guitars & tines: zero hiss + studio clarity
      entries.push([LY.NOISE, 0.05], [LY.WIDTH, 0.84]);
    }

    // Genre-specific LYRA phrasing accents (only for keys/electric-guitars, never overwriting acoustic winds/strings/upright)
    if (!isSax && !isBrass && !isBowed && !isFluteOrReed && !isUprightBass) {
      if (styleId === 'piano-house' || styleId === 'stutter-house') {
        entries.push([LY.BRIGHTNESS, 0.84], [LY.EXCITE_HARD, 0.80], [LY.COMP, 0.56], [LY.WIDTH, 0.86]);
      } else if (styleId === 'french-house') {
        entries.push([LY.COMP, 0.68], [LY.BRIGHTNESS, 0.80], [LY.EXCITE_HARD, 0.78], [LY.WIDTH, 0.84]);
      } else if (styleId === 'latin-house') {
        entries.push([LY.EXCITE_HARD, 0.68], [LY.BRIGHTNESS, 0.68], [LY.BODY, 0.80], [LY.COMP, 0.48]);
      } else if (styleId === 'deep-house' || styleId === 'organic-house') {
        entries.push([LY.SYMPATHETIC, 0.64], [LY.HERITAGE_AGE, 0.82], [LY.WIDTH, 0.88]);
      } else if (styleId === 'tokyo-deep') {
        entries.push([LY.BRIGHTNESS, 0.82], [LY.CHORUS, 0.56], [LY.WIDTH, 0.90]);
      } else if (styleId === 'footwork-ghettotech' || styleId === 'apex-ritual') {
        entries.push([LY.EXCITE_HARD, 0.66], [LY.BODY, 0.84], [LY.COMP, 0.52], [LY.WIDTH, 0.84]);
      }
    }
  } else if (recipe.engine === 'aulos') {
    // Keep AU.MOD_DYN = 0 so every physical reed/flute ignites cleanly at full velocity × dynamics!
    const isSax = /sax/.test(lowerPreset);
    const isFlute = /flute|piccolo/.test(lowerPreset);
    const isLowWoodwind = /bass-clarinet|bassoon/.test(lowerPreset);
    const isSection = /section|quartet|choir/.test(lowerPreset);
    entries.push(
      [AU.MOD_DYN, 0],
      [AU.VEL_SENS, 0.86],
      [AU.DYNAMICS, isSax ? 0.86 : 0.84],
      [AU.LATTICE, isLowWoodwind ? 0.68 : 0.64],
      [AU.QUALITY, isSection ? 0.85 : 0.75],
      [ORCH_RV.MIX, isUnique ? 0.30 : 0.24],
      [MASTER_GAIN, isLowWoodwind ? 3.2 : isFlute ? 2.4 : 1.9],
    );
    if (isSax) {
      const isGrowl = /growl|funk|bari/.test(lowerPreset);
      entries.push(
        [AU.REED, isGrowl ? 0.68 : 0.58],
        [AU.EMBOUCHURE, isGrowl ? 0.62 : 0.54],
        [AU.LEGATO, 0.86],
        [AU.PORTAMENTO, 0.34],
        [AU.TONGUE, isGrowl ? 0.74 : 0.54],
        [AU.INTONATION, 0.22],
      );
      if (!isSection) {
        entries.push(...studioMicEntries({ spot: 2, distCm: 38, micA: 3, patA: 0, micB: 1, distM: 2.3, blend: 0.36 }));
      }
    } else if (isFlute && !isSection) {
      entries.push(
        [AU.LEGATO, 0.84],
        [AU.PORTAMENTO, 0.24],
        ...studioMicEntries({ spot: 2, distCm: 42, micA: 3, patA: 0, micB: 1, distM: 2.4, blend: 0.38 }),
      );
    }
  } else if (recipe.engine === 'arco') {
    const isSolo = /solo|cello-expressive|viola-melancholy/.test(lowerPreset);
    const isSulTasto = /sul-tasto/.test(lowerPreset);
    const isSpiccato = /spiccato/.test(lowerPreset);
    const isApexLush = /apex-lush|noir-quartet/.test(lowerPreset);
    entries.push(
      [AR.MOD_DYN, 0],
      [AR.VEL_SENS, 0.86],
      [AR.LEGATO, isSpiccato ? 0.35 : 0.86],
      [AR.DYNAMICS, isSulTasto ? 0.72 : isSpiccato ? 0.90 : isApexLush ? 0.88 : 0.84],
      [AR.BODY, isApexLush ? 0.86 : 0.78],
      [AR.DEEP, isApexLush ? 0.80 : 0.74],
      [AR.ROSIN, isSulTasto ? 0.44 : isSpiccato ? 0.68 : 0.56],
      [AR.BOW_FORCE, isSulTasto ? 0.48 : isSpiccato ? 0.78 : 0.64],
      [AR.BOW_SPEED, isSulTasto ? 0.52 : isSpiccato ? 0.76 : 0.64],
      [AR.QUALITY, isSolo ? 0.75 : 0.85],
      [AR.WIDTH, isSolo ? 0.62 : isApexLush ? 0.92 : 0.88],
      [ORCH_RV.MIX, isSpiccato ? 0.22 : isUnique ? 0.34 : 0.32],
      [MASTER_GAIN, isSolo ? 3.2 : isSpiccato ? 2.4 : isSulTasto ? 2.0 : 1.75],
    );
    if (isSolo) {
      entries.push(...studioMicEntries({ spot: 0, distCm: 52, micA: 3, patA: 0, micB: 1, distM: 2.6, blend: 0.40 }));
    }
  } else if (recipe.engine === 'cornu') {
    const isHarmon = /harmon/.test(lowerPreset);
    const isFlugelOrCup = /flugel|cup/.test(lowerPreset);
    const isTrapStacc = /trap-brass/.test(lowerPreset);
    const isApexStab = /apex-horn-stabs|big-band/.test(lowerPreset);
    const isBraamOrStabs = /braam|stabs|trap|big-band|epic|full-brass|rodeo-braam|horn-riser/.test(lowerPreset);
    entries.push(
      [CN.MOD_DYN, 0],
      [CN.VEL_SENS, 0.88],
      [CN.LEGATO, isBraamOrStabs ? 0.52 : 0.82],
      [CN.DYNAMICS, isBraamOrStabs ? 0.95 : 0.86],
      [CN.TONGUE, isApexStab || isTrapStacc ? 0.88 : isBraamOrStabs ? 0.78 : 0.62],
      [CN.BELL, isHarmon ? 0.84 : isApexStab ? 0.88 : isFlugelOrCup ? 0.78 : 0.84],
      [CN.BRASSINESS, isBraamOrStabs ? 0.88 : isFlugelOrCup ? 0.46 : 0.64],
      [CN.QUALITY, isBraamOrStabs ? 0.85 : 0.75],
      [CN.WIDTH, isBraamOrStabs ? 0.88 : 0.62],
      [ORCH_RV.MIX, isApexStab ? 0.22 : isUnique ? 0.34 : 0.28],
      // Harmon mute physically attenuates ~20 dB; staccato trap/section hits have brief duty cycle.
      [MASTER_GAIN, isHarmon ? 8.2 : isTrapStacc ? 5.8 : isApexStab ? 4.8 : isBraamOrStabs ? 4.6 : 2.8],
    );
  } else if (recipe.engine === 'tonos') {
    const isBowed = /erhu|sarangi|esraj|dilruba|kamancheh|rebab|haegeum|morin/.test(lowerPreset);
    const isQuietPluck = /portuguese|koto|guzheng|oud|santoor|lute|kora/.test(lowerPreset);
    const isSantoor = /santoor|santur/.test(lowerPreset);
    entries.push(
      [TN.VEL_SENS, 0.86],
      [TN.HERITAGE_AGE, 0.82],
      [TN.CRAFT_ASYMMETRY, 0.54],
      [TN.BODY, 0.70],
      [TN.WIDTH, 0.74],
      [TN.LEGATO, 1],
      [TN_RV.MIX, isUnique ? 0.28 : 0.24],
      [MASTER_GAIN, isBowed ? 2.8 : isQuietPluck ? 5.0 : 2.2],
      ...(isSantoor ? [[TN.HARDNESS, 0.44] as [number, number]] : []),
    );
  } else if (recipe.engine === 'vela') {
    // NEVER chop VELA_M.PARTIALS down to 0.28! Keep 48–64 rich partials (`>= 0.75`) so choirs,
    // marimbas, bells & shimmer pads sound lush and fully developed, and cap ultra-slow swell so
    // chords & solos bloom cleanly inside musical phrases!
    entries.push([VELA_M.PARTIALS, 0.78]);
    if (isUnique || seatId === 'lead' || seatId === 'harmony') {
      entries.push([VELA_M.SWELL, 0.24]);
    } else if (seatId === 'pad') {
      entries.push([VELA_M.SWELL, 0.36]);
    }
    const boost = VELA_QUIET_BOOST[recipe.preset];
    if (boost !== undefined) {
      entries.push([MASTER_GAIN, boost]);
    }
  } else if (recipe.engine === 'clavis') {
    const isOrgan = /b3|vox|farfisa|pipe|cathedral|bach|principal|cavaille|gothic|cornet/.test(lowerPreset);
    const isQuiet = /b3-gospel|celesta|felt/.test(lowerPreset);
    if (!isOrgan) {
      entries.push(
        [CL.SYMPATHETIC, 0.62],
        [CL.DUPLEX, 0.48],
        [CL.BODY, 0.78],
        [CL.WIDTH, 0.76],
        [CL.VEL_SENS, 0.88],
      );
    } else {
      entries.push([CL.WIDTH, 0.82], [CL.SWELL, 0.94]);
    }
    if (isQuiet) entries.push([MASTER_GAIN, 1.55]);
  } else if (recipe.engine === 'elektra') {
    const isCpOrClav = /cp70|cp80|clavinet/.test(lowerPreset);
    entries.push(
      [EL.WIDTH, 0.80],
      [EL.VEL_SENS, 0.88],
      [MASTER_GAIN, isCpOrClav ? 2.6 : 1.38],
    );
  } else if (recipe.engine === 'fulgur') {
    const isCleanOrJazz = /clean|jazz|archtop|semi|neosoul|funk-scratch/.test(lowerPreset);
    entries.push(
      [FG.WIDTH, 0.84],
      [FG.ROOM, isUnique ? 0.44 : 0.34],
      ...(isCleanOrJazz ? [[MASTER_GAIN, 1.35] as [number, number]] : []),
    );
  } else if (recipe.engine === 'gravis') {
    // Physical bass guitar / upright bass: lift raw GRAVIS preamp cleanly into studio range (-18..-22 dB)
    // while keeping front-plane upright bass dead-dry with tactile woody finger punch!
    const isUpright = /upright|flats/.test(lowerPreset);
    entries.push(
      [GV.COMP, isUpright ? 0.48 : 0.44],
      ...(isUpright ? [[GV.TONE, 0.62] as [number, number]] : []),
      [GV_RV.MIX, isUpright ? 0.05 : 0.04],
      [MASTER_GAIN, isUpright ? 2.85 : 2.45],
    );
  } else if (recipe.engine === 'volta') {
    entries.push([VOLTA.NOISE_LVL, 0]);
    if (styleId === 'chicago-acid' || styleId === 'peak-techno' || styleId === 'hard-techno' || styleId === 'psytrance') {
      entries.push(
        [VOLTA.LADDER_RES, 0.64],
        [VOLTA.LADDER_DRIVE, 0.44],
        [VOLTA.FILT_ENV_AMT, 0.68],
        [VOLTA.DIODE_CLIP, 0.34],
        [VOLTA.OTA_DRIFT, 0.18],
      );
    } else if (styleId === 'french-house' || styleId === 'deep-house' || styleId === 'tokyo-deep' || styleId === 'neo-soul') {
      entries.push([VOLTA.CHORUS, 0.48], [VOLTA.OTA_DRIFT, 0.20], [VOLTA.WIDTH, isBass ? 0.10 : 0.86]);
    } else if (styleId === 'brazilian-bass' || styleId === 'sa-3step') {
      entries.push([VOLTA.LADDER_DRIVE, 0.44], [VOLTA.DIODE_CLIP, 0.32]);
    } else if (styleId === 'footwork-ghettotech' || styleId === 'apex-ritual') {
      entries.push([VOLTA.LADDER_DRIVE, 0.52], [VOLTA.DIODE_CLIP, 0.34], [VOLTA.OTA_DRIFT, 0.20]);
    } else if (!isBass) {
      entries.push([VOLTA.CHORUS, 0.36], [VOLTA.OTA_DRIFT, 0.16], [VOLTA.WIDTH, 0.84]);
    }
  }

  if (entries.length) {
    inst.setParams(entries);
  }
}
