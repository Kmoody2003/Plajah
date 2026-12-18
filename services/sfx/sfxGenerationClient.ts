/**
 * services/sfx/sfxGenerationClient.ts — Browser client for `/api/sfx/*` (engines, BYOK connectors,
 * local GPU SFX generation, and explicit-consent Cloud SFX generation).
 */

import type { GenerationProvenance, RightsManifest } from './types';

export interface SfxEnginesStatus {
  engines: {
    procedural: { ready: boolean; credits: number; label: string };
    keraClone: { ready: boolean; credits: number; label: string };
    localGpu: {
      ready: boolean;
      credits: number;
      endpoint: string;
      models: string[];
      supportedModels: string[];
    };
    plajahCloud: {
      ready: boolean;
      requiresConsent: boolean;
      engines: Array<{ id: string; name: string; credits: number }>;
    };
  };
  connectors: {
    elevenlabs: { provider: string; hint: string; linkedAt: number } | null;
    freesound: { provider: string; hint: string; linkedAt: number } | null;
  };
}

export async function fetchSfxEnginesStatus(): Promise<SfxEnginesStatus | null> {
  try {
    const res = await fetch('/api/sfx/engines');
    if (!res.ok) return null;
    return (await res.json()) as SfxEnginesStatus;
  } catch {
    return null;
  }
}

export async function linkSfxConnectorKey(
  provider: 'elevenlabs' | 'freesound',
  apiKey: string,
): Promise<{ ok: boolean; hint?: string; error?: string }> {
  const res = await fetch(`/api/sfx/connectors/${provider}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data?.error || `Failed (${res.status})` };
  return { ok: true, hint: data.hint };
}

export async function revokeSfxConnectorKey(
  provider: 'elevenlabs' | 'freesound',
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/sfx/connectors/${provider}`, { method: 'DELETE' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data?.error || `Failed (${res.status})` };
  return { ok: true };
}

export interface NeuralSfxResult {
  ok: boolean;
  blob?: Blob;
  url?: string;
  mime?: string;
  durationSec?: number;
  rights?: RightsManifest;
  generation?: GenerationProvenance;
  error?: string;
  code?: string;
}

export async function generateNeuralSfx(opts: {
  prompt: string;
  runtime: 'local-gpu' | 'byok-elevenlabs' | 'plajah-cloud';
  durationSec: number;
  modelId?: string;
  promptInfluence?: number;
  cloudConsent?: boolean;
  sourceAudioBase64?: string;
}): Promise<NeuralSfxResult> {
  const res = await fetch('/api/sfx/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.audioBase64) {
    return {
      ok: false,
      error: data?.error || `Generation failed (${res.status})`,
      code: data?.code,
    };
  }
  const binary = atob(data.audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const mime = data.mime || 'audio/wav';
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  return {
    ok: true,
    blob,
    url,
    mime,
    durationSec: data.durationSec,
    rights: data.rights,
    generation: data.generation,
  };
}
