// Makes the ground tiles every game shares ahead of time (playkit/world/ground), one file a ground. Run again after changing a recipe or its shape in bake.ts:
//   npm run bake:ground            all of them;   npm run bake:ground -- gravel sand     only these
import fs from 'node:fs'; import zlib from 'node:zlib';
import { bakeGround } from '../../playkit/world/ground/bake'; import { GROUNDS } from '../../playkit/world/ground/recipes'; import { packGrounds, unpackGrounds } from '../../playkit/world/ground/tiles';
const out = 'public/games/shared/ground', only = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
for (const r of GROUNDS) {
  if (only.length && !only.includes(r.key)) continue; const t = performance.now(), raw = packGrounds([bakeGround(r)]), gz = zlib.gzipSync(raw, { level: 9 }); fs.writeFileSync(`${out}/${r.key}.bin`, gz); const t1 = performance.now(); unpackGrounds(raw);
  console.log(`${out}/${r.key}.bin ${(gz.length / 1e6).toFixed(2)} MB, made in ${((t1 - t) / 1000).toFixed(1)} s, read back in ${(performance.now() - t1).toFixed(0)} ms`);
}
