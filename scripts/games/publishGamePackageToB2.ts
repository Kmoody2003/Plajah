// scripts/games/publishGamePackageToB2.ts
//
// Phase 4D — Zero-Egress Backblaze B2 Game Package Publisher.
// Takes the output directory of `scripts/games/buildGamePackage.ts` (manifest.json + chunks/<sha256>),
// locally verifies every chunk's exact byte length & SHA-256 hash, signs staff-gated PUT URLs via
// POST /api/object-store/sign (`games/{gameId}/{platform}/{build}/...`), uploads chunks in parallel,
// and publishes `manifest.json` LAST for atomic cutover.
//
// Usage:
//   npx tsx scripts/games/publishGamePackageToB2.ts --dir tmp/apex-pkg-win --api https://plajah.com --dry-run
//   PLAJAH_STAFF_TOKEN=<firebase-id-token> npx tsx scripts/games/publishGamePackageToB2.ts --dir tmp/apex-pkg-win --api https://plajah.com

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gameChunkKey, gameManifestKey } from '../../services/objectStore/objectKeys';
import { folderOf, whyNot } from './gameCheck';
import { sha256Hex, validateManifest, type PackageManifest } from '../../services/gamePackages/manifest';

export interface PublishToB2Options {
  packageDir: string;
  apiBase: string;
  bearerToken: string;
  allowUnsigned?: boolean;
  dryRun?: boolean;
  concurrency?: number;
  fetchFn?: typeof fetch;
  onLog?: (msg: string) => void;
}

export interface PublishToB2Result {
  gameId: string;
  platform: string;
  build: number;
  manifestKey: string;
  uploadedChunks: number;
  totalChunkBytes: number;
  dryRun: boolean;
}

