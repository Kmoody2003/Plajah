/**
 * components/sfx/SfxStudioWorkspace.tsx — Plajah Sound Studio (Plajah Design System v4).
 *
 * Five clear visual creative stages in one unified Plajah Glass environment:
 *   1. Create & Perform  — Visual Sound World cards + Prompt-to-SFX (Instant 4-Layer, Local GPU, BYOK, Consent Cloud) + XY Stage
 *   2. Morph & Warp 3D   — Native 3rd-Order Ambisonics 3D Spatial Stage, Hold-to-Evolve, Theory OBEY ↔ DISOBEY, Auto-Mapped MIDI
 *   3. Edit & Repair     — Audition-style Split Waveform + Paintable Spot-Healing Spectrogram + Plajah Audio Repair Rack
 *   4. Clone (KERA)      — Acoustic DNA extraction + Infinite Seamless Ambiences & Multi-RR KERA Instruments
 *   5. Library & Code    — 260+ Essentials + Federated Open CC0 Web + My Library + Sound-as-Code DSP Workbench
 *
 * Mounts natively inside Plajah Forge, Fabula AUDIO → SOUND DESIGN, Chora DAW, and KERA Sampler.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  ChevronDown,
  ChevronUp,
  Cloud,
  Code2,
  Cpu,
  Download,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Piano,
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
import { instantiateEssentialDesign } from '../../services/sfx/essentialsVault';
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
  checksumAudio,
  encodeWavBytes,
  measureStereoStats,
} from '../../services/sfx/dspCore';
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
import { SfxMorphWarpLab, type ActiveStudioClip } from './SfxMorphWarpLab';
import { SfxClipEditorRepair } from './SfxClipEditorRepair';

export type SfxStudioHostMode = 'forge' | 'fabula' | 'chora' | 'kera';
export type StudioTab = 'perform' | 'morph' | 'edit' | 'clone' | 'library' | 'code' | 'master';
type NormalizedTab = 'perform' | 'morph' | 'edit' | 'clone' | 'library';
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

const SOUND_WORLDS = [
  { id: 'rain', icon: '🌧️', title: 'Rain & Thunder', prompt: 'Heavy rain on Tokyo neon glass with distant rolling thunder', accent: '#00DAF3' },
  { id: 'punch', icon: '🥊', title: 'Punches & Hits', prompt: 'Heavy wet bone-crunch punch in a tiled subway tunnel', accent: '#D40055' },
  { id: 'crowd', icon: '🏟️', title: 'Room & Crowds', prompt: 'Warm bustling coffee shop crowd ambience with gentle room tone', accent: '#D0BCFF' },
  { id: 'fire', icon: '🔥', title: 'Fire & Embers', prompt: 'Crackling campfire embers with warm low wood rumble', accent: '#FF8C00' },
  { id: 'foley', icon: '🚪', title: 'Doors & Foley', prompt: 'Heavy wooden castle door slam echoing down a stone corridor', accent: '#06D6A0' },
  { id: 'scifi', icon: '⚡', title: 'Sci-Fi & Whoosh', prompt: 'Cinematic plasma energy whoosh passby with sub impact', accent: '#6B0099' },
];

function normalizeTab(t?: StudioTab): NormalizedTab {
  if (t === 'morph') return 'morph';
  if (t === 'edit' || t === 'master') return 'edit';
  if (t === 'clone') return 'clone';
  if (t === 'library' || t === 'code') return 'library';
  return 'perform';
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
  const [tab, setTab] = useState<NormalizedTab>(() => normalizeTab(initialTab));
  const [libSubTab, setLibSubTab] = useState<'library' | 'code'>(initialTab === 'code' ? 'code' : 'library');
  const [showAdvancedPerform, setShowAdvancedPerform] = useState(false);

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

  // Active working stereo clip shared across Perform ↔ Morph 3D ↔ Edit & Repair ↔ Clone
  const [activeClipOverride, setActiveClipOverride] = useState<ActiveStudioClip | null>(null);
  const externalBuffersRef = useRef<Record<string, { channels: Float32Array[]; sampleRate: number }>>({});

  // Playback & render state
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopPreview, setLoopPreview] = useState(() => design.xy.mode === 'continuous');
  const [lastRender, setLastRender] = useState<RenderedSfxResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Engines & BYOK connectors
  const [engineStatus, setEngineStatus] = useState<SfxEnginesStatus | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [elKeyInput, setElKeyInput] = useState('');
  const [fsKeyInput, setFsKeyInput] = useState('');

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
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
    } catch { /* ignore */ }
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
      for (let c = 0; c < numCh; c++) ab.getChannelData(c).set(channels[c]);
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

  const renderAndPlay = useCallback(
    async (targetDesign: SfxDesign, overrideXy?: { x: number; y: number }, autoPlay = true) => {
      const rendered = renderSfxDesign(targetDesign, {
        externalBuffers: externalBuffersRef.current,
        bitDepth: 24,
        xyX: overrideXy?.x,
        xyY: overrideXy?.y,
      });
      setLastRender(rendered);
      setActiveClipOverride(null); // back to live design render
      if (autoPlay) {
        const shouldLoop = loopPreview || targetDesign.master.seamlessLoopSec > 0.05;
        await playChannels(rendered.channels, rendered.sampleRate, shouldLoop);
      }
      return rendered;
    },
    [loopPreview, playChannels],
  );

  // Initial silent render so waveform + activeClip populate immediately
  useEffect(() => {
    const r = renderSfxDesign(design, { externalBuffers: externalBuffersRef.current, bitDepth: 16 });
    setLastRender(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unified active stereo clip shared across Morph & Warp 3D and Edit & Repair
  const activeClip = useMemo<ActiveStudioClip | null>(() => {
    if (activeClipOverride) return activeClipOverride;
    if (!lastRender || !lastRender.channels[0]?.length) return null;
    const chL = lastRender.channels[0];
    const chR = lastRender.channels[1] ?? lastRender.channels[0];
    return {
      name: `${design.name || 'Sound_Design'}.wav`,
      channels: [chL, chR],
      sampleRate: lastRender.sampleRate,
    };
  }, [activeClipOverride, lastRender, design.name]);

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

  const handleGrabHostIntoEditor = async () => {
    if (!onGrabHostClip) return;
    setBusy(true);
    try {
      const grabbed = await onGrabHostClip();
      if (!grabbed) {
        flash('No active clip found in host.');
        return;
      }
      const pcm = await decodeAudioBlob(grabbed.blob);
      const st: [Float32Array, Float32Array] = [pcm.channels[0], pcm.channels[1] ?? pcm.channels[0]];
      setActiveClipOverride({ name: grabbed.name, channels: st, sampleRate: pcm.sampleRate });
      flash(`Loaded host clip "${grabbed.name}" into Sound Studio!`);
    } catch (err: any) {
      flash(`Could not grab host clip: ${err?.message || 'error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePromptGenerate = async (overridePrompt?: string) => {
    const clean = (overridePrompt ?? prompt).trim();
    if (!clean) return;
    if (overridePrompt) setPrompt(clean);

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
      flash(`Created 4-layer sound world for "${clean.slice(0, 42)}"`);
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
      flash(`Generated neural SFX via ${res.generation?.modelName || runtimeMode}!`);
    } finally {
      setBusy(false);
    }
  };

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
    if (design.layers.length >= 16) { flash('Maximum 16 layers reached.'); return; }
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

  const resolveAssetPcm = async (asset: SfxLibraryAsset): Promise<{ channels: Float32Array[]; sampleRate: number } | null> => {
    if (asset.format === 'procedural') {
      const d = instantiateEssentialDesign(asset);
      const r = renderSfxDesign(d, { bitDepth: 16 });
      return { channels: r.channels, sampleRate: r.sampleRate };
    }
    if (asset.localKey) {
      const blob = await loadLocalLibraryBlob(asset);
      return blob ? decodeAudioBlob(blob) : null;
    }
    if (asset.previewUrl) {
      const res = await fetch(proxiedOpenAudioUrl(asset.previewUrl));
      if (!res.ok) throw new Error(`Audio stream returned ${res.status}`);
      return decodeAudioBlob(await res.blob());
    }
    return null;
  };

  const handleAuditionAsset = async (asset: SfxLibraryAsset) => {
    setBusy(true);
    try {
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) { flash('Could not load audio for audition.'); return; }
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
    flash(`Loaded "${asset.title}" onto XY Stage`);
  };

  const handleAddAssetAsLayer = async (asset: SfxLibraryAsset) => {
    if (design.layers.length >= 16) { flash('Maximum 16 layers reached.'); return; }
    setBusy(true);
    try {
      if (asset.format === 'procedural') {
        const d = instantiateEssentialDesign(asset);
        const primary = d.layers[0];
        const nextLayer: SfxLayer = { ...primary, id: `layer_${Date.now().toString(36)}`, name: asset.title, color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length] };
        const nextDesign = { ...design, layers: [...design.layers, nextLayer], version: design.version + 1, updatedAt: new Date().toISOString() };
        setDesign(nextDesign);
        setSelectedLayerId(nextLayer.id);
        setTab('perform');
        await renderAndPlay(nextDesign, undefined, true);
        flash(`Added "${asset.title}" to Design Stack`);
        return;
      }
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) { flash('Could not decode audio file.'); return; }
      externalBuffersRef.current[asset.id] = pcm;
      const nextLayer: SfxLayer = {
        id: `layer_${Date.now().toString(36)}`, name: asset.title, role: 'layer',
        color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length], sourceKind: 'library',
        assetId: asset.id, audioUrl: asset.previewUrl, enabled: true, muted: false, solo: false,
        offsetSec: 0, trimStartSec: 0, fadeInSec: 0.004, fadeOutSec: 0.02, gainDb: 0, pan: 0,
        pitchSemis: 0, rate: 1, reverse: false, loop: false, hpfHz: 0, lpfHz: 0,
      };
      const nextDesign = { ...design, layers: [...design.layers, nextLayer], version: design.version + 1, updatedAt: new Date().toISOString() };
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

  const sendClipToClone = useCallback((clip: ActiveStudioClip) => {
    const dna = analyzeAcousticDna(clip.channels, clip.sampleRate, clip.name);
    const key = `clone_src_${dna.id}`;
    externalBuffersRef.current[key] = { channels: clip.channels, sampleRate: clip.sampleRate };
    setCloneSourceChannels(clip.channels);
    setCloneRecipe(createDefaultCloneRecipe(dna, key));
    setTab('clone');
    flash(`Extracted Acoustic DNA of "${clip.name}" — ready to clone in KERA!`);
  }, [flash]);

  const handleCloneAssetInKera = async (asset: SfxLibraryAsset) => {
    setBusy(true);
    try {
      const pcm = await resolveAssetPcm(asset);
      if (!pcm) { flash('Could not decode asset for KERA cloning.'); return; }
      sendClipToClone({
        name: asset.title,
        channels: [pcm.channels[0], pcm.channels[1] ?? pcm.channels[0]],
        sampleRate: pcm.sampleRate,
      });
    } catch (err: any) {
      flash(`Clone analysis failed: ${err?.message || 'error'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCloneCurrentMix = () => {
    if (activeClip) {
      sendClipToClone(activeClip);
      return;
    }
    const rendered = renderSfxDesign(design, { externalBuffers: externalBuffersRef.current, bitDepth: 16 });
    sendClipToClone({
      name: design.name,
      channels: [rendered.channels[0], rendered.channels[1] ?? rendered.channels[0]],
      sampleRate: rendered.sampleRate,
    });
  };

  // Build final 24-bit WAV + receipt from either the active edited/morphed clip or the multi-layer design
  const buildFinalWavArtifact = useCallback((): { wavBytes: Uint8Array; name: string; receipt: SfxRenderReceipt } => {
    if (activeClipOverride) {
      const { channels, sampleRate, name } = activeClipOverride;
      const wavBytes = encodeWavBytes(channels, sampleRate, 24);
      const m = measureStereoStats(channels[0], channels[1], sampleRate);
      return {
        wavBytes,
        name,
        receipt: {
          id: `rcpt_${Date.now().toString(36)}`,
          soundDesignId: design.id,
          designVersion: design.version + 1,
          sampleRate,
          bitDepth: 24,
          channels: 2,
          durationSec: Number((channels[0].length / sampleRate).toFixed(3)),
          peakDb: Number(m.peakDb.toFixed(2)),
          rmsDb: Number(m.rmsDb.toFixed(2)),
          estimatedLufs: Number(m.estimatedLufs.toFixed(2)),
          checksum: checksumAudio(channels),
          renderedAt: new Date().toISOString(),
        },
      };
    }
    const rendered = renderSfxDesign(design, { externalBuffers: externalBuffersRef.current, bitDepth: 24 });
    setLastRender(rendered);
    return { wavBytes: rendered.wavBytes, name: design.name, receipt: rendered.receipt };
  }, [activeClipOverride, design]);

  const handleDownloadWav = () => {
    const { wavBytes, name, receipt } = buildFinalWavArtifact();
    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name || 'plajah-sfx').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 48)}.wav`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    flash(`Exported 24-bit WAV (${receipt.estimatedLufs} LUFS)`);
  };

  const handleCommitHost = async () => {
    if (!onCommitWav) {
      handleDownloadWav();
      return;
    }
    setBusy(true);
    try {
      const { wavBytes, name, receipt } = buildFinalWavArtifact();
      const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      await onCommitWav({ blob, url, name, design, receipt });
      flash(`Committed "${name}" (${receipt.durationSec}s · 24-bit WAV)`);
    } finally {
      setBusy(false);
    }
  };

  const handleCompileDesignToKera = async () => {
    if (!onSendToKera) return;
    setBusy(true);
    try {
      const prog = keraProgramFromSfxDesign(design, { externalBuffers: externalBuffersRef.current });
      await onSendToKera(prog, design);
      flash(`Loaded "${prog.name}" into KERA (${prog.samples.length} samples)!`);
    } finally {
      setBusy(false);
    }
  };

  const selectedLayer = useMemo(
    () => design.layers.find((l) => l.id === selectedLayerId) || design.layers[0],
    [design.layers, selectedLayerId],
  );

  const rightsBadge = describeRightsBadge(design.rights);
  const hostTag =
    hostMode === 'fabula' ? 'Fabula Audio'
      : hostMode === 'chora' ? 'Chora DAW'
      : hostMode === 'kera' ? 'KERA Sampler'
      : 'Plajah Forge';
  const defaultCommitText =
    commitLabel ||
    (hostMode === 'fabula' ? 'Commit to Fabula Timeline'
      : hostMode === 'chora' ? 'Send to Chora Track'
      : hostMode === 'kera' ? 'Bounce 24-bit WAV'
      : 'Save to Forge Vault');

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden relative"
      style={{
        background: 'var(--bg-color, #0C0A14)',
        color: 'var(--text-primary, #F5F3FA)',
        fontFamily: 'var(--font-sans, Inter, system-ui, sans-serif)',
      }}
    >
      {/* Subtle Plajah Ambient Aurora Wash */}
      <div
        className="pointer-events-none absolute -top-28 -left-24 w-96 h-64 rounded-full blur-[110px] opacity-25"
        style={{ background: 'var(--pj-purple, #6B0099)' }}
      />
      <div
        className="pointer-events-none absolute -bottom-28 -right-24 w-96 h-64 rounded-full blur-[110px] opacity-15"
        style={{ background: 'var(--pj-magenta, #D40055)' }}
      />

      {/* ── PLAJAH DESIGN SYSTEM STUDIO HEADER ─────────────────────────────── */}
      <header
        className="relative z-10 shrink-0 px-4 py-3 border-b flex flex-wrap items-center gap-3 backdrop-blur-xl"
        style={{
          background: 'var(--pj-glass-2, rgba(255,255,255,0.04))',
          borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
        }}
      >
        {/* Brand Identity */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 shadow-md"
            style={{ background: 'var(--pj-grad-warm, linear-gradient(135deg,#6B0099,#D40055 55%,#FF8C00))' }}
          >
            S
          </div>
          <div className="leading-tight">
            <div className="text-sm font-black tracking-tight flex items-center gap-2">
              <span>Sound Studio</span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-bold border"
                style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
              >
                {hostTag}
              </span>
            </div>
            <div className="text-[10px] opacity-65 flex items-center gap-1.5">
              <span>{activeClip?.name || design.name}</span>
              <span>·</span>
              <span>{rightsBadge.label}</span>
            </div>
          </div>
        </div>

        {/* 5 Clean Pipeline Pills */}
        <nav
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full border mx-auto"
          style={{
            background: 'var(--pj-glass-1, rgba(0,0,0,0.22))',
            borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
          }}
        >
          {([
            ['perform', 'Create & Perform'],
            ['morph', 'Morph & Warp 3D'],
            ['edit', 'Edit & Repair'],
            ['clone', 'Clone (KERA)'],
            ['library', 'Library & Code'],
          ] as Array<[NormalizedTab, string]>).map(([id, label]) => {
            const on = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="h-8 px-3.5 rounded-full text-xs font-bold transition-all"
                style={{
                  background: on ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent',
                  color: on ? '#FFFFFF' : 'inherit',
                  opacity: on ? 1 : 0.78,
                }}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Right Actions: Grab Host Clip + Keys + KERA + Download + SINGLE PRIMARY BRAND CTA */}
        <div className="flex items-center gap-1.5">
          {onGrabHostClip && (
            <button
              type="button"
              onClick={handleGrabHostIntoEditor}
              title="Grab active audio clip from host"
              className="h-8 px-2.5 rounded-full text-[11px] font-bold border hidden sm:inline-flex items-center gap-1"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              <AudioWaveform className="w-3.5 h-3.5" style={{ color: '#00DAF3' }} />
              Grab Clip
            </button>
          )}

          {onSendToKera && (
            <button
              type="button"
              disabled={busy}
              onClick={handleCompileDesignToKera}
              className="h-8 px-2.5 rounded-full text-[11px] font-bold border hidden md:inline-flex items-center gap-1"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              <Piano className="w-3.5 h-3.5" style={{ color: '#D0BCFF' }} />
              KERA
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowKeys((v) => !v)}
            title="AI Keys & Connectors"
            className="h-8 w-8 rounded-full border grid place-items-center"
            style={{ borderColor: showKeys ? '#FF8C00' : 'var(--pj-border, rgba(255,255,255,0.14))' }}
          >
            <KeyRound className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadWav}
            title="Download 24-bit WAV"
            className="h-8 w-8 rounded-full border grid place-items-center"
            style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {/* SINGLE PRIMARY BRAND CTA */}
          <button
            type="button"
            disabled={busy}
            onClick={handleCommitHost}
            className="h-9 px-4 rounded-full text-xs font-extrabold text-white flex items-center gap-1.5 transition-all hover:brightness-110 active:scale-[0.98]"
            style={{
              background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))',
              boxShadow: 'var(--pj-glow-brand, 0 6px 22px rgba(212,0,85,0.34))',
            }}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {defaultCommitText}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-full border grid place-items-center"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Optional BYOK Connectors Drawer */}
      {showKeys && (
        <div
          className="relative z-10 px-4 py-3 border-b flex flex-wrap items-center gap-3 text-xs"
          style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
        >
          <span className="font-extrabold">BYOK Connectors (AES-256-GCM Encrypted):</span>
          <div className="flex items-center gap-1.5">
            <input
              type="password"
              value={elKeyInput}
              onChange={(e) => setElKeyInput(e.target.value)}
              placeholder={engineStatus?.connectors?.elevenlabs ? 'ElevenLabs linked ✓' : 'ElevenLabs API Key'}
              className="h-7 px-3 rounded-full border bg-transparent text-xs outline-none w-44"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.18))' }}
            />
            <button
              type="button"
              onClick={async () => {
                if (!elKeyInput.trim()) return;
                const res = await linkSfxConnectorKey('elevenlabs', elKeyInput.trim());
                if (res.ok) { setElKeyInput(''); await refreshEngines(); flash('ElevenLabs BYOK key encrypted & saved'); }
              }}
              className="h-7 px-3 rounded-full font-bold border"
              style={{ borderColor: '#06D6A0', color: '#06D6A0' }}
            >Save</button>
            {engineStatus?.connectors?.elevenlabs && (
              <button
                type="button"
                onClick={async () => { await revokeSfxConnectorKey('elevenlabs'); await refreshEngines(); flash('ElevenLabs key removed'); }}
                className="h-7 px-2.5 rounded-full font-bold text-rose-400"
              >Revoke</button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="password"
              value={fsKeyInput}
              onChange={(e) => setFsKeyInput(e.target.value)}
              placeholder={engineStatus?.connectors?.freesound ? 'Freesound linked ✓' : 'Freesound v2 Token'}
              className="h-7 px-3 rounded-full border bg-transparent text-xs outline-none w-44"
              style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.18))' }}
            />
            <button
              type="button"
              onClick={async () => {
                if (!fsKeyInput.trim()) return;
                const res = await linkSfxConnectorKey('freesound', fsKeyInput.trim());
                if (res.ok) { setFsKeyInput(''); await refreshEngines(); flash('Freesound BYOK token saved'); }
              }}
              className="h-7 px-3 rounded-full font-bold border"
              style={{ borderColor: '#06D6A0', color: '#06D6A0' }}
            >Save</button>
          </div>
        </div>
      )}

      {/* Live Toast */}
      {toast && (
        <div
          className="relative z-10 px-4 py-1.5 text-xs font-bold border-b flex items-center justify-between"
          style={{ background: 'var(--pj-cyan-soft, rgba(0,218,243,0.12))', borderColor: 'rgba(0,218,243,0.28)', color: '#00DAF3' }}
        >
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">✕</button>
        </div>
      )}

      {/* ── MAIN SCROLLABLE STAGE ──────────────────────────────────────────── */}
      <div className={`relative z-10 flex-1 overflow-y-auto ${compact ? 'p-4' : 'p-5 sm:p-6'}`}>

        {/* ═══════════════ TAB 1: CREATE & PERFORM ═══════════════ */}
        {tab === 'perform' && (
          <div className="space-y-5">
            {/* Step 1: Describe Any Sound Bar + Runtime Selector */}
            <div
              className="rounded-[24px] p-2.5 border flex flex-wrap items-center gap-2"
              style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
            >
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: 'var(--pj-orange-soft, rgba(255,140,0,0.14))', color: 'var(--pj-orange, #FF8C00)' }}
              >
                <Sparkles className="w-4 h-4" />
              </div>

              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handlePromptGenerate(); }}
                placeholder="Describe any sound: wet punch, Tokyo neon rain, coffee shop crowd, castle door..."
                className="flex-1 min-w-[210px] bg-transparent px-1 py-1.5 text-sm font-medium outline-none"
              />

              {/* Engine Mode Selector */}
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={runtimeMode}
                  onChange={(e) => setRuntimeMode(e.target.value as GenRuntimeMode)}
                  className="h-9 px-3 rounded-full text-xs font-bold border outline-none"
                  style={{ background: 'var(--bg-color, #110E1B)', borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}
                >
                  <option value="instant">⚡ Instant 4-Layer DSP (Free)</option>
                  <option value="local-gpu">🖥️ Local GPU AI (0 cr · {engineStatus?.engines?.localGpu?.ready ? 'Online' : 'Offline'})</option>
                  <option value="byok-elevenlabs">🔑 BYOK Neural SFX</option>
                  <option value="plajah-cloud">☁️ Plajah Cloud SFX (Consent)</option>
                </select>

                {(runtimeMode === 'byok-elevenlabs' || runtimeMode === 'plajah-cloud') && (
                  <label className="flex items-center gap-1.5 px-3 h-9 rounded-full border text-[11px] font-bold cursor-pointer" style={{ borderColor: '#FF8C00', color: '#FF8C00' }}>
                    <input type="checkbox" checked={cloudConsent} onChange={(e) => setCloudConsent(e.target.checked)} className="accent-[#FF8C00]" />
                    Cloud consent
                  </label>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePromptGenerate()}
                  className="h-9 px-5 rounded-full text-xs font-extrabold transition-all hover:brightness-110 flex items-center gap-1.5"
                  style={{
                    background: 'var(--pj-orange, #FF8C00)',
                    color: '#140804',
                    boxShadow: 'var(--pj-glow-orange, 0 6px 20px rgba(255,140,0,0.3))',
                  }}
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : runtimeMode === 'local-gpu' ? <Cpu className="w-3.5 h-3.5" /> : runtimeMode === 'plajah-cloud' ? <Cloud className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Make Sound
                </button>
              </div>
            </div>

            {/* Step 2: Visual 6 Sound World Quick-Start Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {SOUND_WORLDS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => void handlePromptGenerate(w.prompt)}
                  className="rounded-[20px] p-3 border text-left transition-all hover:-translate-y-0.5"
                  style={{
                    background: 'var(--pj-glass-1, rgba(255,255,255,0.04))',
                    borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
                  }}
                >
                  <div className="text-xl mb-1">{w.icon}</div>
                  <div className="text-xs font-extrabold">{w.title}</div>
                  <div className="text-[10px] opacity-60 line-clamp-1">{w.prompt}</div>
                </button>
              ))}
            </div>

            {/* Step 3: Live XY Stage (7 cols) + Visual 4-Layer Cards (5 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div
                className="lg:col-span-7 rounded-[24px] p-4 border space-y-3"
                style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: 'var(--pj-orange, #FF8C00)' }}>
                      Live XY Performance Stage
                    </div>
                    <div className="text-sm font-black">{design.name}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('morph')}
                      className="h-7 px-3 rounded-full text-[11px] font-extrabold border"
                      style={{ borderColor: '#00DAF3', color: '#00DAF3' }}
                    >
                      Morph in 3D →
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('edit')}
                      className="h-7 px-3 rounded-full text-[11px] font-extrabold border"
                      style={{ borderColor: '#06D6A0', color: '#06D6A0' }}
                    >
                      Edit &amp; Repair →
                    </button>
                  </div>
                </div>

                <SfxXyPad
                  xy={design.xy}
                  isPlaying={isPlaying}
                  loopPreview={loopPreview}
                  onChangeXy={(x, y, trigger) => {
                    const next = { ...design, xy: { ...design.xy, x, y } };
                    setDesign(next);
                    if (trigger) void renderAndPlay(next, { x, y }, true);
                  }}
                  onTrigger={(x, y) => void renderAndPlay(design, x !== undefined && y !== undefined ? { x, y } : undefined, true)}
                  onStop={stopAudio}
                  onToggleLoop={() => setLoopPreview((v) => !v)}
                  onGenerateVariations={() => {
                    const vars = generateDesignVariations(design, 4);
                    setVariations(vars);
                    flash('Generated 4 instant sonic variations below!');
                  }}
                />

                {variations.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    {variations.map((v, idx) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => { setDesign(v); void renderAndPlay(v, undefined, true); }}
                        className="p-2 rounded-2xl border text-left text-[11px] font-bold transition-all hover:border-[#FF8C00]"
                        style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
                      >
                        <div className="text-[10px] opacity-65">Variation {idx + 1}</div>
                        <div className="truncate">{v.name}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Right 5 cols: Visual Layer Stack + Collapsible Deep Controls */}
              <div
                className="lg:col-span-5 rounded-[24px] p-4 border flex flex-col justify-between gap-3"
                style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-black flex items-center gap-1.5">
                      <Layers className="w-4 h-4" style={{ color: '#D0BCFF' }} />
                      Sound Layers ({design.layers.length}/16)
                    </div>
                    <button
                      type="button"
                      onClick={addProceduralLayer}
                      className="h-7 px-2.5 rounded-full text-[11px] font-bold border flex items-center gap-1"
                      style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
                    >
                      <Plus className="w-3 h-3" /> Add Layer
                    </button>
                  </div>

                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {design.layers.map((layer) => {
                      const sel = selectedLayer?.id === layer.id;
                      return (
                        <div
                          key={layer.id}
                          onClick={() => setSelectedLayerId(layer.id)}
                          className="rounded-2xl p-2.5 border cursor-pointer transition-all space-y-1.5"
                          style={{
                            background: sel ? 'var(--pj-purple-soft, rgba(107,0,153,0.18))' : 'var(--pj-glass-2, rgba(255,255,255,0.04))',
                            borderColor: sel ? '#D40055' : 'var(--pj-border, rgba(255,255,255,0.12))',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: layer.color }} />
                              <span className="font-extrabold truncate">{layer.name}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); updateLayer(layer.id, { muted: !layer.muted }); }}
                                className="w-6 h-6 rounded-full grid place-items-center border"
                                style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
                              >
                                {layer.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3" />}
                              </button>
                              {design.layers.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); removeLayer(layer.id); }}
                                  className="w-6 h-6 rounded-full grid place-items-center opacity-60 hover:opacity-100"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="opacity-65 w-10">Gain</span>
                            <input
                              type="range" min={-24} max={12} value={Math.round(layer.gainDb)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => updateLayer(layer.id, { gainDb: Number(e.target.value) })}
                              className="flex-1 accent-[#FF8C00]"
                            />
                            <span className="font-mono w-10 text-right">{layer.gainDb >= 0 ? `+${Math.round(layer.gainDb)}` : Math.round(layer.gainDb)}dB</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Progressive Disclosure Drawer for Deep Layer / Master Shaping */}
                <div className="pt-2 border-t" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedPerform((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-bold opacity-80 hover:opacity-100"
                  >
                    <span className="flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Deep Layer &amp; Master Controls
                    </span>
                    {showAdvancedPerform ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {showAdvancedPerform && selectedLayer && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5 text-[11px]">
                      <label className="space-y-1">
                        <div className="flex justify-between opacity-75"><span>Pitch</span><span>{selectedLayer.pitchSemis} st</span></div>
                        <input type="range" min={-24} max={24} value={selectedLayer.pitchSemis} onChange={(e) => updateLayer(selectedLayer.id, { pitchSemis: Number(e.target.value) })} className="w-full accent-[#FF8C00]" />
                      </label>
                      <label className="space-y-1">
                        <div className="flex justify-between opacity-75"><span>Duration</span><span>{design.durationSec.toFixed(1)}s</span></div>
                        <input type="range" min={1} max={16} step={0.5} value={design.durationSec} onChange={(e) => setDesign((p) => ({ ...p, durationSec: Number(e.target.value) }))} className="w-full accent-[#00DAF3]" />
                      </label>
                      <label className="space-y-1">
                        <div className="flex justify-between opacity-75"><span>Punch</span><span>{Math.round(design.master.transientPunch * 100)}%</span></div>
                        <input type="range" min={0} max={100} value={Math.round(design.master.transientPunch * 100)} onChange={(e) => setDesign((p) => ({ ...p, master: { ...p.master, transientPunch: Number(e.target.value) / 100 } }))} className="w-full accent-[#D40055]" />
                      </label>
                      <label className="space-y-1">
                        <div className="flex justify-between opacity-75"><span>3D Space</span><span>{Math.round(design.master.reverbMix * 100)}%</span></div>
                        <input type="range" min={0} max={100} value={Math.round(design.master.reverbMix * 100)} onChange={(e) => setDesign((p) => ({ ...p, master: { ...p.master, reverbMix: Number(e.target.value) / 100 } }))} className="w-full accent-[#00DAF3]" />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 2: MORPH & WARP 3D ═══════════════ */}
        {tab === 'morph' && (
          <SfxMorphWarpLab
            sourceClip={activeClip}
            onBounceMorphedClip={(clip, label) => {
              setActiveClipOverride(clip);
              flash(`Bounced "${clip.name}" (${label}) — ready to Commit or Edit!`);
              void playChannels(clip.channels, clip.sampleRate, false);
            }}
            onSendToEdit={(clip) => {
              setActiveClipOverride(clip);
              setTab('edit');
              flash(`Sent 3D Morphed "${clip.name}" into Edit & Repair!`);
            }}
            onNotify={flash}
          />
        )}

        {/* ═══════════════ TAB 3: EDIT & REPAIR ═══════════════ */}
        {tab === 'edit' && (
          <SfxClipEditorRepair
            clip={activeClip}
            onUpdateClip={(next, note) => {
              setActiveClipOverride(next);
              flash(note);
            }}
            onSendToMorph={(clip) => {
              setActiveClipOverride(clip);
              setTab('morph');
              flash(`Loaded "${clip.name}" into Morph & Warp 3D!`);
            }}
            onSendToClone={(clip) => {
              setActiveClipOverride(clip);
              sendClipToClone(clip);
            }}
          />
        )}

        {/* ═══════════════ TAB 4: CLONE (KERA) ═══════════════ */}
        {tab === 'clone' && (
          <KeraCloneLab
            recipe={cloneRecipe}
            sourceChannels={cloneSourceChannels}
            onChangeRecipe={setCloneRecipe}
            onLoadSourceAudio={(name, channels, sampleRate) => {
              const dna = analyzeAcousticDna(channels, sampleRate, name);
              const key = `clone_src_${dna.id}`;
              externalBuffersRef.current[key] = { channels, sampleRate };
              setCloneSourceChannels(channels);
              setCloneRecipe(createDefaultCloneRecipe(dna, key));
              setActiveClipOverride({
                name,
                channels: [channels[0], channels[1] ?? channels[0]],
                sampleRate,
              });
              flash(`Analyzed "${name}" (${dna.archetype}) in KERA Clone Lab!`);
            }}
            onAuditionBuffer={(channels, sampleRate, loop) => void playChannels(channels, sampleRate, Boolean(loop))}
            onAddCloneLayer={(recipe, channels, sampleRate) => {
              if (channels && sampleRate) {
                setActiveClipOverride({
                  name: `${recipe.dna.sourceName}_Clone.wav`,
                  channels: [channels[0], channels[1] ?? channels[0]],
                  sampleRate,
                });
              }
              const nextLayer: SfxLayer = {
                id: `layer_${Date.now().toString(36)}`,
                name: `KERA Clone · ${recipe.dna.sourceName}`,
                role: 'texture',
                color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
                sourceKind: 'clone',
                clone: recipe,
                enabled: true, muted: false, solo: false, offsetSec: 0, trimStartSec: 0,
                fadeInSec: 0.01, fadeOutSec: 0.02, gainDb: 0, pan: 0, pitchSemis: 0, rate: 1,
                reverse: false, loop: recipe.seamlessLoop, hpfHz: 0, lpfHz: 0,
              };
              const nextDesign = { ...design, layers: [...design.layers.slice(0, 15), nextLayer], version: design.version + 1, updatedAt: new Date().toISOString() };
              setDesign(nextDesign);
              setSelectedLayerId(nextLayer.id);
              setTab('perform');
              void renderAndPlay(nextDesign, undefined, true);
              flash(`Added KERA Clone of "${recipe.dna.sourceName}" into Design Stack!`);
            }}
            onSendToKera={onSendToKera ? async (prog) => { await onSendToKera(prog, design); flash(`Sent KERA Clone kit "${prog.name}" to KERA Sampler!`); } : undefined}
            onGrabHostClip={onGrabHostClip}
            onCloneCurrentMix={handleCloneCurrentMix}
          />
        )}

        {/* ═══════════════ TAB 5: LIBRARY & CODE ═══════════════ */}
        {tab === 'library' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="inline-flex p-1 rounded-full border" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}>
                <button
                  type="button"
                  onClick={() => setLibSubTab('library')}
                  className="h-8 px-4 rounded-full text-xs font-extrabold flex items-center gap-1.5"
                  style={{
                    background: libSubTab === 'library' ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent',
                    color: libSubTab === 'library' ? '#fff' : 'inherit',
                  }}
                >
                  <Globe className="w-3.5 h-3.5" /> Open Library &amp; Essentials
                </button>
                <button
                  type="button"
                  onClick={() => setLibSubTab('code')}
                  className="h-8 px-4 rounded-full text-xs font-extrabold flex items-center gap-1.5"
                  style={{
                    background: libSubTab === 'code' ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent',
                    color: libSubTab === 'code' ? '#fff' : 'inherit',
                  }}
                >
                  <Code2 className="w-3.5 h-3.5" /> Sound-as-Code DSP
                </button>
              </div>
              <span className="text-xs opacity-65">
                Any Essentials, Open CC0, or Code DSP sound can be layered, Morphed in 3D, Repaired, or Cloned in KERA.
              </span>
            </div>

            {libSubTab === 'library' ? (
              <SfxLibraryBrowser
                onAuditionAsset={handleAuditionAsset}
                onLoadAssetPreset={handleLoadAssetPreset}
                onAddAssetAsLayer={handleAddAssetAsLayer}
                onCloneAssetInKera={handleCloneAssetInKera}
              />
            ) : (
              <SfxCodeWorkbench
                xyX={design.xy.x}
                xyY={design.xy.y}
                onAuditionBuffer={(channels, sampleRate) => {
                  setActiveClipOverride({
                    name: 'Code_DSP_Synth.wav',
                    channels: [channels[0], channels[1] ?? channels[0]],
                    sampleRate,
                  });
                  void playChannels(channels, sampleRate, false);
                }}
                onAddCodeLayer={(name, code, params, durationSec) => {
                  const nextLayer: SfxLayer = {
                    id: `layer_${Date.now().toString(36)}`,
                    name, role: 'texture', color: LAYER_COLORS[design.layers.length % LAYER_COLORS.length],
                    sourceKind: 'code', codeDsp: { code, params },
                    enabled: true, muted: false, solo: false, offsetSec: 0, trimStartSec: 0,
                    fadeInSec: 0.005, fadeOutSec: 0.02, gainDb: 0, pan: 0, pitchSemis: 0, rate: 1,
                    reverse: false, loop: false, hpfHz: 0, lpfHz: 0,
                  };
                  const nextDesign = {
                    ...design,
                    durationSec: Math.max(design.durationSec, durationSec),
                    layers: [...design.layers.slice(0, 15), nextLayer],
                    version: design.version + 1,
                    updatedAt: new Date().toISOString(),
                  };
                  setDesign(nextDesign);
                  setSelectedLayerId(nextLayer.id);
                  setTab('perform');
                  void renderAndPlay(nextDesign, undefined, true);
                  flash(`Added Sound-as-Code layer "${name}" into Design Stack!`);
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SfxStudioWorkspace;
