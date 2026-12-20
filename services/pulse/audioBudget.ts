// Pulse 8.3 — Adaptive Multi-Chip & Smart TV Audio Budget Ladder (spec §4.4).
//
// Android Smart TVs, Google TV sticks, Tizen TVs and budget phones cannot run 4–5 concurrent
// Rust/WASM AudioWorklets offline faster than real-time. Desktop GPUs/CPUs and high-end boxes
// (Nvidia Shield, Apple TV, Windows app) can. Rather than guessing by user-agent, Pulse starts
// conservatively on TV/low tiers and *measures* every phrase render ratio (`ms / audioMs`),
// stepping smoothly down the ladder so playback NEVER drops a beat:
//
//   • 'studio'    — All active Plajah Rust/WASM synths (BAJO/ONDA/AURA/VOLTA/LYRA/VELA) +
//                   Airwindows WASM + MEKA + The Pressing MasteringChain.
//   • 'tv-hybrid' — Hero bass seat on real Plajah BAJO WASM + high-end native C++ Web Audio EDM
//                   synths for polyphonic layers + MEKA + The Pressing MasteringChain (no Airwindows
//                   worklet overhead). Great for Intel iGPUs, mid laptops, Nvidia Shield & phones.
//   • 'tv-fast'   — 100% pure native C++ Web Audio EDM engine (`tvSynth.ts`) + MEKA buffers +
//                   The Pressing MasteringChain. Zero AudioWorklets, <15 MB RAM, prints a 4-bar
//                   mastered EDM phrase in ~100–250 ms on Android Smart TVs & TV sticks!
//
// Pure core (except optional localStorage/env helpers) so every transition is unit-tested.

import type { PerfTier } from '../tvPerformance';

export type PulseAudioTier = 'studio' | 'tv-hybrid' | 'tv-fast';

export interface AudioBudgetEnv {
  perfTier: PerfTier;
  isTV: boolean;
  isAndroid?: boolean;
  hasAudioWorklet?: boolean;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  /** An Android phone/tablet on flagship silicon (Snapdragon 8 Gen 2+, Dimensity 9000+, Tensor G3+)
   *  with 8 GB+ RAM and WebAssembly SIMD: strong enough to start on the real WASM instruments. */
  strongMobile?: boolean;
}

export interface AudioTierCapabilities {
  tier: PulseAudioTier;
  label: string;
  /** Which seats run on Plajah Rust/WASM AudioWorklets ('all' | 'hero' = bass + featured synth | 'none'). */
  wasmSeats: 'all' | 'hero' | 'none';
  /** Whether Airwindows WASM bus saturator runs in the offline chain. */
  useAirwindows: boolean;
  /** Whether Plajah native FxChainHost per-seat & drum bus FX inserts run (fast C++ Web Audio). */
  usePlajahFxRack: boolean;
  /** Offline render sample rate (44100 desktop/hybrid, 32000 or 44100 TV). */
  sampleRate: number;
  /** Number of 4-bar slices to pre-buffer ahead. */
  lookaheadSlices: number;
  /** WebGL canvas resolution scale multiplier (saves Smart TV GPU fill-rate). */
  gpuScale: number;
  /** Whether CSS backdrop-filter blur is safe on this tier. */
  allowBackdropBlur: boolean;
  /** Target visual FPS cap (60 desktop, 30 low-end Smart TV). */
  targetFps: number;
}

export const AUDIO_TIER_SPECS: Record<PulseAudioTier, AudioTierCapabilities> = {
  studio: {
    tier: 'studio',
    label: 'Studio Master',
    wasmSeats: 'all',
    useAirwindows: true,
    usePlajahFxRack: true,
    sampleRate: 44100,
    lookaheadSlices: 3,
    gpuScale: 0.78,
    allowBackdropBlur: true,
    targetFps: 60,
  },
  'tv-hybrid': {
    tier: 'tv-hybrid',
    label: 'Chora WASM',
    wasmSeats: 'all',
    useAirwindows: false,
    usePlajahFxRack: true,
    sampleRate: 44100,
    lookaheadSlices: 3,
    gpuScale: 0.62,
    allowBackdropBlur: false,
    targetFps: 50,
  },
  'tv-fast': {
    tier: 'tv-fast',
    label: 'TV Native',
    wasmSeats: 'none',
    useAirwindows: false,
    usePlajahFxRack: false,
    sampleRate: 44100,
    lookaheadSlices: 3,
    gpuScale: 0.44,
    allowBackdropBlur: false,
    targetFps: 30,
  },
};

