import {
  ACESFilmicToneMapping,
  LinearSRGBColorSpace,
  NoToneMapping,
  REVISION,
  SRGBColorSpace,
  WebGPURenderer,
} from 'three/webgpu';
import type { ToneMapping } from 'three/webgpu';
import { context, renderOutput } from 'three/tsl';
import type { XrHardwareProfile } from './hardware';

export type XrBackendKind = 'webgpu' | 'webgl';
export type XrBackendPreference = 'auto' | 'webgpu' | 'webgl';

export interface ChooseXrBackendOptions {
  preference?: XrBackendPreference;
  hasGpuBinding?: boolean;
  hasNavigatorGpu?: boolean;
}

export interface CreateXrRendererOptions {
  canvas?: HTMLCanvasElement;
  /** Backend preference; defaults to parsing `?backend=` or `'auto'`. */
  backend?: XrBackendPreference;
  /** Optional query string (e.g. `location.search`) when `backend` is omitted. */
  search?: string;
  /** Enable 4x MSAA. Default: true. */
  antialias?: boolean;
  /** MSAA sample count when antialias is true. Default: 4. */
  samples?: number;
  /** Fixed foveation level in [0, 1]. Defaults to 0 on WebGPU (experimental) and 0.5 on WebGL2. */
  foveation?: number;
  /** Framebuffer scale factor in [0.8, 1.25]. Chosen before entering a session. Default: 1.0. */
  renderScale?: number;
  /** Request OVR_multiview2 on WebGL2. Default: true on WebGL2, false on WebGPU. */
  multiview?: boolean;
  /** Transparent framebuffer (needed for immersive-ar passthrough). Default: false. */
  alpha?: boolean;
  /** Tone mapping curve applied in material output. Default: ACESFilmicToneMapping. */
  toneMapping?: ToneMapping;
  /**
   * Apply tone mapping and Linear->sRGB directly in material output via `contextNode.getOutput`
   * so WebGPURenderer does not allocate an extra full-size HalfFloat target + fullscreen blit pass.
   * Default: true.
   */
  inlineOutputTransform?: boolean;
  /** Reference space type configured on renderer.xr. Default: 'local-floor'. */
  referenceSpaceType?: XRReferenceSpaceType;
  /** Enable shadow map. Default: false (Stage 0 has no dynamic shadows). */
  shadowMap?: boolean;
  /** Optional detected Qualcomm XR / regular-chip profile for automatic TBDR defaults. */
  hardwareProfile?: XrHardwareProfile;
}

export interface XrRendererHandle {
  renderer: WebGPURenderer;
  /** Actual initialized backend after `renderer.init()`. */
  backend: XrBackendKind;
  /** Backend chosen before `renderer.init()`. */
  requestedBackend: XrBackendKind;
  threeRevision: string;
  multiviewRequested: boolean;
  /** True when the active XR session is actually rendering through OVR_multiview2. */
  readonly multiviewActive: boolean;
  /** True if three.js allocates an extra full-size intermediate target for output transform. */
  usesExtraTarget: boolean;
  /** Number of WebGPU XR frames skipped while swapchain texture was unavailable. */
  readonly webgpuSkippedFrames: number;
  /** Number of times the WebGPU XR projection layer was rebuilt after a stale swapchain handle. */
  readonly webgpuRecoveryCount: number;
  renderScale: number;
  foveation: number;
  setFoveation: (level: number) => void;
  /**
   * Updates framebuffer scale factor between sessions.
   * Returns false without applying if an XR session is currently presenting.
   */
  setRenderScale: (scale: number) => boolean;
  dispose: () => void;
}

export const MIN_XR_RENDER_SCALE = 0.8;
export const MAX_XR_RENDER_SCALE = 1.25;

export function clampRenderScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1.0;
  return Math.min(MAX_XR_RENDER_SCALE, Math.max(MIN_XR_RENDER_SCALE, scale));
}

export function clampFoveation(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(1, Math.max(0, level));
}

export function parseBackendPreference(search?: string): XrBackendPreference {
  const raw =
    search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!raw) return 'auto';
  const params = new URLSearchParams(raw);
  const val = (params.get('backend') ?? '').trim().toLowerCase();
  if (val === 'webgl' || val === 'webgl2') return 'webgl';
  if (val === 'webgpu') return 'webgpu';
  return 'auto';
}

