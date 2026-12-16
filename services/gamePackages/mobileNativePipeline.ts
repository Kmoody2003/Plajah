// services/gamePackages/mobileNativePipeline.ts
//
// Milestone 2 — Mobile Native Vulkan/Metal Package Pipeline (Android APK + iOS Capacitor).
// Connects Backblaze B2 zero-egress 32 MB SHA-256 chunk downloads (`desktopUltraDownloader.ts`),
// Ed25519 manifest verification (`manifest.ts`), Capacitor native device storage, and Playkit's
// `Resolver` (`assetResolver.ts`) so mobile games load ASTC/KTX2/GLB assets from local device
// storage with zero web egress while supporting play-while-downloading fallback.

import {
  downloadAndVerifyGamePackage,
  type ChunkStore,
  type DownloadPackageResult,
  type DownloadProgress,
} from './desktopUltraDownloader';
import type { Resolver } from './assetResolver';
import {
  normPath,
  parseFileRef,
  type InstalledIndex,
  type PackageManifest,
  type PackagePlatform,
} from './manifest';

export type MobileGraphicsApi = 'vulkan' | 'metal' | 'webgpu';

export interface MobileNativeRuntimeInfo {
  isNativeMobileApp: boolean;
  platform: 'android-arm64' | 'ios-arm64' | 'web';
  graphicsApi: MobileGraphicsApi;
  preferredTextureFormat: 'astc' | 'bc7';
  supportsLocalPackageHost: boolean;
}

/** Detect Capacitor Android (Vulkan/ASTC) vs iOS (Metal/ASTC) vs standard browser. */
export function detectMobileNativeRuntime(opts?: {
  userAgent?: string;
  capacitorPlatform?: string | null;
  isCapacitorNative?: boolean;
}): MobileNativeRuntimeInfo {
  const cap = typeof window !== 'undefined' ? (window as any).Capacitor : undefined;
  const isNative = opts?.isCapacitorNative ?? Boolean(cap?.isNativePlatform?.());
  const capPlatform = (opts?.capacitorPlatform ?? cap?.getPlatform?.() ?? '').toLowerCase();
  const ua = opts?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');

  const isAndroid = capPlatform === 'android' || /Plajah\/[\d.]+\s+Android/i.test(ua) || (/Android/i.test(ua) && isNative);
  const isIos = capPlatform === 'ios' || /Plajah\/[\d.]+\s+iOS/i.test(ua) || (/(iPhone|iPad|iPod)/i.test(ua) && isNative);

  if (isAndroid) {
    return {
      isNativeMobileApp: true,
      platform: 'android-arm64',
      graphicsApi: 'vulkan',
      preferredTextureFormat: 'astc',
      supportsLocalPackageHost: true,
    };
  }
  if (isIos) {
    return {
      isNativeMobileApp: true,
      platform: 'ios-arm64',
      graphicsApi: 'metal',
      preferredTextureFormat: 'astc',
      supportsLocalPackageHost: true,
    };
  }
  return {
    isNativeMobileApp: false,
    platform: 'web',
    graphicsApi: 'webgpu',
    preferredTextureFormat: /Android|iPhone|iPad/i.test(ua) ? 'astc' : 'bc7',
    supportsLocalPackageHost: false,
  };
}

/** Minimal native plugin interface bridged by Android (MainActivity.kt) or iOS (PlajahBridgeViewController.swift). */
export interface NativePackageStorageBridge {
  listVerifiedChunks(args: { gameId: string }): Promise<{ chunks: string[] }>;
  writeChunkBase64(args: { gameId: string; chunkId: string; base64: string }): Promise<void>;
  readChunkSliceBase64?(args: { gameId: string; chunkId: string; offset: number; length: number }): Promise<{ base64: string }>;
  writeInstalledIndex(args: { gameId: string; indexJson: string }): Promise<{ localBaseUrl?: string }>;
  getLocalBaseUrl?(args: { gameId: string }): Promise<{ localBaseUrl?: string | null }>;
}

