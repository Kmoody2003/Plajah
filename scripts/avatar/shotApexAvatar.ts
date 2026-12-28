/**
 * shotApexAvatar.ts — screenshots of the player avatar in Apex (games/apex/avatar-check.html), headless. Starts its own
 * Apex Vite server in-process on :4398 (not the full 9 GB world: one car and the walker).
 *
 *   npx tsx scripts/avatar/shotApexAvatar.ts [outDir]
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'docs/avatar';
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'games/apex/vite.config.mjs', logLevel: 'warn', server: { port: 4398, strictPort: true, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 820 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 500)}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[avatar]')) console.log(`[page] ${m.text().slice(0, 400)}`); });
  await page.goto('http://127.0.0.1:4398/avatar-check.html', { timeout: 180_000 });
  await page.waitForFunction(() => {
    const c = (window as any).avatarCheck?.car;
    return c && c.getObjectByName('driver')?.userData.avatar === 'seated' && (window as any).avatarCheck.walker.avatar;
  }, null, { timeout: 180_000, polling: 500 });
  await page.waitForTimeout(3000);
  // held moments, the same in every run: whole figure walking and running, then close from in front at three points of the stride
  const still: [string, number, boolean, object][] = [['walk', 2, false, { turn: 2.2, far: 4.2, high: 1.9, look: 0.95 }], ['front', 2.3, false, { turn: 0.4, far: 4.2, high: 1.5, look: 0.95 }], ['run', 3, true, { turn: 2.2, far: 4.2, high: 1.9, look: 0.95 }],
    ['near', 2, false, { turn: 0.5, far: 1.5, high: 1.6, look: 1.42 }], ['near-1', 2.35, false, { turn: 0.5, far: 1.5, high: 1.6, look: 1.42 }], ['near-2', 2.6, false, { turn: -0.6, far: 1.5, high: 1.5, look: 1.35 }]];
  for (const [name, at, run, cam] of still) {
    await page.evaluate(([at, run, cam]) => (window as any).avatarCheck.pose(at, run, cam), [at, run, cam] as const);
    await page.waitForTimeout(700); await page.screenshot({ path: `${out}/apex-${name}.png` });
  }
  for (const v of ['car', 'cut', 'pov']) {
    await page.evaluate((v) => (window as any).avatarCheck.setView(v), v);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/apex-${v}.png` });
    if (v === 'pov') for (let k = 1; k < 4; k++) { await page.waitForTimeout(1300); await page.screenshot({ path: `${out}/apex-pov-${k}.png` }); }      // the hands, over a few seconds
  }
  console.log('shots saved to', out);
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