/**
 * Selects the XR rendering backend once at start-up via feature detection only.
 * Never inspects navigator.userAgent.
 */
export function chooseXrBackend(options?: ChooseXrBackendOptions): XrBackendKind {
  const pref = options?.preference ?? 'auto';
  if (pref === 'webgl') return 'webgl';

  const g = globalThis as Record<string, unknown>;
  const hasGpuBinding =
    options?.hasGpuBinding ?? typeof g.XRGPUBinding !== 'undefined';
  const hasNavigatorGpu =
    options?.hasNavigatorGpu ??
    (typeof navigator !== 'undefined' &&
      'gpu' in navigator &&
      Boolean((navigator as Navigator & { gpu?: unknown }).gpu));

  if (pref === 'webgpu') {
    return hasNavigatorGpu ? 'webgpu' : 'webgl';
  }

  return hasGpuBinding && hasNavigatorGpu ? 'webgpu' : 'webgl';
}

interface InternalXrManagerView {
  _onAnimationFrame?: (time: number, frame?: XRFrame) => void;
  _xrFrame?: XRFrame | null;
  _session?: XRSession | null;
  _disposeWebGPUSession?: () => void;
  _initWebGPUSession?: (session: XRSession) => Promise<void>;
  getSession?: () => XRSession | null;
  useMultiview?: () => boolean;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface InternalRendererView {
  backend?: {
    isWebGPUBackend?: boolean;
    isWebGLBackend?: boolean;
    state?: {
      drawBuffers?: (
        renderContext: unknown,
        framebuffer: WebGLFramebuffer | null,
      ) => void;
    };
  };
  xr?: InternalXrManagerView;
  setOutputRenderTarget?: (target: unknown) => void;
  needsFrameBufferTarget?: boolean;
  contextNode?: unknown;
}

export interface WebGpuSwapchainGuardStats {
  readonly skippedFrames: number;
  readonly recoveryCount: number;
}

/**
 * Guards Three.js r188 `XRManager._onAnimationFrame` against Meta Quest Browser's
 * transient or stale WebGPU `XRGPUBinding.getViewSubImage` OperationError
 * ("Unable to acquire the WebGPU projection layer texture" / missing swapchain handle).
 *
 * - While paused / blurred / hidden, skips unacquirable frames quietly without throwing.
 * - If the swapchain stays stale while the session is actively visible (e.g. after a
 *   72 <-> 90 Hz refresh switch or OS menu transition), rebuilds the WebGPU projection layer
 *   in place (rate-limited) so rendering resumes cleanly without dropping out of VR.
 */
export function installWebGpuSwapchainGuard(
  rendererLike: {
    xr?: InternalXrManagerView;
    setOutputRenderTarget?: (target: unknown) => void;
  },
  options?: {
    now?: () => number;
    rebuildAfterErrors?: number;
    minRecoveryIntervalMs?: number;
    maxRecoveriesPerSession?: number;
  },
): WebGpuSwapchainGuardStats {
  const xr = rendererLike.xr;
  let skippedFrames = 0;
  let recoveryCount = 0;
  if (!xr || typeof xr._onAnimationFrame !== 'function') {
    return {
      get skippedFrames() {
        return skippedFrames;
      },
      get recoveryCount() {
        return recoveryCount;
      },
    };
  }

  const rawOnAnimationFrame = xr._onAnimationFrame;
  const nowFn = options?.now ?? (() => performance.now());
  const rebuildAfterErrors = options?.rebuildAfterErrors ?? 6;
  const minRecoveryIntervalMs = options?.minRecoveryIntervalMs ?? 2000;
  const maxRecoveriesPerSession = options?.maxRecoveriesPerSession ?? 8;

  let consecutiveErrors = 0;
  let sessionRecoveries = 0;
  let recovering = false;
  let lastRecoveryMs = -Infinity;

  xr.addEventListener?.('sessionend', () => {
    consecutiveErrors = 0;
    sessionRecoveries = 0;
    recovering = false;
  });

  xr._onAnimationFrame = (time: number, frame?: XRFrame) => {
    if (recovering) {
      skippedFrames += 1;
      return;
    }

    try {
      rawOnAnimationFrame(time, frame);
      consecutiveErrors = 0;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isSwapchainAcquireError =
        msg.includes('getViewSubImage') ||
        msg.includes('projection layer texture');
      if (!isSwapchainAcquireError) {
        throw err;
      }

      xr._xrFrame = null;
      skippedFrames += 1;
      consecutiveErrors += 1;

      const session = xr.getSession?.() ?? xr._session ?? null;
      const isVisible = !session || session.visibilityState === 'visible';
      const now = nowFn();

      if (
        isVisible &&
        session &&
        consecutiveErrors >= rebuildAfterErrors &&
        sessionRecoveries < maxRecoveriesPerSession &&
        now - lastRecoveryMs >= minRecoveryIntervalMs &&
        typeof xr._initWebGPUSession === 'function'
      ) {
        recovering = true;
        consecutiveErrors = 0;
        lastRecoveryMs = now;
        sessionRecoveries += 1;
        recoveryCount += 1;

        Promise.resolve()
          .then(async () => {
            const active = xr.getSession?.() ?? xr._session ?? null;
            if (active !== session) return;
            rendererLike.setOutputRenderTarget?.(null);
            xr._disposeWebGPUSession?.();
            await xr._initWebGPUSession?.(session);
          })
          .catch(() => {
            // Session may have ended mid-recovery; ignore cleanup error.
          })
          .finally(() => {
            recovering = false;
          });
      }
    }
  };

  return {
    get skippedFrames() {
      return skippedFrames;
    },
    get recoveryCount() {
      return recoveryCount;
    },
  };
}

/**
 * Creates and initializes a three.js r188 WebGPURenderer configured for WebXR.
 * Picks WebGPU or WebGL2 once at start-up so shaders are never rebuilt mid-session.
 */
export async function createXrRenderer(
  options: CreateXrRendererOptions = {},
): Promise<XrRendererHandle> {
  const preference = options.backend ?? parseBackendPreference(options.search);
  const requestedBackend = chooseXrBackend({ preference });
  const forceWebGL = requestedBackend === 'webgl';

  const hw = options.hardwareProfile;
  const antialias = options.antialias ?? (hw ? hw.tbdr.msaaSamples > 0 : true);
  const samples = antialias
    ? (options.samples ?? hw?.tbdr.msaaSamples ?? 4)
    : 0;
  const multiviewRequested = forceWebGL
    ? (options.multiview ?? hw?.tbdr.preferMultiview ?? true)
    : false;
  const inlineOutputTransform =
    options.inlineOutputTransform ?? hw?.tbdr.inlineOutputTransform ?? true;
  const desiredToneMapping = options.toneMapping ?? ACESFilmicToneMapping;

  const renderer = new WebGPURenderer({
    canvas: options.canvas,
    antialias,
    samples,
    alpha: options.alpha ?? false,
    depth: true,
    stencil: false,
    forceWebGL,
    multiview: multiviewRequested,
    powerPreference: 'high-performance',
  } as ConstructorParameters<typeof WebGPURenderer>[0]);

  if (inlineOutputTransform) {
    // In three r188, Renderer.needsFrameBufferTarget is true whenever
    // toneMapping !== NoToneMapping OR outputColorSpace !== workingColorSpace (LinearSRGBColorSpace),
    // which allocates an extra full-size HalfFloat MSAA target + fullscreen blit pass.
    // Putting the tone curve + sRGB encode directly in material output eliminates that extra pass.
    renderer.toneMapping = NoToneMapping;
    renderer.outputColorSpace = LinearSRGBColorSpace;
    (renderer as unknown as { dithering: boolean }).dithering = false;

    const internal = renderer as unknown as InternalRendererView;
    const prevContext = internal.contextNode as
      | { getFlowContextData?: () => Record<string, unknown> }
      | undefined;
    const flowData =
      prevContext && typeof prevContext.getFlowContextData === 'function'
        ? prevContext.getFlowContextData()
        : {};

    internal.contextNode = context({
      ...flowData,
      getOutput: (
        outputNode: unknown,
        builder: {
          material?: {
            toneMapped?: boolean;
            premultipliedAlpha?: boolean;
            userData?: { bypassOutputTransform?: boolean };
          };
        },
      ) => {
        // Theater / 180 / 360 screen quads sample render targets that were already
        // tone-mapped & sRGB-encoded during the world pass: bypass to avoid double gamma.
        if (builder?.material?.userData?.bypassOutputTransform === true) {
          return outputNode;
        }
        const tm =
          builder?.material?.toneMapped === false
            ? NoToneMapping
            : desiredToneMapping;
        const out = renderOutput(
          outputNode as Parameters<typeof renderOutput>[0],
          tm,
          SRGBColorSpace,
        );
        (out as unknown as { premultipliedAlpha: boolean }).premultipliedAlpha =
          builder?.material?.premultipliedAlpha ?? false;
        return out;
      },
    });
  } else {
    renderer.toneMapping = desiredToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
  }

  renderer.shadowMap.enabled = options.shadowMap ?? false;

  // CRITICAL for Meta Quest Browser WebGPU (XRGPUBinding):
  // WebGPUBackend.init() passes `xrCompatible: renderer.xr.enabled` to navigator.gpu.requestAdapter().
  // Enabling XR BEFORE renderer.init() guarantees an XR-compatible WebGPU device.
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType(options.referenceSpaceType ?? 'local-floor');

  await renderer.init();

  const internal = renderer as unknown as InternalRendererView;
  const actualBackend: XrBackendKind =
    internal.backend?.isWebGPUBackend === true ? 'webgpu' : 'webgl';

  // Work around Three.js r188 WebGLState.drawBuffers WeakMap.set(null, ...) crash
  // when rendering directly to a WebXR XRWebGLLayer whose framebuffer is null (e.g. iwer).
  // Real hardware XRProjectionLayer / opaque XRWebGLLayer FBOs are non-null and pass straight through.
  const webglState = internal.backend?.state;
  const origDrawBuffersFn = webglState?.drawBuffers;
  if (
    actualBackend === 'webgl' &&
    webglState &&
    typeof origDrawBuffersFn === 'function'
  ) {
    const origDrawBuffers = origDrawBuffersFn.bind(webglState);
    webglState.drawBuffers = (renderContext, framebuffer) => {
      if (framebuffer === null) return;
      origDrawBuffers(renderContext, framebuffer);
    };
  }

  // Guard WebGPU XR sessions against transient or stale swapchain acquisition errors
  // (e.g. Meta Quest Browser 158 dropping projection layer handles on pause or 72<->90Hz switch).
  const swapchainGuard =
    actualBackend === 'webgpu'
      ? installWebGpuSwapchainGuard(internal)
      : { skippedFrames: 0, recoveryCount: 0 };

  let currentRenderScale = clampRenderScale(
    options.renderScale ?? hw?.budget.defaultRenderScale ?? 1.0,
  );
  // Foveation on WebGPU XR is still marked experimental on Quest; use chip-profile defaults.
  let currentFoveation = clampFoveation(
    options.foveation ??
      (actualBackend === 'webgpu'
        ? (hw?.budget.defaultFoveationWebGPU ?? 0)
        : (hw?.budget.defaultFoveationWebGL ?? 0.5)),
  );

  renderer.xr.setFramebufferScaleFactor(currentRenderScale);
  renderer.xr.setFoveation(currentFoveation);

  const handle: XrRendererHandle = {
    renderer,
    backend: actualBackend,
    requestedBackend,
    threeRevision: REVISION,
    multiviewRequested: actualBackend === 'webgl' && multiviewRequested,
    get multiviewActive() {
      return Boolean(internal.xr?.useMultiview?.());
    },
    usesExtraTarget: Boolean(internal.needsFrameBufferTarget),
    get webgpuSkippedFrames() {
      return swapchainGuard.skippedFrames;
    },
    get webgpuRecoveryCount() {
      return swapchainGuard.recoveryCount;
    },
    get renderScale() {
      return currentRenderScale;
    },
    get foveation() {
      return currentFoveation;
    },
    setFoveation(level: number) {
      currentFoveation = clampFoveation(level);
      renderer.xr.setFoveation(currentFoveation);
    },
    setRenderScale(scale: number) {
      if (renderer.xr.isPresenting) return false;
      currentRenderScale = clampRenderScale(scale);
      renderer.xr.setFramebufferScaleFactor(currentRenderScale);
      return true;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      renderer.dispose();
    },
  };

  return handle;
}
