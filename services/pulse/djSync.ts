// Pulse 8.3 — Sample-Accurate DJ Beatmatching, Continuous Tempo-Sync & Bass-Swap Planner.
//
// Exact integral math for locking two decks (Deck A outgoing, Deck B incoming) onto ONE shared
// continuous master tempo ramp:
//   If master beat-rate ramps linearly in wall-clock time from r0 = bpmA/60 to r1 = bpmB/60 over
//   duration T seconds:
//     • B beats elapse in T = (120 * B) / (bpmA + bpmB) seconds.
//     • Beat b in [0, B] lands at exact wall-clock time t(b):
//         r0 * t + ((r1 - r0) / (2 * T)) * t^2 = b
//     • Playing Deck A at playbackRate(t) = masterBpm(t) / bpmA and Deck B at
//       playbackRate(t) = masterBpm(t) / bpmB keeps EVERY beat, kick drum, and phrase boundary
//       100% phase-locked across both decks throughout the entire tempo ramp!
//
// Pure TypeScript — zero DOM/Web Audio dependencies, fully unit-tested.

export type DjMixMode = 'beatmatch-blend' | 'halftime-sync' | 'filter-bridge';

export interface DjRampSlice {
  /** Slice index (0, 1, ...) relative to the start of the mix window. */
  sliceOffset: number;
  /** Beat range inside the mix window [startBeat, endBeat). */
  startBeat: number;
  endBeat: number;
  /** Exact wall-clock offset in seconds from mixStartCtx. */
  startSec: number;
  /** Exact wall-clock duration in seconds of this slice under the tempo ramp. */
  durSec: number;
  /** Playback rate at startSec for a buffer recorded at `nativeBpm`. */
  rateStart: number;
  /** Playback rate at startSec + durSec for a buffer recorded at `nativeBpm`. */
  rateEnd: number;
}

export interface DjFilterKeyframe {
  /** Seconds from mixStartCtx. */
  sec: number;
  /** Deck gain 0..1. */
  gain: number;
  /** High-pass cutoff Hz (24 = full bass open, 280+ = bass killed for bass swap). */
  hpHz: number;
  /** Low-pass cutoff Hz (20000 = open, <1500 = washed out). */
  lpHz: number;
}

export interface DjTransitionPlan {
  mode: DjMixMode;
  bpmA: number;
  bpmB: number;
  /** Effective Deck B tempo target before half/double scaling (equals bpmB on direct blend). */
  syncBpmB: number;
  /** 1 for direct tempo sync, 0.5 or 2 for half/double-time beat lock. */
  beatRatioB: number;
  /** Overlap length in bars on Deck A (8 bars for beatmatch blend, 4 bars for filter bridge). */
  mixBars: number;
  /** Overlap length in beats on Deck A (32 or 16). */
  mixBeats: number;
  /** Total wall-clock duration in seconds of the overlap window. */
  durationSec: number;
  /** Exact wall-clock second from mixStartCtx where the Bass Swap lands (bar 5 beat 1). */
  bassSwapSec: number;
  /** Synced 4-bar slice playback schedules for Deck A (outgoing). */
  deckASlices: DjRampSlice[];
  /** Synced 4-bar slice playback schedules for Deck B (incoming). */
  deckBSlices: DjRampSlice[];
  /** Automation keyframes for Deck A's DJ mixer channel strip. */
  deckAEnv: DjFilterKeyframe[];
  /** Automation keyframes for Deck B's DJ mixer channel strip. */
  deckBEnv: DjFilterKeyframe[];
  /** Short HUD description ("SYNC BLEND · 122 → 126 BPM"). */
  label: string;
}

/** Exact wall-clock duration in seconds for `beats` across a linear BPM ramp `bpmStart → bpmEnd`. */
export function rampDurationSec(beats: number, bpmStart: number, bpmEnd: number): number {
  const avgBpm = Math.max(20, (bpmStart + bpmEnd) * 0.5);
  return (beats * 60) / avgBpm;
}

/**
 * Exact wall-clock time `t` (in seconds from ramp start) when beat `b` occurs during a linear
 * BPM ramp `bpmStart → bpmEnd` spanning `totalBeats`.
 */
export function beatToRampSec(
  b: number,
  totalBeats: number,
  bpmStart: number,
  bpmEnd: number,
): number {
  if (b <= 0) return 0;
  const T = rampDurationSec(totalBeats, bpmStart, bpmEnd);
  if (b >= totalBeats) return T;
  const r0 = bpmStart / 60;
  const r1 = bpmEnd / 60;
  if (Math.abs(r1 - r0) < 1e-7) return b / r0;
  // Solve: (a) t^2 + (r0) t - b = 0 where a = (r1 - r0) / (2 * T)
  const a = (r1 - r0) / (2 * T);
  const disc = Math.max(0, r0 * r0 + 4 * a * b);
  return (-r0 + Math.sqrt(disc)) / (2 * a);
}

