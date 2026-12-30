// scripts/games/recordShaders.ts
//
// Plays a game's test run (games/<game>/playkit.test-run.json) and writes down every shader it asked the graphics card for: public/games/<game>/world/shaders-<profile>.bin.
// The next start of the game has them made while it loads (playkit/render/shaderList.ts). Record again after changing materials, lights or the renderer; an old list does no harm, it only stops helping.
//   npx tsx scripts/games/recordShaders.ts --game apex [--profile high] [--url <a server>]
// It plays the BUILT game: the texts of a development build differ. Build, record, then check.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { packShaderList } from '../../playkit/render/shaderList';
import { argOf, openGame, playSteps, readRun, serveBuilt } from './testRun';

const game = argOf('game'), run = readRun(game), built = argOf('url') ? null : await serveBuilt(game), base = built?.base ?? argOf('url'), only = argOf('profile'), dir = path.resolve(argOf('out', `public/games/${game}/world`));
for (const [name, query] of Object.entries(run.profiles)) {
  if (only && only !== name) continue;
  const g = await openGame(base + run.page + '&shaderlist=record&' + query, 'shaders-' + game);
  try {
    await g.ready(run.ready); await playSteps(g, run, async (step) => { await g.page.evaluate((s) => { (window as any).shaderList.where = s; }, step); }, async () => {
      // stay until nothing new has been asked for in 8 s: in a fixed time a slow machine gets less far, and its list came out short (2026-12-30: 84% ready instead of 85 and more)
      let n = -1, since = Date.now(); const from = since; while (Date.now() - since < 8000 && Date.now() - from < 75_000) { const k = await g.page.evaluate(() => (window as any).shaderList?.asked?.length ?? 0); if (k !== n) { n = k; since = Date.now(); } await new Promise((r) => setTimeout(r, 500)); }
    });
    const got = await g.page.evaluate(() => ({ asked: (window as any).shaderList?.asked ?? [], profile: (window as any).shaderProfile?.() })) as { asked: Parameters<typeof packShaderList>[2]; profile: string };
    if (got.profile !== name) throw new Error(`the game ran as "${got.profile}", not "${name}"`);
    const f = packShaderList(game, name, got.asked), z = gzipSync(JSON.stringify(f), { level: 9 }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `shaders-${name}.bin`), z);
    const by = new Map<string, number>(); for (const p of f.pipelines) by.set(p.where, (by.get(p.where) ?? 0) + 1);
    console.log(`${name}: ${f.pipelines.length} pipelines, ${f.texts.length} shaders, ${(z.length / 1024).toFixed(0)} KB (${[...by].map(([w, n]) => `${w} ${n}`).join(', ')})`);
  } finally { await g.close(); }
}
built?.close();
