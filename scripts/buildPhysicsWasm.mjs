// Build rust/plajah-physics for browsers & Node and copy it beside its host
// (`playkit/physics/core/plajah_physics.wasm`), committed because CI has no Rust toolchain.
// Run `node scripts/buildPhysicsWasm.mjs` (or `npm run physics:build`) after editing the crate.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = process.env.CARGO_TARGET_DIR || join(root, 'rust', 'target');
execFileSync(
  'cargo',
  ['build', '--release', '--manifest-path', join(root, 'rust', 'Cargo.toml'), '-p', 'plajah-physics', '--target', 'wasm32-unknown-unknown'],
  { stdio: 'inherit', env: { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} -C target-feature=+simd128`.trim() } },
);
const src = join(targetDir, 'wasm32-unknown-unknown', 'release', 'plajah_physics.wasm');
const dest = join(root, 'playkit', 'physics', 'core', 'plajah_physics.wasm');
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
const bytes = readFileSync(dest);
console.log(
  `[physics:build] plajah_physics.wasm -> ${(bytes.length / 1024).toFixed(1)} KB  sha256:${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}`,
);
