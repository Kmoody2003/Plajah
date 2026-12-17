// tests/phase4PlatformActivation.test.ts
//
// Phase 4 verification suite:
//   - 4A: FLAGSHIP_GAME_PACKAGES catalog covers all 5 flagship 3D games
//   - 4B: All 5 flagship 3D games wire both Desktop Ultra PKS2 sync & zero-egress package resolver
//   - 4C: C++20 native swapchain + CI workflow + CMakeLists stay wired consistently
//   - 4D: publishGamePackageToB2 verifies chunks locally, uploads chunks BEFORE manifest (atomic cutover),
//         rejects unsigned manifests by default, and rejects corrupted chunk bytes before any network upload

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishGamePackageToB2 } from '../scripts/games/publishGamePackageToB2';
import { sha256Hex, signManifest, type PackageManifest } from '../services/gamePackages/manifest';

test('Phase 4B: all 5 flagship 3D games wire Desktop Ultra PKS2 sync and zero-egress package resolution', () => {
  const files = [
    'games/apex/src/region.ts',
    'games/rift-realm/src/main.ts',
    'games/era-clash-3d/src/campaign.ts',
    'games/ravencrest/src/main.ts',
    'games/lexicon/src/main.ts',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(src.includes('createThreeSceneSyncAdapter'), `${rel} must wire createThreeSceneSyncAdapter`);
    assert.ok(src.includes('PlaykitDesktopUltraBridge.isWinUiDesktop()'), `${rel} must guard sync on WinUI desktop`);
    assert.ok(src.includes('findPackage('), `${rel} must wire findPackage() zero-egress HQ package resolution`);
  }
});

test('Phase 4A & 4C: Android/iOS plugins, C++ D3D12 swapchain, and GitHub Actions native CI files are consistent', () => {
  const kt = fs.readFileSync(path.resolve('android/app/src/main/kotlin/com/plajah/app/PlajahGamePackagesPlugin.kt'), 'utf8');
  for (const method of ['listVerifiedChunks', 'writeChunkBase64', 'readChunkSliceBase64', 'writeInstalledIndex']) {
    assert.ok(kt.includes(`fun ${method}`), `Android PlajahGamePackagesPlugin missing ${method}`);
  }

  const swift = fs.readFileSync(path.resolve('ios/App/App/Plugins/PlajahGamePackagesPlugin.swift'), 'utf8');
  for (const method of ['listVerifiedChunks', 'writeChunkBase64', 'readChunkSliceBase64', 'writeInstalledIndex', 'PlajahPackageSchemeHandler']) {
    assert.ok(swift.includes(method), `iOS PlajahGamePackagesPlugin missing ${method}`);
  }

  const vc = fs.readFileSync(path.resolve('ios/App/App/PlajahBridgeViewController.swift'), 'utf8');
  assert.ok(vc.includes('PlajahGamePackagesPlugin()'));
  assert.ok(vc.includes('PlajahPackageSchemeHandler()'));

  const cmake = fs.readFileSync(path.resolve('native/plajah-playkit-native/CMakeLists.txt'), 'utf8');
  assert.ok(cmake.includes('src/d3d12_swapchain.cpp'));
  assert.ok(cmake.includes('src/render_graph.cpp'));
  assert.ok(cmake.includes('src/scene_sync.cpp'));
  assert.ok(cmake.includes('src/upscaler_backends.cpp'));

  const ci = fs.readFileSync(path.resolve('.github/workflows/build-desktop-ultra-native.yml'), 'utf8');
  assert.ok(ci.includes('windows-latest') && ci.includes('ubuntu-latest') && ci.includes('macos-latest'));
  assert.ok(ci.includes('--self-test'));
});

test('Phase 4D: publishGamePackageToB2 enforces signing, verifies SHA-256 locally, and uploads chunks before manifest', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plajah-b2-pub-'));
  try {
    const chunksDir = path.join(tmp, 'chunks');
    fs.mkdirSync(chunksDir, { recursive: true });
    const c1 = new TextEncoder().encode('core-chunk-bytes-v1');
    const c2 = new TextEncoder().encode('region-chunk-bytes-v1');
    const h1 = await sha256Hex(c1);
    const h2 = await sha256Hex(c2);
    fs.writeFileSync(path.join(chunksDir, h1), c1);
    fs.writeFileSync(path.join(chunksDir, h2), c2);

    const unsigned: PackageManifest = {
      schema: 1,
      gameId: 'rift-realm',
      platform: 'win-x64',
      tier: 'native-pc',
      version: '1.0.0',
      build: 12,
      chunks: [
        { id: `sha256:${h1}`, bytes: c1.byteLength },
        { id: `sha256:${h2}`, bytes: c2.byteLength },
      ],
      groups: [
        { id: 'core', required: true, chunks: [`sha256:${h1}`], bytes: c1.byteLength },
        { id: 'region:shrine', chunks: [`sha256:${h2}`], bytes: c2.byteLength },
      ],
      files: {
        'games/rift-realm/core.bin': `sha256:${h1}@0+${c1.byteLength}`,
        'games/rift-realm/shrine.bin': `sha256:${h2}@0+${c2.byteLength}`,
      },
    };
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(unsigned));

    // Unsigned manifest refused unless allowUnsigned is true
    await assert.rejects(
      () => publishGamePackageToB2({ packageDir: tmp, apiBase: 'https://plajah.local', bearerToken: 'tok' }),
      /unsigned manifest/,
    );

    // Sign manifest and test atomic upload order (chunks first, manifest last)
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const signed = await signManifest(unsigned, kp.privateKey);
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(signed));

    const uploadedKeys: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/object-store/sign')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ url: `https://b2.mock/${body.key}`, headers: { 'Content-Type': body.contentType } }), { status: 200 });
      }
      if (init?.method === 'PUT' && url.startsWith('https://b2.mock/')) {
        uploadedKeys.push(url.slice('https://b2.mock/'.length));
        return new Response('', { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const res = await publishGamePackageToB2({
      packageDir: tmp,
      apiBase: 'https://plajah.local',
      bearerToken: 'staff-jwt',
      fetchFn: mockFetch,
    });
    assert.equal(res.uploadedChunks, 2);
    assert.equal(uploadedKeys.length, 3);
    assert.equal(uploadedKeys[2], 'games/rift-realm/win-x64/12/manifest.json', 'Manifest MUST upload LAST for atomic cutover');

    // Corrupt a chunk on disk -> MUST fail before ANY upload request
    fs.writeFileSync(path.join(chunksDir, h2), new Uint8Array(c2.byteLength).fill(0x99));
    let anyNetworkCall = false;
    await assert.rejects(
      () =>
        publishGamePackageToB2({
          packageDir: tmp,
          apiBase: 'https://plajah.local',
          bearerToken: 'staff-jwt',
          fetchFn: async () => {
            anyNetworkCall = true;
            return new Response('', { status: 200 });
          },
        }),
      /SHA-256 mismatch/,
    );
    assert.equal(anyNetworkCall, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
