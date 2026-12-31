// scripts/games/checkGame.ts
//
// The publishing check. Opens the built game (public/games/<game>/play) in a real browser on the graphics card, plays the checked steps of its test run and compares what a player would have
// gone through with the limits in games/<game>/playkit.test-run.json. Writes games/<game>/playkit.check.json; packaging and publishing refuse a game without a fresh, passed one.
//   npm run check:game -- --game apex        (2-3 minutes; times over the limit are measured once more, the better run counts)
import fs from 'node:fs';
import path from 'node:path';
import { better, fingerprint, judge, onlyTimes, receiptPath, shipped, type Limit, type Receipt } from './gameCheck';
import { argOf, openGame, playSteps, readRun, serveBuilt } from './testRun';

const game = argOf('game'), run = readRun(game), limits = (run as unknown as { limits: Record<string, Limit> }).limits;
const { base, close: closeServer } = await serveBuilt(game);

const extra = argOf('query'), shots = argOf('shots');                                 // a trial: other settings, pictures; leaves no receipt
async function play(): Promise<Record<string, number | null>> {
  const g = await openGame(base + run.page + '&' + Object.values(run.profiles)[0] + (extra ? '&' + extra : ''), 'check-' + game, `{ const F = window.__frames = { at: performance.now(), longest: 0, n: 0 }, tick = () => { const t = performance.now(); F.longest = Math.max(F.longest, t - F.at); F.at = t; F.n++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }`);
  const got: Record<string, number | null> = {}, reset = (): Promise<void> => g.page.evaluate(() => { const F = (window as any).__frames; F.longest = 0; F.n = 0; F.at = performance.now(); });
  try {
    await g.ready((run as unknown as { menu: string }).menu); got['menu s'] = +g.at().toFixed(1); await reset();
    await g.ready(run.ready); got['menu longest freeze ms'] = await g.page.evaluate(() => { const f = (window as any).__frames; return f.n ? Math.round(f.longest) : null; });
    let ground: Promise<number | null> | null = null, t0 = 0;
    const steps = run.steps.filter((s) => (s as { check?: number }).check).map((s) => ({ ...s, seconds: (s as unknown as { check: number }).check }));
    await playSteps(g, { ...run, steps }, async (name) => { await reset(); t0 = Date.now(); ground = g.page.evaluate(() => (window as any).playkitGround?.() ?? null).catch(() => null); void name; }, async (name) => {
      const F = await g.page.evaluate(() => { const f = (window as any).__frames; return { longest: f.n ? Math.round(f.longest) : null, n: f.n }; });
      got[`${name} longest freeze ms`] = F.longest; got[`${name} pictures a second`] = +(F.n / ((Date.now() - t0) / 1000)).toFixed(1);
      if (shots) { fs.mkdirSync(shots, { recursive: true }); await g.page.screenshot({ path: path.join(shots, `${name}.jpg`), type: 'jpeg', quality: 88 }); }
      got[`${name} ground s`] = await Promise.race([ground, new Promise<null>((r) => setTimeout(() => r(null), 500))]);
    });
    const l = await g.page.evaluate(() => (window as any).shaderList?.stats?.() ?? null) as { asked: number; ready: number; joined: number } | null;
    got['shaders ready %'] = l && l.asked ? Math.round((100 * (l.ready + l.joined)) / l.asked) : null;
    got['errors'] = g.errors.length; for (const e of new Set(g.errors)) console.log('  error:', e);
  } finally { await g.close(); }
  return got;
}
try {
  const files = fingerprint(shipped(game)); let numbers = await play(), v = judge(numbers, limits);
  if (!extra && onlyTimes(v, limits)) { console.log('over on time: ' + v.filter((x) => !x.ok).map((x) => `${x.name} ${x.got}`).join(', ') + '. Once more.'); numbers = better(numbers, await play(), limits); v = judge(numbers, limits); }
  for (const x of v) console.log(`${x.ok ? 'ok    ' : 'FAILED'} ${x.name}: ${x.got ?? 'not measured'} (${x.limit}${x.goal !== undefined ? `; goal ${x.goal}` : ''})`);
  for (const [n, x] of Object.entries(numbers)) if (!limits[n]) console.log(`       ${n}: ${x}`);
  const failed = v.filter((x) => !x.ok).map((x) => `${x.name} ${x.got ?? 'not measured'}, ${x.limit}`), receipt: Receipt = { game, files, passed: !failed.length, at: new Date().toISOString(), numbers, failed };
  if (extra) console.log('a trial with ' + extra + ': no receipt'); else { const dest = receiptPath(game), tmp = `${dest}.tmp-${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(receipt, null, 2) + '\n'); fs.renameSync(tmp, dest); } console.log(failed.length ? `${game} may not be published yet` : `${game} may be published`); process.exitCode = failed.length ? 1 : 0;
} finally { closeServer(); }
