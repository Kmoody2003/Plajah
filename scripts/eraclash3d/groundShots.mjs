// Pictures and timings of the soft ground in Era Clash 3D: snow, mud and the dirt road, walked by Haru.
//   node scripts/eraclash3d/groundShots.mjs <outDir> [scenes=snow,mud,dirt,town] [extra query] [bench]      (dev server on :4340, or EC3D_ORIGIN; GPU=intel for the other card)
import { chromium } from 'playwright'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const [out, scenes = 'snow,mud,dirt,town', extra = '', bench] = process.argv.slice(2), origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340', lock = (c) => execFileSync('node', ['D:/plajah-tmp/browserlock/lock.mjs', c, 'ec-ground']); fs.mkdirSync(out, { recursive: true });
const SCENES = { snow: [['winter', 'snow', 9], -176], mud: [['spring', 'heavyRain', 11], -176], dirt: [['summer', 'clear', 8.5], -176], town: [['winter', 'snow', 15], -10], sunsnow: [['winter', 'clear', 9, { snowCover: 0.95 }], -200], thaw: [['winter', 'cloudy', 13, { snowCover: 0.35, wet: 0.5 }], -200] };
lock('acquire'); const args = ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-dawn-features=allow_unsafe_apis', '--disable-frame-rate-limit', '--disable-gpu-vsync'];
const browser = await chromium.launch({ channel: process.env.GPU === 'intel' ? 'chromium' : 'chrome', headless: true, args });
const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a), page = await browser.newPage({ viewport: process.env.GPU === 'intel' ? { width: 1280, height: 720 } : { width: 1600, height: 900 } }), seen = new Set();
async function open() {
  if (process.env.GPU === 'intel') await page.addInitScript(() => { const ask = GPU.prototype.requestAdapter; GPU.prototype.requestAdapter = function (o) { return ask.call(this, { ...o, powerPreference: 'low-power' }); }; });
  page.on('console', (m) => { const t = m.text(); if ((m.type() === 'error' || m.type() === 'warning' || /GPU /.test(t)) && !/Failed to load resource|DevTools|preload|Clock|AudioContext|powerPref|renderAsync|AttributeNode/.test(t) && !seen.has(t.slice(0, 80)) && seen.size < 9) { seen.add(t.slice(0, 80)); say(t.slice(0, 900)); } }); page.on('pageerror', (e) => say(e.message));
  await page.goto(`${origin}/?season=winter&sky=snow&hour=9&q=${process.env.Q ?? (process.env.GPU === "intel" ? "medium" : "high")}&fps60&opening=0&nofoewarm&nosea&nobuildmark&${extra}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.player, null, { timeout: 150000 }); say('loaded');
  await page.evaluate(() => { window.eraclash3d.begin(); }); await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 100000, polling: 500 }); say('playing'); await page.waitForTimeout(2500);
}
async function run(name) {
  const [day, z] = SCENES[name];
  await page.evaluate(([[season, sky, hour, more], z]) => { const g = window.eraclash3d, c = g.climate; g.hold(null); g.pause(false); c.season = season; c.sky = sky; c.hour = hour; const m = { snow: { cloud: 0.9, snow: 0.8, snowCover: 0.95 }, heavyRain: { cloud: 1, rain: 1, wet: 1 }, clear: { cloud: 0.05 }, cloudy: { cloud: 0.7 } }[sky]; Object.assign(c, { rain: 0, snow: 0, wet: 0, snowCover: 0 }, m, more ?? {}); c.frozenClock = c.frozenSky = true;
    g.warp(z); g.player.camYaw = Math.PI; }, [day, z]);
  // walk him up the road at a set 30 steps a second, then look at what he left
  const info = await page.evaluate(async ([z, name]) => { const g = window.eraclash3d, T = g.THREE, p = g.player.object, frame = () => new Promise((r) => requestAnimationFrame(r)); const e = g.world.heightAt;
    for (const m of g.enemies) m.object.visible = false; for (let i = 0; i < 40; i++) { g.softFrame(1 / 30); await frame(); }
    g.player.keys.add('KeyW'); for (let i = 0; i < 170; i++) { const q = p.position, tz = q.z + 3; g.player.camYaw = Math.atan2(Math.sin(tz * 0.028) * 7 + 0.4 - q.x, 3) + Math.PI; g.simulate(1 / 30); g.softFrame(1 / 30); if (i % 3 === 0) await frame(); } g.player.keys.delete('KeyW'); for (let i = 0; i < 20; i++) { g.simulate(1 / 30); g.softFrame(1 / 30); }
    const c = g.camera, y = p.rotation.y, S = Math.sin(y), k = Math.cos(y), at = (f, r, h) => { const x = p.position.x + S * f - k * r, zz = p.position.z + k * f + S * r; return new T.Vector3(x, e(x, zz) + h, zz); };
    const V = window.__views = { back: [at(1.6, 0.5, 1.55), at(-3.2, 0, 0)], low: [at(-3.4, 0.7, 0.42), at(-0.6, 0, 0.15)], down: [at(-1.6, 0.25, 1.25), at(-1.0, 0, 0)], wide: [at(-9, 1.5, 2.6), at(3, 0, 0.4)] }; window.__v = 'back';
    g.hold(() => { const [a, b] = V[window.__v]; c.position.copy(a); c.up.set(0, 1, 0); c.lookAt(b); c.updateMatrixWorld(); }); g.pause(true); if (document.getElementById('hideui')) document.getElementById('hideui').remove(); const st = document.createElement('style'); st.id = 'hideui'; st.textContent = 'body *{visibility:hidden!important} #view, #view canvas{visibility:visible!important}'; document.head.append(st);
    const u = new Float32Array(8), row = []; for (let d = -8; d <= 8; d += 2) { g.world.under(p.position.x + d, p.position.z, u); row.push([u[0] - e(p.position.x + d, p.position.z), u[3], u[4]].map((v) => +v.toFixed(2)).join('/')); }
    return { under: row, pos: p.position.toArray().map((v) => +v.toFixed(1)), prints: g.soft?.stats.prints, ground: g.soft && { ...g.soft.layer.stats, show: g.soft.layer.focus.value.w, sheet: g.soft.layer.sheet.stats }, wet: g.climate.wet, snow: g.climate.snowCover }; }, [z, name]);
  say(name, JSON.stringify(info));
  for (const v of ['back', 'low', 'down', 'wide']) { await page.evaluate((v) => { window.__v = v; }, v); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}-${v}.png` }); if (v !== 'back' && v !== 'low') { await page.evaluate(() => { window.eraclash3d.soft.enabled = false; }); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${name}-${v}-off.png` }); await page.evaluate(() => { window.eraclash3d.soft.enabled = true; }); } }
}
// with and without the ground, turn about at one resolution; the card's own clock
async function timing(name) {
  say(name, 'gpu ms', JSON.stringify(await page.evaluate(async () => { const g = window.eraclash3d, S = g.soft, wait = (ms) => new Promise((r) => setTimeout(r, ms)), got = { on: [], off: [] }, h = [];
    window.__v = 'wide'; for (let k = 0; k < 10; k++) { const on = k % 2 === 0; S.enabled = on; S.layer.mesh.visible = on; await wait(500); for (let i = 0; i < 12; i++) { await wait(45); const p = g.perf(); if (p.gpuMs != null) got[on ? 'on' : 'off'].push(p.gpuMs); h.push(p.internalH); } }
    S.enabled = S.layer.mesh.visible = true; const mid = (a) => +a.sort((x, y) => x - y)[a.length >> 1]?.toFixed(2); return { on: mid(got.on), off: mid(got.off), height: [Math.min(...h), Math.max(...h)], cpuMs: +S.layer.stats.cpuMs.toFixed(2) }; })));
}
try { await open(); for (const s of scenes.split(',')) { if (s === 'none') break; await run(s); if (bench) await timing(s); } } catch (e) { say(String(e).slice(0, 300), await page.evaluate(() => JSON.stringify([window.eraclash3d?.state?.mode, document.getElementById('loading')?.textContent?.slice(0, 200)])).catch(() => '')); } finally { await browser.close(); lock('release'); }
