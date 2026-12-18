/**
 * services/sfx/sfxRenderEngine.ts — Non-destructive 16-layer SFX mixer, clip editor & WAV renderer.
 *
 * Pure deterministic stereo render pipeline (zero network calls, matching FABULA_SOUND_DESIGN_SPEC.md §10):
 *   1. Renders each active layer from its source (`procedural` | `code` | `clone` | `sample`/`library`/`ai`).
 *   2. Applies non-destructive per-layer edits: trim, reverse, pitch/rate resample, HPF/LPF, fades, loop,
 *      offset, XY macro weighting, mute/solo, gain, equal-power stereo pan.
 *   3. Runs Master Sound Chain: 3-band EQ, Transient Punch shaper, Soft Saturation, Algorithmic Stereo
 *      FDN Reverb, Seamless Loop Crossfader, LUFS Normalization, Brickwall True-Peak Limiter.
 *   4. Encodes 16-bit or 24-bit stereo/mono WAV bytes + deterministic `SfxRenderReceipt`.
 */

import { renderCodeDsp } from './codeDspSandbox';
import {
  Biquad,
  applyStereoReverb,
  checksumAudio,
  clamp,
  computeWaveformPeaks,
  dbToLin,
  encodeWavBytes,
  makeSeamlessLoop,
  measureStereoStats,
  softClip,
} from './dspCore';
import { renderKeraClone } from './keraCloneResynth';
import { renderProceduralLayer, type StereoBuffer } from './proceduralSfxEngine';
import type { SfxDesign, SfxLayer, SfxRenderReceipt } from './types';

export interface RenderSfxOptions {
  /** Decoded PCM buffers for external/library/sample/clone layers keyed by `layer.assetId` or `layer.id`. */
  externalBuffers?: Record<string, { channels: Float32Array[]; sampleRate: number }>;
  bitDepth?: 16 | 24;
  /** Override XY coordinates for live performance auditioning without mutating the design. */
  xyX?: number;
  xyY?: number;
}

export interface RenderedSfxResult {
  channels: Float32Array[];
  sampleRate: number;
  wavBytes: Uint8Array;
  waveformPeaks: number[];
  receipt: SfxRenderReceipt;
  warnings: string[];
}

/** Resample a stereo buffer with linear interpolation for pitch/rate changes. */
function resampleStereo(src: StereoBuffer, rate: number): StereoBuffer {
  const r = clamp(rate, 0.25, 4.0);
  if (Math.abs(r - 1.0) < 1e-4) return src;
  const outFrames = Math.max(32, Math.round(src.L.length / r));
  const L = new Float32Array(outFrames);
  const R = new Float32Array(outFrames);
  const srcLen = src.L.length;
  for (let i = 0; i < outFrames; i++) {
    const pos = i * r;
    const i0 = Math.min(srcLen - 1, Math.floor(pos));
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const f = pos - i0;
    L[i] = src.L[i0] + (src.L[i1] - src.L[i0]) * f;
    R[i] = src.R[i0] + (src.R[i1] - src.R[i0]) * f;
  }
  return { L, R, sampleRate: src.sampleRate };
}

