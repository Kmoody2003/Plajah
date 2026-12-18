/**
 * services/sfx/proceduralSfxEngine.ts — High-realism physical & acoustic procedural SFX synthesizer.
 *
 * 14 specialized stereo 48 kHz engines built on modal physics, formant vocal-tract modeling,
 * Minnaert bubble chirps, Poisson stochastic micro-events, Doppler swept filters, and nonlinear
 * impact transients:
 *   1. impact_punch      — Punches, slaps, bone crunches, body slams, blunt hits, armor bashes
 *   2. explosion_debris  — Shockwaves, explosions, cannons, collapsing rubble, distant blasts
 *   3. room_tone         — Natural interiors, studio booths, HVAC, subways, cathedrals, cabins
 *   4. crowd_walla       — Multi-voice formant-tract crowd chatter, cafés, stadiums, applause
 *   5. rain_weather      — Rain across surfaces (pavement/tin/leaves/window) + rolling thunder
 *   6. wind_air          — Gusting wind, mountain gales, Karman whistles, blizzards
 *   7. water_liquid      — Ocean surf, babbling brooks, Minnaert bubbles, splashes, underwater
 *   8. fire_crackle      — Campfire, fireplace hearth, torch whoosh, ember crackle pops
 *   9. footstep_foley    — Gravel, wood, concrete, wet puddle, snow, grass, metal, cloth, glass
 *  10. whoosh_passby     — Dynamic Doppler air sweeps, sword swings, vehicle fly-bys
 *  11. mechanical_door   — Bulkheads, wooden/metal doors, creaks, gun actions, servos, clocks
 *  12. creature_nature   — Crickets, birds, owls, monster formant growls, wing flutters
 *  13. scifi_energy      — Plasma bolts, starship hums, forcefields, portals, cyber glitches
 *  14. cinema_ui         — Trailer braams, sub drops, tension risers, crisp mechanical UI
 *
 * Pure TypeScript — deterministic per seed, 100% offline, zero external dependencies.
 */

import {
  Biquad,
  BrownNoise,
  ModalResonator,
  PinkNoise,
  TWO_PI,
  applyStereoReverb,
  clamp,
  makeSeamlessLoop,
  seededRng,
  softClip,
} from './dspCore';
import type { ProceduralRecipe } from './types';

export interface ProceduralRenderParams {
  durationSec: number;
  sampleRate: number;
  seed: number;
  /** XY performance pad coordinates (0..1) morphing physical parameters in real time. */
  xyX?: number;
  xyY?: number;
}

export interface StereoBuffer {
  L: Float32Array;
  R: Float32Array;
  sampleRate: number;
}

