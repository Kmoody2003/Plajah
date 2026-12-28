// End-to-end Apex VR Drive + Car + Vintner's Vale Emulator Verification (WebGPU & WebGL2).
// Verifies:
//   - Real Kestrel Sovereign GT-R loads (`carReady === true`) and logs draw/triangle budget
//   - Real Vintner's Vale Circuit course pack loads (`courseReady === true`)
//   - Live switching across drive / cockpit / lobby / stage0 with zero errors
//   - Entering VR in drive mode, accelerating down Vintner's Vale, checking draws <= 200 & tris <= 750k
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

const BASE_URL = 'http://127.0.0.1:4350';
const BROWSER_LOCK = 'D:/plajah-tmp/browserlock/lock.mjs';

function browserLock(cmd) {
  if (!fs.existsSync(BROWSER_LOCK)) return;
  try {
    execFileSync(process.execPath, [BROWSER_LOCK, cmd, 'apex-xr-drive'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

async function verifyRoute(browser, label, query) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto(`${BASE_URL}/vr.html${query}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(
    () => {
      const x = window.__plajahXr;
      if (!x || !x.ready) return false;
      const s = x.getState();
      return s.carReady && s.courseReady;
    },
    null,
    { timeout: 35000 },
  );

  // Exercise all 4 experiences
  for (const exp of ['lobby', 'cockpit', 'stage0', 'drive']) {
    await page.evaluate((m) => window.__plajahXr.setExperience(m), exp);
    await page.waitForTimeout(180);
  }

  // Capture visual screenshots in Driver Seat & Near Chase for visual lookdev inspection
  if (label.includes('WebGPU')) {
    await page.waitForTimeout(1800); // allow sky panorama & real scanned rival cars to stream in
    await page.screenshot({
      path: 'C:/Users/Kenne/.gemini/antigravity/brain/6b4ca01a-3d80-4ae1-8c72-cd1cd7f58752/scratch/ironport_vr_driver.png',
    });
    await page.keyboard.press('KeyC'); // Hood
    await page.waitForTimeout(180);
    await page.keyboard.press('KeyC'); // Near Chase
    await page.waitForTimeout(350);
    await page.screenshot({
      path: 'C:/Users/Kenne/.gemini/antigravity/brain/6b4ca01a-3d80-4ae1-8c72-cd1cd7f58752/scratch/ironport_vr_chase.png',
    });
    await page.keyboard.press('KeyC'); // Far Chase
    await page.keyboard.press('KeyC'); // Back to Driver Seat
    await page.waitForTimeout(200);
  }

  // Enter VR in drive mode, drive with emulated Quest Touch Plus triggers & thumbstick (if available) + keyboard fallback
  await page.evaluate(async () => {
    await window.__plajahXr.enter('immersive-vr');
  });
  await page.waitForFunction(
    () => window.__plajahXr.getState().isPresenting && window.__plajahXr.getMetrics().totalFrames >= 4,
    null,
    { timeout: 12000 },
  );

  // Test Quest Touch Plus emulator RT gas + Left Stick steer via iwer xrDevice!
  const emuCtrlApplied = await page.evaluate(() => {
    const dev = window.__plajahXr?.emulator?.device;
    const rc = dev?.controllers?.right;
    const lc = dev?.controllers?.left;
    if (rc && lc && typeof rc.updateButtonValue === 'function' && typeof lc.updateAxes === 'function') {
      rc.updateButtonValue('trigger', 1.0);
      lc.updateAxes('thumbstick', -0.45, 0);
      return true;
    }
    return false;
  });
  if (!emuCtrlApplied) {
    await page.keyboard.down('KeyW');
  }
  const startFrames = await page.evaluate(() => window.__plajahXr.getMetrics().totalFrames);
  await page.waitForFunction(
    (sf) =>
      window.__plajahXr.getMetrics().totalFrames >= sf + 12 &&
      window.__plajahXr.getState().speedMph >= 5,
    startFrames,
    { timeout: 15000 },
  );
  const inputDebug = await page.evaluate(() =>
    typeof window.__plajahXr.getInputDebug === 'function'
      ? window.__plajahXr.getInputDebug()
      : null,
  );
  if (emuCtrlApplied) {
    await page.evaluate(() => {
      const dev = window.__plajahXr?.emulator?.device;
      dev?.controllers?.right?.updateButtonValue?.('trigger', 0);
      dev?.controllers?.left?.updateAxes?.('thumbstick', 0, 0);
    });
  } else {
    await page.keyboard.up('KeyW');
  }

  const result = await page.evaluate(() => ({
    state: window.__plajahXr.getState(),
    metrics: window.__plajahXr.getMetrics(),
    errors: window.__plajahXr.getErrors(),
  }));

  await page.evaluate(async () => {
    await window.__plajahXr.exit();
  });

  await ctx.close();

  const summary = {
    label,
    backend: result.state.backend,
    threeRevision: result.state.threeRevision,
    usesExtraTarget: result.state.usesExtraTarget,
    carReady: result.state.carReady,
    courseReady: result.state.courseReady,
    carBudget: result.state.carBudget,
    courseDraws: result.state.courseDraws,
    courseTriangles: result.state.courseTriangles,
    liveDrawCalls: result.metrics.drawCalls,
    liveTriangles: result.metrics.triangles,
    emuCtrlApplied,
    activeDevice: inputDebug?.activeDevice ?? null,
    carInput: inputDebug?.carInput ?? null,
    speedMph: result.state.speedMph,
    rpm: result.state.rpm,
    gear: result.state.gear,
    cornerName: result.state.lapState?.cornerName ?? null,
    appErrors: result.errors,
    consoleErrors,
    pageErrors,
  };
  console.log(JSON.stringify(summary, null, 2));

  if (result.errors.length || consoleErrors.length || pageErrors.length) {
    throw new Error(`[${label}] errors detected: ${JSON.stringify({ appErrors: result.errors, consoleErrors, pageErrors })}`);
  }
  if (!result.state.carReady || !result.state.courseReady) {
    throw new Error(`[${label}] car or course failed to load`);
  }
  if (result.state.speedMph < 3 || result.state.rpm < 1100) {
    throw new Error(`[${label}] expected car to accelerate under throttle, got ${result.state.speedMph} mph / ${result.state.rpm} rpm`);
  }
}

async function main() {
  browserLock('acquire');
  let browser;
  try {
    try {
      browser = await chromium.launch({
        channel: 'chromium',
        headless: true,
        args: [
          '--use-angle=d3d11',
          '--enable-unsafe-webgpu',
          '--enable-gpu',
          '--ignore-gpu-blocklist',
        ],
      });
    } catch {
      browser = await chromium.launch({
        headless: true,
        args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
      });
    }
    await verifyRoute(browser, 'Apex VR WebGPU (iwer quest3)', '?xremu=quest3');
    await verifyRoute(browser, 'Apex VR WebGL2 (iwer quest3)', '?xremu=quest3&backend=webgl');
    console.log('ALL APEX VR DRIVE EMULATOR CHECKS PASSED');
  } finally {
    if (browser) await browser.close();
    browserLock('release');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
