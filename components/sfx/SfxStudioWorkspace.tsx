/**
 * components/sfx/SfxStudioWorkspace.tsx — Plajah Sound Studio (Performative Multi-Engine SFX Environment).
 *
 * Unites:
 *   1. Perform (Interactive XY Pad + 4–16 Layer Non-Destructive Stack + 4× Variations)
 *   2. Clone (KERA) — Acoustic DNA Analyzer & Infinite Generative Resynthesizer (Seamless Ambience/Room/Crowd + Multi-RR Hits)
 *   3. Code DSP — Safe Programmable Sound-as-Code Workbench
 *   4. Open Library — 260+ Instant Plajah Essentials + 1M+ Federated Open Web (Wikimedia/Archive/NASA/Openverse) + My Library
 *   5. Clip Editor & Master — 3-Band EQ, Transient Punch, Saturation, Stereo Room Reverb, Seamless Loop, LUFS & 24-bit WAV Export
 *
 * Mounts natively inside Plajah Forge, Fabula AUDIO → SOUND DESIGN, Chora DAW, and KERA Sampler.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Check,
  Cloud,
  Code2,
  Cpu,
  Download,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Piano,
  Play,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  compilePromptToSfxDesign,
  generateDesignVariations,
} from '../../services/sfx/promptToSfx';
import {
  instantiateEssentialDesign,
} from '../../services/sfx/essentialsVault';
import {
  analyzeAcousticDna,
  createDefaultCloneRecipe,
} from '../../services/sfx/keraCloneResynth';
import { loadLocalLibraryBlob } from '../../services/sfx/localLibraryStore';
import { proxiedOpenAudioUrl } from '../../services/sfx/openLibrarySources';
import { describeRightsBadge } from '../../services/sfx/rights';
import {
  fetchSfxEnginesStatus,
  generateNeuralSfx,
  linkSfxConnectorKey,
  revokeSfxConnectorKey,
  type SfxEnginesStatus,
} from '../../services/sfx/sfxGenerationClient';
import {
  renderSfxDesign,
  type RenderedSfxResult,
} from '../../services/sfx/sfxRenderEngine';
import {
  LAYER_COLORS,
  type KeraCloneRecipe,
  type SfxDesign,
  type SfxLayer,
  type SfxLibraryAsset,
  type SfxRenderReceipt,
} from '../../services/sfx/types';
import { keraProgramFromSfxDesign } from '../../services/melos/instruments/kera/synthProgram';
import type { KeraProgram } from '../../services/melos/instruments/kera/zones';
import { KeraCloneLab } from './KeraCloneLab';
import { SfxCodeWorkbench } from './SfxCodeWorkbench';
import { SfxLibraryBrowser } from './SfxLibraryBrowser';
import { SfxXyPad } from './SfxXyPad';

export type SfxStudioHostMode = 'forge' | 'fabula' | 'chora' | 'kera';
type StudioTab = 'perform' | 'clone' | 'code' | 'library' | 'master';
type GenRuntimeMode = 'instant' | 'local-gpu' | 'byok-elevenlabs' | 'plajah-cloud';

export interface SfxCommitPayload {
  blob: Blob;
  url: string;
  name: string;
  design: SfxDesign;
  receipt: SfxRenderReceipt;
}

export interface SfxStudioWorkspaceProps {
  hostMode: SfxStudioHostMode;
  initialPrompt?: string;
  initialDesign?: SfxDesign | null;
  initialTab?: StudioTab;
  compact?: boolean;
  commitLabel?: string;
  onCommitWav?: (payload: SfxCommitPayload) => void | Promise<void>;
  onSendToKera?: (program: KeraProgram, design: SfxDesign) => void | Promise<void>;
  onGrabHostClip?: () => Promise<{ name: string; blob: Blob } | null>;
  onClose?: () => void;
}

export const SfxStudioWorkspace: React.FC<SfxStudioWorkspaceProps> = ({
  hostMode,
  initialPrompt = 'heavy wet bone-crunch punch in a tiled subway tunnel',
  initialDesign = null,
  initialTab = 'perform',
  compact = false,
  commitLabel,
  onCommitWav,
  onSendToKera,
  onGrabHostClip,
  onClose,
}) => {
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [prompt, setPrompt] = useState(initialDesign?.prompt || initialPrompt);
  const [runtimeMode, setRuntimeMode] = useState<GenRuntimeMode>('instant');
  const [cloudConsent, setCloudConsent] = useState(false);
  const [design, setDesign] = useState<SfxDesign>(
    () => initialDesign || compilePromptToSfxDesign(initialPrompt),
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string>(() => design.layers[0]?.id || '');
  const [variations, setVariations] = useState<SfxDesign[]>([]);
  const [cloneRecipe, setCloneRecipe] = useState<KeraCloneRecipe | null>(null);
  const [cloneSourceChannels, setCloneSourceChannels] = useState<Float32Array[] | null>(null);

  // Decoded external PCM buffers for library / imported / AI / clone layers
  const externalBuffersRef = useRef<Record<string, { channels: Float32Array[]; sampleRate: number }>>({});

  // Live audio playback & render state
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopPreview, setLoopPreview] = useState(() => design.xy.mode === 'continuous');
  const [lastRender, setLastRender] = useState<RenderedSfxResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Engines & BYOK connectors status
  const [engineStatus, setEngineStatus] = useState<SfxEnginesStatus | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [elKeyInput, setElKeyInput] = useState('');
  const [fsKeyInput, setFsKeyInput] = useState('');

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const refreshEngines = useCallback(async () => {
    const st = await fetchSfxEnginesStatus();
    if (st) setEngineStatus(st);
  }, []);

  useEffect(() => {
    void refreshEngines();
  }, [refreshEngines]);

  const stopAudio = useCallback(() => {
    try {
      activeSourceRef.current?.stop();
      activeSourceRef.current?.disconnect();
    } catch {
      /* ignore */
    }
    activeSourceRef.current = null;
    setIsPlaying(false);
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  const getCtx = useCallback(async (): Promise<AudioContext> => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const playChannels = useCallback(
    async (channels: Float32Array[], sampleRate: number, loop = false) => {
      stopAudio();
      const ctx = await getCtx();
      const frames = channels[0]?.length ?? 0;
      if (!frames) return;
      const numCh = Math.min(2, channels.length);
      const ab = ctx.createBuffer(numCh, frames, sampleRate);
      for (let c = 0; c < numCh; c++) {
        ab.getChannelData(c).set(channels[c]);
      }
      const src = ctx.createBufferSource();
      src.buffer = ab;
      src.loop = loop;
      src.connect(ctx.destination);
      src.onended = () => {
        if (activeSourceRef.current === src) {
          activeSourceRef.current = null;
          setIsPlaying(false);
        }
      };
      activeSourceRef.current = src;
      setIsPlaying(true);
      src.start();
    },
    [getCtx, stopAudio],
  );

  // Render & play the active `SfxDesign`
  const renderAndPlay = useCallback(
    async (targetDesign: SfxDesign, overrideXy?: { x: number; y: number }, autoPlay = true) => {
      const rendered = renderSfxDesign(targetDesign, {
        externalBuffers: externalBuffersRef.current,
        bitDepth: 24,
        xyX: overrideXy?.x,
        xyY: overrideXy?.y,
      });
      setLastRender(rendered);
      if (autoPlay) {
        const shouldLoop = loopPreview || targetDesign.master.seamlessLoopSec > 0.05;
        await playChannels(rendered.channels, rendered.sampleRate, shouldLoop);
      }
      return rendered;
    },
    [loopPreview, playChannels],
  );

  // Initial silent render so waveform + LUFS meters populate immediately
  useEffect(() => {
    const r = renderSfxDesign(design, {
      externalBuffers: externalBuffersRef.current,
      bitDepth: 16,
    });
    setLastRender(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Decode remote/local Blob into PCM for layering or KERA cloning
  const decodeAudioBlob = useCallback(
    async (blob: Blob): Promise<{ channels: Float32Array[]; sampleRate: number }> => {
      const ctx = await getCtx();
      const ab = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, c) =>
        decoded.getChannelData(c).slice(),
      );
      return { channels, sampleRate: decoded.sampleRate };
    },
    [getCtx],
  );

  // Prompt submission across all 4 engines (Instant 4-Layer | Local GPU | BYOK | Cloud)
  const handlePromptGenerate = async () => {
    const clean = prompt.trim();
    if (!clean) return;

    if (runtimeMode === 'instant') {
      const compiled = compilePromptToSfxDesign(clean, {
        durationSec: design.durationSec,
        sampleRate: 48000,
      });
      setDesign(compiled);
      setSelectedLayerId(compiled.layers[0]?.id || '');
      setLoopPreview(compiled.xy.mode === 'continuous');
      setVariations([]);
      setTab('perform');
      await renderAndPlay(compiled, undefined, true);
      flash(`Compiled 4-layer performative preset for "${clean.slice(0, 42)}"`);
      return;
    }

    if ((runtimeMode === 'byok-elevenlabs' || runtimeMode === 'plajah-cloud') && !cloudConsent) {
      flash('Check "Cloud consent" first — Plajah never sends cloud audio jobs silently.');
      return;
    }

    setBusy(true);
    try {
      const res = await generateNeuralSfx({
        prompt: clean,
        runtime: runtimeMode,
        durationSec: Math.min(22, Math.max(1, design.durationSec)),
        cloudConsent: runtimeMode !== 'local-gpu' ? cloudConsent : undefined,
      });
      if (!res.ok || !res.blob) {
        flash(res.error || 'Neural SFX generation failed.');
        return;
      }
      const decoded = await decodeAudioBlob(res.blob);
      const assetKey = `ai_${Date.now().toString(36)}`;
      externalBuffersRef.current[assetKey] = decoded;
      const aiLayer: SfxLayer = {
        id: `layer_${Date.now().toString(36)}`,
        name: `${res.generation?.modelName || 'AI SFX'} · ${clean.slice(0, 24)}`,
        role: 'body',
        color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
        sourceKind: 'ai',
        assetId: assetKey,
        audioUrl: res.url,
        enabled: true,
        muted: false,
        solo: false,
        offsetSec: 0,
        trimStartSec: 0,
        fadeInSec: 0.005,
        fadeOutSec: 0.02,
        gainDb: 0,
        pan: 0,
        pitchSemis: 0,
        rate: 1,
        reverse: false,
        loop: false,
        hpfHz: 0,
        lpfHz: 0,
      };
      const nextDesign: SfxDesign = {
        ...design,
        name: clean.slice(0, 64),
        prompt: clean,
        durationSec: Math.max(design.durationSec, decoded.channels[0].length / decoded.sampleRate),
        layers: [aiLayer, ...design.layers.slice(0, 15)],
        rights: res.rights ?? design.rights,
        generation: res.generation,
        version: design.version + 1,
        updatedAt: new Date().toISOString(),
      };
      setDesign(nextDesign);
      setSelectedLayerId(aiLayer.id);
      setTab('perform');
      await renderAndPlay(nextDesign, undefined, true);
      flash(`Generated neural SFX via ${res.generation?.modelName || runtimeMode} and stacked into Layer 1!`);
    } finally {
      setBusy(false);
    }
  };

  // Layer mutation helpers
  const updateLayer = (id: string, patch: Partial<SfxLayer>) => {
    setDesign((prev) => ({
      ...prev,
      version: prev.version + 1,
      updatedAt: new Date().toISOString(),
      layers: prev.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
  };

  const removeLayer = (id: string) => {
    setDesign((prev) => {
      if (prev.layers.length <= 1) return prev;
      const nextLayers = prev.layers.filter((l) => l.id !== id);
      if (selectedLayerId === id) setSelectedLayerId(nextLayers[0]?.id || '');
      return { ...prev, layers: nextLayers, version: prev.version + 1, updatedAt: new Date().toISOString() };
    });
  };

  const addProceduralLayer = () => {
    if (design.layers.length >= 16) {
      flash('Maximum 16 layers reached.');
      return;
    }
    const idx = design.layers.length;
    const extra = compilePromptToSfxDesign(prompt || 'sub boom whoosh').layers[0];
    const nextLayer: SfxLayer = {
      ...extra,
      id: `layer_${Date.now().toString(36)}_${idx}`,
      name: `Layer ${idx + 1} (${extra.procedural?.engine || 'DSP'})`,
      color: LAYER_COLORS[idx % LAYER_COLORS.length],
    };
    setDesign((prev) => ({
      ...prev,
      layers: [...prev.layers, nextLayer],
      version: prev.version + 1,
      updatedAt: new Date().toISOString(),
    }));
    setSelectedLayerId(nextLayer.id);
  };

  // Fetch & decode any library asset (Essentials, Open Web via allowlisted proxy, or My Library OPFS)
  const resolveAssetPcm = async (
    asset: SfxLibraryAsset,
  ): Promise<{ channels: Float32Array[]; sampleRate: number } | null> => {
    if (asset.format === 'procedural') {
      const d = instantiateEssentialDesign(asset);
      const r = renderSfxDesign(d, { bitDepth: 16 });
      return { channels: r.channels, sampleRate: r.sampleRate };
    }
    if (asset.localKey) {
      const blob = await loadLocalLibraryBlob(asset);
      if (!blob) return null;
      return decodeAudioBlob(blob);
    }
    if (asset.previewUrl) {
      const res = await fetch(proxiedOpenAudioUrl(asset.previewUrl));
      if (!res.ok) throw new Error(`Audio stream returned ${res.status}`);
      const blob = await res.blob();
      return decodeAudioBlob(blob);
    }
    return null;
  };

  const handleAuditionAsset = async (asset: SfxLibraryAsset) => {
    setBusy(true);
    try {
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) {
        flash('Could not load audio for audition.');
        return;
      }
      await playChannels(pcm.channels, pcm.sampleRate, false);
    } catch (err: any) {
      flash(`Audition failed: ${err?.message || 'network/codec error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadAssetPreset = async (asset: SfxLibraryAsset) => {
    const next = instantiateEssentialDesign(asset);
    setDesign(next);
    setPrompt(asset.title);
    setSelectedLayerId(next.layers[0]?.id || '');
    setLoopPreview(next.xy.mode === 'continuous');
    setVariations([]);
    setTab('perform');
    await renderAndPlay(next, undefined, true);
    flash(`Loaded "${asset.title}" onto XY Performance Stage`);
  };

  const handleAddAssetAsLayer = async (asset: SfxLibraryAsset) => {
    if (design.layers.length >= 16) {
      flash('Maximum 16 layers reached.');
      return;
    }
    setBusy(true);
    try {
      if (asset.format === 'procedural') {
        const d = instantiateEssentialDesign(asset);
        const primary = d.layers[0];
        const nextLayer: SfxLayer = {
          ...primary,
          id: `layer_${Date.now().toString(36)}`,
          name: asset.title,
          color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
        };
        const nextDesign = {
          ...design,
          layers: [...design.layers, nextLayer],
          version: design.version + 1,
          updatedAt: new Date().toISOString(),
        };
        setDesign(nextDesign);
        setSelectedLayerId(nextLayer.id);
        setTab('perform');
        await renderAndPlay(nextDesign, undefined, true);
        flash(`Added "${asset.title}" to Design Stack`);
        return;
      }
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) {
        flash('Could not decode audio file.');
        return;
      }
      externalBuffersRef.current[asset.id] = pcm;
      const nextLayer: SfxLayer = {
        id: `layer_${Date.now().toString(36)}`,
        name: asset.title,
        role: 'layer',
        color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
        sourceKind: 'library',
        assetId: asset.id,
        audioUrl: asset.previewUrl,
        enabled: true,
        muted: false,
        solo: false,
        offsetSec: 0,
        trimStartSec: 0,
        fadeInSec: 0.004,
        fadeOutSec: 0.02,
        gainDb: 0,
        pan: 0,
        pitchSemis: 0,
        rate: 1,
        reverse: false,
        loop: false,
        hpfHz: 0,
        lpfHz: 0,
      };
      const nextDesign = {
        ...design,
        layers: [...design.layers, nextLayer],
        version: design.version + 1,
        updatedAt: new Date().toISOString(),
      };
      setDesign(nextDesign);
      setSelectedLayerId(nextLayer.id);
      setTab('perform');
      await renderAndPlay(nextDesign, undefined, true);
      flash(`Layered "${asset.title}" into Design Stack`);
    } catch (err: any) {
      flash(`Layer add failed: ${err?.message || 'error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCloneAssetInKera = async (asset: SfxLibraryAsset) => {
    setBusy(true);
    try {
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) {
        flash('Could not decode asset for KERA cloning.');
        return;
      }
      const dna = analyzeAcousticDna(pcm.channels, pcm.sampleRate, asset.title);
      const key = `clone_src_${dna.id}`;
      externalBuffersRef.current[key] = pcm;
      setCloneSourceChannels(pcm.channels);
      setCloneRecipe(createDefaultCloneRecipe(dna, key));
      setTab('clone');
      flash(`Extracted Acoustic DNA of "${asset.title}" — ready to clone in KERA!`);
    } catch (err: any) {
      flash(`Clone analysis failed: ${err?.message || 'error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCloneCurrentMix = () => {
    const rendered =
      lastRender ??
      renderSfxDesign(design, { externalBuffers: externalBuffersRef.current, bitDepth: 16 });
    const dna = analyzeAcousticDna(rendered.channels, rendered.sampleRate, design.name);
    const key = `clone_src_${dna.id}`;
    externalBuffersRef.current[key] = {
      channels: rendered.channels,
      sampleRate: rendered.sampleRate,
    };
    setCloneSourceChannels(rendered.channels);
    setCloneRecipe(createDefaultCloneRecipe(dna, key));
    flash(`Cloned current mix "${design.name}" into KERA DNA lab!`);
  };

  // Export 24-bit WAV download
  const handleDownloadWav = () => {
    const rendered = renderSfxDesign(design, {
      externalBuffers: externalBuffersRef.current,
      bitDepth: 24,
    });
    setLastRender(rendered);
    const blob = new Blob([rendered.wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(design.name || 'plajah-sfx').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 48)}.wav`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    flash(`Exported 48kHz / 24-bit WAV (${rendered.receipt.estimatedLufs} LUFS)`);
  };

  // Commit rendered 24-bit WAV to host app (Fabula Timeline, Forge Feed, or Chora DAW)
  const handleCommitHost = async () => {
    if (!onCommitWav) return;
    setBusy(true);
    try {
      const rendered = renderSfxDesign(design, {
        externalBuffers: externalBuffersRef.current,
        bitDepth: 24,
      });
      setLastRender(rendered);
      const blob = new Blob([rendered.wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      await onCommitWav({
        blob,
        url,
        name: design.name,
        design,
        receipt: rendered.receipt,
      });
      flash(`Committed "${design.name}" (${rendered.receipt.durationSec}s · 24-bit WAV)`);
    } finally {
      setBusy(false);
    }
  };

  // Compile active multi-layer SFX design straight into a playable Multi-RR KERA Sampler Program!
  const handleCompileDesignToKera = async () => {
    if (!onSendToKera) return;
    setBusy(true);
    try {
      const prog = keraProgramFromSfxDesign(design, {
        externalBuffers: externalBuffersRef.current,
      });
      await onSendToKera(prog, design);
      flash(`Loaded "${prog.name}" into KERA (${prog.samples.length} samples · multi-velocity/RR)!`);
    } finally {
      setBusy(false);
    }
  };

  const selectedLayer = useMemo(
    () => design.layers.find((l) => l.id === selectedLayerId) || design.layers[0],
    [design.layers, selectedLayerId],
  );

  const rightsBadge = describeRightsBadge(design.rights);

  const defaultCommitText =
    commitLabel ||
    (hostMode === 'fabula'
      ? 'Commit to Fabula Timeline'
      : hostMode === 'chora'
      ? 'Drop WAV on Chora Track'
      : hostMode === 'kera'
      ? 'Bounce WAV'
      : 'Save to Forge & Push');

  return (
    <div
      className="w-full h-full flex flex-col text-white overflow-hidden"
      style={{ background: '#07070C', fontFamily: 'var(--font-sans, Inter, system-ui, sans-serif)' }}
    >
      {/* ── TOP STUDIO HEADER + PROMPT-TO-SFX BAR ─────────────────────────────── */}
      <div className="shrink-0 border-b border-white/10 bg-[#0D0D14] px-3.5 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 mr-1">
            <span
              className="w-7 h-7 rounded-lg grid place-items-center text-black font-black text-[11px]"
              style={{ background: 'linear-gradient(135deg, #00DAF3, #B84DFF)' }}
            >
              FX
            </span>
            <div className="leading-tight">
              <div className="text-[12.5px] font-black tracking-wide text-white flex items-center gap-1.5">
                PLAJAH SOUND STUDIO
                <span className="px-1.5 py-0.5 rounded bg-[#00DAF3]/15 text-[#00DAF3] text-[8.5px] font-mono border border-[#00DAF3]/35">
                  KERA + DSP + AI
                </span>
              </div>
              <div className="text-[9.5px] text-white/45">
                {design.category} · {design.subcategory} · {design.layers.length} layers · {rightsBadge.label}
              </div>
            </div>
          </div>

          {/* 5 Studio Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-0.5">
            {([
              ['perform', 'Perform XY', Sparkles],
              ['clone', 'Clone (KERA)', Wand2],
              ['code', 'Code DSP', Code2],
              ['library', 'Open Library', Globe],
              ['master', 'Edit & Master', SlidersHorizontal],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="h-7 px-2.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 transition-colors"
                style={
                  tab === id
                    ? { background: 'linear-gradient(90deg, #00DAF3, #8B5CFF)', color: '#fff' }
                    : { color: 'rgba(255,255,255,0.65)' }
                }
              >
                <Icon size={11} /> {label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowKeys((v) => !v)}
              className="h-7 px-2.5 rounded-lg border border-white/12 text-white/65 hover:text-white text-[10.5px] flex items-center gap-1"
              title="Manage Local GPU SFX runtime & encrypted BYOK ElevenLabs / Freesound keys"
            >
              <KeyRound size={11} /> Engines
            </button>

            <button
              type="button"
              onClick={handleDownloadWav}
              className="h-7 px-2.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/12 text-white text-[10.5px] font-semibold flex items-center gap-1"
            >
              <Download size={11} /> 24-bit WAV
            </button>

            {onSendToKera && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCompileDesignToKera()}
                className="h-7 px-2.5 rounded-lg bg-[#8B5CFF] hover:bg-[#9D75FF] text-white text-[10.5px] font-bold flex items-center gap-1"
                title="Compile active layers into a multi-velocity + 4× round-robin KERA sampler program"
              >
                <Piano size={11} /> Send to KERA
              </button>
            )}

            {onCommitWav && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCommitHost()}
                className="h-7 px-3 rounded-lg bg-[#06D6A0] hover:bg-[#19E8B2] text-black text-[10.5px] font-extrabold flex items-center gap-1"
              >
                <Send size={11} /> {defaultCommitText}
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Sound Studio"
                className="w-7 h-7 rounded-lg border border-white/12 grid place-items-center text-white/55 hover:text-white"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Prompt-to-SFX Generation Row */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[220px] flex items-center gap-2 rounded-xl border border-white/15 bg-[#07070C] px-2.5 py-1 focus-within:border-[#00DAF3]">
            <Sparkles size={13} className="text-[#00DAF3] shrink-0" />
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handlePromptGenerate();
              }}
              placeholder="Prompt any SFX: heavy wet punch in subway tunnel · rainy cafe crowd · hydraulic airlock door…"
              className="flex-1 bg-transparent text-[12px] text-white placeholder:text-white/35 outline-none"
            />
          </div>

          <select
            aria-label="SFX Generation Engine"
            value={runtimeMode}
            onChange={(e) => setRuntimeMode(e.target.value as GenRuntimeMode)}
            className="h-8 rounded-lg bg-[#14141E] border border-white/15 px-2.5 text-[11px] font-semibold text-white outline-none"
          >
            <option value="instant">Instant 4-Layer Engine (Free · Offline)</option>
            <option value="local-gpu">
              Local GPU Neural SFX (0 cr · {engineStatus?.engines.localGpu.ready ? 'Online' : 'Offline'})
            </option>
            <option value="byok-elevenlabs">
              BYOK ElevenLabs SFX ({engineStatus?.connectors.elevenlabs ? engineStatus.connectors.elevenlabs.hint : 'Link Key'})
            </option>
            <option value="plajah-cloud">Plajah Cloud SFX (8 cr · Consent)</option>
          </select>

          <label className="flex items-center gap-1 text-[10.5px] text-white/60">
            Dur
            <input
              type="number"
              min={0.15}
              max={22}
              step={0.25}
              value={design.durationSec}
              onChange={(e) =>
                setDesign((prev) => ({
                  ...prev,
                  durationSec: Math.max(0.15, Math.min(22, Number(e.target.value) || 1)),
                }))
              }
              className="w-14 h-8 rounded-lg bg-[#14141E] border border-white/15 px-2 text-white font-mono text-[11px]"
            />
            s
          </label>

          {(runtimeMode === 'byok-elevenlabs' || runtimeMode === 'plajah-cloud') && (
            <label className="flex items-center gap-1.5 text-[10.5px] text-amber-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cloudConsent}
                onChange={(e) => setCloudConsent(e.target.checked)}
                className="accent-amber-400"
              />
              Cloud consent
            </label>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePromptGenerate()}
            className="h-8 px-4 rounded-lg bg-gradient-to-r from-[#00DAF3] to-[#8B5CFF] text-white text-[11.5px] font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            {runtimeMode === 'instant' ? 'Design 4-Layer SFX' : 'Generate Neural SFX'}
          </button>
        </div>

        {/* Collapsible Engines & Encrypted BYOK Connectors Drawer */}
        {showKeys && (
          <div className="rounded-xl border border-white/12 bg-[#090910] p-3 grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
            <div className="space-y-1">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Cpu size={13} className="text-[#06D6A0]" /> Local Engines (FREE · 0 Credits)
              </div>
              <div className="text-white/60 text-[10.5px]">
                • Physical 14-Engine DSP + Code Sandbox: <strong className="text-emerald-300">Ready</strong>
                <br />• KERA Acoustic DNA Cloner: <strong className="text-emerald-300">Ready</strong>
                <br />• Local GPU Sidecar (TangoFlux / MMAudio / Stable Audio Open):{' '}
                <strong className={engineStatus?.engines.localGpu.ready ? 'text-emerald-300' : 'text-amber-300'}>
                  {engineStatus?.engines.localGpu.ready ? 'Online (port 51126)' : 'Offline (start engines/plajah-sfx/sfx_runtime.py)'}
                </strong>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Cloud size={13} className="text-[#00DAF3]" /> ElevenLabs SFX (Encrypted BYOK)
              </div>
              {engineStatus?.connectors.elevenlabs ? (
                <div className="flex items-center gap-2">
                  <span className="text-emerald-300 font-mono text-[10.5px]">
                    Linked ({engineStatus.connectors.elevenlabs.hint})
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await revokeSfxConnectorKey('elevenlabs');
                      await refreshEngines();
                      flash('Revoked ElevenLabs key.');
                    }}
                    className="h-6 px-2 rounded bg-rose-500/20 text-rose-300 text-[10px]"
                  >
                    Revoke
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={elKeyInput}
                    onChange={(e) => setElKeyInput(e.target.value)}
                    placeholder="Restricted ElevenLabs API key"
                    className="flex-1 h-7 rounded bg-black/50 border border-white/15 px-2 text-[10.5px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await linkSfxConnectorKey('elevenlabs', elKeyInput);
                      setElKeyInput('');
                      await refreshEngines();
                      flash(r.ok ? `Linked ElevenLabs (${r.hint})` : r.error || 'Link failed');
                    }}
                    className="h-7 px-2.5 rounded bg-[#00DAF3] text-black font-bold text-[10px]"
                  >
                    Save
                  </button>
                </div>
              )}
              <div className="text-[9.5px] text-white/40">
                Encrypted AES-256-GCM server-side; never stored in browser storage.
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Globe size={13} className="text-[#B84DFF]" /> Freesound v2 CC0 (Optional BYOK)
              </div>
              {engineStatus?.connectors.freesound ? (
                <div className="flex items-center gap-2">
                  <span className="text-emerald-300 font-mono text-[10.5px]">
                    Linked ({engineStatus.connectors.freesound.hint})
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await revokeSfxConnectorKey('freesound');
                      await refreshEngines();
                      flash('Revoked Freesound token.');
                    }}
                    className="h-6 px-2 rounded bg-rose-500/20 text-rose-300 text-[10px]"
                  >
                    Revoke
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={fsKeyInput}
                    onChange={(e) => setFsKeyInput(e.target.value)}
                    placeholder="Personal Freesound v2 API token"
                    className="flex-1 h-7 rounded bg-black/50 border border-white/15 px-2 text-[10.5px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await linkSfxConnectorKey('freesound', fsKeyInput);
                      setFsKeyInput('');
                      await refreshEngines();
                      flash(r.ok ? `Linked Freesound (${r.hint})` : r.error || 'Link failed');
                    }}
                    className="h-7 px-2.5 rounded bg-[#B84DFF] text-white font-bold text-[10px]"
                  >
                    Save
                  </button>
                </div>
              )}
              <div className="text-[9.5px] text-white/40">
                Wikimedia, Internet Archive, NASA &amp; Openverse work immediately with zero API key.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── MAIN BODY CONTENT ─────────────────────────────────────────────────── */}
      <div className={`flex-1 min-h-0 overflow-y-auto ${compact ? 'p-3' : 'p-4'} space-y-3.5`}>
        {toast && (
          <div className="rounded-lg border border-[#00DAF3]/35 bg-[#00DAF3]/12 px-3 py-1.5 text-[11px] text-[#9BF3FF] flex items-center gap-2">
            <Check size={13} /> {toast}
          </div>
        )}

        {/* TAB 1: PERFORM (INTERACTIVE XY PAD + 4–16 LAYER DESIGN STACK) */}
        {tab === 'perform' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5">
            {/* Left: XY Pad + Output Waveform + Variations Strip */}
            <div className="xl:col-span-5 space-y-3">
              <SfxXyPad
                xy={design.xy}
                isPlaying={isPlaying}
                loopPreview={loopPreview}
                onChangeXy={(x, y, trigger) => {
                  const next = { ...design, xy: { ...design.xy, x, y } };
                  setDesign(next);
                  if (trigger) void renderAndPlay(next, { x, y }, true);
                }}
                onTrigger={(x, y) => {
                  void renderAndPlay(design, x !== undefined && y !== undefined ? { x, y } : undefined, true);
                }}
                onStop={stopAudio}
                onToggleLoop={() => setLoopPreview((v) => !v)}
                onGenerateVariations={() => {
                  const vars = generateDesignVariations(design, 4, 0.55);
                  setVariations(vars);
                  flash('Generated 4 deterministic variations — click any take to audition or promote!');
                }}
              />

              {/* Live Master Waveform & Loudness Readout */}
              <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-white/50">
                  <span className="flex items-center gap-1 text-white/75 font-bold">
                    <AudioWaveform size={12} className="text-[#00DAF3]" /> {design.name}
                  </span>
                  {lastRender && (
                    <span>
                      {lastRender.receipt.durationSec}s · Peak {lastRender.receipt.peakDb} dBFS · {lastRender.receipt.estimatedLufs} LUFS
                    </span>
                  )}
                </div>
                <div className="h-14 flex items-center gap-[1.5px] rounded-lg bg-black/55 px-1.5 border border-white/5">
                  {(lastRender?.waveformPeaks ?? Array(90).fill(0.08)).map((pk, idx) => (
                    <div
                      key={idx}
                      className="flex-1 rounded-full"
                      style={{
                        height: `${Math.max(6, Math.round(pk * 96))}%`,
                        background:
                          idx % 2 === 0
                            ? 'linear-gradient(180deg, #00DAF3, #8B5CFF)'
                            : 'linear-gradient(180deg, #7EE8FA, #B84DFF)',
                        opacity: 0.45 + pk * 0.55,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* 4-Candidate Variations Tray */}
              {variations.length > 0 && (
                <div className="rounded-xl border border-[#B84DFF]/30 bg-[#B84DFF]/[0.06] p-2.5 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#D8B4FE]">
                    Seeded Variations (Non-Destructive Candidates)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {variations.map((v, i) => (
                      <div key={v.id} className="rounded-lg border border-white/10 bg-black/40 p-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void renderAndPlay(v, undefined, true)}
                          className="w-6 h-6 rounded bg-[#00DAF3]/20 text-[#00DAF3] grid place-items-center shrink-0"
                          title="Audition variation"
                        >
                          <Play size={10} />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-[10.5px] font-bold text-white truncate">Take {i + 1}</div>
                          <div className="text-[9px] font-mono text-white/40">
                            X {Math.round(v.xy.x * 100)} · Y {Math.round(v.xy.y * 100)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDesign(v);
                            void renderAndPlay(v, undefined, true);
                            flash(`Promoted Take ${i + 1} to active design`);
                          }}
                          className="h-6 px-2 rounded bg-white/10 hover:bg-white/20 text-[9.5px] font-bold text-white"
                        >
                          Use
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: 4–16 Layer Design Stack + Selected Layer Inspector */}
            <div className="xl:col-span-7 space-y-3">
              <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.15em] text-white/60 flex items-center gap-1.5">
                    <Layers size={12} className="text-[#00DAF3]" /> Multi-Layer Design Stack ({design.layers.length}/16)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={addProceduralLayer}
                      className="h-6 px-2 rounded-md border border-white/15 bg-white/[0.05] hover:bg-white/12 text-[10px] font-semibold flex items-center gap-1"
                    >
                      <Plus size={10} /> Add Synth Layer
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('library')}
                      className="h-6 px-2 rounded-md border border-[#00DAF3]/35 bg-[#00DAF3]/10 text-[#7EE8FA] text-[10px] font-semibold"
                    >
                      + From Library
                    </button>
                  </div>
                </div>

                {/* Layer Strips */}
                <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                  {design.layers.map((layer) => {
                    const isSel = layer.id === selectedLayer?.id;
                    return (
                      <div
                        key={layer.id}
                        onClick={() => setSelectedLayerId(layer.id)}
                        className="rounded-lg border px-2.5 py-2 flex flex-wrap items-center gap-2 cursor-pointer transition-colors"
                        style={
                          isSel
                            ? { borderColor: layer.color, background: `${layer.color}14` }
                            : { borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.025)' }
                        }
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: layer.color }} />
                        <div className="min-w-[120px] flex-1">
                          <div className="text-[11px] font-bold text-white truncate">{layer.name}</div>
                          <div className="text-[9px] font-mono text-white/45 uppercase">
                            {layer.sourceKind} · {layer.role}
                            {layer.procedural ? ` · ${layer.procedural.engine}` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateLayer(layer.id, { muted: !layer.muted });
                          }}
                          className={`w-6 h-6 rounded text-[9.5px] font-bold grid place-items-center border ${
                            layer.muted
                              ? 'bg-rose-500/25 border-rose-500/50 text-rose-300'
                              : 'border-white/12 text-white/55 hover:text-white'
                          }`}
                          title="Mute layer"
                        >
                          {layer.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateLayer(layer.id, { solo: !layer.solo });
                          }}
                          className={`w-6 h-6 rounded text-[9.5px] font-black border ${
                            layer.solo
                              ? 'bg-amber-400 text-black border-amber-300'
                              : 'border-white/12 text-white/55 hover:text-white'
                          }`}
                          title="Solo layer"
                        >
                          S
                        </button>

                        <div className="flex items-center gap-1.5 w-28" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="range"
                            min={-24}
                            max={12}
                            step={0.5}
                            value={layer.gainDb}
                            onChange={(e) => updateLayer(layer.id, { gainDb: Number(e.target.value) })}
                            className="w-full accent-[#00DAF3]"
                            title="Layer gain (dB)"
                          />
                          <span className="w-9 text-right font-mono text-[9.5px] text-white/60">
                            {layer.gainDb > 0 ? `+${layer.gainDb}` : layer.gainDb}dB
                          </span>
                        </div>

                        {design.layers.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeLayer(layer.id);
                            }}
                            className="w-6 h-6 grid place-items-center text-white/30 hover:text-rose-400"
                            title="Delete layer"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Selected Layer Precision Inspector */}
              {selectedLayer && (
                <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: selectedLayer.color }}>
                      Layer Inspector · {selectedLayer.name}
                    </span>
                    <div className="flex items-center gap-2 text-[10px]">
                      <label className="flex items-center gap-1 cursor-pointer text-white/70">
                        <input
                          type="checkbox"
                          checked={selectedLayer.reverse}
                          onChange={(e) => updateLayer(selectedLayer.id, { reverse: e.target.checked })}
                          className="accent-[#00DAF3]"
                        />
                        Reverse
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer text-white/70">
                        <input
                          type="checkbox"
                          checked={selectedLayer.loop}
                          onChange={(e) => updateLayer(selectedLayer.id, { loop: e.target.checked })}
                          className="accent-[#00DAF3]"
                        />
                        Loop
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[10.5px]">
                    <label className="flex flex-col gap-1">
                      <div className="flex justify-between text-white/60">
                        <span>Pitch</span>
                        <span className="font-mono text-[#00DAF3]">{selectedLayer.pitchSemis > 0 ? `+${selectedLayer.pitchSemis}` : selectedLayer.pitchSemis} st</span>
                      </div>
                      <input type="range" min={-24} max={24} step={0.5} value={selectedLayer.pitchSemis} onChange={(e) => updateLayer(selectedLayer.id, { pitchSemis: Number(e.target.value) })} className="accent-[#00DAF3]" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <div className="flex justify-between text-white/60">
                        <span>Offset</span>
                        <span className="font-mono text-[#00DAF3]">{Math.round(selectedLayer.offsetSec * 1000)} ms</span>
                      </div>
                      <input type="range" min={0} max={Math.max(0.5, design.durationSec * 0.7)} step={0.01} value={selectedLayer.offsetSec} onChange={(e) => updateLayer(selectedLayer.id, { offsetSec: Number(e.target.value) })} className="accent-[#00DAF3]" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <div className="flex justify-between text-white/60">
                        <span>Pan</span>
                        <span className="font-mono text-[#00DAF3]">{Math.round(selectedLayer.pan * 100)}%</span>
                      </div>
                      <input type="range" min={-1} max={1} step={0.05} value={selectedLayer.pan} onChange={(e) => updateLayer(selectedLayer.id, { pan: Number(e.target.value) })} className="accent-[#00DAF3]" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <div className="flex justify-between text-white/60">
                        <span>LPF Cut</span>
                        <span className="font-mono text-[#00DAF3]">{selectedLayer.lpfHz ? `${(selectedLayer.lpfHz / 1000).toFixed(1)}k` : 'Off'}</span>
                      </div>
                      <input type="range" min={0} max={18000} step={200} value={selectedLayer.lpfHz} onChange={(e) => updateLayer(selectedLayer.id, { lpfHz: Number(e.target.value) })} className="accent-[#00DAF3]" />
                    </label>
                  </div>

                  {selectedLayer.procedural && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10 text-[10.5px]">
                      {(
                        [
                          ['Brightness', 'brightness'],
                          ['Hardness', 'hardness'],
                          ['Weight', 'weight'],
                          ['Density', 'density'],
                        ] as const
                      ).map(([label, key]) => (
                        <label key={key} className="flex flex-col gap-1">
                          <div className="flex justify-between text-white/60">
                            <span>{label}</span>
                            <span className="font-mono text-[#FF8C00]">
                              {Math.round((selectedLayer.procedural![key] ?? 0.5) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.05}
                            max={1}
                            step={0.02}
                            value={selectedLayer.procedural![key]}
                            onChange={(e) =>
                              updateLayer(selectedLayer.id, {
                                procedural: {
                                  ...selectedLayer.procedural!,
                                  [key]: Number(e.target.value),
                                },
                              })
                            }
                            className="accent-[#FF8C00]"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: KERA ACOUSTIC CLONER & GENERATIVE RESYNTHESIS */}
        {tab === 'clone' && (
          <KeraCloneLab
            recipe={cloneRecipe}
            sourceChannels={cloneSourceChannels}
            onChangeRecipe={setCloneRecipe}
            onLoadSourceAudio={(name, channels, sampleRate) => {
              const dna = analyzeAcousticDna(channels, sampleRate, name);
              externalBuffersRef.current[`clone_src_${dna.id}`] = { channels, sampleRate };
              setCloneSourceChannels(channels);
            }}
            onAuditionBuffer={(channels, sampleRate, loop) => {
              void playChannels(channels, sampleRate, !!loop);
            }}
            onAddCloneLayer={(recipe, channels, sr) => {
              if (channels && recipe.sourceAudioKey) {
                externalBuffersRef.current[recipe.sourceAudioKey] = {
                  channels,
                  sampleRate: sr || 48000,
                };
              }
              const layer: SfxLayer = {
                id: `layer_clone_${Date.now().toString(36)}`,
                name: `Clone · ${recipe.dna.sourceName}`,
                role: 'texture',
                color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
                sourceKind: 'clone',
                clone: recipe,
                enabled: true,
                muted: false,
                solo: false,
                offsetSec: 0,
                trimStartSec: 0,
                fadeInSec: 0.005,
                fadeOutSec: 0.02,
                gainDb: 0,
                pan: 0,
                pitchSemis: 0,
                rate: 1,
                reverse: false,
                loop: recipe.seamlessLoop,
                hpfHz: 0,
                lpfHz: 0,
              };
              const next = {
                ...design,
                layers: [...design.layers.slice(0, 15), layer],
                version: design.version + 1,
                updatedAt: new Date().toISOString(),
              };
              setDesign(next);
              setSelectedLayerId(layer.id);
              setTab('perform');
              void renderAndPlay(next, undefined, true);
              flash(`Added KERA Clone "${recipe.dna.sourceName}" to Design Stack`);
            }}
            onSendToKera={
              onSendToKera
                ? async (prog) => {
                    await onSendToKera(prog, design);
                    flash(`Loaded generative clone "${prog.name}" straight into KERA!`);
                  }
                : undefined
            }
            onGrabHostClip={onGrabHostClip}
            onCloneCurrentMix={handleCloneCurrentMix}
          />
        )}

        {/* TAB 3: SOUND-AS-CODE DSP WORKBENCH */}
        {tab === 'code' && (
          <SfxCodeWorkbench
            xyX={design.xy.x}
            xyY={design.xy.y}
            onAuditionBuffer={(channels, sampleRate) => void playChannels(channels, sampleRate, false)}
            onAddCodeLayer={(name, code, params, durationSec) => {
              const layer: SfxLayer = {
                id: `layer_code_${Date.now().toString(36)}`,
                name: `Code · ${name}`,
                role: 'layer',
                color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
                sourceKind: 'code',
                codeDsp: { code, params },
                enabled: true,
                muted: false,
                solo: false,
                offsetSec: 0,
                trimStartSec: 0,
                fadeInSec: 0.003,
                fadeOutSec: 0.02,
                gainDb: 0,
                pan: 0,
                pitchSemis: 0,
                rate: 1,
                reverse: false,
                loop: false,
                hpfHz: 0,
                lpfHz: 0,
              };
              const next: SfxDesign = {
                ...design,
                durationSec: Math.max(design.durationSec, durationSec),
                layers: [...design.layers.slice(0, 15), layer],
                version: design.version + 1,
                updatedAt: new Date().toISOString(),
              };
              setDesign(next);
              setSelectedLayerId(layer.id);
              setTab('perform');
              void renderAndPlay(next, undefined, true);
              flash(`Compiled "${name}" and added to Design Stack`);
            }}
          />
        )}

        {/* TAB 4: MASSIVE OPEN-SOURCE & ESSENTIALS LIBRARY */}
        {tab === 'library' && (
          <SfxLibraryBrowser
            onAuditionAsset={(a) => void handleAuditionAsset(a)}
            onLoadAssetPreset={(a) => void handleLoadAssetPreset(a)}
            onAddAssetAsLayer={(a) => void handleAddAssetAsLayer(a)}
            onCloneAssetInKera={(a) => void handleCloneAssetInKera(a)}
          />
        )}

        {/* TAB 5: NON-DESTRUCTIVE CLIP EDITOR & MASTERING CHAIN */}
        {tab === 'master' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-3.5 space-y-3">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.15em] text-[#00DAF3]">
                Mastering Tone, Punch &amp; Space
              </div>
              {(
                [
                  ['Low Shelf (120 Hz)', 'eqLowDb', -12, 12, 0.5, ' dB'],
                  ['Mid Focus (1.2 kHz)', 'eqMidDb', -12, 12, 0.5, ' dB'],
                  ['Air Shelf (6.5 kHz)', 'eqHighDb', -12, 12, 0.5, ' dB'],
                  ['Transient Punch Shaper', 'transientPunch', -1, 1, 0.05, ''],
                  ['Analog Warmth Saturation', 'saturation', 0, 1, 0.02, ''],
                  ['Room / Canyon Reverb Mix', 'reverbMix', 0, 0.9, 0.02, ''],
                  ['Reverb Space Size', 'reverbSize', 0.1, 0.95, 0.02, ''],
                ] as const
              ).map(([label, key, min, max, step, suffix]) => (
                <label key={key} className="flex flex-col gap-1 text-[11px]">
                  <div className="flex justify-between text-white/70">
                    <span>{label}</span>
                    <span className="font-mono text-[#00DAF3]">
                      {typeof design.master[key] === 'number'
                        ? `${Math.round(design.master[key] * 100) / 100}${suffix}`
                        : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={design.master[key]}
                    onChange={(e) =>
                      setDesign((prev) => ({
                        ...prev,
                        master: { ...prev.master, [key]: Number(e.target.value) },
                      }))
                    }
                    className="accent-[#00DAF3]"
                  />
                </label>
              ))}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-3.5 space-y-3">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.15em] text-[#06D6A0]">
                Loudness, Seamless Looping &amp; Delivery
              </div>

              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex justify-between text-white/70">
                  <span>Seamless Loop Crossfade Window</span>
                  <span className="font-mono text-[#06D6A0]">{design.master.seamlessLoopSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={design.master.seamlessLoopSec}
                  onChange={(e) =>
                    setDesign((prev) => ({
                      ...prev,
                      master: { ...prev.master, seamlessLoopSec: Number(e.target.value) },
                    }))
                  }
                  className="accent-[#06D6A0]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex justify-between text-white/70">
                  <span>Output Trim Gain</span>
                  <span className="font-mono text-[#06D6A0]">{design.master.outputGainDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-18}
                  max={12}
                  step={0.5}
                  value={design.master.outputGainDb}
                  onChange={(e) =>
                    setDesign((prev) => ({
                      ...prev,
                      master: { ...prev.master, outputGainDb: Number(e.target.value) },
                    }))
                  }
                  className="accent-[#06D6A0]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex justify-between text-white/70">
                  <span>Target Integrated Loudness (LUFS)</span>
                  <span className="font-mono text-[#06D6A0]">{design.master.targetLufs} LUFS</span>
                </div>
                <input
                  type="range"
                  min={-28}
                  max={-6}
                  step={1}
                  value={design.master.targetLufs}
                  onChange={(e) =>
                    setDesign((prev) => ({
                      ...prev,
                      master: { ...prev.master, targetLufs: Number(e.target.value) },
                    }))
                  }
                  className="accent-[#06D6A0]"
                />
              </label>

              <label className="flex items-center gap-2 text-[11px] text-white/75 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.master.normalize}
                  onChange={(e) =>
                    setDesign((prev) => ({
                      ...prev,
                      master: { ...prev.master, normalize: e.target.checked },
                    }))
                  }
                  className="accent-[#06D6A0]"
                />
                Normalize to target LUFS + Brickwall True-Peak Limiter ({design.master.limiterCeilingDb} dBFS)
              </label>

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void renderAndPlay(design, undefined, true)}
                  className="h-9 px-4 rounded-lg bg-[#00DAF3] text-black font-bold text-[11.5px] flex items-center gap-1.5"
                >
                  <Play size={13} /> Audition Mastered Output
                </button>
                <button
                  type="button"
                  onClick={handleDownloadWav}
                  className="h-9 px-4 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/12 text-white font-semibold text-[11.5px] flex items-center gap-1.5"
                >
                  <Download size={13} /> Export 48kHz / 24-bit WAV
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SfxStudioWorkspace;
