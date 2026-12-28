// The face at work on WebGPU: strong expressions and mouth shapes held still, then a run of frames from one to the next (games/apex/anchor-lab.html).
//   node scripts/avatar/shotMovingFace.mjs D:/plajah-tmp/move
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
  const both = (o) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (k.endsWith('*') ? [[k.slice(0, -1) + 'Left', v], [k.slice(0, -1) + 'Right', v]] : [[k, v]])));
  const FACES = { calm: {}, smile: { 'mouthSmile*': 0.85, 'cheekSquint*': 0.6, 'eyeSquint*': 0.4, 'mouthUpperUp*': 0.35, jawOpen: 0.08 }, surprise: { browInnerUp: 0.9, 'browOuterUp*': 0.8, 'eyeWide*': 0.7, jawOpen: 0.4 }, anger: { 'browDown*': 0.9, 'noseSneer*': 0.5, 'eyeSquint*': 0.4, 'mouthPress*': 0.6 },
    worry: { browInnerUp: 0.85, 'mouthFrown*': 0.6, 'eyeSquint*': 0.2 }, blink: { 'eyeBlink*': 1 }, ah: { jawOpen: 0.55, 'mouthLowerDown*': 0.3 }, oo: { mouthPucker: 0.8, mouthFunnel: 0.4, jawOpen: 0.12 }, mbp: { jawOpen: 0.15, mouthClose: 0.15 }, oh: { mouthFunnel: 0.56, jawOpen: 0.3 }, ff: { mouthRollLower: 0.6, 'mouthUpperUp*': 0.35 }, ee: { 'mouthStretch*': 0.5, 'mouthSmile*': 0.3, 'mouthLowerDown*': 0.4, jawOpen: 0.12 } };
  await page.evaluate(() => { window.anchorLab.real(1); window.anchorLab.light(0.7, 0.5, 1.1); window.anchorLab.setShot('face'); });
  const wear = (f) => page.evaluate((f) => { window.anchorLab.anchor.extraFace = f; }, f), clip = { x: 330, y: 60, width: 560, height: 760 };
  for (const [n, f] of Object.entries(FACES)) { await wear(both(f)); await page.waitForTimeout(1600); await page.screenshot({ path: `${out}/${n}.png`, clip }); }
  await wear({}); await page.waitForTimeout(1200); await wear(both(FACES.smile)); for (let i = 0; i < 8; i++) await page.screenshot({ path: `${out}/run-${i}.png`, clip });
  // a real line, with the light from the side: does she hold together while she talks?
  await wear({}); await page.evaluate(() => { window.anchorLab.light(1.5, 0.35, 0.35); window.anchorLab.speak(); }); await page.waitForTimeout(700); for (let i = 0; i < 10; i++) { await page.screenshot({ path: `${out}/talk-${i}.png`, clip }); await page.waitForTimeout(150); }
  console.log('done', [...errors].slice(0, 6));
} finally { await browser?.close(); lock('release'); await server.close(); }
process.exit(0);
