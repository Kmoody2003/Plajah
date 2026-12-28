// node labs/stage-output-smooth/same.mjs [part/of]  -> looks whose brightness or contrast changes with size
import { chromium } from 'playwright';
const [part, of] = (process.argv[2] || '1/1').split('/').map(Number), only = new RegExp(process.env.ONLY || '.'), end = Date.now() + Number(process.env.SECS || 95) * 1000;
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--window-size=500,300', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
const p = await b.newPage({ viewport: null }); p.on('pageerror', e => console.log(e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 200))); await p.goto('http://127.0.0.1:3212/labs/stage-output-smooth/same.html', { waitUntil: 'commit' }); await p.waitForFunction(() => window.ready, null, { timeout: 20000 });
const list = (await p.evaluate(() => window.modes)).filter(m => only.test(m)).filter((_, i) => i % of === part - 1).slice(Number(process.env.FROM || 0)); let n = 0; const skipped = [];
for (const m of list) { if (Date.now() > end) break; n++; const r = await p.evaluate(m => window.compare(m[0], m[1]), [m, !!process.env.TWICE]); if (!r.a) { skipped.push(`${m}(${r.p})`); continue; }
  const far = (u, v) => Math.abs(u - v) > 3 && Math.abs(u - v) / Math.max(u, v) > 0.15; if (far(r.a[0], r.b[0]) || far(r.a[1], r.b[1]) || process.env.ALL) console.log(r.mode, r.p, r.a.join('/'), '->', r.b.join('/')); }
console.log(`${n} of ${list.length} checked; no picture: ${skipped.join(' ')}`); await b.close();
