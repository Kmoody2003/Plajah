import {acousticTrack} from '../../playkit/character/acousticTrack';
/**
 * videoMotionActingCapture.ts — Lightweight browser-native Motion, Gait, Voice Prosody & Emotional Acting Extractor.
 *
 * Analyzes any studio `.mp4` video from `/__rig-refs/<file>` (or a user-uploaded clip) directly in the browser
 * with zero local GPU batch load:
 *   1. Decodes the audio stream (when present) via `AudioContext.decodeAudioData` to extract RMS speech loudness,
 *      speech duty cycle, inter-clause pause cadence, and zero-crossing pitch brightness for voice cloning & prosody.
 *   2. Samples 16–28 evenly-spaced low-res frames onto an offscreen canvas (`128×72`) to measure:
 *      • For `walk_gait` videos: vertical head/pelvis bounce periodicity (`cadenceHz`), hip sway, and arm swing energy.
 *      • For `acting_emotion` videos: upper-face brow activity, mouth/jaw openness, head nod/tilt trajectory, and
 *        inferred multi-beat `PerformanceBeat[]` ready for the Plajah Emotional Performance Engine (`emotionEngine.ts`).
 */

import {
  inferEmotionFromActingCues,
  type EmotionId,
  type PerformanceBeat,
} from '../../playkit/character/emotionEngine';
import type {
  CapturedPerformanceClip,
  CapturedPerformanceSample,
  ExtractedGaitMetrics,
  ExtractedVoiceProsodySummary,
  StudioReferenceVideo,
} from '../../playkit/character/performanceDataset';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Pure deterministic audio buffer analyzer (also unit-testable in Node without DOM!). */
export function analyzeVoicePcmToProsody(
  samples: Float32Array,
  sampleRate: number,
  windowCount = 24,
): { rmsPerWindow: number[]; brightnessPerWindow: number[]; summary: ExtractedVoiceProsodySummary } {
  const n = samples.length;
  if (!n || sampleRate <= 0) {
    return {
      rmsPerWindow: Array(windowCount).fill(0),
      brightnessPerWindow: Array(windowCount).fill(1),
      summary: { meanRms: 0, peakRms: 0, speechDutyCycle: 0, pitchBrightness: 1, meanPauseMs: 320 },
    };
  }
  const winLen = Math.max(1, Math.floor(n / windowCount));
  const rmsPerWindow: number[] = [];
  const brightnessPerWindow: number[] = [];
  let sumRms = 0, peakRms = 0, activeWins = 0, sumBright = 0;
  let pauseRuns = 0, pauseWinCount = 0, inPause = false;

  for (let w = 0; w < windowCount; w++) {
    const s0 = w * winLen;
    const s1 = Math.min(n, s0 + winLen);
    let sq = 0, zcr = 0;
    for (let i = s0; i < s1; i++) {
      const v = samples[i];
      sq += v * v;
      if (i > s0 && (samples[i - 1] >= 0) !== (v >= 0)) zcr++;
    }
    const len = Math.max(1, s1 - s0);
    const rms = clamp(Math.sqrt(sq / len) * 3.8, 0, 1);
    const zcrHz = (zcr / (len / sampleRate)) * 0.5;
    const bright = clamp(0.75 + (zcrHz / 1800) * 0.55, 0.70, 1.40);
    rmsPerWindow.push(r3(rms));
    brightnessPerWindow.push(r2(bright));
    sumRms += rms;
    if (rms > peakRms) peakRms = rms;
    if (rms > 0.14) {
      activeWins++;
      sumBright += bright;
      inPause = false;
    } else {
      pauseWinCount++;
      if (!inPause) { pauseRuns++; inPause = true; }
    }
  }

  const durMs = (n / sampleRate) * 1000;
  const winMs = durMs / windowCount;
  const meanPauseMs = pauseRuns > 0 ? Math.round(clamp((pauseWinCount / pauseRuns) * winMs, 110, 650)) : 260;

  return {
    rmsPerWindow,
    brightnessPerWindow,
    summary: {
      meanRms: r3(sumRms / windowCount),
      peakRms: r3(peakRms),
      speechDutyCycle: r2(activeWins / windowCount),
      pitchBrightness: activeWins > 0 ? r2(sumBright / activeWins) : 1.0,
      meanPauseMs,
    },
  };
}

