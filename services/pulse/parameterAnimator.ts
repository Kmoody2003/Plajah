// Pulse 8.3 — Chora Unified Parameter Animator (powered by `services/melos/beats/modulators.ts`).
//
// Brings Bitwig/Chora-grade parameter animation to EVERY Pulse 8.3 instrument engine (all 16 WASM
// engines). Instead of static presets playing with frozen knobs, each seat receives deterministic,
// genre- and section-calibrated modulators (using Chora's 16 waves × 11 mathematical curve shapers)
// that animate wavetable morphing, wavefold, filter resonance, Small Stone phasers, Juno/Solina
// chorus, KLASMA talking vowels/comb/WT scan, VELA overtone spotlights, ELEKTRA auto-wah/tremolo,
// CLAVIS lid/brightness/B3 swell, GRAVIS pluck position, FULGUR pickup/drive, TONOS jawari/bridge,
// ARCO bow position/force, CORNU brassiness, and AULOS embouchure/dynamics — relative to the
// preset's own voiced values so presets evolve organically while keeping their exact identity.

import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import type { GrooveDoc } from '../melos/beats/grooveDoc';
import { modulatorValue, type Modulator } from '../melos/beats/modulators';
import { A as AURA_A } from '../melos/instruments/aura/params';
import { SC as BAJO_SC, T as BAJO_T, scorch as bajoScorch } from '../melos/instruments/bajo/params';
import { CL } from '../melos/instruments/clavis/params';
import { EL } from '../melos/instruments/elektra/params';
import { FG } from '../melos/instruments/fulgur/params';
import { GV } from '../melos/instruments/gravis/params';
import { KL } from '../melos/instruments/klasma/params';
import { LY } from '../melos/instruments/lyra/params';
import { F as ONDA_F, O as ONDA_O, P as ONDA_P, flt as ondaFlt, osc as ondaOsc } from '../melos/instruments/onda/params';
import { AR, AU, CN } from '../melos/instruments/orchestra/params';
import { TN } from '../melos/instruments/tonos/params';
import { M as VELA_M } from '../melos/instruments/vela/params';
import { VOLTA } from '../melos/instruments/volta/params';
import { fnv1a, type PulseSeatId } from './algorithms';
import type { PulseStyleId, SeatRecipe } from './styles';
import { sectionAt, type PulseTrack } from './trackGenerator';

