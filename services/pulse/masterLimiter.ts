// Pulse 8.3 — transparent master limiter (docs/pulse/pulse-composition-plan.md §3.6, Phase 4).
//
// The master used a Web Audio DynamicsCompressor as its limiter (ratio 18, 2 ms attack, 70 ms
// release). With no real lookahead, it rides the gain inside each bass cycle: at 40–60 Hz a 70 ms
// release is barely two periods, so the low end modulates everything above it. That
// intermodulation is the "fog" over the mix. A mastering limiter looks ahead, ramps gain down
// before the peak arrives, and lets go slowly enough to stay out of the waveform.
//
// This one runs on the finished offline buffer (so the lookahead is free, with no latency):
//   1. true-peak detection — 4× oversampled with a windowed-sinc interpolator, stereo-linked;
//   2. the needed gain, held across a 5 ms lookahead window (sliding minimum);
//   3. a moving average over that window, so gain is already down when the peak lands;
//   4. program-dependent release: fast after an isolated transient, slow under sustained limiting.

const TAPS = 8; // per side; 16-tap windowed sinc per phase

const PHASES = (() => {
  const out: Float32Array[] = [];
  for (const frac of [0.25, 0.5, 0.75]) {
    const h = new Float32Array(TAPS * 2);
    let sum = 0;
    for (let k = 0; k < TAPS * 2; k++) {
      const x = k - (TAPS - 1) - frac;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / (TAPS + 0.5)); // Hann
      h[k] = sinc * w;
      sum += h[k];
    }
    for (let k = 0; k < h.length; k++) h[k] /= sum;
    out.push(h);
  }
  return out;
})();

/** Per-sample true-peak magnitude (max of the sample and three interpolated points after it). */
export function truePeakEnvelope(x: Float32Array): Float32Array {
  const n = x.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = Math.abs(x[i]);
    for (const h of PHASES) {
      let acc = 0;
      for (let k = 0; k < h.length; k++) {
        const j = i + k - (TAPS - 1);
        if (j >= 0 && j < n) acc += x[j] * h[k];
      }
      const a = Math.abs(acc);
      if (a > p) p = a;
    }
    out[i] = p;
  }
  return out;
}

export interface LimiterOptions {
  /** Ceiling in dBTP (default −1). */
  ceilingDb?: number;
  /** Lookahead in ms (default 5). */
  lookaheadMs?: number;
  /** Release after an isolated peak, ms (default 60). */
  fastReleaseMs?: number;
  /** Release under sustained limiting, ms (default 320). */
  slowReleaseMs?: number;
}

export interface LimiterReport {
  /** Largest gain reduction applied, dB (positive). */
  maxGrDb: number;
  /** Average gain reduction over the buffer, dB. */
  avgGrDb: number;
}

/** Limit `channels` in place to the ceiling. Returns how hard it worked. */
export function limitInPlace(channels: Float32Array[], sr: number, opts: LimiterOptions = {}): LimiterReport {
  const n = channels[0]?.length ?? 0;
  if (!n) return { maxGrDb: 0, avgGrDb: 0 };
  const ceiling = Math.pow(10, (opts.ceilingDb ?? -1) / 20);
  const L = Math.max(1, Math.round(((opts.lookaheadMs ?? 5) / 1000) * sr));
  const fastRel = Math.exp(-1 / (((opts.fastReleaseMs ?? 60) / 1000) * sr));
  const slowRel = Math.exp(-1 / (((opts.slowReleaseMs ?? 320) / 1000) * sr));

  // 1. Stereo-linked true-peak → needed gain.
  const need = new Float32Array(n).fill(1);
  for (const ch of channels) {
    const tp = truePeakEnvelope(ch);
    for (let i = 0; i < n; i++) {
      const g = tp[i] > ceiling ? ceiling / tp[i] : 1;
      if (g < need[i]) need[i] = g;
    }
  }

  // 2. Sliding minimum over the lookahead window [i, i + L] (monotonic deque).
  const held = new Float32Array(n);
  const dq = new Int32Array(n + L + 1);
  let head = 0, tail = 0;
  for (let i = n - 1; i >= 0; i--) {
    while (tail > head && need[dq[tail - 1]] >= need[i]) tail--;
    dq[tail++] = i;
    while (dq[head] > i + L) head++;
    held[i] = need[dq[head]];
  }

  // 3. Moving average over the previous L samples (reaches the minimum by the peak).
  const smooth = new Float32Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += held[i];
    if (i >= L) acc -= held[i - L];
    smooth[i] = acc / Math.min(i + 1, L);
    if (smooth[i] > held[i] && i < L) smooth[i] = held[i];
  }

  // 4. Program-dependent release: blend fast→slow by how long limiting has been sustained.
  let g = 1;
  let sustain = 0; // 0..1
  const sustainRise = 1 / (0.25 * sr), sustainFall = 1 / (0.6 * sr);
  let maxGr = 1, grSum = 0;
  for (let i = 0; i < n; i++) {
    const target = smooth[i];
    if (target < 0.999) sustain = Math.min(1, sustain + sustainRise); else sustain = Math.max(0, sustain - sustainFall);
    if (target <= g) g = target;
    else {
      const rel = fastRel + (slowRel - fastRel) * sustain;
      g = target + (g - target) * rel;
    }
    // Never above the needed gain at this exact sample (safety against smoothing error).
    const gi = Math.min(g, need[i]);
    for (const ch of channels) ch[i] *= gi;
    if (gi < maxGr) maxGr = gi;
    grSum += gi;
  }
  return { maxGrDb: -20 * Math.log10(maxGr), avgGrDb: -20 * Math.log10(grSum / n) };
}
