// Pictures of a clip that reach the screen. PORT=3213 = the old code,
// DIRECT=0 = this code with every clip kept on the canvas.
// On the canvas a picture counts when the page got to draw it (one callback each); a clip on the page
// is handed over by the browser itself, so there its own presentedFrames counter is the number.
import { chromium } from 'playwright';
import { execFile } from 'node:child_process';
const PORT = process.env.PORT || 3212, rows = [];
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-popup-blocking'] });
const ctx = await b.newContext({ viewport: null }); 
if (process.env.DIRECT === '0') await ctx.route('**/directVideo.ts*', async r => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()).replace('if (o.alpha ||', 'if (true || o.alpha ||') }); });
const s = await ctx.newPage();
await s.goto(`http://127.0.0.1:${PORT}/labs/stage-output-smooth/index.html`, { waitUntil: 'commit' }); await s.waitForFunction(() => window.smooth);
const [o] = await Promise.all([ctx.waitForEvent('page'), s.evaluate(() => { window.smooth.open(true); })]);
await o.waitForFunction(() => document.querySelector('canvas')); await s.waitForTimeout(1500);
const T = { content: { kind: 'TEXT', blocks: [{ text: 'Great is Thy faithfulness', role: 'title' }] }, since: 1 };
for (const [name, clip, words] of [['HD 60 fps', 'hd60'], ['4K 30 fps', 'uhd30']]) {
  await s.evaluate(() => { window.smooth.take({}); }); await s.waitForTimeout(300);
  await o.evaluate(() => window.__m.reset());
  await s.evaluate(([c, t]) => window.smooth.take({ background: { content: { kind: 'VIDEO', src: `/clip/${c}.mp4`, loop: true }, since: 1 }, ...(t ? { slide: t } : {}) }), [clip, words ? T : null]);
  await s.waitForTimeout(4500);
  const gpu = new Promise(r => execFile('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits', '-lms', '400'], { timeout: 3000 }, (e, out) => { const v = String(out).trim().split(/\s+/).map(Number); r(Math.round(v.reduce((a, c) => a + c, 0) / v.length)); }));
  const r = await o.evaluate(async () => {
    const v = window.__m.vids.filter(x => x.e.src).at(-1).e; let n = 0, m0 = null, m1 = null, on = true, last = 0, worst = 0, late = 0; const want = v.videoWidth > 2000 ? 33.4 : 16.7;
    const f = (t, md) => { if (!on) return; m0 ??= md; m1 = md; if (last) { const g = t - last; worst = Math.max(worst, g); if (g > want * 1.6) late++; } last = t; n++; v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f);
    const p0 = v.currentTime, t0 = performance.now(), s0 = window.__m.seeks, q0 = v.getVideoPlaybackQuality(), each = []; for (let i = 0, q = p0; i < 3; i++) { await new Promise(r => setTimeout(r, 1000)); each.push((v.currentTime - q).toFixed(2)); q = v.currentTime; } on = false; const q1 = v.getVideoPlaybackQuality(); const d = (performance.now() - t0) / 1000;
    return { onPage: v.isConnected, shownFps: +((v.isConnected && m1 ? m1.presentedFrames - m0.presentedFrames : n) / d).toFixed(1), pageCallbacks: +(n / d).toFixed(1), dropped: q1.droppedVideoFrames - q0.droppedVideoFrames, speedEachSec: each.join(' '), lateCallbacks: late, worstMs: Math.round(worst), speed: +((v.currentTime - p0) / d).toFixed(2), seeks: window.__m.seeks - s0 };
  });
  rows.push({ code: PORT == 3213 ? 'installed 1.0.127' : process.env.DIRECT === '0' ? 'new, canvas' : 'new, direct', clip: name, ...r, 'gpu %': await gpu });
}
console.table(rows); await b.close();
