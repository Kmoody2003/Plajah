// node labs/stage-output-smooth/run.mjs [secs]   (with stage-smooth-lab.vite.config.mjs running)
//   PORT=3213 the BASE= server   WIN=shared|own   ONLY=<regex>   LOG=1 follower corrections
import { chromium } from 'playwright';
const SECS = Number(process.argv[2] || 4), PORT = process.env.PORT || 3212, only = new RegExp(process.env.ONLY || '.');
const vid = n => ({ background: { content: { kind: 'VIDEO', src: `/clip/${n}.mp4`, loop: true }, since: 1 } });
const gen = m => ({ background: { content: { kind: 'GENERATOR', mode: m, params: {} }, since: 1 } });
const CASES = [
  ['hd60 cued', vid('hd60'), 0, 1], ['hd60 not cued', vid('hd60'), 0, 0], ['hd60 busy UI', vid('hd60'), 60, 1], ['uhd30 cued', vid('uhd30'), 0, 1], ['uhd30 not cued', vid('uhd30'), 0, 0],
  ['visualizer', gen('TUNNEL'), 0, 1], ['visualizer busy UI', gen('TUNNEL'), 60, 1],
];
const b = await chromium.launch({ channel: process.env.CH || 'chrome', headless: false, args: ['--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required', '--force_high_performance_gpu', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-popup-blocking', '--disable-features=CalculateNativeWinOcclusion'] });
const rows = [];
for (const own of process.env.WIN ? [process.env.WIN === 'own'] : [false, true]) {
  const ctx = await b.newContext({ viewport: null });
  const s = await ctx.newPage(); s.on('pageerror', e => console.log('studio', e.message.slice(0, 200)));
  await s.goto(`http://127.0.0.1:${PORT}/labs/stage-output-smooth/index.html`, { waitUntil: 'commit' }); await s.waitForFunction(() => window.smooth, null, { timeout: 40000 });
  const [o] = await Promise.all([ctx.waitForEvent('page'), s.evaluate(i => { window.smooth.open(i); }, own)]);
  o.on('pageerror', e => console.log('output', e.message.slice(0, 200)));
  await o.waitForFunction(() => window.__m && document.querySelector('canvas'), null, { timeout: 40000 }); await s.waitForTimeout(1500);
  for (const [name, stack, jank, cue] of CASES.filter(c => only.test(c[0]))) {
    await s.evaluate(() => { window.smooth.jank(0); window.smooth.cue({}); window.smooth.take({}); }); await s.waitForTimeout(500);
    await s.evaluate(([st, j, c]) => { window.smooth.jank(j, 200); if (c) window.smooth.cue(st); }, [stack, jank, cue]); await s.waitForTimeout(cue ? 1000 : 100);
    await o.evaluate(() => window.__m.reset()); await s.evaluate(() => window.__m.reset());
    const t0 = await s.evaluate(st => window.smooth.take(st), stack);
    await s.waitForTimeout(SECS * 1000);
    const read = p => p.evaluate(() => { const M = window.__m, v = M.vids.filter(x => x.e.src && x.first).at(-1); return { seeks: M.seeks, rates: M.rates, log: M.log, raf: M.raf, at: Date.now(), v: v && { first: v.first, stalls: v.stalls, still: v.still, frozen: v.frozen + Math.max(0, performance.now() - v.moved > 100 ? performance.now() - v.moved : 0), t: v.e.currentTime } }; });
    const m = await read(s), r = await read(o);
    if (process.env.LOG) console.log(name + '\n' + r.log.map(l => l.join(' ')).join('\n'));
    const g = r.raf.slice(1).map((v, i) => v - r.raf[i]);
    rows.push({ window: own ? 'own process' : 'shared', case: name, startMs: r.v ? r.v.first - t0 : '', frozenMs: r.v ? Math.round(r.v.frozen) : '', stalls: r.v?.stalls ?? '', longestStall: r.v ? Math.round(r.v.still) : '', behindStudioMs: r.v && m.v ? Math.round((m.v.t - r.v.t) * 1000 + (r.at - m.at)) : '', drawFps: +(g.length / SECS).toFixed(1), 'late draws': g.filter(x => x > 34).length, seeks: r.seeks, rates: r.rates });
  }
  await ctx.close();
}
console.table(rows); await b.close();
