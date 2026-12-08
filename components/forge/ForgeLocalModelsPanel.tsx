/**
 * ForgeLocalModelsPanel — On-device Plajah Local AI Models & LoRAs manager inside Plajah Forge.
 * Reads real status from localEngineDiscovery + localModelInstaller + plajahLoraRegistry.
 */
import React, { useState } from 'react';
import { Check, Cpu, Download, HardDrive, Loader2, RefreshCw, Sparkles, Zap } from 'lucide-react';
import {
  RECOMMENDED_MODELS,
  installModel,
  type ModelDownloadProgress,
  type ModelPackage,
} from '../../services/localAi/localModelInstaller';
import { CURATED_FLUX_LORAS, type PlajahLora } from '../../services/localAi/plajahLoraRegistry';
import type { LocalEngineStatus } from '../../services/localAi/localEngineDiscovery';

interface ForgeLocalModelsPanelProps {
  gpuStatus: LocalEngineStatus | null;
  installedMap: Record<string, boolean>;
  activeLoraId: string | null;
  onRefresh: () => void;
  onUseLocalModel: (pkgId: string) => void;
  onSelectLora: (lora: PlajahLora | null) => void;
  onInstalled: (pkgId: string) => void;
  onBack: () => void;
}

const CATEGORY_LABEL: Record<ModelPackage['category'], string> = {
  realtime_diffusion: 'Real-Time Image',
  cinema_stills: 'Image Studio',
  vector_2d: 'Comics & 2D',
  relight: 'Relighting',
  detail_upscale: '4K Upscale',
  cinema_video: 'Video Motion',
  character_bible: 'Character Lock',
  voice_dialogue: 'Voice & TTS',
  ai_intelligence: 'Reasoning',
  prompt_enhancement: 'Prompt Enhancer',
};

