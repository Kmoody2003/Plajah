// Apex rival pace check: starts a race through the player's START path (briefing, then START), leaves the player's car on the grid, and logs every
// CPU car's lap times. Lap times are on the AI's own physics clock (the time its cars actually stepped), so a slow headless frame rate does not
// count against them. It also saves the race spline (for scripts/apex-ai-sim.ts) and a JSON of the laps.
// usage (repo root): node scripts/apex-ai-laps.mjs city|cliff [laps=2] [outDir=D:/plajah-tmp/apex-ai] [maxMinutes=40]
//   env: APEX_URL (default http://127.0.0.1:4342/games/apex/play), TIER (default mid), EXTRA (extra query, e.g. &ai=hard)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const brief = process.argv[2] || 'city', wantLaps = +(process.argv[3] || 2);
const out = path.resolve(process.argv[4] || 'D:/plajah-tmp/apex-ai'); fs.mkdirSync(out, {recursive: true});
const maxMin = +(process.argv[5] || 40);
const BASE = process.env.APEX_URL || 'http://127.0.0.1:4342/games/apex/play', TIER = process.env.TIER || 'mid';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu',
    '--use-webgpu-power-preference=default-high-performance', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
await page.goto(`${BASE}/region.html?renderer=webgpu&telemetry=off&tier=${TIER}&intro=off${process.env.EXTRA || ''}`, {timeout: 300000});
await page.waitForFunction(() => window.regionViewer && window.apexOpenBrief, null, {timeout: 900000, polling: 1000});
log('loaded, tier', await page.evaluate(() => window.regionViewer.perfTier()));
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.evaluate(() => window.regionViewer.wx.setWeather?.('clear', true, true));
await page.evaluate((b) => window.apexOpenBrief(b), brief);
await page.waitForSelector('#briefGo', {state: 'visible', timeout: 600000});
await page.waitForTimeout(1500);
await page.click('#briefGo', {timeout: 600000});
log('START pressed');
await page.waitForFunction(() => window.regionViewer.competition?.() && window.regionViewer.drive(), null, {timeout: 900000, polling: 1000});
// lap times on the AI's physics clock: wrap the engine's step so the elapsed time it is given is the time its cars stepped
await page.evaluate(() => {
  const c = window.regionViewer.competition(), orig = c.step.bind(c), cap = c.maxFrameS ?? 0.05;
  const st = window.__aiLaps = {simT: 0, frames: 0, wall0: performance.now(), laps: {}, prevBest: {}, goAt: null, cap};
  c.step = (dt, _elapsed, th, sf, col, ps, locked) => {
    st.frames++;
    if (!locked) { st.simT += Math.min(Math.max(dt, 0), cap); if (st.goAt === null) st.goAt = st.simT; }
    const r = orig(dt, st.simT, th, sf, col, ps, locked);
    for (const e of c.racers) {
      const k = e.id, L = (st.laps[k] ??= {name: e.driverName, car: e.carName, spec: e.spec.id, pace: e.basePace, list: []});
      if (e.lastLapSec !== null && e.lastLapSec !== st.prevBest[k]) { L.list.push(+e.lastLapSec.toFixed(2)); st.prevBest[k] = e.lastLapSec; }
      L.pos = e.position; L.lap = e.lap; L.v = +e.state.speedMps.toFixed(1); L.finished = e.finished;
    }
    return r;
  };
});
const meta = await page.evaluate(() => {
  const c = window.regionViewer.competition(), d = window.regionViewer.drive();
  return {circuit: d.circuitId, laps: c.totalLaps, length: c.circuitLength, pts: c.samples.map((s) => [+s.pos.x.toFixed(2), +s.pos.y.toFixed(2), +s.pos.z.toFixed(2)]),
    racers: c.racers.map((r) => ({id: r.id, name: r.driverName, car: r.carName, spec: r.spec.id, pace: r.basePace, player: r.isPlayer}))};
});
fs.writeFileSync(path.join(out, `${meta.circuit}-spline.json`), JSON.stringify({circuit: meta.circuit, length: meta.length, pts: meta.pts}));
log(meta.circuit, 'length', meta.length.toFixed(0), 'm, race laps', meta.laps, 'racers', meta.racers.length);
const t0 = Date.now();
let res;
while (true) {
  await page.waitForTimeout(15000);
  res = await page.evaluate(() => { const s = window.__aiLaps; return {simT: s.simT - (s.goAt ?? s.simT), wall: (performance.now() - s.wall0) / 1000, frames: s.frames, laps: s.laps, alive: !!window.regionViewer.drive()}; });
  const ai = Object.entries(res.laps).filter(([k]) => k !== 'player');
  const done = ai.filter(([, l]) => l.list.length >= wantLaps).length;
  log(`sim ${res.simT.toFixed(0)}s, ${(res.frames / Math.max(1, res.wall)).toFixed(1)} fps, ${done}/${ai.length} cars have ${wantLaps} laps |`,
    ai.slice(0, 4).map(([, l]) => `${l.name}: lap ${l.lap} ${l.v} m/s [${l.list.join(', ')}]`).join(' | '));
  if (!res.alive || done === ai.length || (Date.now() - t0) / 60000 > maxMin) break;
}
const rows = Object.entries(res.laps).filter(([k]) => k !== 'player').map(([id, l]) => ({id, ...l, best: l.list.length > 1 ? Math.min(...l.list.slice(1)) : l.list[0] ?? null}))
  .sort((a, b) => (a.best ?? 1e9) - (b.best ?? 1e9));
console.log('\nRESULT', meta.circuit);
for (const r of rows) console.log(`${String(r.name).padEnd(14)} ${String(r.car).padEnd(30)} pace ${r.pace.toFixed(3)}  laps [${r.list.join(', ')}]  best flying ${r.best ?? '-'}`);
fs.writeFileSync(path.join(out, `${meta.circuit}-${process.env.TAG || 'run'}.json`), JSON.stringify({circuit: meta.circuit, length: meta.length, rows, errors: errors.slice(0, 10)}, null, 1));
console.log('errors', errors.length, errors.slice(0, 3));
await browser.close();
