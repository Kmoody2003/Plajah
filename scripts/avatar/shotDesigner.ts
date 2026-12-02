/**
 * shotDesigner.ts — screenshots of the Character Designer (headless; the lab's Vite server runs in-process).
 *
 *   npx tsx scripts/avatar/shotDesigner.ts [outDir]
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'docs/avatar';
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[page] ${m.text().slice(0, 300)}`); });
  await page.goto('http://127.0.0.1:4397/avatar-designer.html');
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 120_000 });
  const settle = () => page.waitForTimeout(1600);
  await settle();
  await page.screenshot({ path: `${out}/designer-body.png` });
  await page.click('[data-preset="f-athletic"]'); await settle();
  await page.screenshot({ path: `${out}/designer-preset.png` });
  await page.click('[data-tab="face"]'); await page.click('[data-expr="smile"]');
  await page.evaluate(() => (window as any).designer.setView('face', true)); await page.waitForTimeout(2200);
  await page.screenshot({ path: `${out}/designer-face.png` });
  await page.click('[data-tab="hair"]'); await page.click('[data-expr]').catch(() => {});
  await page.evaluate(() => { const d = (window as any).designer; d.state.expression = 'neutral'; d.setView('full', true); }); await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/designer-hair.png` });
  console.log('shots saved to', out);
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