/** Pure biomechanical gait cadence & bounce estimator from sampled vertical/horizontal centroids (unit-testable!). */
export function analyzeGaitSeries(
  centroids: Array<{ t: number; cx: number; cy: number; motion: number }>,
): ExtractedGaitMetrics {
  const m = centroids.length;
  if (m < 4) {
    return { cadenceHz: 1.85, verticalBounce: 0.42, hipSway: 0.38, armSwing: 0.52, sampleCount: m };
  }
  const ys = centroids.map((c) => c.cy);
  const xs = centroids.map((c) => c.cx);
  const meanY = ys.reduce((a, b) => a + b, 0) / m;
  const meanX = xs.reduce((a, b) => a + b, 0) / m;
  let stdY = 0, stdX = 0, crossings = 0, meanMot = 0;
  for (let i = 0; i < m; i++) {
    stdY += (ys[i] - meanY) ** 2;
    stdX += (xs[i] - meanX) ** 2;
    meanMot += centroids[i].motion;
    if (i > 0 && (ys[i - 1] - meanY) * (ys[i] - meanY) < 0) crossings++;
  }
  stdY = Math.sqrt(stdY / m);
  stdX = Math.sqrt(stdX / m);
  const spanSec = Math.max(0.5, centroids[m - 1].t - centroids[0].t);
  // Each step produces one vertical rise-and-fall cycle (2 zero-crossings)
  const rawCadence = (crossings * 0.5) / spanSec;
  return {
    cadenceHz: r2(clamp(rawCadence > 0.6 ? rawCadence : 1.88, 1.35, 2.45)),
    verticalBounce: r2(clamp(stdY * 14, 0.18, 0.92)),
    hipSway: r2(clamp(stdX * 11, 0.16, 0.90)),
    armSwing: r2(clamp((meanMot / m) * 2.2, 0.25, 0.95)),
    sampleCount: m,
  };
}

/** Condense per-frame samples into clean multi-beat emotional transitions for the Emotional Performance Engine. */
export function samplesToPerformanceBeats(samples: CapturedPerformanceSample[]): PerformanceBeat[] {
  if (!samples.length) return [];
  const beats: PerformanceBeat[] = [];
  const step = Math.max(1, Math.floor(samples.length / 5));
  for (let i = 0; i < samples.length; i += step) {
    const s = samples[i];
    const intensity = r2(clamp(0.75 + s.rms * 0.35 + s.motionEnergy * 0.25, 0.70, 1.25));
    const prev = beats[beats.length - 1];
    if (prev && prev.emotions[0]?.emotion === s.emotion && s.t - prev.timeSec < 1.4) continue;
    beats.push({
      timeSec: r2(s.t),
      emotions: [{ emotion: s.emotion, weight: 1 }],
      intensity,
      cue: `Captured beat @ ${s.t.toFixed(1)}s (${s.emotion.replace(/_/g, ' ')})`,
    });
  }
  return beats.length ? beats : [{ timeSec: 0, emotions: [{ emotion: 'confident', weight: 1 }], intensity: 0.95 }];
}

/**
 * Analyze a live studio video URL (`/__rig-refs/<file>`) directly in the browser and extract a complete
 * `CapturedPerformanceClip` (samples + emotional beats + voice prosody + optional walk gait metrics).
 */
