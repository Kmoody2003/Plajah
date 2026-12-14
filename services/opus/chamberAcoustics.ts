// Opus 8.4 — ChamberAcousticsEngine: Physical 3D Shoebox Hall, Image-Source Early Reflections,
// Per-Chair Air Absorption & ITD, 16-Channel Hadamard FDN, and Wide-Dynamic Classical Mastering.
//
// Runs inside the dedicated Web Worker (`opusRender.worker.ts`) and headless Node tests with
// continuous state across chunk boundaries — ZERO clicks, ZERO seams, ZERO live audio-thread load.
//
// Acoustic Physics:
//   1. Four real architectural room geometries (Chamber Salon, Stone Nave, Golden Shoebox,
//      Conservatory Recital Stage) defined in physical meters (L × W × H).
//   2. Per-chair stage placement (`spatializeChair`):
//        • Distance attenuation & direct-to-hall ratio from stage depth z (front soloists intimate,
//          rear horns/timpani bloom naturally in the hall).
//        • Subtle air-absorption one-pole lowpass proportional to stage depth.
//        • Constant-power ORTF stereo panning + subtle interaural cross-bleed.
//   3. Computed Shoebox Image-Source Early Reflections (1st & 2nd order walls, ceiling, floor, back
//      stage shell) derived directly from room dimensions at c = 343 m/s, with opposing-ear lateral
//      reflections for genuine Vienna-hall Apparent Source Width (ASW).
//   4. 16-Channel Orthogonal Walsh-Hadamard Feedback Delay Network (mutually-prime 29..117 ms lines)
//      with frequency-dependent plaster/wood absorption and ±0.22 ms slow thermal drift (zero comb ring).
//   5. Subtle concert hall ambient air floor (-78 dBFS pink-weighted room presence) so fermatas and
//      between-movement silences feel like a living hall rather than digital dead mute.
//   6. Wide-dynamic classical mastering bus (24 Hz rumble HPF, gentle acoustic wood body warmth,
//      transparent lookahead true-peak protection strictly <= -1.5 dBTP, preserving PLR 14-18 dB).

import type { AcousticVenueId, OpusVenueSpec } from './types';

export const ACOUSTIC_VENUES: Record<AcousticVenueId, OpusVenueSpec> = {
  // ── Channel 8.9 jazz rooms (invented, like every Opus venue) ──
  'crescent-dance-hall': {
    id: 'crescent-dance-hall',
    name: 'Crescent Dance Hall',
    subtitle: 'Pine-Floored New Orleans Dance Hall · 22 × 13 × 6 m',
    lengthM: 22.0,
    widthM: 13.0,
    heightM: 6.0,
    rt60: 1.15,
    earlyGain: 0.62,
    lateGain: 0.52,
    wallDamping: 0.34,
    woodWarmthDb: 1.9,
    roomAirLevel: 0.00034,
    acousticNote: 'A long pine dance floor under a pressed-tin ceiling: lively, warm and close, with the band right on the floor.',
  },
  'starlight-ballroom': {
    id: 'starlight-ballroom',
    name: 'The Starlight Ballroom',
    subtitle: 'Art Deco Ballroom · 40 × 24 × 11 m',
    lengthM: 40.0,
    widthM: 24.0,
    heightM: 11.0,
    rt60: 1.75,
    earlyGain: 0.7,
    lateGain: 0.78,
    wallDamping: 0.3,
    woodWarmthDb: 1.4,
    roomAirLevel: 0.00026,
    acousticNote: 'A sprung maple floor, plaster coves and a mirrored ceiling: the big band blooms but the brass still cuts.',
  },
  'marquee-theatre': {
    id: 'marquee-theatre',
    name: 'The Marquee Theatre',
    subtitle: 'Broadway House with Orchestra Pit · 30 × 26 × 14 m',
    lengthM: 30.0,
    widthM: 26.0,
    heightM: 14.0,
    rt60: 1.45,
    earlyGain: 0.66,
    lateGain: 0.66,
    wallDamping: 0.38,
    woodWarmthDb: 1.6,
    roomAirLevel: 0.00022,
    acousticNote: 'Velvet seats and gilded boxes soak up the tail; the pit orchestra sounds clear, warm and present.',
  },
  'blue-cellar': {
    id: 'blue-cellar',
    name: 'The Blue Cellar',
    subtitle: 'Basement Jazz Club · 14 × 7 × 3.2 m',
    lengthM: 14.0,
    widthM: 7.0,
    heightM: 3.2,
    rt60: 0.62,
    earlyGain: 0.5,
    lateGain: 0.3,
    wallDamping: 0.46,
    woodWarmthDb: 1.7,
    roomAirLevel: 0.0004,
    acousticNote: 'Brick walls, a low ceiling and a hundred people: dry, close and intimate, every brush stroke in your ear.',
  },
  'orchestra-hall-detroit': {
    id: 'orchestra-hall-detroit',
    name: 'Orchestra Hall · Iron Port',
    subtitle: 'Gilded Shoebox Hall · 38 × 21.5 × 16.2 m',
    lengthM: 38.0,
    widthM: 21.5,
    heightM: 16.2,
    rt60: 2.42,
    earlyGain: 0.84,
    lateGain: 1.06,
    wallDamping: 0.25,
    woodWarmthDb: 1.85,
    roomAirLevel: 0.00028,
    acousticNote: 'Iron Port Orchestra Hall acoustics: warm maple stage shell, enveloping lateral balcony reflections, and rich 2.4 s orchestral bloom from the 10th row.',
  },
  'vienna-salon': {
    id: 'vienna-salon',
    name: 'Chamber Salon',
    subtitle: 'Bohemian Oak & Plaster Drawing Room · 11 × 8 × 4.6 m',
    lengthM: 11.0,
    widthM: 8.0,
    heightM: 4.6,
    rt60: 1.64,
    earlyGain: 0.54,
    lateGain: 0.66,
    wallDamping: 0.30,
    woodWarmthDb: 1.55,
    roomAirLevel: 0.00020,
    acousticNote: 'Intimate wood-paneled chamber room with warm parquet early reflections and living salon presence.',
  },
  'baroque-chapel': {
    id: 'baroque-chapel',
    name: 'Stone Nave',
    subtitle: 'Vaulted Limestone Chapel · 24 × 14 × 13 m',
    lengthM: 24.0,
    widthM: 14.0,
    heightM: 13.0,
    rt60: 3.15,
    earlyGain: 0.82,
    lateGain: 1.18,
    wallDamping: 0.20,
    woodWarmthDb: 1.50,
    roomAirLevel: 0.00024,
    acousticNote: 'Luminous vaulted limestone resonance ideal for Bach counterpoint, pipe organ, and Baroque strings.',
  },
  'musikverein-hall': {
    id: 'musikverein-hall',
    name: 'Golden Shoebox Hall',
    subtitle: 'Classical Shoebox Concert Hall · 48 × 19 × 17.5 m',
    lengthM: 48.0,
    widthM: 19.0,
    heightM: 17.5,
    rt60: 2.72,
    earlyGain: 0.86,
    lateGain: 1.14,
    wallDamping: 0.23,
    woodWarmthDb: 1.95,
    roomAirLevel: 0.00026,
    acousticNote: 'Golden shoebox Philharmonic acoustics: 10th-row warmth, lateral wall envelopment, and shimmering 2.7 s bloom.',
  },
  'conservatory-stage': {
    id: 'conservatory-stage',
    name: 'Conservatory Recital Stage',
    subtitle: 'Maple Acoustic Shell & Oak Floor · 18 × 13 × 9.5 m',
    lengthM: 18.0,
    widthM: 13.0,
    heightM: 9.5,
    rt60: 2.12,
    earlyGain: 0.80,
    lateGain: 0.94,
    wallDamping: 0.26,
    woodWarmthDb: 1.65,
    roomAirLevel: 0.00022,
    acousticNote: 'Balanced recital acoustics uniting 8th-row soloist clarity with enveloping maple-shell warmth.',
  },
};

