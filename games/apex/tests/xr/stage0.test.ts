import { test } from 'node:test';
import assert from 'node:assert/strict';

import { xrSupport } from '../../../../playkit/xr/support';
import {
  chooseXrBackend,
  clampFoveation,
  clampRenderScale,
  installWebGpuSwapchainGuard,
  parseBackendPreference,
} from '../../../../playkit/xr/renderer';
import {
  buildSessionInit,
  createXrSessionController,
} from '../../../../playkit/xr/session';
import type { XrSessionRendererLike } from '../../../../playkit/xr/session';
import {
  XrMetricsTracker,
  shouldShowXrStats,
} from '../../../../playkit/xr/metrics';
import { parseEmulatePreset } from '../../../../playkit/xr/emulate';

// ── support.ts ────────────────────────────────────────────────────────────────

test('xrSupport fails quietly when navigator.xr is absent', async () => {
  const res = await xrSupport({
    xr: null,
    hasGpuBinding: false,
    hasXrHand: false,
  });
  assert.deepEqual(res, {
    vr: false,
    ar: false,
    gpuBinding: false,
    hands: false,
  });
});

test('xrSupport catches rejected isSessionSupported calls quietly', async () => {
  const res = await xrSupport({
    xr: {
      isSessionSupported: async () => {
        throw new Error('Permissions-Policy denied');
      },
    },
    hasGpuBinding: true,
    hasXrHand: true,
  });
  assert.deepEqual(res, {
    vr: false,
    ar: false,
    gpuBinding: true,
    hands: false,
  });
});

test('xrSupport reports vr, ar, gpuBinding, and hands accurately', async () => {
  const res = await xrSupport({
    xr: {
      isSessionSupported: async (mode) =>
        mode === 'immersive-vr' || mode === 'immersive-ar',
    },
    hasGpuBinding: true,
    hasXrHand: true,
  });
  assert.deepEqual(res, {
    vr: true,
    ar: true,
    gpuBinding: true,
    hands: true,
  });
});

// ── renderer.ts ───────────────────────────────────────────────────────────────

test('chooseXrBackend uses XRGPUBinding feature detection, never userAgent', () => {
  assert.equal(
    chooseXrBackend({ preference: 'auto', hasGpuBinding: true, hasNavigatorGpu: true }),
    'webgpu',
  );
  assert.equal(
    chooseXrBackend({ preference: 'auto', hasGpuBinding: false, hasNavigatorGpu: true }),
    'webgl',
  );
  assert.equal(
    chooseXrBackend({ preference: 'auto', hasGpuBinding: true, hasNavigatorGpu: false }),
    'webgl',
  );
  assert.equal(
    chooseXrBackend({ preference: 'webgl', hasGpuBinding: true, hasNavigatorGpu: true }),
    'webgl',
  );
  assert.equal(
    chooseXrBackend({ preference: 'webgpu', hasGpuBinding: false, hasNavigatorGpu: true }),
    'webgpu',
  );
});

test('parseBackendPreference parses ?backend=webgl and ?backend=webgpu', () => {
  assert.equal(parseBackendPreference(''), 'auto');
  assert.equal(parseBackendPreference('?xremu=quest3'), 'auto');
  assert.equal(parseBackendPreference('?backend=webgl'), 'webgl');
  assert.equal(parseBackendPreference('?backend=webgl2'), 'webgl');
  assert.equal(parseBackendPreference('?backend=webgpu'), 'webgpu');
});

test('render scale and foveation clamp to documented bounds', () => {
  assert.equal(clampRenderScale(0.5), 0.8);
  assert.equal(clampRenderScale(1.0), 1.0);
  assert.equal(clampRenderScale(2.0), 1.25);
  assert.equal(clampRenderScale(Number.NaN), 1.0);

  assert.equal(clampFoveation(-0.5), 0);
  assert.equal(clampFoveation(0.6), 0.6);
  assert.equal(clampFoveation(2.0), 1);
});

