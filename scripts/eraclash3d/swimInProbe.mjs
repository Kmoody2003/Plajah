// Slips Haru into the water beside the held tenma (the naval raid's G action) and checks he lands clear of her
// hull, outside it after a few seconds of swimming toward it, and that the camera is not inside the boat.
//   node scripts/eraclash3d/swimInProbe.mjs [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] ?? 'D:/plajah-tmp/swimin';
fs.mkdirSync(out, { recursive: true });
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${origin}/?opening=0&hour=6&sky=cloudy`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.eraclash3d?.naval && window.eraclash3d.state.mode === 'play', null, { timeout: 600000, polling: 2000 }).catch(async () => {
  await page.evaluate(() => window.eraclash3d?.begin());
  await page.waitForFunction(() => window.eraclash3d?.state.mode === 'play', null, { timeout: 600000, polling: 2000 });
});
await page.waitForTimeout(4000);
const inHull = () => page.evaluate(() => {
  const e = window.eraclash3d, n = e.naval, r = n.c.rafts.list[n.boat], p = e.player.object.position, cam = e.camera.position;
  const loc = (q) => { const s = Math.sin(r.yaw), c = Math.cos(r.yaw), dx = q.x - r.pos.x, dz = q.z - r.pos.z; return { lz: +(dx * s + dz * c).toFixed(2), lx: +(dx * c - dz * s).toFixed(2) }; };
  const inside = (l) => Math.abs(l.lz) < r.d.len / 2 && Math.abs(l.lx) < r.d.beam / 2;
  const h = loc(p), c = loc(cam);
  return { haru: h, haruInside: inside(h), cam: c, camInside: inside(c), swimming: e.player.swimming, raid: n.raidState };
});
// the G action: slip in toward the nearest unburnt ship
await page.evaluate(() => { const n = window.eraclash3d.naval; n.beginSwimApproach(n.nearestUnburntRaider(window.eraclash3d.player.object.position)); });
await page.waitForTimeout(1500);
console.log('after slip-in', JSON.stringify(await inHull()));
await page.screenshot({ path: `${out}/1-slip-in.jpg`, quality: 80, timeout: 120000 });
// swim straight back into the boat for 3 s: the hull should turn him aside
await page.evaluate(() => { const e = window.eraclash3d, n = e.naval, r = n.c.rafts.list[n.boat], p = e.player.object.position; e.player.yaw = Math.atan2(r.pos.x - p.x, r.pos.z - p.z); e.player.camYaw = e.player.yaw + Math.PI; });
await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
console.log('after swimming at the hull', JSON.stringify(await inHull()));
await page.screenshot({ path: `${out}/2-at-hull.jpg`, quality: 80, timeout: 120000 });
await browser.close();
