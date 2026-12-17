// Era Clash 3D: the rowing boat at sea. Starts the naval opening, rows and steers it through the real key handler
// (and the pad stick), logs how the boat answers, and photographs the hull in the swell (no sea inside it).
//   static bundle on :3240 (launch config era-clash-static), then: node scripts/eraclash3d/boatShots.mjs [outDir] [query]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'games/era-clash-3d/review/boat';
const query = process.argv[3] ?? 'hour=17.5&sky=cloudy&season=spring&q=high&opening=0';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
const base = process.env.ERA_URL ?? 'http://127.0.0.1:3240/games/era-clash/3d/play/';
if (process.env.NAVAL_BASE_RAIDER) await page.route(/characters\/wako_[a-z]+\.glb/, (route) => route.fulfill({ path: 'public/games/era-clash/3d/assets/characters/raider.glb', contentType: 'model/gltf-binary' }));
page.on('console', (m) => { const t = m.text(); if (/error|naval|eraclash3d\]/i.test(t) && !/DevTools|vec3\(\)/.test(t)) console.log('[page]', t.slice(0, 240)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${base}?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.naval, null, { timeout: 900000, polling: 3000 });
await page.evaluate(() => window.eraclash3d.begin());
// the reading and the loading curtain cover the game until play: shoot only once the sea is on screen
await page.waitForFunction(() => window.eraclash3d.state.mode === 'play' && !window.eraclash3d.opening?.active && getComputedStyle(document.getElementById('prologue') ?? document.body).display === 'none', null, { timeout: 900000, polling: 2000 }).catch(() => console.log('play: not reached'));
await page.waitForTimeout(3000);
const settle = async (n = 6, limit = 240000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    const a = await page.evaluate(() => window.__f).catch(() => null);
    await page.waitForTimeout(2000);
    const b = await page.evaluate(() => window.__f).catch(() => null);
    if (a !== null && b !== null && b - a >= n) return;
  }
  console.log('settle: gave up');
};
await settle();
const boat = () => page.evaluate(() => {
  const E = window.eraclash3d, r = E.naval.c.rafts.list[E.naval.boat];
  return { riding: E.naval.c.rafts.riding === E.naval.boat, pos: [+r.pos.x.toFixed(1), +r.pos.z.toFixed(1)], yaw: +(r.yaw * 180 / Math.PI).toFixed(0), speed: +Math.hypot(r.vel.x, r.vel.z).toFixed(2), pull: +(r.pull ?? 0).toFixed(2),
    hint: document.getElementById('qHint')?.textContent ?? '', card: document.querySelector('#card, .card')?.textContent?.slice(0, 120) ?? '' };
});
const shot = async (name) => { await settle(4); const f = path.join(out, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 86, timeout: 300000 }); console.log('wrote', f, JSON.stringify(await boat())); };
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };

console.log('start', JSON.stringify(await boat()));
await shot('01-start');
await hold(['KeyW'], 3500); console.log('after W 3.5s', JSON.stringify(await boat()));
await page.keyboard.down('KeyW'); await page.waitForTimeout(600); await shot('02-rowing'); await page.keyboard.up('KeyW');
await hold(['KeyW', 'KeyA'], 2500); console.log('after W+A 2.5s', JSON.stringify(await boat()));
await hold(['KeyS'], 2500); console.log('after S 2.5s', JSON.stringify(await boat()));
// the pad's left stick (what Kenne used): straight ahead, then hard right
await page.evaluate(() => { window.__pad = (x, y) => window.eraclash3d.player.stick.set(x, y); window.__pad(0, 1); });
await page.waitForTimeout(2500); console.log('stick ahead 2.5s', JSON.stringify(await boat()));
await page.evaluate(() => window.__pad(1, 0.3)); await page.waitForTimeout(2500); console.log('stick right 2.5s', JSON.stringify(await boat()));
await page.evaluate(() => window.__pad(0, 0));
// the hull in the swell, from close behind and low beside: no sea inside her
// a held camera (the loop re-applies it each frame): `back` metres behind the stern, `side` off the beam, `up` high
await page.evaluate(() => { window.__cam = (back, side, up) => { const E = window.eraclash3d; E.hold(() => {
  const r = E.naval.c.rafts.list[E.naval.boat], T = E.THREE, f = new T.Vector3(Math.sin(r.yaw), 0, Math.cos(r.yaw)), s = new T.Vector3(f.z, 0, -f.x);
  E.camera.position.copy(r.pos).addScaledVector(f, -back).addScaledVector(s, side).setY(r.pos.y + up); E.camera.lookAt(r.pos.x, r.pos.y + 0.3, r.pos.z);
}); }; });
await page.evaluate(() => window.__cam(5.5, 0.6, 4.2));
await shot('03-hull-behind');
await page.evaluate(() => window.__cam(1.2, 6, 1.6));
await shot('04-hull-side');
// alongside a wakō ship: her hull from the boat, and her deck from aboard
await page.evaluate(() => {
  const E = window.eraclash3d, n = E.naval, T = E.THREE, s = n.raiders[0].ship, b = E.naval.c.rafts.list[n.boat];
  const side = new T.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
  b.pos.set(s.pos.x + side.x * 5.2, b.pos.y, s.pos.z + side.z * 5.2); b.yaw = s.yaw;
});
await page.evaluate(() => window.__cam(-1, -7, 3.2));
await shot('05-alongside');
// the calm harbour inside the mole: the boat at rest by the quay
await page.evaluate(() => { const E = window.eraclash3d, b = E.naval.c.rafts.list[E.naval.boat]; b.pos.set(-36, b.pos.y, -486); b.vel.set(0, 0, 0); });
await page.evaluate(() => window.__cam(5, 1.5, 3.4));
await shot('06-harbour-calm');
await browser.close();
