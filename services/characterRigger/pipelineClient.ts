/**
 * pipelineClient.ts — typed multi-chip client for Plajah's Holistic Character Rigger local lanes:
 *   • OpenVINO Vision Lane (`127.0.0.1:51125`): Intel Arc iGPU XMX + Intel AI Boost NPU
 *     (BiRefNet matting, MoGe-2 / Depth Anything V2, SAM 2.1, CLIP recognition)
 *   • Tela 3D RTX Burst Broker (`127.0.0.1:51124`): 8 GB VRAM strict 1-slot residency
 *     (SAM 3D Body MHR, LHM++ 3DGS, SewFormer -> Plajah Build XPBD, HairStep, UniRig, See-through 2D, Audio2Face-3D)
 *
 * Designed to fail gracefully to browser/parametric execution when local runtimes are offline, and to
 * respect the 86 °C thermal guard on 8 GB laptop GPUs.
 */

import {
  planHardwareExecution,
  type ExecutionLanePlan,
  type HardwareCapabilities,
  type LicensePolicy,
} from '../../playkit/character/holisticRig';

export const OPENVINO_LANE_URL = 'http://127.0.0.1:51125';
export const TELA3D_LANE_URL = 'http://127.0.0.1:51124';

export interface OpenVinoHealth {
  devices: string[];
  arcEnabled?: boolean;
  npuEnabled?: boolean;
  models: Record<string, boolean>;
  loaded: Record<string, string>;
}

export interface CharacterPipelineStatus {
  id: string;
  label: string;
  stage: string;
  peakVramMb: number;
  installed: boolean;
  license: string;
}

export interface Tela3dCharacterPlanResponse {
  ok: boolean;
  device: string;
  vramFreeMb: number;
  vramTotalMb: number;
  gpuTempC: number | null;
  thermalPaused: boolean;
  strictSingleSlot: boolean;
  characterPipelines: CharacterPipelineStatus[];
}

export interface HolisticRuntimeSnapshot {
  openVino: OpenVinoHealth | null;
  tela3d: Tela3dCharacterPlanResponse | null;
  plan: ExecutionLanePlan;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 1200): Promise<T | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Probe both local AI runtimes and build a thermal-safe, zero-thrash multi-chip schedule. */
export async function probeHolisticRuntimes(
  opts: { openVinoUrl?: string; tela3dUrl?: string; licensePolicy?: LicensePolicy } = {},
): Promise<HolisticRuntimeSnapshot> {
  const ovUrl = opts.openVinoUrl ?? OPENVINO_LANE_URL;
  const t3Url = opts.tela3dUrl ?? TELA3D_LANE_URL;
  const [openVino, tela3d] = await Promise.all([
    fetchJsonWithTimeout<OpenVinoHealth>(`${ovUrl}/health`),
    fetchJsonWithTimeout<Tela3dCharacterPlanResponse>(`${t3Url}/tela3d/character-plan`),
  ]);

  const hw: HardwareCapabilities = {
    rtxVramGb: tela3d ? Math.round((tela3d.vramTotalMb / 1024) * 10) / 10 : 0,
    hasArcIgpu: Boolean(openVino?.arcEnabled || openVino?.devices?.some((d) => /^GPU/i.test(d))),
    hasNpu: Boolean(openVino?.npuEnabled || openVino?.devices?.includes('NPU')),
    gpuTempC: tela3d?.gpuTempC ?? null,
    licensePolicy: opts.licensePolicy ?? 'permissive_worldwide',
  };

  return { openVino, tela3d, plan: planHardwareExecution(hw) };
}

/**
 * Notify the Plajah WinUI desktop host (when running inside WebView2) to ensure both local AI lanes
 * (OpenVINO Arc/NPU `:51125` + Tela 3D RTX `:51124`) are awake. No-op in plain browser tabs.
 */
export function ensureDesktopCharacterRigger(): boolean {
  const wv = (globalThis as any)?.chrome?.webview;
  if (!wv || typeof wv.postMessage !== 'function') return false;
  try {
    wv.postMessage(JSON.stringify({ type: 'CHARACTER_RIGGER_ENSURE' }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Release the currently resident model on Tela 3D (:51124) before starting a live full-duplex voice
 * or Local LLM session so an 8 GB RTX 4070 never holds two multi-GB models at once.
 */
export async function releaseRtxSlot(tela3dUrl = TELA3D_LANE_URL): Promise<boolean> {
  const wv = (globalThis as any)?.chrome?.webview;
  if (wv && typeof wv.postMessage === 'function') {
    try { wv.postMessage(JSON.stringify({ type: 'TELA3D_RELEASE', exit: false })); } catch { /* ignore */ }
  }
  try {
    const res = await fetch(`${tela3dUrl}/tela3d/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exit: false }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface CharacterExtractRequest {
  image: string;
  stages?: Array<'sam3d_body' | 'lhm_pp' | 'sewformer' | 'hairstep' | 'unirig' | 'seethrough_2d'>;
  mode3d?: boolean;
  mode2d?: boolean;
  licensePolicy?: LicensePolicy;
}

export interface CharacterExtractStageReport {
  id: string;
  stage: string;
  installed: boolean;
  executed: boolean;
  skippedReason?: string;
  seconds?: number;
  output?: Record<string, unknown>;
}

export interface CharacterExtractResponse {
  success: boolean;
  thermalPaused?: boolean;
  gpuTempC?: number | null;
  stages: CharacterExtractStageReport[];
  error?: string;
}

/** Run high-res matting on the Intel Arc / NPU OpenVINO lane (:51125 /matting). */
export async function runOpenVinoMatting(
  imageDataUrl: string,
  openVinoUrl = OPENVINO_LANE_URL,
  timeoutMs = 12000,
): Promise<{ pngBase64?: string; model?: string; device?: string } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${openVinoUrl}/matting`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: imageDataUrl }),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as { pngBase64?: string; model?: string; device?: string };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Run metric depth/normal estimation on the Intel Arc / NPU OpenVINO lane (:51125 /moge). */
export async function runOpenVinoMoge(
  imageDataUrl: string,
  openVinoUrl = OPENVINO_LANE_URL,
  timeoutMs = 12000,
): Promise<{ width?: number; height?: number; depthBase64?: string; model?: string; device?: string } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${openVinoUrl}/moge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: imageDataUrl }),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as { width?: number; height?: number; depthBase64?: string; model?: string; device?: string };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Run strict 1-slot sequential RTX character bursts on Tela 3D (:51124 /tela3d/character-extract). */
export async function runTela3dCharacterExtract(
  req: CharacterExtractRequest,
  tela3dUrl = TELA3D_LANE_URL,
  timeoutMs = 45000,
): Promise<CharacterExtractResponse | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${tela3dUrl}/tela3d/character-extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as CharacterExtractResponse;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
