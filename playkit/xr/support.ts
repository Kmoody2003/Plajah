export interface XrSupport {
  vr: boolean;
  ar: boolean;
  gpuBinding: boolean;
  hands: boolean;
}

export interface XrSupportEnv {
  xr?: Pick<XRSystem, 'isSessionSupported'> | null;
  hasGpuBinding?: boolean;
  hasXrHand?: boolean;
}

async function checkSessionMode(
  xr: Pick<XRSystem, 'isSessionSupported'>,
  mode: XRSessionMode,
): Promise<boolean> {
  try {
    return Boolean(await xr.isSessionSupported(mode));
  } catch {
    return false;
  }
}

/**
 * Probes WebXR capabilities using feature detection only.
 * Never inspects navigator.userAgent and never throws on browsers without WebXR.
 */
export async function xrSupport(env?: XrSupportEnv): Promise<XrSupport> {
  const g = globalThis as Record<string, unknown>;
  const gpuBinding = env?.hasGpuBinding ?? typeof g.XRGPUBinding !== 'undefined';
  const hasXrHand = env?.hasXrHand ?? typeof g.XRHand !== 'undefined';

  const xr =
    env && 'xr' in env
      ? env.xr
      : typeof navigator !== 'undefined'
        ? (navigator as Navigator & { xr?: XRSystem }).xr
        : undefined;

  if (!xr || typeof xr.isSessionSupported !== 'function') {
    return {
      vr: false,
      ar: false,
      gpuBinding,
      hands: false,
    };
  }

  const [vr, ar] = await Promise.all([
    checkSessionMode(xr, 'immersive-vr'),
    checkSessionMode(xr, 'immersive-ar'),
  ]);

  return {
    vr,
    ar,
    gpuBinding,
    hands: hasXrHand && (vr || ar),
  };
}
