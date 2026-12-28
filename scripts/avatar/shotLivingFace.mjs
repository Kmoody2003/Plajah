// The living face on WebGPU, close: each light and each framing with the real skin light and corneas off and on, in one run (games/apex/anchor-lab.html).
//   node scripts/avatar/shotLivingFace.mjs D:/plajah-tmp/face
import { createServer } from 'vite'; import { chromium } from 'playwright'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const out = process.argv[2] || 'D:/plajah-tmp/face', port = Number(process.env.PORT || 4414); fs.mkdirSync(out, { recursive: true });
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-face'], { stdio: 'inherit' });
const server = await createServer({ configFile: 'games/apex/vite.config.mjs', logLevel: 'warn', server: { port, strictPort: true, hmr: false, watch: { ignored: ['**/*'] } } }); await server.listen();
lock('acquire'); let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errors = new Set();
  page.on('pageerror', (e) => errors.add(String(e).slice(0, 600))); page.on('console', (m) => { if (m.type() === 'error' || /TSL|WGSL|Node/.test(m.text())) errors.add(m.text().slice(0, 900)); });
  await page.goto(`http://127.0.0.1:${port}/anchor-lab.html`, { timeout: 240000 });
  await page.waitForFunction(() => window.anchorLab?.anchor.ready || window.anchorLab?.anchor.failed, null, { timeout: 400000, polling: 500 });
  await page.evaluate(() => { document.getElementById('panel').style.display = 'none'; }); await page.waitForTimeout(2500);
  for (const [name, a] of [['key', [0.7, 0.5, 1.1]], ['side', [1.5, 0.35, 0.35]], ['back', [2.6, 0.4, 0.6]]]) for (const s of ['face', 'cheek', 'hair', 'eyes', 'eyeside']) {
    if (name === 'back' && s.startsWith('eye')) continue;
    await page.evaluate(([a, s]) => { window.anchorLab.light(...a); window.anchorLab.setShot(s); }, [a, s]);
    for (const k of [0, 1]) { await page.evaluate((k) => window.anchorLab.real(k), k); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}-${s}-${k}.png` }); }
  }
  // flooded with light: what is still black here is a bad number, not a dark place
  await page.evaluate(() => { window.anchorLab.real(1); window.anchorLab.light(0.7, 0.5, 40); window.anchorLab.setShot('hair'); }); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/flood-hair.png` });
  console.log('done', [...errors].slice(0, 6));
} finally { await browser?.close(); lock('release'); await server.close(); }
process.exit(0);