/** Inverse of `beatToRampSec`: exact beat position at `elapsedSec` inside the ramp. */
export function secToRampBeat(
  elapsedSec: number,
  totalBeats: number,
  bpmStart: number,
  bpmEnd: number,
): number {
  if (elapsedSec <= 0) return 0;
  const T = rampDurationSec(totalBeats, bpmStart, bpmEnd);
  const t = Math.min(T, elapsedSec);
  const r0 = bpmStart / 60;
  const r1 = bpmEnd / 60;
  const a = (r1 - r0) / (2 * T);
  return r0 * t + a * t * t;
}

/** Instantaneous master BPM at `elapsedSec` inside the ramp. */
export function bpmAtRampSec(
  elapsedSec: number,
  totalBeats: number,
  bpmStart: number,
  bpmEnd: number,
): number {
  const T = rampDurationSec(totalBeats, bpmStart, bpmEnd);
  if (T <= 1e-6) return bpmEnd;
  const u = Math.max(0, Math.min(1, elapsedSec / T));
  return bpmStart + (bpmEnd - bpmStart) * u;
}

function buildRampSlices(
  totalBeats: number,
  sliceBeats: number,
  masterStartBpm: number,
  masterEndBpm: number,
  nativeBpm: number,
  beatScale = 1,
): DjRampSlice[] {
  const slices: DjRampSlice[] = [];
  const count = Math.ceil((totalBeats * beatScale) / sliceBeats);
  for (let i = 0; i < count; i++) {
    const startB = (i * sliceBeats) / beatScale;
    const endB = Math.min(totalBeats, ((i + 1) * sliceBeats) / beatScale);
    if (endB <= startB + 1e-6) break;
    const startSec = beatToRampSec(startB, totalBeats, masterStartBpm, masterEndBpm);
    const endSec = beatToRampSec(endB, totalBeats, masterStartBpm, masterEndBpm);
    const bpmS = bpmAtRampSec(startSec, totalBeats, masterStartBpm, masterEndBpm) * beatScale;
    const bpmE = bpmAtRampSec(endSec, totalBeats, masterStartBpm, masterEndBpm) * beatScale;
    slices.push({
      sliceOffset: i,
      startBeat: startB * beatScale,
      endBeat: endB * beatScale,
      startSec,
      durSec: Math.max(0.01, endSec - startSec),
      rateStart: bpmS / nativeBpm,
      rateEnd: bpmE / nativeBpm,
    });
  }
  return slices;
}

/**
 * Plan a complete DJ transition between outgoing `bpmA` and incoming `bpmB` for `sliceBeats` (16 = 4 bars).
 * Automatically chooses:
 *   • 'beatmatch-blend' (8-bar continuous tempo-sync + bar-5 Bass Swap) when |bpmB - bpmA| <= 12%
 *   • 'halftime-sync'   (8-bar 2:1 or 1:2 tempo-locked blend + Bass Swap) when near double/half tempo
 *   • 'filter-bridge'   (4-bar resonant HP/LP DJ bridge wash) for wide genre leaps (e.g. 122 ↔ 174)
 */