/** Synthesize a single procedural SFX layer into stereo Float32 arrays. */
export function renderProceduralLayer(
  recipe: ProceduralRecipe,
  params: ProceduralRenderParams,
): StereoBuffer {
  const sr = Math.max(8000, Math.min(96000, Math.round(params.sampleRate || 48000)));
  const dur = clamp(params.durationSec || 1.2, 0.05, 60);
  const frames = Math.max(128, Math.round(dur * sr));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const rng = seededRng(params.seed);

  // Map XY performance coordinates smoothly onto material/size (X) and energy/intensity (Y)
  const xyX = clamp(params.xyX ?? 0.5, 0, 1);
  const xyY = clamp(params.xyY ?? 0.5, 0, 1);
  const sizeScale = Math.pow(2, (0.5 - xyX) * 0.9); // X left = larger/deeper, X right = smaller/tighter
  const energy = 0.55 + xyY * 0.9; // Y bottom = gentle, Y top = intense

  const baseFreq = clamp(recipe.baseFreqHz * sizeScale, 18, 12000);
  const bright = clamp(recipe.brightness * (0.75 + xyX * 0.5), 0.02, 1);
  const hard = clamp(recipe.hardness * (0.65 + xyY * 0.7), 0.02, 1);
  const weight = clamp(recipe.weight * (0.75 + (1 - xyX) * 0.5), 0.02, 1);
  const density = clamp(recipe.density * (0.5 + xyY * 0.9), 0.05, 1);
  const dist = clamp(recipe.distance, 0, 1);
  const chaos = clamp(recipe.chaos, 0, 1);
  const width = clamp(recipe.width, 0, 1);
  const variant = (recipe.variant || '').toLowerCase();

  switch (recipe.engine) {
    case 'impact_punch':
      synthImpactPunch(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'explosion_debris':
      synthExplosion(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'room_tone':
      synthRoomTone(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'crowd_walla':
      synthCrowdWalla(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'rain_weather':
      synthRainWeather(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'wind_air':
      synthWindAir(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'water_liquid':
      synthWaterLiquid(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'fire_crackle':
      synthFireCrackle(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'footstep_foley':
      synthFootstepFoley(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'whoosh_passby':
      synthWhooshPassby(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'mechanical_door':
      synthMechanicalDoor(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'creature_nature':
      synthCreatureNature(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'scifi_energy':
      synthScifiEnergy(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
    case 'cinema_ui':
    default:
      synthCinemaUi(L, R, sr, dur, rng, { baseFreq, bright, hard, weight, density, dist, chaos, width, energy, variant });
      break;
  }

  // Distance air absorption (high frequencies attenuate with distance)
  if (dist > 0.15) {
    const airL = new Biquad();
    const airR = new Biquad();
    const cutHz = 18000 * Math.pow(0.12, dist);
    airL.set('lp', cutHz, 0.707, sr);
    airR.set('lp', cutHz, 0.707, sr);
    for (let i = 0; i < frames; i++) {
      L[i] = airL.process(L[i]);
      R[i] = airR.process(R[i]);
    }
    applyStereoReverb(L, R, sr, dist * 0.55, 0.25 + dist * 0.6);
  }

  // Seamless circular crossfade for loopable beds (room tones, ambiences, crowds, weather)
  if (recipe.seamlessLoop && dur >= 0.8) {
    makeSeamlessLoop(L, R, sr, Math.min(0.65, dur * 0.18));
  }

  // Safety de-click micro-fades on one-shots
  if (!recipe.seamlessLoop) {
    const fadeIn = Math.min(32, Math.floor(frames * 0.02));
    const fadeOut = Math.min(256, Math.floor(frames * 0.08));
    for (let i = 0; i < fadeIn; i++) {
      const g = i / Math.max(1, fadeIn);
      L[i] *= g;
      R[i] *= g;
    }
    for (let i = 0; i < fadeOut; i++) {
      const g = 1 - i / Math.max(1, fadeOut);
      L[frames - 1 - i] *= g;
      R[frames - 1 - i] *= g;
    }
  }

  return { L, R, sampleRate: sr };
}

interface EngineCtx {
  baseFreq: number;
  bright: number;
  hard: number;
  weight: number;
  density: number;
  dist: number;
  chaos: number;
  width: number;
  energy: number;
  variant: string;
}

// ── 1. IMPACT / PUNCH / FIGHT / HIT ─────────────────────────────────────────
function synthImpactPunch(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isWet = c.variant.includes('wet') || c.variant.includes('bone') || c.variant.includes('crunch');
  const isMetal = c.variant.includes('metal') || c.variant.includes('armor') || c.variant.includes('shield');
  const isSlap = c.variant.includes('slap') || c.variant.includes('whip');
  const isWood = c.variant.includes('wood') || c.variant.includes('bat');

  // Physical modal bank tuned to material
  const ratios = isMetal
    ? [1.0, 1.58, 2.27, 2.91, 3.84, 5.12]
    : isWood
    ? [1.0, 1.94, 2.86, 4.18, 5.6, 7.2]
    : [1.0, 1.38, 2.09, 2.82, 3.65, 4.9]; // viscoelastic flesh/bone/leather
  const baseDecay = isMetal ? 0.36 : isWood ? 0.12 : 0.075;
  const modes = ratios.map((r, idx) =>
    new ModalResonator(
      clamp(c.baseFreq * (isMetal ? 2.4 : isWood ? 2.1 : 1.45) * r * (1 + (rng() - 0.5) * 0.06 * c.chaos), 50, 9500),
      baseDecay / (1 + idx * 0.45) * (0.7 + (1 - c.hard) * 0.6),
      1 / (1 + idx * 0.55),
      sr,
    ),
  );

  // Bone/debris crack micro-bursts for wet/bone crunches
  const crackEvents: { frame: number; freq: number; amp: number; pan: number }[] = [];
  const crackCount = isWet ? Math.round(7 + c.density * 14) : isSlap ? 3 : Math.round(2 + c.chaos * 4);
  for (let k = 0; k < crackCount; k++) {
    const tEv = (isWet ? 0.004 : 0.001) + Math.pow(rng(), 1.8) * (isWet ? 0.085 : 0.03);
    crackEvents.push({
      frame: Math.min(n - 1, Math.floor(tEv * sr)),
      freq: 900 + rng() * 3800 * (0.5 + c.bright),
      amp: (0.25 + rng() * 0.65) * (isWet ? 0.95 : 0.45),
      pan: (rng() * 2 - 1) * c.width * 0.6,
    });
  }

  const slapBp = new Biquad();
  slapBp.set('bp', isSlap ? 2400 : 1200 + c.bright * 1800, 1.1, sr);
  const bodyLp = new Biquad();
  bodyLp.set('lp', 220 + c.bright * 680, 0.9, sr);
  const pink = new PinkNoise();

  let subPhase = 0;
  let midPhase = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    // 1) Pre-impact air rush (3–8ms leather/fist displacement)
    const whooshEnv = t < 0.012 ? Math.sin((t / 0.012) * Math.PI) * 0.22 : 0;
    const w0 = rng() * 2 - 1;
    const w1 = rng() * 2 - 1;
    const pN = pink.next(w0);

    // 2) Skin/glove/contact slap transient (ultra-fast nonlinear attack)
    const slapDecay = isSlap ? 58 : 42 + c.hard * 55;
    const slapEnv = Math.exp(-t * slapDecay);
    const slap = slapBp.process(w0) * slapEnv * (isSlap ? 1.15 : 0.65 + c.hard * 0.55);

    // 3) Pitch-dropping visceral chest/sub body thump
    const subFreq = clamp(c.baseFreq * 0.48 + c.baseFreq * 1.95 * Math.exp(-t * (26 + c.hard * 20)), 28, 320);
    subPhase += TWO_PI * subFreq * dt;
    const subEnv = Math.exp(-t * (7.5 + (1 - c.weight) * 14));
    const sub = Math.sin(subPhase) * subEnv * (0.55 + c.weight * 0.85) * (isSlap ? 0.35 : 1);

    // 4) Modal material excitation
    const exc = (t < 0.004 ? 1.0 - t / 0.004 : 0) * (0.7 + w0 * 0.3) + slap * 0.45;
    let modalSum = 0;
    for (let m = 0; m < modes.length; m++) modalSum += modes[m].process(exc);
    modalSum *= isMetal ? 0.72 : isWood ? 0.62 : 0.44;

    // 5) Low meaty leather/body noise thump
    const meatEnv = Math.exp(-t * (16 + (1 - c.weight) * 18));
    const meat = bodyLp.process(pN) * meatEnv * 0.9 * (0.4 + c.weight * 0.7);

    // 6) Secondary chest harmonic
    midPhase += TWO_PI * (subFreq * 2.02) * dt;
    const midHarm = Math.sin(midPhase) * Math.exp(-t * 28) * 0.25 * c.weight;

    const core = softClip((sub + meat + slap + modalSum + midHarm + pN * whooshEnv) * c.energy, 1.35 + c.hard * 0.9);
    const sideNoise = (w1 - w0) * 0.08 * c.width * Math.exp(-t * 32);
    L[i] = core + sideNoise;
    R[i] = core - sideNoise;
  }

  // Overlay crisp bone-crunch / impact crack micro-transients
  for (const ev of crackEvents) {
    const crackLen = Math.min(n - ev.frame, Math.floor(0.022 * sr));
    const bp = new Biquad();
    bp.set('bp', ev.freq, 2.8, sr);
    const gl = Math.cos((ev.pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((ev.pan + 1) * Math.PI * 0.25);
    for (let j = 0; j < crackLen; j++) {
      const tj = j * dt;
      const s = bp.process(rng() * 2 - 1) * Math.exp(-tj * 165) * ev.amp * c.energy;
      L[ev.frame + j] += s * gl;
      R[ev.frame + j] += s * gr;
    }
  }
}

// ── 2. EXPLOSION / SHOCKWAVE / DEBRIS ───────────────────────────────────────
function synthExplosion(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const brownL = new BrownNoise();
  const brownR = new BrownNoise();
  const roarLpL = new Biquad();
  const roarLpR = new Biquad();
  const crackHp = new Biquad();
  crackHp.set('hp', 650, 0.7, sr);

  let subPhase = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const u = t / dur;
    // Dynamic closing low-pass filter (shockwave brightens then darkens into deep rumble)
    if (i % 64 === 0) {
      const cut = clamp((3800 * c.bright + 900) * Math.exp(-t * (1.8 + (1 - c.weight))) + 110, 90, 9500);
      roarLpL.set('lp', cut, 0.85, sr);
      roarLpR.set('lp', cut * 0.96, 0.85, sr);
    }

    const wL = rng() * 2 - 1;
    const wR = rng() * 2 - 1;
    // Shockwave N-wave blast front
    const crack = crackHp.process(wL) * Math.exp(-t * (28 + c.hard * 20)) * (0.85 + c.hard * 0.5);
    // Subsonic blast drop
    const subHz = 24 + 92 * Math.exp(-t * 6.5);
    subPhase += TWO_PI * subHz * dt;
    const sub = Math.sin(subPhase) * Math.exp(-t * (1.5 + (1 - c.weight) * 2.2)) * (0.75 + c.weight * 0.6);
    // Fireball turbulent roar
    const roarEnv = Math.min(1, t / 0.015) * Math.exp(-t * (0.9 + (1 - c.weight) * 1.4)) * (1 - u * 0.25);
    const roarL = (roarLpL.process(pinkL.next(wL)) * 0.75 + brownL.next(wL) * 0.45) * roarEnv;
    const roarR = (roarLpR.process(pinkR.next(wR)) * 0.75 + brownR.next(wR) * 0.45) * roarEnv;

    L[i] = softClip((sub + crack + roarL) * c.energy, 1.5);
    R[i] = softClip((sub + crack + roarR) * c.energy, 1.5);
  }

  // Scattered debris rain (stones, glass, rubble)
  const debrisCount = Math.round(14 + c.density * 42);
  for (let d = 0; d < debrisCount; d++) {
    const startSec = 0.06 + Math.pow(rng(), 1.35) * Math.max(0.2, dur * 0.78);
    const startF = Math.min(n - 1, Math.floor(startSec * sr));
    const len = Math.min(n - startF, Math.floor((0.025 + rng() * 0.07) * sr));
    const freq = 300 + rng() * 4200 * (0.4 + c.bright);
    const bp = new Biquad();
    bp.set('bp', freq, 3.0, sr);
    const pan = (rng() * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);
    const amp = (0.1 + rng() * 0.35) * Math.exp(-startSec * 0.6) * c.energy;
    for (let j = 0; j < len; j++) {
      const s = bp.process(rng() * 2 - 1) * Math.exp(-(j * dt) * 65) * amp;
      L[startF + j] += s * gl;
      R[startF + j] += s * gr;
    }
  }
}

// ── 3. ROOM TONES & INTERIORS ───────────────────────────────────────────────
function synthRoomTone(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const brownL = new BrownNoise();
  const brownR = new BrownNoise();
  const lpL = new Biquad();
  const lpR = new Biquad();
  const hpL = new Biquad();
  const hpR = new Biquad();

  const isSubway = c.variant.includes('subway') || c.variant.includes('tunnel');
  const isFluorescent = c.variant.includes('fluorescent') || c.variant.includes('office') || c.variant.includes('server');
  const isCathedral = c.variant.includes('cathedral') || c.variant.includes('hall');
  const isAircraft = c.variant.includes('aircraft') || c.variant.includes('cabin');

  lpL.set('lp', clamp(450 + c.bright * 5200, 180, 9000), 0.7, sr);
  lpR.set('lp', clamp(470 + c.bright * 5200, 180, 9000), 0.7, sr);
  hpL.set('hp', isCathedral ? 35 : 42, 0.7, sr);
  hpR.set('hp', isCathedral ? 35 : 42, 0.7, sr);

  // Subtle architectural room standing-wave modes
  const roomModesL = [1.0, 1.49, 2.13, 3.07].map((r, k) =>
    new ModalResonator(clamp(c.baseFreq * r, 45, 2400), 0.14 + (isCathedral ? 0.45 : 0.12), 0.16 / (1 + k * 0.4), sr),
  );
  const roomModesR = [1.02, 1.52, 2.09, 3.14].map((r, k) =>
    new ModalResonator(clamp(c.baseFreq * r, 45, 2400), 0.14 + (isCathedral ? 0.45 : 0.12), 0.16 / (1 + k * 0.4), sr),
  );

  const humHz = isAircraft ? 92 : 60;
  const humLevel = isFluorescent ? 0.11 : isAircraft ? 0.18 : isSubway ? 0.08 : 0.015;
  const driftRate = 0.25 + c.chaos * 0.75;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const wL = rng() * 2 - 1;
    const wR = rng() * 2 - 1;
    const shared = rng() * 2 - 1;
    // Decorrelate stereo according to `width`
    const srcL = shared * (1 - c.width * 0.65) + wL * (c.width * 0.65);
    const srcR = shared * (1 - c.width * 0.65) + wR * (c.width * 0.65);

    // Gentle HVAC / air-current breathing
    const breath = 0.88 + 0.12 * Math.sin(TWO_PI * driftRate * t) * (0.4 + c.chaos * 0.6);
    const airL = hpL.process(lpL.process(pinkL.next(srcL) * 0.65 + brownL.next(srcL) * (0.35 + c.weight * 0.55))) * breath;
    const airR = hpR.process(lpR.process(pinkR.next(srcR) * 0.65 + brownR.next(srcR) * (0.35 + c.weight * 0.55))) * breath;

    let mL = 0;
    let mR = 0;
    for (let k = 0; k < roomModesL.length; k++) {
      mL += roomModesL[k].process(srcL * 0.12);
      mR += roomModesR[k].process(srcR * 0.12);
    }

    // Subtle electrical / mechanical drone
    const hum =
      humLevel *
      (Math.sin(TWO_PI * humHz * t) * 0.6 +
        Math.sin(TWO_PI * humHz * 2 * t) * 0.28 +
        Math.sin(TWO_PI * humHz * 3 * t) * 0.12);

    L[i] = (airL + mL * 0.35 + hum) * 0.55 * c.energy;
    R[i] = (airR + mR * 0.35 + hum) * 0.55 * c.energy;
  }
}

// ── 4. CROWDS & WALLA (Multi-Voice Formant Vocal-Tract Synthesis) ───────────
const VOWEL_FORMANTS: [number, number, number][] = [
  [730, 1090, 2440], // /a/
  [530, 1840, 2480], // /e/
  [270, 2290, 3010], // /i/
  [570, 840, 2410],  // /o/
  [300, 870, 2240],  // /u/
  [500, 1450, 2450], // schwa
];

function synthCrowdWalla(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isStadium = c.variant.includes('stadium') || c.variant.includes('roar') || c.variant.includes('cheer');
  const isApplause = c.variant.includes('applause') || c.variant.includes('clap');
  const isCafe = c.variant.includes('cafe') || c.variant.includes('restaurant');

  const voiceCount = Math.round(8 + c.density * (isStadium ? 24 : 16));
  const voices = Array.from({ length: voiceCount }, (_, idx) => {
    const pitchScale = 0.72 + rng() * 0.78; // bass to soprano vocal tracts
    const f0 = (95 + rng() * 145) * (isStadium ? 1.15 : 1.0);
    const syllRate = 2.6 + rng() * 4.2; // 2.6–6.8 Hz speech cadence
    const phraseRate = 0.28 + rng() * 0.65;
    const pan = ((idx / Math.max(1, voiceCount - 1)) * 2 - 1) * c.width;
    const vIdx = Math.floor(rng() * VOWEL_FORMANTS.length);
    const f1 = new Biquad();
    const f2 = new Biquad();
    const f3 = new Biquad();
    const vf = VOWEL_FORMANTS[vIdx];
    f1.set('bp', vf[0] * pitchScale, 5.5, sr);
    f2.set('bp', vf[1] * pitchScale, 7.0, sr);
    f3.set('bp', vf[2] * pitchScale, 8.5, sr);
    return {
      f0,
      phase: rng() * TWO_PI,
      pitchScale,
      syllRate,
      syllPhase: rng() * TWO_PI,
      phraseRate,
      phrasePhase: rng() * TWO_PI,
      gl: Math.cos((pan + 1) * Math.PI * 0.25),
      gr: Math.sin((pan + 1) * Math.PI * 0.25),
      f1,
      f2,
      f3,
      vowelTimer: Math.floor(rng() * sr * 0.25),
      amp: 0.45 + rng() * 0.55,
    };
  });

  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const bedBpL = new Biquad();
  const bedBpR = new Biquad();
  bedBpL.set('bp', isStadium ? 680 : 950, 0.75, sr);
  bedBpR.set('bp', isStadium ? 720 : 920, 0.75, sr);
  const invNorm = 1.65 / Math.sqrt(voiceCount);

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    let sumL = 0;
    let sumR = 0;

    for (let v = 0; v < voices.length; v++) {
      const vc = voices[v];
      vc.vowelTimer--;
      if (vc.vowelTimer <= 0) {
        vc.vowelTimer = Math.floor((0.11 + rng() * 0.22) * sr);
        const vf = VOWEL_FORMANTS[Math.floor(rng() * VOWEL_FORMANTS.length)];
        vc.f1.set('bp', clamp(vf[0] * vc.pitchScale, 180, 4200), 5.2, sr);
        vc.f2.set('bp', clamp(vf[1] * vc.pitchScale, 450, 5200), 6.8, sr);
        vc.f3.set('bp', clamp(vf[2] * vc.pitchScale, 1200, 6500), 8.2, sr);
      }

      const phraseGate = Math.max(0, Math.sin(TWO_PI * vc.phraseRate * t + vc.phrasePhase) + (isStadium ? 0.65 : 0.25));
      const syll = 0.5 + 0.5 * Math.sin(TWO_PI * vc.syllRate * t + vc.syllPhase);
      const env = phraseGate * (0.2 + 0.8 * syll * syll) * vc.amp;

      // Glottal buzz (saw-like rich harmonics + aspiration breath)
      const vib = 1 + 0.04 * Math.sin(TWO_PI * 5.2 * t + vc.syllPhase);
      vc.phase += (TWO_PI * vc.f0 * vib) * dt;
      if (vc.phase > TWO_PI) vc.phase -= TWO_PI;
      const glottal = (vc.phase / Math.PI - 1) * 0.65 + (rng() * 2 - 1) * 0.35;
      const shaped = (vc.f1.process(glottal) * 1.1 + vc.f2.process(glottal) * 0.85 + vc.f3.process(glottal) * 0.45) * env;
      sumL += shaped * vc.gl;
      sumR += shaped * vc.gr;
    }

    // Background diffuse crowd murmur wash
    const washEnv = 0.85 + 0.15 * Math.sin(TWO_PI * 0.22 * t);
    const washL = bedBpL.process(pinkL.next(rng() * 2 - 1)) * (isStadium ? 0.52 : 0.24) * washEnv;
    const washR = bedBpR.process(pinkR.next(rng() * 2 - 1)) * (isStadium ? 0.52 : 0.24) * washEnv;

    L[i] = (sumL * invNorm + washL) * 0.72 * c.energy;
    R[i] = (sumR * invNorm + washR) * 0.72 * c.energy;
  }

  // Handclap / applause bursts or café dish clinks
  if (isApplause || isStadium) {
    const claps = Math.round(dur * (isApplause ? 95 : 22) * (0.5 + c.density));
    for (let k = 0; k < claps; k++) {
      const f0 = Math.floor(rng() * (n - 64));
      const len = Math.min(n - f0, Math.floor(0.022 * sr));
      const bp = new Biquad();
      bp.set('bp', 1100 + rng() * 1900, 1.8, sr);
      const pan = (rng() * 2 - 1) * c.width;
      const gl = Math.cos((pan + 1) * Math.PI * 0.25);
      const gr = Math.sin((pan + 1) * Math.PI * 0.25);
      const a = (0.14 + rng() * 0.32) * c.energy;
      for (let j = 0; j < len; j++) {
        const s = bp.process(rng() * 2 - 1) * Math.exp(-(j * dt) * 140) * a;
        L[f0 + j] += s * gl;
        R[f0 + j] += s * gr;
      }
    }
  } else if (isCafe) {
    // Subtle ceramic cup / cutlery clinks
    const clinks = Math.max(1, Math.round(dur * 1.4 * c.density));
    for (let k = 0; k < clinks; k++) {
      const f0 = Math.floor(rng() * (n - 2000));
      const len = Math.min(n - f0, Math.floor(0.14 * sr));
      const m1 = new ModalResonator(2600 + rng() * 1600, 0.11, 0.25, sr);
      const m2 = new ModalResonator(4900 + rng() * 2100, 0.08, 0.18, sr);
      const pan = (rng() * 2 - 1) * c.width;
      const gl = Math.cos((pan + 1) * Math.PI * 0.25);
      const gr = Math.sin((pan + 1) * Math.PI * 0.25);
      for (let j = 0; j < len; j++) {
        const exc = j < 6 ? 1 : 0;
        const s = (m1.process(exc) + m2.process(exc)) * 0.55 * c.energy;
        L[f0 + j] += s * gl;
        R[f0 + j] += s * gr;
      }
    }
  }

  applyStereoReverb(L, R, sr, isStadium ? 0.38 : 0.22, isStadium ? 0.72 : 0.36);
}

// ── 5. WEATHER: RAIN & THUNDER ──────────────────────────────────────────────
function synthRainWeather(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isThunder = c.variant.includes('thunder') || c.variant.includes('storm');
  const isTin = c.variant.includes('tin') || c.variant.includes('roof') || c.variant.includes('metal');
  const isWindow = c.variant.includes('window') || c.variant.includes('glass');

  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const lpL = new Biquad();
  const lpR = new Biquad();
  const hpL = new Biquad();
  const hpR = new Biquad();
  lpL.set('lp', clamp(2400 + c.bright * 9500, 800, 14000), 0.7, sr);
  lpR.set('lp', clamp(2500 + c.bright * 9500, 800, 14000), 0.7, sr);
  hpL.set('hp', isWindow ? 280 : 140, 0.7, sr);
  hpR.set('hp', isWindow ? 280 : 140, 0.7, sr);

  // Continuous distant rain sheet
  const bedGain = isThunder ? 0.34 : 0.44 * (0.45 + c.density * 0.7);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const swell = 0.85 + 0.15 * Math.sin(TWO_PI * 0.18 * t);
    L[i] = hpL.process(lpL.process(pinkL.next(rng() * 2 - 1))) * bedGain * swell * c.energy;
    R[i] = hpR.process(lpR.process(pinkR.next(rng() * 2 - 1))) * bedGain * swell * c.energy;
  }

  // Poisson-timed individual rain droplets on material surface
  const dropCount = Math.min(2600, Math.round(dur * (45 + c.density * 260)));
  for (let d = 0; d < dropCount; d++) {
    const f0 = Math.floor(rng() * (n - 64));
    const len = Math.min(n - f0, Math.floor((isTin ? 0.028 : 0.012) * sr));
    const pan = (rng() * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);
    const dropFreq = isTin
      ? 900 + rng() * 3400
      : isWindow
      ? 600 + rng() * 1900
      : 1600 + rng() * 5400;
    const amp = (0.06 + rng() * 0.22) * (0.5 + c.hard * 0.6) * c.energy;
    const mode = isTin || isWindow ? new ModalResonator(dropFreq, isTin ? 0.025 : 0.01, 1.0, sr) : null;
    for (let j = 0; j < len; j++) {
      const tj = j * dt;
      const imp = j < 4 ? rng() * 2 - 1 : 0;
      const s = mode
        ? mode.process(imp) * amp
        : (rng() * 2 - 1) * Math.sin(TWO_PI * dropFreq * tj) * Math.exp(-tj * 320) * amp;
      L[f0 + j] += s * gl;
      R[f0 + j] += s * gr;
    }
  }

  // Thunderclap + rolling canyon rumble
  if (isThunder) {
    const brownL = new BrownNoise();
    const brownR = new BrownNoise();
    const tLpL = new Biquad();
    const tLpR = new Biquad();
    tLpL.set('lp', 220 + c.bright * 420, 0.9, sr);
    tLpR.set('lp', 200 + c.bright * 420, 0.9, sr);
    const strikeF = Math.floor(Math.min(0.18, dur * 0.12) * sr);
    for (let i = strikeF; i < n; i++) {
      const tr = (i - strikeF) * dt;
      const crack = (rng() * 2 - 1) * Math.exp(-tr * 18) * 0.72 * c.hard;
      // Multi-peaked rolling thunder reflections
      const roll =
        Math.exp(-tr * 0.62) *
        (0.65 + 0.35 * Math.sin(TWO_PI * 1.3 * tr) * Math.sin(TWO_PI * 0.45 * tr + 0.9));
      const bL = tLpL.process(brownL.next(rng() * 2 - 1)) * roll * (0.95 + c.weight * 0.8);
      const bR = tLpR.process(brownR.next(rng() * 2 - 1)) * roll * (0.95 + c.weight * 0.8);
      L[i] += softClip((crack + bL) * c.energy, 1.3);
      R[i] += softClip((crack + bR) * c.energy, 1.3);
    }
  }
}

// ── 6. WIND & AIR CURRENTS ──────────────────────────────────────────────────
function synthWindAir(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const bp1L = new Biquad();
  const bp1R = new Biquad();
  const whistleL = new Biquad();
  const whistleR = new Biquad();
  const gustRate = 0.16 + c.density * 0.45;
  const isWhistle = c.variant.includes('howl') || c.variant.includes('whistle') || c.variant.includes('blizzard');

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const gustL = 0.5 + 0.5 * Math.sin(TWO_PI * gustRate * t + 0.4 * Math.sin(TWO_PI * 0.09 * t));
    const gustR = 0.5 + 0.5 * Math.sin(TWO_PI * gustRate * t + 0.95 + 0.4 * Math.sin(TWO_PI * 0.11 * t));
    if (i % 64 === 0) {
      const fL = clamp(c.baseFreq * (0.6 + gustL * 2.1), 80, 4200);
      const fR = clamp(c.baseFreq * (0.65 + gustR * 2.0), 80, 4200);
      bp1L.set('bp', fL, 1.2 + c.bright * 1.4, sr);
      bp1R.set('bp', fR, 1.2 + c.bright * 1.4, sr);
      whistleL.set('bp', clamp(fL * 2.6, 350, 5600), isWhistle ? 14 : 6, sr);
      whistleR.set('bp', clamp(fR * 2.55, 350, 5600), isWhistle ? 14 : 6, sr);
    }
    const pL = pinkL.next(rng() * 2 - 1);
    const pR = pinkR.next(rng() * 2 - 1);
    const wMix = isWhistle ? 0.55 : 0.18;
    L[i] = (bp1L.process(pL) * (0.55 + gustL * 0.7) + whistleL.process(pL) * wMix * gustL * gustL) * 0.85 * c.energy;
    R[i] = (bp1R.process(pR) * (0.55 + gustR * 0.7) + whistleR.process(pR) * wMix * gustR * gustR) * 0.85 * c.energy;
  }
}

// ── 7. WATER, OCEAN, STREAMS, SPLASHES & MINNAERT BUBBLES ───────────────────
function synthWaterLiquid(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isOcean = c.variant.includes('ocean') || c.variant.includes('surf') || c.variant.includes('wave');
  const isSplash = c.variant.includes('splash') || c.variant.includes('dive');
  const isUnderwater = c.variant.includes('underwater') || c.variant.includes('submerged');
  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const lpL = new Biquad();
  const lpR = new Biquad();

  if (isSplash) {
    lpL.set('lp', 4800, 0.8, sr);
    lpR.set('lp', 4600, 0.8, sr);
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const env = Math.min(1, t / 0.012) * Math.exp(-t * (2.6 + (1 - c.weight) * 3.0));
      L[i] = lpL.process(pinkL.next(rng() * 2 - 1)) * env * 0.9 * c.energy;
      R[i] = lpR.process(pinkR.next(rng() * 2 - 1)) * env * 0.9 * c.energy;
    }
  } else {
    const waveRate = isOcean ? 0.14 + c.density * 0.12 : 0.45 + c.density * 0.4;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const swell = isOcean ? Math.pow(0.5 + 0.5 * Math.sin(TWO_PI * waveRate * t), 2.2) : 0.65 + 0.35 * Math.sin(TWO_PI * waveRate * t);
      if (i % 64 === 0) {
        const cut = isUnderwater
          ? 240 + swell * 280
          : isOcean
          ? 260 + swell * (2600 + c.bright * 4200)
          : 900 + c.bright * 4500;
        lpL.set('lp', cut, 0.75, sr);
        lpR.set('lp', cut * 0.95, 0.75, sr);
      }
      L[i] = lpL.process(pinkL.next(rng() * 2 - 1)) * (0.28 + swell * 0.65) * 0.75 * c.energy;
      R[i] = lpR.process(pinkR.next(rng() * 2 - 1)) * (0.28 + swell * 0.65) * 0.75 * c.energy;
    }
  }

  // Minnaert resonant water bubble chirps (upward pitch sweep as bubble rises/pinches off)
  const bubbleCount = Math.min(900, Math.round(dur * (isSplash ? 85 : isOcean ? 18 : 65) * (0.4 + c.density)));
  for (let b = 0; b < bubbleCount; b++) {
    const startSec = isSplash ? Math.pow(rng(), 1.6) * Math.min(dur * 0.85, 0.8) : rng() * dur;
    const f0 = Math.min(n - 32, Math.floor(startSec * sr));
    const bDur = 0.018 + rng() * 0.055;
    const len = Math.min(n - f0, Math.floor(bDur * sr));
    const fStart = (isUnderwater ? 140 : 320) + rng() * (isUnderwater ? 420 : 1650);
    const chirpRate = 1.6 + rng() * 2.2;
    const amp = (0.06 + rng() * 0.2) * c.energy;
    const pan = (rng() * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);
    let ph = 0;
    for (let j = 0; j < len; j++) {
      const u = j / Math.max(1, len);
      const f = fStart * (1 + chirpRate * u * u);
      ph += TWO_PI * f * dt;
      const env = Math.sin(u * Math.PI) * Math.exp(-u * 2.6);
      const s = Math.sin(ph) * env * amp;
      L[f0 + j] += s * gl;
      R[f0 + j] += s * gr;
    }
  }
}

// ── 8. FIRE, CAMPFIRE & EMBER CRACKLES ──────────────────────────────────────
function synthFireCrackle(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const brownL = new BrownNoise();
  const brownR = new BrownNoise();
  const lpL = new Biquad();
  const lpR = new Biquad();
  lpL.set('lp', 220 + c.weight * 340, 0.8, sr);
  lpR.set('lp', 210 + c.weight * 340, 0.8, sr);

  // Low turbulent flame convection bed
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const lap = 0.65 + 0.35 * Math.sin(TWO_PI * (2.2 + c.chaos * 4) * t) * Math.sin(TWO_PI * 0.7 * t);
    L[i] = lpL.process(brownL.next(rng() * 2 - 1)) * lap * (0.45 + c.weight * 0.55) * c.energy;
    R[i] = lpR.process(brownR.next(rng() * 2 - 1)) * lap * (0.45 + c.weight * 0.55) * c.energy;
  }

  // Sharp micro-crackle pops & wood splits
  const pops = Math.min(1800, Math.round(dur * (30 + c.density * 140)));
  for (let p = 0; p < pops; p++) {
    const f0 = Math.floor(rng() * (n - 48));
    const len = Math.min(n - f0, Math.floor((0.002 + rng() * 0.011) * sr));
    const hp = new Biquad();
    hp.set('bp', 1400 + rng() * 6800 * (0.4 + c.bright), 2.4, sr);
    const amp = Math.pow(rng(), 2.2) * (0.55 + c.hard * 0.75) * c.energy;
    const pan = (rng() * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);
    for (let j = 0; j < len; j++) {
      const s = hp.process(rng() * 2 - 1) * Math.exp(-(j * dt) * 420) * amp;
      L[f0 + j] += s * gl;
      R[f0 + j] += s * gr;
    }
  }
}

// ── 9. FOLEY: FOOTSTEPS, CLOTH, GLASS, PROPS ────────────────────────────────
function synthFootstepFoley(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isCloth = c.variant.includes('cloth') || c.variant.includes('rustle') || c.variant.includes('paper');
  const isGlass = c.variant.includes('glass') || c.variant.includes('shatter');
  const isGravel = c.variant.includes('gravel') || c.variant.includes('snow') || c.variant.includes('leaves');
  const isWood = c.variant.includes('wood');
  const isMetal = c.variant.includes('metal');

  if (isGlass) {
    // Glass shatter: bright initial fracture + cascading crystalline shards
    const shards = Math.round(28 + c.density * 48);
    for (let s = 0; s < shards; s++) {
      const t0 = Math.pow(rng(), 2.1) * Math.min(dur * 0.8, 0.55);
      const f0 = Math.min(n - 32, Math.floor(t0 * sr));
      const len = Math.min(n - f0, Math.floor((0.03 + rng() * 0.14) * sr));
      const m = new ModalResonator(2200 + rng() * 7800, 0.04 + rng() * 0.12, 0.38, sr);
      const pan = (rng() * 2 - 1) * c.width;
      const gl = Math.cos((pan + 1) * Math.PI * 0.25);
      const gr = Math.sin((pan + 1) * Math.PI * 0.25);
      const amp = (0.2 + rng() * 0.6) * c.energy;
      for (let j = 0; j < len; j++) {
        const y = m.process(j < 5 ? rng() * 2 - 1 : 0) * amp;
        L[f0 + j] += y * gl;
        R[f0 + j] += y * gr;
      }
    }
    return;
  }

  if (isCloth) {
    const pink = new PinkNoise();
    const bp = new Biquad();
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const u = t / dur;
      if (i % 64 === 0) bp.set('bp', 900 + c.bright * 3200 + Math.sin(u * Math.PI * 3) * 600, 1.4, sr);
      const env = Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(TWO_PI * (7 + c.density * 12) * t));
      const s = bp.process(pink.next(rng() * 2 - 1)) * env * 0.7 * c.energy;
      L[i] = s * (1 + c.width * 0.15);
      R[i] = s * (1 - c.width * 0.15);
    }
    return;
  }

  // Footsteps: single step if dur < 0.7s, walking sequence if longer
  const stepPeriod = clamp(0.42 + (1 - c.density) * 0.28, 0.26, 0.75);
  const stepCount = dur < 0.75 ? 1 : Math.max(1, Math.floor(dur / stepPeriod));
  for (let st = 0; st < stepCount; st++) {
    const baseT = st * stepPeriod + (st > 0 ? (rng() - 0.5) * 0.03 * c.chaos : 0.005);
    // Heel strike + toe roll (45–75 ms later)
    const parts = [
      { t: baseT, amp: 1.0, freqMul: 0.92 },
      { t: baseT + 0.055 + rng() * 0.025, amp: 0.62, freqMul: 1.15 },
    ];
    const pan = (st % 2 === 0 ? -0.18 : 0.18) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);

    for (const part of parts) {
      const f0 = Math.floor(part.t * sr);
      if (f0 >= n - 32) continue;
      const len = Math.min(n - f0, Math.floor(0.18 * sr));
      const bodyMode = new ModalResonator(
        (isMetal ? 420 : isWood ? 185 : 115) * part.freqMul,
        isMetal ? 0.14 : isWood ? 0.07 : 0.04,
        0.75,
        sr,
      );
      const gritBp = new Biquad();
      gritBp.set('bp', isGravel ? 2400 + c.bright * 2600 : 1200 + c.bright * 1800, 1.3, sr);
      for (let j = 0; j < len; j++) {
        const tj = j * dt;
        const w = rng() * 2 - 1;
        const thud = bodyMode.process(j < 12 ? w : 0) * (0.55 + c.weight * 0.65);
        const gritBurst = isGravel ? (rng() < 0.18 ? 1.8 : 0.4) : 0.5;
        const grit = gritBp.process(w) * Math.exp(-tj * (isGravel ? 26 : 55)) * gritBurst * (0.45 + c.hard * 0.55);
        const y = (thud + grit) * part.amp * 0.8 * c.energy;
        L[f0 + j] += y * gl;
        R[f0 + j] += y * gr;
      }
    }
  }
}

// ── 10. WHOOSHES & DOPPLER PASS-BYS ─────────────────────────────────────────
function synthWhooshPassby(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const pinkL = new PinkNoise();
  const pinkR = new PinkNoise();
  const bp1L = new Biquad();
  const bp1R = new Biquad();
  const bp2L = new Biquad();
  const bp2R = new Biquad();
  let tonePhase = 0;
  const isVehicle = c.variant.includes('vehicle') || c.variant.includes('car') || c.variant.includes('jet');
  const isBlade = c.variant.includes('sword') || c.variant.includes('blade') || c.variant.includes('whip');

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const u = t / dur; // 0..1
    const apex = Math.sin(u * Math.PI);
    const doppler = 1.32 - 0.64 * u; // approaching high → receding low
    const pan = (u * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);

    if (i % 32 === 0) {
      const f1 = clamp((c.baseFreq * 0.6 + apex * (1200 + c.bright * 3800)) * doppler, 90, 9500);
      const f2 = clamp(f1 * (isBlade ? 2.4 : 0.48), 70, 11000);
      bp1L.set('bp', f1, isBlade ? 2.8 : 1.3, sr);
      bp1R.set('bp', f1 * 1.03, isBlade ? 2.8 : 1.3, sr);
      bp2L.set('bp', f2, 1.1, sr);
      bp2R.set('bp', f2 * 0.97, 1.1, sr);
    }

    const pL = pinkL.next(rng() * 2 - 1);
    const pR = pinkR.next(rng() * 2 - 1);
    const env = Math.pow(apex, 1.35);

    // Core pressure / engine / blade harmonic
    const coreFreq = clamp((isVehicle ? 110 : c.baseFreq * 0.55) * doppler * (0.7 + apex * 0.6), 36, 1800);
    tonePhase += TWO_PI * coreFreq * dt;
    const coreTone =
      (Math.sin(tonePhase) * 0.5 + (isVehicle ? Math.sin(tonePhase * 2) * 0.35 + Math.sin(tonePhase * 3) * 0.18 : 0)) *
      env *
      (0.18 + c.weight * 0.42);

    const airL = (bp1L.process(pL) * 0.8 + bp2L.process(pL) * 0.45) * env;
    const airR = (bp1R.process(pR) * 0.8 + bp2R.process(pR) * 0.45) * env;

    L[i] = softClip((airL + coreTone) * gl * 1.15 * c.energy, 1.2);
    R[i] = softClip((airR + coreTone) * gr * 1.15 * c.energy, 1.2);
  }
}

// ── 11. MECHANICAL, DOORS, CREAKS, HYDRAULICS & GUNS ────────────────────────
function synthMechanicalDoor(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isCreak = c.variant.includes('creak') || c.variant.includes('hinge');
  const isPneumatic = c.variant.includes('hydraulic') || c.variant.includes('airlock') || c.variant.includes('bulkhead');
  const isGun = c.variant.includes('gun') || c.variant.includes('shot') || c.variant.includes('reload');

  if (isCreak) {
    // Stick-slip impulse train through resonant wooden/metal door modes
    const modes = [1, 1.62, 2.38, 3.45].map((r, k) => new ModalResonator(c.baseFreq * r, 0.08, 0.8 / (1 + k * 0.4), sr));
    let slipAcc = 0;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const u = t / dur;
      const slipRate = 28 + 140 * Math.pow(Math.sin(u * Math.PI), 1.6) * (0.7 + 0.3 * Math.sin(TWO_PI * 2.4 * t));
      slipAcc += slipRate * dt;
      let exc = 0;
      if (slipAcc >= 1) {
        slipAcc -= 1;
        exc = (0.7 + rng() * 0.6) * Math.sin(u * Math.PI);
      }
      let s = 0;
      for (const m of modes) s += m.process(exc);
      L[i] = softClip(s * 0.9 * c.energy, 1.3);
      R[i] = softClip(s * 0.88 * c.energy, 1.3);
    }
    return;
  }

  // Dual-transient mechanical latch/slam/bolt + metallic modal ring + pneumatic hiss
  const modes = [1.0, 1.72, 2.51, 3.88, 5.4].map((r, k) =>
    new ModalResonator(clamp(c.baseFreq * r, 60, 8500), 0.14 + (isPneumatic ? 0.16 : 0.08), 0.7 / (1 + k * 0.5), sr),
  );
  const hissHp = new Biquad();
  hissHp.set('bp', 2800 + c.bright * 3800, 1.1, sr);
  const clamp2F = Math.floor(Math.min(dur * 0.24, isGun ? 0.045 : 0.16) * sr);
  let subPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const w = rng() * 2 - 1;
    const imp1 = Math.exp(-t * (isGun ? 95 : 42)) * w;
    const t2 = (i - clamp2F) * dt;
    const imp2 = t2 >= 0 ? Math.exp(-t2 * 55) * w * 0.75 : 0;
    let ring = 0;
    for (const m of modes) ring += m.process(imp1 * 0.7 + imp2 * 0.55);

    subPhase += TWO_PI * (48 + 110 * Math.exp(-t * 22)) * dt;
    const thud = Math.sin(subPhase) * Math.exp(-t * (isGun ? 12 : 7)) * (0.5 + c.weight * 0.65);

    const hissEnv = isPneumatic
      ? Math.min(1, Math.max(0, (t - 0.06) / 0.05)) * Math.exp(-Math.max(0, t - 0.06) * 2.8) * 0.52
      : 0;
    const hiss = hissHp.process(w) * hissEnv;

    const val = softClip((thud + ring * 0.65 + imp1 * (isGun ? 1.2 : 0.5) + hiss) * c.energy, 1.45);
    L[i] = val;
    R[i] = val * 0.96 + hiss * 0.14;
  }
}

