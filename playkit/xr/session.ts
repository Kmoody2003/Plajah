import type { XrBackendKind } from './renderer';

export type XrSessionMode = 'immersive-vr' | 'immersive-ar';
export type XrSessionState = 'idle' | 'entering' | 'running' | 'paused' | 'exiting';

export interface BuildSessionInitOptions {
  mode: XrSessionMode;
  backend: XrBackendKind;
  referenceSpace?: XRReferenceSpaceType;
  extraOptionalFeatures?: string[];
  includeDepthSensing?: boolean;
}

export interface XrFrameInfo {
  timeMs: number;
  deltaSec: number;
  frame: XRFrame | undefined;
  isPresenting: boolean;
  isPaused: boolean;
  visibilityState: XRVisibilityState;
}

export interface XrSessionEventDetails {
  mode: XrSessionMode;
  backend: XrBackendKind;
  enabledFeatures: readonly string[];
  frameRate: number | null;
  supportedFrameRates: readonly number[];
  enterCount: number;
}

/**
 * Minimal renderer interface needed by the session controller.
 * Keeps `session.ts` decoupled from concrete three.js constructors for unit testing.
 */
export interface XrSessionRendererLike {
  setAnimationLoop: (
    callback: ((time: number, frame?: XRFrame) => void) | null,
  ) => Promise<void> | void;
  xr: {
    enabled: boolean;
    isPresenting: boolean;
    setReferenceSpaceType: (type: XRReferenceSpaceType) => void;
    setSession: (session: XRSession) => Promise<void>;
    addEventListener?: (
      type: 'sessionstart' | 'sessionend',
      listener: () => void,
    ) => void;
    removeEventListener?: (
      type: 'sessionstart' | 'sessionend',
      listener: () => void,
    ) => void;
  };
}

export interface XrSessionControllerOptions {
  renderer: XrSessionRendererLike;
  backend: XrBackendKind;
  xrSystem?: Pick<XRSystem, 'requestSession' | 'isSessionSupported'> | null;
  referenceSpace?: XRReferenceSpaceType;
  onFrame: (info: XrFrameInfo) => void;
  onSessionStart?: (details: XrSessionEventDetails) => void;
  onSessionEnd?: (details: { exitCount: number; enterCount: number }) => void;
  onPause?: (visibilityState: XRVisibilityState) => void;
  onResume?: () => void;
  onFrameRateChange?: (frameRate: number, previousFrameRate: number | null) => void;
  onError?: (error: Error) => void;
}

export interface XrSessionController {
  readonly state: XrSessionState;
  readonly session: XRSession | null;
  readonly mode: XrSessionMode | null;
  readonly isPresenting: boolean;
  readonly isPaused: boolean;
  readonly visibilityState: XRVisibilityState;
  readonly enabledFeatures: readonly string[];
  readonly enterCount: number;
  readonly exitCount: number;
  startLoop: () => Promise<void>;
  enter: (mode?: XrSessionMode) => Promise<XRSession>;
  exit: () => Promise<void>;
  dispose: () => Promise<void>;
}

const DEFAULT_OPTIONAL_FEATURES = [
  'local-floor',
  'hand-tracking',
  'layers',
  'anchors',
  'hit-test',
  'depth-sensing',
] as const;

type ExtendedXRSessionInit = XRSessionInit & {
  depthSensing?: {
    usagePreference: Array<'cpu-optimized' | 'gpu-optimized'>;
    dataFormatPreference: Array<'luminance-alpha' | 'float32'>;
  };
};

/**
 * Builds WebXR `requestSession` init options.
 * - Requests `local-floor`, hands, layers, anchors, hit-test and depth as optional features.
 * - Adds `webgpu` strictly on the WebGPU backend (and never on WebGL2).
 * - Supplies the WebXR-spec `depthSensing` dictionary whenever `depth-sensing` is requested.
 */
export function buildSessionInit(
  options: BuildSessionInitOptions,
): ExtendedXRSessionInit {
  const required = new Set<string>();
  const optional = new Set<string>(DEFAULT_OPTIONAL_FEATURES);

  if (options.referenceSpace && options.referenceSpace !== 'viewer' && options.referenceSpace !== 'local') {
    optional.add(options.referenceSpace);
  }
  if (options.extraOptionalFeatures) {
    for (const f of options.extraOptionalFeatures) optional.add(f);
  }
  if (options.includeDepthSensing === false) {
    optional.delete('depth-sensing');
  }

  if (options.backend === 'webgpu') {
    required.add('webgpu');
  } else {
    required.delete('webgpu');
    optional.delete('webgpu');
  }

  const init: ExtendedXRSessionInit = {
    requiredFeatures: Array.from(required),
    optionalFeatures: Array.from(optional),
  };

  if (optional.has('depth-sensing') || required.has('depth-sensing')) {
    init.depthSensing = {
      usagePreference: ['cpu-optimized', 'gpu-optimized'],
      dataFormatPreference: ['luminance-alpha', 'float32'],
    };
  }

  return init;
}

