// games/apex/tools/perf/builderCost.mjs
//
// What do the world's builders cost the game thread? Loads the world, parks on the circuit, records a CPU profile until the woods stand (or --secs) and adds up,
// for each function named, the time it was anywhere on the stack. Ratios within one run are sound; runs on a busy laptop differ up to 3x.
//   node games/apex/tools/perf/builderCost.mjs <tag> [query] [--port=4393] [--secs=150] [--fns=buildForest,vegOk]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag = 'cost', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const FNS = (flags.fns ?? 'planForest,plantForest,stepLevel,startCompiledWoods,buildForest,filterSliced,vegOk,growable,grassOk,addTreeCards,mkTrees,EzTreeField,makeVariants,getBotanicalLeafPbrMaps,addSolidCylinder,addBreakable,genCell,finishHalf,rebuild,buildVerges,buildCurbs,buildDistrictStreets,buildTownExtrasAsync,buildLandscapes,regionJson,json,prebuildSurfGrid').split(',');
const outDir = 'D:/plajah-tmp/perf/builders', LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-cost-' + tag], { stdio: 'ignore' });
fs.mkdirSync(outDir, { recursive: true }); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1600, height: 900 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(180000); const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(4);
  page.on('console', (m) => { if (/apex grid|forest|verge trees|world pack|failed|unavailable/i.test(m.text())) console.log(`${at()}s  ${m.text().slice(0, 190)}`); }); page.on('pageerror', (e) => console.log('page error ' + e.message));
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer; return Boolean(v?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent); }, undefined, { polling: 500 });
  console.log(`${at()}s  splash lifted`); const splash = await page.evaluate(() => Math.round(performance.now() / 100) / 10);
  const cdp = await ctx.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start');
  await page.evaluate(() => { const p = window.coursePaths().ironport_grand_circuit; window.regionViewer.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]); window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; f(); });
  const from = Date.now(), until = flags.until ?? 'forest';
  while (Date.now() - from < Number(flags.secs ?? 150) * 1000) {
    await page.waitForTimeout(1000);
    if (await page.evaluate((id) => { const m = performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')).map((x) => x.name.slice(10)), i = m.indexOf(id); return i >= 0 && i < m.length - 1; }, until)) break;
  }
  await page.waitForTimeout(3000);
  const woods = await page.evaluate(() => { const g = (n) => performance.getEntriesByName(n).at(-1)?.startTime; return { start: g('apex-woods:start'), end: g('apex-woods:end'), now: performance.now(), trees: window.regionViewer.treesNear(0, 0, 40000).length }; });
  const wall = (Date.now() - from) / 1000, frames = await page.evaluate(() => window.__f), { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const own = new Map(); profile.samples.forEach((id, i) => own.set(id, (own.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000));
  const sum = Object.fromEntries(FNS.map((f) => [f, 0])); let busy = 0;
  for (const [id, ms] of own) { const seen = new Set(); let leaf = byId.get(id).callFrame.functionName; if (leaf !== '(idle)') busy += ms; for (let n = id; n !== undefined; n = parent.get(n)) seen.add(byId.get(n).callFrame.functionName.split('.').pop().replace(/^async /, '')); for (const f of FNS) if (seen.has(f)) sum[f] += ms; }
  const out = { tag, query, splashS: splash, woods, wallS: +wall.toFixed(1), frames, busyS: +(busy / 1000).toFixed(1), ms: Object.fromEntries(Object.entries(sum).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v)])) };
  fs.writeFileSync(path.join(outDir, tag + '.json'), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
