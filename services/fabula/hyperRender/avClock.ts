// ═══════════════════════════════════════════════════════════════════════════
// avClock — Rational Frame- & Sample-Accurate Master Clock for Fabula.
//
// Shared by BOTH live timeline playback AND offline HyperRender export so
// monitor playback and exported MP4/MOV files agree to the exact video frame
// and audio sample — with zero cumulative floating-point drift across multi-
// hour timelines and full acoustic output-latency compensation.
// ═══════════════════════════════════════════════════════════════════════════

export interface RationalRate {
  /** Exact integer numerator (e.g. 24000 for 23.976, 30000 for 29.97, 60 for 60). */
  num: number;
  /** Exact integer denominator (e.g. 1001 for NTSC drop-rate, 1 for integer rates). */
  den: number;
}

const KNOWN_RATIONALS: Array<{ approx: number; rate: RationalRate }> = [
  { approx: 23.976, rate: { num: 24000, den: 1001 } },
  { approx: 24,     rate: { num: 24,    den: 1 } },
  { approx: 25,     rate: { num: 25,    den: 1 } },
  { approx: 29.97,  rate: { num: 30000, den: 1001 } },
  { approx: 30,     rate: { num: 30,    den: 1 } },
  { approx: 48,     rate: { num: 48,    den: 1 } },
  { approx: 50,     rate: { num: 50,    den: 1 } },
  { approx: 59.94,  rate: { num: 60000, den: 1001 } },
  { approx: 60,     rate: { num: 60,    den: 1 } },
  { approx: 119.88, rate: { num: 120000, den: 1001 } },
  { approx: 120,    rate: { num: 120,   den: 1 } },
];

/** Convert a numeric or string frame rate ('29.97', '30000/1001', 23.976, 60) to exact rational. */
export function toRationalRate(fps: number | string | RationalRate | undefined | null): RationalRate {
  if (fps && typeof fps === 'object' && 'num' in fps && 'den' in fps) {
    const num = Math.max(1, Math.round(fps.num));
    const den = Math.max(1, Math.round(fps.den));
    return { num, den };
  }
  if (typeof fps === 'string') {
    const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(fps);
    if (m) return { num: Math.max(1, +m[1]), den: Math.max(1, +m[2]) };
    const parsed = Number(fps);
    if (Number.isFinite(parsed) && parsed > 0) return toRationalRate(parsed);
    return { num: 30, den: 1 };
  }
  const v = Number(fps);
  if (!Number.isFinite(v) || v <= 0) return { num: 30, den: 1 };
  const clamped = Math.min(240, Math.max(1, v));
  // Check exact integer match first so 24 / 30 / 60 / 120 never get snapped to NTSC drop rates!
  if (Math.abs(clamped - Math.round(clamped)) < 1e-4) {
    return { num: Math.round(clamped), den: 1 };
  }
  // Pick the closest known rational rate (0.04% tolerance cleanly separates 23.976/29.97/59.94/119.88 from integer rates).
  let best: { rate: RationalRate; relErr: number } | null = null;
  for (const k of KNOWN_RATIONALS) {
    const relErr = Math.abs(clamped - k.approx) / k.approx;
    if (relErr <= 0.0006 && (!best || relErr < best.relErr)) {
      best = { rate: k.rate, relErr };
    }
  }
  if (best) return best.rate;
  return { num: Math.round(clamped * 1000), den: 1000 };
}

/** Exact floating-point frames per second for a rational rate. */
export function rationalFps(rate: RationalRate): number {
  return rate.num / rate.den;
}

/** Exact timeline seconds for frame index `frame` (zero cumulative rounding error). */
export function frameToSeconds(frame: number, fps: number | RationalRate): number {
  const r = toRationalRate(fps);
  return (Math.max(0, Math.floor(frame)) * r.den) / r.num;
}

/** Exact integer microsecond timestamp + duration for WebCodecs VideoFrame (drift-free). */
export function frameToMicroseconds(frame: number, fps: number | RationalRate): { timestamp: number; duration: number } {
  const r = toRationalRate(fps);
  const f = Math.max(0, Math.floor(frame));
  // Use BigInt so 10-hour 120fps timelines never overflow 53-bit safe integer precision.
  const num = BigInt(r.num);
  const den = BigInt(r.den);
  const ts = Number((BigInt(f) * den * 1_000_000n + num / 2n) / num);
  const next = Number((BigInt(f + 1) * den * 1_000_000n + num / 2n) / num);
  return { timestamp: ts, duration: Math.max(1, next - ts) };
}

/** Exact frame index corresponding to timeline time `seconds` (with tiny epsilon against boundary jitter). */
export function secondsToFrame(seconds: number, fps: number | RationalRate): number {
  const r = toRationalRate(fps);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(0, Math.floor((seconds * r.num) / r.den + 1e-7));
}

