// Pop-in check: a held 70 mph cruise in free roam; every half second it records, per vegetation species, the live fade-out band against
// what is drawn and the instance cap (a band ending where the plants end = no hard edge), and screenshots a few frames.
// usage: node scripts/apex-popin-check.mjs outDir [tier]   (APEX_PORT, default 4333; tier: '' or 'low' adds ?tier=low)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'popin'); fs.mkdirSync(out, {recursive: true});
const tier = process.argv[3] ? `?tier=${process.argv[3]}` : '';
const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await b.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4333}/region.html${tier}`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld, null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(8000);
await page.evaluate(() => window.regionViewer.startDrive('free'));
for (let t = 0; t < 40 && ((await page.evaluate(() => window.regionViewer.drive()?.lock ?? 1)) > 0); t++) await page.waitForTimeout(1000);
await page.evaluate(() => { const x = [...document.querySelectorAll('.pt-btn')].find((e) => /skip/i.test(e.textContent)); x?.click(); document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }); });
await page.evaluate((v) => { const d = window.regionViewer.drive(); window.__hold = setInterval(() => { const ps = d.ps, y = ps.yaw; ps.vel.x = Math.sin(y) * v; ps.vel.z = Math.cos(y) * v; }, 8); }, 70 / 2.23694);
const samples = [];
for (let k = 0; k < 40; k++) {
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => { let veg = null; window.regionViewer.scene.traverse((o) => { if (o.userData?.veg) veg = o.userData.veg; }); return veg ? veg.fadeReport() : null; });
  samples.push(r);
  if (k % 10 === 5) await page.screenshot({path: path.join(out, `drive_${k}.jpg`), quality: 82});
}
await page.evaluate(() => clearInterval(window.__hold));
// summary per species: how often it was capped, the nearest the fade-out ended, and the base band
const sum = {};
for (const s of samples.filter(Boolean)) for (const e of s) {
  const o = sum[e.name] ??= { base: e.base, minEnd: 1e9, capped: 0, n: 0, minDrawn: 1e9 };
  o.minEnd = Math.min(o.minEnd, e.fadeOut[1]); o.n++; if (e.drawn >= e.cap) o.capped++; o.minDrawn = Math.min(o.minDrawn, e.drawn);
}
console.log(JSON.stringify({ species: sum, grassSeries: samples.filter(Boolean).map((s) => s.find((e) => e.name === 'grass').fadeOut[1]), midSeries: samples.filter(Boolean).map((s) => s.find((e) => e.name === 'grassMid').fadeOut[1]), errors: errors.slice(0, 4) }, null, 0));
await b.close();