const ForgeLocalModelsPanel: React.FC<ForgeLocalModelsPanelProps> = ({
  gpuStatus,
  installedMap,
  activeLoraId,
  onRefresh,
  onUseLocalModel,
  onSelectLora,
  onInstalled,
  onBack,
}) => {
  const [progress, setProgress] = useState<Record<string, ModelDownloadProgress>>({});
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'image' | 'video' | 'audio' | 'enhance'>('all');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const visiblePackages = RECOMMENDED_MODELS.filter((pkg) => {
    if (pkg.category === 'ai_intelligence' || pkg.category === 'prompt_enhancement') return false;
    if (categoryFilter === 'image') return ['realtime_diffusion', 'cinema_stills', 'vector_2d', 'character_bible'].includes(pkg.category);
    if (categoryFilter === 'video') return pkg.category === 'cinema_video';
    if (categoryFilter === 'audio') return pkg.category === 'voice_dialogue';
    if (categoryFilter === 'enhance') return pkg.category === 'detail_upscale' || pkg.category === 'relight';
    return true;
  });

  const handleInstall = async (pkg: ModelPackage) => {
    setStatusMsg(null);
    const res = await installModel(pkg, (p) => {
      setProgress((prev) => ({ ...prev, [pkg.id]: p }));
    });
    if (res.ok) {
      onInstalled(pkg.id);
      setStatusMsg(res.message);
    }
  };

  const online = !!gpuStatus?.online;
  const gpuName = gpuStatus?.device?.name || (online ? 'Plajah Native GPU' : 'Local GPU Engine Offline');
  const vramGb = gpuStatus?.device?.vramTotalMb ? `${(gpuStatus.device.vramTotalMb / 1024).toFixed(1)} GB VRAM` : null;

  return (
    <div className="p-4 lg:p-7 max-w-6xl mx-auto w-full flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
            Plajah Local Runtime · Free &amp; Unlimited
          </div>
          <h2 className="m-0 mt-1 text-[24px] lg:text-[28px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
            Local Models &amp; LoRAs on This PC
          </h2>
          <p className="m-0 mt-1 text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
            Runs directly on your GPU via Plajah Native Sidecar / DirectML / TensorRT with zero cloud credit cost and automatic JPEG XL masters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="px-4 py-2 rounded-2xl border text-[12px] flex items-center gap-2.5"
            style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: online ? '#06D6A0' : '#F59E0B' }} />
            <div>
              <div className="font-bold flex items-center gap-1.5">
                <Cpu size={13} /> {gpuName}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>
                {online
                  ? `${vramGb ? `${vramGb} · ` : ''}${gpuStatus?.backend === 'plajah_native' ? 'DirectML / TensorRT ready' : 'WebGPU active'}`
                  : 'Open Plajah Desktop (port 51122) to run weights locally'}
              </div>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Re-scan local GPU and models"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
            >
              <RefreshCw size={14} />
            </button>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-5 rounded-full text-white text-[13px] font-bold"
            style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
          >
            Back to Forge
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className="px-4 py-2.5 rounded-2xl border text-[13px] font-medium flex items-center gap-2"
          style={{ background: 'rgba(6,214,160,0.12)', borderColor: 'rgba(6,214,160,0.32)' }}
        >
          <Check size={15} style={{ color: '#06D6A0' }} /> {statusMsg}
        </div>
      )}

      {/* Filter pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {(
          [
            ['all', 'All Local Models'],
            ['image', 'Images & Comics'],
            ['enhance', '4K Upscale & Relight'],
            ['video', 'Video Motion'],
            ['audio', 'Voice & TTS'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setCategoryFilter(id)}
            className="h-9 px-4 rounded-full text-[13px] font-semibold border transition"
            style={{
              background: categoryFilter === id ? 'rgba(6,214,160,0.18)' : 'var(--pj-glass-1)',
              borderColor: categoryFilter === id ? 'rgba(6,214,160,0.55)' : 'var(--pj-border)',
              color: 'var(--pj-text)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Model Packages Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {visiblePackages.map((pkg) => {
          const isInstalled = !!installedMap[pkg.id];
          const dl = progress[pkg.id];
          const busy = dl?.status === 'downloading' || dl?.status === 'verifying';
          return (
            <div
              key={pkg.id}
              className="p-4 rounded-2xl border flex flex-col gap-2.5"
              style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--pj-text-muted)' }}>
                    <span>{CATEGORY_LABEL[pkg.category]}</span>
                    <span>·</span>
                    <span>{pkg.vramRequiredGb} GB VRAM</span>
                    <span>·</span>
                    <span>{pkg.sizeGb} GB</span>
                  </div>
                  <h3 className="m-0 mt-1 text-[16px] font-bold leading-snug" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                    {pkg.name}
                  </h3>
                </div>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0"
                  style={
                    isInstalled
                      ? { background: 'rgba(6,214,160,0.16)', color: '#06D6A0' }
                      : { background: 'var(--pj-glass-2)', color: 'var(--pj-text-muted)' }
                  }
                >
                  {isInstalled ? 'Installed' : 'Available'}
                </span>
              </div>

              <p className="m-0 text-[12px] leading-relaxed flex-1" style={{ color: 'var(--pj-text-muted)' }}>
                {pkg.description}
              </p>

              <div className="flex items-center gap-2 pt-1">
                {isInstalled ? (
                  <button
                    type="button"
                    onClick={() => onUseLocalModel(pkg.id)}
                    className="flex-1 h-9 px-3 rounded-full text-[12px] font-bold border inline-flex items-center justify-center gap-1.5 transition"
                    style={{ background: 'rgba(6,214,160,0.16)', borderColor: 'rgba(6,214,160,0.45)', color: 'var(--pj-text)' }}
                  >
                    <Zap size={13} style={{ color: '#06D6A0' }} /> Use in Forge (Free)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleInstall(pkg)}
                    className="flex-1 h-9 px-3 rounded-full text-[12px] font-bold border inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition"
                    style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                    {busy ? `Downloading ${dl.percent}%…` : `Download (${pkg.sizeGb} GB)`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Curated Permissive LoRAs */}
      <section className="pt-4 border-t flex flex-col gap-3" style={{ borderColor: 'var(--pj-border)' }}>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
              Open-Weight Style &amp; Character LoRAs
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
              Attach a permissive Apache-2.0 / MIT LoRA to local FLUX &amp; SDXL runs (0 credits).
            </p>
          </div>
          {activeLoraId && (
            <button
              type="button"
              onClick={() => onSelectLora(null)}
              className="h-8 px-3 rounded-full border text-[12px] font-semibold"
              style={{ borderColor: 'var(--pj-border-strong)' }}
            >
              Detach LoRA
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {CURATED_FLUX_LORAS.slice(0, 9).map((lora) => {
            const active = activeLoraId === lora.id;
            return (
              <div
                key={lora.id}
                className="p-3.5 rounded-2xl border flex flex-col gap-2"
                style={{
                  background: active ? 'rgba(255,140,0,0.12)' : 'var(--pj-glass-1)',
                  borderColor: active ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                  <span style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>{lora.license} · {lora.baseModel}</span>
                  <span style={{ color: 'var(--pj-text-muted)' }}>{lora.vramOverheadMb} MB</span>
                </div>
                <div className="text-[14px] font-bold leading-snug" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
                  {lora.name}
                </div>
                <p className="m-0 text-[12px] leading-snug flex-1" style={{ color: 'var(--pj-text-muted)' }}>
                  {lora.description}
                </p>
                <button
                  type="button"
                  onClick={() => onSelectLora(active ? null : lora)}
                  className="h-8 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{
                    background: active ? 'rgba(255,140,0,0.2)' : 'var(--pj-glass-2)',
                    borderColor: active ? 'rgba(255,140,0,0.6)' : 'var(--pj-border-strong)',
                  }}
                >
                  <Sparkles size={12} /> {active ? 'Attached to Forge' : 'Attach to Local Runs'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>
        <HardDrive size={14} /> Local weights store natively in <code>D:\Plajah Models\</code> (or <code>%LocalAppData%\Plajah\Models\</code>).
      </div>
    </div>
  );
};

export default ForgeLocalModelsPanel;
