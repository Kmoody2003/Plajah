// services/gamePackages/desktopUltraDownloader.ts
//
// Desktop Ultra & Native Mobile Zero-Egress Chunked Package Downloader.
// Connects:
//   - Backblaze B2 presigned batch API (`routes/objectStore.ts`, `games/{gameId}/{platform}/{build}/...`)
//   - Ed25519-signed `PackageManifest` & SHA-256 delta patching (`services/gamePackages/manifest.ts`)
//   - WinUI 3 `PlaykitDesktopUltraBridge` launch & graceful WebGPU fallback (`playkit/platform/bridge.ts`)

import { selectDesktopUpscaler, type UpscalerKind } from '../../playkit/core/engine';
import { PlaykitDesktopUltraBridge, type NativePlaykitStatus } from '../../playkit/platform/bridge';
import { gameChunkKey, gameManifestKey } from '../objectStore/objectKeys';
import {
  installedIndex,
  planInstall,
  sha256Hex,
  validateManifest,
  verifyManifest,
  type InstalledIndex,
  type PackageManifest,
  type PackagePlatform,
} from './manifest';

export interface ChunkStore {
  /** Return chunk IDs ("sha256:<hex>") already verified on disk/cache. */
  listVerifiedChunks(): Promise<string[]>;
  /** Persist a SHA-256 verified chunk payload. */
  writeChunk(chunkId: string, bytes: Uint8Array): Promise<void>;
  /** Write the final InstalledIndex once all chunks for requested groups pass verification. */
  writeInstalledIndex(index: InstalledIndex): Promise<void>;
}

export interface DownloadProgress {
  phase: 'signing-manifest' | 'verifying-manifest' | 'signing-chunks' | 'downloading' | 'complete';
  chunksCompleted: number;
  totalChunks: number;
  reusedChunks: number;
  bytesDownloaded: number;
  totalBytes: number;
}

export interface DownloadPackageOptions {
  gameId: string;
  platform: PackagePlatform;
  build: number | string;
  /** Groups to install (defaults to all groups; required 'core' is always included first). */
  wantGroups?: string[];
  /** Optional world position [x, z] to prioritize the player's current region chunk group. */
  playerPosXZ?: [number, number];
  /** Plajah API base URL (empty string = same origin). */
  apiBase?: string;
  /** Returns Firebase Bearer token for `/api/object-store/sign`. */
  getToken: () => Promise<string | null>;
  /** Optional Ed25519 public key to cryptographically verify manifest.signature. */
  publicKey?: CryptoKey;
  /** Pluggable persistence backend (WinUI disk / IndexedDB / test memory store). */
  store: ChunkStore;
  /** Parallel chunk fetches (default 4). */
  concurrency?: number;
  /** Optional custom fetch (for tests / native wrappers). */
  fetchFn?: typeof fetch;
  onProgress?: (p: DownloadProgress) => void;
  signal?: AbortSignal;
}

export interface DownloadPackageResult {
  manifest: PackageManifest;
  index: InstalledIndex;
  downloadedChunks: number;
  reusedChunks: number;
  bytesDownloaded: number;
}

