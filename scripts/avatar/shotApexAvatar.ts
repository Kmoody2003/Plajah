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
    return c && c.getObjectByName('driver')?.userData.avatar === 'seated';
  }, null, { timeout: 180_000, polling: 500 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/apex-walk.png` });
  await page.waitForTimeout(6500);                       // the second lap is a run
  await page.screenshot({ path: `${out}/apex-run.png` });
  for (const v of ['car', 'cut', 'pov']) {
    await page.evaluate((v) => (window as any).avatarCheck.setView(v), v);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/apex-${v}.png` });
  }
  console.log('shots saved to', out);
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
