/**
 * runLab.ts — run the avatar lab headless: start its Vite server in-process, open it in Playwright Chromium, run
 * base bodies through the rig builder (body.glb → body.vrm) and the expression read-back, then shut down.
 *
 *   npx tsx scripts/avatar/runLab.ts                    # every base
 *   npx tsx scripts/avatar/runLab.ts m-adult f-adult    # just these
 *   npx tsx scripts/avatar/runLab.ts --build-only m-adult
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';

// its own port, so it runs alongside a designer server you have open on :4397
const PORT = Number(process.env.AVATAR_LAB_PORT ?? 4399);

const args = process.argv.slice(2);
const buildOnly = args.includes('--build-only');
const ids = args.filter((a) => !a.startsWith('--'));

const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[page] ${m.text().slice(0, 400)}`); });
  page.on('pageerror', (e) => console.log(`[page error] ${String(e).slice(0, 400)}`));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => (window as any).avatarLab, null, { timeout: 120_000 });
  const todo = ids.length ? ids : ['f-adult', 'm-adult', 'f-athletic', 'm-athletic', 'f-full', 'm-full', 'f-elder', 'm-elder'];
  for (const id of todo) {
    const build: any = await page.evaluate((i) => (window as any).avatarLab.build(i), id);
    console.log(`${build.ok ? 'BUILT' : 'FAILED'} ${id}`, JSON.stringify(build).slice(0, 600));
    if (!build.ok) { failed++; continue; }
    if (buildOnly) continue;
    const scores = await page.evaluate((i) => (window as any).avatarLab.sheet(i), id);
    console.log(`SHEET ${id}`, JSON.stringify(scores));
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