// ── 12. CREATURES, ANIMALS & NATURE ─────────────────────────────────────────
function synthCreatureNature(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isGrowl = c.variant.includes('growl') || c.variant.includes('roar') || c.variant.includes('monster') || c.variant.includes('beast');
  const isBird = c.variant.includes('bird') || c.variant.includes('owl');

  if (isGrowl) {
    // Sub-harmonic beast vocal cords + sweeping guttural formants
    const f1 = new Biquad();
    const f2 = new Biquad();
    const f3 = new Biquad();
    let ph = 0;
    let subPh = 0;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const u = t / dur;
      const env = Math.sin(u * Math.PI);
      const pitch = clamp(c.baseFreq * (0.75 + 0.5 * Math.sin(u * Math.PI) - 0.25 * u), 35, 340);
      const rasp = 1 + 0.18 * Math.sin(TWO_PI * (24 + c.chaos * 18) * t);
      ph += TWO_PI * pitch * rasp * dt;
      subPh += TWO_PI * (pitch * 0.5) * dt;
      const saw = ((ph % TWO_PI) / Math.PI - 1) * 0.6 + Math.sin(subPh) * 0.45 + (rng() * 2 - 1) * 0.22;
      if (i % 64 === 0) {
        f1.set('bp', 280 + 260 * env, 4.0, sr);
        f2.set('bp', 680 + 520 * c.bright * env, 5.2, sr);
        f3.set('bp', 1750 + 600 * c.bright, 6.0, sr);
      }
      const vocal = (f1.process(saw) * 1.1 + f2.process(saw) * 0.9 + f3.process(saw) * 0.45) * env;
      const out = softClip(vocal * 1.35 * c.energy, 1.6);
      L[i] = out;
      R[i] = out * 0.96;
    }
    return;
  }

  if (isBird) {
    const calls = Math.max(2, Math.round(dur * (1.2 + c.density * 2.5)));
    for (let k = 0; k < calls; k++) {
      const f0 = Math.floor(rng() * (n - 2000));
      const cDur = 0.09 + rng() * 0.18;
      const len = Math.min(n - f0, Math.floor(cDur * sr));
      const baseF = c.variant.includes('owl') ? 380 + rng() * 80 : 2200 + rng() * 2600;
      const pan = (rng() * 2 - 1) * c.width;
      const gl = Math.cos((pan + 1) * Math.PI * 0.25);
      const gr = Math.sin((pan + 1) * Math.PI * 0.25);
      let ph = 0;
      for (let j = 0; j < len; j++) {
        const u = j / Math.max(1, len);
        const f = baseF * (1 + 0.25 * Math.sin(u * Math.PI * 2) - 0.18 * u);
        ph += TWO_PI * f * dt;
        const env = Math.sin(u * Math.PI);
        const s = (Math.sin(ph) * 0.8 + Math.sin(ph * 2) * 0.15) * env * 0.42 * c.energy;
        L[f0 + j] += s * gl;
        R[f0 + j] += s * gr;
      }
    }
    return;
  }

  // Night insects / crickets chorus
  const pulses = Math.max(4, Math.round(dur * (4 + c.density * 14)));
  for (let p = 0; p < pulses; p++) {
    const start = Math.floor(rng() * (n - 4000));
    const pan = (rng() * 2 - 1) * c.width;
    const gl = Math.cos((pan + 1) * Math.PI * 0.25);
    const gr = Math.sin((pan + 1) * Math.PI * 0.25);
    const cf = 3900 + rng() * 1400;
    for (let chirp = 0; chirp < 3; chirp++) {
      const f0 = start + Math.floor(chirp * 0.055 * sr);
      const len = Math.min(n - f0, Math.floor(0.032 * sr));
      if (len <= 0) continue;
      for (let j = 0; j < len; j++) {
        const u = j / len;
        const env = Math.sin(u * Math.PI);
        const s = Math.sin(TWO_PI * cf * (j * dt)) * env * 0.24 * c.energy;
        L[f0 + j] += s * gl;
        R[f0 + j] += s * gr;
      }
    }
  }
}

