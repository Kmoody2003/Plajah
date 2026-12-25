// games/apex/tools/perf/loadWatch.mjs
//
// When is the world whole? Parks the car on the circuit's first straight as soon as the splash lifts and, every few seconds, notes what the build
// queue is on, how many shaders wait and how many street trees are placed and drawn, with a small picture. The end is the first moment nothing waits.
//   node games/apex/tools/perf/loadWatch.mjs <tag> [query] [--outDir=D:/plajah-tmp/perf/load] [--secs=200] [--every=12]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag = 'load', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const outDir = path.join(flags.outDir ?? 'D:/plajah-tmp/perf/load', tag), LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-load-' + tag], { stdio: 'ignore' });
fs.mkdirSync(outDir, { recursive: true }); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(300000); let t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(4);
  page.on('console', (m) => { if (/streetscape|forest|trees|failed|unavailable/i.test(m.text()) && !/__dev/.test(m.text())) console.log(`${at()}s  log: ${m.text().slice(0, 170)}`); }); page.on('pageerror', (e) => console.log('page error ' + e.message));
  await page.goto(`http://127.0.0.1:4333/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer; return Boolean(v?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent); }, undefined, { polling: 500 });
  console.log(`${at()}s  splash lifted`); const from = Date.now();
  await page.evaluate(() => { const p = window.coursePaths().ironport_grand_circuit; window.regionViewer.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]); window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; f(); });
  const cdp = await ctx.newCDPSession(page); let last = 0, lastT = Date.now();
  while (Date.now() - from < Number(flags.secs ?? 200) * 1000) {
    await page.waitForTimeout(Number(flags.every ?? 12) * 1000 - 1500);
    const r = await page.evaluate(() => { const rv = window.regionViewer, b = rv.asyncBuilds?.() ?? {}, sc = rv.scene?.getObjectByName('scape'); let inst = 0, vis = 0; sc?.traverse((o) => { if (o.isInstancedMesh) { inst++; let v = true; for (let n = o; n; n = n.parent) v &&= n.visible; vis += v; } });
      return { step: performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')).at(-1)?.name.slice(10), waiting: b.pending, queued: b.queued, built: b.done, failed: b.failed, startMs: Math.round(b.startMs ?? 0), scape: `${vis}/${inst}`, f: window.__f, tc: window.texCompress?.packed }; });
    const now = Date.now(); console.log(`${at()}s  ${((r.f - last) / ((now - lastT) / 1000)).toFixed(1)} fps  ${JSON.stringify(r)}`); last = r.f; lastT = now;
    const s = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 60, clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 0.33 } }).catch(() => null); if (s) fs.writeFileSync(path.join(outDir, at().trim().padStart(4, '0') + '.jpg'), Buffer.from(s.data, 'base64'));
  }
} finally { await ctx?.close().catch(() => {}); lock('release'); }
