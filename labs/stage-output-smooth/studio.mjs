// The real studio with a real output window: how much of the output's frame time does the studio UI take?
import { chromium } from 'playwright';
const PORT = process.env.PORT || 3212, U = `http://127.0.0.1:${PORT}/stage-bus-lab.html`;
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-popup-blocking', '--disable-features=CalculateNativeWinOcclusion'] });
const rows = [];
for (const own of [false, true]) {
  const ctx = await b.newContext({ viewport: { width: 1500, height: 900 } });
  await ctx.addInitScript(() => { window.__PLAJAH_WINUI__ = true; });
  const s = await ctx.newPage(); s.on('pageerror', e => console.log('studio', e.message.slice(0, 200))); await s.goto(U + '?real=1', { waitUntil: 'commit', timeout: 60000 });
  await s.waitForFunction(() => /PRV|TAKE/.test(document.body?.innerText || ''), null, { timeout: 45000 }).catch(async e => { console.log((await s.evaluate(() => document.body.innerText)).slice(0, 300)); await s.screenshot({ path: 'D:/plajah-tmp/studio-lab.png' }); await b.close(); process.exit(1); });
  const [o] = await Promise.all([ctx.waitForEvent('page'), s.evaluate(([u, own]) => { window.open(u + '?amboOut=out_program', 'ambo_x', 'popup=yes,width=1280,height=720' + (own ? ',noopener' : '')); }, [U, own])]);
  await o.waitForFunction(() => document.querySelector('canvas')); await s.waitForTimeout(4000);
  const rec = p => p.evaluate(() => { window.__r = []; const f = t => { window.__r.push(t); requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await rec(o); await s.evaluate(() => { window.__lt = []; new PerformanceObserver(l => window.__lt.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); });
  for (const phase of ['resting', 'operating']) {
    await o.evaluate(() => { window.__r.length = 0; }); await s.evaluate(() => { window.__lt.length = 0; });
    if (phase === 'resting') await s.waitForTimeout(4000);
    else for (let i = 0; i < 8; i++) { await s.keyboard.press('ArrowRight'); await s.evaluate(() => [...document.querySelectorAll('button')].find(x => (/^\s*TAKE\b/.test(x.textContent) || /PRV . PGM/.test(x.textContent)) && !x.disabled && x.offsetParent)?.click()); await s.waitForTimeout(500); }
    const r = await o.evaluate(() => window.__r.slice()), lt = await s.evaluate(() => window.__lt.slice()); const g = r.slice(1).map((v, i) => v - r[i]);
    rows.push({ output: own ? 'own process' : 'shared', phase, outputFps: +(g.length / ((r.at(-1) - r[0]) / 1000)).toFixed(1), worstMs: Math.round(Math.max(...g)), 'late draws': g.filter(x => x > 34).length, studioLongTasks: lt.length, longestTask: Math.max(0, ...lt) });
  }
  await ctx.close();
}
console.table(rows); await b.close();
