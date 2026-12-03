/**
 * shotFace.ts — DEVELOPMENT: headless pictures of the face rig in the Character Designer.
 *
 *   npx tsx scripts/avatar/shotFace.ts <outDir> expr <look> [<look> …]         each look in every expression
 *   npx tsx scripts/avatar/shotFace.ts <outDir> perf <look> [seconds…]         the look's performance at these times
 *
 * Saves <outDir>/<look>-<expression>.png or <look>-t<seconds>.png (the 3D view only, face close-up).
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.env.AVATAR_LAB_PORT ?? 4399);
const [out, mode, ...rest] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const EXPRESSIONS = ['neutral', 'smile', 'grin', 'surprised', 'focused', 'angry', 'sad', 'ooh', 'wink', 'fear', 'disgust', 'contempt'];
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[page] ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html?context=apex&role=dev`);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 120_000 });
  const canvas = page.locator('canvas').first();
  const frame = async (yaw = 0) => {
    await page.evaluate((yaw) => { const d = (window as any).designer, h = d.headHeight(); d.controls.target.set(0, h - 0.01, 0.02); d.camera.position.set(Math.sin(yaw) * 0.6, h - 0.01, Math.cos(yaw) * 0.6); }, yaw);
    await page.waitForTimeout(250);
  };
  const still = () => page.evaluate(() => { const f = (window as any).designer.face; f.blinkAt = 1e9; f.blinkT = -1; f.jumpAt = 1e9; f.jump = { yaw: 0, pitch: 0 }; });
  const pick = async (look: string) => { await page.click(`[data-look="${look}"]`); await page.waitForTimeout(6500); await still(); };
  if (mode === 'expr') {
    for (const look of rest) {
      await pick(look);
      for (const e of EXPRESSIONS) {
        await page.evaluate((e) => { (window as any).designer.state.expression = e; }, e);
        await page.waitForTimeout(700); await frame();
        await canvas.screenshot({ path: `${out}/${look}-${e}.png` });
      }
      await page.evaluate(() => { (window as any).designer.state.expression = 'neutral'; });
      console.log(`${look}: ${EXPRESSIONS.length} expressions`);
    }
  } else {
    const look = rest[0], times = rest.slice(1).map(Number);
    await pick(look);
    await page.evaluate(() => (window as any).designer.togglePerformance());
    await page.waitForTimeout(800);
    for (const t of times) {
      await page.evaluate((t) => { const f = (window as any).designer.face; f.rate = 0; f.time = t; }, t);
      await frame();
      await canvas.screenshot({ path: `${out}/${look}-t${t}.png` });
    }
    console.log(`${look}: ${times.length} frames, playing ${await page.evaluate(() => (window as any).designer.face.playing)}`);
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
