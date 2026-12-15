// Pulse 8.3 — Genre-Aware Chora Synth Sound-Designer & Rust/WASM DSP Tuner.
//
// Implements the `chora-synth-sound-designer` skill in real time: instead of loading raw untuned
// factory presets, actively sculpts every Rust/WASM engine's deepest hardware parameters
// (ONDA/Massive X unison & drift, BAJO mono-sub & Scorch, VOLTA Monark/303 diode ladder,
// AURA Juno/Solina BBD chorus & 6-stage Small Stone phaser, LYRA physical resonance/attack/comp,
// VELA modal partials) for each specific Global House & EDM genre — while enforcing 100% zero-hiss
// studio noise hygiene!

import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import { A as AURA_A } from '../melos/instruments/aura/params';
import { MONO_BELOW, SC as BAJO_SC, scorch as bajoScorch } from '../melos/instruments/bajo/params';
import { LY } from '../melos/instruments/lyra/params';
import { F as ONDA_F, P as ONDA_P, flt as ondaFlt } from '../melos/instruments/onda/params';
import { M as VELA_M } from '../melos/instruments/vela/params';
import { VOLTA } from '../melos/instruments/volta/params';
import type { PulseSeatId } from './algorithms';
import type { PulseStyleId, SeatRecipe } from './styles';

/**
 * Apply genre-calibrated Rust/WASM DSP sound-design tuning on top of a loaded Chora preset.
 * Keeps every preset's core identity intact while unlocking genre-authentic analog chorus,
 * French Touch phasers, Chicago 303 diode resonance, Italo piano snap, Latin guitar articulation,
 * Tokyo FM sparkle, and club mono-sub discipline!
 */
