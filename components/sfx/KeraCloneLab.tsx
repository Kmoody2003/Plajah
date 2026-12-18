/**
 * components/sfx/KeraCloneLab.tsx — KERA Acoustic Cloning & Generative Resynthesis Studio.
 *
 * Drop any audio clip (or grab the active Fabula / Chora clip or current SFX render), inspect its
 * extracted 24-band Acoustic DNA + 16 modal resonances, synthesize infinite non-repeating
 * generative variations (Seamless Ambience/Room/Crowd, Physical Modal Punch/Hit, or Granular Hybrid),
 * and send straight to KERA Sampler as a playable multi-RR kit or into the SFX Design Stack!
 */

import React, { useRef, useState } from 'react';
import { AudioWaveform, Layers, Piano, Play, Sparkles, Upload, Wand2 } from 'lucide-react';
import {
  analyzeAcousticDna,
  createDefaultCloneRecipe,
  renderKeraClone,
} from '../../services/sfx/keraCloneResynth';
import type { CloneSynthMode, KeraCloneRecipe } from '../../services/sfx/types';
import { keraProgramFromClone } from '../../services/melos/instruments/kera/synthProgram';
import type { KeraProgram } from '../../services/melos/instruments/kera/zones';

interface KeraCloneLabProps {
  recipe: KeraCloneRecipe | null;
  sourceChannels: Float32Array[] | null;
  onChangeRecipe: (next: KeraCloneRecipe) => void;
  onLoadSourceAudio: (name: string, channels: Float32Array[], sampleRate: number) => void;
  onAuditionBuffer: (channels: Float32Array[], sampleRate: number, loop?: boolean) => void;
  onAddCloneLayer: (recipe: KeraCloneRecipe, channels?: Float32Array[], sampleRate?: number) => void;
  onSendToKera?: (program: KeraProgram) => void | Promise<void>;
  onGrabHostClip?: () => Promise<{ name: string; blob: Blob } | null>;
  onCloneCurrentMix: () => void;
}

