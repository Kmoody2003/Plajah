/**
 * shotDesigner.ts — screenshots of the Character Designer (headless; the lab's Vite server runs in-process).
 *
 *   npx tsx scripts/avatar/shotDesigner.ts [outDir]
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';

// its own port, so it runs alongside a designer server you have open on :4397
const PORT = Number(process.env.AVATAR_LAB_PORT ?? 4399);
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'docs/avatar';
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error' || /wardrobe|avatar/.test(m.text())) console.log(`[page] ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html`);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 120_000 });
  const settle = (ms = 1800) => page.waitForTimeout(ms);
  const shot = async (name: string) => { await settle(); await page.screenshot({ path: `${out}/designer-${name}.png` }); };
  await shot('looks');
  for (const look of ['doctor', 'executive', 'craftsman', 'field-jacket', 'worker', 'character-woman', 'artist', 'runner-f', 'character-f1', 'city-woman']) {
    await page.click(`[data-look="${look}"]`); await shot(`look-${look}`);
  }
  await page.click('[data-tab="outfit"]'); await page.click('[data-garment="jk-biker"]'); await shot('outfit');
  await page.click('[data-tab="hair"]'); await page.click('[data-hair="locsLong"]'); await shot('hair');
  await page.click('[data-tab="gear"]'); await page.click('[data-gear="eyw-aviator"]'); await page.click('[data-gear="cap-navy"]');
  await page.evaluate(() => (window as any).designer.setView('face', true)); await shot('gear');
  await page.click('[data-tab="looks"]'); await page.click('[data-look="race-day"]');
  await page.evaluate(() => (window as any).designer.setView('full', true)); await shot('race-day');
  console.log('shots saved to', out);
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
