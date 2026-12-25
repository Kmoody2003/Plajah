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
  // typed arrays of 64 KB and more, by the code that made them, counted while they are alive (workers and browser-made buffers are not seen)
  await page.addInitScript(() => { const live = new Map(), reg = new FinalizationRegistry(([k, n]) => { const e = live.get(k); if (e) { e[0] -= n; e[1]--; } });
    const site = () => { const l = (new Error().stack || '').split('\n').slice(3, 8).map((x) => x.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+\/(?:[^ )]*\/)?([^/?:)]+)[^:)]*(:\d+)(?::\d+)?\)?/, '$1$2')).filter((x) => !/chunk-|node_modules/.test(x)); return l.slice(0, 2).join(' < ') || 'three / library'; };
    for (const name of ['Float32Array', 'Uint32Array', 'Uint16Array', 'Uint8Array', 'Int16Array', 'Int32Array', 'Float64Array', 'Uint8ClampedArray', 'ArrayBuffer']) { const C = globalThis[name];
      globalThis[name] = new Proxy(C, { construct(t, args, nt) { const o = Reflect.construct(t, args, nt); const own = name === 'ArrayBuffer' || !(args[0] instanceof ArrayBuffer); if (own && o.byteLength >= 65536) { const k = site(); let e = live.get(k); if (!e) live.set(k, e = [0, 0]); e[0] += o.byteLength; e[1]++; reg.register(name === 'ArrayBuffer' ? o : o.buffer, [k, o.byteLength]); } return o; } }); }
    window.__liveArrays = () => [...live].filter(([, e]) => e[0] > 0).sort((a, b) => b[1][0] - a[1][0]).slice(0, 45).map(([k, e]) => `${String(Math.round(e[0] / 1048576)).padStart(6)} MB ${String(e[1]).padStart(6)}  ${k}`); });
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const el = document.getElementById('bootStage'); if (!window.regionViewer?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) === 0; });
  await page.evaluate(() => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit, xz = (q) => q.x !== undefined ? [q.x, q.z] : [q[0], q.at(-1)]; window.setTod?.('clear'); rv.wx?.setWeather?.('clear', false, true); rv.freeAt(xz(p[0]), xz(p[1])); });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  say('driving');
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 262144 });
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 600000, polling: 2000 }).catch(() => say('queue not finished'));
  await page.waitForTimeout(10000);
  await cdp.send('HeapProfiler.collectGarbage');
  const usage = await cdp.send('Runtime.getHeapUsage');
  say('heap ' + JSON.stringify(Object.fromEntries(Object.entries(usage).map(([k, v]) => [k, Math.round(v / 1048576)]))));
  const { profile } = await cdp.send('HeapProfiler.getSamplingProfile');
  const self = new Map(), incl = new Map(); let total = 0;
  const nm = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  const walk = (n, stack) => { const k = nm(n), own = n.selfSize, st = stack.includes(k) ? stack : [...stack, k]; total += own; self.set(k, (self.get(k) ?? 0) + own); let sum = own; for (const c of n.children ?? []) sum += walk(c, st); if (!stack.includes(k)) incl.set(k, (incl.get(k) ?? 0) + sum); return sum; };
  walk(profile.head, []);
  const mb = (v) => (v / 1048576).toFixed(0).padStart(6);
  console.log('LIVE, allocated after the start, MB total ' + mb(total));
  console.log('SELF'); for (const [k, v] of [...self].sort((x, y) => y[1] - x[1]).slice(0, 30)) console.log(mb(v), k);
  console.log('INCLUSIVE'); for (const [k, v] of [...incl].sort((x, y) => y[1] - x[1]).slice(0, 55)) console.log(mb(v), k);
  const tex = await page.evaluate(() => { const sc = window.regionViewer.scene, by = new Map(), seen = new Set();
    sc.traverse((o) => { for (const m of [].concat(o.material ?? [])) for (const [slot, v] of Object.entries(m)) if (v && v.isTexture && !seen.has(v.source)) { seen.add(v.source); const i = v.image, w = i?.width ?? 0, h = i?.height ?? 0, k = `${w}x${h} ${i?.constructor?.name ?? '?'} ${v.isCompressedTexture ? 'compressed' : ''}`; const e = by.get(k) ?? [0, 0]; e[0]++; e[1] += w * h * 4 * 1.33 / 1048576; by.set(k, e); } });
    return [...by].sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([k, e]) => `${String(e[0]).padStart(5)} x ${k.padEnd(34)} ${Math.round(e[1])} MB`); });
  console.log('LIVE TYPED ARRAYS by maker'); for (const l of await page.evaluate(() => window.__liveArrays())) console.log(l);
  console.log('TEXTURES by size'); for (const l of tex) console.log(' ', l);
} finally { await ctx?.close(); lock('release'); }
