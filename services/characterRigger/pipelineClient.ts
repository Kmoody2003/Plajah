/**
 * pipelineClient.ts — typed multi-chip client for Plajah's Holistic Character Rigger local lanes:
 *   • OpenVINO Vision Lane (`127.0.0.1:51125`): Intel Arc iGPU XMX + Intel AI Boost NPU
 *     (BiRefNet matting / U2Net cutout, MoGe-2 / Depth Anything V2, SAM 2.1, CLIP recognition)
 *     Protocol: raw RGB byte buffer (`size * size * 3`) → raw binary `uint8` matte or `float32` depth.
 *   • Tela 3D RTX Burst Broker (`127.0.0.1:51124`): 8 GB VRAM strict 1-slot residency
 *     (SAM 3D Body MHR, LHM++ 3DGS, SewFormer -> Plajah Build XPBD, HairStep, UniRig, See-through 2D,
 *      plus Hunyuan3D-2mv multi-view shape, `art_geometry` reshape-views, and `paint_from_views` texturing)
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

export interface RgbaBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface OpenVinoHealth {
  devices: string[];
  arcEnabled?: boolean;
  npuEnabled?: boolean;
  models: Record<string, boolean>;
  modelSizes?: Record<string, number>;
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

export interface OpenVinoMattingResult {
  alpha: Uint8Array;
  width: number;
  height: number;
  model: string;
  device: string;
  inferMs: number | null;
}

export interface OpenVinoDepthResult {
  depth: Float32Array;
  width: number;
  height: number;
  model: string;
  device: string;
  inferMs: number | null;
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

/**
 * Bilinearly resize an RGBA image into packed RGB uint8 bytes (`targetSize * targetSize * 3`)
 * matching `engines/argilla-npu/argilla_npu.py`'s zero-decoder binary wire protocol.
 */
export function packRgbaToRgbBytes(img: RgbaBuffer, targetSize: number): Uint8Array {
  const { width: srcW, height: srcH, data } = img;
  const out = new Uint8Array(targetSize * targetSize * 3);
  if (srcW <= 0 || srcH <= 0 || targetSize <= 0) return out;
  const scaleX = srcW / targetSize;
  const scaleY = srcH / targetSize;
  for (let y = 0; y < targetSize; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    for (let x = 0; x < targetSize; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;
      const o00 = (row0 + x0) * 4;
      const o10 = (row0 + x1) * 4;
      const o01 = (row1 + x0) * 4;
      const o11 = (row1 + x1) * 4;
      const dst = (y * targetSize + x) * 3;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      out[dst] = Math.round(data[o00] * w00 + data[o10] * w10 + data[o01] * w01 + data[o11] * w11);
      out[dst + 1] = Math.round(data[o00 + 1] * w00 + data[o10 + 1] * w10 + data[o01 + 1] * w01 + data[o11 + 1] * w11);
      out[dst + 2] = Math.round(data[o00 + 2] * w00 + data[o10 + 2] * w10 + data[o01 + 2] * w01 + data[o11 + 2] * w11);
    }
  }
  return out;
}

/** Bilinearly resample a single-channel uint8 mask (`srcW x srcH`) onto `dstW x dstH`. */
export function resampleUint8Mask(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8Array {
  const out = new Uint8Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return out;
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;
      const v00 = src[y0 * srcW + x0];
      const v10 = src[y0 * srcW + x1];
      const v01 = src[y1 * srcW + x0];
      const v11 = src[y1 * srcW + x1];
      out[y * dstW + x] = Math.round(
        (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy,
      );
    }
  }
  return out;
}

/** Bilinearly resample a single-channel float32 depth map (`srcW x srcH`) onto `dstW x dstH`. */
export function resampleFloat32Field(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return out;
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;
      const v00 = src[y0 * srcW + x0];
      const v10 = src[y0 * srcW + x1];
      const v01 = src[y1 * srcW + x0];
      const v11 = src[y1 * srcW + x1];
      out[y * dstW + x] =
        (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
    }
  }
  return out;
}

let _cachedProbe: { key: string; at: number; snap: HolisticRuntimeSnapshot } | null = null;
const PROBE_CACHE_TTL_MS = 30_000;