const TIER_ORDER: PulseAudioTier[] = ['studio', 'tv-hybrid', 'tv-fast'];
/** Clean, fast phrase renders in a row before Auto climbs back a tier. */
export const CLIMB_AFTER_CLEAN = 4;
/** Most clean phrases a climb can wait for after repeated failed climbs (about 8 minutes). */
export const CLIMB_NEED_MAX = 64;

/**
 * Pick the safe provisional starting tier before the first phrase is timed.
 * Guarantees zero-dropout faster-than-real-time printing on Smart TVs, Android, and laptops:
 *   • Smart TVs / Android / low-tier WebViews start directly on 'tv-fast' (~150ms per 4 bars).
 *   • Desktop & high-tier devices start on 'tv-hybrid' (real Plajah BAJO WASM + Native C++ EDM
 *     synths + MEKA + The Pressing), which prints 4 bars in ~1-2s with zero audio-thread stalls.
 *   • Full 'studio' (all WASM synths + Airwindows) is selectable in the deck or via `?tier=studio`.
 */
export function provisionalAudioTier(env: AudioBudgetEnv): PulseAudioTier {
  if (env.hasAudioWorklet === false) return 'tv-fast';
  if (env.perfTier === 'low') return 'tv-fast';
  if (env.isTV) return 'tv-fast';
  // Flagship Android starts on the real instruments; the Auto ladder still steps it down (and
  // remembers that) if a phrase prints too slowly or the phone heats up.
  if (env.isAndroid && env.strongMobile) return 'tv-hybrid';
  if (env.isAndroid) return 'tv-fast';
  if (env.perfTier === 'medium') return 'tv-hybrid';
  if (typeof env.deviceMemory === 'number' && env.deviceMemory <= 4) return 'tv-hybrid';
  if (typeof env.hardwareConcurrency === 'number' && env.hardwareConcurrency <= 4) return 'tv-hybrid';
  // A capable computer starts at Hybrid. Full Studio renders slower than real time on a strong
  // desktop (measured 1.1-1.2x on a 22-core PC, 2026-12-04), so live playback can't use it:
  // it is for offline renders and the deck's manual pick.
  return 'tv-hybrid';
}

/**
 * A computer strong enough to play Studio songs from a render-ahead buffer (services/fast/
 * pulseBroadcast.ts): Studio with the live pad renders at about 0.9x real time on a strong desktop,
 * so a song is printed ahead of its air time while the Hybrid songs between refill the buffer.
 */
export function canBufferStudio(env: AudioBudgetEnv): boolean {
  if (env.hasAudioWorklet === false || env.isTV || env.isAndroid) return false;
  if (env.perfTier === 'low' || env.perfTier === 'medium') return false;
  if (typeof env.deviceMemory === 'number' && env.deviceMemory <= 4) return false;
  if (typeof env.hardwareConcurrency === 'number' && env.hardwareConcurrency < 8) return false;
  return true;
}

/** Where Auto starts. Computers try the best sound every session (a slow moment last time must
 *  not stick); TVs and phones start where they last settled, so they never stall on a cold start. */
export function startingPulseTier(env: AudioBudgetEnv): PulseAudioTier {
  const fresh = provisionalAudioTier(env);
  // Phones keep where they last settled, so a flagship that had to step down doesn't re-stall.
  if (fresh !== 'tv-fast' && !env.strongMobile) return fresh;
  return readStoredPulseTier() ?? fresh;
}

export interface BudgetSampleResult {
  tier: PulseAudioTier;
  changed: boolean;
  ratio: number;
  reason: string;
}