/** Render a complete multi-layer `SfxDesign` into deterministic stereo WAV bytes & receipt. */
export function renderSfxDesign(
  design: SfxDesign,
  opts: RenderSfxOptions = {},
): RenderedSfxResult {
  const sr = Math.max(8000, Math.min(96000, Math.round(design.sampleRate || 48000)));
  const dur = clamp(design.durationSec || 1.5, 0.08, 60);
  const totalFrames = Math.max(128, Math.round(dur * sr));
  const mixL = new Float32Array(totalFrames);
  const mixR = new Float32Array(totalFrames);
  const warnings: string[] = [];

  const xyX = clamp(opts.xyX ?? design.xy?.x ?? 0.5, 0, 1);
  const xyY = clamp(opts.xyY ?? design.xy?.y ?? 0.5, 0, 1);

  const activeLayers = design.layers.slice(0, 16);
  const anySolo = activeLayers.some((l) => l.enabled && l.solo);

  for (let li = 0; li < activeLayers.length; li++) {
    const layer = activeLayers[li];
    if (!layer.enabled || layer.muted) continue;
    if (anySolo && !layer.solo) continue;

    const layerSeed = ((design.seed ^ ((li + 1) * 0x9e3779b1)) >>> 0) || (li + 11);
    let buf: StereoBuffer | null = null;

    if (layer.sourceKind === 'procedural' && layer.procedural) {
      buf = renderProceduralLayer(layer.procedural, {
        durationSec: Math.max(0.08, dur - layer.offsetSec),
        sampleRate: sr,
        seed: layerSeed,
        xyX,
        xyY,
      });
    } else if (layer.sourceKind === 'code' && layer.codeDsp) {
      const codeRes = renderCodeDsp({
        code: layer.codeDsp.code,
        params: layer.codeDsp.params,
        durationSec: Math.max(0.08, dur - layer.offsetSec),
        sampleRate: sr,
        seed: layerSeed,
        xyX,
        xyY,
      });
      if (codeRes.ok && codeRes.buffer) buf = codeRes.buffer;
      else warnings.push(`Layer "${layer.name}" code error: ${codeRes.error || 'compile failed'}`);
    } else if (layer.sourceKind === 'clone' && layer.clone) {
      const srcBuf =
        (layer.clone.sourceAudioKey && opts.externalBuffers?.[layer.clone.sourceAudioKey]) ||
        (layer.assetId && opts.externalBuffers?.[layer.assetId]) ||
        opts.externalBuffers?.[layer.id];
      buf = renderKeraClone(layer.clone, {
        durationSec: Math.max(0.08, dur - layer.offsetSec),
        sampleRate: sr,
        seed: layerSeed,
        sourceChannels: srcBuf?.channels,
        xyX,
        xyY,
      });
    } else {
      const ext =
        (layer.assetId && opts.externalBuffers?.[layer.assetId]) ||
        opts.externalBuffers?.[layer.id];
      if (ext && ext.channels[0]?.length) {
        const sL = ext.channels[0];
        const sR = ext.channels[1] ?? sL;
        const srRatio = (ext.sampleRate || sr) / sr;
        buf = resampleStereo({ L: sL.slice(), R: sR.slice(), sampleRate: sr }, srRatio);
      } else {
        warnings.push(`Layer "${layer.name}" audio buffer not loaded; skipped.`);
      }
    }

    if (!buf || buf.L.length === 0) continue;

    // 1. Trim
    const trimStart = clamp(Math.floor((layer.trimStartSec || 0) * sr), 0, buf.L.length - 1);
    const trimEnd = layer.trimEndSec
      ? clamp(Math.floor(layer.trimEndSec * sr), trimStart + 1, buf.L.length)
      : buf.L.length;
    let curL = buf.L.slice(trimStart, trimEnd);
    let curR = buf.R.slice(trimStart, trimEnd);

    // 2. Reverse
    if (layer.reverse) {
      curL.reverse();
      curR.reverse();
    }

    // 3. Pitch + playback rate
    const totalRate = clamp((layer.rate || 1) * Math.pow(2, (layer.pitchSemis || 0) / 12), 0.25, 4.0);
    if (Math.abs(totalRate - 1) > 1e-4) {
      const res = resampleStereo({ L: curL, R: curR, sampleRate: sr }, totalRate);
      curL = res.L;
      curR = res.R;
    }

    // 4. Per-layer HPF / LPF
    if (layer.hpfHz > 15) {
      const hpL = new Biquad();
      const hpR = new Biquad();
      hpL.set('hp', layer.hpfHz, 0.707, sr);
      hpR.set('hp', layer.hpfHz, 0.707, sr);
      for (let i = 0; i < curL.length; i++) {
        curL[i] = hpL.process(curL[i]);
        curR[i] = hpR.process(curR[i]);
      }
    }
    if (layer.lpfHz > 40 && layer.lpfHz < sr * 0.45) {
      const lpL = new Biquad();
      const lpR = new Biquad();
      lpL.set('lp', layer.lpfHz, 0.707, sr);
      lpR.set('lp', layer.lpfHz, 0.707, sr);
      for (let i = 0; i < curL.length; i++) {
        curL[i] = lpL.process(curL[i]);
        curR[i] = lpR.process(curR[i]);
      }
    }

    // 5. Fades
    const fadeInF = Math.min(curL.length, Math.max(0, Math.floor((layer.fadeInSec || 0) * sr)));
    const fadeOutF = Math.min(curL.length, Math.max(0, Math.floor((layer.fadeOutSec || 0) * sr)));
    for (let i = 0; i < fadeInF; i++) {
      const g = i / Math.max(1, fadeInF);
      curL[i] *= g;
      curR[i] *= g;
    }
    for (let i = 0; i < fadeOutF; i++) {
      const g = 1 - i / Math.max(1, fadeOutF);
      const idx = curL.length - 1 - i;
      curL[idx] *= g;
      curR[idx] *= g;
    }

    // 6. XY macro level modulation + gain + equal-power stereo pan
    const xyDb =
      (layer.xyWeightX ?? 0) * (xyX - 0.5) * 10 +
      (layer.xyWeightY ?? 0) * (xyY - 0.5) * 10;
    const gain = dbToLin(clamp((layer.gainDb || 0) + xyDb, -48, 18));
    const panAngle = (clamp(layer.pan || 0, -1, 1) + 1) * Math.PI * 0.25;
    const gL = gain * Math.cos(panAngle) * Math.SQRT2;
    const gR = gain * Math.sin(panAngle) * Math.SQRT2;

    const offsetF = Math.max(0, Math.floor((layer.offsetSec || 0) * sr));
    const srcLen = curL.length;
    if (layer.loop && srcLen > 0) {
      for (let i = offsetF; i < totalFrames; i++) {
        const sIdx = (i - offsetF) % srcLen;
        mixL[i] += curL[sIdx] * gL;
        mixR[i] += curR[sIdx] * gR;
      }
    } else {
      const copyLen = Math.min(srcLen, totalFrames - offsetF);
      for (let i = 0; i < copyLen; i++) {
        mixL[offsetF + i] += curL[i] * gL;
        mixR[offsetF + i] += curR[i] * gR;
      }
    }
  }

  // ── MASTER SOUND CHAIN ──────────────────────────────────────────────────────
  const m = design.master;

  // 1. 3-Band Mastering EQ
  if (Math.abs(m.eqLowDb) > 0.05 || Math.abs(m.eqMidDb) > 0.05 || Math.abs(m.eqHighDb) > 0.05) {
    const lowL = new Biquad(); const lowR = new Biquad();
    const midL = new Biquad(); const midR = new Biquad();
    const hiL = new Biquad();  const hiR = new Biquad();
    lowL.set('lowshelf', 120, 0.707, sr, m.eqLowDb);
    lowR.set('lowshelf', 120, 0.707, sr, m.eqLowDb);
    midL.set('peak', 1200, 1.0, sr, m.eqMidDb);
    midR.set('peak', 1200, 1.0, sr, m.eqMidDb);
    hiL.set('highshelf', 6500, 0.707, sr, m.eqHighDb);
    hiR.set('highshelf', 6500, 0.707, sr, m.eqHighDb);
    for (let i = 0; i < totalFrames; i++) {
      mixL[i] = hiL.process(midL.process(lowL.process(mixL[i])));
      mixR[i] = hiR.process(midR.process(lowR.process(mixR[i])));
    }
  }

  // 2. Dual-Envelope Transient Punch Shaper
  if (Math.abs(m.transientPunch) > 0.02) {
    const fastA = Math.exp(-1 / (0.002 * sr));
    const slowA = Math.exp(-1 / (0.045 * sr));
    let fastEnv = 0;
    let slowEnv = 0;
    const punch = clamp(m.transientPunch, -1, 1);
    for (let i = 0; i < totalFrames; i++) {
      const a = Math.max(Math.abs(mixL[i]), Math.abs(mixR[i]));
      fastEnv = fastEnv * fastA + a * (1 - fastA);
      slowEnv = slowEnv * slowA + a * (1 - slowA);
      const diff = Math.max(0, fastEnv - slowEnv);
      const gain = clamp(1 + diff * punch * 3.8, 0.35, 2.4);
      mixL[i] *= gain;
      mixR[i] *= gain;
    }
  }

  // 3. Analog Saturation
  if (m.saturation > 0.01) {
    const drive = 1 + clamp(m.saturation, 0, 1) * 2.8;
    for (let i = 0; i < totalFrames; i++) {
      mixL[i] = softClip(mixL[i], drive);
      mixR[i] = softClip(mixR[i], drive);
    }
  }

  // 4. Master Stereo Room/Hall Reverb
  if (m.reverbMix > 0.01) {
    applyStereoReverb(mixL, mixR, sr, m.reverbMix, m.reverbSize);
  }

  // 5. Seamless Loop Crossfader
  if (m.seamlessLoopSec > 0.05 && dur >= 0.8) {
    makeSeamlessLoop(mixL, mixR, sr, Math.min(m.seamlessLoopSec, dur * 0.25));
  }

  // 6. Output Gain + Optional LUFS Normalization + Brickwall True-Peak Limiter
  let postGain = dbToLin(clamp(m.outputGainDb || 0, -24, 18));
  if (m.normalize) {
    const pre = measureStereoStats(mixL, mixR, sr);
    if (pre.estimatedLufs > -60) {
      const deltaDb = clamp((m.targetLufs || -14) - pre.estimatedLufs, -18, 20);
      postGain *= dbToLin(deltaDb);
    }
  }
  const ceiling = dbToLin(clamp(m.limiterCeilingDb ?? -1.0, -6, -0.1));
  for (let i = 0; i < totalFrames; i++) {
    let l = mixL[i] * postGain;
    let r = mixR[i] * postGain;
    const pk = Math.max(Math.abs(l), Math.abs(r));
    if (pk > ceiling) {
      const s = ceiling / pk;
      l *= s;
      r *= s;
    }
    mixL[i] = Number.isFinite(l) ? l : 0;
    mixR[i] = Number.isFinite(r) ? r : 0;
  }

  const outChannels =
    design.channels === 1
      ? [mixL.map((v, i) => (v + mixR[i]) * 0.5)]
      : [mixL, mixR];
  const bitDepth = opts.bitDepth ?? 24;
  const wavBytes = encodeWavBytes(outChannels, sr, bitDepth);
  const stats = measureStereoStats(mixL, mixR, sr);
  const checksum = checksumAudio(outChannels);
  const waveformPeaks = computeWaveformPeaks(outChannels, 140);

  const receipt: SfxRenderReceipt = {
    id: `rnd_${checksum}_${Date.now().toString(36)}`,
    soundDesignId: design.id,
    designVersion: design.version,
    sampleRate: sr,
    bitDepth,
    channels: design.channels,
    durationSec: Math.round((totalFrames / sr) * 1000) / 1000,
    peakDb: stats.peakDb,
    rmsDb: stats.rmsDb,
    estimatedLufs: stats.estimatedLufs,
    checksum,
    renderedAt: new Date().toISOString(),
  };

  return {
    channels: outChannels,
    sampleRate: sr,
    wavBytes,
    waveformPeaks,
    receipt,
    warnings,
  };
}
