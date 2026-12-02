// The sheet-built world vehicles in the running game: the monster truck in free roam (V at a standstill: car -> motorbike -> monster truck),
// and the derby bowl's rivals. usage: node scripts/apex-vehicle-ingame.mjs outDir   (APEX_PORT, default 4332). ~9 GB of RAM: check first.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'vehicle-shots'); fs.mkdirSync(out, {recursive: true});
const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await b.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4332}/region.html`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld?.venues, null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(8000);
const skip = () => page.evaluate(() => { const x = [...document.querySelectorAll('.pt-btn')].find((e) => /skip/i.test(e.textContent)); x?.click(); document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }); });
// 1. the monster truck
await page.evaluate(() => window.regionViewer.startDrive('free'));
for (let t = 0; t < 40 && ((await page.evaluate(() => window.regionViewer.drive()?.lock ?? 1)) > 0); t++) await page.waitForTimeout(1000);
await skip();
const shots = {};
for (const want of ['world:moto', 'world:street', 'world:monster']) {
  for (let i = 0; i < 6 && (await page.evaluate(() => window.regionViewer.drive()?.car?.userData?.carId)) !== want; i++) { await skip(); await page.keyboard.press('KeyV'); await page.waitForTimeout(2500); }   // V cycles car -> motorbike -> street -> monster truck
  await page.waitForTimeout(6000); await skip();
  const dist = want === 'world:monster' ? 11 : 5.5;
  await page.evaluate((dd) => { const d = window.regionViewer.drive(), p = d.car.position, y = d.ps.yaw; window.regionViewer.cam(p.x + Math.sin(y + 2.2) * dd, p.y + dd * 0.3, p.z + Math.cos(y + 2.2) * dd, p.x, p.y + dd * 0.12, p.z); }, dist);
  await page.waitForTimeout(4000); const name = want.slice(6); await page.screenshot({path: path.join(out, name + '.jpg'), quality: 86});
  shots[name] = await page.evaluate(() => window.regionViewer.drive()?.car?.userData?.carId);
  await page.evaluate(() => window.regionViewer.cam());
}
const veh = shots;
// 2. the derby
if (!process.env.SKIP_DERBY) {
var ev = await page.evaluate(() => { const e = window.apexWorld.venues.events().find((x) => x.kind === 'derby' && !x.derbyMode); if (e) window.apexWorld.startVenueEvent(e); return e?.name; });
await page.waitForTimeout(20000); await skip();
await page.evaluate(() => { const d = window.regionViewer.drive(), p = d.car.position, y = d.ps.yaw; window.regionViewer.cam(p.x - Math.sin(y) * 16, p.y + 7, p.z - Math.cos(y) * 16, p.x + Math.sin(y) * 20, p.y, p.z + Math.cos(y) * 20); });
await page.waitForTimeout(5000); await page.screenshot({path: path.join(out, 'derby.jpg'), quality: 86});
}
console.log(JSON.stringify({ vehicle: veh, derby: ev, errors: errors.slice(0, 6) }));
await b.close();