export function tuneInstrumentForGenre(
  inst: Instrument,
  recipe: SeatRecipe,
  styleId: PulseStyleId,
  seatId: PulseSeatId,
  bpm: number,
): void {
  const isBass = seatId === 'bass';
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
      // Snappy rubber-band portamento glide + raw club diode grit, mono sub locked tight!
      entries.push(
        [ONDA_P.GLIDE, 0.045],
        [bajoScorch(0, BAJO_SC.DRIVE), 0.46],
      );
    } else if (styleId === 'apex-ritual') {
      // Tight snarling ritual brass-bass punch clear of front-plane hand drums!
      entries.push(
        [ONDA_P.GLIDE, 0.025],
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
    // ONDA = Chora's Massive X / Serum wavetable engine: wide stereo unison, zero noise/Air Grain hiss!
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
      entries.push([ONDA_P.UNISON_WIDTH, wideClub ? 0.88 : 0.82]);
    }
  } else if (recipe.engine === 'aura') {
    // AURA = Chora's Diva / Juno-60 / Prophet-5 / Solina / Small Stone Phaser analog flagship!
    entries.push(
      [ONDA_P.NOISE_LEVEL, 0],
      [AURA_A.HUM, 0],
      [AURA_A.CRACKLE, 0],
      [ONDA_P.ANALOG_DRIFT, 0.16],
    );
    if (!isBass) entries.push([ONDA_P.UNISON_WIDTH, 0.84]);

    if (styleId === 'french-house') {
      // Authentic Paris Small Stone 6-Stage Analog Phaser + Juno II BBD Chorus + 15 IPS Console Tape!
      const phRate = Math.max(0.16, Math.min(0.36, bpm / 520));
      entries.push(
        [AURA_A.PH_ON, 1],
        [AURA_A.PH_RATE, phRate],
        [AURA_A.PH_DEPTH, 0.68],
        [AURA_A.PH_FEEDBACK, 0.54],
        [AURA_A.PH_MIX, seatId === 'harmony' || seatId === 'pad' ? 0.46 : 0.30],
        [AURA_A.ENS_ON, 1],
        [AURA_A.ENS_MODE, 2], // Juno II Symphonic
        [AURA_A.ENS_MIX, 0.34],
        [AURA_A.WARMTH, 0.44],
        [AURA_A.TAPE_SAT, 0.36],
      );
    } else if (styleId === 'deep-house' || styleId === 'amapiano' || styleId === 'afro-house') {
      // Warm velvet Juno I BBD Chorus + discrete console preamp warmth!
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 1], // Juno I
        [AURA_A.ENS_MIX, 0.34],
        [AURA_A.WARMTH, 0.44],
        [AURA_A.TAPE_SAT, 0.28],
      );
    } else if (styleId === 'organic-house') {
      // Lush sunset Solina 3-Phase String Ensemble warmth!
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 0], // Solina 3-Phase
        [AURA_A.ENS_MIX, 0.40],
        [AURA_A.WARMTH, 0.40],
        [AURA_A.TAPE_SAT, 0.24],
      );
    } else if (styleId === 'tokyo-deep') {
      // Crystalline Far East / YMO Sakamoto Juno II stereo shimmer!
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 2],
        [AURA_A.ENS_MIX, 0.38],
        [AURA_A.WARMTH, 0.32],
      );
    } else if (styleId === 'chicago-acid' || styleId === 'peak-techno' || styleId === 'hard-techno' || styleId === 'psytrance') {
      // Dripping 303 / Psy / Hard-Techno resonant bite + warm 15 IPS warehouse tape!
      entries.push(
        [ondaFlt(0, ONDA_F.RES), styleId === 'psytrance' ? 0.66 : 0.60],
        [ondaFlt(0, ONDA_F.DRIVE), 0.36],
        [AURA_A.WARMTH, 0.46],
        [AURA_A.TAPE_SAT, 0.34],
      );
    } else if (styleId === 'piano-house' || styleId === 'latin-house' || styleId === 'stutter-house' || styleId === 'jungle') {
      entries.push(
        [AURA_A.ENS_ON, isBass ? 0 : 1],
        [AURA_A.ENS_MODE, 1],
        [AURA_A.ENS_MIX, 0.26],
        [AURA_A.WARMTH, 0.38],
      );
    }
  } else if (recipe.engine === 'lyra') {
    // LYRA = Physical acoustic modeling (Rhodes, House Piano, Funk/Nylon Guitars, Horns, Flutes, Harp)!
    entries.push([LY.NOISE, 0.05]); // delicate organic air — ZERO white-noise wash!
    if (styleId === 'piano-house' || styleId === 'stutter-house') {
      // Punchy, bright compressed 90s M1 / Emotional Stutter House Piano attack!
      entries.push([LY.BRIGHTNESS, 0.84], [LY.EXCITE_HARD, 0.80], [LY.COMP, 0.56], [LY.WIDTH, 0.84]);
    } else if (styleId === 'french-house') {
      // Snappy Nile-Rodgers-style compressed Funk Chop guitar & silky Clav/Rhodes!
      entries.push([LY.COMP, 0.68], [LY.BRIGHTNESS, 0.80], [LY.EXCITE_HARD, 0.78], [LY.WIDTH, 0.84]);
    } else if (styleId === 'latin-house') {
      // Vibrant Spanish nylon attack & gleaming Latin brass projection!
      entries.push([LY.EXCITE_HARD, 0.68], [LY.BRIGHTNESS, 0.68], [LY.BODY, 0.78], [LY.COMP, 0.48]);
    } else if (styleId === 'deep-house' || styleId === 'organic-house') {
      // Lush soulful sympathetic string bloom, heritage warmth & stereo chorus!
      entries.push([LY.SYMPATHETIC, 0.64], [LY.HERITAGE_AGE, 0.80], [LY.WIDTH, 0.88]);
    } else if (styleId === 'tokyo-deep') {
      // Crystalline Soichi Terada / 80s Dyno bell sparkle!
      entries.push([LY.BRIGHTNESS, 0.82], [LY.CHORUS, 0.58], [LY.WIDTH, 0.90]);
    } else if (styleId === 'footwork-ghettotech' || styleId === 'apex-ritual') {
      // Sultry upright body, weeping muted trumpet, crisp spiccato chase & scarred brass presence!
      entries.push([LY.EXCITE_HARD, 0.66], [LY.BODY, 0.82], [LY.COMP, 0.52], [LY.WIDTH, 0.84]);
    }
  } else if (recipe.engine === 'vela') {
    // VELA = Absynth-grade Modal Percussion (Marimba, Steelpan, Kyoto Bell, Koto) & Ethereal Choirs!
    const modalPerc =
      styleId === 'afro-house' ||
      styleId === 'latin-house' ||
      styleId === 'organic-house' ||
      styleId === 'tokyo-deep' ||
      styleId === 'sa-3step' ||
      styleId === 'amapiano';
    entries.push([VELA_M.PARTIALS, modalPerc ? 0.34 : 0.28]);
  } else if (recipe.engine === 'volta') {
    // VOLTA = NI Monark / Reaktor analog + West-Coast wavefold + 303 diode ladder!
    entries.push([VOLTA.NOISE_LVL, 0]);
    if (styleId === 'chicago-acid' || styleId === 'peak-techno' || styleId === 'hard-techno' || styleId === 'psytrance') {
      entries.push(
        [VOLTA.LADDER_RES, 0.64],
        [VOLTA.LADDER_DRIVE, 0.44],
        [VOLTA.FILT_ENV_AMT, 0.68],
        [VOLTA.DIODE_CLIP, 0.34],
        [VOLTA.OTA_DRIFT, 0.18],
      );
    } else if (styleId === 'french-house' || styleId === 'deep-house' || styleId === 'tokyo-deep') {
      entries.push([VOLTA.CHORUS, 0.46], [VOLTA.OTA_DRIFT, 0.20], [VOLTA.WIDTH, isBass ? 0.10 : 0.84]);
    } else if (styleId === 'brazilian-bass' || styleId === 'sa-3step') {
      entries.push([VOLTA.LADDER_DRIVE, 0.44], [VOLTA.DIODE_CLIP, 0.32]);
    } else if (styleId === 'footwork-ghettotech' || styleId === 'apex-ritual') {
      // Huge cinematic horn braam saturation & bold club pressure!
      entries.push([VOLTA.LADDER_DRIVE, 0.52], [VOLTA.DIODE_CLIP, 0.34], [VOLTA.OTA_DRIFT, 0.20]);
    }
  }

  if (entries.length) {
    inst.setParams(entries);
  }
}