export interface MobileChunkStore extends ChunkStore {
  /** Read raw bytes of an installed file directly from its verified SHA-256 chunk. */
  readChunk(chunkId: string): Promise<Uint8Array | null>;
  /** Local app-asset base URL (e.g. https://appassets.androidplatform.net/plajah-packages/apex/) if backed by native host. */
  getLocalBaseUrl(): string | null;
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * ChunkStore implementation for Capacitor Android/iOS (with automatic in-memory fallback when no
 * native plugin is attached, e.g. dev preview or unit tests).
 */
export class CapacitorPackageChunkStore implements MobileChunkStore {
  private readonly memChunks = new Map<string, Uint8Array>();
  private localBaseUrl: string | null = null;
  lastIndex: InstalledIndex | null = null;

  constructor(
    readonly gameId: string,
    private readonly nativeBridge?: NativePackageStorageBridge | null,
    initialLocalBaseUrl?: string | null,
  ) {
    this.localBaseUrl = initialLocalBaseUrl ?? null;
  }

  getLocalBaseUrl(): string | null {
    return this.localBaseUrl;
  }

  async listVerifiedChunks(): Promise<string[]> {
    if (this.nativeBridge) {
      const res = await this.nativeBridge.listVerifiedChunks({ gameId: this.gameId });
      return Array.isArray(res?.chunks) ? res.chunks : [];
    }
    return Array.from(this.memChunks.keys());
  }

  async writeChunk(chunkId: string, bytes: Uint8Array): Promise<void> {
    if (this.nativeBridge) {
      await this.nativeBridge.writeChunkBase64({
        gameId: this.gameId,
        chunkId,
        base64: toBase64(bytes),
      });
    } else {
      this.memChunks.set(chunkId, bytes);
    }
  }

  async readChunk(chunkId: string): Promise<Uint8Array | null> {
    const hit = this.memChunks.get(chunkId);
    if (hit) return hit;
    return null;
  }

  async readSlice(chunkId: string, offset: number, length: number): Promise<Uint8Array | null> {
    if (this.nativeBridge?.readChunkSliceBase64) {
      const res = await this.nativeBridge.readChunkSliceBase64({
        gameId: this.gameId,
        chunkId,
        offset,
        length,
      });
      return res?.base64 ? fromBase64(res.base64) : null;
    }
    const chunk = this.memChunks.get(chunkId);
    if (!chunk || offset + length > chunk.byteLength) return null;
    return chunk.subarray(offset, offset + length);
  }

  async writeInstalledIndex(index: InstalledIndex): Promise<void> {
    this.lastIndex = index;
    if (this.nativeBridge) {
      const res = await this.nativeBridge.writeInstalledIndex({
        gameId: this.gameId,
        indexJson: JSON.stringify(index),
      });
      if (res?.localBaseUrl) {
        this.localBaseUrl = res.localBaseUrl.endsWith('/') ? res.localBaseUrl : `${res.localBaseUrl}/`;
      }
    }
  }
}

const MIME_BY_EXT: Record<string, string> = {
  '.ktx2': 'image/ktx2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.bin': 'application/octet-stream',
};

function mimeForPath(path: string): string {
  const m = /\.[a-z0-9]+$/i.exec(path);
  return (m && MIME_BY_EXT[m[0].toLowerCase()]) || 'application/octet-stream';
}

export interface MobileAssetResolverHandle extends Resolver {
  /** Read verified local bytes directly for any installed path (returns null if not yet installed). */
  readLocalBytes(urlOrPath: string): Promise<Uint8Array | null>;
  /** Revoke any created Blob URLs (call on game exit or Android onTrimMemory). */
  dispose(): void;
}

/**
 * Creates a Playkit `Resolver` backed by a verified mobile package install.
 *   - If native local base URL exists (`appassets.androidplatform.net` / `capacitor://localhost`),
 *     synchronously rewrites installed paths straight to device storage (0 bytes web egress).
 *   - Otherwise slices verified local chunks into cached `blob:` URLs or direct byte reads.
 *   - Any path NOT in the installed groups passes through unchanged (play-while-downloading!).
 */
export async function createMobileAssetResolver(opts: {
  manifest: PackageManifest;
  index: InstalledIndex;
  store: CapacitorPackageChunkStore;
  origin?: string;
}): Promise<MobileAssetResolverHandle> {
  const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : 'https://plajah.com');
  const installedSet = new Set(opts.index.paths.map(normPath));
  const localBase = opts.store.getLocalBaseUrl();
  const blobUrls = new Map<string, string>();
  let hits = 0;

