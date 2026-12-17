// The harpoon from the water on a gamepad: a fake standard pad (navigator.getGamepads) holds RT, then lets go;
// logs that the draw starts, a shot is loosed on release, and B cancels back to swimming.
//   node scripts/eraclash3d/padAimProbe.mjs
import { chromium } from 'playwright';
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.addInitScript(() => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  const pad = { id: 'probe pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), vibrationActuator: null };
  window.__pad = pad;
  window.__btn = (i, on) => { pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; pad.timestamp++; };
  navigator.getGamepads = () => [pad, null, null, null];
});
await page.goto(`${origin}/?opening=0&hour=6&sky=cloudy`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.eraclash3d?.naval && window.eraclash3d.state.mode === 'play', null, { timeout: 600000, polling: 2000 });
await page.waitForTimeout(3000);
const st = () => page.evaluate(() => { const a = window.eraclash3d.naval.aim; const e = window.eraclash3d; return { raid: e.naval.raidState, aiming: a.active, drawing: a.drawing, flying: !!a.flight, mode: e.state.mode, paused: e.timing.paused, telling: e.timing.telling, rt: navigator.getGamepads()[0]?.buttons[7]?.pressed, padClass: document.documentElement.classList.contains('pad'), film: e.opening?.active, draws: window.__draws ?? 0, prologue: getComputedStyle(document.getElementById('prologue') ?? document.body).display }; });
const aim = async () => {
  await page.evaluate(() => { const n = window.eraclash3d.naval; const r = n.nearestUnburntRaider(window.eraclash3d.player.object.position); n.beginSwimApproach(r); n.activeRaider = r; r.peeked = true; n.startHarpoonAim(); });
  await page.waitForTimeout(1500);
};
await aim();
await page.evaluate(() => { const a = window.eraclash3d.naval.aim, f = a.setDraw.bind(a); a.setDraw = (d) => { window.__draws = (window.__draws ?? 0) + 1; return f(d); }; });
console.log('aiming', JSON.stringify(await st()));
await page.evaluate(() => { const P = window.eraclash3d.pad, h = P.h; window.__calls = []; window.__polls = 0; const op = P.poll.bind(P); P.poll = () => { window.__polls++; return op(); }; for (const k of ['press', 'release', 'telling', 'playing', 'mapOpen']) { const f = h[k]; h[k] = (...a) => { const r = f(...a); if (k === 'press' || k === 'release' || r) window.__calls.push(k + '(' + a.join() + ')=' + r); return r; }; } });
await page.waitForFunction(() => window.__polls > 40, null, { timeout: 180000, polling: 500 });   // past the aim's shader compile (headless stalls for seconds)
await page.evaluate(() => window.__btn(7, true)); await page.waitForFunction(() => window.__calls.some((c) => c.startsWith('press')), null, { timeout: 60000, polling: 100 }).catch(() => {}); await page.waitForTimeout(600);
console.log('hook calls while RT held', JSON.stringify(await page.evaluate(() => window.__calls.slice(0, 12))), 'prev7', await page.evaluate(() => window.eraclash3d.pad.prev[7]), 'polls', await page.evaluate(() => window.__polls), 'padFound', await page.evaluate(() => !!window.eraclash3d.pad.pad()), 'manual', await page.evaluate(() => { window.__calls = []; return window.__calls.slice(0, 6); }));
console.log('RT held', JSON.stringify(await st()));
await page.evaluate(() => window.__btn(7, false)); await page.waitForFunction(() => window.__calls.some((c) => c.startsWith('release')), null, { timeout: 60000, polling: 100 }).catch(() => {});
console.log('RT let go', JSON.stringify(await st()));
await page.waitForTimeout(2500);
console.log('after the shot', JSON.stringify(await st()));
// B cancels an aim back to swimming
if (!(await st()).aiming) await aim();
await page.evaluate(() => window.__btn(1, true)); await page.waitForTimeout(200); await page.evaluate(() => window.__btn(1, false)); await page.waitForTimeout(500);
console.log('after B', JSON.stringify(await st()));
await browser.close();
