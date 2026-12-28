/**
 * realtimeAudioActing.ts — Zero-Latency Acoustic Formant Lip-Sync & Prosodic Acting Pipeline.
 *
 * Bridges real audio (live mic `AnalyserNode`, real-time PCM streams, or decoded TTS/recorded
 * clips via Claude's optimized `extractFormantTrack`) directly into `MetaHumanActingDirector`
 * and `FaceDriver` (`FaceMuscles` sticky-lip `mouthClose` + anatomically clamped `rigPose`):
 *
 *   • 4-Band Acoustic Formant Solver:
 *       - Round (`220–520 Hz`) → `mouthPucker` / `mouthFunnel` ("oo / oh")
 *       - Open F1 (`620–1150 Hz`) → `jawOpen` ("ah / aw")
 *       - Spread F2 (`1650–2750 Hz`) → `mouthStretch` / `mouthSmile` ("ee / eh")
 *       - Fricative (`3800–7200 Hz`) → `mouthUpperUp` / `mouthLowerDown` / subtle dental `tongueOut` ("s / f / th")
 *   • Bilabial Plosive / Nasal Closure Detection (`m / b / p`):
 *       Detects rapid voiced-onset / inter-syllabic energy dips and fires crisp `mouthClose` +
 *       `mouthPressLeft/Right` pulses so `FaceMuscles`' sticky-lip release pops naturally!
 *   • Pre-Phonation Breath Anticipation:
 *       Fires `triggeredPreBreath = true` on phrase onset after `>= 0.40 s` silence so the
 *       character visibly inhales before delivering a line.
 *   • Prosodic Emphasis Coupling:
 *       Generates syllabic stress brow lifts and subtle head-nod accents synced to vocal peaks.
 */

import {
  extractFormantTrack,
  rigPose,
  sampleFormantTrack,
  type FormantFrame,
  type FormantTrack,
} from '../head/faceRig';
import type { MetaHumanActingDirector } from './actingDirector';

export interface RealtimeSpeechActingFrame {
  /** Anatomically clamped ARKit 52 viseme + prosodic facial accent channels. */
  arkit: Record<string, number>;
  /** Normalized vocal energy envelope (`0..1`). */
  voiceEnergy: number;
  /** High-vs-low spectral brightness (`0..1`) for expressive vocal pitch/excitement coupling. */
  pitchBrightness: number;
  /** Bilabial lip-seal intensity (`0..1`) driving `mouthClose` & sticky-lip release. */
  bilabialClosure: number;
  /** Subtle prosodic head emphasis nod & turn (radians). */
  headBeatNod: { pitch: number; yaw: number };
  /** True on the frame a new spoken phrase begins after silence (triggers pre-speech breath!). */
  triggeredPreBreath: boolean;
  /** Gentle emotional arousal boost (`0..0.32`) derived from vocal projection intensity. */
  inferredArousalBoost: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Stateful, zero-DOM real-time acoustic lip-sync & prosodic acting processor.
 */
export class RealtimeAudioActingEngine {
  private envSmooth = 0;
  private prevEnv = 0;
  private silenceSec = 1.0;
  private bilabialPulse = 0;
  private clockSec = 0;
  private stressPeak = 0;

  // Scratch channel map reused cleanly
  private readonly rawCh: Record<string, number> = {};

  reset(): void {
    this.envSmooth = 0;
    this.prevEnv = 0;
    this.silenceSec = 1.0;
    this.bilabialPulse = 0;
    this.stressPeak = 0;
  }

