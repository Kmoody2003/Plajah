// Plays two crew lines through the game's own Voice (naval ctx) and logs the caption as it advances.
//   node scripts/eraclash3d/crewVoiceProbe.mjs
import { chromium } from 'playwright';
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${origin}/?opening=0&hour=10`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => !!window.eraclash3d?.naval, null, { timeout: 400000, polling: 2000 });
console.log('naval ready');
await page.waitForFunction(() => window.eraclash3d.opening?.active, null, { timeout: 200000, polling: 1000 }).catch(() => {});
for (let i = 0; i < 5 && await page.evaluate(() => window.eraclash3d.opening?.active); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(1500); }
await page.waitForTimeout(4000);
console.log('film skipped', await page.evaluate(() => ({ active: window.eraclash3d.opening?.active, mode: window.eraclash3d.state.mode })));
const r = await page.evaluate(async () => {
  const n = window.eraclash3d.naval; const v = n.c.voice ?? null;
  n.c.say('r-voy3-honor'); n.c.say('c-voy1-fish');
  const caps = [];
  for (let i = 0; i < 18; i++) { await new Promise((r) => setTimeout(r, 1200)); caps.push((document.getElementById('sub')?.textContent || '').replace(/\s+/g, ' ').slice(0, 80)); }
  return caps;
});
console.log(r.filter((c, i) => c !== r[i - 1]).join('\n'));
await page.screenshot({ path: 'games/era-clash-3d/review/intro/crew-voice.jpg', quality: 80, timeout: 150000 }).catch(() => {});
await browser.close();