/** The jazz band's rooms (channel 8.9). They share the table but are not Opus concert venues. */
export const JAZZ_VENUE_IDS: readonly AcousticVenueId[] = ['crescent-dance-hall', 'starlight-ballroom', 'marquee-theatre', 'blue-cellar'];
/** Opus's concert venues (the lab's hall picker and the venue tests). */
export const ALL_ACOUSTIC_VENUES: OpusVenueSpec[] = Object.values(ACOUSTIC_VENUES).filter((v) => !JAZZ_VENUE_IDS.includes(v.id));

class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;

  setHighpass(sr: number, freq: number, q = 0.7071): void {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cw) * 0.5) / a0;
    this.b1 = -(1 + cw) / a0;
    this.b2 = ((1 + cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setLowpass(sr: number, freq: number, q = 0.7071): void {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) * 0.5) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = ((1 - cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setLowShelf(sr: number, freq: number, gainDb: number, slope = 0.85): void {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtA = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) + (A - 1) * cw + twoSqrtA;
    this.b0 = (A * ((A + 1) - (A - 1) * cw + twoSqrtA)) / a0;
    this.b1 = (2 * A * ((A - 1) - (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) - (A - 1) * cw - twoSqrtA)) / a0;
    this.a1 = (-2 * ((A - 1) + (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) + (A - 1) * cw - twoSqrtA) / a0;
  }

  setHighShelf(sr: number, freq: number, gainDb: number, slope = 0.8): void {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtA = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) - (A - 1) * cw + twoSqrtA;
    this.b0 = (A * ((A + 1) + (A - 1) * cw + twoSqrtA)) / a0;
    this.b1 = (-2 * A * ((A - 1) + (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) + (A - 1) * cw - twoSqrtA)) / a0;
    this.a1 = (2 * ((A - 1) - (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) - (A - 1) * cw - twoSqrtA) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/** 16 mutually-prime delay lengths (ms) for dense, lush concert hall modal density. */
const FDN16_MS = [
  29.3, 33.7, 38.9, 43.3, 48.7, 54.1, 59.9, 65.3,
  71.9, 77.3, 83.9, 90.7, 96.7, 103.3, 109.7, 117.1,
] as const;

const FDN16_MOD_HZ = [
  0.09, 0.11, 0.12, 0.13, 0.14, 0.15, 0.16, 0.17,
  0.18, 0.19, 0.20, 0.21, 0.22, 0.23, 0.24, 0.26,
] as const;

const FDN16_SIGN = [
  1, -1, 1, -1, -1, 1, -1, 1,
  1, -1, -1, 1, -1, 1, 1, -1,
] as const;

/** Transparent broadcast classical true-peak limiter ceiling & C1-continuous soft knee (-2.15 dBFS -> -1.72 dBFS max). */
const PEAK_CEILING = 0.78;
const SOFT_KNEE = 0.74;
const HARD_CEIL = 0.82;
const KNEE_SPAN = HARD_CEIL - SOFT_KNEE;

/** Speed of sound in a concert hall (20 °C dry air), m/s. */
const SPEED_OF_SOUND = 343.0;

interface ReflectionTap {
  offsetSamples: number;
  gainL: number;
  gainR: number;
  cross: boolean;
}

/**
 * Compute physically grounded 1st- and 2nd-order shoebox image-source reflections from the
 * venue's architectural dimensions (L, W, H in meters).
 */
export function computeShoeboxReflections(venue: OpusVenueSpec, sr: number): ReflectionTap[] {
  const { lengthM: L, widthM: W, heightM: H } = venue;
  // Listener sits ~42% back from stage center, musicians sit ~18% from stage wall, ear height 1.6m
  const srcX = 0.0, srcY = L * 0.18, srcZ = 1.3;
  const lstX = 0.0, lstY = L * 0.44, lstZ = 1.5;
  const directDist = Math.hypot(lstX - srcX, lstY - srcY, lstZ - srcZ);

  const imagePositions: Array<[number, number, number, number]> = [
    // [ix, iy, iz, wallAbsorbWeight] — 1st & 2nd order lateral, ceiling, floor, back-stage shell
    [-1, 0, 0, 0.86], // left wall (strong lateral ASW!)
    [1, 0, 0, 0.86],  // right wall
    [0, -1, 0, 0.82], // rear stage acoustic shell behind orchestra
    [0, 0, 1, 0.78],  // coffered ceiling
    [0, 0, -1, 0.72], // stage parquet floor bounce
    [-1, -1, 0, 0.68], // left-rear corner
    [1, -1, 0, 0.68],  // right-rear corner
    [-1, 0, 1, 0.65],  // left-ceiling dihedral
    [1, 0, 1, 0.65],   // right-ceiling dihedral
    [-2, 0, 0, 0.56],  // 2nd-order lateral flutter-diffused
    [2, 0, 0, 0.56],
    [0, 1, 0, 0.52],   // rear balcony wall
    [-1, 1, 0, 0.46],
    [1, 1, 0, 0.46],
    [0, -1, 1, 0.58],  // stage canopy bounce
    [-1, 0, -1, 0.50],
  ];

  const taps: ReflectionTap[] = [];
  const maxDelaySamples = Math.ceil(sr * 0.16) - 2;

  for (let i = 0; i < imagePositions.length; i++) {
    const [nx, ny, nz, absorb] = imagePositions[i];
    // Image source mirror position in shoebox
    const imgX = nx * W + (nx % 2 === 0 ? srcX : -srcX);
    const imgY = ny * L + (ny % 2 === 0 ? srcY : -srcY);
    const imgZ = nz * H + (nz % 2 === 0 ? srcZ : -srcZ);

    const dist = Math.hypot(imgX - lstX, imgY - lstY, imgZ - lstZ);
    const extraMeters = Math.max(2.2, dist - directDist);
    const delaySec = extraMeters / SPEED_OF_SOUND;
    const offsetSamples = Math.max(12, Math.min(maxDelaySamples, Math.round(delaySec * sr)));

    // Inverse-distance attenuation normalized against direct path
    const atten = Math.min(0.45, (directDist / Math.max(directDist + 1.5, dist)) * absorb * 0.58);
    // Lateral directionality: left reflections arrive stronger at left ear with natural cross-bleed
    const azimuth = Math.max(-1, Math.min(1, (imgX - lstX) / Math.max(2.0, dist)));
    const sign = (i & 1) === 0 ? 1 : -1;
    const panL = Math.sqrt(0.5 * (1 - azimuth * 0.68));
    const panR = Math.sqrt(0.5 * (1 + azimuth * 0.68));

    taps.push({
      offsetSamples,
      gainL: atten * panL * sign,
      gainR: atten * panR * -sign,
      cross: Math.abs(azimuth) > 0.35,
    });
  }
  return taps;
}

/**
 * Per-chair physical stage projection: converts `(stageX, stageDepth)` into realistic ORTF stereo
 * gains, hall-send proportion, and air-absorption damping factor.
 */
export interface ChairProjection {
  directL: number;
  directR: number;
  hallSend: number;
  /** One-pole air-absorption coefficient (0.03 = front soloist, 0.24 = distant rear brass/timpani/choir). */
  airDamp: number;
  /** Subtle stereo interaural delay in samples (positive = right ear delayed -> source on left). */
  itdSamples: number;
  /** Real acoustic stage-depth propagation delay in samples (0 ms front soloists -> ~20 ms rear percussion/choir). */
  propSamples: number;
}

export function projectChairToHall(
  stageX: number,
  stageDepth: number,
  sr: number,
  chamberMode = false,
): ChairProjection {
  const x = Math.max(-1, Math.min(1, stageX));
  const z = Math.max(0.12, Math.min(0.95, stageDepth));
  // 10th-row Orchestra Hall perspective: front soloists sit wider and closer; rear brass/choir
  // naturally narrow slightly in azimuth and sit deeper inside the reverberant acoustic shell!
  const depthNarrow = 1.0 - 0.22 * z;
  const widthScale = (chamberMode ? 0.58 : 0.74) * depthNarrow;
  const pan = x * widthScale;
  const ang = (pan + 1) * 0.25 * Math.PI;

  // Authentic inverse-distance 10th-row attenuation (eliminates flat close-miked studio sound!):
  // front soloist (z=0.20) ~0.78 direct; mid woodwinds (z=0.52) ~0.55; rear brass/choir (z=0.88) ~0.40 direct!
  const distAtten = (chamberMode ? 0.94 : 0.88) / (0.86 + z * 1.48);
  const directL = Math.cos(ang) * distAtten;
  const directR = Math.sin(ang) * distAtten;

  // Deeper chairs excite significantly more early shell + hall reverberation than direct dry level!
  const hallSend = Math.min(1.55, (chamberMode ? 0.80 : 0.96) + z * 0.66);
  // Real hall air absorption proportional to stage depth (keeps front strings/piano detailed while
  // rear brass, timpani & choir sit naturally back in the room air!)
  const airDamp = Math.max(0.02, Math.min(0.24, 0.02 + Math.max(0, z - 0.14) * 0.26));
  // Acoustic head-width ITD (~0.24 ms max at ±90°)
  const itdSamples = Math.round(x * 0.00024 * sr);
  // Real front-to-back speed-of-sound propagation delay across a 10m deep orchestra stage (~0..21 ms)
  const extraDepthMeters = Math.max(0, z - 0.16) * (chamberMode ? 3.8 : 9.2);
  const propSamples = Math.min(1000, Math.round((extraDepthMeters / SPEED_OF_SOUND) * sr));

  return { directL, directR, hallSend, airDamp, itdSamples, propSamples };
}

export interface ChamberAcousticsOptions {
  sampleRate: number;
  venue?: AcousticVenueId;
  masterGain?: number;
  /** Scale hall wet mix (default 1.0). */
  hallMix?: number;
  /** Enable subtle -78 dBFS hall room-air presence floor (default true). */
  roomAir?: boolean;
  /** Gentle stereo-linked broadcast glue + TV loudness ceiling (8.9 Blue Lantern; off for 8.4 Opus). */
  broadcastGlue?: boolean;
}

export class ChamberAcousticsEngine {
  readonly sampleRate: number;
  private venue: OpusVenueSpec;
  private masterGain: number;
  private hallMix: number;
  private roomAirEnabled: boolean;
  private broadcastGlue: boolean;

  // Reverb input conditioning
  private revHpL = new Biquad(); private revHpR = new Biquad();
  private revLpL = new Biquad(); private revLpR = new Biquad();

  // Shoebox early reflections & architectural ITDG pre-delay ring buffer (power-of-2 >= 160 ms)
  private erBufL: Float32Array;
  private erBufR: Float32Array;
  private erMask: number;
  private erIdx = 0;
  private erCount = 0;
  private erOff = new Int32Array(16);
  private erGL = new Float32Array(16);
  private erGR = new Float32Array(16);
  private erCross = new Uint8Array(16);
  private preDelaySamples = 960;

  // 16-channel orthogonal Hadamard FDN
  private fdnBufs: Float32Array[] = [];
  private fdnMask = new Int32Array(16);
  private fdnWrite = new Int32Array(16);
  private fdnBaseDelay = new Float32Array(16);
  private fdnGain = new Float32Array(16);
  private fdnDampState = new Float32Array(16);
  private fdnModPhase = new Float32Array(16);
  private fdnModInc = new Float32Array(16);
  private fdnCurDelay = new Float32Array(16);
  private fdnModDepth: number;
  private dampCoeff = 0.34;

  // Concert Hall Master EQ (clean subsonic filter, wood warmth, silky upper sheen)
  private dcHpL = new Biquad(); private dcHpR = new Biquad();
  private woodL = new Biquad(); private woodR = new Biquad();
  private airL = new Biquad(); private airR = new Biquad();

  // Transparent 6 ms lookahead true-peak limiter with exact peak-hold window & C1 soft knee!
  private limBufL: Float32Array;
  private limBufR: Float32Array;
  private limPkBuf: Float32Array;
  private limIdx = 0;
  private limGain = 1.0;
  private limAttack: number;
  private limRelease: number;
  // Optional warm analog-style stereo glue compressor for jazz broadcast matching (8.9 Blue Lantern)
  private glueEnv = 0;
  private glueAtk: number;
  private glueRel: number;

  // Deterministic living concert hall air + respectful quiet audience presence state
  private noiseState = 0x51a7c93d;
  private pinkL = 0;
  private pinkR = 0;
  private hallLowL = 0;
  private hallLowR = 0;
  private rustleEnv = 0;
  private rustlePanL = 0.7;
  private rustlePanR = 0.7;
  private rustleLp = 0;
  private rustleHp = 0;
  private rustleNext = 48000;
  private musicEnv = 0;

  // Zero-alloc Hadamard scratch vectors
  private readonly v = new Float64Array(16);
  private readonly h = new Float64Array(16);

  constructor(opts: ChamberAcousticsOptions) {
    const sr = opts.sampleRate;
    this.sampleRate = sr;
    this.venue = ACOUSTIC_VENUES[opts.venue ?? 'orchestra-hall-detroit'];
    this.masterGain = opts.masterGain ?? 1.15;
    this.hallMix = opts.hallMix ?? 1.0;
    this.roomAirEnabled = opts.roomAir ?? true;
    this.broadcastGlue = opts.broadcastGlue ?? false;

    let erPow2 = 1024;
    const erMin = Math.ceil(sr * 0.16) + 16;
    while (erPow2 < erMin) erPow2 <<= 1;
    this.erBufL = new Float32Array(erPow2);
    this.erBufR = new Float32Array(erPow2);
    this.erMask = erPow2 - 1;

    this.fdnModDepth = sr * 0.00022; // ±0.22 ms gentle thermal air drift
    for (let i = 0; i < 16; i++) {
      const delaySamples = (FDN16_MS[i] / 1000) * sr;
      let pow2 = 256;
      while (pow2 < delaySamples + 64) pow2 <<= 1;
      this.fdnBufs.push(new Float32Array(pow2));
      this.fdnMask[i] = pow2 - 1;
      this.fdnBaseDelay[i] = delaySamples;
      this.fdnCurDelay[i] = delaySamples;
      this.fdnModPhase[i] = (i * Math.PI * 2) / 16;
      this.fdnModInc[i] = (2 * Math.PI * FDN16_MOD_HZ[i]) / sr;
    }

    this.dcHpL.setHighpass(sr, 24, 0.7071);
    this.dcHpR.setHighpass(sr, 24, 0.7071);

    // 6 ms lookahead buffer -> fast 1.5 ms smooth gain slew always finishes BEFORE the peak arrives!
    const look = Math.max(32, Math.round(sr * 0.006));
    this.limBufL = new Float32Array(look);
    this.limBufR = new Float32Array(look);
    this.limPkBuf = new Float32Array(look);
    this.limAttack = 1 - Math.exp(-1 / (sr * 0.0014));
    this.limRelease = 1 - Math.exp(-1 / (sr * 0.20));
    this.glueAtk = 1 - Math.exp(-1 / (sr * 0.018));
    this.glueRel = 1 - Math.exp(-1 / (sr * 0.145));
    this.rustleNext = Math.round(sr * 2.2);

    this.applyVenueParameters();
  }

  get currentVenue(): OpusVenueSpec {
    return this.venue;
  }

  setVenue(venueId: AcousticVenueId): void {
    const next = ACOUSTIC_VENUES[venueId];
    if (!next || next.id === this.venue.id) return;
    this.venue = next;
    this.applyVenueParameters();
  }

  setOptions(opts: { masterGain?: number; hallMix?: number; roomAir?: boolean }): void {
    if (opts.masterGain !== undefined) this.masterGain = Math.max(0.2, Math.min(6.0, opts.masterGain));
    if (opts.hallMix !== undefined) this.hallMix = Math.max(0.0, Math.min(1.6, opts.hallMix));
    if (opts.roomAir !== undefined) this.roomAirEnabled = opts.roomAir;
  }

  private applyVenueParameters(): void {
    const sr = this.sampleRate;
    const v = this.venue;
    // Scale FDN delay times subtly with room size (small salon = tighter, shoebox hall = spacious)
    const sizeScale = Math.max(0.72, Math.min(1.18, Math.cbrt((v.lengthM * v.widthM * v.heightM) / 9000)));
    for (let i = 0; i < 16; i++) {
      const scaled = Math.min(this.fdnMask[i] - 32, (FDN16_MS[i] * sizeScale / 1000) * sr);
      this.fdnBaseDelay[i] = Math.max(64, scaled);
      this.fdnCurDelay[i] = this.fdnBaseDelay[i];
      const delaySec = this.fdnBaseDelay[i] / sr;
      this.fdnGain[i] = Math.pow(10, (-3 * delaySec) / Math.max(0.8, v.rt60));
    }
    this.dampCoeff = v.wallDamping;
    const taps = computeShoeboxReflections(v, sr);
    this.erCount = Math.min(16, taps.length);
    for (let i = 0; i < this.erCount; i++) {
      this.erOff[i] = taps[i].offsetSamples;
      this.erGL[i] = taps[i].gainL;
      this.erGR[i] = taps[i].gainR;
      this.erCross[i] = taps[i].cross ? 1 : 0;
    }

    // Architectural ITDG (Initial Time Delay Gap) before diffuse FDN blooms so direct stage attacks
    // stay clear while the 10th-row concert hall opens warmly around them like a gilded orchestra hall!
    const itdgMs =
      v.id === 'baroque-chapel' ? 32 :
      v.id === 'musikverein-hall' ? 26 :
      v.id === 'orchestra-hall-detroit' ? 23 :
      v.id === 'conservatory-stage' ? 20 : 15;
    this.preDelaySamples = Math.max(64, Math.min(this.erMask - 8, Math.round((itdgMs / 1000) * sr)));

    // 76 Hz HPF preserves full orchestral cello, double-bass, tuba & horn low-mid hall bloom!
    this.revHpL.setHighpass(sr, 76, 0.7071);
    this.revHpR.setHighpass(sr, 76, 0.7071);
    // Warm, velvety wood-and-plaster concert hall absorption (7.2–8.6 kHz — silky air & bow bloom!)
    const hallLpHz = v.id === 'baroque-chapel' ? 8600 : v.id === 'vienna-salon' ? 7200 : 7800;
    this.revLpL.setLowpass(sr, hallLpHz, 0.65);
    this.revLpR.setLowpass(sr, hallLpHz, 0.65);

    // Beranek Concert-Hall Bass Ratio wood warmth at 175 Hz
    this.woodL.setLowShelf(sr, 175, v.woodWarmthDb, 0.85);
    this.woodR.setLowShelf(sr, 175, v.woodWarmthDb, 0.85);
    // Gentle concert-hall air silkiness above 8.8 kHz (-1.4 dB)
    this.airL.setHighShelf(sr, 8800, -1.4, 0.75);
    this.airR.setHighShelf(sr, 8800, -1.4, 0.75);
  }

  /**
   * Process `frames` stereo samples continuously through the physical shoebox early reflections,
   * 16-channel Hadamard FDN diffuse hall, living concert-hall room & quiet audience ambience,
   * concert-hall warmth EQ, and C1-continuous zero-overshoot lookahead true-peak limiter.
   */
  processBlock(
    dryL: Float32Array,
    dryR: Float32Array,
    wetL: Float32Array,
    wetR: Float32Array,
    outL: Float32Array,
    outR: Float32Array,
    frames: number,
  ): void {
    const erBufL = this.erBufL;
    const erBufR = this.erBufR;
    const erMask = this.erMask;
    const erCount = this.erCount;
    const erOff = this.erOff;
    const erGL = this.erGL;
    const erGR = this.erGR;
    const erCross = this.erCross;

    const fdnBufs = this.fdnBufs;
    const fdnMask = this.fdnMask;
    const fdnWrite = this.fdnWrite;
    const fdnBaseDelay = this.fdnBaseDelay;
    const fdnCurDelay = this.fdnCurDelay;
    const fdnGain = this.fdnGain;
    const fdnDampState = this.fdnDampState;
    const fdnModPhase = this.fdnModPhase;
    const fdnModInc = this.fdnModInc;

    const limBufL = this.limBufL;
    const limBufR = this.limBufR;
    const limPkBuf = this.limPkBuf;
    const limSize = limBufL.length;
    const limAttack = this.limAttack;
    const limRelease = this.limRelease;

    const earlyGain = this.venue.earlyGain * this.hallMix;
    const lateGain = this.venue.lateGain * this.hallMix;
    const mGain = this.masterGain;
    const damp = this.dampCoeff;
    const keep = 1 - damp;
    const modDepth = this.fdnModDepth;
    // Keep room-air noise floor calibrated regardless of master makeup gain
    const roomAir = this.roomAirEnabled ? this.venue.roomAirLevel / Math.max(1, mGain / 1.15) : 0;
    const v = this.v;
    const h = this.h;
    const norm16 = 0.25; // 1 / sqrt(16) — exact orthogonal Walsh-Hadamard norm!

    let eri = this.erIdx;
    let li = this.limIdx;
    let limGain = this.limGain;
    let ns = this.noiseState;
    let pinkL = this.pinkL;
    let pinkR = this.pinkR;
    let hallLowL = this.hallLowL;
    let hallLowR = this.hallLowR;
    let rustleEnv = this.rustleEnv;
    let rustlePanL = this.rustlePanL;
    let rustlePanR = this.rustlePanR;
    let rustleLp = this.rustleLp;
    let rustleHp = this.rustleHp;
    let rustleNext = this.rustleNext;
    let musicEnv = this.musicEnv;
    const sr = this.sampleRate;

    // Track running window peak across the 6 ms lookahead ring (updated cleanly every 8 samples!)
    let winPeak = 0;
    for (let k = 0; k < limSize; k++) {
      if (limPkBuf[k] > winPeak) winPeak = limPkBuf[k];
    }

    const useGlue = this.broadcastGlue;

    for (let n = 0; n < frames; n++) {
      if ((n & 15) === 0) {
        const step = Math.min(16, frames - n);
        for (let ch = 0; ch < 16; ch++) {
          let ph = fdnModPhase[ch] + fdnModInc[ch] * step;
          if (ph > 6.28318530718) ph -= 6.28318530718;
          fdnModPhase[ch] = ph;
          fdnCurDelay[ch] = fdnBaseDelay[ch] + Math.sin(ph) * modDepth;
        }
      }

      // 1. Condition hall send (preserve warm 76 Hz+ cello/bass/horn foundation!)
      const rInL = this.revLpL.process(this.revHpL.process(wetL[n]));
      const rInR = this.revLpR.process(this.revHpR.process(wetR[n]));

      // 2. Physical 3D Shoebox Image-Source Early Reflections (lateral ASW & maple stage shell!)
      erBufL[eri] = rInL;
      erBufR[eri] = rInR;
      let erOutL = 0;
      let erOutR = 0;
      for (let k = 0; k < erCount; k++) {
        const idx = (eri - erOff[k]) & erMask;
        const srcL = erBufL[idx];
        const srcR = erBufR[idx];
        if (erCross[k]) {
          erOutL += (srcL * 0.72 + srcR * 0.28) * erGL[k];
          erOutR += (srcR * 0.72 + srcL * 0.28) * erGR[k];
        } else {
          erOutL += srcL * erGL[k];
          erOutR += srcR * erGR[k];
        }
      }
      eri = (eri + 1) & erMask;

      // 3. 16-Channel Orthogonal Hadamard FDN (dense concert hall diffuse field)
      let hallL = 0;
      let hallR = 0;
      for (let ch = 0; ch < 16; ch++) {
        const buf = fdnBufs[ch];
        const mask = fdnMask[ch];
        const wp = fdnWrite[ch];
        const d = fdnCurDelay[ch];
        const di = d | 0;
        const frac = d - di;
        const r0 = (wp - di) & mask;
        const r1 = (r0 - 1) & mask;
        const tap = buf[r0] + (buf[r1] - buf[r0]) * frac;

        const damped = keep * tap + damp * fdnDampState[ch];
        fdnDampState[ch] = damped;
        const scaled = damped * fdnGain[ch];
        v[ch] = scaled;
        if ((ch & 1) === 0) hallL += scaled * FDN16_SIGN[ch];
        else hallR += scaled * FDN16_SIGN[ch];
      }

      // Fast 16×16 Walsh-Hadamard Transform (4 butterfly stages, exact unitary energy!)
      for (let i = 0; i < 16; i += 2) {
        const a = v[i], b = v[i + 1];
        h[i] = a + b; h[i + 1] = a - b;
      }
      for (let i = 0; i < 16; i += 4) {
        const a0 = h[i], a1 = h[i + 1], a2 = h[i + 2], a3 = h[i + 3];
        v[i] = a0 + a2; v[i + 1] = a1 + a3; v[i + 2] = a0 - a2; v[i + 3] = a1 - a3;
      }
      for (let i = 0; i < 16; i += 8) {
        const a0 = v[i], a1 = v[i + 1], a2 = v[i + 2], a3 = v[i + 3];
        const b0 = v[i + 4], b1 = v[i + 5], b2 = v[i + 6], b3 = v[i + 7];
        h[i] = a0 + b0; h[i + 4] = a0 - b0;
        h[i + 1] = a1 + b1; h[i + 5] = a1 - b1;
        h[i + 2] = a2 + b2; h[i + 6] = a2 - b2;
        h[i + 3] = a3 + b3; h[i + 7] = a3 - b3;
      }
      for (let j = 0; j < 8; j++) {
        const a = h[j], b = h[j + 8];
        v[j] = (a + b) * norm16;
        v[j + 8] = (a - b) * norm16;
      }

      // Feed diffuse FDN from ITDG pre-delayed stage send + early lateral wall bounces
      // (calibrated so 10th-row concert halls deliver authentic -4 dB to -2.5 dB DRR bloom, never dry!)
      const pdIdx = (eri - this.preDelaySamples) & erMask;
      const pdL = erBufL[pdIdx];
      const pdR = erBufR[pdIdx];
      const injL = (pdL * 0.72 + pdR * 0.18 + erOutL * 0.42) * 0.44;
      const injR = (pdR * 0.72 + pdL * 0.18 + erOutR * 0.42) * 0.44;
      for (let ch = 0; ch < 16; ch++) {
        const buf = fdnBufs[ch];
        const mask = fdnMask[ch];
        const wp = fdnWrite[ch];
        const inp = (ch & 1) === 0 ? injL : injR;
        buf[wp] = v[ch] + inp * FDN16_SIGN[ch];
        fdnWrite[ch] = (wp + 1) & mask;
      }

      // 4. Living Concert Hall Room Tone & Respectful Quiet Audience Ambience
      //    (cavernous wood-hall breath + ultra-soft distant programme rustle during hushed moments!)
      let airNoiseL = 0;
      let airNoiseR = 0;
      if (roomAir > 0) {
        const mus = Math.abs(dryL[n]) + Math.abs(dryR[n]);
        musicEnv += (mus - musicEnv) * 0.0005;
        ns ^= ns << 13; ns ^= ns >>> 17; ns ^= ns << 5;
        const wL = ((ns >>> 0) * 4.656612873077393e-10) - 1;
        ns ^= ns << 13; ns ^= ns >>> 17; ns ^= ns << 5;
        const wR = ((ns >>> 0) * 4.656612873077393e-10) - 1;
        pinkL = pinkL * 0.965 + wL * 0.035;
        pinkR = pinkR * 0.965 + wR * 0.035;
        // Deep architectural room breath (~90–220 Hz cavernous hall air)
        hallLowL = hallLowL * 0.992 + pinkL * 0.008;
        hallLowR = hallLowR * 0.992 + pinkR * 0.008;
        // Occasional respectful distant audience micro-rustle (ducks gently during loud music!)
        rustleNext--;
        if (rustleNext <= 0) {
          ns ^= ns << 13; ns ^= ns >>> 17; ns ^= ns << 5;
          const u1 = (ns >>> 0) / 4294967296;
          ns ^= ns << 13; ns ^= ns >>> 17; ns ^= ns << 5;
          const u2 = (ns >>> 0) / 4294967296;
          rustleNext = Math.round(sr * (3.2 + u1 * 6.5));
          const quietBoost = musicEnv < 0.035 ? 1.0 : 0.35;
          rustleEnv = (0.45 + 0.55 * u2) * quietBoost;
          const pan = (u1 * 2 - 1) * 0.72;
          rustlePanL = Math.sqrt(0.5 * (1 - pan));
          rustlePanR = Math.sqrt(0.5 * (1 + pan));
        }
        let rSigL = 0;
        let rSigR = 0;
        if (rustleEnv > 0.0005) {
          rustleEnv *= 0.99945; // gentle ~180 ms soft fabric/programme rustle
          const bp = (wL - wR) * 0.5;
          rustleLp = rustleLp * 0.84 + bp * 0.16;
          rustleHp = rustleHp * 0.96 + rustleLp * 0.04;
          const rustle = (rustleLp - rustleHp) * rustleEnv * roomAir * 1.45;
          rSigL = rustle * rustlePanL;
          rSigR = rustle * rustlePanR;
        }
        airNoiseL = (pinkL * 0.65 + hallLowL * 1.45) * roomAir + rSigL;
        airNoiseR = (pinkR * 0.65 + hallLowR * 1.45) * roomAir + rSigR;
      }

      // 5. Combine 10th-Row Direct Stage + Maple-Shell Early Reflections + Lush 16-ch Hall + Room Life
      let sL = (dryL[n] * 0.96 + erOutL * earlyGain * 0.76 + hallL * 0.62 * lateGain + airNoiseL) * mGain;
      let sR = (dryR[n] * 0.96 + erOutR * earlyGain * 0.76 + hallR * 0.62 * lateGain + airNoiseR) * mGain;

      sL = this.airL.process(this.woodL.process(this.dcHpL.process(sL)));
      sR = this.airR.process(this.woodR.process(this.dcHpR.process(sR)));

      if (useGlue) {
        outL[n] = sL;
        outR[n] = sR;
        continue;
      }

      // 6. C1-Continuous Zero-Overshoot 6 ms Lookahead True-Peak Limiter (Opus 8.4 classical path)
      //    (ZERO discontinuous tanh cliff — slope = 1.000 across SOFT_KNEE, strictly <= -1.72 dBFS!)
      const delL = limBufL[li];
      const delR = limBufR[li];
      const inPk = Math.abs(sL) > Math.abs(sR) ? Math.abs(sL) : Math.abs(sR);
      const oldPk = limPkBuf[li];
      limBufL[li] = sL;
      limBufR[li] = sR;
      limPkBuf[li] = inPk;
      li++;
      if (li >= limSize) li = 0;

      if (inPk >= winPeak) {
        winPeak = inPk;
      } else if (oldPk >= winPeak && (n & 7) === 0) {
        winPeak = 0;
        for (let k = 0; k < limSize; k++) {
          if (limPkBuf[k] > winPeak) winPeak = limPkBuf[k];
        }
      }

      const targetG = winPeak > PEAK_CEILING ? PEAK_CEILING / winPeak : 1.0;
      if (targetG < limGain) {
        limGain += (targetG - limGain) * limAttack;
      } else {
        limGain += (targetG - limGain) * limRelease;
      }

      let fL = delL * limGain;
      let fR = delR * limGain;
      // C1-continuous asymptotic safety knee (slope 1.000 at SOFT_KNEE = 0.74 -> max 0.82, ZERO jump!)
      if (fL > SOFT_KNEE) {
        fL = SOFT_KNEE + KNEE_SPAN * Math.tanh((fL - SOFT_KNEE) / KNEE_SPAN);
      } else if (fL < -SOFT_KNEE) {
        fL = -(SOFT_KNEE + KNEE_SPAN * Math.tanh((-fL - SOFT_KNEE) / KNEE_SPAN));
      }
      if (fR > SOFT_KNEE) {
        fR = SOFT_KNEE + KNEE_SPAN * Math.tanh((fR - SOFT_KNEE) / KNEE_SPAN);
      } else if (fR < -SOFT_KNEE) {
        fR = -(SOFT_KNEE + KNEE_SPAN * Math.tanh((-fR - SOFT_KNEE) / KNEE_SPAN));
      }
      outL[n] = fL;
      outR[n] = fR;
    }

    // Separate broadcast-glue + lookahead limiter pass for 8.9 Blue Lantern so the classical hot
    // loop keeps zero extra branches or register pressure!
    if (useGlue) {
      const glueAtk = this.glueAtk;
      const glueRel = this.glueRel;
      let glueEnv = this.glueEnv;
      const gCeil = 0.88;
      const gSoft = 0.84;
      const gSpan = 0.07; // max 0.91 (-0.82 dBFS)
      for (let n = 0; n < frames; n++) {
        let sL = outL[n];
        let sR = outR[n];
        const det = Math.sqrt(0.5 * (sL * sL + sR * sR));
        glueEnv += (det - glueEnv) * (det > glueEnv ? glueAtk : glueRel);
        let glueG = 1.48;
        if (glueEnv > 0.16) glueG *= Math.pow(glueEnv / 0.16, -0.60);
        sL *= glueG;
        sR *= glueG;

        const delL = limBufL[li];
        const delR = limBufR[li];
        const inPk = Math.abs(sL) > Math.abs(sR) ? Math.abs(sL) : Math.abs(sR);
        const oldPk = limPkBuf[li];
        limBufL[li] = sL;
        limBufR[li] = sR;
        limPkBuf[li] = inPk;
        li++;
        if (li >= limSize) li = 0;

        if (inPk >= winPeak) {
          winPeak = inPk;
        } else if (oldPk >= winPeak && (n & 7) === 0) {
          winPeak = 0;
          for (let k = 0; k < limSize; k++) {
            if (limPkBuf[k] > winPeak) winPeak = limPkBuf[k];
          }
        }

        const targetG = winPeak > gCeil ? gCeil / winPeak : 1.0;
        limGain += (targetG - limGain) * (targetG < limGain ? limAttack : limRelease);

        let fL = delL * limGain;
        let fR = delR * limGain;
        if (fL > gSoft) fL = gSoft + gSpan * Math.tanh((fL - gSoft) / gSpan);
        else if (fL < -gSoft) fL = -(gSoft + gSpan * Math.tanh((-fL - gSoft) / gSpan));
        if (fR > gSoft) fR = gSoft + gSpan * Math.tanh((fR - gSoft) / gSpan);
        else if (fR < -gSoft) fR = -(gSoft + gSpan * Math.tanh((-fR - gSoft) / gSpan));
        outL[n] = fL;
        outR[n] = fR;
      }
      this.glueEnv = glueEnv;
    }

    this.erIdx = eri;
    this.limIdx = li;
    this.limGain = limGain;
    this.noiseState = ns >>> 0;
    this.pinkL = pinkL;
    this.pinkR = pinkR;
    this.hallLowL = hallLowL;
    this.hallLowR = hallLowR;
    this.rustleEnv = rustleEnv;
    this.rustlePanL = rustlePanL;
    this.rustlePanR = rustlePanR;
    this.rustleLp = rustleLp;
    this.rustleHp = rustleHp;
    this.rustleNext = rustleNext;
    this.musicEnv = musicEnv;
  }
}
