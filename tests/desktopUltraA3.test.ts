// tests/desktopUltraA3.test.ts
//
// Desktop Ultra Phase A2.5 / A3 verification suite:
//   - ThreeSceneSyncAdapter: Three.js scene graph -> PKS2 binary packets, differential updates,
//     dynamic light/mesh removal detection, exposure/fog/wetness sync
//   - Zero-egress Backblaze B2 chunked downloader + Ed25519 signature verification + SHA-256 tamper
//     rejection + delta chunk reuse across builds
//   - launchDesktopUltraOrFallback: WinUI native launch vs clean browser WebGPU fallback

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createThreeSceneSyncAdapter,
  multiplyMat4ColMajor,
  type ThreeCameraLike,
  type ThreeObjectLike,
  type ThreeSceneLike,
} from '../playkit/render/threeSceneSyncAdapter';
import { decodeSceneSyncPacket, SceneSyncOp } from '../playkit/render/nativeSceneSync';
import {
  downloadAndVerifyGamePackage,
  launchDesktopUltraOrFallback,
  type ChunkStore,
  type DownloadProgress,
} from '../services/gamePackages/desktopUltraDownloader';
import {
  sha256Hex,
  signManifest,
  type InstalledIndex,
  type PackageManifest,
} from '../services/gamePackages/manifest';

const IDENTITY = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

test('ThreeSceneSyncAdapter converts Three.js scene graph into compact differential PKS2 packets', () => {
  const geo = { type: 'BoxGeometry', attributes: { position: { count: 36 } }, userData: { assetUri: 'chunks/crate.glb' } };
  const mat = { color: { r: 0.9, g: 0.3, b: 0.2 }, roughness: 0.35, metalness: 0.6, clearcoat: 0.8 };
  const mesh1: ThreeObjectLike = {
    isMesh: true,
    visible: true,
    geometry: geo,
    material: mat,
    matrixWorld: { elements: [...IDENTITY] },
  };
  const pointLight: ThreeObjectLike = {
    isPointLight: true,
    visible: true,
    position: { x: 4, y: 5, z: -2 },
    color: { r: 0.2, g: 0.8, b: 1 },
    intensity: 5,
    distance: 20,
  };
  const sunLight: ThreeObjectLike = {
    isDirectionalLight: true,
    visible: true,
    position: { x: 10, y: 20, z: 5 },
    color: { r: 1, g: 0.95, b: 0.85 },
    intensity: 3.1,
  };

  const scene: ThreeSceneLike = {
    visible: true,
    fog: { color: { r: 0.05, g: 0.08, b: 0.14 }, density: 0.008 },
    children: [sunLight, pointLight, mesh1],
  };
  const camera: ThreeCameraLike = {
    position: { x: 0, y: 3, z: 10 },
    projectionMatrix: { elements: IDENTITY },
    matrixWorldInverse: { elements: IDENTITY },
  };

  const packets: Uint8Array[] = [];
  const adapter = createThreeSceneSyncAdapter(
    scene,
    camera,
    { toneMappingExposure: 1.12, domElement: { width: 2560, height: 1440 } },
    { sink: (p) => packets.push(p), wetness: 0.5 },
  );

  // Frame 1: Full scene snapshot (Camera + Light + Mesh + Material + Instance + Environment)
  const p1 = adapter.pushFrame(1 / 60);
  const d1 = decodeSceneSyncPacket(p1);
  assert.equal(packets.length, 1);
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.SetCamera));
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.SetEnvironment));
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.UpsertMeshRef && c.mesh.assetUri === 'chunks/crate.glb'));
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.UpsertMaterial && (c.material.flags & 8) !== 0)); // wetPuddle flag
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.UpsertInstance));
  assert.ok(d1.commands.some(c => c.op === SceneSyncOp.UpsertLight));

  // Frame 2: Nothing changed -> emits ONLY SetCamera (168 bytes)
  const p2 = adapter.pushFrame(1 / 60);
  const d2 = decodeSceneSyncPacket(p2);
  assert.equal(d2.commands.length, 1);
  assert.equal(d2.commands[0].op, SceneSyncOp.SetCamera);

  // Frame 3: Hide mesh1 and remove pointLight -> emits RemoveInstance & RemoveLight
  mesh1.visible = false;
  scene.children = [sunLight, mesh1];
  const p3 = adapter.pushFrame(1 / 60);
  const d3 = decodeSceneSyncPacket(p3);
  assert.ok(d3.commands.some(c => c.op === SceneSyncOp.RemoveInstance));
  assert.ok(d3.commands.some(c => c.op === SceneSyncOp.RemoveLight));

  // Matrix multiply sanity check: translation * identity = translation
  const t = [...IDENTITY];
  t[12] = 7; t[13] = 8; t[14] = 9;
  const prod = multiplyMat4ColMajor(IDENTITY, t);
  assert.deepEqual(Array.from(prod), t);
});

