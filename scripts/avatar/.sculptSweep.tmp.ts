/** Sayo sculpt sweep: one designer session, one GLB per sculpt variant (SWEEP = JSON {name: {channel: value}}). */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const PORT = 4401, out = process.argv[2] ?? 'D:/plajah-tmp/sayo-rig/sweep';
const variants: Record<string, Record<string, number>> = JSON.parse(process.env.SWEEP ?? '{"base":{}}');
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 300)}`));
  for (const [name, v] of Object.entries(variants)) {
  // a fresh page per variant: the export leaves the head changed (a second export in one session scored head 0.81 vs 0.92)
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html`);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.click('[data-tab="looks"]').catch(() => {});
  await page.click('[data-look="sayo"]');
  await page.waitForTimeout(6000);
  await page.evaluate(() => { const d = (window as any).designer; d.setMotion?.('still'); d.setView('full', true); const P = d.poser; if (P) { P.idle = function () { this.begin(); this.relaxArms(1.13, 0.12); this.relaxHands(0.55); }; P.applyTransition = () => {}; P.blendUpperBody = () => {}; } (window as any).__base = { ...d.state.sculpt }; });
  {
    await page.evaluate((v) => { const d = (window as any).designer; d.state.sculpt = { ...(window as any).__base, ...v }; d.applyBody(); }, v);
    await page.waitForTimeout(5000);
    const b64: string = await page.evaluate(async (HEAD: number[]) => { (globalThis as any).SAYO_HEAD = HEAD[0]; (globalThis as any).SAYO_NECK = HEAD[1]; const m = await import('/scripts/avatar/.sayoExport.tmp.ts'); return m.exportAvatar((window as any).designer.scene); }, [Number(process.env.SAYO_HEAD ?? 1), Number(process.env.SAYO_NECK ?? 0)]);
    writeFileSync(`${out}/${name}.glb`, Buffer.from(b64, 'base64'));
    console.log('glb', name, JSON.stringify(v));
  }
  }
} finally { await browser.close(); await server.close(); }
