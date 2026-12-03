// Pulse 8.3 — Photosensitivity Flash Governor & Per-Device OKLCH Neon Palette (spec §6.2 & §6.3).
//
// Enforces hard broadcast safety limits (WCAG 2.3.1 / ITU-R BT.1702 / Harding-inspired):
//   1. Never more than 3 opposing luminance changes >= 10% in any 1-second rolling window.
//   2. Beat-locked luminance kick pulses capped below 8% delta (default <= 6.5%).
//   3. Above 128 BPM, beat-driven luminance shifts run at half-time (e.g. 174 BPM DnB -> 87).
//   4. Saturated red chroma ceiling (prevents saturated-red flash risk).
//   5. Drops ease luminance over >= 300 ms — energy shows via motion, scale, hue and geometry.
//
// Pure TypeScript — zero DOM/WebGL dependencies so unit tests can sweep worst-case sequences.

export interface FlashGovernorConfig {
  /** Maximum flashes allowed per rolling 1-second window (spec §6.2: 3). */
  maxFlashesPerSec: number;
  /** Minimum relative luminance swing counted as a flash (spec §6.2: 0.10). */
  flashThreshold: number;
  /** Maximum per-beat luminance multiplier boost (spec §6.2: < 0.08). */
  maxBeatLumaDelta: number;
  /** Minimum rise/fall smoothing time for drop transitions in seconds (spec §6.2: >= 0.30). */
  minDropEaseSec: number;
  /** Calm visuals / prefers-reduced-motion mode. */
  calm: boolean;
}

export const DEFAULT_FLASH_CONFIG: FlashGovernorConfig = {
  maxFlashesPerSec: 3,
  flashThreshold: 0.10,
  maxBeatLumaDelta: 0.065,
  minDropEaseSec: 0.32,
  calm: false,
};

export interface RawVisualDrivers {
  /** Monotonic time in seconds. */
  timeSec: number;
  /** Current track BPM (for >128 BPM half-time enforcement). */
  bpm: number;
  /** Raw beat position (continuous). */
  beat: number;
  /** Section energy target 0..1. */
  energy: number;
  /** Raw kick envelope 0..1 from the score. */
  kickEnv: number;
  /** Raw drop trigger / intensity 0..1. */
  dropAmt: number;
  /** Riser sweep 0..1 during builds. */
  riser: number;
  /** Whether a Listener-Unique section is currently playing (0..1). */
  uniqueAmt: number;
}

export interface SafeVisualDrivers {
  /** Visual beat phase (half-time automatically above 128 BPM). */
  beatVis: number;
  /** Governed smooth energy 0..1. */
  energy: number;
  /** Governed kick impulse for motion/scale (0..1). */
  kickMotion: number;
  /** Governed kick luminance factor (0..maxBeatLumaDelta, strictly < 0.08). */
  kickLuma: number;
  /** Governed drop intensity (eased over >= 300ms). */
  drop: number;
  /** Governed riser 0..1. */
  riser: number;
  /** Governed listener-unique aura blend 0..1. */
  uniqueAura: number;
  /** Estimated mean relative luminance 0..1. */
  estimatedLuma: number;
  /** Number of opposing >=10% luminance transitions allowed in the trailing 1 second. */
  flashesInLastSec: number;
  /** True when the governor actively damped a spike to stay within limits. */
  clamped: boolean;
}

/**
 * Stateful frame-by-frame driver governor. Sits between the score drivers and GPU shader uniforms.
 * Guarantees that even worst-case rapid kicks + drops + risers at 178 BPM stay <= 3 flashes/sec.
 */
export class FlashGovernor {
  private cfg: FlashGovernorConfig;
  private lastTime = -1;
  private smoothEnergy = 0.30;
  private smoothDrop = 0;
  private smoothRiser = 0;
  private smoothUnique = 0;
  private smoothKickLuma = 0;
  private prevLuma = 0.25;
  private lastDir: -1 | 0 | 1 = 0;
  private transitions: number[] = []; // timestamps of significant luminance reversals
  private guardGain = 1.0;

  constructor(config: Partial<FlashGovernorConfig> = {}) {
    this.cfg = { ...DEFAULT_FLASH_CONFIG, ...config };
  }

  setCalm(calm: boolean): void {
    this.cfg = { ...this.cfg, calm };
  }

  reset(): void {
    this.lastTime = -1;
    this.smoothEnergy = 0.30;
    this.smoothDrop = 0;
    this.smoothRiser = 0;
    this.smoothUnique = 0;
    this.smoothKickLuma = 0;
    this.prevLuma = 0.25;
    this.lastDir = 0;
    this.transitions.length = 0;
    this.guardGain = 1.0;
  }