function readSessionFeatures(session: XRSession): string[] {
  const raw = (session as XRSession & { enabledFeatures?: Iterable<string> })
    .enabledFeatures;
  if (!raw) return [];
  return Array.from(raw);
}

function readSessionFrameRate(session: XRSession): number | null {
  const fr = (session as XRSession & { frameRate?: number }).frameRate;
  return typeof fr === 'number' && Number.isFinite(fr) && fr > 0 ? fr : null;
}

function readSupportedFrameRates(session: XRSession): number[] {
  const rates = (
    session as XRSession & { supportedFrameRates?: ArrayLike<number> }
  ).supportedFrameRates;
  if (!rates || typeof rates.length !== 'number') return [];
  return Array.from(rates);
}

/**
 * Owns WebXR session entry, exit, pause/resume (visibilitychange), and the single
 * animation loop driven through `renderer.setAnimationLoop`.
 */
export function createXrSessionController(
  options: XrSessionControllerOptions,
): XrSessionController {
  const { renderer, backend } = options;
  const preferredRefSpace: XRReferenceSpaceType =
    options.referenceSpace ?? 'local-floor';

  let state: XrSessionState = 'idle';
  let activeSession: XRSession | null = null;
  let activeMode: XrSessionMode | null = null;
  let visibilityState: XRVisibilityState = 'visible';
  let isPaused = false;
  let enabledFeatures: string[] = [];
  let enterCount = 0;
  let exitCount = 0;
  let lastFrameMs: number | null = null;
  let lastReportedFrameRate: number | null = null;
  let loopStarted = false;
  let disposed = false;

  // Resolvers waiting for the full session teardown (including Three's sessionend)
  let endWaiters: Array<() => void> = [];
  let pendingExitResolve = false;

  const flushEndWaiters = () => {
    const list = endWaiters;
    endWaiters = [];
    for (const resolve of list) resolve();
  };

  const resolveXrSystem = (): Pick<
    XRSystem,
    'requestSession' | 'isSessionSupported'
  > | null => {
    if ('xrSystem' in options) return options.xrSystem ?? null;
    if (typeof navigator !== 'undefined') {
      return (navigator as Navigator & { xr?: XRSystem }).xr ?? null;
    }
    return null;
  };

  const onVisibilityChange = () => {
    if (!activeSession) return;
    const next = activeSession.visibilityState;
    visibilityState = next;
    const shouldPause = next === 'visible-blurred' || next === 'hidden';
    if (shouldPause && !isPaused) {
      isPaused = true;
      options.onPause?.(next);
    } else if (!shouldPause && isPaused) {
      isPaused = false;
      options.onResume?.();
    }
    if (state === 'running' || state === 'paused') {
      state = isPaused ? 'paused' : 'running';
    }
  };

  const onFrameRateChange = () => {
    if (!activeSession) return;
    const next = readSessionFrameRate(activeSession);
    if (next !== null && next !== lastReportedFrameRate) {
      const prev = lastReportedFrameRate;
      lastReportedFrameRate = next;
      options.onFrameRateChange?.(next, prev);
    }
  };

  const cleanupSessionListeners = (session: XRSession) => {
    session.removeEventListener('visibilitychange', onVisibilityChange);
    session.removeEventListener('frameratechange', onFrameRateChange);
    session.removeEventListener('end', onSessionEnded);
  };

  const finalizeSessionEnd = () => {
    if (!pendingExitResolve && activeSession === null && state === 'idle') {
      flushEndWaiters();
      return;
    }
    const ending = activeSession;
    if (ending) {
      cleanupSessionListeners(ending);
    }
    activeSession = null;
    activeMode = null;
    enabledFeatures = [];
    visibilityState = 'visible';
    isPaused = false;
    lastFrameMs = null;
    lastReportedFrameRate = null;
    state = 'idle';
    pendingExitResolve = false;
    exitCount += 1;
    options.onSessionEnd?.({ exitCount, enterCount });
    flushEndWaiters();
  };

  const onThreeSessionEnd = () => {
    if (activeSession !== null || pendingExitResolve) {
      finalizeSessionEnd();
    }
  };

  const onSessionEnded = () => {
    // Wait a microtask if Three's XRManager is still presenting so its sessionend cleanup completes first.
    if (renderer.xr.isPresenting && renderer.xr.addEventListener) {
      pendingExitResolve = true;
      queueMicrotask(() => {
        if (!renderer.xr.isPresenting && (activeSession !== null || pendingExitResolve)) {
          finalizeSessionEnd();
        }
      });
      return;
    }
    finalizeSessionEnd();
  };

  renderer.xr.addEventListener?.('sessionend', onThreeSessionEnd);

  const animationLoop = (timeMs: number, frame?: XRFrame) => {
    if (disposed) return;
    const safeTimeMs = Number.isFinite(timeMs) ? timeMs : performance.now();
    const rawDelta =
      lastFrameMs === null ? 0 : (safeTimeMs - lastFrameMs) / 1000;
    const deltaSec = Number.isFinite(rawDelta)
      ? Math.min(0.1, Math.max(0, rawDelta))
      : 0;
    lastFrameMs = safeTimeMs;

    // Rule 2: Always invoke the frame callback to draw a head-tracked frame,
    // even while paused, loading, or showing menus.
    options.onFrame({
      timeMs: safeTimeMs,
      deltaSec,
      frame,
      isPresenting: Boolean(renderer.xr.isPresenting),
      isPaused,
      visibilityState,
    });
  };

  const startLoop = async (): Promise<void> => {
    if (loopStarted || disposed) return;
    loopStarted = true;
    await renderer.setAnimationLoop(animationLoop);
  };

  const enter = async (mode: XrSessionMode = 'immersive-vr'): Promise<XRSession> => {
    if (disposed) {
      throw new Error('XR session controller has been disposed.');
    }
    if (state !== 'idle' || activeSession !== null) {
      throw new Error(`Cannot enter XR session while controller state is "${state}".`);
    }

    const xr = resolveXrSystem();
    if (!xr) {
      throw new Error('WebXR is not available in this browser.');
    }

    if (!loopStarted) {
      await startLoop();
    }

    state = 'entering';
    let session: XRSession | null = null;
    try {
      const init = buildSessionInit({
        mode,
        backend,
        referenceSpace: preferredRefSpace,
      });
      session = await xr.requestSession(mode, init);
      const features = readSessionFeatures(session);

      // Select the best granted reference space before Three calls requestReferenceSpace.
      if (features.length > 0 && !features.includes(preferredRefSpace)) {
        if (features.includes('local-floor')) {
          renderer.xr.setReferenceSpaceType('local-floor');
        } else if (features.includes('local')) {
          renderer.xr.setReferenceSpaceType('local');
        } else {
          renderer.xr.setReferenceSpaceType('viewer');
        }
      } else {
        renderer.xr.setReferenceSpaceType(preferredRefSpace);
      }

      activeSession = session;
      activeMode = mode;
      enabledFeatures = features;
      visibilityState = session.visibilityState ?? 'visible';
      isPaused =
        visibilityState === 'visible-blurred' || visibilityState === 'hidden';
      lastReportedFrameRate = readSessionFrameRate(session);

      session.addEventListener('visibilitychange', onVisibilityChange);
      session.addEventListener('frameratechange', onFrameRateChange);
      session.addEventListener('end', onSessionEnded);

      await renderer.xr.setSession(session);

      enterCount += 1;
      lastFrameMs = null;
      state = isPaused ? 'paused' : 'running';

      options.onSessionStart?.({
        mode,
        backend,
        enabledFeatures: [...enabledFeatures],
        frameRate: lastReportedFrameRate,
        supportedFrameRates: readSupportedFrameRates(session),
        enterCount,
      });

      if (isPaused) {
        options.onPause?.(visibilityState);
      }

      return session;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (session) {
        cleanupSessionListeners(session);
        try {
          await session.end();
        } catch {
          // ignore cleanup failure on partial enter
        }
      }
      activeSession = null;
      activeMode = null;
      enabledFeatures = [];
      isPaused = false;
      visibilityState = 'visible';
      state = 'idle';
      options.onError?.(error);
      throw error;
    }
  };

  const exit = async (): Promise<void> => {
    if (state === 'idle' && activeSession === null) return;
    if (state === 'exiting') {
      return new Promise<void>((resolve) => {
        endWaiters.push(resolve);
      });
    }

    const session = activeSession;
    if (!session) {
      state = 'idle';
      return;
    }

    state = 'exiting';
    const endedPromise = new Promise<void>((resolve) => {
      endWaiters.push(resolve);
    });

    try {
      await session.end();
    } catch {
      // Session may already be ended by headset / OS.
    }

    // If the runtime/mock resolved end() synchronously without firing an 'end' event,
    // settle cleanly on the next microtask.
    queueMicrotask(() => {
      if (state === 'exiting' && !renderer.xr.isPresenting) {
        finalizeSessionEnd();
      }
    });

    await endedPromise;
  };

  const dispose = async (): Promise<void> => {
    if (disposed) return;
    await exit();
    disposed = true;
    renderer.xr.removeEventListener?.('sessionend', onThreeSessionEnd);
    await renderer.setAnimationLoop(null);
    loopStarted = false;
  };

  return {
    get state() {
      return state;
    },
    get session() {
      return activeSession;
    },
    get mode() {
      return activeMode;
    },
    get isPresenting() {
      return Boolean(renderer.xr.isPresenting);
    },
    get isPaused() {
      return isPaused;
    },
    get visibilityState() {
      return visibilityState;
    },
    get enabledFeatures() {
      return enabledFeatures;
    },
    get enterCount() {
      return enterCount;
    },
    get exitCount() {
      return exitCount;
    },
    startLoop,
    enter,
    exit,
    dispose,
  };
}
