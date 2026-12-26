// Photographs a course from the driver's seat: sets the car down at evenly spaced places round the lap and saves what the player sees at each.
// Much quicker than driving it, and everything that loads round the car (street edges, lamps, near buildings) is there, which a free camera misses.
// usage (repo root): node scripts/apex-course-photos.mjs outDir course_id[:photos][@night] ...      env: APEX_URL, WAIT (seconds at each place, default 3)
import {chromium} from 'playwright';
import fs from 'node:fs';
const [out, ...jobs] = process.argv.slice(2), WAIT = +(process.env.WAIT || 3) * 1000; fs.mkdirSync(out, {recursive: true});
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 960, height: 540}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4332') + '/region.html?intro=off&telemetry=off', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.coursePaths, null, {timeout: 300000, polling: 1000});
await page.waitForTimeout(6000);
for (const job of jobs) {
  const [, id, num, tod] = /^([a-z0-9_]+)(?::(\d+))?(?:@(\w+))?$/i.exec(job), N = +(num || 8);
  await page.evaluate(([id, t]) => { window.setTod?.(t); window.regionViewer.wx.setWeather('clear', false, true); window.regionViewer.startDrive(id); }, [id, tod || 'noon']);
  await page.waitForTimeout(6000);
  for (let k = 0; k < N; k++) {
    const at = await page.evaluate(([id, f]) => {
      const R = window.regionViewer, P = window.coursePaths()[id]?.map((p) => [p.x, p.z]) ?? R.meta.circuits[id].xz, i = Math.floor(f * P.length), a = P[i], b = P[(i + 3) % P.length], ps = R.drive()?.ps; if (!ps) return null;
      ps.pos.x = a[0]; ps.pos.z = a[1]; ps.pos.y = R.groundH(a[0], a[1], ps.pos.y) + 0.4; ps.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); ps.forwardSpeed = 0; ps.vel?.set?.(0, 0, 0); return [Math.round(a[0]), Math.round(a[1])];
    }, [id, (k + 0.5) / N]);
    if (!at) { console.log(id, 'no car'); break; }
    await page.waitForTimeout(WAIT);
    const r = await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => { const p = window.regionViewer.drive()?.ps.pos; ok([window.regionViewer.renderer.domElement.toDataURL('image/jpeg', 0.85), p && [Math.round(p.x), Math.round(p.z)]]); }))));
    const name = `${id}-${tod || 'noon'}-${String(k).padStart(2, '0')}`; fs.writeFileSync(`${out}/${name}.jpg`, Buffer.from(r[0].split(',')[1], 'base64')); console.log(name, 'set', at, 'car', r[1]);
  }
}
console.log('errors', errors.length, errors.slice(0, 4)); await browser.close(); process.exit(0);
