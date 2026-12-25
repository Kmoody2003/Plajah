// Frame budget: fails when an Ironport race asks the CPU for more work per frame than it should.
//
//   node games/apex/tools/perf/frameBudget.mjs [url]        (default http://127.0.0.1:4333, the apex-steady dev server; about 2.5 minutes, WebGPU)
//
// It counts work (draws, uploads), never milliseconds: the counts are the same on a busy laptop and an idle one, and each one is main-thread time.
// Every line of the budget is there because it once went wrong (2026-12-22: rivals at 80 draws each were three quarters of the scene). When a change
// really needs more, raise the number here in the same commit, so the cost is seen in review.
import pw from 'playwright';
import { readFileSync } from 'node:fs';
const budget = JSON.parse(readFileSync(new URL('./frameBudget.json', import.meta.url), 'utf8'));
const base = process.argv[2] ?? 'http://127.0.0.1:4333';
const browser = await pw.chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(240000);
  await page.goto(`${base}/region.html?intro=off&renderer=webgpu&telemetry=off`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length);
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.regionViewer.startDrive('ironport_grand_circuit'));
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.postMessage({ type: 'plajah.tutorial.skip' }, '*'));
  await page.waitForFunction(() => { window.plajahPlaythrough?.skip?.(); const d = window.regionViewer.drive(); return d && d.lock <= 0 && d.readyHold <= 0; }, null, { polling: 250 });
  await page.waitForTimeout(3000);
  const got = await page.evaluate(async () => {
    const rv = window.regionViewer, R = rv.renderer, nodes = R._nodes, needs = nodes.needsRefresh, raf = () => new Promise((r) => requestAnimationFrame(r));
    const ai = rv.scene.getObjectByName('ai-cars').children, owner = (o) => { while (o && !ai.includes(o)) o = o.parent; return o; };
    if (!R.backend?.isWebGPUBackend) return { error: 'not running on WebGPU' };
    const frames = [];
    let seen = new Set();
    nodes.needsRefresh = function (ro) { if (!R._renderObjectFunction && R._mrt) seen.add(ro); return needs.call(this, ro); };
    await raf(); await raf();
    for (let i = 0; i < 12; i++) {
      seen = new Set(); const a = rv.arena(); await raf(); const b = rv.arena(), per = new Map(ai.map((c) => [c, 0]));
      for (const ro of seen) { const c = owner(ro.object); if (c) per.set(c, per.get(c) + 1); }
      frames.push({ sceneDraws: seen.size, drawsPerRival: Math.max(0, ...per.values()), rivalDraws: [...per.values()].reduce((x, y) => x + y, 0), uniformUpdates: b.updates - a.updates });
    }
    nodes.needsRefresh = needs;
    const mid = (k) => frames.map((f) => f[k]).sort((x, y) => x - y)[frames.length >> 1];
    return { rivals: ai.length, sceneDraws: mid('sceneDraws'), drawsPerRival: mid('drawsPerRival'), rivalDraws: mid('rivalDraws'), uniformUpdates: mid('uniformUpdates') };
  });
  if (got.error || !got.rivals || !got.rivalDraws) { console.log('cannot measure:', JSON.stringify(got)); bad = 1; }
  else for (const [k, max] of Object.entries(budget)) {
    const over = !(got[k] <= max); if (over) bad = 1;
    console.log(`${over ? 'OVER' : ' ok '}  ${k.padEnd(16)} ${String(got[k]).padStart(6)}  budget ${max}`);
  }
} catch (e) { console.log('could not run:', e.message); bad = 1; } finally { await browser.close(); }
process.exit(bad);
