// Plays Era Clash 3D's intro end to end without skipping, logging each beat, to check the film runs on into
// Lady Sayo's opening and then play. EC3D_LOCKED=1 keeps Chrome's normal autoplay lock (no click), like a player.
//   node scripts/eraclash3d/introFull.mjs [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = process.argv[2] ?? 'D:/plajah-tmp/ecfull';
fs.mkdirSync(out, { recursive: true });
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
const args = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist'];
if (!process.env.EC3D_LOCKED) args.push('--autoplay-policy=no-user-gesture-required');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error' || /opening|prologue/i.test(m.text())) console.log('[console]', m.type(), m.text().slice(0, 200)); });
const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
await page.goto(`${origin}/?hour=19.4&sky=cloudy&season=spring`, { waitUntil: 'domcontentloaded', timeout: 180000 });
let last = '', n = 0;
for (let i = 0; i < 140; i++) {
  await page.waitForTimeout(6000);
  const s = await page.evaluate(() => {
    const e = window.eraclash3d, pr = document.getElementById('prologue');
    return {
      pro: pr?.dataset.state, proCap: document.querySelector('#prologue .pr-cap-text')?.textContent?.slice(0, 50),
      load: document.body.innerText.match(/Preparing[^\n]*/)?.[0],
      audio: e?.renderer ? undefined : undefined,
      film: e?.opening?.active, beats: e?.opening?.timing?.beats?.map((b) => b.line).join(','),
      mode: e?.state?.mode, sub: document.getElementById('sub')?.classList.contains('on') ? document.getElementById('sub').textContent.slice(0, 60) : '',
    };
  }).catch((err) => ({ err: String(err).slice(0, 100) }));
  const key = JSON.stringify({ ...s, sub: (s.sub || '').slice(0, 14), proCap: (s.proCap || '').slice(0, 14), load: undefined });
  if (key !== last) { console.log(at(), JSON.stringify(s)); last = key; await page.screenshot({ path: path.join(out, `${String(n++).padStart(2, '0')}.jpg`), quality: 70, timeout: 120000 }).catch(() => {}); }
  if (s.mode === 'play' && s.film === false && s.beats) { console.log(at(), 'reached play'); break; }
}
await browser.close();
