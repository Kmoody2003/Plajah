// The Mill Road showcase stretch (?stretch=1, games/apex/src/showcaseStretch.ts): the same cameras with and without it, on the RTX (WebGPU, ?tier=high).
// Headless and muted. usage (repo root): APEX_URL=http://127.0.0.1:4333 node scripts/apex-stretch-shots.mjs outDir [--extra "&stretch=1"] [--only id,id] [--tod clear]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import {toneStats} from './apex-tone.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(args[0]); fs.mkdirSync(out, {recursive: true});
const EXTRA = flag('--extra', ''), only = flag('--only', '').split(',').filter(Boolean), TOD = flag('--tod', 'clear');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)));
const roads = JSON.parse(fs.readFileSync('public/games/apex/region/scenic_roads.json', 'utf8')).roads;
const mill = roads.find((r) => r.name === 'Mill Road'), n = mill.xz.length;
// a station on the road: [fraction along it, metres to the left of the centreline, camera height, look-ahead metres, look height]
const SHOTS = [
  ['chase-low', 0.12, -1.7, 2.1, 40, 0.8], ['chase-mid', 0.38, -1.7, 2.1, 40, 0.8], ['chase-high', 0.66, -1.7, 2.1, 40, 0.8], ['chase-top', 0.86, -1.7, 2.1, 40, 0.8],
  ['verge', 0.30, 4.6, 0.75, 9, 0.1], ['shoulder', 0.55, -2.6, 1.1, 7, -0.2], ['wide', 0.45, 16, 9, 90, 0],
];
const at = (f, left, ahead = 0) => {
  const i = Math.min(n - 2, Math.max(1, Math.round(f * (n - 1)) + Math.round(ahead / 4))), a = mill.xz[i - 1], b = mill.xz[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [mill.xz[i][0] - (b[1] - a[1]) / l * left, mill.y[i], mill.xz[i][1] + (b[0] - a[0]) / l * left];
};
const ctx = await chromium.launchPersistentContext(path.resolve(process.env.PROFILE_DIR || 'D:/plajah-tmp/northstar/profile-wgpu'), {channel: 'chromium', viewport: {width: 1920, height: 1080}, args: ['--mute-audio', '--enable-unsafe-webgpu',
  '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /\[stretch\]|\[cliffsurf\]|WGSL|Invalid/.test(t)) { errors.push(m.type() + ': ' + t.slice(0, 400)); } });
await page.goto(`${process.env.APEX_URL || 'http://127.0.0.1:4333'}/region.html?renderer=webgpu&tier=high&telemetry=off${EXTRA}`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.refScenes, null, {timeout: 400000, polling: 1000});
log('loaded', await page.evaluate(async () => { const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'}); return {tier: window.regionViewer.perfTier(), webgpu: !!window.regionViewer.renderer.backend?.isWebGPUBackend, gpu: `${a?.info?.vendor} ${a?.info?.architecture}`}; }));
await page.waitForTimeout(8000);
// never the menu film: it sets its own time of day at every cut and lays a warm grade over the frame. Input every few seconds keeps it from starting.
await page.evaluate(() => { window.regionViewer.look(-1500, -5200, 60); setInterval(() => { window.dispatchEvent(new Event('wheel')); }, 5000); });
await page.waitForTimeout(+flag('--warm', 75) * 1000);                                 // the world goes on building behind the menu; a screenshot can't land in it
const hideUi = () => page.evaluate(() => {
  const c = window.regionViewer.renderer.domElement;
  for (const el of document.body.querySelectorAll('body > *')) if (!el.contains(c)) el.style.visibility = 'hidden';
  for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const s of p.children) if (!s.contains(c)) s.style.visibility = 'hidden';
});
const settle = () => page.evaluate(() => new Promise((res) => { const t0 = performance.now(); let last = t0, ok = 0; const f = (now) => { ok = now - last < 60 ? ok + 1 : 0; last = now; if (ok >= 12 || now - t0 > 60000) res(+((now - t0) / 1000).toFixed(1)); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
const frameMs = () => page.evaluate(() => new Promise((res) => { const t = []; let last = performance.now(); const f = (now) => { t.push(now - last); last = now; if (t.length < 90) requestAnimationFrame(f); else { t.shift(); t.sort((a, b) => a - b); res({med: +t[t.length >> 1].toFixed(1), p95: +t[Math.floor(t.length * 0.95)].toFixed(1)}); } }; requestAnimationFrame(f); }));
const report = [];
for (const [id, f, left, h, ahead, lh] of SHOTS) {
  if (only.length && !only.includes(id)) continue;
  const c = at(f, left), a = at(f, left * 0.3, ahead);
  await page.evaluate(([c, a, h, lh, tod]) => {
    const R = window.regionViewer; R.look(c[0], c[2], 60); window.setTod(tod); R.wx.setWeather('clear', false, true); window.clearRefLook?.();
    R.cam(c[0], Math.max(c[1], R.groundH(c[0], c[2])) + h, c[2], a[0], a[1] + lh, a[2]);
  }, [c, a, h, lh, TOD]);
  await page.waitForTimeout(7000); await hideUi();
  const s = await settle(), ms = await frameMs(), light = await page.evaluate(() => { const {scene, THREE} = window.__apexDbg, o = {}; scene.traverse((l) => { if (l.isDirectionalLight && l.intensity > 0.5 && !o.sun) o.sun = l.color.getHexString() + ' x' + l.intensity.toFixed(2); if (l.isHemisphereLight) o.hemi = l.color.getHexString() + ' x' + l.intensity.toFixed(2); }); o.fog = scene.fog?.color.getHexString(); return o; }), file = path.join(out, id + '.png');
  for (let k = 0; ; k++) { try { await page.screenshot({path: file, timeout: 120000}); break; } catch (e) { log(id, 'screenshot retry', k); if (k >= 3) throw e; await page.waitForTimeout(15000); } }
  const row = {id, light, settleS: s, frameMs: ms, tone: await toneStats(file)}; report.push(row); log(id, row);
}
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({extra: EXTRA, tod: TOD, report, errors}, null, 1));
log('messages', errors.length, errors.slice(0, 12));
await ctx.close();
