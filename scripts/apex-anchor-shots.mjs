// Race-day anchor lab shots (games/apex/anchor-lab.html), headless Chrome on WebGPU: each framing, a burst while she speaks a line
// (the lips and the wind), on its own Apex Vite server (:4413 unless APEX_ANCHOR_PORT).  usage: node scripts/apex-anchor-shots.mjs D:/plajah-tmp/rhea/lab
import {createServer} from 'vite';
import {chromium} from 'playwright';
import fs from 'node:fs';
const out = process.argv[2] || 'D:/plajah-tmp/rhea/lab'; fs.mkdirSync(out, {recursive: true});
const port = Number(process.env.APEX_ANCHOR_PORT || 4413);
const server = await createServer({configFile: 'games/apex/vite.config.mjs', logLevel: 'warn', server: {port, strictPort: true, hmr: false, watch: {ignored: ['**/*']}}});
await server.listen();
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required']});
try {
  const page = await browser.newPage({viewport: {width: 1600, height: 900}});
  page.on('pageerror', (e) => console.log('[page error]', String(e).slice(0, 500)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || /anchor|avatar/.test(m.text())) console.log('[page]', m.type(), m.text().slice(0, 300)); });
  page.on('response', (r) => { if (r.status() >= 400) console.log('[404]', r.status(), r.url()); });
  await page.goto(`http://127.0.0.1:${port}/anchor-lab.html${process.env.LABQ ?? ""}`, {timeout: 240000});
  await page.waitForFunction(() => window.anchorLab?.anchor.ready || window.anchorLab?.anchor.failed, null, {timeout: 300000, polling: 500});
  await page.waitForTimeout(2500);
  if (process.env.PROBE) { console.log(await page.evaluate(process.env.PROBE)); if (process.env.SHOTS === '') throw new Error('probe only'); }
  const shots = (process.env.SHOTS || 'open,filler,pit,wide,side').split(',');
  for (const s of shots) {
    await page.evaluate((s) => window.anchorLab.setShot(s), s);
    await page.waitForTimeout(800);
    if (!process.env.QUIET) await page.evaluate((id) => window.anchorLab.speak(id), s === 'pit' ? 'pitlane' : s === 'filler' ? 'filler-c' : 'open-a');
    for (let i = 0; i < (s === 'open' ? 6 : 3); i++) {
      await page.waitForTimeout(450);
      const st = await page.evaluate(() => document.getElementById('stat').textContent);
      const f = `${out}/${s}-${i}.png`; await page.screenshot({path: f}); console.log(f, st);
    }
  }
} finally { await browser.close(); await server.close(); }
process.exit(0);
