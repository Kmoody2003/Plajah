/**
 * services/forge/forgeCatalog.ts — Unified hybrid catalog for Plajah Forge.
 * Combines:
 *   1. On-Device Plajah Local AI models (FREE · 0 credits, DirectML / TensorRT / GPU Sidecar)
 *   2. Plajah Cloud models (/api/gen-cloud, powered by fal.ai & partner lanes against Plajah+ credits)
 * Pure module — safe for browser, Node, and unit tests.
 */
import { ENGINES } from '../genCloud/catalog';
import type { EngineView } from '../genCloud/client';
import type { Resolution } from '../genCloud/types';
import { RECOMMENDED_MODELS, type ModelPackage } from '../localAi/localModelInstaller';
import { CURATED_FLUX_LORAS, type PlajahLora } from '../localAi/plajahLoraRegistry';

export type ForgeRuntime = 'local' | 'cloud';
export type ForgeModality = 'image' | 'upscale' | 'video' | 'audio' | '3d';

export interface ForgeModel {
  id: string;
  /** Model ID passed to either local runner (ModelPackage.id) or genCloud (EngineId). */
  backendId: string;
  name: string;
  modality: ForgeModality;
  runtime: ForgeRuntime;
  blurb: string;
  /** 0 for local models; per-unit credits for cloud models. */
  creditsPerUnit: number;
  unitLabel: 'img' | 'sec' | 'min' | 'mesh' | 'clip';
  /** Cloud lane or undefined for local. */
  lane?: 'standard' | 'premium';
  /** Allowed on the current account (populated from /api/gen-cloud/engines; local is always allowed). */
  allowed: boolean;
  upgradeTo?: string;
  /** Why a cloud model is locked (server's word). */
  reason?: 'restricted_account' | 'adult_only' | 'lane_locked';
  /** Local metadata */
  vramGb?: number;
  sizeGb?: number;
  installed?: boolean;
  supportsLora?: boolean;
  /** Cloud video options */
  durations?: number[];
  resolutions?: Resolution[];
  audio?: boolean;
  needsSourceImage?: boolean;
  accent: string;
}

const LOCAL_MODALITY: Partial<Record<ModelPackage['category'], { modality: ForgeModality; needsSource?: boolean; supportsLora?: boolean }>> = {
  realtime_diffusion: { modality: 'image', supportsLora: true },
  cinema_stills: { modality: 'image', supportsLora: true },
  vector_2d: { modality: 'image', supportsLora: true },
  relight: { modality: 'image', needsSource: true },
  detail_upscale: { modality: 'upscale', needsSource: true },
  cinema_video: { modality: 'video', needsSource: true },
  voice_dialogue: { modality: 'audio' },
  sfx_generation: { modality: 'audio' },
};

const CLOUD_ACCENTS: Record<string, string> = {
  'spark-image': '#06D6A0',
  'pro-image': '#FF8C00',
  'ultra-image': '#D40055',
  'edit-image': '#00DAF3',
  'creative-upscale': '#D0BCFF',
  'crisp-upscale': '#00DAF3',
  'motion-lite': '#FF8C00',
  'motion': '#FF8C00',
  'motion-pro': '#D40055',
  'motion-multi': '#D40055',
  'cinema': '#6B0099',
  'cinema-4k': '#6B0099',
  'voice': '#06D6A0',
  'voice-studio': '#D40055',
  'sfx': '#00DAF3',
  'sfx-cinema': '#B84DFF',
};

