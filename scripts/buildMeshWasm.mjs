// Build rust/plajah-mesh for the browser and copy it beside its host (playkit/mesh/plajah_mesh.wasm), which is
// committed because CI has no Rust toolchain. Run `npm run mesh:build` after touching the crate, and commit the wasm.
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = process.env.CARGO_TARGET_DIR || join(root, 'rust', 'target');
execFileSync('cargo', ['build', '--release', '--manifest-path', join(root, 'rust', 'Cargo.toml'), '-p', 'plajah-mesh', '--target', 'wasm32-unknown-unknown'],
  { stdio: 'inherit', env: { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} -C target-feature=+simd128`.trim() } });
const src = join(targetDir, 'wasm32-unknown-unknown', 'release', 'plajah_mesh.wasm');
const dest = join(root, 'playkit', 'mesh', 'plajah_mesh.wasm');
copyFileSync(src, dest);
const bytes = readFileSync(dest);
console.log(`[mesh:build] plajah_mesh.wasm → ${(bytes.length / 1024).toFixed(1)} KB  sha256:${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}`);
