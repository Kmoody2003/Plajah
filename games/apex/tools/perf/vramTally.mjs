// games/apex/tools/perf/vramTally.mjs
//
// How much graphics memory the game asks for: every WebGPU texture and buffer still alive, once the splash lifts and once the build queue is empty,
// with the largest kinds. Counts requests, so it is right even when the card is full or shared with another program.
//   node games/apex/tools/perf/vramTally.mjs <tag> [query] [--outDir=D:/plajah-tmp/perf/vram] [--top=22] [--names: the picture files] [--reload: does a reload give the memory back]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'vram', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const outDir = flags.outDir ?? 'D:/plajah-tmp/perf/vram', LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-vram-' + tag], { stdio: 'ignore' });
fs.mkdirSync(outDir, { recursive: true }); lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = new Map(), t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  const err = (s) => errors.set(s.slice(0, 260), (errors.get(s.slice(0, 260)) ?? 0) + 1);
  page.on('pageerror', (e) => err('page: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || /out of memory|device.*lost/i.test(m.text())) err(m.text()); }); page.on('requestfailed', (r) => err('failed ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) err(r.status() + ' ' + r.url()); });
  await page.addInitScript(() => {
    if (!window.GPUDevice) return;
    const live = window.__vram = new Map(); let n = 0; const ids = new WeakMap(), gone = new FinalizationRegistry((id) => live.delete(id));
    const BPP = (f) => /^bc(1|4)/.test(f) ? 0.5 : /^bc/.test(f) ? 1 : /32float|32uint|32sint/.test(f) ? (/^rgba/.test(f) ? 16 : /^rg32/.test(f) ? 8 : 4) : /16/.test(f) ? (/^rgba/.test(f) ? 8 : /^rg16/.test(f) ? 4 : 2) : /^r8/.test(f) ? 1 : /^rg8/.test(f) ? 2 : 4;
    // which file a picture on the card came from: fetch -> blob -> bitmap (or <img>) -> copy
    const src = new WeakMap(), nameOf = (o) => src.get(o) ?? (o?.currentSrc || o?.src || '');
    const BL = Response.prototype.blob; Response.prototype.blob = async function () { const b = await BL.call(this); src.set(b, this.url); return b; };
    const CB = window.createImageBitmap; window.createImageBitmap = async function (x, ...a) { const b = await CB.call(window, x, ...a); src.set(b, nameOf(x)); return b; };
    const CP = GPUQueue.prototype.copyExternalImageToTexture; GPUQueue.prototype.copyExternalImageToTexture = function (a, b, c) { const r = live.get(ids.get(b.texture)); if (r && !r.n) r.n = (nameOf(a.source) || a.source?.constructor?.name || '?').split('/').slice(-3).join('/').split('?')[0]; return CP.call(this, a, b, c); };
    const add = (o, rec) => { ids.set(o, ++n); live.set(n, rec); gone.register(o, n); return o; };
    const T = GPUDevice.prototype.createTexture, B = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createTexture = function (d) { const t = T.call(this, d); let b = 0; for (let m = 0; m < t.mipLevelCount; m++) b += Math.max(1, t.width >> m) * Math.max(1, t.height >> m); 
      return add(t, { k: `tex ${(d.label || '').replace(/[0-9a-f-]{20,}|\d+/g, '#').slice(0, 40)} ${t.width}x${t.height}x${t.depthOrArrayLayers} ${t.format}${t.mipLevelCount > 1 ? ' mips' : ''}`, b: b * t.depthOrArrayLayers * t.sampleCount * BPP(t.format), t: 1 }); };
    GPUDevice.prototype.createBuffer = function (d) { const b = B.call(this, d); return add(b, { k: `buf ${(d.label || '').replace(/\d+/g, '#').slice(0, 50)}`, b: b.size, t: 0 }); };
    for (const P of [GPUTexture, GPUBuffer]) { const D = P.prototype.destroy; P.prototype.destroy = function () { live.delete(ids.get(this)); return D.call(this); }; }
    window.__vramNames = () => { const m = new Map(); for (const x of live.values()) if (x.n && x.b > 3e6) { const e = m.get(x.n) ?? [0, 0]; e[0] += x.b; e[1]++; m.set(x.n, e); } return [...m].sort((a, b) => b[1][0] - a[1][0]); };
  });
  const tally = async (label) => {
    const r = await page.evaluate(() => { const by = new Map(); let tex = 0, buf = 0; for (const x of window.__vram.values()) { if (x.t) tex += x.b; else buf += x.b; const e = by.get(x.k) ?? [0, 0]; e[0] += x.b; e[1]++; by.set(x.k, e); }
      return { tex, buf, heap: performance.memory.usedJSHeapSize, by: [...by].sort((a, b) => b[1][0] - a[1][0]) }; });
    const mb = (b) => Math.round(b / 1048576); say(`${label}: ${mb(r.tex + r.buf)} MB on the card (textures ${mb(r.tex)}, buffers ${mb(r.buf)}), page heap ${mb(r.heap)} MB`); return r; };
  // what the driver really holds for this browser, and the page's own memory
  const held = (label) => { try { const o = execFileSync('powershell', ['-NoProfile', '-Command', `$k=@{}; Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ? { $_.CommandLine -like '*profile-tally*' } | % { $k[[int]$_.ProcessId]=1 }; $s=(Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage','\\GPU Process Memory(*)\\Shared Usage' -ErrorAction SilentlyContinue).CounterSamples | ? { $k[[int]([regex]::Match($_.InstanceName,'pid_(\\d+)').Groups[1].Value)] }; "card {0:n0} MB, shared {1:n0} MB" -f (($s | ? Path -like '*dedicated*' | Measure-Object CookedValue -Sum).Sum/1MB),(($s | ? Path -like '*shared usage' | Measure-Object CookedValue -Sum).Sum/1MB)`]).toString().trim(); say(`${label}: Windows says ${o}`); } catch (e) { say('no counter ' + e.message.slice(0, 80)); } };
  await page.goto(`http://127.0.0.1:4333/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer; return Boolean(v?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent); }, undefined, { timeout: 240000, polling: 1000 });
  await tally('splash lifted'); held('splash lifted');
  await page.evaluate(() => { const p = window.coursePaths().ironport_grand_circuit; window.regionViewer.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]); });
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 200000, polling: 2000 }).catch(() => say('build queue NOT finished after 200 s'));
  await page.waitForTimeout(12000);
  const r = await tally('world built'); held('world built');
  if ('names' in flags) for (const [k, [b, c]] of (await page.evaluate(() => window.__vramNames())).slice(0, 70)) console.log(`   ${String(Math.round(b / 1048576)).padStart(5)} MB  ${c} x  ${k}`);
  for (const [k, [b, c]] of r.by.slice(0, Number(flags.top ?? 22))) console.log(`   ${String(Math.round(b / 1048576)).padStart(5)} MB  ${String(c).padStart(6)} x  ${k}`);
  console.log('packed ' + JSON.stringify(await page.evaluate(() => ({ ...window.texCompress, pj: window.pjCity?.stats && { pictures: window.pjCity.stats.pictures, refused: window.pjCity.stats.picturesRefused, lost: window.pjCity.stats.lost } }))));
  console.log('steps ' + (await page.evaluate(() => performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')).map((x) => x.name.slice(10) + '@' + Math.round(x.startTime / 1000)))).join(' '));
  await page.screenshot({ path: path.join(outDir, tag + '.png'), timeout: 60000 }).catch((e) => say('no picture: ' + e.message.slice(0, 80)));
  for (const [e, c] of [...errors].slice(0, 12)) console.log(`error x${c}: ${e}`);
  if ('infra' in flags) {                                                  // the browser's own account of its graphics process
    const cdp = await ctx.browser()?.newBrowserCDPSession().catch(() => null) ?? await ctx.newCDPSession(page), ev = [];
    cdp.on('Tracing.dataCollected', (d) => ev.push(...d.value)); const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } });
    await cdp.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' }).catch((e) => say('dump: ' + e.message)); await cdp.send('Tracing.end'); await done;
    for (const e of ev.filter((x) => x.ph === 'v' && x.args?.dumps?.allocators)) { const A = Object.entries(e.args.dumps.allocators).map(([k, v]) => [k, parseInt(v.attrs?.size?.value ?? '0', 16) / 1048576]).filter(([k, m]) => m > 40 && /gpu|dawn|skia|shared|cc\/|canvas|media|image/i.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 26); if (A.length) console.log(`process ${e.pid}\n` + A.map(([k, m]) => `   ${String(Math.round(m)).padStart(6)} MB  ${k}`).join('\n')); }
  }
  if ('reload' in flags) { await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3000); held('3 s after a reload'); await page.waitForTimeout(12000); held('15 s after a reload'); }
  fs.writeFileSync(path.join(outDir, tag + '.json'), JSON.stringify(r));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
