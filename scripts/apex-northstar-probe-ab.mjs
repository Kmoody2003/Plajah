// pillar-1 A/B (docs/apex-elohim/north-star.md section 5), steady camera: per car pose the live probe off then on, scored against the reference;
// then an interleaved frame-time A/B at the first pose. Headless, muted, RTX. usage (repo root): APEX_URL=http://127.0.0.1:4377 [POSES=car-side-day,...] node scripts/apex-northstar-probe-ab.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
import {compare, toneStats} from './apex-tone.mjs';
const out = process.argv[2]; fs.mkdirSync(out, {recursive: true});
const REF = (process.env.REF_DIR || 'docs/apex-elohim/north-star-ref') + '/';
const L = (...a) => { const s = new Date().toISOString().slice(11, 19) + ' ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); fs.appendFileSync(out + '/run.log', s + '\n'); };
const ctx = await chromium.launchPersistentContext(process.env.PROFILE_DIR || 'D:/plajah-tmp/northstar/profile-wgpu', {channel: 'chromium', viewport: {width: 1920, height: 1080}, args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4377') + '/region.html?renderer=webgpu&tier=high&telemetry=off', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.refScenes, null, {timeout: 900000, polling: 1000}); L('loaded', {webgpuBackend: await page.evaluate(() => !!window.regionViewer.renderer.backend?.isWebGPUBackend)});
await page.evaluate(() => { window.cineJump?.(0); window.setTod('golden'); window.regionViewer.startDrive('free'); }); L('drive');
await page.waitForTimeout(30000);
await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/skip/i.test(b.textContent || '')) b.click(); });
const hide = () => page.addStyleTag({content: 'body > *:not(canvas):not(#app):not(#root) {visibility:hidden !important} canvas{visibility:visible !important} [class*="hud"],[class*="pt-"],[id*="hud"]{visibility:hidden !important}'}).catch(() => {});
const POSES = [['car-side-day', 't15.5', 'clear', [4.6, 1.0, 0.4], [0, 0.5, 0]], ['car-front34', 't36.5', 'golden', [2.9, 0.75, 3.6], [0, 0.55, 0.2]], ['car-rear34', 't38.0', 'golden', [-2.6, 0.55, -3.9], [0, 0.5, 0]]];
const setCam = (off, at) => page.evaluate(([off, at]) => { const R = window.regionViewer, car = R.drive().car; car.updateMatrixWorld(true); const w = (o) => { const v = car.position.clone().set(o[0], o[1], o[2]); car.localToWorld(v); return v; }; const c = w(off), a = w(at); R.cam(c.x, c.y, c.z, a.x, a.y, a.z); }, [off, at]);
const frameMs = () => page.evaluate(() => new Promise((res) => { const t = []; const t0 = performance.now(); let last = t0; const f = (now) => { t.push(now - last); last = now; if (t.length < 120 && now - t0 < 20000) requestAnimationFrame(f); else { t.shift(); t.sort((a, b) => a - b); const q = window.__seg; const med = (a) => { const b = a.slice(-100).sort((x, y) => x - y); return +(b[b.length >> 1] ?? 0).toFixed(1); }; res({med: +t[t.length >> 1].toFixed(1), p95: +t[Math.floor(t.length * 0.95)].toFixed(1), render: q ? med(q.render) : null}); } }; requestAnimationFrame(f); }));
const rows = [];
for (const [id, ref, tod, off, at] of POSES.filter((p) => !process.env.POSES || process.env.POSES.split(',').includes(p[0]))) {
  await page.evaluate((tod) => { window.setTod(tod); window.regionViewer.wx?.setWeather?.('clear', false, true); }, tod);
  for (const on of [false, true]) {
    await page.evaluate((on) => window.regionViewer.liveProbe(on), on);
    await setCam(off, at); await page.waitForTimeout(on ? 8000 : 5000); await setCam(off, at); await page.waitForTimeout(800);
    const file = `${out}/${id}${on ? '' : '__off'}.png`;
    await page.screenshot({path: file, timeout: 180000});
    const c = compare(await toneStats(REF + ref + '.png'), await toneStats(file));
    rows.push({id, on, tone: c.toneScore, detail: c.detailScore, d: c.deltas}); L(id, on ? 'on' : 'off', {tone: c.toneScore, detail: c.detailScore});
  }
}
// perf, last pose, interleaved, best median per mode
const runs = {off: [], on: []};
for (let k = 0; k < 6; k++) { const on = k % 2 === 1; await page.evaluate((on) => window.regionViewer.liveProbe(on), on); await page.waitForTimeout(3000); const m = await frameMs(); runs[on ? 'on' : 'off'].push(m); L('perf', on ? 'on' : 'off', m); }
fs.writeFileSync(out + '/report.json', JSON.stringify({rows, runs}, null, 1)); L('done');
await ctx.close();