  // Pre-materialize zero-egress Blob URLs for installed files when running without a native HTTP asset host
  if (!localBase && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    for (const webPath of installedSet) {
      const ref = opts.manifest.files[webPath];
      if (!ref) continue;
      const { chunk, offset, length } = parseFileRef(ref);
      const slice = await opts.store.readSlice(chunk, offset, length);
      if (slice) {
        const copy = new Uint8Array(slice.byteLength);
        copy.set(slice);
        blobUrls.set(webPath, URL.createObjectURL(new Blob([copy], { type: mimeForPath(webPath) })));
      }
    }
  }

  const normalizeCandidate = (url: string): string | null => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return null;
    if (localBase && url.startsWith(localBase)) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith(`${origin}/`)) return null;
    if (url.startsWith('/') || url.startsWith(origin)) return normPath(url);
    return normPath(new URL(url, `${origin}/`).href);
  };

  return {
    tier: opts.index.tier,
    hits: () => hits,
    resolve(url: string): string {
      const p = normalizeCandidate(url);
      if (!p || !installedSet.has(p)) return url;
      if (localBase) {
        hits++;
        return localBase + p.split('/').map(encodeURIComponent).join('/');
      }
      const blob = blobUrls.get(p);
      if (blob) {
        hits++;
        return blob;
      }
      return url;
    },
    async readLocalBytes(urlOrPath: string): Promise<Uint8Array | null> {
      const p = normalizeCandidate(urlOrPath) ?? normPath(urlOrPath);
      if (!installedSet.has(p)) return null;
      const ref = opts.manifest.files[p];
      if (!ref) return null;
      const { chunk, offset, length } = parseFileRef(ref);
      return opts.store.readSlice(chunk, offset, length);
    },
    dispose(): void {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        for (const u of blobUrls.values()) URL.revokeObjectURL(u);
      }
      blobUrls.clear();
    },
  };
}

export interface SyncMobilePackageOptions {
  gameId: string;
  build: number | string;
  wantGroups?: string[];
  playerPosXZ?: [number, number];
  apiBase?: string;
  getToken: () => Promise<string | null>;
  publicKey?: CryptoKey;
  platformOverride?: PackagePlatform;
  nativeBridge?: NativePackageStorageBridge | null;
  localBaseUrl?: string | null;
  fetchFn?: typeof fetch;
  onProgress?: (p: DownloadProgress) => void;
  signal?: AbortSignal;
}

export interface SyncMobilePackageResult {
  runtime: MobileNativeRuntimeInfo;
  download: DownloadPackageResult;
  resolver: MobileAssetResolverHandle;
  dispose: () => void;
}

/**
 * End-to-end mobile native package sync:
 *   1. Detects Android (Vulkan/ASTC) vs iOS (Metal/ASTC)
 *   2. Downloads & Ed25519 + SHA-256 verifies missing B2 chunks into Capacitor device storage
 *   3. Publishes `window.__plajahPackages[gameId]` when backed by a local asset host
 *   4. Returns a Playkit `Resolver` ready for `installResolver(resolver, THREE.DefaultLoadingManager)`
 */
export async function syncMobileGamePackage(opts: SyncMobilePackageOptions): Promise<SyncMobilePackageResult> {
  const runtime = detectMobileNativeRuntime();
  const platform: PackagePlatform =
    opts.platformOverride ?? (runtime.platform === 'web' ? 'android-arm64' : runtime.platform);

  const store = new CapacitorPackageChunkStore(opts.gameId, opts.nativeBridge ?? null, opts.localBaseUrl ?? null);
  const download = await downloadAndVerifyGamePackage({
    gameId: opts.gameId,
    platform,
    build: opts.build,
    wantGroups: opts.wantGroups,
    playerPosXZ: opts.playerPosXZ,
    apiBase: opts.apiBase,
    getToken: opts.getToken,
    publicKey: opts.publicKey,
    store,
    fetchFn: opts.fetchFn,
    onProgress: opts.onProgress,
    signal: opts.signal,
  });

  const localBase = store.getLocalBaseUrl();
  if (localBase && typeof window !== 'undefined') {
    const w = window as unknown as { __plajahPackages?: Record<string, { base: string }> };
    w.__plajahPackages = { ...(w.__plajahPackages ?? {}), [opts.gameId]: { base: localBase } };
  }

  const resolver = await createMobileAssetResolver({
    manifest: download.manifest,
    index: download.index,
    store,
  });

  return {
    runtime,
    download,
    resolver,
    dispose: () => resolver.dispose(),
  };
}
