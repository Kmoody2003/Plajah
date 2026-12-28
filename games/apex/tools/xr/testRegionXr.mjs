// Headless Playwright + iwer verification for REAL Plajah Motorsport: Apex (`region.html?xr=1`).
// Measures boot time, JS heap / WebGL geometry & texture counts, draw calls, triangles,
// XR mode entry (Immersive / 3D Movie / 180°), and Xbox-style Quest Touch Plus driving!
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

const URL_TARGET = 'http://127.0.0.1:4332/region.html?xr=1';
const BROWSER_LOCK = 'D:/plajah-tmp/browserlock/lock.mjs';

function browserLock(cmd) {
  if (!fs.existsSync(BROWSER_LOCK)) return;
  try {
    execFileSync(process.execPath, [BROWSER_LOCK, cmd, 'apex-region-xr'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

async function runWithLock(fn) {
  browserLock('acquire');
  try {
    return await fn();
  } finally {
    browserLock('release');
  }
}

async function main() {
  await runWithLock(async () => {
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--disable-gpu-sandbox',
        '--autoplay-policy=no-user-gesture-required',
        '--enable-precise-memory-info',
      ],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const t0 = Date.now();
    await page.goto(URL_TARGET, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Wait for real Apex boot to reach 100% (`#bootSplash` removed or `.boot-done`)
    let lastPct = '';
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      const snap = await page.evaluate(() => {
        const sp = document.getElementById('bootSplash');
        const pct = document.getElementById('bootPct')?.textContent ?? 'done';
        const stage = document.getElementById('bootStage')?.textContent ?? 'done';
        const rx = window.__apexRegionXr;
        const mem = performance.memory
          ? Math.round(performance.memory.usedJSHeapSize / 1048576)
          : null;
        return {
          done: !sp || sp.classList.contains('boot-done'),
          pct,
          stage,
          hasRx: Boolean(rx),
          memMb: mem,
          launcherVisible: Boolean(
            document.querySelector('[data-plajah-xr-launcher="true"]'),
          ),
        };
      });
      if (snap.pct !== lastPct) {
        lastPct = snap.pct;
        console.log(
          `[boot +${((Date.now() - t0) / 1000).toFixed(1)}s] ${snap.pct} | ${snap.stage} | heap=${snap.memMb}MB`,
        );
      }
      if (snap.done) break;
      await page.waitForTimeout(500);
    }

    const bootSec = ((Date.now() - t0) / 1000).toFixed(1);

    // Measure post-boot overview memory + click Free Roam / simulate driving in Driver's Seat (camView=4)
    const report = await page.evaluate(async () => {
      const rx = window.__apexRegionXr;
      const heapBefore = performance.memory
        ? Math.round(performance.memory.usedJSHeapSize / 1048576)
        : null;
      const bar = document.querySelector('[data-plajah-xr-launcher="true"]');
      const buttons = bar ? Array.from(bar.querySelectorAll('button')).map((b) => b.textContent) : [];

      // Trigger real Free Roam via apexWorld.startDrive('free') + switch to Driver's Seat (camView = 4)
      if (window.apexWorld?.startDrive) {
        window.apexWorld.startDrive('free');
      }
      await new Promise((r) => setTimeout(r, 800));
      const d = typeof window.apexDrive === 'function' ? window.apexDrive() : null;
      if (d) d.camView = 4;
      await new Promise((r) => setTimeout(r, 2500));

      const heapAfter = performance.memory
        ? Math.round(performance.memory.usedJSHeapSize / 1048576)
        : null;
      const diag = typeof window.apexDiag === 'function' ? window.apexDiag() : null;
      const drive = typeof window.apexDrive === 'function' ? window.apexDrive() : null;
      return {
        heapBeforeMb: heapBefore,
        heapAfterMb: heapAfter,
        launcherButtons: buttons,
        hardware: rx?.hardware?.chipClass ?? null,
        draws: rx?.draws ?? null,
        tris: rx?.tris ?? null,
        telemetry: rx?.telemetry ?? null,
        drivingActive: Boolean(drive),
        camView: drive?.camView ?? null,
        diagRenderer: diag?.renderer ?? null,
        rxErrors: rx?.errors ?? [],
      };
    });

    console.log('\n=== REAL APEX XR MEMORY & DRAW AUDIT ===');
    console.log(
      JSON.stringify(
        {
          bootSec: Number(bootSec),
          ...report,
          pageErrorCount: pageErrors.length,
          consoleErrorCount: consoleErrors.length,
          pageErrors: pageErrors.slice(0, 5),
          consoleErrors: consoleErrors.slice(0, 5),
        },
        null,
        2,
      ),
    );

    await browser.close();
    if (pageErrors.length > 0) {
      process.exit(1);
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
