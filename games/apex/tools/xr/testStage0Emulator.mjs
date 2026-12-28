// Stage 0 Emulator Gate Test:
// Launches the Apex XR dev server on strict port 4350 (only if not already running),
// opens vr.html in Chromium via Playwright with iwer (?xremu=quest3),
// and enters + leaves an immersive-vr session 10 times with zero errors.
// Tests both default route (?xremu=quest3), forced WebGL2 (?xremu=quest3&backend=webgl),
// and Android XR hands-only emulation (?xremu=android-xr).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright';

const here = path.dirname(
  new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);
const repoRoot = path.resolve(here, '../../../..');
const PORT = 4350;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const BROWSER_LOCK = 'D:/plajah-tmp/browserlock/lock.mjs';

function browserLock(cmd) {
  if (!fs.existsSync(BROWSER_LOCK)) return;
  try {
    execFileSync(process.execPath, [BROWSER_LOCK, cmd, 'apex-xr-stage0'], {
      stdio: 'ignore',
    });
  } catch {
    // non-fatal if lock script is unavailable
  }
}

function checkServerReady(url, verbose = false) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => {
        if (body.length < 400) body += c;
      });
      res.on('end', () => {
        if (verbose && res.statusCode >= 400) {
          console.error(`[probe] ${url} -> HTTP ${res.statusCode}: ${body.slice(0, 300)}`);
        }
        resolve(res.statusCode >= 200 && res.statusCode < 400);
      });
    });
    req.on('error', (err) => {
      if (verbose) console.error(`[probe] ${url} -> ${err.message}`);
      resolve(false);
    });
    req.setTimeout(5000, () => {
      if (verbose) console.error(`[probe] ${url} -> timeout`);
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  let tries = 0;
  while (Date.now() - start < timeoutMs) {
    tries += 1;
    if (await checkServerReady(url, tries > 2)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function runScenario(browser, name, query, cycles = 10) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    } else if (msg.type() === 'warning') {
      consoleWarnings.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  const url = `${BASE_URL}/vr.html${query}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__plajahXr && window.__plajahXr.ready), null, {
    timeout: 25000,
  });

  // Let a few preview frames render
  await page.waitForTimeout(250);

  const initialState = await page.evaluate(() => window.__plajahXr.getState());
  const cycleResults = [];

  for (let i = 1; i <= cycles; i++) {
    await page.evaluate(async () => {
      await window.__plajahXr.enter('immersive-vr');
    });

    // Wait until presenting and at least 3 XR frames have been rendered
    try {
      await page.waitForFunction(
        () => {
          const s = window.__plajahXr.getState();
          const m = window.__plajahXr.getMetrics();
          return s.isPresenting && m.totalFrames >= 3;
        },
        null,
        { timeout: 10000 },
      );
    } catch (err) {
      const diag = await page.evaluate(() => ({
        state: window.__plajahXr.getState(),
        metrics: window.__plajahXr.getMetrics(),
        errors: window.__plajahXr.getErrors(),
      }));
      console.error(`[${name}] cycle ${i} wait failed:`, JSON.stringify({ diag, consoleErrors, consoleWarnings, pageErrors }, null, 2));
      throw err;
    }

    const midState = await page.evaluate(() => ({
      state: window.__plajahXr.getState(),
      metrics: window.__plajahXr.getMetrics(),
    }));

    // On cycle 5, also verify visibilitychange pause/resume in iwer
    if (i === 5) {
      const pauseOk = await page.evaluate(async () => {
        const dev = window.__plajahXr.emulator?.device;
        if (!dev || typeof dev.updateVisibilityState !== 'function') return 'skipped';
        dev.updateVisibilityState('visible-blurred');
        await new Promise((r) => setTimeout(r, 120));
        const paused = window.__plajahXr.getState().isPaused;
        dev.updateVisibilityState('visible');
        await new Promise((r) => setTimeout(r, 120));
        const resumed = !window.__plajahXr.getState().isPaused;
        return paused && resumed ? 'ok' : `paused=${paused},resumed=${resumed}`;
      });
      if (pauseOk !== 'ok' && pauseOk !== 'skipped') {
        throw new Error(`[${name}] visibilitychange check failed: ${pauseOk}`);
      }
    }

    await page.evaluate(async () => {
      await window.__plajahXr.exit();
    });

    await page.waitForFunction(
      (expectedExits) => {
        const s = window.__plajahXr.getState();
        return s.state === 'idle' && !s.isPresenting && s.exitCount === expectedExits;
      },
      i,
      { timeout: 10000 },
    );

    cycleResults.push({
      cycle: i,
      drawCalls: midState.metrics.drawCalls,
      triangles: midState.metrics.triangles,
      frames: midState.metrics.totalFrames,
    });
  }

  const finalState = await page.evaluate(() => ({
    state: window.__plajahXr.getState(),
    errors: window.__plajahXr.getErrors(),
  }));

  await context.close();

  const allErrors = [...consoleErrors, ...pageErrors, ...finalState.errors];
  return {
    name,
    url,
    initialState,
    finalState: finalState.state,
    cyclesCompleted: cycleResults.length,
    sampleDraws: cycleResults[cycleResults.length - 1]?.drawCalls ?? 0,
    sampleTriangles: cycleResults[cycleResults.length - 1]?.triangles ?? 0,
    errors: allErrors,
  };
}

async function runViewModesScenario(browser, name, query) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  const url = `${BASE_URL}/vr.html${query}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__plajahXr && window.__plajahXr.ready), null, {
    timeout: 25000,
  });

  // Verify auto-detected headset launcher bar is mounted with all 5 mode buttons
  const launcherButtons = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-plajah-xr-launcher] button[data-xr-mode]')).map(
      (b) => b.getAttribute('data-xr-mode'),
    ),
  );

  // Enter XR once and cycle through Immersive -> 2D+3D Depth -> 180° -> 360° -> Regular
  await page.evaluate(async () => {
    await window.__plajahXr.enter('immersive-vr');
  });

  const modeSnapshots = [];
  for (const mode of ['immersive', 'stereo-2d', 'cinema-180', 'cinema-360']) {
    const beforeFrames = await page.evaluate(
      () => window.__plajahXr.getMetrics().totalFrames,
    );
    await page.evaluate(async (m) => {
      await window.__plajahXr.setViewMode(m);
      if (m === 'stereo-2d') window.__plajahXr.setDepthStrength(0.75);
    }, mode);
    await page.waitForFunction(
      (target) => window.__plajahXr.getMetrics().totalFrames >= target,
      beforeFrames + 2,
      { timeout: 10000 },
    );
    const snap = await page.evaluate(() => ({
      state: window.__plajahXr.getState(),
      metrics: window.__plajahXr.getMetrics(),
    }));
    modeSnapshots.push({
      mode,
      activeMode: snap.state.viewMode,
      isPresenting: snap.state.isPresenting,
      draws: snap.metrics.drawCalls,
      tris: snap.metrics.triangles,
      frames: snap.metrics.totalFrames,
      framesRenderedInMode: snap.metrics.totalFrames - beforeFrames,
    });
  }

  // Selecting 'regular' exits XR cleanly
  await page.evaluate(async () => {
    await window.__plajahXr.setViewMode('regular');
  });
  await page.waitForFunction(() => !window.__plajahXr.getState().isPresenting, null, {
    timeout: 10000,
  });

  const finalState = await page.evaluate(() => ({
    state: window.__plajahXr.getState(),
    errors: window.__plajahXr.getErrors(),
  }));
  await context.close();

  const allErrors = [...consoleErrors, ...pageErrors, ...finalState.errors];
  return {
    name,
    url,
    launcherButtons,
    modeSnapshots,
    finalState: finalState.state,
    errors: allErrors,
  };
}

