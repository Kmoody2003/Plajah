// tests/mobileNativePipeline.test.ts
//
// Milestone 2 tests for Mobile Native Vulkan/Metal Package Pipeline (Android APK + iOS Capacitor):
//   - Android (Vulkan/ASTC) & iOS (Metal/ASTC) runtime detection
//   - End-to-end B2 chunk download + Ed25519 signature + SHA-256 verification into CapacitorPackageChunkStore
//   - Native local host URL rewriting (appassets.androidplatform.net & capacitor://localhost)
//   - Play-while-downloading partial install fallback (installed core -> local, uninstalled region -> web)
//   - Exact byte-slice extraction from verified chunks + clean blob disposal

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CapacitorPackageChunkStore,
  createMobileAssetResolver,
  detectMobileNativeRuntime,
  syncMobileGamePackage,
  type NativePackageStorageBridge,
} from '../services/gamePackages/mobileNativePipeline';
import { packageBase } from '../services/gamePackages/assetResolver';
import {
  sha256Hex,
  signManifest,
  type PackageManifest,
} from '../services/gamePackages/manifest';

test('detectMobileNativeRuntime identifies Android Vulkan, iOS Metal, and standard web cleanly', () => {
  const android = detectMobileNativeRuntime({
    userAgent: 'Mozilla/5.0 (Linux; Android 15) Plajah/2.0 Android',
    capacitorPlatform: 'android',
    isCapacitorNative: true,
  });
  assert.equal(android.isNativeMobileApp, true);
  assert.equal(android.platform, 'android-arm64');
  assert.equal(android.graphicsApi, 'vulkan');
  assert.equal(android.preferredTextureFormat, 'astc');

  const ios = detectMobileNativeRuntime({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Plajah/2.0 iOS',
    capacitorPlatform: 'ios',
    isCapacitorNative: true,
  });
  assert.equal(ios.isNativeMobileApp, true);
  assert.equal(ios.platform, 'ios-arm64');
  assert.equal(ios.graphicsApi, 'metal');
  assert.equal(ios.preferredTextureFormat, 'astc');

  const web = detectMobileNativeRuntime({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/137.0.0.0',
    capacitorPlatform: 'web',
    isCapacitorNative: false,
  });
  assert.equal(web.isNativeMobileApp, false);
  assert.equal(web.platform, 'web');
  assert.equal(web.graphicsApi, 'webgpu');
  assert.equal(web.preferredTextureFormat, 'bc7');
});

test('assetResolver trusts Capacitor iOS local host alongside Android and WinUI package hosts', () => {
  (globalThis as any).window = {};
  (globalThis as any).location = { href: 'https://plajah.com/games/apex/play/region.html', origin: 'https://plajah.com', search: '' };
  try {
    assert.equal(
      packageBase('apex', '?pkg=https://appassets.androidplatform.net/plajah-packages/apex/'),
      'https://appassets.androidplatform.net/plajah-packages/apex/',
    );
    assert.equal(
      packageBase('apex', '?pkg=capacitor://localhost/_capacitor_file_/plajah-packages/apex/'),
      'capacitor://localhost/_capacitor_file_/plajah-packages/apex/',
    );
    assert.equal(packageBase('apex', '?pkg=https://evil.example/apex/'), null);
  } finally {
    delete (globalThis as any).window;
    delete (globalThis as any).location;
  }
});