// ── 13. SCI-FI, ENERGY, PLASMA & CYBER ──────────────────────────────────────
function synthScifiEnergy(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isDrone = c.variant.includes('starship') || c.variant.includes('drone') || c.variant.includes('forcefield') || c.variant.includes('portal');
  const isGlitch = c.variant.includes('glitch') || c.variant.includes('telemetry');

  let carL = 0;
  let carR = 0;
  let modP = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const u = t / dur;
    if (isDrone) {
      const lfo = Math.sin(TWO_PI * (0.4 + c.density * 2.2) * t);
      const fL = clamp(c.baseFreq * (1 + 0.04 * lfo), 30, 2400);
      const fR = fL * (1 + 0.006 * c.width);
      carL += TWO_PI * fL * dt;
      carR += TWO_PI * fR * dt;
      modP += TWO_PI * (fL * (1.5 + c.bright * 1.5)) * dt;
      const idx = 1.2 + c.bright * 2.4 * (0.5 + 0.5 * lfo);
      L[i] = (Math.sin(carL + idx * Math.sin(modP)) * 0.55 + Math.sin(carL * 0.5) * 0.35) * 0.65 * c.energy;
      R[i] = (Math.sin(carR + idx * Math.sin(modP + 0.4)) * 0.55 + Math.sin(carR * 0.5) * 0.35) * 0.65 * c.energy;
    } else if (isGlitch) {
      const step = Math.floor(t * (14 + c.density * 48));
      const f = clamp(240 + ((step * 397) % 19) * 185 * (0.5 + c.bright), 120, 6200);
      carL += TWO_PI * f * dt;
      const gate = ((step * 13) % 5) < 3 ? 1 : 0.1;
      const s = Math.tanh(Math.sin(carL) * 2.5) * gate * Math.exp(-u * 1.4) * 0.55 * c.energy;
      L[i] = s * (step % 2 === 0 ? 1 : 0.5);
      R[i] = s * (step % 2 === 0 ? 0.5 : 1);
    } else {
      // Plasma / laser / energy discharge
      const f = clamp(c.baseFreq * 0.35 + c.baseFreq * 4.5 * Math.exp(-u * (4.5 + c.hard * 5)), 55, 7200);
      carL += TWO_PI * f * dt;
      modP += TWO_PI * (f * 2.71) * dt;
      const env = Math.exp(-u * (2.6 + (1 - c.weight) * 3.0));
      const s = softClip(Math.sin(carL + (1.5 + c.bright * 3.0) * Math.sin(modP)) * env * c.energy, 1.6);
      L[i] = s;
      R[i] = s * 0.94 + Math.sin(modP) * env * 0.14 * c.width;
    }
  }
}

