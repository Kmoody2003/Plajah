/**
 * PlajahForgeWorkspace — Unified Midjourney-inspired Hybrid Local + Cloud Generative Workspace.
 * Mounted at Photos › Made (and callable standalone or embedded from any Plajah creative room).
 *
 * Bridges:
 *  - Plajah Local AI (`services/localAi/*`) — FREE & unlimited on This PC GPU (DirectML / TensorRT)
 *  - Plajah Cloud (`/api/gen-cloud` via fal.ai & partner lanes) — wired to user's Plajah+ subscription & credit packs
 *  - Tela Inpaint & Outpaint + Creative Upscale (`ForgeCanvasStudio`)
 *  - Local Models & LoRAs Manager (`ForgeLocalModelsPanel`)
 *  - Push Anywhere cross-app handoff (`services/forge/forgeHandoff.ts`)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Brush,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Cpu,
  Download,
  Film,
  Gift,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Plus,
  Share2,
  Sparkles,
  Star,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useMakeEngine } from '../make/engine';
import type { MakeContext, MakeOutput, MakeRun } from '../../services/make/types';
import type { ShelfSource } from '../../services/make/partShelf';
import PartsShelf from '../parts/PartsShelf';
import {
  PLAN_LABEL,
  failed,
  genCloud,
  outputToFile,
  type BalanceView,
  type EngineView,
  type PackView,
} from '../../services/genCloud/client';
import type { Resolution } from '../../services/genCloud/types';
import { getLocalEngineStatus, type LocalEngineStatus } from '../../services/localAi/localEngineDiscovery';
import { auditInstalledModels } from '../../services/localAi/localModelInstaller';
import { getPaiGenerations, type PaiGenerationItem } from '../../services/localAi/paiGenerationHistory';
import type { PlajahLora } from '../../services/localAi/plajahLoraRegistry';
import {
  buildForgeCatalog,
  estimateForgeCredits,
  resolveDefaultForgeModel,
  type ForgeModality,
  type ForgeModel,
  type ForgeRuntime,
} from '../../services/forge/forgeCatalog';
import { executeForgeRun, recordForgeOutput, type ForgeProgress } from '../../services/forge/forgeRunner';
import {
  FORGE_PUSH_TARGETS,
  pushForgeAsset,
  type ForgePushTarget,
} from '../../services/forge/forgeHandoff';
import ForgeCanvasStudio from './ForgeCanvasStudio';
import ForgeLocalModelsPanel from './ForgeLocalModelsPanel';
import ForgeModelPicker from './ForgeModelPicker';
import GiftCreditsModal from '../genCloud/GiftCreditsModal';
import SfxStudioWorkspace from '../sfx/SfxStudioWorkspace';

type ForgeView = 'feed' | 'studio' | 'sfx' | 'local';
type ModalityFilter = 'all' | ForgeModality;

export interface PlajahForgeWorkspaceProps {
  partsSource?: ShelfSource;
  context?: MakeContext;
  /** Optional embedded-room callback (e.g. Lorea Comics / Tutto / Fabula "Use in Room"). */
  onUseOutput?: (outputs: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  useLabel?: string;
  initialPrompt?: string;
  compact?: boolean;
}

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

