// The sense of speed (src/speedFeel.ts) in the running game: the car held at set speeds along its heading, the chase view captured at each,
// with the speedometer reading. usage: node scripts/apex-speed-shots.mjs outDir   (APEX_PORT, default 4332). ~9 GB of RAM: check first.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'speed-shots'); fs.mkdirSync(out, {recursive: true});
const b = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await b.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4332}/region.html`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld, null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(8000);
await page.evaluate(() => window.regionViewer.startDrive('free'));
for (let t = 0; t < 40 && ((await page.evaluate(() => window.regionViewer.drive()?.lock ?? 1)) > 0); t++) await page.waitForTimeout(1000);
await page.evaluate(() => { const x = [...document.querySelectorAll('.pt-btn')].find((e) => /skip/i.test(e.textContent)); x?.click(); document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }); });
const report = [];
for (const mph of [0, 30, 70, 100, 130, 170]) {
  // hold the speed: each frame, the velocity is set along the car's heading (the physics still runs: it is a held cruise, not a teleport)
  await page.evaluate((v) => {
    clearInterval(window.__hold); const d = window.regionViewer.drive();
    window.__hold = setInterval(() => { const ps = d.ps, y = ps.yaw; ps.vel.x = Math.sin(y) * v; ps.vel.z = Math.cos(y) * v; }, 8);
  }, mph / 2.23694);
  await page.waitForTimeout(5000);
  const st = await page.evaluate(() => { const d = window.regionViewer.drive(); return { mps: +d.ps.speedMps.toFixed(1), fov: +window.regionViewer.camera.fov.toFixed(1) }; });
  report.push({ mph, ...st });
  await page.screenshot({path: path.join(out, `speed_${String(mph).padStart(3, '0')}.jpg`), quality: 85});
}
await page.evaluate(() => clearInterval(window.__hold));
console.log(JSON.stringify({ report, errors: errors.slice(0, 5) }));
await b.close();