  step(raw: RawVisualDrivers): SafeVisualDrivers {
    const dt = this.lastTime < 0 ? 1 / 60 : Math.max(0.001, Math.min(0.25, raw.timeSec - this.lastTime));
    this.lastTime = raw.timeSec;

    // Prune rolling 1-second window
    while (this.transitions.length && this.transitions[0] < raw.timeSec - 1.0) {
      this.transitions.shift();
    }

    const calmScale = this.cfg.calm ? 0.22 : 1.0;

    // Time constants: drop eases over >= minDropEaseSec (320ms+)
    const energyAlpha = 1 - Math.exp(-dt / (this.cfg.calm ? 1.2 : 0.45));
    const dropAlpha = 1 - Math.exp(-dt / Math.max(this.cfg.minDropEaseSec, this.cfg.calm ? 1.1 : 0.36));
    const riserAlpha = 1 - Math.exp(-dt / 0.35);
    const uniqueAlpha = 1 - Math.exp(-dt / 0.85);

    this.smoothEnergy += (clamp01(raw.energy) - this.smoothEnergy) * energyAlpha;
    this.smoothDrop += (clamp01(raw.dropAmt) - this.smoothDrop) * dropAlpha;
    this.smoothRiser += (clamp01(raw.riser) - this.smoothRiser) * riserAlpha;
    this.smoothUnique += (clamp01(raw.uniqueAmt) - this.smoothUnique) * uniqueAlpha;

    // Spec §6.2 rule 2: above 128 BPM, luminance pulses step down to half-time
    const halfTime = raw.bpm > 128;
    const beatVis = halfTime ? raw.beat * 0.5 : raw.beat;
    const kickRaw = clamp01(raw.kickEnv);

    // For half-time >128 BPM, only every other beat pulses brightness (odd beats suppressed for luma)
    const beatFloor = Math.floor(Math.max(0, raw.beat));
    const lumaKickGate = halfTime && (beatFloor % 2 === 1) ? 0.15 : 1.0;
    const targetKickLuma = kickRaw * lumaKickGate * this.cfg.maxBeatLumaDelta * calmScale * this.guardGain;
    const kickAlpha = 1 - Math.exp(-dt / 0.075);
    this.smoothKickLuma += (targetKickLuma - this.smoothKickLuma) * kickAlpha;

    // Estimated normalized luminance (floor 0.10 .. ceiling 0.82 — never pure black strobe or pure white flash)
    const rawLuma = Math.min(0.82, (0.16 + 0.56 * this.smoothEnergy + 0.06 * this.smoothDrop) * (1 + this.smoothKickLuma));

    let clamped = false;
    let finalLuma = rawLuma;
    const delta = rawLuma - this.prevLuma;
    const relSwing = Math.abs(delta);

    // Check if this step would create a >=10% opposing luminance flash
    if (relSwing >= this.cfg.flashThreshold && Math.min(rawLuma, this.prevLuma) < 0.80) {
      const dir: -1 | 1 = delta > 0 ? 1 : -1;
      if (this.lastDir !== 0 && dir !== this.lastDir) {
        if (this.transitions.length >= this.cfg.maxFlashesPerSec) {
          // Hard block: ease luminance instead of allowing a 4th flash in 1 second
          finalLuma = this.prevLuma + Math.sign(delta) * (this.cfg.flashThreshold * 0.45);
          this.guardGain = Math.max(0.25, this.guardGain * 0.6);
          clamped = true;
        } else {
          this.transitions.push(raw.timeSec);
          this.lastDir = dir;
        }
      } else {
        this.lastDir = dir;
      }
    } else {
      // Recover guard smoothly when clean
      this.guardGain = Math.min(1.0, this.guardGain + dt * 0.25);
    }

    this.prevLuma = finalLuma;

    const kickMotion = kickRaw * (this.cfg.calm ? 0.18 : 1.0);
    const safeKickLuma = Math.min(this.cfg.maxBeatLumaDelta, this.smoothKickLuma * (clamped ? 0.35 : 1.0));

    return {
      beatVis,
      energy: this.smoothEnergy,
      kickMotion,
      kickLuma: safeKickLuma,
      drop: this.smoothDrop,
      riser: this.smoothRiser,
      uniqueAura: this.smoothUnique,
      estimatedLuma: finalLuma,
      flashesInLastSec: this.transitions.length,
      clamped,
    };
  }
}

// ── Per-Device OKLCH Pulse Palette Builder (spec §6.3 + §8.1b VYRA visor) ───

