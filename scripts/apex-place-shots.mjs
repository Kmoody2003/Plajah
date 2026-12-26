// Photographs places in the running game, by day and after dark. Each shot: [name, x, z, heightOverGround, lookX, lookZ, lookHeight, timeOfDay, waitS?]
// usage: APEX_URL=http://127.0.0.1:4333 node scripts/apex-place-shots.mjs outDir shots.json [log pattern to wait for]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2]); fs.mkdirSync(out, {recursive: true});
const shots = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), need = new RegExp(process.argv[4] || '^lumina city ');
const browser = await chromium.launch({channel: 'chrome', headless: true, args: [...(process.env.WEBGL ? [] : ['--enable-unsafe-webgpu']), '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; let seen = false; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
page.on('console', (m) => { const t = m.text(); if (need.test(t)) { seen = true; console.log(t); } if (/lumina|belle isle/i.test(t) && !need.test(t)) console.log(t.slice(0, 300)); if (m.type() === 'error') errors.push(t.slice(0, 500)); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4333') + '/region.html' + (process.env.APEX_Q || ''), {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.countryShots && window.coursePaths, null, {timeout: 240000, polling: 1000});
for (let t = Date.now(); !seen && Date.now() - t < 120000;) await page.waitForTimeout(500);
await page.evaluate(() => { document.querySelectorAll('#mapCards').forEach((e) => { const p = e.closest('div[id]'); if (p) p.style.display = 'none'; }); window.regionViewer.wx.setWeather('clear', false, true); });
let tod = '';
for (const [name, x, z, h, lx, lz, lh, when, wait] of shots) {
  await page.evaluate(([x, z, h, lx, lz, lh, when]) => { const R = window.regionViewer; for (const L of R.scene?.children ?? []) if (L.name === 'labels') L.visible = false; if (when) window.setTod?.(when); R.cam(x, R.groundH(x, z) + h, z, lx, R.groundH(lx, lz) + lh, lz); }, [x, z, h, lx, lz, lh, when === tod ? '' : when]);
  tod = when; await page.waitForTimeout((wait ?? 7) * 1000);
  // read the canvas itself: a page screenshot waits for the compositor, which a busy GPU can keep waiting for a minute
  const jpg = await page.evaluate(() => new Promise((ok) => { let n = 0; const t0 = performance.now(), f = () => { if (++n < 5) requestAnimationFrame(f); else ok([window.regionViewer.renderer.domElement.toDataURL('image/jpeg', 0.85), Math.round((performance.now() - t0) / 4)]); }; requestAnimationFrame(f); }));
  fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(jpg[0].split(',')[1], 'base64'));
  console.log(name, jpg[1] + ' ms a frame', JSON.stringify(await page.evaluate(() => ({city: window.__lumina?.city?.stats?.(), info: window.regionViewer.renderer?.info?.render?.triangles, draws: window.regionViewer.renderer?.info?.render?.drawCalls}))));
}
console.log('errors', errors.length, [...new Set(errors)].slice(0, 8));
await browser.close();