// ── 14. CINEMA BRAAMS, RISERS, BOOMS & CRISP UI ─────────────────────────────
function synthCinemaUi(L: Float32Array, R: Float32Array, sr: number, dur: number, rng: () => number, c: EngineCtx) {
  const n = L.length;
  const dt = 1 / sr;
  const isRiser = c.variant.includes('riser') || c.variant.includes('build');
  const isBraam = c.variant.includes('braam') || c.variant.includes('horn');
  const isUi = c.variant.includes('click') || c.variant.includes('ui') || c.variant.includes('chime') || c.variant.includes('confirm');

  if (isUi) {
    const m1 = new ModalResonator(clamp(c.baseFreq * 2.2, 400, 6800), Math.min(dur * 0.7, 0.14), 0.8, sr);
    const m2 = new ModalResonator(clamp(c.baseFreq * 3.3, 600, 9200), Math.min(dur * 0.5, 0.09), 0.45, sr);
    for (let i = 0; i < n; i++) {
      const exc = i < 16 ? (1 - i / 16) * (0.7 + (rng() * 2 - 1) * 0.3) : 0;
      const s = (m1.process(exc) + m2.process(exc)) * 0.85 * c.energy;
      L[i] = s;
      R[i] = s;
    }
    return;
  }

  if (isRiser) {
    let p1 = 0;
    let p2 = 0;
    const pink = new PinkNoise();
    const bp = new Biquad();
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const u = t / dur;
      const f = clamp(c.baseFreq * Math.pow(14, u * u), 40, 4800);
      p1 += TWO_PI * f * dt;
      p2 += TWO_PI * (f * 1.008) * dt;
      if (i % 64 === 0) bp.set('bp', clamp(f * 1.5, 120, 9500), 1.6, sr);
      const env = Math.pow(u, 1.75);
      const sawL = (p1 % TWO_PI) / Math.PI - 1;
      const sawR = (p2 % TWO_PI) / Math.PI - 1;
      const air = bp.process(pink.next(rng() * 2 - 1)) * 0.45;
      L[i] = softClip((sawL * 0.55 + air) * env * c.energy, 1.3);
      R[i] = softClip((sawR * 0.55 + air) * env * c.energy, 1.3);
    }
    return;
  }

  // Cinema Braam / Sub Boom
  const lpL = new Biquad();
  const lpR = new Biquad();
  const detunes = [-0.011, -0.004, 0, 0.005, 0.012];
  const phases = new Float64Array(detunes.length);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const u = t / dur;
    const env = Math.min(1, t / (isBraam ? 0.055 : 0.006)) * Math.exp(-t * (isBraam ? 0.95 : 1.8));
    if (i % 64 === 0) {
      const cut = clamp((isBraam ? 420 + 2600 * c.bright * env : 180 + 480 * Math.exp(-t * 5)), 80, 6500);
      lpL.set('lp', cut, 1.35, sr);
      lpR.set('lp', cut * 0.98, 1.35, sr);
    }
    const f = clamp(c.baseFreq * (isBraam ? 1.0 : 0.55 + 1.2 * Math.exp(-t * 8)), 26, 220);
    let sL = 0;
    let sR = 0;
    for (let k = 0; k < detunes.length; k++) {
      phases[k] += TWO_PI * f * (1 + detunes[k]) * dt;
      const wave = isBraam ? (phases[k] % TWO_PI) / Math.PI - 1 : Math.sin(phases[k]);
      sL += wave * (k % 2 === 0 ? 1 : 0.6);
      sR += wave * (k % 2 === 0 ? 0.6 : 1);
    }
    L[i] = softClip(lpL.process(sL / detunes.length) * env * 1.25 * c.energy, 1.55);
    R[i] = softClip(lpR.process(sR / detunes.length) * env * 1.25 * c.energy, 1.55);
  }
}
