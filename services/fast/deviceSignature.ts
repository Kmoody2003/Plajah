// The device signature — why channel 8.1 looks a little different on every screen.
//
// The SHARED broadcast is a function of the clock: every viewer resolves the same programme, the
// same arc, the same scene family, the same breath. That stays true. What this file adds is the
// window each device looks through: its palette, where the light sits, how the scene is composed
// for that screen's shape, how many creatures the ocean holds. Everyone is watching the same hour;
// nobody is watching the same picture.
//
// HOW IT IS HASHED
//
// The same traits services/tvPerformance.ts fingerprints for its perf cache (user agent, screen,
// pixel ratio, memory, cores), plus timezone, language, colour depth and touch points — and a
// random salt minted once and kept in localStorage. The salt matters: two identical phones off the
// same production line would otherwise hash identically and see the same picture. With it, every
// install is its own.
//
// PRIVACY
//
// The signature never leaves the device. It is not sent to the server, not logged, not put in
// analytics. It is used only to pick colours and composition, inside this tab.
//
// COLOUR
//
// Palettes are built in OKLCH, the perceptual space, so a harmony that is "even" on paper is even
// to the eye. Chroma is low by design (a meditative field is muted, the way dusk is muted), warm
// hues get even less of it — saturated warmth is the activating end of the spectrum — and the base
// hue is weighted toward the blue–teal–violet arc where restful palettes live, while still letting
// a device land on dusk rose or moss now and then. Lightness is a fixed ladder so every palette
// has a true deep, a true glow and an even step between.

export type Harmony = 'analogous' | 'split' | 'triad' | 'tonal';

export interface VisualSignature {
  /** 32-bit seed for this device. Mixed with the programme seed; never displayed. */
  seed: number;
  harmony: Harmony;
  /** Base hue in degrees (OKLCH). */
  hue: number;
  /** Five sRGB colours, deep → glow, each 0..1. */
  palette: [number, number, number][];
  /** Accent for creatures/light (still muted). */
  accent: [number, number, number];
  /** -1..1 horizontal bias for where the scene's light sits. */
  lightX: number;
  /** 0..1 how the scene is composed: low = horizon sits low, high = it sits high. */
  horizon: number;
  /** Width/height of this screen; portrait screens get taller compositions. */
  aspect: number;
  /** 0..1 a per-device variation knob shaders read for creature species, ridge shapes, etc. */
  variant: number;
  /** Detail budget from the device: 0 low, 1 medium, 2 high. */
  detail: 0 | 1 | 2;
}

const SALT_KEY = 'plajah.endlessHour.deviceSalt';

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Murmur3 finaliser — spreads a weak hash's bits so neighbouring devices don't get neighbouring palettes. */
function fmix(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function readSalt(): string {
  try {
    let s = localStorage.getItem(SALT_KEY);
    if (!s) {
      const a = new Uint32Array(2);
      crypto.getRandomValues(a);
      s = a[0].toString(36) + a[1].toString(36);
      localStorage.setItem(SALT_KEY, s);
    }
    return s;
  } catch {
    return 'nosalt';
  }
}

export function deviceSeed(): number {
  if (typeof window === 'undefined') return 0x2545f491;
  const nav = navigator as Navigator & { deviceMemory?: number };
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* */ }
  const traits = [
    navigator.userAgent,
    screen.width, screen.height, screen.colorDepth,
    window.devicePixelRatio,
    nav.deviceMemory ?? '?',
    navigator.hardwareConcurrency ?? '?',
    navigator.maxTouchPoints ?? 0,
    navigator.language,
    tz,
    readSalt(),
  ].join('|');
  return fmix(fnv1a(traits));
}

/** A tiny deterministic PRNG so every derived value comes from the one seed. */
function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── OKLCH → sRGB ─────────────────────────────────────────────────────────────