test('syncMobileGamePackage downloads core group to Capacitor native bridge and falls back to web for uninstalled regions', async () => {
  const keyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);

  const roadBytes = new TextEncoder().encode('ASTC_KTX2_ASPHALT_TILE_BYTES_001');
  const carBytes = new TextEncoder().encode('GLB_HERO_CAR_MESH_BYTES_002');
  const coreChunk = new Uint8Array(roadBytes.byteLength + carBytes.byteLength);
  coreChunk.set(roadBytes, 0);
  coreChunk.set(carBytes, roadBytes.byteLength);
  const coreHash = await sha256Hex(coreChunk);

  const harborChunk = new TextEncoder().encode('OPTIONAL_HARBOR_REGION_CHUNK');
  const harborHash = await sha256Hex(harborChunk);

  const manifest: PackageManifest = await signManifest(
    {
      schema: 1,
      gameId: 'apex',
      platform: 'android-arm64',
      tier: 'native-mobile',
      version: '2.0.0',
      build: 108,
      chunks: [
        { id: `sha256:${coreHash}`, bytes: coreChunk.byteLength },
        { id: `sha256:${harborHash}`, bytes: harborChunk.byteLength },
      ],
      groups: [
        { id: 'core', required: true, chunks: [`sha256:${coreHash}`], bytes: coreChunk.byteLength },
        { id: 'region:harbor', chunks: [`sha256:${harborHash}`], bytes: harborChunk.byteLength },
      ],
      files: {
        'games/apex/assets/asphalt.ktx2': `sha256:${coreHash}@0+${roadBytes.byteLength}`,
        'games/apex/assets/hero.glb': `sha256:${coreHash}@${roadBytes.byteLength}+${carBytes.byteLength}`,
        'games/apex/assets/harbor.ktx2': `sha256:${harborHash}@0+${harborChunk.byteLength}`,
      },
    },
    keyPair.privateKey,
  );

  // Mock Capacitor Android native storage plugin
  const disk = new Map<string, string>();
  const nativeBridge: NativePackageStorageBridge = {
    async listVerifiedChunks() {
      return { chunks: Array.from(disk.keys()) };
    },
    async writeChunkBase64({ chunkId, base64 }) {
      disk.set(chunkId, base64);
    },
    async readChunkSliceBase64({ chunkId, offset, length }) {
      const b64 = disk.get(chunkId);
      if (!b64) return { base64: '' };
      const buf = Buffer.from(b64, 'base64').subarray(offset, offset + length);
      return { base64: buf.toString('base64') };
    },
    async writeInstalledIndex({ gameId }) {
      return { localBaseUrl: `https://appassets.androidplatform.net/plajah-packages/${gameId}/` };
    },
  };

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/object-store/sign')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.key) return new Response(JSON.stringify({ url: `https://b2.mock/${body.key}` }), { status: 200 });
      if (Array.isArray(body.keys)) {
        return new Response(JSON.stringify({ urls: body.keys.map((k: string) => `https://b2.mock/${k}`) }), { status: 200 });
      }
    }
    if (url.endsWith('/manifest.json')) return new Response(JSON.stringify(manifest), { status: 200 });
    if (url.endsWith(`/chunks/${coreHash}`)) return new Response(coreChunk, { status: 200 });
    return new Response('unexpected fetch', { status: 404 });
  };

  // Install ONLY 'core' first (play-while-downloading!)
  const synced = await syncMobileGamePackage({
    gameId: 'apex',
    build: 108,
    wantGroups: ['core'],
    platformOverride: 'android-arm64',
    apiBase: 'https://plajah.com',
    getToken: async () => 'mobile-token',
    publicKey: keyPair.publicKey,
    nativeBridge,
    fetchFn: mockFetch,
  });

  assert.equal(synced.download.downloadedChunks, 1);
  assert.equal(synced.resolver.tier, 'native-mobile');

  // Core assets resolve to zero-egress Android local package host
  assert.equal(
    synced.resolver.resolve('/games/apex/assets/asphalt.ktx2'),
    'https://appassets.androidplatform.net/plajah-packages/apex/games/apex/assets/asphalt.ktx2',
  );
  assert.equal(synced.resolver.hits(), 1);

  // Uninstalled optional region passes through to web URL cleanly
  assert.equal(
    synced.resolver.resolve('/games/apex/assets/harbor.ktx2'),
    '/games/apex/assets/harbor.ktx2',
  );

  // Direct byte slicing returns exact verified asset bytes
  const extractedCar = await synced.resolver.readLocalBytes('/games/apex/assets/hero.glb');
  assert.ok(extractedCar);
  assert.equal(new TextDecoder().decode(extractedCar), 'GLB_HERO_CAR_MESH_BYTES_002');
  assert.equal(await synced.resolver.readLocalBytes('/games/apex/assets/harbor.ktx2'), null);

  // Memory/blob resolver fallback works cleanly too when no native HTTP asset host exists
  const memStore = new CapacitorPackageChunkStore('apex');
  await memStore.writeChunk(`sha256:${coreHash}`, coreChunk);
  const blobResolver = await createMobileAssetResolver({
    manifest,
    index: synced.download.index,
    store: memStore,
    origin: 'https://plajah.com',
  });
  const resolvedBlob = blobResolver.resolve('/games/apex/assets/asphalt.ktx2');
  assert.ok(resolvedBlob.startsWith('blob:'));
  blobResolver.dispose();
  synced.dispose();
});
