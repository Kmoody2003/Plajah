/**
 * fitLooks.ts — fit every Look to its reference turnaround sheet (components/avatar/dev/lookFitter.ts), headless, and
 * write playkit/avatar/wardrobe/lookFits.json (merged into LOOKS by catalog.ts). Side-by-sides land in
 * D:\Plajah Runtime\avatar\bases\fit\<look>.jpg.
 *
 *   npx tsx scripts/avatar/fitLooks.ts                 # all
 *   npx tsx scripts/avatar/fitLooks.ts doctor worker   # some
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const PORT = Number(process.env.AVATAR_LAB_PORT ?? 4399);
const FIT_DIR = 'D:/Plajah Runtime/avatar/bases/fit';
const OUT = 'playkit/avatar/wardrobe/lookFits.json';

import { LOOK_REFS } from './lookRefs';
const NO_FRONT = new Set(['field-jacket']);

const only = process.argv.slice(2);
const server = await createServer({ configFile: 'avatar-lab.vite.config.mjs', logLevel: 'warn', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const fits: Record<string, unknown> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => console.log(`[page error] ${String((e as Error).stack ?? e).slice(0, 600)}`));
  await page.goto(`http://127.0.0.1:${PORT}/avatar-designer.html`);
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 120_000 });
  await page.evaluate(`import('/components/avatar/dev/lookFitter.ts')`);
  await page.waitForFunction(() => (window as any).lookFitter, null, { timeout: 60_000 });
  const refs: string[] = await page.evaluate(`fetch('/__refs/').then((r) => r.json())`);
  for (const [look, hash] of Object.entries(LOOK_REFS)) {
    if (only.length && !only.includes(look)) continue;
    const file = refs.find((f) => f.includes(hash));
    if (!file) { console.log(`skip ${look}: no sheet ${hash}`); continue; }
    const t0 = Date.now();
    const r: any = await page.evaluate(([l, f]) => (window as any).lookFitter.fitLook(l, f), [look, file] as const);
    console.log(`${look}: face ${JSON.stringify(r.faceLoss)}→${r.faceLossAfterLikeness} (${r.likenessVerts} verts, ${r.likenessFrom}) identity ${JSON.stringify(r.identity)} body ${JSON.stringify(r.bodyLoss)} skin ${r.skin} hair ${r.hairColor} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    console.log('  head', JSON.stringify(await page.evaluate(`window.__headFit ?? null`)), 'hair', JSON.stringify(await page.evaluate(`window.__hairFit ?? null`)));
    const j = JSON.parse(readFileSync(`${FIT_DIR}/${look}.json`, 'utf8'));
    delete j.report;
    // sheets without a front view: their "face" is a profile, so nothing face-related is kept
    if (NO_FRONT.has(look)) { delete j.likeness; delete j.faceTint; delete j.sculpt; delete j.hairShape; delete j.iris; }
    // skin and hair colour are kept: they are matched through the render now (the face tint is made against this skin)
    if (NO_FRONT.has(look)) { delete j.skin; delete j.hairColor; }
    fits[look] = j;
    for (let tries = 0; ; tries++) {                // Windows sometimes holds the file a moment (an editor or watcher)
      try { writeFileSync(OUT, `${JSON.stringify(fits, null, 1)}\n`); break; }
      catch (e) { if (tries > 40) throw e; await new Promise((r) => setTimeout(r, 500)); }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
