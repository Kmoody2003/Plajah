/**
 * components/sfx/SfxClipEditorRepair.tsx — Audition-Style Single-Clip Editor,
 * Interactive Spectral Spot-Healing Brush & Plajah Audio Repair Workbench.
 *
 * Surfaces Plajah's native repair & editing DSP:
 *   - Split Stereo Waveform + Live STFT Color Spectrogram (paint directly to heal glitches)
 *   - Capture Noise Print + Spectral Denoise (`services/audio/spectralDenoise.ts`)
 *   - Auto De-Click / De-Pop, De-Clip Peak Restore, 50/60 Hz Multi-Harmonic De-Hum + Rumble Cut,
 *     Adaptive De-Reverb, Split-Band De-Ess, 5-Band Parametric EQ
 *   - Basic & Advanced Single-Clip Edits: Trim/Crop, Cut, Silence, S-Curve Fades, Reverse,
 *     DC Offset Removal, Normalize (-14 LUFS / -1 dBTP), WSOLA Time-Stretch & Pitch Shift
 *   - Instant A/B Compare (Repaired vs. Original) + Undo/Redo + One-Click Handoff to Morph 3D / KERA.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Check,
  Eraser,
  Play,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Square,
  Undo2,
  VolumeX,
} from 'lucide-react';
import {
  applyClipGainDb,
  applySCurveFade,
  captureNoisePrintFromRange,
  computeSpectrogram,
  createDefaultRepairSettings,
  cutRange,
  normalizeClipLufs,
  removeDcOffset,
  reverseClip,
  runFullRepairPipeline,
  silenceRange,
  timeStretchAndPitchClip,
  trimClip,
  type AudioRepairRackSettings,
  type SpectralHealRegion,
} from '../../services/sfx/audioRepairEngine';
import type { ActiveStudioClip } from './SfxMorphWarpLab';

export interface SfxClipEditorRepairProps {
  clip: ActiveStudioClip | null;
  onUpdateClip: (next: ActiveStudioClip, note: string) => void;
  onSendToMorph: (clip: ActiveStudioClip) => void;
  onSendToClone: (clip: ActiveStudioClip) => void;
}

type EditorTool = 'heal' | 'select' | 'noise';
type ViewMode = 'split' | 'wave' | 'spec';
type DepthMode = 'basic' | 'advanced';

export const SfxClipEditorRepair: React.FC<SfxClipEditorRepairProps> = ({
  clip,
  onUpdateClip,
  onSendToMorph,
  onSendToClone,
}) => {
  const [tool, setTool] = useState<EditorTool>('heal');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [depthMode, setDepthMode] = useState<DepthMode>('basic');
  const [abRepaired, setAbRepaired] = useState(true);
  const [settings, setSettings] = useState<AudioRepairRackSettings>(() => createDefaultRepairSettings());
  const [selection, setSelection] = useState<{ startSec: number; endSec: number } | null>(null);
  const [undoStack, setUndoStack] = useState<ActiveStudioClip[]>([]);
  const [tempoPct, setTempoPct] = useState(100);
  const [pitchSemi, setPitchSemi] = useState(0);
  const [gainDb, setGainDb] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [statusMsg, setStatusMsg] = useState(
    'Paint glitches on the spectrogram with Spot Heal, or toggle any Plajah Repair module on the right.',
  );

  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const dragStartRef = useRef<{ x0: number; y0: number } | null>(null);

  const durationSec = useMemo(
    () => (clip ? clip.channels[0].length / clip.sampleRate : 0),
    [clip],
  );

  // Run non-destructive repair pipeline reactively for live A/B auditioning & spectrogram feedback
  const repairResult = useMemo(() => {
    if (!clip) return null;
    const anyActive =
      settings.denoiseEnabled ||
      settings.deClickEnabled ||
      settings.deClipEnabled ||
      settings.deHumEnabled ||
      settings.deReverbEnabled ||
      settings.deEssEnabled ||
      settings.eqEnabled ||
      settings.spotHealRegions.length > 0;
    if (!anyActive) {
      return {
        channels: clip.channels,
        clicksRepaired: 0,
        clippedSamplesRestored: 0,
        spotRegionsHealed: 0,
        lufs: -14,
        peakDb: -1,
      };
    }
    return runFullRepairPipeline(clip.channels, clip.sampleRate, settings);
  }, [clip, settings]);

  const activeChannels = useMemo(
    () => (clip ? (abRepaired && repairResult ? repairResult.channels : clip.channels) : null),
    [clip, abRepaired, repairResult],
  );

  // Compute real STFT Spectrogram matrix from active audio (repaired vs original)
  const spectrogram = useMemo(() => {
    if (!activeChannels || !clip) return null;
    return computeSpectrogram(activeChannels, clip.sampleRate, { fftSize: 1024, maxFrames: 240 });
  }, [activeChannels, clip]);

  // Draw Stereo Waveform Canvas
  useEffect(() => {
    const c = waveCanvasRef.current;
    if (!c || !activeChannels || viewMode === 'spec') return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.offsetWidth || 640;
    const h = c.offsetHeight || 130;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0B0914';
    ctx.fillRect(0, 0, w, h);

    const chL = activeChannels[0];
    const chR = activeChannels[1];
    const n = Math.min(chL.length, chR.length);
    const step = Math.max(1, Math.floor(n / w));

    // Selection highlight
    if (selection && durationSec > 0) {
      const x0 = (selection.startSec / durationSec) * w;
      const x1 = (selection.endSec / durationSec) * w;
      ctx.fillStyle = 'rgba(255,140,0,0.16)';
      ctx.fillRect(x0, 0, Math.max(2, x1 - x0), h);
      ctx.strokeStyle = '#FF8C00';
      ctx.strokeRect(x0, 0, Math.max(2, x1 - x0), h);
    }

    // Center rails
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.25); ctx.lineTo(w, h * 0.25);
    ctx.moveTo(0, h * 0.75); ctx.lineTo(w, h * 0.75);
    ctx.stroke();

    const drawChannel = (buf: Float32Array, cy: number, color: string) => {
      ctx.fillStyle = color;
      for (let x = 0; x < w; x++) {
        const start = Math.floor((x / w) * n);
        let peak = 0;
        for (let k = 0; k < step && start + k < n; k++) {
          const a = Math.abs(buf[start + k]);
          if (a > peak) peak = a;
        }
        const barH = Math.max(1, peak * (h * 0.22));
        ctx.fillRect(x, cy - barH, 1.2, barH * 2);
      }
    };
    drawChannel(chL, h * 0.25, abRepaired ? '#00DAF3' : '#FF8C00');
    drawChannel(chR, h * 0.75, abRepaired ? '#D0BCFF' : '#D40055');
  }, [activeChannels, abRepaired, selection, durationSec, viewMode]);

  // Draw Real STFT Color Spectrogram Canvas (Plajah Purple -> Magenta -> Orange -> White)
  useEffect(() => {
    const c = specCanvasRef.current;
    if (!c || !spectrogram || viewMode === 'wave') return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.offsetWidth || 640;
    const h = c.offsetHeight || 190;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { frames, bins, magnitudesDb, minDb, maxDb, sampleRate } = spectrogram;
    const off = document.createElement('canvas');
    off.width = frames;
    off.height = Math.min(180, bins);
    const octx = off.getContext('2d');
    if (octx) {
      const img = octx.createImageData(off.width, off.height);
      const nyq = sampleRate / 2;
      for (let y = 0; y < off.height; y++) {
        // Log frequency axis (bottom = 40Hz, top = Nyquist)
        const fracY = 1 - y / Math.max(1, off.height - 1);
        const hz = 40 * Math.pow(nyq / 40, fracY);
        const bin = Math.max(0, Math.min(bins - 1, Math.round((hz / nyq) * (bins - 1))));
        for (let x = 0; x < frames; x++) {
          const db = magnitudesDb[x * bins + bin];
          const norm = Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
          // Thermal Plajah gradient: void -> #6B0099 -> #D40055 -> #FF8C00 -> #FFFFFF
          let r = 10, g = 8, b = 22;
          if (norm < 0.35) {
            const u = norm / 0.35;
            r = Math.round(10 + u * 97); g = Math.round(8 + u * 0); b = Math.round(22 + u * 131);
          } else if (norm < 0.65) {
            const u = (norm - 0.35) / 0.3;
            r = Math.round(107 + u * 105); g = Math.round(8 + u * 0); b = Math.round(153 - u * 68);
          } else if (norm < 0.88) {
            const u = (norm - 0.65) / 0.23;
            r = Math.round(212 + u * 43); g = Math.round(8 + u * 132); b = Math.round(85 - u * 85);
          } else {
            const u = (norm - 0.88) / 0.12;
            r = 255; g = Math.round(140 + u * 115); b = Math.round(u * 255);
          }
          const idx = (y * off.width + x) * 4;
          img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0, w, h);
    }

    // Draw Spot Heal Painted Regions Overlay
    const nyq = sampleRate / 2;
    const hzToY = (hz: number) => {
      const f = Math.log(Math.max(40, hz) / 40) / Math.log(nyq / 40);
      return (1 - Math.max(0, Math.min(1, f))) * h;
    };
    for (const reg of settings.spotHealRegions) {
      const x0 = (reg.startSec / Math.max(0.01, durationSec)) * w;
      const x1 = (reg.endSec / Math.max(0.01, durationSec)) * w;
      const yTop = hzToY(reg.highHz);
      const yBot = hzToY(reg.lowHz);
      ctx.strokeStyle = '#06D6A0';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x0, yTop, Math.max(8, x1 - x0), Math.max(10, yBot - yTop));
      ctx.setLineDash([]);
    }

    // Draw Noise Print Capture Overlay if present
    if (settings.noisePrint && durationSec > 0) {
      const x0 = (settings.noisePrint.startSec / durationSec) * w;
      const x1 = (settings.noisePrint.endSec / durationSec) * w;
      ctx.fillStyle = 'rgba(0,218,243,0.16)';
      ctx.fillRect(x0, 0, Math.max(6, x1 - x0), h);
      ctx.strokeStyle = '#00DAF3';
      ctx.strokeRect(x0, 0, Math.max(6, x1 - x0), h);
    }
  }, [spectrogram, settings.spotHealRegions, settings.noisePrint, durationSec, viewMode]);

  const stopPlayback = useCallback(() => {
    try { playNodeRef.current?.stop(); } catch {}
    playNodeRef.current = null;
    setIsPlaying(false);
  }, []);

  const togglePlayback = useCallback(() => {
    if (isPlaying) { stopPlayback(); return; }
    if (!activeChannels || !clip) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtxRef.current) audioCtxRef.current = new AC();
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();
    const buf = ctx.createBuffer(2, activeChannels[0].length, clip.sampleRate);
    buf.getChannelData(0).set(activeChannels[0]);
    buf.getChannelData(1).set(activeChannels[1]);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => setIsPlaying(false);
    playNodeRef.current = src;
    setIsPlaying(true);
    if (selection && selection.endSec > selection.startSec + 0.02) {
      src.start(0, selection.startSec, selection.endSec - selection.startSec);
    } else {
      src.start();
    }
  }, [isPlaying, stopPlayback, activeChannels, clip, selection]);

  useEffect(() => () => stopPlayback(), [stopPlayback]);

  // Push undo snapshot before destructive single-clip edit
  const commitEdit = useCallback((nextChannels: [Float32Array, Float32Array], label: string) => {
    if (!clip) return;
    setUndoStack((prev) => [...prev.slice(-14), clip]);
    const nextClip: ActiveStudioClip = { ...clip, channels: nextChannels };
    onUpdateClip(nextClip, label);
    setSelection(null);
    setStatusMsg(label);
  }, [clip, onUpdateClip]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    onUpdateClip(last, 'Undid last clip edit');
    setStatusMsg('Undid last clip edit');
  }, [undoStack, onUpdateClip]);

  const handleSpecPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    dragStartRef.current = { x0: (e.clientX - r.left) / r.width, y0: (e.clientY - r.top) / r.height };
  };

  const handleSpecPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current || !clip || durationSec <= 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x1 = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y1 = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const { x0, y0 } = dragStartRef.current;
    dragStartRef.current = null;

    const sStart = Math.min(x0, x1) * durationSec;
    const sEnd = Math.max(x0, x1) * durationSec;
    const nyq = clip.sampleRate / 2;
    const yToHz = (y: number) => 40 * Math.pow(nyq / 40, 1 - Math.max(0, Math.min(1, y)));

    if (tool === 'heal') {
      const padT = Math.max(0.03, (sEnd - sStart) < 0.02 ? 0.045 : 0);
      const lowHz = Math.min(yToHz(y0), yToHz(y1)) * 0.85;
      const highHz = Math.max(yToHz(y0), yToHz(y1)) * 1.18;
      const region: SpectralHealRegion = {
        id: `spot_${Date.now()}`,
        startSec: Math.max(0, sStart - padT),
        endSec: Math.min(durationSec, sEnd + padT),
        lowHz: Math.max(40, lowHz),
        highHz: Math.min(nyq * 0.95, Math.max(lowHz + 180, highHz)),
        strength: 1.0,
      };
      setSettings((p) => ({ ...p, spotHealRegions: [...p.spotHealRegions, region] }));
      setAbRepaired(true);
      setStatusMsg(`Spot-Healed ${Math.round(region.lowHz)}–${Math.round(region.highHz)} Hz (${region.startSec.toFixed(2)}s–${region.endSec.toFixed(2)}s)`);
    } else if (tool === 'noise') {
      const endSafe = sEnd - sStart < 0.08 ? Math.min(durationSec, sStart + 0.25) : sEnd;
      const np = captureNoisePrintFromRange(clip.channels, clip.sampleRate, sStart, endSafe);
      setSettings((p) => ({ ...p, noisePrint: np, denoiseEnabled: true }));
      setAbRepaired(true);
      setStatusMsg(`Captured Noise Print (${sStart.toFixed(2)}s–${endSafe.toFixed(2)}s) & enabled Spectral Denoise!`);
    } else {
      if (sEnd - sStart > 0.01) {
        setSelection({ startSec: sStart, endSec: sEnd });
        setStatusMsg(`Selected ${sStart.toFixed(2)}s – ${sEnd.toFixed(2)}s (${(sEnd - sStart).toFixed(2)}s)`);
      } else {
        setSelection(null);
      }
    }
  };

  if (!clip) {
    return (
      <div className="rounded-[24px] p-8 border text-center space-y-2" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}>
        <AudioWaveform className="w-8 h-8 mx-auto opacity-50" />
        <div className="text-sm font-black">No Clip Loaded in Edit &amp; Repair</div>
        <p className="text-xs opacity-65">Generate a sound in Create &amp; Perform, Bounce a 3D Morph, or grab a clip from Fabula / Chora / KERA to edit and repair it here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ── TOP EDITOR TOOLBAR ── */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] p-2.5 border"
        style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={togglePlayback}
            className="h-8 px-3.5 rounded-full text-xs font-extrabold flex items-center gap-1.5"
            style={{ background: 'var(--pj-orange, #FF8C00)', color: '#140804' }}
          >
            {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Stop' : 'Play'}
          </button>

          {([
            { id: 'heal' as EditorTool, label: '🩹 Spot Heal Brush' },
            { id: 'select' as EditorTool, label: '✂️ Range Select' },
            { id: 'noise' as EditorTool, label: '🎯 Capture Noise Print' },
          ]).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTool(t.id)}
              className="h-8 px-3 rounded-full text-xs font-extrabold transition-all"
              style={{
                background: tool === t.id ? '#06D6A0' : 'transparent',
                color: tool === t.id ? '#041A14' : 'inherit',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-full border" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}>
            {(['split', 'wave', 'spec'] as ViewMode[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setViewMode(v)}
                className="h-6 px-2.5 rounded-full text-[11px] font-bold"
                style={{
                  background: viewMode === v ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent',
                  color: viewMode === v ? '#fff' : 'inherit',
                }}
              >
                {v === 'split' ? 'Split Spectral' : v === 'wave' ? 'Waveform' : 'Spectrogram'}
              </button>
            ))}
          </div>

          <div className="inline-flex p-1 rounded-full border" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}>
            {(['basic', 'advanced'] as DepthMode[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDepthMode(d)}
                className="h-6 px-2.5 rounded-full text-[11px] font-bold capitalize"
                style={{
                  background: depthMode === d ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent',
                  color: depthMode === d ? '#fff' : 'inherit',
                }}
              >
                {d}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAbRepaired((v) => !v)}
            className="h-8 px-3 rounded-full text-xs font-extrabold border"
            style={{
              borderColor: abRepaired ? '#06D6A0' : '#FF8C00',
              background: abRepaired ? 'rgba(6,214,160,0.16)' : 'rgba(255,140,0,0.16)',
              color: abRepaired ? '#06D6A0' : '#FF8C00',
            }}
          >
            {abRepaired ? 'A/B: Repaired' : 'A/B: Original'}
          </button>

          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="h-8 px-2.5 rounded-full text-xs font-bold border disabled:opacity-35 flex items-center gap-1"
            style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
        </div>
      </div>

      {/* ── MAIN WORKBENCH: DUAL CANVAS (8 COLS) + REPAIR RACK (4 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 space-y-3">
          <div className="rounded-[24px] overflow-hidden border" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}>
            <div
              className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[11px]"
              style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
            >
              <span className="font-bold">
                {clip.name} · {(clip.sampleRate / 1000).toFixed(1)} kHz · {durationSec.toFixed(2)}s
              </span>
              <span className="font-bold" style={{ color: '#06D6A0' }}>
                {settings.spotHealRegions.length > 0
                  ? `${settings.spotHealRegions.length} spectral spot(s) healed`
                  : tool === 'heal'
                    ? 'Drag on spectrogram to spot-heal glitches'
                    : tool === 'noise'
                      ? 'Drag over quiet floor to capture noise print'
                      : 'Drag to select range for trim/cut/silence'}
              </span>
            </div>

            {viewMode !== 'spec' && (
              <div className="h-[130px] border-b" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
                <canvas
                  ref={waveCanvasRef}
                  onPointerDown={handleSpecPointerDown}
                  onPointerUp={handleSpecPointerUp}
                  className="w-full h-full block cursor-crosshair"
                />
              </div>
            )}
            {viewMode !== 'wave' && (
              <div className="h-[190px]">
                <canvas
                  ref={specCanvasRef}
                  onPointerDown={handleSpecPointerDown}
                  onPointerUp={handleSpecPointerUp}
                  className="w-full h-full block cursor-crosshair"
                />
              </div>
            )}
          </div>

          {/* BASIC SINGLE-CLIP ACTIONS */}
          <div
            className="rounded-[20px] p-3 border flex flex-wrap items-center gap-2"
            style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
          >
            <button
              type="button"
              onClick={() => {
                const s = selection ?? { startSec: durationSec * 0.08, endSec: durationSec * 0.92 };
                commitEdit(trimClip(clip.channels, clip.sampleRate, s.startSec, s.endSec), 'Trimmed clip to range');
              }}
              className="h-8 px-3 rounded-full text-xs font-bold border flex items-center gap-1"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              <Scissors className="w-3.5 h-3.5" /> Trim / Crop
            </button>
            <button
              type="button"
              disabled={!selection}
              onClick={() => selection && commitEdit(cutRange(clip.channels, clip.sampleRate, selection.startSec, selection.endSec), 'Cut selected range')}
              className="h-8 px-3 rounded-full text-xs font-bold border disabled:opacity-40"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              Cut
            </button>
            <button
              type="button"
              disabled={!selection}
              onClick={() => selection && commitEdit(silenceRange(clip.channels, clip.sampleRate, selection.startSec, selection.endSec), 'Silenced selected range')}
              className="h-8 px-3 rounded-full text-xs font-bold border disabled:opacity-40 flex items-center gap-1"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              <VolumeX className="w-3.5 h-3.5" /> Silence
            </button>
            <button
              type="button"
              onClick={() => commitEdit(applySCurveFade(clip.channels, clip.sampleRate, Math.min(0.25, durationSec * 0.12), Math.min(0.35, durationSec * 0.16)), 'Applied S-curve Fade In / Out')}
              className="h-8 px-3 rounded-full text-xs font-bold border"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              ◢ Fade In/Out
            </button>
            <button
              type="button"
              onClick={() => commitEdit(reverseClip(clip.channels), 'Reversed clip')}
              className="h-8 px-3 rounded-full text-xs font-bold border"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              ⇄ Reverse
            </button>
            <button
              type="button"
              onClick={() => commitEdit(normalizeClipLufs(clip.channels, clip.sampleRate, -14, -1), 'Normalized to -14 LUFS / -1 dBTP')}
              className="h-8 px-3 rounded-full text-xs font-bold border"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              📏 Normalize (-14 LUFS)
            </button>
            {settings.spotHealRegions.length > 0 && (
              <button
                type="button"
                onClick={() => setSettings((p) => ({ ...p, spotHealRegions: [] }))}
                className="h-8 px-3 rounded-full text-xs font-bold border ml-auto flex items-center gap-1"
                style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
              >
                <Eraser className="w-3.5 h-3.5" /> Clear Spots
              </button>
            )}
          </div>

          {/* ADVANCED STRIP: WSOLA TIME-STRETCH, PITCH, GAIN, DC OFFSET, 5-BAND EQ */}
          {depthMode === 'advanced' && (
            <div
              className="rounded-[20px] p-4 border space-y-3 text-xs"
              style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
            >
              <div className="flex items-center justify-between">
                <span className="font-extrabold flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5" style={{ color: '#00DAF3' }} />
                  Advanced Single-Clip Shaping (WSOLA Time-Stretch · Pitch · 5-Band EQ)
                </span>
                <button
                  type="button"
                  onClick={() => commitEdit(removeDcOffset(clip.channels), 'Removed DC Offset')}
                  className="h-7 px-2.5 rounded-full text-[11px] font-bold border"
                  style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
                >
                  Remove DC Offset
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between font-bold opacity-75"><span>Time-Stretch</span><span>{tempoPct}%</span></div>
                  <input type="range" min={50} max={200} value={tempoPct} onChange={(e) => setTempoPct(Number(e.target.value))} className="w-full accent-[#FF8C00]" />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between font-bold opacity-75"><span>Pitch Shift</span><span>{pitchSemi >= 0 ? `+${pitchSemi}` : pitchSemi} st</span></div>
                  <input type="range" min={-12} max={12} value={pitchSemi} onChange={(e) => setPitchSemi(Number(e.target.value))} className="w-full accent-[#FF8C00]" />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between font-bold opacity-75"><span>Clip Gain</span><span>{gainDb >= 0 ? `+${gainDb}` : gainDb} dB</span></div>
                  <input type="range" min={-18} max={18} value={gainDb} onChange={(e) => setGainDb(Number(e.target.value))} className="w-full accent-[#00DAF3]" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    let next = timeStretchAndPitchClip(clip.channels, clip.sampleRate, tempoPct / 100, pitchSemi);
                    if (gainDb !== 0) next = applyClipGainDb(next, gainDb);
                    commitEdit(next, `Applied Time ${tempoPct}% / Pitch ${pitchSemi}st / Gain ${gainDb}dB`);
                    setTempoPct(100); setPitchSemi(0); setGainDb(0);
                  }}
                  className="h-7 px-3.5 rounded-full text-[11px] font-extrabold"
                  style={{ background: 'var(--pj-orange, #FF8C00)', color: '#140804' }}
                >
                  Apply Stretch / Pitch / Gain
                </button>
              </div>

              {/* 5-Band Parametric EQ (80 · 250 · 1k · 4k · 12k Hz) */}
              <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={settings.eqEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, eqEnabled: e.target.checked }))}
                    className="accent-[#00DAF3]"
                  />
                  5-Band Parametric EQ (80 · 250 · 1k · 4k · 12k Hz)
                </label>
                <div className="grid grid-cols-5 gap-2 text-[10px]">
                  {([
                    ['low80Db', '80 Hz'],
                    ['lowMid250Db', '250 Hz'],
                    ['mid1kDb', '1 kHz'],
                    ['highMid4kDb', '4 kHz'],
                    ['air12kDb', '12 kHz'],
                  ] as const).map(([key, lbl]) => (
                    <div key={key} className="space-y-1 text-center">
                      <div className="font-bold opacity-75">{lbl}</div>
                      <input
                        type="range" min={-12} max={12} value={settings.eq[key]}
                        onChange={(e) => setSettings((p) => ({ ...p, eqEnabled: true, eq: { ...p.eq, [key]: Number(e.target.value) } }))}
                        className="w-full accent-[#00DAF3]"
                      />
                      <div className="font-mono">{settings.eq[key] >= 0 ? `+${settings.eq[key]}` : settings.eq[key]} dB</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
            <span className="opacity-70">{statusMsg}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSendToMorph({ ...clip, channels: activeChannels || clip.channels })}
                className="font-extrabold hover:underline"
                style={{ color: '#00DAF3' }}
              >
                Send to Morph &amp; Warp 3D →
              </button>
              <button
                type="button"
                onClick={() => onSendToClone({ ...clip, channels: activeChannels || clip.channels })}
                className="font-extrabold hover:underline"
                style={{ color: '#D0BCFF' }}
              >
                Clone DNA in KERA →
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT 4 COLS: PLAJAH HEALING & AUDIO REPAIR RACK */}
        <div
          className="lg:col-span-4 rounded-[24px] p-4 border flex flex-col justify-between gap-3"
          style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: '#06D6A0' }}>
                  Plajah Audio Repair
                </div>
                <div className="text-sm font-black">Healing &amp; Restoration Rack</div>
              </div>
              <button
                type="button"
                onClick={() => setSettings(createDefaultRepairSettings())}
                className="h-7 px-2.5 rounded-full text-[10px] font-bold border flex items-center gap-1"
                style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>

            {/* 1. Spectral Denoise + Noise Print */}
            <div className="p-3 rounded-2xl border space-y-1.5 text-xs" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox" checked={settings.denoiseEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, denoiseEnabled: e.target.checked }))}
                    className="accent-[#06D6A0]"
                  />
                  Spectral Denoise
                </label>
                <span className="font-mono font-bold" style={{ color: '#06D6A0' }}>-{settings.denoiseReductionDb} dB</span>
              </div>
              <input
                type="range" min={0} max={32} value={settings.denoiseReductionDb}
                onChange={(e) => setSettings((p) => ({ ...p, denoiseEnabled: true, denoiseReductionDb: Number(e.target.value) }))}
                className="w-full accent-[#06D6A0]"
              />
              <div className="text-[10px] opacity-65">
                {settings.noisePrint
                  ? `Custom noise print (${settings.noisePrint.startSec.toFixed(2)}s–${settings.noisePrint.endSec.toFixed(2)}s)`
                  : 'Uses auto floor profile (or use Capture Noise Print tool)'}
              </div>
            </div>

            {/* 2. Auto De-Click / De-Pop */}
            <div className="p-3 rounded-2xl border space-y-1.5 text-xs" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox" checked={settings.deClickEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, deClickEnabled: e.target.checked }))}
                    className="accent-[#FF8C00]"
                  />
                  Auto De-Click / De-Pop
                </label>
                <span className="font-mono text-[10px] font-bold" style={{ color: '#FF8C00' }}>
                  {repairResult?.clicksRepaired ? `${repairResult.clicksRepaired} fixed` : `${Math.round(settings.deClickSensitivity * 100)}%`}
                </span>
              </div>
              <input
                type="range" min={10} max={100} value={Math.round(settings.deClickSensitivity * 100)}
                onChange={(e) => setSettings((p) => ({ ...p, deClickEnabled: true, deClickSensitivity: Number(e.target.value) / 100 }))}
                className="w-full accent-[#FF8C00]"
              />
            </div>

            {/* 3. De-Clip Peak Restore */}
            <div className="p-3 rounded-2xl border space-y-1.5 text-xs" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox" checked={settings.deClipEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, deClipEnabled: e.target.checked }))}
                    className="accent-[#D40055]"
                  />
                  De-Clip Peak Restore
                </label>
                <span className="font-mono text-[10px] font-bold" style={{ color: '#D40055' }}>
                  {repairResult?.clippedSamplesRestored ? `${repairResult.clippedSamplesRestored} smp` : `${Math.round(settings.deClipThreshold * 100)}%`}
                </span>
              </div>
              <input
                type="range" min={75} max={99} value={Math.round(settings.deClipThreshold * 100)}
                onChange={(e) => setSettings((p) => ({ ...p, deClipEnabled: true, deClipThreshold: Number(e.target.value) / 100 }))}
                className="w-full accent-[#D40055]"
              />
            </div>

            {/* 4. Multi-Harmonic De-Hum + Rumble Cut */}
            <div className="p-3 rounded-2xl border space-y-1.5 text-xs" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox" checked={settings.deHumEnabled}
                    onChange={(e) => setSettings((p) => ({ ...p, deHumEnabled: e.target.checked }))}
                    className="accent-[#00DAF3]"
                  />
                  De-Hum &amp; Rumble Cut
                </label>
                <div className="inline-flex gap-1">
                  {([50, 60] as const).map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => setSettings((p) => ({ ...p, deHumEnabled: true, humFreqHz: hz }))}
                      className="px-2 py-0.5 rounded-full text-[10px] font-extrabold border"
                      style={{
                        borderColor: settings.humFreqHz === hz ? '#00DAF3' : 'var(--pj-border, rgba(255,255,255,0.14))',
                        color: settings.humFreqHz === hz ? '#00DAF3' : 'inherit',
                      }}
                    >
                      {hz}Hz
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <label>
                  <span className="opacity-70">Notch {Math.round(settings.humAmount * 100)}%</span>
                  <input type="range" min={0} max={100} value={Math.round(settings.humAmount * 100)} onChange={(e) => setSettings((p) => ({ ...p, deHumEnabled: true, humAmount: Number(e.target.value) / 100 }))} className="w-full accent-[#00DAF3]" />
                </label>
                <label>
                  <span className="opacity-70">HPF {settings.rumbleHpfHz} Hz</span>
                  <input type="range" min={0} max={140} value={settings.rumbleHpfHz} onChange={(e) => setSettings((p) => ({ ...p, deHumEnabled: true, rumbleHpfHz: Number(e.target.value) }))} className="w-full accent-[#00DAF3]" />
                </label>
              </div>
            </div>

            {/* 5. De-Reverb & De-Ess */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-2xl border space-y-1" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
                <label className="flex items-center gap-1.5 font-bold text-[11px]">
                  <input type="checkbox" checked={settings.deReverbEnabled} onChange={(e) => setSettings((p) => ({ ...p, deReverbEnabled: e.target.checked }))} className="accent-[#D0BCFF]" />
                  De-Reverb
                </label>
                <input type="range" min={0} max={100} value={Math.round(settings.deReverbAmount * 100)} onChange={(e) => setSettings((p) => ({ ...p, deReverbEnabled: true, deReverbAmount: Number(e.target.value) / 100 }))} className="w-full accent-[#D0BCFF]" />
              </div>
              <div className="p-2.5 rounded-2xl border space-y-1" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
                <label className="flex items-center gap-1.5 font-bold text-[11px]">
                  <input type="checkbox" checked={settings.deEssEnabled} onChange={(e) => setSettings((p) => ({ ...p, deEssEnabled: e.target.checked }))} className="accent-[#FF8C00]" />
                  De-Ess
                </label>
                <input type="range" min={0} max={100} value={Math.round(settings.deEssAmount * 100)} onChange={(e) => setSettings((p) => ({ ...p, deEssEnabled: true, deEssAmount: Number(e.target.value) / 100 }))} className="w-full accent-[#FF8C00]" />
              </div>
            </div>
          </div>

          {/* Bake Repair Permanently CTA */}
          <button
            type="button"
            onClick={() => {
              if (!repairResult) return;
              commitEdit(repairResult.channels, 'Baked Plajah Audio Repair chain permanently into clip');
              setSettings(createDefaultRepairSettings());
            }}
            className="w-full h-10 rounded-full text-xs font-extrabold text-white flex items-center justify-center gap-1.5 hover:brightness-110 transition-all"
            style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }}
          >
            <Check className="w-4 h-4" />
            Bake Repair Into Clip
          </button>
        </div>
      </div>
    </div>
  );
};

export default SfxClipEditorRepair;