export const KeraCloneLab: React.FC<KeraCloneLabProps> = ({
  recipe,
  sourceChannels,
  onChangeRecipe,
  onLoadSourceAudio,
  onAuditionBuffer,
  onAddCloneLayer,
  onSendToKera,
  onGrabHostClip,
  onCloneCurrentMix,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string>('Drop any clip (punch, room tone, crowd, door, rain) to extract Acoustic DNA & clone');
  const [cloneDuration, setCloneDuration] = useState<number>(3.0);
  const [cloneSeed, setCloneSeed] = useState<number>(1024);
  const [busy, setBusy] = useState(false);

  const decodeBlob = async (blob: Blob, name: string) => {
    setBusy(true);
    setStatus(`Analyzing Acoustic DNA of "${name}"…`);
    try {
      const ctx = new AudioContext();
      const ab = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      void ctx.close().catch(() => {});
      const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, c) =>
        decoded.getChannelData(c).slice(),
      );
      const dna = analyzeAcousticDna(channels, decoded.sampleRate, name);
      const next = createDefaultCloneRecipe(dna, `clone_src_${dna.id}`);
      setCloneDuration(next.mode === 'seamless_texture' ? Math.max(4, Math.min(12, Math.round(dna.durationSec * 2))) : Math.max(0.4, Math.min(4, Number(dna.durationSec.toFixed(2)))));
      onLoadSourceAudio(name, channels, decoded.sampleRate);
      onChangeRecipe(next);
      setStatus(`Cloned "${name}" · Archetype: ${dna.archetype.toUpperCase()} · ${dna.modes.length} modes · Fundamental ${dna.fundamentalHz} Hz`);
    } catch (err: any) {
      setStatus(`Could not decode audio: ${err?.message || 'unsupported format'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleFiles = async (files: FileList | File[]) => {
    const f = Array.from(files)[0];
    if (!f) return;
    await decodeBlob(f, f.name.replace(/\.[^.]+$/, ''));
  };

  const handleGrabHost = async () => {
    if (!onGrabHostClip) return;
    setBusy(true);
    try {
      const clip = await onGrabHostClip();
      if (!clip) {
        setStatus('No active clip selected in host timeline.');
        return;
      }
      await decodeBlob(clip.blob, clip.name);
    } finally {
      setBusy(false);
    }
  };

  const auditionClone = (nextSeed?: number) => {
    if (!recipe) return;
    const s = nextSeed ?? cloneSeed;
    const out = renderKeraClone(recipe, {
      durationSec: cloneDuration,
      sampleRate: recipe.dna.sampleRate || 48000,
      seed: s,
      sourceChannels: sourceChannels ?? undefined,
    });
    onAuditionBuffer([out.L, out.R], out.sampleRate, recipe.seamlessLoop);
  };

  const compileToKera = async () => {
    if (!recipe || !onSendToKera) return;
    setBusy(true);
    setStatus('Compiling multi-RR KERA generative clone program…');
    try {
      const prog = keraProgramFromClone(recipe, {
        sourceChannels: sourceChannels ?? undefined,
        durationSec: cloneDuration,
        sampleRate: recipe.dna.sampleRate || 48000,
        seed: cloneSeed,
      });
      await onSendToKera(prog);
      setStatus(`Loaded "${prog.name}" into KERA (${prog.samples.length} generative zones · ${recipe.roundRobins}× RR)!`);
    } finally {
      setBusy(false);
    }
  };

  const dna = recipe?.dna;

  return (
    <div className="space-y-3.5">
      {/* Dropzone & Source Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileRef.current?.click()}
          className="lg:col-span-2 rounded-xl border-2 border-dashed border-[#00DAF3]/35 bg-[#00DAF3]/[0.05] hover:bg-[#00DAF3]/[0.09] px-4 py-3.5 flex items-center gap-3 cursor-pointer transition-colors"
        >
          <Upload size={18} className="text-[#00DAF3] shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold text-white truncate">
              Drop ANY Sound Clip to Clone &amp; Resynthesize with KERA
            </div>
            <div className="text-[10.5px] text-white/55 truncate">{status}</div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".wav,.mp3,.ogg,.flac,.aiff,.m4a,audio/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex flex-col gap-1.5 justify-center">
          <button
            type="button"
            disabled={busy}
            onClick={onCloneCurrentMix}
            className="h-9 px-3 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/10 text-[11px] font-semibold text-white flex items-center justify-center gap-1.5"
          >
            <Wand2 size={13} className="text-[#B84DFF]" /> Clone Current SFX Studio Mix
          </button>
          {onGrabHostClip && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGrabHost()}
              className="h-9 px-3 rounded-lg border border-[#FF8C00]/45 bg-[#FF8C00]/12 hover:bg-[#FF8C00]/20 text-[11px] font-semibold text-[#FFB966] flex items-center justify-center gap-1.5"
            >
              <AudioWaveform size={13} /> Grab Selected Timeline Clip
            </button>
          )}
        </div>
      </div>

      {/* Acoustic DNA Visualizer + Generative Clone Controls */}
      {recipe && dna ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left: Extracted Acoustic DNA Fingerprint */}
          <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0B0B11] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#00DAF3]">
                Extracted Acoustic DNA
              </span>
              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase bg-[#B84DFF]/20 text-[#E0B8FF] border border-[#B84DFF]/40">
                {dna.archetype}
              </span>
            </div>

            <div className="text-[12px] font-semibold text-white truncate">{dna.sourceName}</div>

            {/* 24-Band Spectral Envelope Fingerprint */}
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-white/40 mb-1">
                24-Band Spectral Profile (45 Hz – 16 kHz)
              </div>
              <div className="h-20 flex items-end gap-[2px] rounded-lg bg-black/50 p-1.5 border border-white/5">
                {dna.spectralBands.map((v, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-t-sm"
                    style={{
                      height: `${Math.max(4, Math.round(v * 100))}%`,
                      background:
                        i < 6 ? '#FF8C00' : i < 14 ? '#00DAF3' : '#B84DFF',
                      opacity: 0.35 + v * 0.65,
                    }}
                    title={`${dna.bandCentersHz[i]} Hz: ${Math.round(v * 100)}%`}
                  />
                ))}
              </div>
            </div>

            {/* Acoustic Telemetry Chips */}
            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5 border border-white/5">
                <div className="text-white/40 text-[8.5px]">FUNDAMENTAL</div>
                <div className="text-white font-bold">{dna.fundamentalHz} Hz</div>
              </div>
              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5 border border-white/5">
                <div className="text-white/40 text-[8.5px]">CREST / SNAP</div>
                <div className="text-white font-bold">{dna.crestDb.toFixed(1)} dB</div>
              </div>
              <div className="rounded-lg bg-white/[0.04] px-2 py-1.5 border border-white/5">
                <div className="text-white/40 text-[8.5px]">MOD CADENCE</div>
                <div className="text-white font-bold">{dna.modRateHz.toFixed(1)} Hz</div>
              </div>
            </div>

            {/* Extracted Modal Resonances */}
            <div className="text-[9.5px] text-white/50 font-mono">
              Top Modes:{' '}
              {dna.modes.slice(0, 6).map((m) => `${Math.round(m.freqHz)}Hz`).join(' · ') || 'Broadband texture'}
            </div>
          </div>

          {/* Right: KERA Resynthesis Controls */}
          <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0B0B11] p-3 space-y-3">
            {/* Clone Synthesis Engine Mode */}
            <div className="flex flex-wrap gap-1.5">
              {([
                ['seamless_texture', 'Infinite Seamless Ambience / Room / Crowd'],
                ['modal_impact', 'Physical Modal Punch / Hit (Multi-RR)'],
                ['granular_hybrid', 'KERA Granular Hybrid Cloud'],
              ] as [CloneSynthMode, string][]).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    onChangeRecipe({
                      ...recipe,
                      mode: m,
                      seamlessLoop: m === 'seamless_texture',
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold border transition-colors"
                  style={
                    recipe.mode === m
                      ? { background: '#00DAF3', color: '#051A22', borderColor: '#00DAF3' }
                      : { background: 'rgba(255,255,255,0.03)', color: 'rgba(255,255,255,0.65)', borderColor: 'rgba(255,255,255,0.12)' }
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Morph & Physics Sliders */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-[10.5px]">
              {[
                { label: 'Generative Variation', val: recipe.variation, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%`, set: (v: number) => onChangeRecipe({ ...recipe, variation: v }) },
                { label: 'Physical Size / Pitch', val: recipe.sizeSemitones, min: -18, max: 18, step: 0.5, fmt: (v: number) => `${v > 0 ? '+' : ''}${v} st`, set: (v: number) => onChangeRecipe({ ...recipe, sizeSemitones: v }) },
                { label: 'Body Weight', val: recipe.weight, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%`, set: (v: number) => onChangeRecipe({ ...recipe, weight: v }) },
                { label: 'Hardness / Snap', val: recipe.hardness, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%`, set: (v: number) => onChangeRecipe({ ...recipe, hardness: v }) },
                { label: 'Grain / Event Density', val: recipe.density, min: 0.05, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%`, set: (v: number) => onChangeRecipe({ ...recipe, density: v }) },
                { label: 'Room / Distance', val: recipe.distance, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%`, set: (v: number) => onChangeRecipe({ ...recipe, distance: v }) },
              ].map((ctrl) => (
                <label key={ctrl.label} className="flex flex-col gap-1">
                  <div className="flex justify-between text-white/65">
                    <span>{ctrl.label}</span>
                    <span className="font-mono text-[#00DAF3]">{ctrl.fmt(ctrl.val)}</span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={ctrl.val}
                    onChange={(e) => ctrl.set(Number(e.target.value))}
                    className="w-full accent-[#00DAF3]"
                  />
                </label>
              ))}
            </div>

            {/* Duration, Seed, Seamless Loop & Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
              <label className="flex items-center gap-1.5 text-[10.5px] text-white/65">
                Length
                <input
                  type="number"
                  min={0.2}
                  max={30}
                  step={0.5}
                  value={cloneDuration}
                  onChange={(e) => setCloneDuration(Math.max(0.2, Math.min(30, Number(e.target.value) || 2)))}
                  className="w-16 h-7 rounded-md bg-black/50 border border-white/15 px-2 text-white font-mono text-[11px]"
                />
                s
              </label>

              <label className="flex items-center gap-1.5 text-[10.5px] text-white/65 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recipe.seamlessLoop}
                  onChange={(e) => onChangeRecipe({ ...recipe, seamlessLoop: e.target.checked })}
                  className="accent-[#06D6A0]"
                />
                Seamless Loop
              </label>

              <button
                type="button"
                onClick={() => {
                  const s = Math.floor(Math.random() * 999999);
                  setCloneSeed(s);
                  auditionClone(s);
                }}
                className="h-8 px-3 rounded-lg bg-[#00DAF3] text-black font-bold text-[11px] flex items-center gap-1.5"
              >
                <Play size={12} /> Audition New Take
              </button>

              <button
                type="button"
                onClick={() => onAddCloneLayer(recipe, sourceChannels ?? undefined, recipe.dna.sampleRate)}
                className="h-8 px-3 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/12 text-white font-semibold text-[11px] flex items-center gap-1.5"
              >
                <Layers size={12} /> Add as Layer
              </button>

              {onSendToKera && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void compileToKera()}
                  className="h-8 px-3 rounded-lg bg-gradient-to-r from-[#8B5CFF] to-[#00DAF3] text-white font-bold text-[11px] flex items-center gap-1.5 ml-auto"
                >
                  <Piano size={12} /> Load into KERA ({recipe.seamlessLoop ? 'Loop' : `${recipe.roundRobins}× RR`})
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-6 text-center text-[11.5px] text-white/50 space-y-2">
          <Sparkles size={20} className="mx-auto text-[#00DAF3]" />
          <div>
            Drop any real-world recording or click <strong>Clone Current SFX Studio Mix</strong> to extract its
            24-band spectral fingerprint &amp; modal resonances and generate endless non-repeating versions powered by KERA.
          </div>
        </div>
      )}
    </div>
  );
};
