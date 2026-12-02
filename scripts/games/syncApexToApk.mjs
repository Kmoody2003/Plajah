#!/usr/bin/env node
// scripts/games/syncApexToApk.mjs
//
// Packages ONLY the lean, optimized Plajah Motorsport: Apex game code (`play/**`),
// Basis/ASTC WASM transcoder (`basis/**`), and vector brand marks (`brand/*.svg`) into
// `android/app/src/main/assets/games/apex/` so the Android APK carries instant-launch
// optimized game code (~2.5 MB compressed inside the APK) while heavy region assets and
// future updates stay strictly on-demand via `PlajahGamePackages` + `PlajahGameBundleManager`.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const srcApex = path.join(repoRoot, 'public', 'games', 'apex');
const dstApex = path.join(repoRoot, 'android', 'app', 'src', 'main', 'assets', 'games', 'apex');
const pkgCfgPath = path.join(repoRoot, 'games', 'apex', 'package.mobile.config.json');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyTree(srcDir, dstDir, relPrefix, manifestFiles) {
  if (!fs.existsSync(srcDir)) return;
  ensureDir(dstDir);
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, ent.name);
    const d = path.join(dstDir, ent.name);
    const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      copyTree(s, d, rel, manifestFiles);
    } else if (ent.isFile()) {
      fs.copyFileSync(s, d);
      const stat = fs.statSync(d);
      manifestFiles.push({ path: rel, bytes: stat.size });
    }
  }
}

function copySingle(relPath, manifestFiles) {
  const s = path.join(srcApex, relPath);
  if (!fs.existsSync(s)) return;
  const d = path.join(dstApex, relPath);
  ensureDir(path.dirname(d));
  fs.copyFileSync(s, d);
  manifestFiles.push({ path: relPath.replace(/\\/g, '/'), bytes: fs.statSync(d).size });
}

function main() {
  const playDir = path.join(srcApex, 'play');
  if (!fs.existsSync(path.join(playDir, 'region.html'))) {
    console.error('[syncApexToApk] public/games/apex/play/region.html missing — run `npm run apex:build` first.');
    process.exit(1);
  }

  let version = '1.0.0';
  let build = 1;
  if (fs.existsSync(pkgCfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(pkgCfgPath, 'utf8'));
    version = cfg.version ?? version;
    build = Number(cfg.build) || build;
  }

  if (fs.existsSync(dstApex)) fs.rmSync(dstApex, { recursive: true, force: true });
  ensureDir(dstApex);

  const files = [];
  copyTree(path.join(srcApex, 'play'), path.join(dstApex, 'play'), 'play', files);
  copyTree(path.join(srcApex, 'basis'), path.join(dstApex, 'basis'), 'basis', files);
  copySingle('brand/apex-logo.svg', files);
  copySingle('brand/apex-mark.svg', files);

  files.sort((a, b) => a.path.localeCompare(b.path));
  const hash = crypto.createHash('sha256');
  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.bytes;
    hash.update(f.path);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(dstApex, f.path)));
  }

  const meta = {
    gameId: 'apex-elohim',
    slug: 'apex',
    tier: 'native-mobile',
    version,
    build,
    generatedAt: new Date().toISOString(),
    filesCount: files.length,
    totalBytes,
    sha256: hash.digest('hex'),
  };
  fs.writeFileSync(path.join(dstApex, 'bundle-version.json'), JSON.stringify(meta, null, 2) + '\n');

  console.log(
    `[syncApexToApk] Synced Apex v${version} (build ${build}) -> android/app/src/main/assets/games/apex/ ` +
    `(${files.length} files, ${(totalBytes / 1048576).toFixed(2)} MB raw, sha256:${meta.sha256.slice(0, 12)}…)`,
  );
}

main();
