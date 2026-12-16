// End-to-end check of Era Clash 3D's intro: the Read Prologue's stills while the world loads, the cut to the
// in-engine film (opening.ts intro beats, then Sayo's six), captions on screen, and Skip into play.
//   node scripts/eraclash3d/introFlow.mjs [outDir] [desktop|phone|tv]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'games/era-clash-3d/review/intro';
const form = process.argv[3] ?? 'desktop';
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
fs.mkdirSync(out, { recursive: true });
const FORMS = {
  desktop: { viewport: { width: 1280, height: 720 }, q: '' },
  phone: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, q: '' },
  tv: { viewport: { width: 1920, height: 1080 }, q: '&tv=1' },
};
const f = FORMS[form];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: f.viewport, isMobile: f.isMobile, hasTouch: f.hasTouch, deviceScaleFactor: f.deviceScaleFactor });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
await page.goto(`${origin}/?hour=19.4&sky=cloudy&season=spring${f.q}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
const shot = async (name) => { await page.screenshot({ path: path.join(out, `${form}-${name}.jpg`), quality: 80, timeout: 150000 }); console.log(at(), 'shot', name); };
await page.waitForTimeout(6000);
const pro = await page.evaluate(() => ({ state: document.getElementById('prologue')?.dataset.state, cap: document.querySelector('#prologue .pr-cap-text')?.textContent?.slice(0, 80) }));
console.log(at(), 'prologue', pro);
await shot('1-stills');
// wait for the film to own the camera
await page.waitForFunction(() => window.eraclash3d?.opening?.active, null, { timeout: 600000, polling: 500 });
const first = await page.evaluate(() => window.eraclash3d.opening.timing.beats.map((b) => b.line));
console.log(at(), 'film started with', first);
for (let i = 0; i < 3; i++) {
  await page.waitForTimeout(7000);
  const st = await page.evaluate(() => ({ beats: window.eraclash3d.opening.timing.beats.map((b) => b.line), sub: document.getElementById('sub')?.classList.contains('on') ? document.getElementById('sub').textContent.slice(0, 120) : null, sup: document.getElementById('openSuper')?.textContent }));
  console.log(at(), JSON.stringify(st));
  await shot(`2-film-${i}`);
}
// skip: the pad B / Esc / the on-screen button all call opening.skip()
if (f.hasTouch) await page.tap('#openSkip'); else await page.keyboard.press('Escape');
await page.waitForTimeout(4000);
const after = await page.evaluate(() => ({ active: window.eraclash3d.opening.active, skipped: window.eraclash3d.opening.timing.skipped }));
console.log(at(), 'after skip', after);
await shot('3-after-skip');
await browser.close();