export interface SeatAnimatorSpec {
  id: string;
  label: string;
  paramId: number;
  /** Signed excursion around the preset's own base parameter value (clamped cleanly to [lo..hi]). */
  depth: number;
  /** Bias added during high-energy builds & drops. */
  energyLift: number;
  lo: number;
  hi: number;
  wave: string;
  curve: string;
  curveAmt: number;
  syncBeats: number;
  phase: number;
  randomness: number;
  seed: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function mkSpec(
  seed: number,
  idx: number,
  label: string,
  paramId: number,
  opts: {
    depth: number;
    energyLift?: number;
    lo?: number;
    hi?: number;
    wave: string;
    curve?: string;
    curveAmt?: number;
    syncBeats: number;
    randomness?: number;
  },
): SeatAnimatorSpec {
  const h = fnv1a(`pulse:anim:${seed >>> 0}:${paramId}:${idx}`);
  return {
    id: `pa_${paramId}_${idx}`,
    label,
    paramId,
    depth: opts.depth,
    energyLift: opts.energyLift ?? 0,
    lo: opts.lo ?? 0.04,
    hi: opts.hi ?? 0.96,
    wave: opts.wave,
    curve: opts.curve ?? 'scurve',
    curveAmt: opts.curveAmt ?? 0.45,
    syncBeats: opts.syncBeats,
    phase: ((h & 0xff) / 256) * 0.75,
    randomness: opts.randomness ?? 0.14,
    seed: h >>> 0,
  };
}

/**
 * Deterministically build the multi-parameter animator rig for one seat on a Pulse track.
 * Every engine gets 2–4 bespoke, genre-calibrated modulators targeting its signature sonic levers.
 */
export function planSeatAnimators(
  styleId: PulseStyleId,
  seatId: PulseSeatId,
  recipe: SeatRecipe,
  seed: number,
): SeatAnimatorSpec[] {
  const s = (seed ^ fnv1a(`${styleId}:${seatId}:${recipe.engine}:${recipe.preset}`)) >>> 0;
  const heavy = /dubstep|riddim|neurofunk|hard-techno|peak-techno|acid|psytrance|glitch|footwork|ghettotech|apex-ritual|grime|hardstyle/.test(styleId);
  const groovy = /house|garage|funk|disco|amapiano|afro|latin|reggaeton|jersey|booty|brazilian|sa-3step/.test(styleId);
  const lush = /melodic|trance|vyra|future-bass|stutter|liquid|soul|trap-soul|organic|tokyo|anime|kpop/.test(styleId);
  const isPad = seatId === 'pad';
  const isBass = seatId === 'bass';
  const specs: SeatAnimatorSpec[] = [];

  switch (recipe.engine) {
    case 'onda': {
      // Wavetable scan + filter resonance/drive breathing + unison stereo swell
      specs.push(
        mkSpec(s, 0, 'ONDA Wavetable Morph', ondaOsc(0, ONDA_O.MORPH), {
          depth: isPad ? 0.24 : heavy ? 0.28 : 0.18,
          energyLift: 0.10,
          wave: isPad ? 'golden' : heavy ? 'lorenz' : 'sine',
          curve: 'scurve',
          syncBeats: isPad ? 32 : heavy ? 8 : 16,
          randomness: 0.18,
        }),
        mkSpec(s, 1, 'ONDA Filter Resonance', ondaFlt(0, ONDA_F.RES), {
          depth: heavy ? 0.18 : 0.12,
          energyLift: 0.08,
          lo: 0.08,
          hi: heavy ? 0.76 : 0.62,
          wave: heavy ? 'exp-up' : 'triangle',
          curve: 'power',
          syncBeats: heavy ? 16 : 24,
        }),
        mkSpec(s, 2, 'ONDA Filter Drive', ondaFlt(0, ONDA_F.DRIVE), {
          depth: 0.10,
          energyLift: heavy ? 0.14 : 0.08,
          lo: 0.04,
          hi: 0.68,
          wave: 'smooth',
          syncBeats: 16,
        }),
      );
      if (!isBass) {
        specs.push(
          mkSpec(s, 3, 'ONDA Unison Detune', ONDA_P.UNISON_DETUNE, {
            depth: 0.07,
            energyLift: 0.08,
            lo: 0.08,
            hi: 0.66,
            wave: 'sine',
            syncBeats: 32,
          }),
        );
      }
      break;
    }

    case 'aura': {
      // Analog resonance, 6-stage Small Stone phaser motion, Juno/Solina BBD ensemble & 15 IPS tape
      specs.push(
        mkSpec(s, 0, 'AURA Filter Resonance', ondaFlt(0, ONDA_F.RES), {
          depth: heavy ? 0.20 : 0.12,
          energyLift: 0.08,
          lo: 0.08,
          hi: heavy ? 0.76 : 0.60,
          wave: groovy ? 'sine' : 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'AURA Tape Warmth', AURA_A.TAPE_SAT, {
          depth: 0.10,
          energyLift: 0.12,
          lo: 0.08,
          hi: 0.62,
          wave: 'drunk',
          syncBeats: 24,
        }),
      );
      if (!isBass) {
        specs.push(
          mkSpec(s, 2, 'AURA Phaser Depth', AURA_A.PH_DEPTH, {
            depth: styleId === 'french-house' ? 0.26 : 0.16,
            energyLift: 0.08,
            lo: 0.10,
            hi: 0.85,
            wave: 'sine',
            syncBeats: styleId === 'french-house' ? 16 : 32,
          }),
          mkSpec(s, 3, 'AURA Ensemble Mix', AURA_A.ENS_MIX, {
            depth: 0.12,
            energyLift: 0.06,
            lo: 0.12,
            hi: 0.65,
            wave: 'golden',
            syncBeats: 32,
          }),
        );
      }
      break;
    }

    case 'bajo': {
      // Living Scorch grit, filter resonance, and subtle talkbox formant drift on club/bass drops
      specs.push(
        mkSpec(s, 0, 'BAJO Scorch Drive', bajoScorch(0, BAJO_SC.DRIVE), {
          depth: heavy ? 0.18 : 0.11,
          energyLift: heavy ? 0.16 : 0.10,
          lo: 0.05,
          hi: heavy ? 0.72 : 0.56,
          wave: heavy ? 'exp-up' : 'sine',
          curve: 'power',
          syncBeats: heavy ? 8 : 16,
        }),
        mkSpec(s, 1, 'BAJO Filter Resonance', ondaFlt(0, ONDA_F.RES), {
          depth: heavy ? 0.16 : 0.10,
          energyLift: 0.06,
          lo: 0.06,
          hi: heavy ? 0.70 : 0.52,
          wave: 'smooth',
          syncBeats: 16,
        }),
      );
      if (heavy) {
        specs.push(
          mkSpec(s, 2, 'BAJO Talkbox Vowel', BAJO_T.VOWEL, {
            depth: 0.20,
            energyLift: 0.08,
            lo: 0.10,
            hi: 0.88,
            wave: 'drunk',
            syncBeats: 8,
          }),
        );
      }
      break;
    }

    case 'volta': {
      // Dual-era BJT ladder drive + Buchla 259 West-Coast wavefold + Cytomic resonance + chorus
      specs.push(
        mkSpec(s, 0, 'VOLTA Buchla Wavefold', VOLTA.WAVEFOLD, {
          depth: heavy ? 0.26 : 0.16,
          energyLift: 0.14,
          lo: 0.02,
          hi: 0.84,
          wave: heavy ? 'lorenz' : 'sine',
          curve: 'scurve',
          syncBeats: heavy ? 8 : 16,
          randomness: 0.20,
        }),
        mkSpec(s, 1, 'VOLTA Ladder Resonance', VOLTA.LADDER_RES, {
          depth: heavy ? 0.20 : 0.12,
          energyLift: 0.08,
          lo: 0.08,
          hi: heavy ? 0.78 : 0.62,
          wave: 'triangle',
          syncBeats: 16,
        }),
        mkSpec(s, 2, 'VOLTA BJT Ladder Drive', VOLTA.LADDER_DRIVE, {
          depth: 0.12,
          energyLift: 0.14,
          lo: 0.08,
          hi: 0.76,
          wave: 'smooth',
          syncBeats: 16,
        }),
      );
      if (!isBass) {
        specs.push(
          mkSpec(s, 3, 'VOLTA MN3009 Chorus', VOLTA.CHORUS, {
            depth: 0.14,
            energyLift: 0.08,
            lo: 0.08,
            hi: 0.72,
            wave: 'golden',
            syncBeats: 32,
          }),
        );
      }
      break;
    }

    case 'klasma': {
      // KLASMA flagship glitch/bass engine: WT morph, fold, talking vowel, FM index, phaser & drive!
      specs.push(
        mkSpec(s, 0, 'KLASMA Wavetable Position', KL.WT_POS, {
          depth: 0.28,
          energyLift: 0.12,
          lo: 0.04,
          hi: 0.95,
          wave: heavy ? 'lorenz' : 'sine',
          curve: 'scurve',
          syncBeats: heavy ? 4 : 8,
          randomness: 0.22,
        }),
        mkSpec(s, 1, 'KLASMA Talking Vowel', KL.VOWEL, {
          depth: 0.24,
          energyLift: 0.10,
          lo: 0.05,
          hi: 0.92,
          wave: 'smooth',
          curve: 'sine',
          syncBeats: 8,
        }),
        mkSpec(s, 2, 'KLASMA Wavefold & FM', KL.FOLD, {
          depth: heavy ? 0.24 : 0.14,
          energyLift: 0.14,
          lo: 0.02,
          hi: 0.85,
          wave: heavy ? 'exp-up' : 'triangle',
          curve: 'power',
          syncBeats: heavy ? 8 : 16,
        }),
        mkSpec(s, 3, 'KLASMA Phaser Sweep', KL.PHASER, {
          depth: 0.18,
          energyLift: 0.08,
          lo: 0.0,
          hi: 0.75,
          wave: 'sine',
          syncBeats: 16,
        }),
      );
      break;
    }

    case 'vela': {
      // Modal resonator bank: living timbral morph, formant shift, overtone spotlight & anima!
      specs.push(
        mkSpec(s, 0, 'VELA Timbral Morph', VELA_M.MORPH, {
          depth: 0.22,
          energyLift: 0.08,
          lo: 0.12,
          hi: 0.88,
          wave: 'golden',
          syncBeats: 32,
        }),
        mkSpec(s, 1, 'VELA Overtone Spotlight', VELA_M.SPOTLIGHT_POS, {
          depth: 0.26,
          energyLift: 0.10,
          lo: 0.08,
          hi: 0.90,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 2, 'VELA Formant Shift', VELA_M.FORMANT_SHIFT, {
          depth: 0.14,
          energyLift: 0.06,
          lo: 0.18,
          hi: 0.82,
          wave: 'sine',
          syncBeats: 24,
        }),
      );
      break;
    }

    case 'clavis': {
      const isOrgan = /^b3-|vox-|farfisa-|cathedral-|bach-|principal-|cavaille-|gothic-|french-cornet/.test(recipe.preset);
      if (isOrgan) {
        specs.push(
          mkSpec(s, 0, 'CLAVIS Organ Swell', CL.SWELL, {
            depth: 0.16,
            energyLift: 0.18,
            lo: 0.35,
            hi: 0.96,
            wave: 'sine',
            syncBeats: 16,
          }),
          mkSpec(s, 1, 'CLAVIS Organ Drive', CL.DRIVE, {
            depth: 0.12,
            energyLift: 0.16,
            lo: 0.06,
            hi: 0.72,
            wave: 'smooth',
            syncBeats: 24,
          }),
        );
      } else {
        specs.push(
          mkSpec(s, 0, 'CLAVIS Lid & Brightness', CL.LID, {
            depth: 0.14,
            energyLift: 0.18,
            lo: 0.24,
            hi: 0.94,
            wave: 'sine',
            syncBeats: 32,
          }),
          mkSpec(s, 1, 'CLAVIS Sympathetic Bloom', CL.SYMPATHETIC, {
            depth: 0.14,
            energyLift: 0.06,
            lo: 0.18,
            hi: 0.84,
            wave: 'golden',
            syncBeats: 24,
          }),
        );
      }
      break;
    }

    case 'elektra': {
      const isClav = /clavinet/.test(recipe.preset);
      specs.push(
        mkSpec(s, 0, 'ELEKTRA Autopan Tremolo', EL.TREM_DEPTH, {
          depth: 0.16,
          energyLift: 0.08,
          lo: 0.10,
          hi: 0.78,
          wave: 'sine',
          syncBeats: 24,
        }),
        mkSpec(s, 1, 'ELEKTRA Tine Bark & Drive', EL.DRIVE, {
          depth: 0.10,
          energyLift: 0.16,
          lo: 0.06,
          hi: 0.62,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 2, isClav ? 'ELEKTRA Mu-Tron Auto-Wah' : 'ELEKTRA Phaser Depth', isClav ? EL.WAH : EL.PHASER, {
          depth: isClav ? 0.30 : 0.18,
          energyLift: 0.10,
          lo: 0.04,
          hi: isClav ? 0.88 : 0.68,
          wave: isClav ? 'bounce' : 'sine',
          syncBeats: isClav ? 8 : 24,
        }),
      );
      break;
    }

    case 'gravis': {
      // Physical electric bass: player's right hand moves from warm neck in verses to bridge bite in drops!
      specs.push(
        mkSpec(s, 0, 'GRAVIS Pluck Position', GV.PLUCK_POS, {
          depth: 0.16,
          energyLift: -0.10, // closer to bridge = punchier attack on drops
          lo: 0.18,
          hi: 0.78,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'GRAVIS Tone & Amp Grit', GV.TONE, {
          depth: 0.12,
          energyLift: 0.12,
          lo: 0.26,
          hi: 0.90,
          wave: 'sine',
          syncBeats: 24,
        }),
        mkSpec(s, 2, 'GRAVIS Preamp Drive', GV.DRIVE, {
          depth: 0.08,
          energyLift: 0.14,
          lo: 0.02,
          hi: 0.56,
          wave: 'drunk',
          syncBeats: 16,
        }),
      );
      break;
    }

    case 'fulgur': {
      // Physical electric guitar + tube amps: pick position, tone knob, tube breakup & vibrato
      specs.push(
        mkSpec(s, 0, 'FULGUR Pick Position', FG.PICK_POS, {
          depth: 0.14,
          energyLift: -0.08,
          lo: 0.14,
          hi: 0.72,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'FULGUR Amp Gain Bloom', FG.GAIN, {
          depth: 0.10,
          energyLift: 0.14,
          lo: 0.12,
          hi: 0.88,
          wave: 'sine',
          syncBeats: 24,
        }),
        mkSpec(s, 2, 'FULGUR Guitar Tone', FG.TONE, {
          depth: 0.12,
          energyLift: 0.10,
          lo: 0.34,
          hi: 0.96,
          wave: 'drunk',
          syncBeats: 16,
        }),
      );
      break;
    }

    case 'tonos': {
      // 52 physically modeled world strings: bridge position, pluck/bow force, jawari buzz & sympathetic bloom
      specs.push(
        mkSpec(s, 0, 'TONOS Pluck / Bow Position', TN.POSITION, {
          depth: 0.16,
          energyLift: -0.08,
          lo: 0.18,
          hi: 0.76,
          wave: 'golden',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'TONOS Expression Force', TN.FORCE, {
          depth: 0.14,
          energyLift: 0.14,
          lo: 0.28,
          hi: 0.86,
          wave: 'sine',
          syncBeats: 16,
        }),
        mkSpec(s, 2, 'TONOS Sympathetic Shimmer', TN.SYMP, {
          depth: 0.14,
          energyLift: 0.08,
          lo: 0.12,
          hi: 0.82,
          wave: 'smooth',
          syncBeats: 24,
        }),
      );
      break;
    }

    case 'arco': {
      // Orchestral strings: bow position (sul tasto -> ponticello), bow force & expressive vibrato swell
      specs.push(
        mkSpec(s, 0, 'ARCO Bow Position', AR.BOW_POS, {
          depth: 0.16,
          energyLift: -0.10,
          lo: 0.22,
          hi: 0.78,
          wave: 'sine',
          syncBeats: 24,
        }),
        mkSpec(s, 1, 'ARCO Bow Force', AR.BOW_FORCE, {
          depth: 0.14,
          energyLift: 0.16,
          lo: 0.26,
          hi: 0.84,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 2, 'ARCO Vibrato Bloom', AR.VIB_DEPTH, {
          depth: 0.14,
          energyLift: 0.08,
          lo: 0.12,
          hi: 0.78,
          wave: 'golden',
          syncBeats: 32,
        }),
      );
      break;
    }

    case 'cornu': {
      // Orchestral brass: cuivré brassiness flare, bell brightness & lip expression
      specs.push(
        mkSpec(s, 0, 'CORNU Brassiness Flare', CN.BRASSINESS, {
          depth: 0.18,
          energyLift: 0.18,
          lo: 0.16,
          hi: 0.88,
          wave: 'exp-up',
          curve: 'scurve',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'CORNU Bell Projection', CN.BELL, {
          depth: 0.12,
          energyLift: 0.12,
          lo: 0.24,
          hi: 0.86,
          wave: 'sine',
          syncBeats: 24,
        }),
      );
      break;
    }

    case 'aulos': {
      // Orchestral woodwinds & physical saxophones: living embouchure & reed dynamics
      specs.push(
        mkSpec(s, 0, 'AULOS Embouchure Shape', AU.EMBOUCHURE, {
          depth: 0.12,
          energyLift: 0.08,
          lo: 0.28,
          hi: 0.78,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 1, 'AULOS Reed Vibrato', AU.VIB_DEPTH, {
          depth: 0.14,
          energyLift: 0.08,
          lo: 0.16,
          hi: 0.76,
          wave: 'golden',
          syncBeats: 24,
        }),
      );
      break;
    }

    case 'lyra': {
      const isSax = /sax|tenor|alto|bari|soprano/.test(`${recipe.preset} ${recipe.credit}`.toLowerCase());
      specs.push(
        mkSpec(s, 0, isSax ? 'LYRA Sax Mouthpiece Warmth' : 'LYRA Tone Brightness', LY.BRIGHTNESS, {
          depth: isSax ? 0.09 : 0.12,
          energyLift: isSax ? 0.08 : 0.10,
          lo: isSax ? 0.34 : 0.26,
          hi: isSax ? 0.64 : 0.86,
          wave: 'smooth',
          syncBeats: 16,
        }),
        mkSpec(s, 1, isSax ? 'LYRA Sax Embouchure' : 'LYRA Excite Position', LY.EXCITE_POS, {
          depth: isSax ? 0.08 : 0.12,
          energyLift: 0.04,
          lo: 0.24,
          hi: 0.68,
          wave: 'drunk',
          syncBeats: 24,
        }),
      );
      if (isSax) {
        // Subtle throat-growl bloom only when energy peaks in choruses/drops
        specs.push(
          mkSpec(s, 2, 'LYRA Sax Throat Edge', LY.DRIVE, {
            depth: 0.07,
            energyLift: 0.10,
            lo: 0.06,
            hi: 0.38,
            wave: 'exp-up',
            curve: 'power',
            syncBeats: 16,
          }),
        );
      }
      break;
    }

    default:
      break;
  }

  // Slight genre energy modulation boost for lush melodic/trance/future-bass builds
  if (lush && specs.length) {
    specs[0] = { ...specs[0], energyLift: Math.min(0.24, specs[0].energyLift + 0.04) };
  }
  return specs;
}

/** Convert a `SeatAnimatorSpec` into a standard Chora Studio `Modulator` around `baseValue`. */
export function toChoraModulator(spec: SeatAnimatorSpec, trackId: string, baseValue: number): Modulator {
  const min = clamp(baseValue - spec.depth, spec.lo, spec.hi);
  const max = clamp(baseValue + spec.depth + spec.energyLift, spec.lo, spec.hi);
  return {
    id: `${spec.id}_${trackId}`,
    on: true,
    label: spec.label,
    target: { kind: 'param', trackId, id: spec.paramId },
    min: Math.min(min, max),
    max: Math.max(min, max),
    wave: spec.wave,
    syncBeats: spec.syncBeats,
    rateHz: 0.5,
    phase: spec.phase,
    probability: 1,
    rest: 0.5,
    randomness: spec.randomness,
    curve: spec.curve,
    curveAmt: spec.curveAmt,
    seed: spec.seed,
  };
}

/**
 * Evaluate and schedule frame-stamped `inst.paramsAt` parameter animations across `[b0, b1)`
 * using Chora's real `modulatorValue` waves & curves. Returns how many parameters were animated.
 */
export function scheduleParameterAnimators(opts: {
  inst: Instrument;
  track: PulseTrack;
  seatId: PulseSeatId;
  recipe: SeatRecipe;
  b0: number;
  b1: number;
  frameAt: (beat: number) => number;
}): number {
  const { inst, track, seatId, recipe, b0, b1, frameAt } = opts;

  // Chora Modular ensembles animate their 4 macro knobs directly on the phrase energy arc!
  if (recipe.engine === 'modular') {
    const mid = (b0 + b1) * 0.5;
    const { energy } = sectionAt(track, mid);
    const wave0 = 0.5 + 0.5 * Math.sin((mid / 16) * Math.PI * 2);
    const wave1 = 0.5 + 0.5 * Math.cos((mid / 24) * Math.PI * 2);
    inst.setMacro(0, clamp(0.32 + energy * 0.44 + (wave0 - 0.5) * 0.18, 0.08, 0.94));
    inst.setMacro(1, clamp(0.28 + energy * 0.34 + (wave1 - 0.5) * 0.20, 0.08, 0.90));
    inst.setMacro(2, clamp(0.35 + (wave0 - 0.5) * 0.24, 0.10, 0.88));
    inst.setMacro(3, clamp(0.40 + (1 - energy) * 0.26, 0.12, 0.86));
    return 4;
  }

  const specs = planSeatAnimators(track.style.id, seatId, recipe, track.seed);
  if (!specs.length) return 0;

  const spb = 60 / track.bpm;
  const resolved = specs.map((spec) => {
    const base = inst.paramValue(spec.paramId);
    const safeBase = base !== undefined && Number.isFinite(base) ? base : clamp((spec.lo + spec.hi) * 0.5, spec.lo, spec.hi);
    const mod = toChoraModulator(spec, seatId, safeBase);
    return { spec, base: safeBase, mod };
  });

  // Clean beat-locked automation cadence (0.5 beat on builds/bass/lead = <=33 ticks, 1.0 beat on
  // polyphonic pad/harmony/keys beds = <=17 ticks) keeps `paramQ` compact with zero render stall.
  const midSection = sectionAt(track, (b0 + b1) * 0.5).span.section;
  const step = midSection === 'build' || seatId === 'bass' || seatId === 'lead' || seatId === 'unique' ? 0.5 : 1.0;
  const lastVals = new Array<number>(resolved.length).fill(Number.NaN);

  for (let b = b0; b < b1 + 1e-6; b += step) {
    const sec = b * spb;
    const { energy, span } = sectionAt(track, b);
    const liftScale = span.section === 'drop' ? 1.0 : span.section === 'build' ? 0.5 + 0.5 * energy : 0.25 * energy;
    const entries: Array<[number, number]> = [];

    for (let i = 0; i < resolved.length; i++) {
      const { spec, base, mod } = resolved[i];
      // Evaluate Chora's real modulator wave/curve in [0..1] via a 0..1 normalized view around base.
      const raw = modulatorValue(mod, b, sec);
      // Scale lift smoothly by section energy so breakdowns stay intimate & drops blossom open!
      const target = clamp(
        base + (raw - base) * (0.65 + 0.35 * energy) + spec.energyLift * (liftScale - 0.5) * 0.7,
        spec.lo,
        spec.hi,
      );
      if (!Number.isFinite(lastVals[i]) || Math.abs(target - lastVals[i]) >= 0.004) {
        lastVals[i] = target;
        entries.push([spec.paramId, target]);
      }
    }

    if (entries.length) {
      inst.paramsAt(Math.max(0, frameAt(b)), entries);
    }
  }

  return resolved.length;
}

/**
 * Attach real Chora Studio `Modulator[]` entries onto an exported `GrooveDoc` so saving/remixing
 * any Pulse 8.3 track opens in Chora Studio with all its live parameter animators already wired!
 */
export function buildPulseGrooveModulators(track: PulseTrack, doc: GrooveDoc): Modulator[] {
  const out: Modulator[] = [];
  const seatIds: PulseSeatId[] = ['bass', 'harmony', 'lead', 'pad', 'keys', 'unique', 'guest'];
  for (const seatId of seatIds) {
    const recipe = track.seats[seatId];
    if (!recipe || recipe.level <= 0) continue;
    const tr = doc.arrangement.find(
      (t) => t.kind === 'instrument' && t.instrument?.type === recipe.engine && (!t.padOwned || seatId === 'bass'),
    );
    if (!tr) continue;
    const specs = planSeatAnimators(track.style.id, seatId, recipe, track.seed);
    for (const spec of specs) {
      const patchParams = (tr.instrument?.patch as { params?: Record<string, number> } | undefined)?.params;
      const base = patchParams?.[String(spec.paramId)];
      const safeBase = typeof base === 'number' && Number.isFinite(base) ? base : (spec.lo + spec.hi) * 0.5;
      out.push(toChoraModulator(spec, tr.id, safeBase));
    }
  }
  return out;
}
