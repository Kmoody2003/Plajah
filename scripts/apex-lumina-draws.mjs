// What Lumina costs to draw: draws and triangles by group and pass at fixed spots on its night circuit, with a picture of each.
//   node scripts/apex-lumina-draws.mjs <outdir> [renderer=webgpu|webgl] [--spots=0,.25,.5,.75] [--tier=high] [--q=extra&query] [--ab="fn body of (on)"] [--rows=22]
// --ab switches something off and on again in the same page (A B B A A B B A blocks): the only timing comparison to trust on this laptop.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const F = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [out, rend = 'webgpu'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const spots = (F.spots ?? '0,.25,.5,.75').split(',').map(Number), t0 = Date.now(), say = (...a) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s`, ...a);
fs.mkdirSync(out, { recursive: true });
// one game tab at a time on this machine (a tab takes about 6 GB): wait for the shared lock, give it back whatever happens
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-lumina-draws'], { stdio: 'inherit' });
lock('acquire');
// the lock lapses after 12 minutes even if its holder is still going: also wait for room for a game tab
const { freemem } = await import('node:os'); for (let w = 0; freemem() < 8e9 && w < 400; w++) { if (!(w % 20)) say(`waiting: ${(freemem() / 1e9).toFixed(1)} GB free`); await new Promise((r) => setTimeout(r, 3000)); }
if (freemem() < 8e9) { lock('release'); say('gave up: no room'); process.exit(1); }
process.on('exit', () => lock('release')); for (const k of ['SIGINT', 'SIGTERM', 'uncaughtException', 'unhandledRejection']) process.on(k, (e) => { console.log(k, e?.message ?? ''); process.exit(1); });
const gpu = rend === 'webgpu';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', ...(gpu ? ['--enable-unsafe-webgpu'] : ['--disable-features=WebGPU'])] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } }), errs = new Map();
const err = (s) => errs.set(s.slice(0, 400), (errs.get(s.slice(0, 400)) ?? 0) + 1);
page.on('pageerror', (e) => err('PAGE ' + e.message)); page.on('crash', () => { console.log('PAGE CRASHED'); process.exit(1); });
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /THREE\.|shader|lumina/i.test(t)) { if (/^lumina/.test(t)) say(t); else err(m.type() + ' ' + t); } });
// --blind: the browser has no WebGPU at all; --blind=broken: it has the name but no working GPU behind it
if ('blind' in F) await page.addInitScript((broken) => { if (broken) Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); else delete Navigator.prototype.gpu; }, F.blind === 'broken');
await page.goto(`http://127.0.0.1:4339/region.html?intro=off&telemetry=off&tier=${F.tier ?? 'high'}${'blind' in F ? '' : '&renderer=' + rend}${F.q ? '&' + F.q : ''}`, { timeout: 120000 });
await page.waitForFunction(() => window.regionViewer && window.__lumina?.city && window.__apexDbg, null, { timeout: 200000, polling: 1000 });
await page.evaluate(() => window.__lumina.city.ready); await page.waitForTimeout(3000);
say('ready', await page.evaluate((night) => {
  const rv = window.regionViewer, r = rv.renderer; window.__apexDbg.setTimeOfDay(night); rv.wx?.setWeather?.('clear', false, true);
  const T = window.__t = { on: false, rows: new Map(), n: 0, tris: 0 };
  const name = (o, cam) => { let n = o, c = []; while (n && n.parent) { if (n.name) c.push(n.name); n = n.parent; } return c.length ? [c.at(-1), c[0]].map((s) => s.replace(/[\d.-]+/g, '#').slice(0, 34)).join('|') : '(' + o.type + ' ' + (o.material?.name || o.material?.type) + ')'; };
  const add = (o, shadow, d, t) => { const k = (shadow ? 'S ' : 'V ') + name(o), q = T.rows.get(k) ?? [0, 0]; q[0] += d; q[1] += t; T.rows.set(k, q); };
  if (r.backend?.draw) { const od = r.backend.draw; r.backend.draw = function (ro, info) { if (!T.on) return od.call(this, ro, info); const d = info.render.drawCalls, t = info.render.triangles; od.call(this, ro, info); add(ro.object, ro.material?.isShadowPassMaterial || !!ro.camera?.isOrthographicCamera && ro.scene === rv.scene, info.render.drawCalls - d, info.render.triangles - t); }; }
  else { const od = r.renderBufferDirect; r.renderBufferDirect = function (cam, sc, g, m, o, gr) { if (!T.on) return od.call(this, cam, sc, g, m, o, gr); const i = r.info.render, d = i.calls, t = i.triangles; od.call(this, cam, sc, g, m, o, gr); add(o, /Depth|Distance/.test(m.type), i.calls - d, i.triangles - t); }; }
  const rr = r.render; T.cpu = 0; let deep = 0; r.render = function (...a) { const t = performance.now(); deep++; try { return rr.apply(this, a); } finally { if (!--deep) T.cpu += performance.now() - t; } };
  return { webgpu: !!r.backend?.isWebGPUBackend, kind: r.constructor.name, stats: window.__lumina.city.stats() };
}, F.tod ?? 'night'));
const count = (frames) => page.evaluate((N) => new Promise((ok) => { const T = window.__t; T.rows.clear(); T.cpu = 0; T.on = true; let n = 0; const s = performance.now(); const f = () => { if (++n <= N) return requestAnimationFrame(f); T.on = false; ok({ ms: (performance.now() - s) / N, cpu: T.cpu / N, rows: [...T.rows].map(([k, v]) => [k, v[0] / N, v[1] / N]).sort((a, b) => b[1] - a[1]) }); }; requestAnimationFrame(f); }), frames);
const time = (ms) => page.evaluate((ms) => new Promise((ok) => { const T = window.__t, d = [], c = []; let p = performance.now(), pc = T.cpu; const e = p + ms; const f = (t) => { const now = performance.now(); d.push(now - p); c.push(T.cpu - pc); p = now; pc = T.cpu; if (now < e) return requestAnimationFrame(f); const md = (a) => a.slice(2).sort((x, y) => x - y)[(a.length - 2) >> 1]; ok([md(d), md(c), d.length]); }; requestAnimationFrame(f); }), ms);
const res = {};
for (const s of spots) {
  await page.evaluate((s) => { const c = window.regionViewer.meta?.circuits?.lumina_night_street_circuit ?? Object.entries(window.regionViewer.meta?.circuits ?? {}).find(([k]) => /lumina.*(night|street)/.test(k))?.[1]; const P = c.xz, n = P.length, i = Math.floor(s * n) % n, a = P[i], t = P[(i + 10) % n], g = window.regionViewer.groundH; window.regionViewer.cam(a[0], g(a[0], a[1]) + 2.6, a[1], t[0], g(t[0], t[1]) + 4, t[1]); }, s);
  // near blocks and shaders arrive behind the frame: wait until nothing is pending and the count holds
  let last = -1, c; const end = Date.now() + 45000;
  do { await page.waitForTimeout(2500); c = await count(6); const n = c.rows.reduce((a, r) => a + r[1], 0), p = await page.evaluate(() => { const b = window.regionViewer.asyncBuilds?.(); return window.__lumina.city.stats().pending + (b ? b.pending + b.queued : 0); }); if (!p && n > 0 && Math.abs(n - last) < Math.max(3, n * 0.01)) break; last = n; } while (Date.now() < end);
  const sum = (re) => c.rows.filter((r) => re.test(r[0])).reduce((a, r) => [a[0] + r[1], a[1] + r[2]], [0, 0]).map(Math.round), all = sum(/./), lum = sum(/lumina/i);
  const st = await page.evaluate(() => window.__lumina.city.stats());
  await page.screenshot({ path: `${out}/${rend}-${s}.png` });
  say(`spot ${s}: ${all[0]} draws ${(all[1] / 1e6).toFixed(2)}M tris | lumina ${lum[0]} draws (${sum(/^S .*lumina/i)[0]} shadow) ${(lum[1] / 1e6).toFixed(2)}M | near ${st.near} | frame ${c.ms.toFixed(0)} ms`);
  for (const r of c.rows.slice(0, +(F.rows ?? 22))) console.log('   ' + r[1].toFixed(0).padStart(5) + ' ' + (r[2] / 1e3).toFixed(0).padStart(6) + 'k  ' + r[0]);
  res[s] = c;
  if (F.ab) {
    const set = async (on, ms) => { await page.evaluate(`(${F.ab})(${on})`); await page.waitForTimeout(ms); };
    await set(false, 2500); const o = await count(6), q = (re) => Math.round(o.rows.filter((r) => re.test(r[0])).reduce((a, r) => a + r[1], 0)); await page.screenshot({ path: `${out}/${rend}-${s}-off.png` });
    say(`   off: ${q(/./)} draws | lumina ${q(/lumina/i)} (${q(/^S .*lumina/i)} shadow)`);
    const T = { true: [], false: [] }; for (const on of [true, false, false, true, true, false, false, true]) { await set(on, 1200); T[on].push(await time(2500)); }
    const f = (a) => a.map((x) => `${x[0].toFixed(1)}/${x[1].toFixed(1)}`).join(' '); say(`   frame/render ms: on ${f(T.true)} | off ${f(T.false)}`);      // it ends switched on
  }
}
console.log('errors', errs.size); for (const [k, v] of [...errs].slice(0, 14)) console.log('  ', v, 'x', k);
fs.writeFileSync(`${out}/${rend}.json`, JSON.stringify(res)); await b.close(); process.exit(0);
