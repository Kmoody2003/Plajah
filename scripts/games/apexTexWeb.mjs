// Apex ground textures for the browser: each 2048 PNG in public/games/apex/tex (ground_*.png) is written as
// WebP at full size (2048, read by texTwin.ts) and at the sizes roadpbr.ts loadPbr1K draws it (1024, 512) into public/games/apex/tex/web/<stem>_<size>.webp.
// loadPbr1K fetches the sized WebP and falls back to the PNG, so a missing twin only costs bandwidth.
// Normal maps keep full chroma (no 4:2:0 subsampling, which bends normals); colour/AO/roughness use quality 90.
//   node scripts/games/apexTexWeb.mjs
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'public/games/apex/tex';
const OUT = path.join(DIR, 'web');
fs.mkdirSync(OUT, { recursive: true });
let before = 0, after = 0, n = 0;
const EXTRA_GROUND = /^tex-shared-24-stone-rubble_(base|normal|roughness|ao)\.png$/;
for (const f of fs.readdirSync(DIR).filter((x) => /^ground_.*\.png$/.test(x) || EXTRA_GROUND.test(x))) {
  const stem = f.replace(/\.png$/, '');
  const isNormal = /_normal$/.test(stem);
  const sizes = EXTRA_GROUND.test(f) ? [512] : [2048, 1024, 512];
  for (const size of sizes) {
    const dst = path.join(OUT, `${stem}_${size}.webp`);
    if (fs.existsSync(dst) && fs.statSync(dst).mtimeMs >= fs.statSync(path.join(DIR, f)).mtimeMs) {
      after += fs.statSync(dst).size; n++; continue;
    }
    await sharp(path.join(DIR, f))
      .resize(size, size, { kernel: 'lanczos3', withoutEnlargement: true })
      .webp(isNormal ? { nearLossless: true, quality: 60, effort: 6 } : { quality: 90, smartSubsample: true, effort: 6 })
      .toFile(dst);
    after += fs.statSync(dst).size; n++;
  }
  before += fs.statSync(path.join(DIR, f)).size;
}
console.log(`${n} files: PNG sources ${(before / 1e6).toFixed(0)} MB -> WebP twins ${(after / 1e6).toFixed(1)} MB (all sizes)`);