function oklchToSrgb(L: number, C: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const enc = (x: number) => {
    const c = Math.max(0, Math.min(1, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

/** How warm a hue is, 0 (cool) .. 1 (red/orange). Warm hues get less chroma. */
function warmthOf(h: number): number {
  // Angular distance from 40° (orange), 0..180. Fully warm at 0, neutral from 120° away.
  const d = Math.abs(((h - 40 + 540) % 360) - 180);
  return Math.max(0, 1 - d / 120);
}

function chromaFor(h: number, base: number): number {
  return base * (1 - 0.45 * warmthOf(h));
}

/** The base hue, weighted toward the restful blue–teal–violet arc (≈170–310°) three times in four. */
function pickHue(r: () => number): number {
  if (r() < 0.75) return 170 + r() * 140;
  return r() * 360;
}

/** Lightness ladder: deep, shadow, mid, light, glow. */
const LADDER = [0.17, 0.29, 0.45, 0.66, 0.86];

export function buildPalette(seed: number): Pick<VisualSignature, 'harmony' | 'hue' | 'palette' | 'accent'> {
  const r = mulberry32(seed ^ 0x9e3779b9);
  const hue = pickHue(r);
  const harmonies: Harmony[] = ['analogous', 'analogous', 'split', 'tonal', 'triad'];
  const harmony = harmonies[Math.floor(r() * harmonies.length)];
  // Hue offsets for the five ladder steps. Partner hues (split/triad) sit on one mid step only,
  // and take whichever side of the wheel is cooler — a warm partner on a dark field reads as
  // olive or brown, which is muddy rather than restful.
  const coolerSide = (off: number) => (warmthOf((hue + off + 360) % 360) <= warmthOf((hue - off + 360) % 360) ? off : -off);
  const spread: Record<Harmony, number[]> = {
    analogous: [-24, -12, 0, 14, 28],
    split: [0, -8, 0, coolerSide(150), 6],
    triad: [0, -8, 0, coolerSide(120), 6],
    tonal: [-6, -3, 0, 3, 6],
  };
  // Mid tones carry the most colour; deep and glow are nearly neutral, as in real low light.
  const chromaStep = [0.06, 0.095, 0.125, 0.095, 0.045];
  const palette = LADDER.map((L, i) => {
    const h = (hue + spread[harmony][i] + 360) % 360;
    // Partners are quieter than the base so the harmony is a hint, not a clash.
    const partner = i === 3 && (harmony === 'split' || harmony === 'triad');
    return oklchToSrgb(L, chromaFor(h, chromaStep[i] * (partner ? 0.75 : 1)), h);
  }) as [number, number, number][];
  // Accent: the bioluminescent/creature light. Opposite-ish but cool-biased.
  const accHue = (hue + (r() < 0.5 ? 40 : -40) + 360) % 360;
  const accent = oklchToSrgb(0.80, chromaFor(accHue, 0.10), accHue);
  return { harmony, hue, palette, accent };
}

let cached: VisualSignature | null = null;

export function visualSignature(detail?: 0 | 1 | 2): VisualSignature {
  if (cached && (detail === undefined || cached.detail === detail)) return cached;
  const seed = deviceSeed();
  const r = mulberry32(seed);
  const aspect = typeof window !== 'undefined' ? (window.innerWidth || 16) / Math.max(1, window.innerHeight || 9) : 16 / 9;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 4 : 4;
  const guessed: 0 | 1 | 2 = cores >= 8 ? 2 : cores >= 4 ? 1 : 0;
  cached = {
    seed,
    ...buildPalette(seed),
    lightX: r() * 1.4 - 0.7,
    horizon: 0.3 + r() * 0.4,
    aspect,
    variant: r(),
    detail: detail ?? guessed,
  };
  return cached;
}

/** Testing hook: forget the cached signature (e.g. after a resize to a new orientation). */
export function resetVisualSignature(): void { cached = null; }

const f = (x: number) => (Number.isFinite(x) ? x : 0).toFixed(4);
const v3 = (c: [number, number, number]) => `vec3(${f(c[0])},${f(c[1])},${f(c[2])})`;

/**
 * GLSL constants for a signature, prepended to a scene's source.
 *
 * Constants rather than uniforms because ShaderLayer's contract is fixed at four params, and these
 * never change for the life of a layer. The program cache keys on the full source, so each device
 * compiles its own variant once and reuses it.
 */
export function signatureGlsl(sig: VisualSignature, mixSeed = 0): string {
  const s = fmix((sig.seed ^ mixSeed) >>> 0);
  return `
const vec3 PAL0 = ${v3(sig.palette[0])};
const vec3 PAL1 = ${v3(sig.palette[1])};
const vec3 PAL2 = ${v3(sig.palette[2])};
const vec3 PAL3 = ${v3(sig.palette[3])};
const vec3 PAL4 = ${v3(sig.palette[4])};
const vec3 ACCENT = ${v3(sig.accent)};
const float DSEED = ${f((s % 100000) / 1000)};
const float DLIGHTX = ${f(sig.lightX)};
const float DHORIZON = ${f(sig.horizon)};
const float DVARIANT = ${f(sig.variant)};
const float DASPECT = ${f(sig.aspect)};
const int DDETAIL = ${sig.detail};
`;
}