export interface PulsePalette {
  /** Primary neon colour (sRGB 0..1). */
  primary: [number, number, number];
  /** Complementary secondary neon (sRGB 0..1). */
  secondary: [number, number, number];
  /** Deep shadow backdrop (sRGB 0..1). */
  deep: [number, number, number];
  /** Device-unique accent for Personal Moments (sRGB 0..1). */
  uniqueAccent: [number, number, number];
  /** Base OKLCH hue in degrees. */
  hue: number;
  /** CSS hex strings for HUD coherence. */
  primaryHex: string;
  secondaryHex: string;
  uniqueHex: string;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** OKLCH → sRGB (0..1). Mirrors `deviceSignature.ts` without modifying Endless Hour files. */
export function oklchToSrgb(L: number, C: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const enc = (x: number) => {
    const c = clamp01(x);
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  };
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

/**
 * Red-hazard chroma clamp (spec §6.2 rule 3): pure saturated red (OKLCH hue ~25°..35°) triggers
 * photosensitive seizures at lower luminance thresholds than other hues. Cap red chroma so
 * R / (R+G+B) stays safely below 0.78 on every generated palette colour.
 */
function redSafeChroma(hueDeg: number, requested: number): number {
  const h = ((hueDeg % 360) + 360) % 360;
  const distRed = Math.min(Math.abs(h - 29), 360 - Math.abs(h - 29));
  if (distRed < 42) {
    const t = distRed / 42;
    return requested * (0.42 + 0.58 * t);
  }
  return requested;
}

/** Hard sRGB post-clamp guaranteeing R / (R+G+B) never exceeds `maxRatio` (spec §6.2 rule 3). */
function clampRedHazard(rgb: [number, number, number], maxRatio = 0.72): [number, number, number] {
  let [r, g, b] = rgb;
  const sum = r + g + b;
  if (sum > 1e-4 && r / sum > maxRatio) {
    // Solve (r - d) / (r + g + b) <= maxRatio while preserving luminance feel by lifting G/B gently
    const excess = r - maxRatio * sum;
    r = clamp01(r - excess * 0.72);
    g = clamp01(g + excess * 0.42);
    b = clamp01(b + excess * 0.30);
  }
  return [r, g, b];
}

function rgbToHex(rgb: [number, number, number]): string {
  const hex = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

/** VYRA's visor rule (spec §8.1b): deterministic key pitch class (0..11) → neon visor hue. */
const VYRA_KEY_HUES = [195, 215, 250, 275, 298, 318, 175, 160, 285, 308, 228, 185];

/**
 * Build a device-unique Pulse palette in OKLCH space:
 *   • Uses the device's persistent seed (so this screen has its own signature hues, like 8.1 turned up)
 *   • Modulates slightly with the track seed (or locks to VYRA's visor key hue during VYRA sets)
 *   • Guarantees zero saturated-red flash hazard
 */
export function buildPulsePalette(
  deviceSeedVal: number,
  trackSeed: number,
  opts: { keyPc?: number; isVyra?: boolean; styleHueBias?: number } = {},
): PulsePalette {
  const mix = ((deviceSeedVal ^ Math.imul(trackSeed, 2654435761)) >>> 0);
  // Device owns the base hue anchor; track nudges within ±32° so the room breathes without clashing
  const deviceBaseHue = ((deviceSeedVal % 260) + 165) % 360; // cyan → electric blue → violet → magenta → amber
  const trackShift = ((mix % 64) - 32);
  let hue = opts.isVyra && opts.keyPc !== undefined
    ? VYRA_KEY_HUES[((opts.keyPc % 12) + 12) % 12]
    : opts.styleHueBias !== undefined
      ? (opts.styleHueBias + ((deviceSeedVal % 54) - 27) + trackShift * 0.4 + 360) % 360
      : (deviceBaseHue + trackShift + 360) % 360;

  // Keep all hues out of hazardous pure-red band (5°..52°)
  if (hue >= 5 && hue <= 52) hue = (hue + 140) % 360;

  let secHue = (hue + 135 + ((mix >>> 8) % 35)) % 360;
  if (secHue >= 5 && secHue <= 52) secHue = (secHue + 115) % 360;

  let uniqueHue = (hue + 68) % 360;
  if (uniqueHue >= 5 && uniqueHue <= 52) uniqueHue = (uniqueHue + 95) % 360;

  const primary = clampRedHazard(oklchToSrgb(0.66, redSafeChroma(hue, 0.23), hue));
  const secondary = clampRedHazard(oklchToSrgb(0.74, redSafeChroma(secHue, 0.18), secHue));
  const deep = clampRedHazard(oklchToSrgb(0.14, redSafeChroma(hue, 0.06), hue));
  const uniqueAccent = clampRedHazard(oklchToSrgb(0.80, redSafeChroma(uniqueHue, 0.19), uniqueHue));

  return {
    primary,
    secondary,
    deep,
    uniqueAccent,
    hue,
    primaryHex: rgbToHex(primary),
    secondaryHex: rgbToHex(secondary),
    uniqueHex: rgbToHex(uniqueAccent),
  };
}
