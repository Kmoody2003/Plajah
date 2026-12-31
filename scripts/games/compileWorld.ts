// scripts/games/compileWorld.ts
//
// Playkit's World Compiler. Opens the game on its development server, lets it build its whole world, asks it for what its builders decided (window.playkitCompile) and writes
// that as a level pack: <out>/<hash>.pjpk, stream.json (the pack's index) and level.json (what it was made from).
//   npx tsx scripts/games/compileWorld.ts --game apex --url "http://127.0.0.1:4393/region.html?..." --ready "window.regionViewer?.worldDone()" --data games/apex/region/
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { compileLevel, type LayerPlan } from '../../playkit/world/compiler/compileLevel';
import { buildStreamPack } from './buildStreamPack';
import { worldKey } from './worldKey.mjs';

const arg = (n: string, d = ''): string => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const game = arg('game'), url = arg('url'), dataDir = arg('data', `games/${game}/`), out = path.resolve(arg('out', `public/games/${game}/world`)), LOCK = 'D:/plajah-tmp/browserlock/lock.mjs';
const lock = (c: string): void => { if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, c, 'compile-' + game], { stdio: 'ignore' }); };
lock('acquire');
const ctx = await chromium.launchPersistentContext(arg('profile', path.join('D:/plajah-tmp/perf', 'profile-tally')), { channel: 'chromium', viewport: { width: 1280, height: 720 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
try {
  const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), at = (): string => ((Date.now() - t0) / 1000).toFixed(0) + 's', read = new Set<string>(), origin = new URL(url).origin;
  page.setDefaultTimeout(600_000); page.on('pageerror', (e) => console.log('page error', e.message)); page.on('console', (m) => { if (/built beside|failed/.test(m.text())) console.log(at(), m.text().slice(0, 140)); });
  // pictures, sound and models are how the world looks; everything else under the data folder may decide where things stand
  ctx.on('response', (r) => { const u = new URL(r.url()); const p = u.pathname.slice(1); if (u.origin === origin && r.status() === 200 && p.startsWith(dataDir) && !/\.(jpe?g|webp|ktx2|mp3|mp4|glb|m4a)$/i.test(p) && fs.existsSync(path.join('public', p))) read.add(p); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(arg('ready'), undefined, { polling: 1000 }); console.log(at(), 'the world stands');
  const plan = JSON.parse(await page.evaluate(async () => JSON.stringify(await (window as unknown as { playkitCompile: () => Promise<unknown> }).playkitCompile()))) as { gameId: string; level: string; cellSize: number; layers: Record<string, LayerPlan> };
  const inputs = [...read].sort(), key = worldKey('public', inputs);
  const { manifest, files } = compileLevel({ gameId: plan.gameId, level: plan.level, cellSize: plan.cellSize, key, inputs }, plan.layers);
  const { pointer, pack } = buildStreamPack({ gameId: plan.gameId, files, bootGlobs: ['world/**/level.json'] });
  fs.mkdirSync(out, { recursive: true });
  // on Windows a mapped file cannot be opened O_TRUNC in place (errno -4094); write to a sibling temp file and rename atomically
  const put = async (name: string, data: string | Uint8Array): Promise<void> => {
    const dest = path.join(out, name), tmp = `${dest}.tmp-${process.pid}`;
    for (let k = 0; ; k++) try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, dest); return; } catch (e) { try { fs.unlinkSync(tmp); } catch { /* ignore */ } if (k > 40) throw e; await new Promise((r) => setTimeout(r, 500)); }
  };
  await put(pointer.pack, pack); await put('level.json', JSON.stringify(manifest)); await put('stream.json', JSON.stringify(pointer));
  for (const f of fs.readdirSync(out)) if (/^[0-9a-f]{32}\.pjpk$/.test(f) && f !== pointer.pack) try { fs.unlinkSync(path.join(out, f)); } catch { console.log('the last pack is in use, left in place:', f); }
  if (arg('plan')) fs.writeFileSync(arg('plan'), JSON.stringify(plan));
  for (const [n, l] of Object.entries(manifest.layers)) console.log(`${n}: ${Object.values(l.cells).reduce((a, c) => a + c.n, 0)} rows in ${Object.keys(l.cells).length} cells`);
  console.log(at(), `${(pack.byteLength / 1048576).toFixed(2)} MB, key ${key}, ${inputs.length} data files`);
} finally { await ctx.close().catch(() => undefined); lock('release'); }