const PlajahForgeWorkspace: React.FC<PlajahForgeWorkspaceProps> = ({
  partsSource,
  context,
  onUseOutput,
  useLabel,
  initialPrompt = '',
  compact = false,
}) => {
  const engine = useMakeEngine();

  // Live backend + hardware state
  const [gpuStatus, setGpuStatus] = useState<LocalEngineStatus | null>(null);
  const [installedLocal, setInstalledLocal] = useState<Record<string, boolean>>({});
  const [cloudEngines, setCloudEngines] = useState<EngineView[]>([]);
  const [balance, setBalance] = useState<BalanceView | null>(null);
  const [packs, setPacks] = useState<PackView[]>([]);
  const [showPacksModal, setShowPacksModal] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  // Until the person picks a model, keep following the best default as the GPU and account load in.
  const userPickedModel = useRef(false);

  // Unified history (Make runs + PAI local generations)
  const [makeRuns, setMakeRuns] = useState<MakeRun[]>([]);
  const [paiItems, setPaiItems] = useState<PaiGenerationItem[]>([]);

  // Workspace & composer state
  const [view, setView] = useState<ForgeView>('feed');
  const [modality, setModality] = useState<ModalityFilter>('all');
  const [runtimeFilter, setRuntimeFilter] = useState<'all' | ForgeRuntime>('all');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [activeLora, setActiveLora] = useState<PlajahLora | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [aspect, setAspect] = useState<'1:1' | '4:5' | '16:9' | '9:16'>('16:9');
  const [count, setCount] = useState<1 | 2 | 4>(1);
  const [seconds, setSeconds] = useState<number>(4);
  const [resolution, setResolution] = useState<Resolution>('1080p');
  const [refImageUrl, setRefImageUrl] = useState<string | undefined>(context?.refImageUrl);
  const [refLabel, setRefLabel] = useState<string | undefined>(context?.refLabel);

  // Active execution state
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ForgeProgress | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  // Selection / Studio / Push state
  const [selected, setSelected] = useState<{ run: MakeRun; output: MakeOutput } | null>(null);
  const [studioTarget, setStudioTarget] = useState<{ url: string; title: string } | null>(null);
  const [pushTargetAsset, setPushTargetAsset] = useState<{ output: MakeOutput; title: string; prompt?: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  // Subscribe to unified Make history + PAI local history
  useEffect(() => engine.history.subscribe(setMakeRuns), [engine]);

  useEffect(() => {
    let alive = true;
    const loadPai = () => {
      getPaiGenerations().then((items) => { if (alive) setPaiItems(items); }).catch(() => {});
    };
    loadPai();
    window.addEventListener('plajah:pai-history-updated', loadPai);
    return () => {
      alive = false;
      window.removeEventListener('plajah:pai-history-updated', loadPai);
    };
  }, []);

  // Probe local GPU + installed weights + live Cloud engines + Plajah+ credit balance
  const pickModel = useCallback((id: string) => {
    userPickedModel.current = true;
    setSelectedModelId(id);
  }, []);

  const refreshEnvironment = useCallback(async () => {
    const [gpu, inst, engRes, balRes] = await Promise.all([
      getLocalEngineStatus().catch(() => null),
      auditInstalledModels().catch(() => ({})),
      genCloud.engines().catch(() => ({ ok: false as const, error: '', httpStatus: 0 })),
      genCloud.balance().catch(() => ({ ok: false as const, error: '', httpStatus: 0 })),
    ]);
    if (gpu) setGpuStatus(gpu);
    setInstalledLocal(inst);
    if (!failed(engRes)) setCloudEngines(engRes.engines);
    if (!failed(balRes)) setBalance(balRes);
  }, []);

  useEffect(() => {
    void refreshEnvironment();
  }, [refreshEnvironment]);

  const localGpuOnline = !!gpuStatus?.online;

  const catalog = useMemo(
    () => buildForgeCatalog({ installedLocalIds: installedLocal, cloudEngines }),
    [installedLocal, cloudEngines],
  );

  // Pick smart default model once catalog/GPU resolves
  useEffect(() => {
    if (userPickedModel.current && catalog.some((m) => m.id === selectedModelId)) return;
    const def = resolveDefaultForgeModel(catalog, localGpuOnline, 'image');
    if (def) setSelectedModelId(def.id);
  }, [catalog, localGpuOnline, selectedModelId]);

  const selectedModel: ForgeModel | undefined = useMemo(
    () => catalog.find((m) => m.id === selectedModelId) || catalog[0],
    [catalog, selectedModelId],
  );

  // Keep duration/resolution valid when switching video models
  useEffect(() => {
    if (!selectedModel) return;
    if (selectedModel.durations?.length && !selectedModel.durations.includes(seconds)) {
      setSeconds(selectedModel.durations[0]);
    }
    if (selectedModel.resolutions?.length && !selectedModel.resolutions.includes(resolution)) {
      setResolution(selectedModel.resolutions[0]);
    }
  }, [selectedModel?.id]);

  // Merge Make runs + PAI local generations (deduped by URL) into one chronological feed
  const unifiedRuns: MakeRun[] = useMemo(() => {
    const seenUrls = new Set<string>();
    const out: MakeRun[] = [];
    for (const r of makeRuns) {
      out.push(r);
      for (const o of r.outputs) seenUrls.add(o.url);
    }
    for (const p of paiItems) {
      if (!p.url || seenUrls.has(p.url)) continue;
      seenUrls.add(p.url);
      out.push({
        id: p.id,
        title: (p.prompt || p.modelName || 'Local Forge Creation').slice(0, 64),
        prompt: p.prompt || '',
        source: 'photos',
        createdAt: p.timestamp,
        starred: !!p.favorite,
        creditsSpent: 0,
        plan: {
          summary: `${p.modelName || p.modelId} (This PC · Free)`,
          steps: [{ id: 'pai', kind: 'image', label: p.modelName || p.modelId, prompt: p.prompt || '', where: 'local' }],
        },
        outputs: [
          {
            stepId: 'pai',
            url: p.url,
            mime: p.url.startsWith('data:video') ? 'video/mp4' : 'image/png',
            width: p.width,
            height: p.height,
            where: 'local',
            picked: true,
          },
        ],
      });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }, [makeRuns, paiItems]);

  const filteredRuns = useMemo(() => {
    return unifiedRuns.filter((r) => {
      if (runtimeFilter !== 'all') {
        const hasMatch = r.outputs.some((o) => o.where === runtimeFilter);
        if (!hasMatch) return false;
      }
      if (modality === 'all') return true;
      if (modality === 'image') return r.outputs.some((o) => o.mime.startsWith('image/'));
      if (modality === 'video') return r.outputs.some((o) => o.mime.startsWith('video/'));
      if (modality === 'audio') return r.outputs.some((o) => o.mime.startsWith('audio/'));
      if (modality === 'upscale') return r.plan.steps.some((s) => s.kind === 'edit');
      return true;
    });
  }, [unifiedRuns, modality, runtimeFilter]);

  // Auto-select latest creation for the right inspector
  useEffect(() => {
    if (!selected && filteredRuns.length > 0 && filteredRuns[0].outputs.length > 0) {
      setSelected({ run: filteredRuns[0], output: filteredRuns[0].outputs[0] });
    }
  }, [filteredRuns, selected]);

  const estimatedCredits = selectedModel
    ? estimateForgeCredits(selectedModel, { count, seconds, resolution, textLength: prompt.length })
    : 0;

  const handleForgeSubmit = async (e?: React.FormEvent, overrides?: Partial<{ model: ForgeModel; prompt: string; sourceImageUrl: string; title: string; parentRunId: string }>) => {
    e?.preventDefault();
    const model = overrides?.model || selectedModel;
    const text = (overrides?.prompt ?? prompt).trim();
    if (!model) return;
    if (!text && !model.needsSourceImage) {
      setRunError('Describe what you want to forge first.');
      return;
    }
    if (model.runtime === 'cloud' && !model.allowed) {
      setRunError(`${model.name} requires Plajah+ ${model.upgradeTo ? PLAN_LABEL[model.upgradeTo] || model.upgradeTo : 'upgrade'}. Switch to a free Local model or upgrade.`);
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setRunError(null);
    setProgress({ phase: 'preparing', percent: 8, label: `Starting ${model.name}…` });

    try {
      const run = await executeForgeRun(
        {
          model,
          prompt: text || model.name,
          aspect,
          count: model.modality === 'image' ? count : 1,
          seconds: model.modality === 'video' ? seconds : undefined,
          resolution: model.modality === 'video' ? resolution : undefined,
          sourceImageUrl: overrides?.sourceImageUrl ?? refImageUrl,
          loraId: model.runtime === 'local' ? activeLora?.id : undefined,
          loraWeight: activeLora?.defaultWeight,
          sourceRoom: context?.source || 'photos',
          parentRunId: overrides?.parentRunId,
          title: overrides?.title,
        },
        setProgress,
        ac.signal,
      );
      if (!overrides) setPrompt('');
      if (run.outputs[0]) setSelected({ run, output: run.outputs[0] });
      if (model.runtime === 'cloud') {
        const b = await genCloud.balance().catch(() => null);
        if (b && !failed(b)) setBalance(b);
      }
      flash(
        model.runtime === 'local'
          ? `Forged locally on This PC (Free · 0 cr)`
          : `Forged with ${model.name} (${run.creditsSpent} cr)`,
      );
    } catch (err: any) {
      if (err?.message !== 'Cancelled.') {
        setRunError(err?.message || 'Generation failed.');
      }
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const handleAttachRefFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRefImageUrl(reader.result);
        setRefLabel(f.name);
      }
    };
    reader.readAsDataURL(f);
    e.target.value = '';
  };

  const handlePush = async (target: ForgePushTarget, output: MakeOutput, title: string, runPrompt?: string) => {
    try {
      const res = await pushForgeAsset(target, output, { title, prompt: runPrompt });
      flash(res.message);
      setPushTargetAsset(null);
    } catch (err: any) {
      flash(err?.message || 'Could not hand off asset.');
    }
  };

  const handleDownloadOutput = async (output: MakeOutput, title: string) => {
    try {
      const file = await outputToFile(
        { url: output.url, mime: output.mime },
        (title || 'plajah-forge').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 48),
      );
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      window.open(output.url, '_blank', 'noopener');
    }
  };

  const openCreditPacks = async () => {
    setShowPacksModal(true);
    const res = await genCloud.packs().catch(() => null);
    if (res && !failed(res)) setPacks(res.packs);
  };

  const openInStudio = (url: string, title: string) => {
    setStudioTarget({ url, title });
    setView('studio');
  };

  const refreshBalance = async () => {
    const b = await genCloud.balance().catch(() => null);
    if (b && !failed(b)) setBalance(b);
  };

  const balanceLine = balance
    ? `${balance.team ? 'Company balance' : `Plajah+ ${PLAN_LABEL[balance.plan] || balance.plan}`} · ${balance.available.toLocaleString()} credits`
    : undefined;

  const installedCount = useMemo(
    () => catalog.filter((m) => m.runtime === 'local' && m.installed).length,
    [catalog],
  );

  const planTotal = balance ? Math.max(balance.available, balance.monthly + balance.pack + balance.bonus) : 0;
  const creditPct = balance && planTotal > 0 ? Math.min(100, Math.round((balance.available / planTotal) * 100)) : 0;

  return (
    <div
      className={`relative flex w-full min-w-0 rounded-2xl overflow-hidden border ${compact ? 'h-full' : 'min-h-[680px]'}`}
      style={{
        background: 'var(--bg-color, #020202)',
        borderColor: 'var(--pj-border)',
        color: 'var(--pj-text)',
        fontFamily: 'var(--font-body, Inter, system-ui, sans-serif)',
      }}
    >
      <input ref={refInputRef} type="file" accept="image/*" className="hidden" onChange={handleAttachRefFile} />

      {/* ═══════════════════ DESKTOP LEFT RAIL ═══════════════════ */}
      {!compact && (
        <aside
          className="hidden lg:flex w-[252px] shrink-0 flex-col gap-4 p-4 border-r"
          style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
        >
          <div className="px-2 pt-1">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
              Generative Studio
            </div>
            <div className="text-[24px] font-bold leading-tight mt-0.5" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              Plajah Forge
            </div>
          </div>

          {/* Modality Filter Nav */}
          <nav aria-label="Creation modalities" className="flex flex-col gap-0.5">
            <span className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--pj-text-faint)' }}>
              Create
            </span>
            {(
              [
                { id: 'all' as ModalityFilter, label: 'All Creations', count: String(unifiedRuns.length), icon: Sparkles },
                { id: 'image' as ModalityFilter, label: 'Images', count: 'Local + Cloud', icon: ImageIcon },
                { id: 'upscale' as ModalityFilter, label: 'Creative Upscale', count: '2×–4×', icon: Wand2 },
                { id: 'video' as ModalityFilter, label: 'Video Motion', count: 'Wan / Cloud', icon: Film },
                { id: 'audio' as ModalityFilter, label: 'Voice & Audio', count: 'Kokoro / Voice', icon: Music },
                ...(partsSource ? [{ id: '3d' as ModalityFilter, label: '3D Parts', count: 'Shelf', icon: Box }] : []),
              ] as const
            ).map((item) => {
              const on = view === 'feed' && modality === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setView('feed'); setModality(item.id); }}
                  className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] font-medium text-left transition"
                  style={{
                    background: on ? 'rgba(255,140,0,0.16)' : 'transparent',
                    color: on ? 'var(--pj-text)' : 'var(--pj-text-2)',
                  }}
                >
                  <item.icon size={15} style={{ color: on ? 'var(--pj-accent-ink, #FF8C00)' : 'var(--pj-text-muted)' }} />
                  <span className="flex-1 truncate">{item.label}</span>
                  <span className="text-[11px]" style={{ color: 'var(--pj-text-faint)' }}>{item.count}</span>
                </button>
              );
            })}
          </nav>

          {/* Studio & Local Manager Nav */}
          <nav aria-label="Forge workspaces" className="flex flex-col gap-0.5">
            <span className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--pj-text-faint)' }}>
              Tools
            </span>
            <button
              type="button"
              onClick={() => setView('studio')}
              className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] font-medium text-left transition"
              style={{
                background: view === 'studio' ? 'rgba(255,140,0,0.16)' : 'transparent',
                color: view === 'studio' ? 'var(--pj-text)' : 'var(--pj-text-2)',
              }}
            >
              <Brush size={15} style={{ color: view === 'studio' ? 'var(--pj-accent-ink, #FF8C00)' : 'var(--pj-text-muted)' }} />
              <span className="flex-1 truncate">Inpaint · Outpaint · Upscale</span>
            </button>
            <button
              type="button"
              onClick={() => setView('sfx')}
              className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] font-medium text-left transition"
              style={{
                background: view === 'sfx' ? 'rgba(0,218,243,0.16)' : 'transparent',
                color: view === 'sfx' ? 'var(--pj-text)' : 'var(--pj-text-2)',
              }}
            >
              <Music size={15} style={{ color: view === 'sfx' ? '#00DAF3' : 'var(--pj-text-muted)' }} />
              <span className="flex-1 truncate">Sound FX Studio (KERA)</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(0,218,243,0.16)', color: '#00DAF3' }}>
                SFX
              </span>
            </button>
            <button
              type="button"
              onClick={() => setView('local')}
              className="h-9 px-2.5 rounded-full flex items-center gap-2.5 text-[13px] font-medium text-left transition"
              style={{
                background: view === 'local' ? 'rgba(6,214,160,0.16)' : 'transparent',
                color: view === 'local' ? 'var(--pj-text)' : 'var(--pj-text-2)',
              }}
            >
              <Zap size={15} style={{ color: '#06D6A0' }} />
              <span className="flex-1 truncate">Local Models &amp; LoRAs</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ background: 'rgba(6,214,160,0.15)', color: '#06D6A0' }}>
                {installedCount}
              </span>
            </button>
          </nav>

          {/* BOTTOM HARDWARE + PLAJAH+ SUBSCRIPTION STACK */}
          <div className="mt-auto flex flex-col gap-2.5">
            {/* Local GPU Card */}
            <div className="p-3 rounded-2xl border flex flex-col gap-1.5" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-bold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: localGpuOnline ? '#06D6A0' : '#F59E0B' }} />
                  {localGpuOnline ? 'This PC · Free' : 'Local GPU Offline'}
                </span>
                <button type="button" onClick={() => setView('local')} className="text-[11px] font-bold hover:underline" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                  Manage
                </button>
              </div>
              <div className="text-[11px] leading-snug" style={{ color: 'var(--pj-text-muted)' }}>
                {localGpuOnline
                  ? `${gpuStatus?.device?.name || 'Local GPU'} · Unlimited local runs`
                  : 'Open Plajah Desktop for free local GPU models'}
              </div>
            </div>

            {/* Plajah+ Cloud Credits Card */}
            <div className="p-3 rounded-2xl border flex flex-col gap-2" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-bold">
                  {balance ? (balance.team ? 'Plajah Staff' : `Plajah+ ${PLAN_LABEL[balance.plan] || balance.plan}`) : 'Plajah Cloud'}
                </span>
                <span className="flex items-center gap-2.5">
                  {balance && (
                    <button type="button" onClick={() => setShowGiftModal(true)} className="text-[11px] font-bold hover:underline inline-flex items-center gap-1" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                      <Gift size={11} /> Gift
                    </button>
                  )}
                  {!balance?.team && (
                    <button type="button" onClick={() => void openCreditPacks()} className="text-[11px] font-bold hover:underline" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                      Top up
                    </button>
                  )}
                </span>
              </div>
              {balance ? (
                <>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="text-[18px] font-bold tabular-nums" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                      {balance.available.toLocaleString()}
                    </span>
                    <span style={{ color: 'var(--pj-text-muted)' }}>credits available</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--pj-border)' }}>
                    <div className="h-full rounded-full" style={{ width: `${creditPct}%`, background: 'var(--pj-grad-warm)' }} />
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>
                    {balance.team ? 'Company balance · shared by Plajah staff' : `${balance.monthly} monthly · ${balance.pack} pack`}
                  </div>
                </>
              ) : (
                <div className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>
                  Sign in with Plajah+ to run Cloud models or buy credit packs.
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* ═══════════════════ MAIN CONTENT ═══════════════════ */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Header & Quick Mode Switch */}
        <div className="lg:hidden px-4 pt-4 pb-2 flex items-center justify-between gap-2 border-b" style={{ borderColor: 'var(--pj-border)' }}>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>Generative Studio</div>
            <div className="text-[20px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Plajah Forge</div>
          </div>
          <div className="flex items-center gap-1.5">
            {balance && (
              <button type="button" onClick={() => (balance.team ? setShowGiftModal(true) : void openCreditPacks())} className="px-2.5 py-1 rounded-full text-[11px] font-bold" style={{ background: 'rgba(255,140,0,0.16)', color: 'var(--pj-accent-ink, #FF8C00)' }}>
                {balance.available.toLocaleString()} cr
              </button>
            )}
            {balance && (
              <button type="button" onClick={() => setShowGiftModal(true)} aria-label="Gift credits" className="w-8 h-8 rounded-full border flex items-center justify-center" style={{ borderColor: 'var(--pj-border-strong)' }}>
                <Gift size={14} />
              </button>
            )}
            <button type="button" onClick={() => setView(view === 'studio' ? 'feed' : 'studio')} className="h-8 px-3 rounded-full border text-[12px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>
              {view === 'studio' ? 'Feed' : 'Mask / Upscale'}
            </button>
            <button type="button" onClick={() => setView(view === 'sfx' ? 'feed' : 'sfx')} className="h-8 px-3 rounded-full border text-[12px] font-semibold" style={{ borderColor: view === 'sfx' ? '#00DAF3' : 'var(--pj-border-strong)', color: view === 'sfx' ? '#00DAF3' : undefined }}>
              {view === 'sfx' ? 'Feed' : 'Sound FX'}
            </button>
            <button type="button" onClick={() => setView(view === 'local' ? 'feed' : 'local')} className="h-8 px-3 rounded-full border text-[12px] font-semibold" style={{ borderColor: 'var(--pj-border-strong)' }}>
              Local
            </button>
          </div>
        </div>

        {/* Subviews: Inpaint/Outpaint/Upscale Studio OR Local Models Manager */}
        {view === 'studio' ? (
          <ForgeCanvasStudio
            initialImageUrl={studioTarget?.url || selected?.output.url || refImageUrl}
            initialTitle={studioTarget?.title || selected?.run.title}
            models={catalog}
            localGpuOnline={localGpuOnline}
            onResultCreated={(out, title) => {
              const syntheticRun: MakeRun = {
                id: `studio_${Date.now()}`,
                title,
                prompt: '',
                source: 'photos',
                createdAt: Date.now(),
                plan: { summary: 'Forge Studio', steps: [] },
                outputs: [out],
                creditsSpent: 0,
              };
              setSelected({ run: syntheticRun, output: out });
            }}
            onPushOutput={(output, title) => setPushTargetAsset({ output, title })}
            onBack={() => setView('feed')}
          />
        ) : view === 'sfx' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <SfxStudioWorkspace
              hostMode="forge"
              initialPrompt={prompt || 'heavy wet bone-crunch punch in a tiled subway tunnel'}
              compact={compact}
              onCommitWav={async ({ url, name, design, receipt }) => {
                const run = recordForgeOutput({
                  title: name,
                  prompt: design.prompt || name,
                  url,
                  mime: 'audio/wav',
                  where: design.generation?.runtime === 'plajah-cloud' || design.generation?.runtime === 'byok' ? 'cloud' : 'local',
                  creditsSpent: design.generation?.creditsCharged ?? 0,
                  label: `Sound Studio (${design.category} · ${receipt.durationSec}s)`,
                });
                const out = run.outputs[0];
                if (onUseOutput && out) {
                  await onUseOutput([out], { runId: run.id, prompt: run.prompt });
                } else if (out) {
                  setPushTargetAsset({ output: out, title: name, prompt: design.prompt });
                }
                flash(`Saved "${name}" to Plajah Forge (${receipt.durationSec}s · 24-bit WAV)`);
              }}
              onClose={() => setView('feed')}
            />
          </div>
        ) : view === 'local' ? (
          <ForgeLocalModelsPanel
            gpuStatus={gpuStatus}
            installedMap={installedLocal}
            activeLoraId={activeLora?.id || null}
            onRefresh={() => void refreshEnvironment()}
            onUseLocalModel={(pkgId) => {
              const target = catalog.find((m) => m.id === `local:${pkgId}`);
              if (target) pickModel(target.id);
              setView('feed');
              flash('Selected local model — 0 credits on This PC');
            }}
            onSelectLora={(lora) => {
              setActiveLora(lora);
              flash(lora ? `Attached LoRA: ${lora.name}` : 'Detached LoRA');
            }}
            onInstalled={(pkgId) => {
              setInstalledLocal((prev) => ({ ...prev, [pkgId]: true }));
            }}
            onBack={() => setView('feed')}
          />
        ) : (
          <>
            {/* ═══════════════════ STICKY MIDJOURNEY-STYLE PROMPT COMPOSER ═══════════════════ */}
            <div className="px-4 lg:px-6 py-4 border-b" style={{ borderColor: 'var(--pj-border)', background: 'var(--pj-glass-1)' }}>
              <form
                onSubmit={(e) => void handleForgeSubmit(e)}
                className="rounded-[24px] p-2.5 border flex flex-col gap-2.5"
                style={{ background: 'var(--bg-color, rgba(0,0,0,0.35))', borderColor: 'var(--pj-border-strong)' }}
              >
                {/* Reference image chip when attached */}
                {refImageUrl && (
                  <div className="px-2 flex items-center gap-2">
                    <div className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border text-[12px]" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
                      <img src={refImageUrl} alt="" className="w-6 h-6 rounded-full object-cover" />
                      <span className="max-w-[200px] truncate font-medium">Ref: {refLabel || 'Attached image'}</span>
                      <button type="button" onClick={() => { setRefImageUrl(undefined); setRefLabel(undefined); }} aria-label="Remove reference">
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                )}

                {/* Primary Prompt Row */}
                <div className="flex items-center gap-2 px-1.5">
                  <button
                    type="button"
                    onClick={() => refInputRef.current?.click()}
                    title="Attach reference image for edit, upscale, or video motion"
                    className="w-9 h-9 rounded-full border flex items-center justify-center shrink-0 hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <Plus size={17} />
                  </button>
                  <input
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe a scene, comic panel, video shot, voiceover, or attach an image to refine…"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[15px] py-1.5"
                    style={{ color: 'var(--pj-text)' }}
                  />
                  {running ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="h-[42px] px-4 rounded-full border text-[13px] font-bold shrink-0"
                      style={{ borderColor: 'var(--pj-border-strong)' }}
                    >
                      Stop
                    </button>
                  ) : (
                    /* ONE primary purple-to-magenta CTA */
                    <button
                      type="submit"
                      className="h-[42px] px-5 rounded-full border-0 text-white text-[14px] font-bold inline-flex items-center gap-2 shrink-0 transition hover:brightness-110 active:scale-[0.98]"
                      style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
                    >
                      <Sparkles size={15} />
                      <span>Forge</span>
                      <span className="text-[12px] opacity-90 tabular-nums">
                        {selectedModel?.runtime === 'local' ? 'Free · PC' : `${estimatedCredits} cr`}
                      </span>
                    </button>
                  )}
                </div>

                {/* Second Row: Runtime Filter + Unified Hybrid Model Dropdown + Dynamic Modality Controls */}
                <div className="flex flex-wrap items-center gap-2 px-1.5 pt-2 border-t" style={{ borderColor: 'var(--pj-border)' }}>
                  {/* Local / Cloud runtime toggle */}
                  <div className="inline-flex p-0.5 rounded-full border text-[11px] font-bold" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
                    {(
                      [
                        ['all', 'All'],
                        ['local', '⚡ This PC'],
                        ['cloud', '☁ Cloud'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRuntimeFilter(id)}
                        className="h-7 px-2.5 rounded-full transition"
                        style={{
                          background: runtimeFilter === id ? (id === 'local' ? 'rgba(6,214,160,0.22)' : 'rgba(255,140,0,0.22)') : 'transparent',
                          color: runtimeFilter === id ? 'var(--pj-text)' : 'var(--pj-text-muted)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Model picker trigger */}
                  <button
                    type="button"
                    onClick={() => setModelMenuOpen(true)}
                    aria-haspopup="dialog"
                    className="h-[34px] px-3.5 rounded-full border text-[12px] font-bold inline-flex items-center gap-2"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ background: selectedModel?.accent || '#FF8C00' }} />
                    <span className="max-w-[200px] truncate">
                      {selectedModel ? `${selectedModel.name} · ${selectedModel.runtime === 'local' ? 'This PC' : 'Cloud'}` : 'Select Model'}
                    </span>
                    <ChevronDown size={13} className="opacity-70" />
                  </button>

                  {/* Modality-specific pills */}
                  {selectedModel?.modality === 'image' && (
                    <>
                      {(['1:1', '4:5', '16:9', '9:16'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setAspect(r)}
                          className="h-8 px-2.5 rounded-full border text-[12px] font-semibold"
                          style={{
                            background: aspect === r ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                            borderColor: aspect === r ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                          }}
                        >
                          {r}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setCount((c) => (c === 1 ? 2 : c === 2 ? 4 : 1))}
                        className="h-8 px-2.5 rounded-full border text-[12px] font-semibold"
                        style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                      >
                        {count} {count === 1 ? 'image' : 'variations'}
                      </button>
                      {selectedModel.runtime === 'local' && selectedModel.supportsLora && (
                        <button
                          type="button"
                          onClick={() => setView('local')}
                          className="h-8 px-3 rounded-full border text-[12px] font-semibold"
                          style={{
                            background: activeLora ? 'rgba(6,214,160,0.16)' : 'var(--pj-glass-2)',
                            borderColor: activeLora ? 'rgba(6,214,160,0.5)' : 'var(--pj-border)',
                          }}
                        >
                          {activeLora ? `LoRA: ${activeLora.name.slice(0, 20)}` : '+ Attach LoRA'}
                        </button>
                      )}
                    </>
                  )}

                  {selectedModel?.modality === 'video' && (
                    <>
                      {(selectedModel.durations || [4, 6]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSeconds(d)}
                          className="h-8 px-2.5 rounded-full border text-[12px] font-semibold"
                          style={{
                            background: seconds === d ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                            borderColor: seconds === d ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                          }}
                        >
                          {d}s
                        </button>
                      ))}
                      {(selectedModel.resolutions || []).map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => setResolution(res)}
                          className="h-8 px-2.5 rounded-full border text-[12px] font-semibold"
                          style={{
                            background: resolution === res ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                            borderColor: resolution === res ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                          }}
                        >
                          {res}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </form>

              {/* Progress / Error bar */}
              {progress && (
                <div className="mt-2.5 px-3 py-2 rounded-2xl border flex items-center gap-3 text-[12px]" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
                  <Loader2 size={14} className="animate-spin shrink-0" style={{ color: '#FF8C00' }} />
                  <span className="font-medium flex-1 truncate">{progress.label}</span>
                  <span className="font-bold tabular-nums">{progress.percent}%</span>
                </div>
              )}
              {runError && (
                <div className="mt-2.5 px-3.5 py-2 rounded-2xl border text-[12px] font-semibold text-red-400 flex items-center justify-between gap-2" style={{ background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)' }}>
                  <span>{runError}</span>
                  <button type="button" onClick={() => setRunError(null)}><X size={14} /></button>
                </div>
              )}
            </div>

            {/* ═══════════════════ 3D PARTS SHELF OR CREATION FEED + INSPECTOR ═══════════════════ */}
            {modality === '3d' && partsSource ? (
              <div className="flex-1 min-h-0">
                <PartsShelf source={partsSource} reloadKey={unifiedRuns.length} />
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex">
                {/* Main Creation Feed */}
                <div className="flex-1 min-w-0 p-4 lg:p-6 overflow-y-auto custom-scrollbar flex flex-col gap-5">
                  {filteredRuns.length === 0 ? (
                    <div className="m-auto max-w-md py-20 text-center flex flex-col items-center gap-3">
                      <div className="w-14 h-14 rounded-2xl flex items-center justify-center" style={{ background: 'var(--pj-grad-brand)' }}>
                        <Sparkles size={24} className="text-white" />
                      </div>
                      <h3 className="m-0 text-[20px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                        Forge images, video, voice &amp; edits in one studio
                      </h3>
                      <p className="m-0 text-[13px] leading-relaxed" style={{ color: 'var(--pj-text-muted)' }}>
                        Run local models free on your PC GPU or switch to Plajah Cloud engines with your Plajah+ credits. Every creation from Photos, Lorea, Tutto, Fabula, and Chora lands here.
                      </p>
                    </div>
                  ) : (
                    filteredRuns.map((run) => {
                      const isLocal = run.outputs.every((o) => o.where === 'local');
                      return (
                        <article
                          key={run.id}
                          className="rounded-[24px] p-4 border flex flex-col gap-3"
                          style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="m-0 text-[15px] font-bold truncate" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                                  {run.title}
                                </h3>
                                <span
                                  className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                                  style={
                                    isLocal
                                      ? { background: 'rgba(6,214,160,0.15)', color: '#06D6A0' }
                                      : { background: 'rgba(255,140,0,0.16)', color: 'var(--pj-accent-ink, #FF8C00)' }
                                  }
                                >
                                  {isLocal ? '⚡ Free · This PC' : `☁ ${run.creditsSpent || 0} cr`}
                                </span>
                              </div>
                              <div className="text-[12px] mt-0.5" style={{ color: 'var(--pj-text-muted)' }}>
                                {run.plan.summary} · {ago(run.createdAt)}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label="Star creation"
                                onClick={() => engine.history.put({ ...run, starred: !run.starred })}
                                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
                                style={{ color: run.starred ? '#FF8C00' : 'var(--pj-text-muted)' }}
                              >
                                <Star size={15} fill={run.starred ? '#FF8C00' : 'none'} />
                              </button>
                              {run.outputs[0]?.mime.startsWith('image/') && (
                                <button
                                  type="button"
                                  onClick={() => openInStudio(run.outputs[0].url, run.title)}
                                  className="h-8 px-3 rounded-full border text-[12px] font-semibold"
                                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                                >
                                  Inpaint / Upscale
                                </button>
                              )}
                              {run.outputs[0] && (
                                <button
                                  type="button"
                                  onClick={() => setPushTargetAsset({ output: run.outputs[0], title: run.title, prompt: run.prompt })}
                                  className="h-8 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1"
                                  style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                                >
                                  <Share2 size={12} /> Push to…
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Outputs Grid */}
                          <div className={`grid gap-2.5 ${run.outputs.length === 1 ? 'grid-cols-1 max-w-md' : run.outputs.length === 2 ? 'grid-cols-2 max-w-2xl' : 'grid-cols-2 lg:grid-cols-4'}`}>
                            {run.outputs.map((out, idx) => {
                              const isSelected = selected?.output.url === out.url;
                              return (
                                <div
                                  key={`${run.id}_${idx}`}
                                  onClick={() => setSelected({ run, output: out })}
                                  className="group relative rounded-2xl overflow-hidden cursor-pointer border bg-black/30 transition"
                                  style={{
                                    borderColor: isSelected ? '#FF8C00' : 'var(--pj-border)',
                                    boxShadow: isSelected ? '0 0 0 2px rgba(255,140,0,0.35)' : undefined,
                                  }}
                                >
                                  {out.mime.startsWith('video/') ? (
                                    <video src={out.url} controls playsInline className="w-full aspect-video object-cover" />
                                  ) : out.mime.startsWith('audio/') ? (
                                    <div className="p-4 flex flex-col gap-2">
                                      <div className="text-[12px] font-semibold flex items-center gap-2"><Music size={14} /> Forged Audio</div>
                                      <audio src={out.url} controls className="w-full h-9" />
                                    </div>
                                  ) : (
                                    <img src={out.url} alt={run.title} loading="lazy" className="w-full aspect-square object-cover" />
                                  )}

                                  {onUseOutput && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void onUseOutput([out], { runId: run.id, prompt: run.prompt });
                                      }}
                                      className="absolute right-2 bottom-2 h-8 px-3 rounded-full text-white text-[11px] font-bold shadow-lg"
                                      style={{ background: 'var(--pj-grad-brand)' }}
                                    >
                                      {useLabel || 'Use in Room'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {/* Desktop Right Inspector & Push Anywhere Panel */}
                {!compact && selected && (
                  <aside
                    className="hidden xl:flex w-[320px] shrink-0 flex-col gap-4 p-5 border-l overflow-y-auto custom-scrollbar"
                    style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                      Selected Creation
                    </div>

                    <div className="rounded-2xl overflow-hidden border bg-black/30" style={{ borderColor: 'var(--pj-border)' }}>
                      {selected.output.mime.startsWith('video/') ? (
                        <video src={selected.output.url} controls playsInline className="w-full aspect-video object-cover" />
                      ) : selected.output.mime.startsWith('audio/') ? (
                        <div className="p-4"><audio src={selected.output.url} controls className="w-full" /></div>
                      ) : (
                        <img src={selected.output.url} alt={selected.run.title} className="w-full aspect-[4/3] object-cover" />
                      )}
                    </div>

                    <div>
                      <h3 className="m-0 text-[16px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                        {selected.run.title}
                      </h3>
                      {selected.run.prompt && (
                        <p className="m-0 mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--pj-text-muted)' }}>
                          {selected.run.prompt}
                        </p>
                      )}
                    </div>

                    {/* Midjourney-style Refine Actions */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {selected.output.mime.startsWith('image/') && (
                        <>
                          <button
                            type="button"
                            onClick={() => openInStudio(selected.output.url, selected.run.title)}
                            className="h-9 px-3 rounded-full border text-[12px] font-semibold"
                            style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                          >
                            Inpaint / Mask
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const up = resolveDefaultForgeModel(catalog, localGpuOnline, 'upscale');
                              if (up) void handleForgeSubmit(undefined, { model: up, prompt: selected.run.prompt, sourceImageUrl: selected.output.url, title: `Upscale · ${selected.run.title}`, parentRunId: selected.run.id });
                            }}
                            className="h-9 px-3 rounded-full border text-[12px] font-semibold"
                            style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                          >
                            Upscale 4×
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRefImageUrl(selected.output.url);
                              setRefLabel(selected.run.title);
                              flash('Attached as reference in prompt bar');
                            }}
                            className="h-9 px-3 rounded-full border text-[12px] font-semibold"
                            style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                          >
                            Use as Ref
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const vid = resolveDefaultForgeModel(catalog, localGpuOnline, 'video');
                              if (vid) void handleForgeSubmit(undefined, { model: vid, prompt: selected.run.prompt || 'Subtle cinematic camera push', sourceImageUrl: selected.output.url, title: `Animate · ${selected.run.title}`, parentRunId: selected.run.id });
                            }}
                            className="h-9 px-3 rounded-full border text-[12px] font-semibold"
                            style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                          >
                            Animate Clip
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownloadOutput(selected.output, selected.run.title)}
                        className="h-9 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                        style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                      >
                        <Download size={13} /> Download
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(selected.run.prompt || selected.output.url);
                          flash('Copied prompt');
                        }}
                        className="h-9 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                        style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                      >
                        <Copy size={13} /> Copy Prompt
                      </button>
                    </div>

                    {/* Push Anywhere Grid */}
                    <div className="pt-3 border-t flex flex-col gap-2" style={{ borderColor: 'var(--pj-border)' }}>
                      <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                        Push Anywhere on Plajah
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {FORGE_PUSH_TARGETS.map((dest) => {
                          const kind = selected.output.mime.startsWith('video/') ? 'video' : selected.output.mime.startsWith('audio/') ? 'audio' : 'image';
                          if (!dest.supports.includes(kind)) return null;
                          return (
                            <button
                              key={dest.id}
                              type="button"
                              onClick={() => void handlePush(dest.id, selected.output, selected.run.title, selected.run.prompt)}
                              className="p-2.5 rounded-2xl border text-left transition hover:brightness-110"
                              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                            >
                              <div className="text-[12px] font-bold truncate">{dest.label}</div>
                              <div className="text-[10px] truncate" style={{ color: 'var(--pj-text-muted)' }}>{dest.blurb}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </aside>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ═══════════════════ PUSH ANYWHERE MODAL ═══════════════════ */}
      {pushTargetAsset && (
        <div className="fixed inset-0 z-[240] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPushTargetAsset(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #14101B)', borderColor: 'var(--pj-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                  Cross-Platform Handoff
                </div>
                <h3 className="m-0 text-[18px] font-bold truncate" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                  Push “{pushTargetAsset.title}”
                </h3>
              </div>
              <button type="button" onClick={() => setPushTargetAsset(null)}><X size={18} /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {FORGE_PUSH_TARGETS.map((dest) => {
                const kind = pushTargetAsset.output.mime.startsWith('video/') ? 'video' : pushTargetAsset.output.mime.startsWith('audio/') ? 'audio' : 'image';
                if (!dest.supports.includes(kind)) return null;
                return (
                  <button
                    key={dest.id}
                    type="button"
                    onClick={() => void handlePush(dest.id, pushTargetAsset.output, pushTargetAsset.title, pushTargetAsset.prompt)}
                    className="p-3 rounded-2xl border text-left hover:bg-black/10 dark:hover:bg-white/10 transition"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <div className="text-[13px] font-bold">{dest.label}</div>
                    <div className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>{dest.blurb}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ CREDIT PACKS TOP-UP MODAL ═══════════════════ */}
      {showPacksModal && (
        <div className="fixed inset-0 z-[240] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowPacksModal(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
            style={{ background: 'var(--bg-color, #14101B)', borderColor: 'var(--pj-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
                  Plajah Cloud Credits
                </div>
                <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                  Add Cloud Credit Packs
                </h3>
              </div>
              <button type="button" onClick={() => setShowPacksModal(false)}><X size={18} /></button>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
              Local PC GPU models are always free and unlimited. Credit packs top up Plajah Cloud models on any device.
            </p>
            {packs.length === 0 ? (
              <div className="py-6 text-center text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
                Sign in with an active account to view available credit packs.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {packs.map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    onClick={async () => {
                      const res = await genCloud.checkout(pk.id);
                      if (!failed(res) && res.url) window.open(res.url, '_blank', 'noopener');
                      else if (failed(res)) flash(res.error);
                    }}
                    className="p-3.5 rounded-2xl border flex items-center justify-between text-left hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
                  >
                    <div>
                      <div className="text-[14px] font-bold">{pk.name}</div>
                      <div className="text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
                        {pk.credits.toLocaleString()} credits {pk.bonusPct > 0 ? `(+${pk.bonusPct}% bonus)` : ''}
                      </div>
                    </div>
                    <span className="px-3.5 py-1.5 rounded-full text-white text-[13px] font-bold" style={{ background: 'var(--pj-grad-brand)' }}>
                      ${(pk.priceCents / 100).toFixed(0)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {modelMenuOpen && (
        <ForgeModelPicker
          models={catalog}
          selectedId={selectedModel?.id}
          localGpuOnline={localGpuOnline}
          initialModality={selectedModel?.modality}
          initialRuntime={runtimeFilter}
          balanceLine={balanceLine}
          onSelect={(m) => { pickModel(m.id); setModelMenuOpen(false); setRunError(null); }}
          onManageLocal={() => { setModelMenuOpen(false); setView('local'); }}
          onClose={() => setModelMenuOpen(false)}
        />
      )}

      {showGiftModal && balance && (
        <GiftCreditsModal
          giftable={balance.giftable ?? 0}
          team={balance.team}
          onSent={() => void refreshBalance()}
          onBuy={() => { setShowGiftModal(false); void openCreditPacks(); }}
          onClose={() => setShowGiftModal(false)}
        />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed left-1/2 bottom-6 -translate-x-1/2 z-[260] px-4 py-2.5 rounded-full bg-[#14101B]/95 border border-white/15 text-white text-[13px] font-semibold shadow-2xl flex items-center gap-2">
          <Check size={14} style={{ color: '#06D6A0' }} /> {toast}
        </div>
      )}
    </div>
  );
};

export default PlajahForgeWorkspace;
