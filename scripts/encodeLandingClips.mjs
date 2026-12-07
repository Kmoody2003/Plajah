// Encode the landing-page background clips for fast first paint.
//
//   node scripts/encodeLandingClips.mjs "<folder of source .mp4s>"
//
// For every source clip it writes (skipping ones already done):
//   public/landing/d/<slug>.mp4   desktop  1280x720  H.264, no audio, faststart
//   public/landing/d/<slug>.webp  desktop  poster (first frame)
//   public/landing/m/<slug>.mp4   phone    404x720 centre crop (portrait)
//   public/landing/m/<slug>.webp  phone    poster
// and rewrites data/landingClips.json  [{ slug, seconds }].
// Which clips also ship inside the Android app is decided in services/landing/clips.ts (IN_APP),
// and `node scripts/encodeLandingClips.mjs --android` copies those phone files into the APK assets.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'windows-native/third_party/ffmpeg/win-x64');
const FFMPEG = process.env.PLAJAH_FFMPEG || join(BIN, 'ffmpeg.exe');
const FFPROBE = process.env.PLAJAH_FFPROBE || join(BIN, 'ffprobe.exe');
const OUT = join(ROOT, 'public/landing');
const MANIFEST = join(ROOT, 'data/landingClips.json');

const slugOf = (file) => file
  .replace(/\.mp4$/i, '')
  .replace(/…/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

const run = (bin, args) => {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${bin} ${args.join(' ')}\n${r.stderr?.slice(-800)}`);
  return r.stdout;
};

const X264 = ['-an', '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '48', '-movflags', '+faststart'];

function encode(src, slug) {
  const d = join(OUT, 'd', `${slug}.mp4`), dp = join(OUT, 'd', `${slug}.webp`);
  const m = join(OUT, 'm', `${slug}.mp4`), mp = join(OUT, 'm', `${slug}.webp`);
  if (!existsSync(d)) run(FFMPEG, ['-y', '-v', 'error', '-i', src, '-vf', 'scale=1280:720:flags=lanczos,setsar=1', ...X264, '-crf', '27', '-maxrate', '1800k', '-bufsize', '3600k', d]);
  if (!existsSync(m)) run(FFMPEG, ['-y', '-v', 'error', '-i', src, '-vf', 'crop=404:720,setsar=1', ...X264, '-crf', '28', '-maxrate', '900k', '-bufsize', '1800k', m]);
  if (!existsSync(dp)) run(FFMPEG, ['-y', '-v', 'error', '-i', d, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '62', dp]);
  if (!existsSync(mp)) run(FFMPEG, ['-y', '-v', 'error', '-i', m, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '62', mp]);
  const seconds = Number(run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', d]).trim());
  return { slug, seconds: Math.round(seconds * 100) / 100 };
}

function copyToAndroid() {
  // IN_APP lives in TypeScript; read it with a regex so this script needs no TS loader.
  const src = readFileSync(join(ROOT, 'services/landing/clips.ts'), 'utf8');
  const block = src.match(/IN_APP[^=]*=\s*\[([\s\S]*?)\]/);
  if (!block) throw new Error('IN_APP not found in services/landing/clips.ts');
  const slugs = [...block[1].matchAll(/'([a-z0-9-]+)'/g)].map(x => x[1]);
  const dest = join(ROOT, 'android/app/src/main/assets/landing/m');
  mkdirSync(dest, { recursive: true });
  let bytes = 0;
  for (const s of slugs) for (const ext of ['mp4', 'webp']) {
    const f = join(OUT, 'm', `${s}.${ext}`);
    if (!existsSync(f)) throw new Error(`missing ${f}`);
    copyFileSync(f, join(dest, `${s}.${ext}`));
    bytes += statSync(f).size;
  }
  console.log(`android: ${slugs.length} clips, ${(bytes / 1e6).toFixed(1)} MB -> ${dest}`);
}

import { readFileSync } from 'node:fs';

if (process.argv[2] === '--android') {
  copyToAndroid();
} else {
  const dir = process.argv[2];
  if (!dir || !existsSync(dir)) { console.error('usage: node scripts/encodeLandingClips.mjs "<source folder>" | --android'); process.exit(1); }
  for (const sub of ['d', 'm']) mkdirSync(join(OUT, sub), { recursive: true });
  const files = readdirSync(dir).filter(f => /\.mp4$/i.test(f)).sort();
  const clips = [];
  let i = 0;
  for (const f of files) {
    i++;
    const slug = slugOf(f);
    try { clips.push(encode(join(dir, f), slug)); console.log(`${i}/${files.length} ${slug}`); }
    catch (e) { console.error(`FAILED ${f}: ${e.message}`); }
  }
  writeFileSync(MANIFEST, JSON.stringify(clips, null, 1) + '\n');
  console.log(`wrote ${clips.length} clips to ${MANIFEST}`);
}
