// Builds a game's boot preview bundle (playkit/stream/bootPreviews.ts): a small WebP of every large texture its boot trace asked for.
//   npx tsx scripts/games/buildPreviews.ts --game apex [--size 256] [--min 60000]
// Rerun after changing textures or recording a new boot trace.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { encodePreviews } from '../../playkit/stream/bootPreviews';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const game = arg('game', 'apex'), size = Number(arg('size', '256')), min = Number(arg('min', '60000'));
const traces = path.join('games', game, 'stream-traces');
const paths = new Set<string>();
for (const f of fs.readdirSync(traces).filter((x) => x.endsWith('.json')))
  for (const p of JSON.parse(fs.readFileSync(path.join(traces, f), 'utf8')).boot as string[]) paths.add(p);

// only material textures: maps read as data (masks, land classes, heights) and skies are never replaced by a small copy
const TEXTURE = /\/(tex\/(bld\/|web\/ground_|tex-)|ironport\/textures-v\d\/).*\.(png|jpe?g|webp)$/;
const images = new Map<string, Uint8Array>();
let before = 0;
await Promise.all([...paths].filter((p) => TEXTURE.test('/' + p)).sort().map(async (p) => {
  const src = path.join('public', p);
  if (!fs.existsSync(src) || fs.statSync(src).size < min) return;
  const meta = await sharp(src).metadata();
  if (Math.max(meta.width ?? 0, meta.height ?? 0) <= size * 2) return;
  before += fs.statSync(src).size;
  const normal = /_(nrm|normal)(_\d+)?\.\w+$/.test(p);
  images.set(p, await sharp(src).resize(size, size, { fit: 'inside', kernel: 'lanczos3' })
    .webp({ quality: normal ? 85 : 80, smartSubsample: true, effort: 6 }).toBuffer());
}));
const out = encodePreviews(new Map([...images].sort(([a], [b]) => (a < b ? -1 : 1))));
const dst = path.join('public', 'games', game, 'boot-previews.bin');
fs.writeFileSync(dst, out);
console.log(`${images.size} textures: ${(before / 1e6).toFixed(1)} MB of originals -> ${(out.byteLength / 1e6).toFixed(2)} MB at ${size}px (${dst})`);
