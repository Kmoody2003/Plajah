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

/** look → reference sheet (by the sheet's hash suffix) */
export const LOOK_REFS: Record<string, string> = {
  'runner-f': 'd1e78802', 'athletic-casual': '6308f246', 'athletic-woman': '2a20397e', 'asset-sheet': 'cf2ebe50',
  'character-sheet': 'd65b2688', 'character-woman': '7e3b758b', doctor: 'c016487d', minimal: 'c6e4d06f',
  craftsman: '9b3dca05', 'elder-gent': 'ba7c77b7', architect: 'f369020e', artist: '1ef0f4c7', 'field-jacket': '45a94060',
  executive: '8edec53c', 'character-f1': '70bed6e4', 'character-f2': '7fb1c6ec', 'game-avatar': 'fe04ed91',
  biker: '03a9e11a', 'character-m1': '8e3a9835', worker: '9ada3bbd', 'smart-casual': '407b14f3', weekend: '42832bc3',
  'city-woman': '09ba7897', 'young-male': 'f1b1f00e',
};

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
    console.log(`${look}: face ${JSON.stringify(r.faceLoss)}→${r.faceLossAfterLikeness} (${r.likenessVerts} verts) body ${JSON.stringify(r.bodyLoss)} skin ${r.skin} hair ${r.hairColor} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    const j = JSON.parse(readFileSync(`${FIT_DIR}/${look}.json`, 'utf8'));
    delete j.report;
    delete j.skin; delete j.hairColor;              // the photo's highlights read too light: the looks keep their hand-set colours
    fits[look] = j;
    writeFileSync(OUT, JSON.stringify(fits, null, 1) + '\n');
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