/**
 * Self-measuring adaptive audio budget controller.
 * Records real `renderMs / audioMs` after every printed phrase:
 *   • If a render exceeds `stepDownRatio` (0.78x real-time — meaning we risk falling behind the
 *     broadcast clock!) it steps down immediately at the next phrase boundary.
 *   • If an error / WASM failure occurs, drops straight to `tv-fast` so music never stops.
 *   • Remembers the measured winning tier per device (opt-in persistence callback).
 */
export class PulseAudioBudget {
  private current: PulseAudioTier;
  private locked: boolean;
  private slowStrikes = 0;
  private cleanCount = 0;
  /** Clean phrases needed before the next climb. Doubles each time a climb fails (the tier it
   *  climbed to printed too slowly again), so a computer that can't hold a tier stops bouncing
   *  back to it every few phrases: each bounce was a stall on air. */
  private climbNeed = CLIMB_AFTER_CLEAN;
  private climbedTo: PulseAudioTier | null = null;
  private readonly onPersist?: (tier: PulseAudioTier) => void;

  constructor(
    initialTier: PulseAudioTier,
    opts: { locked?: boolean; onPersist?: (tier: PulseAudioTier) => void } = {},
  ) {
    this.current = initialTier;
    this.ceiling = initialTier;
    this.locked = Boolean(opts.locked);
    this.onPersist = opts.onPersist;
  }

  get tier(): PulseAudioTier {
    return this.current;
  }

  get spec(): AudioTierCapabilities {
    return AUDIO_TIER_SPECS[this.current];
  }

  /** The best tier Auto may climb back to. */
  private ceiling: PulseAudioTier;

  setManualTier(tier: PulseAudioTier | 'auto', autoFallback: PulseAudioTier): void {
    if (tier === 'auto') {
      this.locked = false;
      this.current = autoFallback;
      this.ceiling = autoFallback;
      this.slowStrikes = 0;
      this.cleanCount = 0;
      this.climbNeed = CLIMB_AFTER_CLEAN;
      this.climbedTo = null;
    } else {
      this.locked = true;
      this.current = tier;
    }
  }

  /** Report a completed phrase render time vs musical duration. */
  recordRender(renderMs: number, audioSec: number): BudgetSampleResult {
    const audioMs = Math.max(250, audioSec * 1000);
    const ratio = renderMs / audioMs;

    if (this.locked) {
      return { tier: this.current, changed: false, ratio, reason: 'manual-lock' };
    }

    // Smart step-down: never demote desktop permanently on a single cold-cache warm-up spike.
    // Step down immediately only if a slice genuinely risks falling behind real-time (>= 0.90x),
    // or after 2 consecutive sustained slow renders (>= 0.70x).
    if (ratio >= 0.90 || (ratio >= 0.70 && ++this.slowStrikes >= 2)) {
      this.slowStrikes = 0;
      this.cleanCount = 0;
      if (this.climbedTo === this.current) this.climbNeed = Math.min(CLIMB_NEED_MAX, this.climbNeed * 2);
      this.climbedTo = null;
      const idx = TIER_ORDER.indexOf(this.current);
      if (idx < TIER_ORDER.length - 1) {
        this.current = TIER_ORDER[idx + 1];
        this.onPersist?.(this.current);
        return {
          tier: this.current,
          changed: true,
          ratio,
          reason: `render ratio ${ratio.toFixed(2)}x exceeded budget → stepped down to ${this.current}`,
        };
      }
      return { tier: this.current, changed: false, ratio, reason: 'already-at-fastest-tier' };
    }

    if (ratio < 0.62) {
      this.slowStrikes = Math.max(0, this.slowStrikes - 1);
      this.cleanCount++;
    }
    // Headroom for a few phrases in a row: climb back one tier (never above where Auto started).
    // It used to take 10 clean phrases (well over a minute of the cheap engine) after one slow spike.
    const idx = TIER_ORDER.indexOf(this.current);
    if (ratio < 0.35 && this.cleanCount >= this.climbNeed && idx > TIER_ORDER.indexOf(this.ceiling)) {
      this.cleanCount = 0;
      this.current = TIER_ORDER[idx - 1];
      this.climbedTo = this.current;
      this.onPersist?.(this.current);
      return { tier: this.current, changed: true, ratio, reason: `render ratio ${ratio.toFixed(2)}x with headroom → stepped back up to ${this.current}` };
    }
    return { tier: this.current, changed: false, ratio, reason: 'within-budget' };
  }