test('installWebGpuSwapchainGuard skips blurred acquire failures and rebuilds stale visible layers', async () => {
  let visibility: XRVisibilityState = 'visible-blurred';
  const session = {
    get visibilityState() {
      return visibility;
    },
  } as unknown as XRSession;

  let disposedCount = 0;
  let initCount = 0;
  let clearedOutput = 0;
  let shouldThrow = true;
  let successfulFrames = 0;

  const xr = {
    _xrFrame: {} as XRFrame | null,
    _session: session,
    getSession: () => session,
    _disposeWebGPUSession: () => {
      disposedCount += 1;
    },
    _initWebGPUSession: async () => {
      initCount += 1;
      shouldThrow = false;
    },
    _onAnimationFrame: (_time: number) => {
      if (shouldThrow) {
        throw new Error(
          "Failed to execute 'getViewSubImage' on 'XRGPUBinding': Unable to acquire the WebGPU projection layer texture.",
        );
      }
      successfulFrames += 1;
    },
  };

  let clock = 5000;
  const stats = installWebGpuSwapchainGuard(
    {
      xr,
      setOutputRenderTarget: () => {
        clearedOutput += 1;
      },
    },
    { now: () => clock, rebuildAfterErrors: 3, minRecoveryIntervalMs: 1000 },
  );

  // While blurred, failures are skipped quietly without rebuilding
  for (let i = 0; i < 5; i++) {
    xr._onAnimationFrame(clock);
    clock += 11;
  }
  assert.equal(stats.skippedFrames, 5);
  assert.equal(stats.recoveryCount, 0);
  assert.equal(initCount, 0);

  // Once visible, 3 consecutive acquire errors trigger a single projection layer rebuild
  visibility = 'visible';
  for (let i = 0; i < 3; i++) {
    xr._onAnimationFrame(clock);
    clock += 11;
  }
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(stats.recoveryCount, 1);
  assert.equal(disposedCount, 1);
  assert.equal(initCount, 1);
  assert.equal(clearedOutput, 1);

  // Next frame renders normally
  xr._onAnimationFrame(clock);
  assert.equal(successfulFrames, 1);

  // Non-swapchain errors still throw normally
  xr._onAnimationFrame = (_time: number) => {};
  const xr2 = {
    _onAnimationFrame: (_time: number) => {
      throw new Error('Unexpected shader bug');
    },
  };
  installWebGpuSwapchainGuard({ xr: xr2 });
  assert.throws(() => xr2._onAnimationFrame(0), /Unexpected shader bug/);
});

// ── session.ts ────────────────────────────────────────────────────────────────

test('buildSessionInit adds webgpu only on webgpu backend and keeps features optional', () => {
  const gpuInit = buildSessionInit({ mode: 'immersive-vr', backend: 'webgpu' });
  assert.ok(gpuInit.requiredFeatures?.includes('webgpu'));
  for (const feat of ['local-floor', 'hand-tracking', 'layers', 'anchors', 'hit-test', 'depth-sensing']) {
    assert.ok(gpuInit.optionalFeatures?.includes(feat), `expected optional feature ${feat}`);
  }
  assert.ok(gpuInit.depthSensing, 'depthSensing init must accompany depth-sensing feature');

  const glInit = buildSessionInit({ mode: 'immersive-vr', backend: 'webgl' });
  assert.equal(glInit.requiredFeatures?.includes('webgpu'), false);
  assert.equal(glInit.optionalFeatures?.includes('webgpu'), false);
  assert.ok(glInit.optionalFeatures?.includes('local-floor'));
});

class MockXRSession extends EventTarget {
  visibilityState: XRVisibilityState = 'visible';
  frameRate = 72;
  supportedFrameRates = new Float32Array([72, 90]);
  enabledFeatures: string[];
  ended = false;

  constructor(features: string[]) {
    super();
    this.enabledFeatures = features;
  }

  async end(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    this.dispatchEvent(new Event('end'));
  }

  setVisibility(state: XRVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }

  setFrameRate(hz: number): void {
    this.frameRate = hz;
    this.dispatchEvent(new Event('frameratechange'));
  }
}