  /**
   * Process a Web Audio `AnalyserNode.getByteFrequencyData()` buffer (0..255) at `sampleRate`.
   */
  processFrequencyBins(
    bins: ArrayLike<number>,
    sampleRate: number,
    dtSec: number,
    director?: MetaHumanActingDirector | null,
  ): RealtimeSpeechActingFrame {
    const n = bins.length;
    if (n === 0) return this.fromFormants({ level: 0, open: 0, round: 0, spread: 0, fric: 0 }, dtSec, director);
    const nyquist = sampleRate * 0.5;
    const hzPerBin = nyquist / n;

    const bandAvg = (loHz: number, hiHz: number): number => {
      const i0 = Math.max(0, Math.floor(loHz / hzPerBin));
      const i1 = Math.min(n - 1, Math.ceil(hiHz / hzPerBin));
      let sum = 0, cnt = 0;
      for (let i = i0; i <= i1; i++) { sum += bins[i] / 255; cnt++; }
      return cnt ? sum / cnt : 0;
    };

    const round = clamp01(bandAvg(220, 520) * 1.45);
    const open = clamp01(bandAvg(620, 1150) * 1.65);
    const spread = clamp01(bandAvg(1650, 2750) * 1.85);
    const fric = clamp01(bandAvg(3800, Math.min(7200, nyquist * 0.92)) * 2.1);
    const rawLevel = clamp01(open * 0.42 + round * 0.28 + spread * 0.20 + fric * 0.14);

    return this.fromFormants({ level: rawLevel, open, round, spread, fric }, dtSec, director);
  }

  /**
   * Process a decoded PCM audio buffer directly into a reusable `FormantTrack` using Claude's
   * fast Hann-windowed `extractFormantTrack`, ready for sample-accurate playback.
   */
  analyzePcmBuffer(samples: Float32Array, sampleRate: number, fps = 100): FormantTrack {
    return extractFormantTrack(samples, sampleRate, fps);
  }

  /**
   * Evaluate a pre-extracted `FormantTrack` at playback time `timeSec` with look-ahead compensation.
   */
  stepFormantTrack(
    track: FormantTrack,
    timeSec: number,
    dtSec: number,
    director?: MetaHumanActingDirector | null,
    lookAheadSec = 0.045,
  ): RealtimeSpeechActingFrame {
    const f = sampleFormantTrack(track, Math.max(0, timeSec + lookAheadSec));
    return this.fromFormants(f, dtSec, director);
  }

