// The real studio + a real output window: TAKE click -> state heard by the output -> pixels change.
//   node labs/stage-take-latency/studio.mjs   (with the lab server running)
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: process.env.CH || 'msedge', headless: false, args: ['--use-angle=d3d11', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 950 } });
await ctx.addInitScript(() => {
  if (!location.search.includes('amboOut')) return;
  const L = window.__lat = { seq: -1, heardAt: 0, cues: 0, changedAt: 0, maxGap: 0 };
  new BroadcastChannel('ambo-output-v1').addEventListener('message', e => {
    if (e.data?.type === 'CUE') L.cues++;
    if (e.data?.take && e.data.take.seq !== L.seq) { L.seq = e.data.take.seq; L.heardAt = Date.now(); }
  });
  const c = document.createElement('canvas'); c.width = 32; c.height = 18;
  const x = c.getContext('2d', { willReadFrequently: true });
  let last = 0;
  const f = t => {
    const o = document.querySelector('canvas');
    if (last) L.maxGap = Math.max(L.maxGap, t - last);
    last = t;
    if (o && L.arm) {
      x.drawImage(o, 0, 0, 32, 18);
      const d = x.getImageData(0, 0, 32, 18).data;
      if (!L.base) L.base = d;
      else if (!L.changedAt) { let s = 0; for (let i = 0; i < d.length; i++) s += Math.abs(d[i] - L.base[i]); if (s > 1500) L.changedAt = Date.now(); }
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
});
const s = await ctx.newPage(); s.on('pageerror', e => console.log('studio error', e.message.slice(0, 160)));
await s.goto('http://127.0.0.1:3211/stage-bus-lab.html?real=1', { waitUntil: 'commit' });
try { await s.waitForFunction(() => /PRV|TAKE/.test(document.body?.innerText || ''), null, { timeout: 30000 }); }
catch { console.log('studio did not mount'); await s.screenshot({ path: process.env.SHOT || 'studio.png' }); await b.close(); process.exit(1); }
const o = await ctx.newPage(); o.on('pageerror', e => console.log('output error', e.message.slice(0, 160)));
await o.goto('http://127.0.0.1:3211/stage-bus-lab.html?amboOut=out_program', { waitUntil: 'commit' });
await s.waitForTimeout(12000);
const rows = [];
for (let i = 0; i < 6; i++) {
  await o.evaluate(() => { Object.assign(window.__lat, { arm: true, base: null, changedAt: 0, maxGap: 0 }); });
  await s.waitForTimeout(500);
  const t0 = await s.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find(x => (/^\s*TAKE\b/.test(x.textContent) || /PRV . PGM/.test(x.textContent)) && !x.disabled && x.offsetParent);
    if (!btn) return 0;
    const t = Date.now(); btn.click(); return t;
  });
  if (!t0) { console.log('no TAKE button'); break; }
  await s.waitForTimeout(1300);
  const r = await o.evaluate(() => ({ ...window.__lat, base: undefined }));
  rows.push({ take: r.seq, heardMs: r.heardAt - t0, pixelsMs: r.changedAt ? r.changedAt - t0 : 'same picture', cues: r.cues, longestFrame: Math.round(r.maxGap) });
  await s.keyboard.press('ArrowRight');
}
console.table(rows);
await s.screenshot({ path: process.env.SHOT || 'studio.png' });
await b.close();