async function requestSignedPut(
  apiBase: string,
  token: string,
  key: string,
  size: number,
  contentType: string,
  fetchFn: typeof fetch,
): Promise<{ url: string; headers: Record<string, string> }> {
  const res = await fetchFn(`${apiBase.replace(/\/$/, '')}/api/object-store/sign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ op: 'put', key, size, contentType }),
  });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok || typeof data?.url !== 'string') {
    throw new Error(data?.error || `Failed to sign PUT for ${key} (${res.status})`);
  }
  return { url: data.url, headers: (data.headers as Record<string, string>) ?? { 'Content-Type': contentType } };
}

function locateChunkFile(chunksDir: string, hex: string): string | null {
  for (const name of [hex, `${hex}.bin`, `sha256_${hex}`]) {
    const p = path.join(chunksDir, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

/** Verify and atomically publish a built HQ game package to Backblaze B2 (chunks first, manifest last). */
export async function publishGamePackageToB2(opts: PublishToB2Options): Promise<PublishToB2Result> {
  const fetchFn = opts.fetchFn ?? fetch;
  const log = opts.onLog ?? (() => {});
  const dir = path.resolve(opts.packageDir);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in ${dir}`);
  }

  const manifestRaw = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as PackageManifest;
  const errs = validateManifest(manifest);
  if (errs.length > 0) {
    throw new Error(`Invalid manifest.json: ${errs.join(', ')}`);
  }
  if (!manifest.signature && !opts.allowUnsigned) {
    throw new Error('Refusing to publish unsigned manifest (sign with PLAJAH_PKG_KEY or pass --allow-unsigned for dev).');
  }

  const chunksDir = path.join(dir, 'chunks');
  const verifiedChunks: Array<{ hex: string; key: string; bytes: Uint8Array }> = [];
  let totalChunkBytes = 0;

  for (const ref of manifest.chunks) {
    const hex = ref.id.replace(/^sha256:/, '');
    const filePath = locateChunkFile(chunksDir, hex);
    if (!filePath) throw new Error(`Missing chunk file for ${ref.id} in ${chunksDir}`);
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    if (bytes.byteLength !== ref.bytes) {
      throw new Error(`Chunk size mismatch for ${ref.id}: manifest=${ref.bytes}, disk=${bytes.byteLength}`);
    }
    const actual = await sha256Hex(bytes);
    if (actual !== hex) {
      throw new Error(`Chunk SHA-256 mismatch for ${ref.id}: disk=${actual}`);
    }
    verifiedChunks.push({
      hex,
      key: gameChunkKey(manifest.gameId, manifest.platform, manifest.build, hex),
      bytes,
    });
    totalChunkBytes += bytes.byteLength;
  }

  const manifestKey = gameManifestKey(manifest.gameId, manifest.platform, manifest.build);
  log(
    `[b2-publish] Verified ${verifiedChunks.length} chunk(s) (${(totalChunkBytes / (1024 * 1024)).toFixed(2)} MB) for ${manifest.gameId}/${manifest.platform}/b${manifest.build}`,
  );

  if (opts.dryRun) {
    return {
      gameId: manifest.gameId,
      platform: manifest.platform,
      build: manifest.build,
      manifestKey,
      uploadedChunks: verifiedChunks.length,
      totalChunkBytes,
      dryRun: true,
    };
  }

  if (!opts.bearerToken) {
    throw new Error('Staff Firebase Bearer token required (set PLAJAH_STAFF_TOKEN or --token).');
  }

  // 1. Upload every content-addressed chunk BEFORE uploading manifest.json
  const concurrency = Math.max(1, Math.min(8, opts.concurrency ?? 4));
  let cursor = 0;
  const worker = async () => {
    while (cursor < verifiedChunks.length) {
      const item = verifiedChunks[cursor++];
      const signed = await requestSignedPut(
        opts.apiBase,
        opts.bearerToken,
        item.key,
        item.bytes.byteLength,
        'application/octet-stream',
        fetchFn,
      );
      const putRes = await fetchFn(signed.url, {
        method: 'PUT',
        headers: signed.headers,
        body: item.bytes,
      });
      if (!putRes.ok) {
        throw new Error(`Chunk PUT failed (${putRes.status}) for ${item.key}`);
      }
      log(`[b2-publish] Uploaded chunk ${item.key} (${item.bytes.byteLength} bytes)`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, verifiedChunks.length) }, () => worker()));

  // 2. Upload manifest.json LAST so clients never observe partial builds
  const signedManifest = await requestSignedPut(
    opts.apiBase,
    opts.bearerToken,
    manifestKey,
    manifestRaw.byteLength,
    'application/json',
    fetchFn,
  );
  const putManifest = await fetchFn(signedManifest.url, {
    method: 'PUT',
    headers: signedManifest.headers,
    body: manifestRaw,
  });
  if (!putManifest.ok) {
    throw new Error(`Manifest PUT failed (${putManifest.status}) for ${manifestKey}`);
  }
  log(`[b2-publish] Published manifest ${manifestKey}`);

  return {
    gameId: manifest.gameId,
    platform: manifest.platform,
    build: manifest.build,
    manifestKey,
    uploadedChunks: verifiedChunks.length,
    totalChunkBytes,
    dryRun: false,
  };
}

// Direct CLI execution guard
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const arg = (k: string) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const packageDir = arg('dir');
  const apiBase = arg('api') || 'https://plajah.com';
  const bearerToken = arg('token') || process.env.PLAJAH_STAFF_TOKEN || '';
  const dryRun = args.includes('--dry-run');
  const allowUnsigned = args.includes('--allow-unsigned');
  const concurrency = Number(arg('concurrency') || 4);

  if (!packageDir) {
    console.error('Usage: npx tsx scripts/games/publishGamePackageToB2.ts --dir <pkgDir> [--api https://plajah.com] [--token <jwt>] [--dry-run] [--allow-unsigned]');
    process.exit(1);
  }
  const no = whyNot(folderOf((JSON.parse(fs.readFileSync(path.join(packageDir, 'manifest.json'), 'utf8')) as PackageManifest).gameId));   // the publishing check (checkGame.ts)
  if (no && !dryRun) { console.error('Not published: ' + no); process.exit(1); }
  publishGamePackageToB2({
    packageDir,
    apiBase,
    bearerToken,
    dryRun,
    allowUnsigned,
    concurrency,
    onLog: console.log,
  })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