  /** Immediate failover to pure native C++ DSP if AudioWorklet / WASM fails on a TV WebView. */
  reportWasmFailure(): PulseAudioTier {
    this.current = 'tv-fast';
    this.onPersist?.(this.current);
    return this.current;
  }
}

// Bumped to v6 (real-measurement-only Auto tier + SIMD Chorus/Flanger -> locked Parallel Chora WASM!).
const STORAGE_KEY = 'plajah:pulseAudioTier:v7';

export function readStoredPulseTier(): PulseAudioTier | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'studio' || v === 'tv-hybrid' || v === 'tv-fast') return v;
  } catch { /* SSR / restricted WebView */ }
  return null;
}

export function writeStoredPulseTier(tier: PulseAudioTier): void {
  try {
    localStorage.setItem(STORAGE_KEY, tier);
  } catch { /* ignore */ }
}

/** Detect Android TV / Fire TV / Google TV / Tizen / webOS / Android mobile environment safely. */
export function detectDeviceAudioEnv(perfTier: PerfTier): AudioBudgetEnv {
  if (typeof navigator === 'undefined') {
    return { perfTier, isTV: false, hasAudioWorklet: true };
  }
  const ua = navigator.userAgent || '';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isTV =
    /AFT|Android TV|GoogleTV|BRAVIA|SmartTV|Tizen|Web0S|webOS|CrKey|Roku|SHIELD|MIBOX|Chromecast/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua) && typeof window !== 'undefined' && window.innerWidth >= 960 && (nav.maxTouchPoints ?? 0) === 0);
  const isAndroid = /Android/i.test(ua);
  const hasAudioWorklet =
    typeof OfflineAudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    typeof WebAssembly !== 'undefined';

  return {
    perfTier,
    isTV,
    isAndroid,
    hasAudioWorklet,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    strongMobile: isAndroid && !isTV && hasAudioWorklet && simdOk() && isFlagshipAndroidSilicon(readAndroidHardware()),
  };
}

interface InjectedAndroidHardware {
  socModel?: string; socManufacturer?: string; hardware?: string; gpuRenderer?: string; totalMemMb?: number;
}

/** The SoC snapshot the Plajah APK injects (PlajahGameRuntimePlugin.kt). Absent in plain Chrome. */
function readAndroidHardware(): InjectedAndroidHardware | null {
  if (typeof window === 'undefined') return null;
  const hw = (window as unknown as { __plajahAndroidHardware?: InjectedAndroidHardware }).__plajahAndroidHardware;
  return hw && typeof hw === 'object' ? hw : null;
}

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
function simdOk(): boolean {
  try { return typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD_PROBE); } catch { return false; }
}

/** Snapdragon 8 Gen 2 and newer (SM855x+, Adreno 740+/8xx), MediaTek Dimensity 9000+ (MT698x/699x),
 *  Google Tensor G3+, Samsung Exynos 2400+ — with at least 8 GB of RAM. 8 Gen 1 and older throttle
 *  too hard for sustained WASM synthesis and stay on TV Native. */
export function isFlagshipAndroidSilicon(hw: InjectedAndroidHardware | null): boolean {
  if (!hw) return false;
  if (typeof hw.totalMemMb === 'number' && hw.totalMemMb < 7200) return false;
  const s = `${hw.socModel ?? ''} ${hw.socManufacturer ?? ''} ${hw.hardware ?? ''} ${hw.gpuRenderer ?? ''}`.toLowerCase();
  return /\bsm8(5[5-9]|[6-9]\d)\d\b|adreno[^0-9]*(7[4-9]\d|8\d\d)|snapdragon\s*8\s*(gen\s*[2-9]|elite)|\bmt69(8|9)\d\b|dimensity\s*9\d{3}|tensor\s*g[3-9]|\bzuma|\blaguna|exynos\s*2[4-9]\d\d|\bs5e99[4-9]\d\b/.test(s);
}
