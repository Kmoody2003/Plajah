// games/apex/tools/perf/woodsShots.mjs: the woods from the same places, planted live and from the compiled level, once the forest step is over.
//   node games/apex/tools/perf/woodsShots.mjs <tag> [query] [--port=4393]        pictures + every tree's place in D:/plajah-tmp/perf/woods/<tag>
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag, query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const outDir = path.join('D:/plajah-tmp/perf/woods', tag), LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'apex-woods-' + tag], { stdio: 'ignore' });
fs.mkdirSync(outDir, { recursive: true }); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1600, height: 900 }, timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(240000); const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
  page.on('console', (m) => { if (/world pack|verge trees|forest|catch|GPUValidation|failed/i.test(m.text())) console.log(at(), m.text().slice(0, 260)); }); page.on('pageerror', (e) => console.log('page error ' + e.message));
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer; return Boolean(v?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent); }, undefined, { polling: 500 }); console.log(at(), 'splash lifted');
  const C = JSON.parse(fs.readFileSync('public/games/apex/region/region.json', 'utf8')).circuits, of = (id, f) => { const a = C[id].xz, i = Math.floor(a.length * f); return [a[i], a[(i + 1) % a.length]]; };
  const spots = { rally: of('pinewood_rally_stage', 0.3), cliff: of('great_lakes_cliff_raceway', 0.6), circuit: of('ironport_grand_circuit', 0) };
  await page.evaluate((s) => window.regionViewer.freeAt(...s), spots.rally);
  if (flags.early) for (const s of [2, 6]) { await page.waitForTimeout(s === 2 ? 2000 : 4000); const c = await ctx.newCDPSession(page), g = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(path.join(outDir, `early-${s}s.jpg`), Buffer.from(g.data, 'base64')); }
  await page.waitForFunction(() => { const m = performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')).map((x) => x.name.slice(10)), i = m.indexOf('forest'); return i >= 0 && i < m.length - 1; }, undefined, { polling: 1000 });
  await page.waitForFunction(() => /[?&]worldpack=0/.test(location.search) || performance.getEntriesByName('apex-woods:end').length, undefined, { polling: 500 });
  const trees = await page.evaluate(() => window.regionViewer.treesNear(0, 0, 40000).map((t) => [t.x, t.z, t.conifer ? 1 : 0, +t.h.toFixed(4)])); fs.writeFileSync(path.join(outDir, 'trees.json'), JSON.stringify(trees)); console.log(at(), 'trees', trees.length);
  if (flags.audit) { await page.waitForFunction(() => window.regionViewer.worldDone(), undefined, { polling: 1000 }); console.log(at(), 'whole world: trees standing where none may', JSON.stringify(await page.evaluate(() => { const bad = window.regionViewer.treesNear(0, 0, 40000).filter((t) => !window.apexVegOk(t.x, t.z, 1)); return { n: bad.length, some: bad.slice(0, 5).map((t) => [t.x, t.z]) }; }))); }
  const cdp = await ctx.newCDPSession(page);
  for (const [n, s] of Object.entries(spots)) { await page.evaluate((q) => window.regionViewer.freeAt(...q), s); await page.waitForTimeout(9000); const g = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); fs.writeFileSync(path.join(outDir, n + '.jpg'), Buffer.from(g.data, 'base64')); }
} finally { await ctx?.close().catch(() => {}); lock('release'); }
