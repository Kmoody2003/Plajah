// games/apex/tools/schematics/bakeCars.mjs
// Draws every race car's schematic once from its real model and keeps it in public/games/apex/car/schematics/<id>.sch (what a car looks like while it loads).
//   node games/apex/tools/schematics/bakeCars.mjs [--only=id,id] [--show=id]     --show also takes a picture of the effect (D:/plajah-tmp/menu/schematic-<id>.jpg)
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright'; import { createServer } from 'vite';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../../..');
const out = path.join(root, 'public/games/apex/car/schematics'), LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-schematics'], { stdio: 'inherit' });
fs.mkdirSync(out, { recursive: true }); lock('acquire'); let ctx, srv;
try {
  srv = await createServer({ configFile: path.join(root, 'games/apex/vite.config.mjs'), server: { port: 4391, strictPort: true, host: '127.0.0.1', hmr: false, watch: null }, cacheDir: 'D:/plajah-tmp/menu/vite-cache' }); await srv.listen();
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-schematics', { channel: 'chromium', viewport: { width: 1920, height: 1080 }, args: ['--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(120000); page.on('pageerror', (e) => console.log('page error', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
  await page.goto('http://127.0.0.1:4391/tools/schematics/bake.html'); await page.waitForFunction(() => window.schematics);
  const ids = flags.only ? flags.only.split(',') : flags.show ? [flags.show] : await page.evaluate(() => window.schematics.ids()); let total = 0;
  for (const id of ids) try { const r = await page.evaluate((i) => window.schematics.bake(i), id), b = Buffer.from(r.b64, 'base64'); fs.writeFileSync(path.join(out, id + '.sch'), b); total += b.length; console.log(id, r.lines, 'lines', r.tris, 'triangles', Math.round(b.length / 1024), 'KB', r.ms, 'ms'); if (flags.show?.split(',').includes(id)) { await page.evaluate(([i, d]) => window.schematics.show(i, d), [id, r.b64]); await page.screenshot({ path: `D:/plajah-tmp/menu/schematic-${id}.jpg`, type: 'jpeg', quality: 85 }); } } catch (e) { console.log(id, 'FAILED', e.message.slice(0, 200)); }
  console.log(ids.length, 'cars', Math.round(total / 1024), 'KB');
} finally { await ctx?.close().catch(() => {}); await srv?.close(); lock('release'); }