/** Quantize any timeline time in seconds to the nearest audio sample boundary (sample-accurate scheduling). */
export function quantizeToSample(seconds: number, sampleRate = 48000): number {
  const sr = Math.max(8000, Math.round(sampleRate));
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.round(seconds * sr) / sr;
}

/** Exact integer audio sample index for a video frame index. */
export function frameToAudioSample(frame: number, fps: number | RationalRate, sampleRate = 48000): number {
  const r = toRationalRate(fps);
  const sr = BigInt(Math.max(8000, Math.round(sampleRate)));
  const f = BigInt(Math.max(0, Math.floor(frame)));
  const num = BigInt(r.num);
  const den = BigInt(r.den);
  return Number((f * den * sr + num / 2n) / num);
}

/** Exact video frame index corresponding to an audio hardware sample position. */
export function audioSampleToFrame(sampleIndex: number, fps: number | RationalRate, sampleRate = 48000): number {
  const r = toRationalRate(fps);
  const sr = BigInt(Math.max(8000, Math.round(sampleRate)));
  const s = BigInt(Math.max(0, Math.floor(sampleIndex)));
  const num = BigInt(r.num);
  const den = BigInt(r.den);
  return Number((s * num) / (den * sr));
}

export interface AudioClockReading {
  /** Raw AudioContext.currentTime (scheduling clock). */
  contextTime: number;
  /** Acoustic presentation time actually leaving the DAC/speakers (seconds). */
  presentationTime: number;
  /** Measured total output latency subtracted (seconds, clamped >= 0). */
  outputLatencySec: number;
  /** Sample rate of the audio device (Hz). */
  sampleRate: number;
  /** True when Web Audio getOutputTimestamp() provided hardware-correlated timing. */
  hardwareCorrelated: boolean;
}

/**
 * Compute the acoustic presentation time of an AudioContext.
 *
 * Why this matters for A/V sync:
 * `ctx.currentTime` leads the physical speakers by `baseLatency + outputLatency`
 * (typically 15–80 ms on Windows WASAPI/Bluetooth/USB interfaces — 1 to 5 video frames!).
 * Subtracting the measured output latency locks displayed video frames directly to the
 * sound wave leaving the speakers rather than the internal render-ahead buffer.
 */
export function readAcousticAudioClock(
  ctx: Pick<AudioContext, 'currentTime' | 'sampleRate'> & {
    baseLatency?: number;
    outputLatency?: number;
    getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
  },
  nowPerfMs?: number,
): AudioClockReading {
  const sr = ctx.sampleRate || 48000;
  const raw = Math.max(0, ctx.currentTime || 0);
  const baseLat = Number.isFinite(ctx.baseLatency) ? Math.max(0, ctx.baseLatency!) : 0;
  const outLat = Number.isFinite(ctx.outputLatency) ? Math.max(0, ctx.outputLatency!) : 0;
  const reportedLatency = Math.min(0.5, baseLat + outLat);

  // Prefer hardware-correlated getOutputTimestamp() when the browser provides a valid pair.
  if (typeof ctx.getOutputTimestamp === 'function') {
    try {
      const ts = ctx.getOutputTimestamp();
      if (
        ts &&
        typeof ts.contextTime === 'number' &&
        ts.contextTime > 0 &&
        typeof ts.performanceTime === 'number' &&
        ts.performanceTime > 0
      ) {
        const perfNow = nowPerfMs ?? (typeof performance !== 'undefined' ? performance.now() : ts.performanceTime);
        const deltaSec = Math.max(-0.1, Math.min(0.25, (perfNow - ts.performanceTime) / 1000));
        const acoustic = Math.max(0, ts.contextTime + deltaSec);
        // Guard against drivers returning stale/divergent output timestamps (> 500ms off).
        if (Math.abs(raw - acoustic) <= 0.5) {
          return {
            contextTime: raw,
            presentationTime: acoustic,
            outputLatencySec: Math.max(0, raw - acoustic),
            sampleRate: sr,
            hardwareCorrelated: true,
          };
        }
      }
    } catch {
      /* fall through to latency subtraction */
    }
  }

  return {
    contextTime: raw,
    presentationTime: Math.max(0, raw - reportedLatency),
    outputLatencySec: reportedLatency,
    sampleRate: sr,
    hardwareCorrelated: false,
  };
}

export interface AvSyncSnapshot {
  /** Timeline seconds at the audio scheduling plane. */
  scheduleTimeSec: number;
  /** Timeline seconds at the acoustic speaker plane (use this to select the exact video frame!). */
  presentationTimeSec: number;
  /** Exact rational video frame index at the presentation plane. */
  frameIndex: number;
  /** Exact integer audio sample index at the presentation plane. */
  sampleIndex: number;
  /** Output latency compensated (milliseconds). */
  compensatedLatencyMs: number;
  /** True if hardware output timestamps were available. */
  hardwareCorrelated: boolean;
}
