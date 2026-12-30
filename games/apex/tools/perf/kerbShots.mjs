// games/apex/tools/perf/kerbShots.mjs: the kerbs, walks, parked cars and dressing, built live or brought in from the compiled level: the same places photographed and the
// same things counted, once the town stands.   node games/apex/tools/perf/kerbShots.mjs <tag> [query] [--port=4393]
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag, query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'apex-kerbs-' + tag], { stdio: 'ignore' }), out = 'D:/plajah-tmp/perf/kerbs/' + tag; fs.mkdirSync(out, { recursive: true }); lock('acquire'); let ctx;
const SPOTS = { downtown: [[6316.3, 934.5], [6245.6, 841.1]], hood: [[7619.7, -615.4], [7489.2, -690.8]], autumn: [[7700, 2097.6], [7767, 2129.5]], court: [[7261, 1990], [7261, 1960]], port: [[-5664.2, 7472], [-5659.2, 7472.8]], hero: [[7020, -16], [7007, 16]] };
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1600, height: 900 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0) + 's'; page.setDefaultTimeout(240000); page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => { if (/world pack|curbs \d|parked cars|reference dressing|town sidewalks|district streets|\[level\]/.test(m.text())) console.log(at(), m.text().slice(0, 260)); });
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}${flags.path ?? ''}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:isle').length && !document.getElementById('bootStage')?.offsetParent, undefined, { polling: 1000 });
  if (!/worldpack=0/.test(query)) await page.waitForFunction(() => ['kerbs', 'walks', 'town'].every((n) => performance.getEntriesByName('apex-level:' + n).length), undefined, { polling: 500 });
  console.log(at(), JSON.stringify(await page.evaluate(() => ({ curbs: window.curbRange?.stats, pj: (({ curbs, taken, lost, refused }) => ({ curbs, taken, lost, refused }))(window.pjCity?.stats ?? {}), streets: window.pjCity?.streets.renderer.stats }))));
  await page.waitForFunction(() => window.regionViewer.worldDone(), undefined, { polling: 1000 }); console.log(at(), 'whole world'); await page.waitForTimeout(Number(flags.settle ?? 0) * 1000); if (flags.only) for (const k of Object.keys(SPOTS)) if (!flags.only.split(',').includes(k)) delete SPOTS[k];
  for (const [n, s] of Object.entries(SPOTS)) { await page.evaluate((q) => window.regionViewer.freeAt(...q), s); await page.waitForTimeout(Number(flags.hold ?? 6) * 1000); fs.writeFileSync(`${out}/${n}.jpg`, await page.screenshot({ type: 'jpeg', quality: 88 })); }
  console.log(at(), 'done');
} finally { await ctx?.close().catch(() => {}); lock('release'); }