  /**
   * Core acoustic formant + bilabial closure + prosodic acting mapper.
   */
  fromFormants(
    f: FormantFrame,
    dtRaw: number,
    director?: MetaHumanActingDirector | null,
  ): RealtimeSpeechActingFrame {
    const dt = Math.max(1 / 240, Math.min(0.1, Number.isFinite(dtRaw) ? dtRaw : 1 / 60));
    this.clockSec += dt;

    const lvl = clamp01(f.level);
    const attack = lvl > this.envSmooth ? 26 : 14;
    this.prevEnv = this.envSmooth;
    this.envSmooth += (lvl - this.envSmooth) * (1 - Math.exp(-attack * dt));

    // Pre-phonation breath trigger on fresh phrase onset after >= 0.40 s pause
    let triggeredPreBreath = false;
    if (this.envSmooth < 0.045) {
      this.silenceSec += dt;
    } else {
      if (this.silenceSec >= 0.40 && this.prevEnv < 0.06 && this.envSmooth >= 0.08) {
        triggeredPreBreath = true;
        director?.triggerPrePhonationBreath(0.24);
      }
      this.silenceSec = 0;
    }

    // Detect bilabial plosive / nasal closure transitions (m / b / p: sudden low-open, high-murmur occlusion)
    const slope = (this.envSmooth - this.prevEnv) / dt;
    const rawDrop = this.prevEnv - lvl;
    if (lvl < 0.32 && (this.envSmooth > 0.04 || lvl > 0.04) && f.round > f.open * 1.15 && (Math.abs(slope) > 0.8 || rawDrop > 0.14)) {
      this.bilabialPulse = Math.max(this.bilabialPulse, clamp01(0.55 + Math.max(Math.abs(slope) * 0.16, rawDrop * 0.85)));
    }
    this.bilabialPulse *= Math.exp(-16 * dt);
    const bilabialClosure = clamp01(this.bilabialPulse);

    // Syllabic vocal stress envelope for brow accents & subtle head emphasis nods
    const risingStress = Math.max(0, slope * 0.22) * this.envSmooth;
    this.stressPeak = Math.max(this.stressPeak * Math.exp(-7 * dt), clamp01(risingStress + Math.max(0, this.envSmooth - 0.55)));

    const pitchBrightness = clamp01((f.spread * 0.6 + f.fric * 0.4) / Math.max(0.18, f.round + f.open + f.spread + f.fric));
    const emoBoost = director ? (0.65 + director.config.intensity * 0.45) : 1.0;

    // Clear reusable scratch map
    for (const k of Object.keys(this.rawCh)) delete this.rawCh[k];

    if (this.envSmooth > 0.025 || bilabialClosure > 0.05) {
      const openAmt = clamp01(f.open * 0.78 + this.envSmooth * 0.28);
      // Jaw opens on F1 vowels; during bilabial occlusion (`m/b/p`), hold a subtle jaw drop sealed shut by
      // `mouthClose` + `mouthPress` so `rigPose` (`mouthClose <= jawOpen`) preserves authentic sticky-lip release!
      const vowelJaw = openAmt * (1 - bilabialClosure * 0.80) * 0.68;
      this.rawCh.jawOpen = clamp01(Math.max(vowelJaw, bilabialClosure * 0.46));
      this.rawCh.mouthClose = clamp01(bilabialClosure * 0.46);
      this.rawCh.mouthPressLeft = clamp01(bilabialClosure * 0.52);
      this.rawCh.mouthPressRight = clamp01(bilabialClosure * 0.52);

      // Lip rounding ("oo / oh")
      this.rawCh.mouthFunnel = clamp01(f.round * 0.64 * (1 - bilabialClosure * 0.5));
      this.rawCh.mouthPucker = clamp01(f.round * 0.46 * (1 - f.spread * 0.55));

      // Lip spread ("ee / eh")
      this.rawCh.mouthStretchLeft = clamp01(f.spread * 0.42);
      this.rawCh.mouthStretchRight = clamp01(f.spread * 0.42);

      // Fricative / dental articulation ("s / f / v / th")
      this.rawCh.mouthUpperUpLeft = clamp01(f.fric * 0.34);
      this.rawCh.mouthUpperUpRight = clamp01(f.fric * 0.34);
      this.rawCh.mouthLowerDownLeft = clamp01((f.fric * 0.28 + openAmt * 0.18) * (1 - bilabialClosure * 0.7));
      this.rawCh.mouthLowerDownRight = clamp01((f.fric * 0.28 + openAmt * 0.18) * (1 - bilabialClosure * 0.7));
      if (f.fric > 0.45 && openAmt > 0.12 && openAmt < 0.45) {
        this.rawCh.tongueOut = clamp01((f.fric - 0.45) * 0.35);
      }

      // Prosodic brow & cheek accents synchronized to vocal stress peaks
      const accent = this.stressPeak * emoBoost;
      this.rawCh.browInnerUp = clamp01(accent * (0.20 + pitchBrightness * 0.24));
      this.rawCh.browOuterUpLeft = clamp01(accent * 0.18);
      this.rawCh.browOuterUpRight = clamp01(accent * 0.18);
      this.rawCh.cheekSquintLeft = clamp01(f.spread * 0.18 * this.envSmooth);
      this.rawCh.cheekSquintRight = clamp01(f.spread * 0.18 * this.envSmooth);
    }

    const arkit: Record<string, number> = {};
    rigPose(this.rawCh, { yaw: 0, pitch: 0 }, arkit);

    // Subtle rhythmic head emphasis nod tied to vocal stress peaks
    const headBeatNod = {
      pitch: Math.round((this.stressPeak * 0.055 * Math.sin(this.clockSec * 5.2)) * 1000) / 1000,
      yaw: Math.round((this.envSmooth * 0.028 * Math.sin(this.clockSec * 2.3 + 0.6)) * 1000) / 1000,
    };

    return {
      arkit,
      voiceEnergy: Math.round(this.envSmooth * 1000) / 1000,
      pitchBrightness: Math.round(pitchBrightness * 1000) / 1000,
      bilabialClosure: Math.round(bilabialClosure * 1000) / 1000,
      headBeatNod,
      triggeredPreBreath,
      inferredArousalBoost: Math.round(clamp01(this.envSmooth * 0.26 + this.stressPeak * 0.12) * 1000) / 1000,
    };
  }
}