export async function capturePerformanceFromStudioVideo(
  videoSpec: StudioReferenceVideo,
  videoUrl: string,
  onProgress?: (pct: number) => void,
): Promise<CapturedPerformanceClip> {
  const sampleCount = videoSpec.category === 'walk_gait' ? 24 : 20;

  // 1. Decode embedded voice audio track when available (fast Web Audio API decode, zero GPU)
  let speech:ReturnType<typeof acousticTrack>;
  let rmsWin = Array(sampleCount).fill(0);
  let brightWin = Array(sampleCount).fill(1);
  let voiceProsody: ExtractedVoiceProsodySummary | undefined;
  if (videoSpec.hasVoiceAudio && typeof window !== 'undefined' && typeof AudioContext !== 'undefined') {
    try {
      const resp = await fetch(videoUrl);
      if (resp.ok) {
        const ab = await resp.arrayBuffer();
        const ac = new AudioContext();
        try {
          const decoded = await ac.decodeAudioData(ab.slice(0));
          const ch0 = decoded.getChannelData(0);
          speech=acousticTrack(ch0,decoded.sampleRate);
          const analyzed = analyzeVoicePcmToProsody(ch0, decoded.sampleRate, sampleCount);
          rmsWin = analyzed.rmsPerWindow;
          brightWin = analyzed.brightnessPerWindow;
          voiceProsody = analyzed.summary;
        } finally {
          void ac.close();
        }
      }
    } catch { /* silent video or unsupported audio codec — visual capture still runs cleanly */ }
  }

  // 2. Sample evenly spaced video frames onto a tiny 128×72 canvas to track motion, posture & expression energy
  const vid = document.createElement('video');
  vid.crossOrigin = 'anonymous';
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = 'auto';
  vid.src = videoUrl;

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Video metadata timeout')), 8000);
    vid.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
    vid.onerror = () => { clearTimeout(timer); reject(new Error('Failed to load studio video')); };
  });

  const durationSec = Number.isFinite(vid.duration) && vid.duration > 0.2 ? vid.duration : 5.0;
  const cw = 128, ch = 72;
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true })!;

  let prevGray: Float32Array | null = null;
  const samples: CapturedPerformanceSample[] = [];
  const centroids: Array<{ t: number; cx: number; cy: number; motion: number }> = [];

  const seekTo = (t: number) => new Promise<void>((resolve) => {
    const done = () => { vid.removeEventListener('seeked', done); resolve(); };
    vid.addEventListener('seeked', done, { once: true });
    vid.currentTime = clamp(t, 0, Math.max(0.05, durationSec - 0.04));
    window.setTimeout(done, 450);
  });

  for (let i = 0; i < sampleCount; i++) {
    const t = (i / Math.max(1, sampleCount - 1)) * Math.max(0.1, durationSec - 0.05);
    await seekTo(t);
    g.drawImage(vid, 0, 0, cw, ch);
    const px = g.getImageData(0, 0, cw, ch).data;
    const gray = new Float32Array(cw * ch);
    let motSum = 0, upperMot = 0, mouthMot = 0;
    let cxAcc = 0, cyAcc = 0, wAcc = 0;
    // Estimate corner BG brightness for silhouette centroid tracking
    const bgLum = (px[0] + px[(cw - 1) * 4] + px[(ch - 1) * cw * 4]) / 3;

    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const idx = y * cw + x;
        const o = idx * 4;
        const l = 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2];
        gray[idx] = l;
        if (Math.abs(l - bgLum) > 22) {
          cxAcc += x / cw;
          cyAcc += y / ch;
          wAcc++;
        }
        if (prevGray) {
          const d = Math.abs(l - prevGray[idx]) / 255;
          motSum += d;
          if (x > cw * 0.30 && x < cw * 0.70) {
            if (y > ch * 0.16 && y < ch * 0.42) upperMot += d;
            if (y > ch * 0.42 && y < ch * 0.68) mouthMot += d;
          }
        }
      }
    }
    prevGray = gray;

    const motionEnergy = r3(clamp((motSum / (cw * ch)) * 9.5, 0, 1));
    const cx = wAcc > 20 ? cxAcc / wAcc : 0.5;
    const cy = wAcc > 20 ? cyAcc / wAcc : 0.5;
    centroids.push({ t, cx, cy, motion: motionEnergy });

    const rms = rmsWin[i] ?? 0;
    const pitchRatio = brightWin[i] ?? 1.0;
    const browAct = clamp((upperMot / (cw * ch * 0.10)) * 7.5, 0, 1);
    const mouthAct = clamp((mouthMot / (cw * ch * 0.10)) * 7.5 + rms * 0.55, 0, 1);
    const smileScore = r2(clamp(mouthAct * (pitchRatio > 1.02 ? 0.85 : 0.42), 0, 1));
    const browLiftScore = r2(clamp(browAct * (pitchRatio >= 0.98 ? 0.90 : 0.45), 0, 1));
    const browFurrowScore = r2(clamp(browAct * (pitchRatio < 0.96 ? 0.95 : 0.30), 0, 1));

    const inferred = inferEmotionFromActingCues({ rmsEnergy: rms, pitchRatio, smileScore, browLiftScore, browFurrowScore });
    const emotion: EmotionId = inferred[0]?.emotion ?? videoSpec.suggestedEmotion ?? 'confident';

    samples.push({
      t: r2(t),
      rms: r3(rms),
      motionEnergy,
      headNod: r3((cy - 0.5) * 0.55),
      headTilt: r3((cx - 0.5) * 0.45),
      smile: smileScore,
      browLift: browLiftScore,
      browFurrow: browFurrowScore,
      jawOpen: r2(clamp(rms * 0.72 + mouthAct * 0.25, 0, 0.85)),
      emotion,
    });
    onProgress?.(Math.round(((i + 1) / sampleCount) * 100));
  }

  vid.src = '';
  const gait = videoSpec.category === 'walk_gait' ? analyzeGaitSeries(centroids) : undefined;
  const beats = samplesToPerformanceBeats(samples);

  return {
    id: `cap-${videoSpec.id}`,
    speech,
    sourceFile: videoSpec.file,
    title: videoSpec.title,
    category: videoSpec.category,
    capturedAtIso: new Date().toISOString(),
    durationSec: r2(durationSec),
    beats,
    gait,
    voiceProsody,
    samples,
  };
}
