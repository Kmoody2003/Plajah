/**
 * androidSiliconBridge.ts — Universal Silicon Telemetry Bridge for Plajah Render Cinema.
 *
 * Collects live hardware capabilities from:
 *   1. Native Android Capacitor plugin (`PlajahRenderEnginePlugin.kt`) — Qualcomm Snapdragon
 *      SoC model, Adreno GPU, Hexagon HTP NPU, MediaCodec HEVC 10-bit/AV1, thermal & battery!
 *   2. Native Windows Desktop shell (`Plajah.WinUI` acceleration profile) — NVIDIA NVENC +
 *      Intel QuickSync + Intel NPU!
 *   3. Browser WebGPU adapter + WebGL2 unmasked renderer + `PlaykitNpuRuntime` (W3C WebNN)!
 *
 * Returns one canonical `CinemaSiliconProfile` used by Argilla, Character Rigger, Fabula & Pixels.
 */

import {
  detectCinemaSiliconProfile,
  type CinemaSiliconProfile,
  type SiliconProbeInput,
} from '../../playkit/render/cinema';

export interface AndroidRenderSiliconDto {
  platform: 'android';
  deviceModel?: string;
  socManufacturer?: string;
  socModel?: string;
  cpuCores?: number;
  isQualcomm?: boolean;
  hasHexagonNpu?: boolean;
  hasVulkan11?: boolean;
  hasVulkan13?: boolean;
  hasMediaCodecH264?: boolean;
  hasMediaCodecHevc?: boolean;
  hasMediaCodecHevc10?: boolean;
  hasMediaCodecAv1?: boolean;
  thermalState?: 'nominal' | 'fair' | 'serious' | 'critical';
  batteryPct?: number;
  isCharging?: boolean;
}

let cachedProfile: CinemaSiliconProfile | null = null;
let cachedDeviceName = 'This Device';

function readWebGlRendererInfo(): { vendor?: string; renderer?: string } {
  if (typeof document === 'undefined') return {};
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    if (!gl) return {};
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return {};
    return {
      vendor: String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || ''),
      renderer: String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || ''),
    };
  } catch {
    return {};
  }
}

async function probeAndroidPlugin(): Promise<AndroidRenderSiliconDto | null> {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  const plugin = cap?.Plugins?.PlajahRenderEngine;
  if (!plugin || typeof plugin.probeCinemaSilicon !== 'function') return null;
  try {
    return (await plugin.probeCinemaSilicon()) as AndroidRenderSiliconDto;
  } catch {
    return null;
  }
}

/**
 * Probe the current device's real CPU + GPU + NPU + hardware Media Engine profile.
 * Safe to call repeatedly (caches once per session unless `forceRefresh = true`).
 */
export async function probeActiveCinemaSilicon(forceRefresh = false): Promise<{
  profile: CinemaSiliconProfile;
  deviceName: string;
  batteryPct?: number;
  isCharging?: boolean;
  thermalState?: 'nominal' | 'fair' | 'serious' | 'critical';
}> {
  if (cachedProfile && !forceRefresh) {
    return { profile: cachedProfile, deviceName: cachedDeviceName };
  }

  const input: SiliconProbeInput = {
    cpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
    hasWebGpu: typeof navigator !== 'undefined' && !!(navigator as any).gpu,
    hasWebNnNpu: typeof navigator !== 'undefined' && !!(navigator as any).ml,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };

  // 1. Android Native Qualcomm Snapdragon / ARM Plugin
  const androidDto = await probeAndroidPlugin();
  if (androidDto) {
    input.platform = 'android';
    input.socManufacturer = androidDto.socManufacturer;
    input.socModel = androidDto.socModel;
    input.cpuCores = androidDto.cpuCores ?? input.cpuCores;
    input.hasHexagonNpu = Boolean(androidDto.hasHexagonNpu || androidDto.isQualcomm);
    input.hasMediaCodecHevc10 = Boolean(androidDto.hasMediaCodecHevc10);
    input.hasMediaCodecAv1 = Boolean(androidDto.hasMediaCodecAv1);
    input.thermalState = androidDto.thermalState;
    input.batteryPct = androidDto.batteryPct;
    input.isCharging = androidDto.isCharging;
    cachedDeviceName = androidDto.deviceModel || `Android (${androidDto.socModel || 'ARM'})`;
  }

  // 2. Also check injected Android hardware object from MainActivity (if Capacitor plugin wasn't reached yet)
  if (!androidDto && typeof window !== 'undefined' && (window as any).__PLAJAH_ANDROID_HW__) {
    const hw = (window as any).__PLAJAH_ANDROID_HW__;
    input.platform = 'android';
    input.socModel = hw.socModel || hw.hardware;
    input.hasHexagonNpu = Boolean(hw.isQualcomm || hw.hexagonNpu);
    input.thermalState = hw.thermalState;
    cachedDeviceName = hw.deviceModel || 'Plajah Android';
  }

  // 3. Windows Native Dual-Silicon Acceleration Profile (RTX + Intel QSV + Intel NPU)
  if (typeof window !== 'undefined') {
    const winAccel = (window as any).__PLAJAH_WIN_ACCEL_PROFILE__;
    if (winAccel) {
      input.platform = 'windows';
      input.gpuVendor = winAccel.gpu?.vendorName || input.gpuVendor;
      input.gpuRenderer = winAccel.gpu?.adapterName || input.gpuRenderer;
      input.hasNvenc = Boolean(winAccel.video?.nvenc || winAccel.hardware?.nvidiaDriver);
      input.hasIntelQsv = Boolean(winAccel.video?.qsv || winAccel.video?.quickSync || winAccel.video?.oneVpl);
      input.hasIntelNpu = Boolean(winAccel.hardware?.intelNpu || winAccel.npu?.available);
      input.vramMb = winAccel.gpu?.dedicatedVramMb;
      cachedDeviceName = `Plajah Desktop (${winAccel.gpu?.adapterName || 'WinUI'})`;
    }
  }

  // 4. WebGL2 unmasked GPU string fallback (works in every browser tab!)
  if (!input.gpuRenderer) {
    const glInfo = readWebGlRendererInfo();
    if (glInfo.vendor) input.gpuVendor = glInfo.vendor;
    if (glInfo.renderer) input.gpuRenderer = glInfo.renderer;
  }

  if (cachedDeviceName === 'This Device') {
    const ua = input.userAgent || '';
    cachedDeviceName = /Android/i.test(ua)
      ? 'Plajah Android'
      : /Macintosh/i.test(ua)
        ? 'Plajah Mac'
        : /Windows/i.test(ua)
          ? 'Plajah Windows'
          : 'Plajah Browser';
  }

  cachedProfile = detectCinemaSiliconProfile(input);
  return {
    profile: cachedProfile,
    deviceName: cachedDeviceName,
    batteryPct: input.batteryPct,
    isCharging: input.isCharging,
    thermalState: input.thermalState,
  };
}
