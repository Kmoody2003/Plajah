// games/apex/tools/perf/allocTop.mjs
//
// Who allocates memory every frame? The garbage collector took 35% of the main thread at circuit-66 (2026-12-23), more than drawing did.
// Samples allocations for a few seconds at fixed spots once the city has settled and lists bytes per second by function.
//   node games/apex/tools/perf/allocTop.mjs <tag> [query] [--url=http://127.0.0.1:4333] [--outDir=D:/plajah-tmp/perf] [--spots=circuit-66,hero-block] [--seconds=8]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'alloc', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf', seconds = Number(flags.seconds ?? 8);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-alloc-' + tag], { stdio: 'inherit' });
const SPOTS = [{ id: 'circuit-66', path: 0.66 }, { id: 'hero-block', at: [7020.1, -15.9], to: [7007.2, 15.6], h: 4.8 }].filter((s) => !flags.spots || flags.spots.split(',').includes(s.id));
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const el = document.getElementById('bootStage'); if (!window.regionViewer?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) === 0; });
  await page.evaluate(() => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit, xz = (q) => q.x !== undefined ? [q.x, q.z] : [q[0], q.at(-1)]; window.setTod?.('clear'); rv.wx?.setWeather?.('clear', false, true); rv.freeAt(xz(p[0]), xz(p[1])); });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  say('driving');
  const cdp = await ctx.newCDPSession(page);
  for (const s of SPOTS) {
    await page.evaluate((s) => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit, xz = (q) => q.x !== undefined ? [q.x, q.z] : [q[0], q.at(-1)];
      const i = s.path !== undefined ? Math.floor(s.path * p.length) : 0, a = s.at ?? xz(p[i]), t = s.to ?? xz(p[(i + 14) % p.length]), g = (x, z) => rv.meshH ? rv.meshH(x, z) : rv.groundH(x, z);
      rv.cam(a[0], g(a[0], a[1]) + (s.h ?? 4), a[1], t[0], g(t[0], t[1]) + 2, t[1]); }, s);
    // settled = the city's object count and the shader builds have stood still for 12 s
    await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); let n = 0; window.regionViewer.scene.traverse(() => n++); const w = window.__w ??= {}; if (n !== w.n || (b && b.pending + b.queued > 0)) { w.n = n; w.t = performance.now(); } return performance.now() - w.t > 12000; }, undefined, { timeout: 420000, polling: 1000 }).catch(() => say(s.id + ': never settled'));
    await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const frame = await page.evaluate((ms) => new Promise((res) => { const g = []; let l = performance.now(); const t = l, f = () => { const n = performance.now(); g.push(n - l); l = n; if (n - t < ms) requestAnimationFrame(f); else { g.sort((a, b) => a - b); res({ median: g[g.length >> 1], frames: g.length }); } }; requestAnimationFrame(f); }), seconds * 1000);
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const self = new Map(), incl = new Map(); let total = 0;
    const walk = (n, chain) => { const u = n.callFrame.url.split('/').pop().split('?')[0], k = `${n.callFrame.functionName || '(anon)'} ${u}:${n.callFrame.lineNumber + 1}`, c = chain.includes(k) ? chain : [...chain, k];
      if (n.selfSize) { total += n.selfSize; self.set(k, (self.get(k) ?? 0) + n.selfSize); for (const q of c) incl.set(q, (incl.get(q) ?? 0) + n.selfSize); }
      for (const ch of n.children ?? []) walk(ch, c); };
    walk(profile.head, []);
    const mb = (b) => (b / seconds / 1e6).toFixed(2).padStart(7);
    say(`${s.id}: frame ${frame.median.toFixed(1)} ms, ${mb(total)} MB allocated per second (${(total / frame.frames / 1e3).toFixed(0)} KB a frame)`);
    console.log('  by the function that allocates:'); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`   ${mb(v)} MB/s  ${k}`);
    console.log('  including what it calls:'); for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`   ${mb(v)} MB/s  ${k}`);
    fs.writeFileSync(`${outDir}/${tag}-${s.id}.heapprofile`, JSON.stringify(profile));
  }
} finally { await ctx?.close(); lock('release'); }
