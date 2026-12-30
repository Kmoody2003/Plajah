// games/apex/tools/perf/shaderCensus.mjs: every pipeline the page asks the graphics card for: when, how long the driver took, how much of the shader text is the same in every run.
//   node games/apex/tools/perf/shaderCensus.mjs <tag> [query] [--port=] [--path=] [--secs=40] [--profile]
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag, query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'apex-census-' + tag], { stdio: 'ignore' }), out = 'D:/plajah-tmp/perf/shaders'; fs.mkdirSync(out, { recursive: true });
const [ax, az, bx, bz] = (flags.at ?? '6316.3,934.5,6245.6,841.1').split(',').map(Number); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1600, height: 900 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(240000); page.on('pageerror', (e) => console.log('page error', e.message));
  await page.addInitScript(() => {
    const C = window.census = { list: [], phase: 'boot' }, D = GPUDevice.prototype, text = new WeakMap(), layouts = new WeakMap();
    const mod = D.createShaderModule; D.createShaderModule = function (d) { const m = mod.call(this, d); text.set(m, d.code); return m; };
    const bgl = D.createBindGroupLayout; D.createBindGroupLayout = function (d) { const l = bgl.call(this, d); layouts.set(l, JSON.stringify([...d.entries])); return l; };
    const note = (d, sync) => { const e = { t: performance.now(), phase: C.phase, sync, label: d.label, v: text.get(d.vertex.module), f: d.fragment && text.get(d.fragment.module), layout: typeof d.layout, state: JSON.stringify([d.vertex.buffers, d.fragment?.targets, d.primitive, d.depthStencil, d.multisample]), ms: 0 }; C.list.push(e); return e; };
    const a = D.createRenderPipelineAsync; D.createRenderPipelineAsync = function (d) { const e = note(d, false), t = performance.now(), p = a.call(this, d); p.finally(() => { e.ms = performance.now() - t; }).catch(() => {}); return p; };
    const s = D.createRenderPipeline; D.createRenderPipeline = function (d) { const e = note(d, true), t = performance.now(), p = s.call(this, d); e.ms = performance.now() - t; return p; };
  });
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}${flags.path ?? ''}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('bootStage')?.offsetParent && performance.getEntriesByName('apex-step:isle').length, undefined, { polling: 1000 });
  const cdp = await ctx.newCDPSession(page); if ('profile' in flags) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start'); }
  await page.evaluate(([a, b, c, d]) => { window.census.phase = 'drive'; window.census.f = 0; const r = () => { window.census.f++; requestAnimationFrame(r); }; r(); window.regionViewer.freeAt([a, b], [c, d]); }, [ax, az, bx, bz]);
  await page.waitForTimeout(Number(flags.secs ?? 40) * 1000);
  if ('profile' in flags) { const { profile } = await cdp.send('Profiler.stop'); const self = new Map(), by = new Map(profile.nodes.map((n) => [n.id, n])), total = new Map(), parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    profile.samples.forEach((id, i) => { const ms = profile.timeDeltas[i] / 1000, seen = new Set(); let n = by.get(id); self.set(n.callFrame.functionName, (self.get(n.callFrame.functionName) ?? 0) + ms); for (let q = id; q; q = parent.get(q)) { const f = by.get(q).callFrame.functionName; if (!seen.has(f)) { seen.add(f); total.set(f, (total.get(f) ?? 0) + ms); } } });
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([f, ms]) => `${f || '(anonymous)'} ${Math.round(ms)}`).join(', '); console.log('self:', top(self, 22)); console.log('total:', top(total, 60)); }
  const { list, f, now } = await page.evaluate(() => ({ list: window.census.list, f: window.census.f, now: performance.now() })); fs.writeFileSync(`${out}/${tag}.json`, JSON.stringify(list));
  for (const ph of ['boot', 'drive']) { const l = list.filter((e) => e.phase === ph), m = l.map((e) => e.ms).sort((a, b) => a - b); console.log(ph, l.length, 'pipelines,', l.filter((e) => e.sync).length, 'in the frame taking', Math.round(l.filter((e) => e.sync).reduce((s, e) => s + e.ms, 0)), 'ms; driver median', Math.round(m[m.length >> 1] ?? 0), 'longest', Math.round(m.at(-1) ?? 0), 'ms'); }
  console.log('frames after arriving', f);
} finally { await ctx?.close().catch(() => {}); lock('release'); }