async function main() {
  const alreadyRunning = await checkServerReady(`${BASE_URL}/vr.html`);
  let serverProc = null;

  if (!alreadyRunning) {
    serverProc = spawn(
      process.execPath,
      ['./node_modules/vite/bin/vite.js', '--config', 'games/apex/vite.xr.config.mjs'],
      {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    serverProc.stdout.on('data', (d) => process.stdout.write(`[vite] ${d}`));
    serverProc.stderr.on('data', (d) => process.stderr.write(`[vite:err] ${d}`));
    const ready = await waitForServer(`${BASE_URL}/vr.html`, 20000);
    if (!ready) {
      serverProc.kill();
      throw new Error(`Vite XR dev server failed to start on ${BASE_URL}`);
    }
  }

  browserLock('acquire');
  let browser = null;
  let failed = false;
  try {
    const launchArgs = [
      '--use-angle=d3d11',
      '--enable-unsafe-webgpu',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
    ];
    try {
      browser = await chromium.launch({
        channel: 'chromium',
        headless: true,
        args: launchArgs,
      });
    } catch {
      browser = await chromium.launch({
        headless: true,
        args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
      });
    }

    const version = browser.version();
    console.log(`Browser: Chromium ${version} (Playwright headless, iwer emulator)`);

    const scenarios = [
      ['Quest 3 (auto backend)', '?xremu=quest3', 10],
      ['Quest 3 (forced WebGL2)', '?xremu=quest3&backend=webgl', 10],
      ['Android XR (hands-only, auto WebGL2)', '?xremu=android-xr', 10],
    ];

    for (const [name, query, cycles] of scenarios) {
      const result = await runScenario(browser, name, query, cycles);
      console.log(JSON.stringify(result, null, 2));
      if (
        result.errors.length > 0 ||
        result.finalState.enterCount !== cycles ||
        result.finalState.exitCount !== cycles ||
        result.finalState.threeRevision !== '188' ||
        result.finalState.usesExtraTarget !== false
      ) {
        failed = true;
      }
    }

    const modeScenarios = [
      ['All 4+1 View Modes (WebGPU + XR2 Gen 2 profile)', '?xremu=quest3&xrchip=qualcomm-xr2-gen2'],
      ['All 4+1 View Modes (WebGL2 + XR2 Gen 2 profile)', '?xremu=quest3&backend=webgl&xrchip=qualcomm-xr2-gen2'],
    ];

    for (const [name, query] of modeScenarios) {
      const res = await runViewModesScenario(browser, name, query);
      console.log(JSON.stringify(res, null, 2));
      const expectedButtons = ['immersive', 'cinema-180', 'cinema-360', 'stereo-2d', 'regular'];
      const buttonsOk =
        JSON.stringify(res.launcherButtons) === JSON.stringify(expectedButtons);
      const modesOk = res.modeSnapshots.every(
        (m) =>
          m.activeMode === m.mode &&
          m.isPresenting &&
          m.draws > 0 &&
          m.framesRenderedInMode >= 2,
      );
      if (
        res.errors.length > 0 ||
        !buttonsOk ||
        !modesOk ||
        res.finalState.chipClass !== 'qualcomm-xr2-gen2' ||
        res.finalState.viewMode !== 'regular' ||
        res.finalState.isPresenting !== false
      ) {
        failed = true;
      }
    }
  } finally {
    if (browser) await browser.close();
    browserLock('release');
    if (serverProc) {
      serverProc.kill();
    }
  }

  if (failed) {
    process.exitCode = 1;
    console.error('Stage 0 emulator gate FAILED.');
  } else {
    console.log('Stage 0 emulator gate PASSED (10x enter/leave across all scenarios, 0 errors).');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