async function signKeys(
  apiBase: string,
  token: string | null,
  keys: string[],
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<string[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const body = keys.length === 1 ? { op: 'get', key: keys[0] } : { op: 'get', keys };
  const res = await fetchFn(`${apiBase}/api/object-store/sign`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    throw new Error(data?.error || `Object store sign failed (${res.status})`);
  }
  if (keys.length === 1) {
    if (typeof data?.url !== 'string') throw new Error('Missing signed URL for package object.');
    return [data.url];
  }
  if (!Array.isArray(data?.urls) || data.urls.length !== keys.length) {
    throw new Error('Signed batch URL count mismatch.');
  }
  return data.urls as string[];
}

function stripShaPrefix(chunkId: string): string {
  return chunkId.startsWith('sha256:') ? chunkId.slice(7) : chunkId;
}

/**
 * Download, delta-patch, and SHA-256 verify a Desktop Ultra / Native Mobile game package
 * directly from Backblaze B2 via Plajah's short-lived presigned URL route.
 */
export async function downloadAndVerifyGamePackage(
  opts: DownloadPackageOptions,
): Promise<DownloadPackageResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const apiBase = (opts.apiBase ?? '').replace(/\/$/, '');
  const concurrency = Math.max(1, Math.min(8, opts.concurrency ?? 4));
  const token = await opts.getToken();

  opts.onProgress?.({
    phase: 'signing-manifest',
    chunksCompleted: 0,
    totalChunks: 0,
    reusedChunks: 0,
    bytesDownloaded: 0,
    totalBytes: 0,
  });

  const manifestKey = gameManifestKey(opts.gameId, opts.platform, opts.build);
  const [manifestUrl] = await signKeys(apiBase, token, [manifestKey], fetchFn, opts.signal);

  const mRes = await fetchFn(manifestUrl, { signal: opts.signal });
  if (!mRes.ok) throw new Error(`Failed to fetch game package manifest (${mRes.status})`);
  const manifest = (await mRes.json()) as PackageManifest;

  opts.onProgress?.({
    phase: 'verifying-manifest',
    chunksCompleted: 0,
    totalChunks: 0,
    reusedChunks: 0,
    bytesDownloaded: 0,
    totalBytes: 0,
  });

  if (opts.publicKey) {
    const sigOk = await verifyManifest(manifest, opts.publicKey);
    if (!sigOk) throw new Error('Game package manifest Ed25519 signature verification failed.');
  }
  const errs = validateManifest(manifest);
  if (errs.length > 0) {
    throw new Error(`Invalid game package manifest: ${errs.join(', ')}`);
  }

  const have = await opts.store.listVerifiedChunks();
  const plan = planInstall(manifest, {
    want: opts.wantGroups,
    have,
    at: opts.playerPosXZ,
  });

  let bytesDownloaded = 0;
  let chunksCompleted = 0;
  const totalChunks = plan.fetch.length;
  const totalBytes = plan.downloadBytes;

  if (plan.fetch.length > 0) {
    opts.onProgress?.({
      phase: 'signing-chunks',
      chunksCompleted: 0,
      totalChunks,
      reusedChunks: plan.reuse.length,
      bytesDownloaded: 0,
      totalBytes,
    });

    const chunkKeys = plan.fetch.map(c =>
      gameChunkKey(opts.gameId, opts.platform, opts.build, stripShaPrefix(c.id)),
    );
    const chunkUrls = await signKeys(apiBase, token, chunkKeys, fetchFn, opts.signal);

    opts.onProgress?.({
      phase: 'downloading',
      chunksCompleted: 0,
      totalChunks,
      reusedChunks: plan.reuse.length,
      bytesDownloaded: 0,
      totalBytes,
    });

    let cursor = 0;
    const worker = async () => {
      while (cursor < plan.fetch.length) {
        const idx = cursor++;
        const ref = plan.fetch[idx];
        const url = chunkUrls[idx];
        const res = await fetchFn(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Chunk download failed (${res.status}) for ${ref.id}`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength !== ref.bytes) {
          throw new Error(`Chunk size mismatch for ${ref.id}: expected ${ref.bytes}, got ${bytes.byteLength}`);
        }
        const actualHash = await sha256Hex(bytes);
        const expectedHash = stripShaPrefix(ref.id);
        if (actualHash !== expectedHash) {
          throw new Error(`Chunk SHA-256 verification failed for ${ref.id}: got ${actualHash}`);
        }
        await opts.store.writeChunk(ref.id, bytes);
        bytesDownloaded += bytes.byteLength;
        chunksCompleted += 1;
        opts.onProgress?.({
          phase: 'downloading',
          chunksCompleted,
          totalChunks,
          reusedChunks: plan.reuse.length,
          bytesDownloaded,
          totalBytes,
        });
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, plan.fetch.length) }, () => worker());
    await Promise.all(workers);
  }

  const index = installedIndex(manifest, plan.groups);
  await opts.store.writeInstalledIndex(index);

  opts.onProgress?.({
    phase: 'complete',
    chunksCompleted,
    totalChunks,
    reusedChunks: plan.reuse.length,
    bytesDownloaded,
    totalBytes,
  });

  return {
    manifest,
    index,
    downloadedChunks: chunksCompleted,
    reusedChunks: plan.reuse.length,
    bytesDownloaded,
  };
}

export interface DesktopUltraLaunchDecision {
  mode: 'native-desktop-ultra' | 'webgpu-fallback';
  upscaler: UpscalerKind;
  reason: string;
  status: NativePlaykitStatus;
}

/**
 * Probe Plajah Desktop WinUI hardware & native runtime, launch PlajahPlaykitNative.exe if ready,
 * or return a clean WebGPU fallback decision (zero broken UX in regular browsers or laptops).
 */
export async function launchDesktopUltraOrFallback(opts: {
  gameId: string;
  packageDir: string;
  width: number;
  height: number;
  upscalerOverride?: UpscalerKind;
}): Promise<DesktopUltraLaunchDecision> {
  const status = await PlaykitDesktopUltraBridge.queryStatus();
  const upscaler = opts.upscalerOverride ?? (status.gpu ? selectDesktopUpscaler(status.gpu) : 'taau');

  if (!PlaykitDesktopUltraBridge.isWinUiDesktop()) {
    return { mode: 'webgpu-fallback', upscaler, reason: 'Running in standard web browser — using WebGPU.', status };
  }
  if (!status.installed) {
    return { mode: 'webgpu-fallback', upscaler, reason: 'Native Desktop Ultra runtime not installed yet — using WebGPU.', status };
  }

  const launched = PlaykitDesktopUltraBridge.launch({
    gameId: opts.gameId,
    packageDir: opts.packageDir,
    width: opts.width,
    height: opts.height,
    upscaler,
  });
  return launched
    ? { mode: 'native-desktop-ultra', upscaler, reason: `Launched native Desktop Ultra (${upscaler.toUpperCase()})`, status }
    : { mode: 'webgpu-fallback', upscaler, reason: 'WinUI bridge unavailable — using WebGPU.', status };
}
