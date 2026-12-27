// node labs/viz-core/bench.mjs <out.json> [igpu|dgpu] [set] [from] [count] [secs]   (viz-core-lab server running)  W= H=
// Works in slices of 24 on fresh pages, saves after each, and stops at the time limit (default 55 s).
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';
const [out, gpu = 'igpu', set = 'shader', from = 0, count = 999, secs = 55] = process.argv.slice(2);
const T0 = Date.now(), left = () => secs * 1000 - (Date.now() - T0), rows = [], STEP = 24; let name = '';
// Optimus laptops ignore the low-power request, so the built-in GPU is picked by its adapter id.
const luid = gpu === 'igpu' && (process.env.LUID || execSync('powershell -NoProfile -Command "Get-ChildItem HKLM:\\SOFTWARE\\Microsoft\\DirectX | % { $p = Get-ItemProperty $_.PSPath; if ($p.Description -match \'Intel|Radeon.*Graphics\') { $p.AdapterLuid } }"').toString().trim().split(/\s+/).map(v => `0,${v}`)[+(process.env.PICK || 0)]);
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', gpu === 'dgpu' ? '--force_high_performance_gpu' : `--use-adapter-luid=${luid}`, '--window-size=700,500', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
let at = +from, end = at + +count, total = 1e9;
while (at < Math.min(end, total) && left() > 6000) {
  const p = await b.newPage({ viewport: null });
  // The engine asks for the strong GPU by name; on 'igpu' runs, ask for the built-in one instead.
  if (gpu === 'igpu') await p.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, a) { return g.call(this, k, /webgl/.test(k) ? { ...a, powerPreference: 'low-power' } : a); }; });
  await p.goto('http://127.0.0.1:3246/labs/viz-core/bench.html', { waitUntil: 'commit' });
  await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
  total = (await p.evaluate(() => window.catalog))[set];
  const r = await p.evaluate(a => window.run(...a), [set, at, Math.min(STEP, end - at), +(process.env.W || 1920), +(process.env.H || 1080), Math.min(20000, left() - 3000)]);
  name = r.gpu; rows.push(...r.rows); if (r.died) console.log('context lost at', r.died);
  at += r.rows.length + (r.died ? 1 : 0); fs.writeFileSync(out, JSON.stringify({ gpu: name, set, at, total, rows })); await p.close();
  if (!r.rows.length && !r.died) break;
}
await b.close();
const ok = rows.filter(x => x.ms >= 0), ms = ok.map(x => x.ms).sort((a, b) => a - b), over = k => ms.filter(x => x > k).length;
console.log(`${name}\n${set}: ${ok.length} measured up to ${at}/${total}, not built ${rows.length - ok.length}, median ${ms[ms.length >> 1]?.toFixed(1)} ms, over 16.7: ${over(16.7)}, over 8: ${over(8)}, ${((Date.now() - T0) / 1000).toFixed(0)} s`);
console.log(ok.sort((a, b) => b.ms - a.ms).slice(0, 16).map(x => `${x.ms.toFixed(1)} ${x.id}`).join(' | '));
console.log('slowest builds:', [...ok].sort((a, b) => b.build - a.build).slice(0, 8).map(x => `${Math.round(x.build)} ${x.id}`).join(' | '));
