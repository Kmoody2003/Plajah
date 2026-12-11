// Copy the compiled DSP core next to the engine so Vite fingerprints and precaches it like any
// other asset. CI has no Rust toolchain (see .github/workflows/*.yml — `npm ci && npm run build`
// only), so the .wasm is committed; run `npm run audio:build` after touching rust/plajah-audio
// and commit the result, or the app ships a stale engine.

import { copyFileSync, mkdirSync, statSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A running dev server can hold the committed .wasm open, and copying over it then fails on
// Windows (errno -4094 / EPERM). Writing a temp file and renaming it over the target works.
function place(from, to) {
  const tmp = `${to}.tmp-build`;
  copyFileSync(from, tmp);
  try { renameSync(tmp, to); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workspaceSrc = join(root, 'rust', 'target', 'wasm32-unknown-unknown', 'release', 'plajah_audio.wasm');
const crateDir = join(root, 'rust', 'plajah-audio', 'target', 'wasm32-unknown-unknown', 'release');
const crateSrc = join(crateDir, 'plajah_audio.wasm');
const destDir = join(root, 'services', 'melos', 'beats', 'engine', 'dsp');
const dest = join(destDir, 'plajah_audio.wasm');

let src = crateSrc;
try {
  const wsStat = statSync(workspaceSrc);
  let useWs = true;
  try {
    const crStat = statSync(crateSrc);
    useWs = wsStat.mtimeMs >= crStat.mtimeMs;
  } catch {
    useWs = true;
  }
  if (useWs) {
    mkdirSync(crateDir, { recursive: true });
    copyFileSync(workspaceSrc, crateSrc);
    src = workspaceSrc;
  }
} catch {
  // fall back to crateSrc
}

try {
  statSync(src);
} catch {
  console.error('[audio:build] No compiled wasm found. Run:\n  cargo build --release --manifest-path rust/plajah-audio/Cargo.toml --target wasm32-unknown-unknown');
  process.exit(1);
}

mkdirSync(destDir, { recursive: true });
place(src, dest);

const bytes = readFileSync(dest);
const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
console.log(`[audio:build] plajah_audio.wasm → ${(bytes.length / 1024).toFixed(1)} KB  sha256:${hash}`);

// SIMD build. rust/plajah-audio/.cargo/config.toml asks for +simd128, but cargo only reads that
// file when it runs from inside the crate folder, and this script runs from the repo root — so
// the scalar build above never had SIMD. Build a second copy with simd128 on (its own target dir
// so the two never share artifacts); InstrumentHost picks it where WebAssembly.validate says the
// browser supports SIMD and keeps the scalar file for old TV browsers. The initial-memory flag
// from that config is left out on purpose: pre-sizing 32 MB per instance would multiply across
// every stem worker.
const simdTarget = join(root, 'rust', 'target', 'simd');
const run = spawnSync('cargo', ['build', '--release', '--manifest-path', join(root, 'rust', 'plajah-audio', 'Cargo.toml'),
  '--target', 'wasm32-unknown-unknown'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, CARGO_TARGET_DIR: simdTarget, RUSTFLAGS: '-C target-feature=+simd128' },
});
if (run.status !== 0) {
  console.error('[audio:build] SIMD build failed');
  process.exit(run.status ?? 1);
}
const simdDest = join(destDir, 'plajah_audio.simd.wasm');
place(join(simdTarget, 'wasm32-unknown-unknown', 'release', 'plajah_audio.wasm'), simdDest);
const simdBytes = readFileSync(simdDest);
const simdHash = createHash('sha256').update(simdBytes).digest('hex').slice(0, 12);
console.log(`[audio:build] plajah_audio.simd.wasm → ${(simdBytes.length / 1024).toFixed(1)} KB  sha256:${simdHash}`);

// Pair record: tests/dspSimdPair.test.mjs fails if one file is rebuilt without the other, so the
// SIMD copy can never ship an older engine than the scalar one.
writeFileSync(join(destDir, 'plajah_audio.build.json'), JSON.stringify({ scalar: hash, simd: simdHash }, null, 2) + '\n');