export function planDjTransition(
  bpmA: number,
  bpmB: number,
  sliceBeats = 16,
  forceBridge = false,
): DjTransitionPlan {
  const directPct = Math.abs(bpmB - bpmA) / Math.max(1, bpmA);
  const halfB = bpmB * 0.5;
  const doubleB = bpmB * 2.0;
  const halfPct = Math.abs(halfB - bpmA) / Math.max(1, bpmA);
  const doublePct = Math.abs(doubleB - bpmA) / Math.max(1, bpmA);

  let mode: DjMixMode = 'filter-bridge';
  let beatRatioB = 1;
  let syncBpmB = bpmB;

  if (directPct <= 0.12) {
    mode = 'beatmatch-blend';
    beatRatioB = 1;
    syncBpmB = bpmB;
  } else if (halfPct <= 0.12) {
    mode = 'halftime-sync';
    beatRatioB = 2; // Deck B runs at 2x Deck A's beat rate (e.g. 174 DnB over 87 feel)
    syncBpmB = halfB;
  } else if (doublePct <= 0.12) {
    mode = 'halftime-sync';
    beatRatioB = 0.5;
    syncBpmB = doubleB;
  }

  if (!forceBridge && (mode === 'beatmatch-blend' || mode === 'halftime-sync')) {
    const mixBars = 8;
    const mixBeats = mixBars * 4; // 32 beats
    const durationSec = rampDurationSec(mixBeats, bpmA, syncBpmB);
    const bassSwapSec = beatToRampSec(16, mixBeats, bpmA, syncBpmB); // Exact Bar 5 Beat 1!
    const swapDur = 0.085; // 85 ms crisp DJ EQ-knob bass swap (zero sub clash!)

    const deckASlices = buildRampSlices(mixBeats, sliceBeats, bpmA, syncBpmB, bpmA, 1);
    const deckBSlices = buildRampSlices(mixBeats, sliceBeats, bpmA, syncBpmB, bpmB, beatRatioB);

    const deckAEnv: DjFilterKeyframe[] = [
      { sec: 0, gain: 1.0, hpHz: 24, lpHz: 20000 },
      { sec: Math.max(0.05, bassSwapSec - 0.02), gain: 0.96, hpHz: 28, lpHz: 18500 },
      // Bar 5 Beat 1: Bass Swap! Outgoing low-end steps cleanly out of the way
      { sec: bassSwapSec + swapDur, gain: 0.86, hpHz: 290, lpHz: 14000 },
      { sec: bassSwapSec + (durationSec - bassSwapSec) * 0.6, gain: 0.52, hpHz: 460, lpHz: 4800 },
      { sec: durationSec, gain: 0.0, hpHz: 850, lpHz: 1400 },
    ];

    const deckBEnv: DjFilterKeyframe[] = [
      // Bars 1-4: Incoming enters high-passed above bass (crisp drums/tops, zero kick clash!)
      { sec: 0, gain: 0.0, hpHz: 320, lpHz: 8500 },
      { sec: bassSwapSec * 0.35, gain: 0.68, hpHz: 280, lpHz: 15000 },
      { sec: Math.max(0.05, bassSwapSec - 0.02), gain: 0.88, hpHz: 260, lpHz: 19000 },
      // Bar 5 Beat 1: Bass Swap! Incoming kick & BAJO bass slam wide open!
      { sec: bassSwapSec + swapDur, gain: 0.98, hpHz: 24, lpHz: 20000 },
      { sec: durationSec, gain: 1.0, hpHz: 24, lpHz: 20000 },
    ];

    const sameBpm = Math.abs(bpmA - bpmB) < 0.4;
    const label =
      mode === 'halftime-sync'
        ? `HALF-TIME SYNC · ${Math.round(bpmA)} → ${Math.round(bpmB)} BPM`
        : sameBpm
          ? `BEATMATCH BLEND · ${Math.round(bpmB)} BPM LOCK`
          : `TEMPO SYNC BLEND · ${Math.round(bpmA)} → ${Math.round(bpmB)} BPM`;

    return {
      mode,
      bpmA,
      bpmB,
      syncBpmB,
      beatRatioB,
      mixBars,
      mixBeats,
      durationSec,
      bassSwapSec,
      deckASlices,
      deckBSlices,
      deckAEnv,
      deckBEnv,
      label,
    };
  }

  // Wide cross-genre leap (e.g. 122 Deep House → 174 Liquid DnB): 4-bar DJ Filter-Wash Bridge!
  const mixBars = 4;
  const mixBeats = mixBars * 4; // 16 beats
  const durationSec = (mixBeats * 60) / bpmA;
  const bassSwapSec = durationSec * 0.55;

  const deckASlices: DjRampSlice[] = [
    { sliceOffset: 0, startBeat: 0, endBeat: mixBeats, startSec: 0, durSec: durationSec, rateStart: 1, rateEnd: 1 },
  ];
  // Deck B enters cleanly at its true tempo midway through the filter wash
  const deckBEntrySec = durationSec * 0.35;
  const deckBSlices: DjRampSlice[] = [
    {
      sliceOffset: 0,
      startBeat: 0,
      endBeat: sliceBeats,
      startSec: deckBEntrySec,
      durSec: (sliceBeats * 60) / bpmB,
      rateStart: 1,
      rateEnd: 1,
    },
  ];

  const deckAEnv: DjFilterKeyframe[] = [
    { sec: 0, gain: 1.0, hpHz: 24, lpHz: 20000 },
    { sec: deckBEntrySec, gain: 0.88, hpHz: 240, lpHz: 9000 },
    { sec: bassSwapSec, gain: 0.56, hpHz: 580, lpHz: 3200 },
    { sec: durationSec, gain: 0.0, hpHz: 1400, lpHz: 1100 },
  ];

  const deckBEnv: DjFilterKeyframe[] = [
    { sec: 0, gain: 0.0, hpHz: 420, lpHz: 1800 },
    { sec: deckBEntrySec, gain: 0.0, hpHz: 340, lpHz: 3200 },
    { sec: bassSwapSec, gain: 0.85, hpHz: 220, lpHz: 14000 },
    { sec: bassSwapSec + 0.14, gain: 0.98, hpHz: 24, lpHz: 20000 },
    { sec: durationSec, gain: 1.0, hpHz: 24, lpHz: 20000 },
  ];

  return {
    mode: 'filter-bridge',
    bpmA,
    bpmB,
    syncBpmB: bpmB,
    beatRatioB: 1,
    mixBars,
    mixBeats,
    durationSec,
    bassSwapSec,
    deckASlices,
    deckBSlices,
    deckAEnv,
    deckBEnv,
    label: `DJ FILTER BRIDGE · ${Math.round(bpmA)} → ${Math.round(bpmB)} BPM`,
  };
}