test('session controller enters and exits 10 times cleanly and handles visibility pause/resume', async () => {
  const harness: {
    loopCb: ((time: number, frame?: XRFrame) => void) | null;
    refSpaceType: XRReferenceSpaceType;
    currentSession: MockXRSession | null;
  } = {
    loopCb: null,
    refSpaceType: 'local-floor',
    currentSession: null,
  };
  const xrListeners = new Map<string, Set<() => void>>();

  const mockRenderer: XrSessionRendererLike = {
    setAnimationLoop(cb) {
      harness.loopCb = cb;
    },
    xr: {
      enabled: true,
      isPresenting: false,
      setReferenceSpaceType(type) {
        harness.refSpaceType = type;
      },
      async setSession(session) {
        const s = session as unknown as MockXRSession;
        harness.currentSession = s;
        mockRenderer.xr.isPresenting = true;
        s.addEventListener(
          'end',
          () => {
            mockRenderer.xr.isPresenting = false;
            for (const fn of xrListeners.get('sessionend') ?? []) fn();
          },
          { once: true },
        );
      },
      addEventListener(type, fn) {
        if (!xrListeners.has(type)) xrListeners.set(type, new Set());
        xrListeners.get(type)!.add(fn);
      },
      removeEventListener(type, fn) {
        xrListeners.get(type)?.delete(fn);
      },
    },
  };

  let requestedInits: XRSessionInit[] = [];
  const mockXr = {
    isSessionSupported: async () => true,
    requestSession: async (_mode: XRSessionMode, init?: XRSessionInit) => {
      requestedInits.push(init ?? {});
      const feats = ['viewer', 'local', 'local-floor', 'hand-tracking', 'webgpu'];
      return new MockXRSession(feats) as unknown as XRSession;
    },
  };

  let framesDrawn = 0;
  let pauses = 0;
  let resumes = 0;
  const rateChanges: Array<[number, number | null]> = [];

  const ctrl = createXrSessionController({
    renderer: mockRenderer,
    backend: 'webgpu',
    xrSystem: mockXr,
    onFrame() {
      framesDrawn += 1;
    },
    onPause() {
      pauses += 1;
    },
    onResume() {
      resumes += 1;
    },
    onFrameRateChange(next, prev) {
      rateChanges.push([next, prev]);
    },
  });

  await ctrl.startLoop();
  assert.ok(harness.loopCb !== null, 'setAnimationLoop must be installed');

  for (let i = 1; i <= 10; i++) {
    await ctrl.enter('immersive-vr');
    assert.equal(ctrl.state, 'running');
    assert.equal(ctrl.isPresenting, true);
    assert.equal(ctrl.enterCount, i);
    assert.equal(harness.refSpaceType, 'local-floor');

    // Simulate frame tick while active
    harness.loopCb!(i * 1000);

    // On iteration 5, exercise pause/resume and frame rate change
    if (i === 5 && harness.currentSession) {
      harness.currentSession.setVisibility('visible-blurred');
      assert.equal(ctrl.isPaused, true);
      assert.equal(ctrl.state, 'paused');
      // Rule 2: still renders while paused!
      const before = framesDrawn;
      harness.loopCb!(i * 1000 + 14);
      assert.equal(framesDrawn, before + 1);

      harness.currentSession.setVisibility('visible');
      assert.equal(ctrl.isPaused, false);
      assert.equal(ctrl.state, 'running');

      harness.currentSession.setFrameRate(60);
    }

    await ctrl.exit();
    assert.equal(ctrl.state, 'idle');
    assert.equal(ctrl.isPresenting, false);
    assert.equal(ctrl.exitCount, i);
  }

  assert.equal(requestedInits.length, 10);
  assert.equal(pauses, 1);
  assert.equal(resumes, 1);
  assert.deepEqual(rateChanges, [[60, 72]]);
  assert.ok(framesDrawn >= 11);

  await ctrl.dispose();
  assert.equal(harness.loopCb, null);
});

// ── metrics.ts & emulate.ts ───────────────────────────────────────────────────

test('XrMetricsTracker measures frame rate, missed frames, and records frame rate drops', () => {
  const tracker = new XrMetricsTracker({ targetHz: 72 });
  const stepMs = 1000 / 72; // ~13.889 ms

  // 20 steady frames + 1 hitch frame (30 ms)
  let t = 1000;
  tracker.recordFrame({ nowMs: t, cpuMs: 2.0, drawCalls: 6, triangles: 2400 });
  for (let i = 0; i < 20; i++) {
    t += stepMs;
    tracker.recordFrame({ nowMs: t, cpuMs: 2.1, drawCalls: 6, triangles: 2400 });
  }
  t += 30.0; // missed frame (> 13.889 * 1.25 = 17.36 ms)
  tracker.recordFrame({ nowMs: t, cpuMs: 4.5, drawCalls: 6, triangles: 2400 });

  tracker.recordFrameRateChange(60, t);

  const snap = tracker.snapshot();
  assert.equal(snap.totalFrames, 21);
  assert.equal(snap.missedFrames, 1);
  assert.equal(snap.drawCalls, 6);
  assert.equal(snap.triangles, 2400);
  assert.ok(snap.fps > 60 && snap.fps < 75);
  assert.equal(snap.targetHz, 60);
  assert.equal(snap.frameRateChanges.length, 1);
  assert.deepEqual(snap.frameRateChanges[0], { timeMs: t, fromHz: 72, toHz: 60 });
});

test('query string helpers parse ?xrstats=1 and ?xremu presets', () => {
  assert.equal(shouldShowXrStats('?xrstats=1'), true);
  assert.equal(shouldShowXrStats('?xrstats=true'), true);
  assert.equal(shouldShowXrStats('?xrstats=0'), false);
  assert.equal(shouldShowXrStats(''), false);

  assert.equal(parseEmulatePreset(''), null);
  assert.equal(parseEmulatePreset('?xremu=quest3'), 'quest3');
  assert.equal(parseEmulatePreset('?xremu=quest3s'), 'quest3s');
  assert.equal(parseEmulatePreset('?xremu=android-xr'), 'android-xr');
  assert.equal(parseEmulatePreset('?xremu=0'), null);
});