/** Build the unified hybrid model list combining installed/available local models + live cloud engines. */
export function buildForgeCatalog(opts: {
  installedLocalIds?: Record<string, boolean>;
  cloudEngines?: EngineView[];
} = {}): ForgeModel[] {
  const installedMap = opts.installedLocalIds ?? {};
  const list: ForgeModel[] = [];

  // 1. Local Plajah AI models (Free & unlimited on every tier)
  for (const pkg of RECOMMENDED_MODELS) {
    if (pkg.id === 'wan_causvid_lora') continue; // Accelerator LoRA, not a standalone generation model
    const mapped = LOCAL_MODALITY[pkg.category];
    if (!mapped) continue;
    list.push({
      id: `local:${pkg.id}`,
      backendId: pkg.id,
      name: pkg.name.replace(/\s*\([^)]*\)$/, ''),
      modality: mapped.modality,
      runtime: 'local',
      blurb: pkg.recommendedRole || pkg.description,
      creditsPerUnit: 0,
      unitLabel: mapped.modality === 'video' ? 'sec' : pkg.category === 'sfx_generation' ? 'clip' : mapped.modality === 'audio' ? 'min' : 'img',
      allowed: true,
      vramGb: pkg.vramRequiredGb,
      sizeGb: pkg.sizeGb,
      installed: !!installedMap[pkg.id],
      supportsLora: !!mapped.supportsLora,
      needsSourceImage: !!mapped.needsSource,
      durations: mapped.modality === 'video' ? [3, 5] : undefined,
      accent: '#06D6A0',
    });
  }

  // 2. Plajah Cloud models (live server view when available, static fallback catalog otherwise)
  const cloudSource: Array<{
    id: string; name: string; kind: string; lane: 'standard' | 'premium'; blurb: string;
    credits: Partial<Record<Resolution | 'default', number>>;
    durations?: number[]; resolutions?: Resolution[]; audio?: boolean;
    allowed: boolean; upgradeTo?: string; reason?: ForgeModel['reason'];
  }> = opts.cloudEngines?.length
    ? opts.cloudEngines
    : ENGINES.map((e) => ({
        id: e.id,
        name: e.name,
        kind: e.kind,
        lane: e.lane,
        blurb: e.blurb,
        credits: e.credits,
        durations: e.durations,
        resolutions: e.resolutions,
        audio: e.audio,
        allowed: true,
      }));

  for (const e of cloudSource) {
    const isUpscale = e.id === 'creative-upscale' || e.id === 'crisp-upscale';
    const modality: ForgeModality = isUpscale
      ? 'upscale'
      : e.kind === 'video'
      ? 'video'
      : e.kind === 'voice' || e.kind === 'sfx'
      ? 'audio'
      : 'image';
    const defaultRes = e.resolutions?.[0];
    const credits = (defaultRes ? e.credits[defaultRes] : undefined) ?? e.credits.default ?? Object.values(e.credits)[0] ?? 10;
    list.push({
      id: `cloud:${e.id}`,
      backendId: e.id,
      name: e.name,
      modality,
      runtime: 'cloud',
      blurb: e.blurb,
      creditsPerUnit: credits,
      unitLabel: modality === 'video' ? 'sec' : e.kind === 'sfx' ? 'clip' : modality === 'audio' ? 'min' : 'img',
      lane: e.lane,
      allowed: e.allowed,
      upgradeTo: e.upgradeTo,
      reason: e.reason,
      durations: e.durations,
      resolutions: e.resolutions,
      audio: e.audio,
      needsSourceImage: isUpscale || e.id === 'edit-image',
      accent: CLOUD_ACCENTS[e.id] || '#FF8C00',
    });
  }

  return list;
}

/** Can this account run the model right now, and if not, what's in the way? */
export type ForgeAvailability = 'ready' | 'locked' | 'download' | 'offline';

export function forgeAvailability(m: ForgeModel, localGpuOnline: boolean): ForgeAvailability {
  if (m.runtime === 'cloud') return m.allowed ? 'ready' : 'locked';
  if (!m.installed) return 'download';
  return localGpuOnline ? 'ready' : 'offline';
}

export function filterForgeModels(
  models: ForgeModel[],
  opts: { runtime?: 'all' | ForgeRuntime; modality?: 'all' | ForgeModality } = {},
): ForgeModel[] {
  return models.filter((m) => {
    if (opts.runtime && opts.runtime !== 'all' && m.runtime !== opts.runtime) return false;
    if (opts.modality && opts.modality !== 'all' && m.modality !== opts.modality) return false;
    return true;
  });
}

/** Pick the smartest default model: installed local GPU model when PC GPU is online, else Pro Image cloud. */
export function resolveDefaultForgeModel(models: ForgeModel[], localGpuOnline: boolean, modality: ForgeModality = 'image'): ForgeModel | undefined {
  const byMod = models.filter((m) => m.modality === modality);
  if (localGpuOnline) {
    const preferredLocalIds = ['local:flux3_klein', 'local:flux2_klein_4b', 'local:sdxl_turbo', 'local:supir_detail', 'local:wan_video_1_3b', 'local:kokoro_82m'];
    for (const id of preferredLocalIds) {
      const hit = byMod.find((m) => m.id === id && m.installed);
      if (hit) return hit;
    }
    const anyInstalledLocal = byMod.find((m) => m.runtime === 'local' && m.installed);
    if (anyInstalledLocal) return anyInstalledLocal;
  }
  const preferredCloud = byMod.find((m) => m.runtime === 'cloud' && m.allowed && (m.backendId === 'pro-image' || m.backendId === 'creative-upscale' || m.backendId === 'motion' || m.backendId === 'voice'));
  return preferredCloud || byMod.find((m) => m.runtime === 'cloud' && m.allowed) || byMod[0] || models[0];
}

/** Estimate total credits for a run before submitting (always 0 for local models). */
export function estimateForgeCredits(
  model: ForgeModel,
  params: { count?: number; seconds?: number; resolution?: Resolution; textLength?: number } = {},
): number {
  if (model.runtime === 'local') return 0;
  if (model.modality === 'video') {
    const sec = params.seconds ?? model.durations?.[0] ?? 4;
    const engine = ENGINES.find((e) => e.id === model.backendId);
    const rate = (params.resolution && engine?.credits[params.resolution]) || model.creditsPerUnit;
    return Math.round(rate * sec);
  }
  if (model.modality === 'audio') {
    if (model.unitLabel === 'clip') {
      const count = Math.max(1, Math.min(4, params.count ?? 1));
      return model.creditsPerUnit * count;
    }
    const mins = Math.max(1, Math.ceil((params.textLength ?? 300) / 900));
    return model.creditsPerUnit * mins;
  }
  const count = Math.max(1, Math.min(4, params.count ?? 1));
  return model.creditsPerUnit * count;
}

export function getCuratedLoras(): PlajahLora[] {
  return CURATED_FLUX_LORAS;
}
