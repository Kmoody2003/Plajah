// games/apex/tools/perf/rideLab.mjs
//
// Taking the train's window seat: how long until every part of the coach is drawn, and whether the bare world ever shows without it.
//   node games/apex/tools/perf/rideLab.mjs <tag> [--url=http://127.0.0.1:4333] [--query=tier=high] [--secs=60]
// A frame is bare when the ride is on, nothing covers the picture and a part of the coach that should show was not drawn. Pictures every few seconds.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), tag = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'ride';
const url = flags.url ?? 'http://127.0.0.1:4333', out = flags.outDir ?? 'D:/plajah-tmp/ride', secs = Number(flags.secs ?? 60);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-ride-' + tag], { stdio: 'inherit' });
fs.mkdirSync(out, { recursive: true }); lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [], t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  page.setDefaultTimeout(420000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || /coach|ride|pipeline failed/i.test(m.text())) errors.push(m.text().slice(0, 400)); });
  await page.addInitScript(() => performance.setResourceTimingBufferSize(20000));
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${flags.query ?? 'tier=high'}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.regionViewer?.frameStats && window.__ride?.ride()?.best() && !document.getElementById('bootStage')?.offsetParent, undefined, { polling: 500 });
  say('the railway is running');
  await page.evaluate(() => {
    const R = window.regionViewer, B = R.renderer.backend, draw = B.draw, W = window.__watch = { asked: 0, on: 0, drawn: {}, need: [], bare: 0, bareMs: 0, frames: 0, clear: 0, coverMs: 0 }; let now = new Set(), last = 0;
    B.draw = function (ro, ...a) { if (/^coach/.test(ro.object.name) && ro.camera?.isPerspectiveCamera) now.add(ro.object); return draw.call(this, ro, ...a); };
    const log = console.log; console.log = (...a) => { if (/coach is ready/.test(a[0])) W.ready = Math.round(performance.now() - W.asked); log(...a); };
    window.__take = (how) => { Object.assign(W, { asked: performance.now(), on: 0, drawn: {}, bare: 0, bareMs: 0, frames: 0, clear: 0, coverMs: 0 }); last = 0; void window.__ride[how](); };
    const f = (t) => { requestAnimationFrame(f); const r = window.__ride.ride(), dt = last ? t - last : 0; last = t; const seen = now; now = new Set(); if (!W.asked) return;
      const cover = [...document.querySelectorAll('[data-testid=ride-curtain]')].some((e) => +getComputedStyle(e).opacity > 0.97) || r?.seat.dark; if (cover) W.coverMs += dt;
      if (!r?.active || !r.interior) return; W.on ||= t; W.frames++;
      const need = []; r.interior.group.traverse((o) => { if (o.isMesh && o.visible) need.push(o); }); if (dt > 1500) (W.long ??= []).push([Math.round(t - W.asked), Math.round(dt)]); W.need = need.map((o) => o.name + '/' + o.material.name);
      for (const o of seen) W.drawn[o.name + '/' + o.material.name] ??= Math.round(t - W.asked);
      const miss = need.filter((o) => !(o.name + '/' + o.material.name in W.drawn)); if (miss.length && !cover) { W.bare++; W.bareMs += dt; } if (!miss.length && !cover) W.clear ||= Math.round(t - W.asked);
    }; requestAnimationFrame(f);
  });
  const ride = async (how, secs) => {
    await page.evaluate((h) => window.__take(h), how); const t = Date.now(); let k = 0, done = 0;
    while (Date.now() - t < secs * 1000) { await page.waitForTimeout('pics' in flags ? 1200 : 2500); await page.screenshot({ path: path.join(out, `${tag}-${how}-${String(++k).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 70 }).catch(() => {});
      const w = await page.evaluate(() => ({ on: Math.round(__watch.on - __watch.asked), clear: __watch.clear, n: Object.keys(__watch.drawn).length, of: __watch.need.length, bareMs: Math.round(__watch.bareMs), sh: __shaders() }));
      say(`${how} pic ${k}: seat at ${w.on} ms, coach ${w.n}/${w.of}, seen whole at ${w.clear} ms, bare for ${w.bareMs} ms, shaders waiting ${w.sh.pending} (budget ${w.sh.budget})`); if (w.clear && ++done > 1) break; }
    console.log(JSON.stringify(await page.evaluate(() => { const { need, ...w } = window.__watch; w.files = performance.getEntriesByType('resource').filter((e) => e.startTime > w.asked && /coach|observation|club|surface|railRide/i.test(e.name)).map((e) => [e.name.split('/').pop().slice(0, 40), Math.round(e.startTime - w.asked), Math.round(e.responseEnd - w.asked)]); return { ...w, missing: need.filter((n) => !(n in w.drawn)) }; })));
  };
  // --keep: wait for questions, one script at a time in <outDir>/<tag>.next.js (its value goes to <tag>.answer); "quit" or ten idle minutes ends it
  if ('keep' in flags) { const next = path.join(out, tag + '.next.js'); fs.rmSync(next, { force: true }); say('ready for questions');
    for (let i = 0; i < 1200; i++) { await page.waitForTimeout(500); if (!fs.existsSync(next)) continue; const js = fs.readFileSync(next, 'utf8'); fs.rmSync(next); i = 0; if (js.trim() === 'quit') break;
      const a = await page.evaluate(js).catch((e) => 'FAILED ' + e.message); fs.writeFileSync(path.join(out, tag + '.answer'), typeof a === 'string' ? a : JSON.stringify(a, null, 1)); }
    throw new Error('done'); }
  // what the game thread did in the longest frames of the first ride
  const c = await ctx.newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 2000 }); await c.send('Profiler.start');
  await ride('menu', secs);
  { const { profile: p } = await c.send('Profiler.stop'), by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map(); for (const n of p.nodes) for (const k of n.children ?? []) up.set(k, n.id);
    const inc = {}; p.samples.forEach((id, i) => { const ms = p.timeDeltas[i] / 1000, seen = new Set(); for (let k = id; k; k = up.get(k)) { const f = by.get(k).callFrame, name = f.functionName + ' ' + f.url.split('/').pop().split('?')[0] + ':' + f.lineNumber; if (!seen.has(name)) { seen.add(name); inc[name] = (inc[name] ?? 0) + ms; } } });
    console.log(Object.entries(inc).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([n, ms]) => `${Math.round(ms)} ${n}`).join('\n')); }
  // off, and straight back into a seat from the ground
  await page.evaluate(() => window.__ride.ride().leave()); await page.waitForTimeout(6000); await ride('board', 20);
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 8)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