/** Probe both local AI runtimes (cached 30 s with snappy 320 ms localhost timeout) and build a thermal-safe schedule. */
export async function probeHolisticRuntimes(
  opts: { openVinoUrl?: string; tela3dUrl?: string; licensePolicy?: LicensePolicy; forceRefresh?: boolean; timeoutMs?: number } = {},
): Promise<HolisticRuntimeSnapshot> {
  const ovUrl = opts.openVinoUrl ?? OPENVINO_LANE_URL;
  const t3Url = opts.tela3dUrl ?? TELA3D_LANE_URL;
  const key = `${ovUrl}|${t3Url}|${opts.licensePolicy ?? ''}`;
  if (!opts.forceRefresh && _cachedProbe && _cachedProbe.key === key && Date.now() - _cachedProbe.at < PROBE_CACHE_TTL_MS) {
    return _cachedProbe.snap;
  }
  const timeoutMs = opts.timeoutMs ?? 320;
  const [openVino, tela3d] = await Promise.all([
    fetchJsonWithTimeout<OpenVinoHealth>(`${ovUrl}/health`, timeoutMs),
    fetchJsonWithTimeout<Tela3dCharacterPlanResponse>(`${t3Url}/tela3d/character-plan`, timeoutMs),
  ]);

  const hw: HardwareCapabilities = {
    rtxVramGb: tela3d ? Math.round((tela3d.vramTotalMb / 1024) * 10) / 10 : 0,
    hasArcIgpu: Boolean(openVino?.arcEnabled || openVino?.devices?.some((d) => /^GPU/i.test(d))),
    hasNpu: Boolean(openVino?.npuEnabled || openVino?.devices?.includes('NPU')),
    gpuTempC: tela3d?.gpuTempC ?? null,
    licensePolicy: opts.licensePolicy ?? 'permissive_worldwide',
  };

  const snap: HolisticRuntimeSnapshot = { openVino, tela3d, plan: planHardwareExecution(hw) };
  _cachedProbe = { key, at: Date.now(), snap };
  return snap;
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
  views?: Partial<Record<'front' | 'threeQuarter' | 'side' | 'left' | 'right' | 'back' | 'headFront' | 'headThreeQuarter' | 'headProfile' | 'flatLay', string>>;
  videoFrames?: Array<{ yawDeg?: number; expression?: string; image: string }>;
  stages?: Array<'sam3d_body' | 'lhm_pp' | 'sewformer' | 'hairstep' | 'unirig' | 'seethrough_2d'>;
  mode3d?: boolean;
  mode2d?: boolean;
  licensePolicy?: LicensePolicy;
  options?: Record<string, unknown>;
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

/**
 * Run high-res matting on the Intel Arc / NPU OpenVINO lane (`:51125 /matting` or `/cutout`).
 * Uses `argilla_npu.py`'s binary RGB protocol (`size * size * 3` bytes → `size * size` uint8 alpha).
 */
export async function runOpenVinoMatting(
  rgba: RgbaBuffer,
  opts: { openVinoUrl?: string; health?: OpenVinoHealth | null; timeoutMs?: number } = {},
): Promise<OpenVinoMattingResult | null> {
  const openVinoUrl = opts.openVinoUrl ?? OPENVINO_LANE_URL;
  const timeoutMs = opts.timeoutMs ?? 12000;
  const hasBirefnet = Boolean(opts.health?.models?.matting);
  const size = hasBirefnet
    ? (opts.health?.modelSizes?.matting ?? 1024)
    : (opts.health?.modelSizes?.cutout ?? 320);
  const endpoint = hasBirefnet ? '/matting' : '/cutout';
  const payload = packRgbaToRgbBytes(rgba, size);

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${openVinoUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload as unknown as BodyInit,
      signal: ac.signal,
    });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const outSide = Math.round(Math.sqrt(buf.length));
    if (outSide * outSide !== buf.length || outSide <= 0) return null;
    const inferHdr = res.headers.get('X-Infer-Ms');
    return {
      alpha: buf,
      width: outSide,
      height: outSide,
      model: res.headers.get('X-Model') ?? (hasBirefnet ? 'BiRefNet' : 'U2Net'),
      device: res.headers.get('X-Device') ?? 'OpenVINO',
      inferMs: inferHdr != null ? Number(inferHdr) : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run metric depth estimation on the Intel Arc / NPU OpenVINO lane (`:51125 /moge` or `/depth`).
 * Uses `argilla_npu.py`'s binary RGB protocol (`518 * 518 * 3` bytes → `518 * 518` float32 depth).
 */
export async function runOpenVinoMoge(
  rgba: RgbaBuffer,
  opts: { openVinoUrl?: string; health?: OpenVinoHealth | null; timeoutMs?: number } = {},
): Promise<OpenVinoDepthResult | null> {
  const openVinoUrl = opts.openVinoUrl ?? OPENVINO_LANE_URL;
  const timeoutMs = opts.timeoutMs ?? 12000;
  const hasMoge = Boolean(opts.health?.models?.moge);
  const size = hasMoge
    ? (opts.health?.modelSizes?.moge ?? 518)
    : (opts.health?.modelSizes?.depth ?? 518);
  const endpoint = hasMoge ? '/moge' : '/depth';
  const payload = packRgbaToRgbBytes(rgba, size);

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${openVinoUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload as unknown as BodyInit,
      signal: ac.signal,
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (ab.byteLength % 4 !== 0 || ab.byteLength === 0) return null;
    const depth = new Float32Array(ab);
    const outSide = Math.round(Math.sqrt(depth.length));
    if (outSide * outSide !== depth.length || outSide <= 0) return null;
    const inferHdr = res.headers.get('X-Infer-Ms');
    return {
      depth,
      width: outSide,
      height: outSide,
      model: res.headers.get('X-Model') ?? (hasMoge ? 'MoGe-2' : 'Depth-Anything-V2'),
      device: res.headers.get('X-Device') ?? 'OpenVINO',
      inferMs: inferHdr != null ? Number(inferHdr) : null,
    };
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

/** Run multi-view silhouette-carved geometry refinement (`engines/tela-3d/art_geometry.py`). */
export async function runTela3dReshapeViews(
  req: {
    mesh: string;
    views: Partial<Record<'front' | 'back' | 'left' | 'right' | 'top', string>>;
    res?: number;
    faces?: number;
    depth?: boolean;
  },
  tela3dUrl = TELA3D_LANE_URL,
  timeoutMs = 90000,
): Promise<{ success: boolean; glbBase64?: string; report?: Record<string, unknown> } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${tela3dUrl}/tela3d/reshape-views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as { success: boolean; glbBase64?: string; report?: Record<string, unknown> };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Project approved multi-view character sheet artwork directly onto a 3D mesh (`paint_from_views.py`). */
export async function runTela3dPaintViews(
  req: {
    mesh: string;
    views: Record<string, string>;
    res?: number;
    faces?: number;
    minFacing?: number;
    recenter?: boolean;
  },
  tela3dUrl = TELA3D_LANE_URL,
  timeoutMs = 90000,
): Promise<{ success: boolean; glbBase64?: string; painted?: string; overlap?: Record<string, number> } | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${tela3dUrl}/tela3d/paint-views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as { success: boolean; glbBase64?: string; painted?: string; overlap?: Record<string, number> };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