test('downloadAndVerifyGamePackage verifies Ed25519 signature, delta-reuses cached chunks, and rejects tampered bytes', async () => {
  const keyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const chunkA = new TextEncoder().encode('chunk-A-core-binary-payload-data');
  const chunkB = new TextEncoder().encode('chunk-B-region-hq-texture-payload');
  const hashA = await sha256Hex(chunkA);
  const hashB = await sha256Hex(chunkB);

  const unsigned: PackageManifest = {
    schema: 1,
    gameId: 'apex',
    platform: 'win-x64',
    tier: 'native-pc',
    version: '1.2.0',
    build: 42,
    chunks: [
      { id: `sha256:${hashA}`, bytes: chunkA.byteLength },
      { id: `sha256:${hashB}`, bytes: chunkB.byteLength },
    ],
    groups: [
      { id: 'core', required: true, chunks: [`sha256:${hashA}`], bytes: chunkA.byteLength },
      { id: 'region:tokyo', chunks: [`sha256:${hashB}`], bytes: chunkB.byteLength },
    ],
    files: {
      'games/apex/core.bin': `sha256:${hashA}@0+${chunkA.byteLength}`,
      'games/apex/tokyo.bin': `sha256:${hashB}@0+${chunkB.byteLength}`,
    },
  };
  const signed = await signManifest(unsigned, keyPair.privateKey);

  // Simulate already having chunkA from previous build -> delta patch fetches ONLY chunkB!
  const stored = new Map<string, Uint8Array>([[`sha256:${hashA}`, chunkA]]);
  let writtenIndex: InstalledIndex | null = null;
  const store: ChunkStore = {
    listVerifiedChunks: async () => Array.from(stored.keys()),
    writeChunk: async (id, b) => { stored.set(id, b); },
    writeInstalledIndex: async (idx) => { writtenIndex = idx; },
  };

  let tamperChunkB = false;
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/object-store/sign')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.key) return new Response(JSON.stringify({ url: `https://b2.mock/${body.key}` }), { status: 200 });
      if (Array.isArray(body.keys)) {
        return new Response(JSON.stringify({ urls: body.keys.map((k: string) => `https://b2.mock/${k}`) }), { status: 200 });
      }
    }
    if (url.endsWith('/manifest.json')) {
      return new Response(JSON.stringify(signed), { status: 200 });
    }
    if (url.endsWith(`/chunks/${hashB}`)) {
      const bytes = tamperChunkB ? new Uint8Array(chunkB.byteLength).fill(0x55) : chunkB;
      return new Response(bytes, { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const phases: DownloadProgress['phase'][] = [];
  const res = await downloadAndVerifyGamePackage({
    gameId: 'apex',
    platform: 'win-x64',
    build: 42,
    apiBase: 'https://plajah.local',
    getToken: async () => 'fake-token',
    publicKey: keyPair.publicKey,
    store,
    fetchFn: mockFetch,
    onProgress: (p) => phases.push(p.phase),
  });

  assert.equal(res.reusedChunks, 1);
  assert.equal(res.downloadedChunks, 1);
  assert.equal(res.bytesDownloaded, chunkB.byteLength);
  assert.equal(writtenIndex?.build, 42);
  assert.deepEqual(writtenIndex?.paths, ['games/apex/core.bin', 'games/apex/tokyo.bin']);
  assert.equal(phases[phases.length - 1], 'complete');

  // Tampered chunk bytes MUST fail SHA-256 verification before write!
  stored.delete(`sha256:${hashB}`);
  tamperChunkB = true;
  await assert.rejects(
    () =>
      downloadAndVerifyGamePackage({
        gameId: 'apex',
        platform: 'win-x64',
        build: 42,
        apiBase: 'https://plajah.local',
        getToken: async () => 'fake-token',
        publicKey: keyPair.publicKey,
        store,
        fetchFn: mockFetch,
      }),
    /SHA-256 verification failed/,
  );
  assert.equal(stored.has(`sha256:${hashB}`), false, 'Corrupt chunk must never be persisted');
});

test('launchDesktopUltraOrFallback degrades cleanly in web browsers and launches when WinUI native is installed', async () => {
  // Standard browser -> WebGPU fallback
  const webRes = await launchDesktopUltraOrFallback({
    gameId: 'apex',
    packageDir: 'C:\\Packages\\apex',
    width: 1920,
    height: 1080,
  });
  assert.equal(webRes.mode, 'webgpu-fallback');

  // Mock WinUI desktop with NVIDIA RTX + installed native binary
  const listeners = new Set<(ev: any) => void>();
  const posted: any[] = [];
  (globalThis as any).window = {
    chrome: {
      webview: {
        addEventListener: (_t: string, fn: any) => listeners.add(fn),
        removeEventListener: (_t: string, fn: any) => listeners.delete(fn),
        postMessage: (m: any) => {
          posted.push(m);
          if (m.type === 'PLAYKIT_NATIVE_STATUS') {
            queueMicrotask(() => {
              for (const fn of listeners) {
                fn({
                  data: {
                    type: 'PLAYKIT_NATIVE_STATUS_RESULT',
                    payload: {
                      installed: true,
                      running: false,
                      gpu: {
                        adapterName: 'RTX 4080',
                        vendorId: 0x10de,
                        vendorName: 'nvidia',
                        dedicatedVramMb: 16384,
                        supportsD3D12: true,
                        raytracingTier: 11,
                        meshShaderTier: 10,
                        hasStreamlineSdk: true,
                        recommendedUpscaler: 'dlss',
                        desktopUltraReady: true,
                      },
                    },
                  },
                });
              }
            });
          }
        },
      },
    },
  };
  try {
    const deskRes = await launchDesktopUltraOrFallback({
      gameId: 'apex',
      packageDir: 'C:\\Packages\\apex',
      width: 3840,
      height: 2160,
    });
    assert.equal(deskRes.mode, 'native-desktop-ultra');
    assert.equal(deskRes.upscaler, 'dlss');
    assert.ok(posted.some(m => m.type === 'PLAYKIT_NATIVE_LAUNCH' && m.upscaler === 'dlss'));
  } finally {
    delete (globalThis as any).window;
  }
});
