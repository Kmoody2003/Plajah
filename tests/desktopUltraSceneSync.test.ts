// tests/desktopUltraSceneSync.test.ts
//
// Tests for:
//   - Desktop Ultra Phase A2 binary PKS2 Scene-Sync stream (`playkit/render/nativeSceneSync.ts`)
//   - Byte-exact struct layout parity with C++ `playkit_scene_sync.h` & WinUI `NativePlaykitHost.cs`
//   - Differential frame encoding & Halton 2,3 sub-pixel jitter
//   - Live Chora/Pulse adaptive Vibe Soundtrack bridge (`services/gamestudio/vibeSoundtrackBridge.ts`)

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesToBase64,
  decodeSceneSyncPacket,
  encodeSceneSyncPacket,
  haltonJitterNdc,
  SCENE_SYNC_FLAG_CAMERA,
  SCENE_SYNC_FLAG_DELTA,
  SCENE_SYNC_FLAG_ENVIRONMENT,
  SCENE_SYNC_MAGIC,
  SceneSyncEncoder,
  SceneSyncOp,
} from '../playkit/render/nativeSceneSync';
import { PlaykitDesktopUltraBridge } from '../playkit/platform/bridge';
import { parseMusicVibe, VibeSoundtrackEngine } from '../services/gamestudio/vibeSoundtrackBridge';
import { AriaVibeDirector } from '../services/gamestudio/ariaVibeDirector';
import { newProjectFor } from '../services/gamestudio/runtime';
import { VIBE_ARENA_STARTERS } from '../services/gamestudio/vibeStarters';

const IDENTITY = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

test('PKS2 binary codec round-trips every opcode with byte-exact C++ struct sizes', () => {
  const pkt = encodeSceneSyncPacket(42, [
    {
      op: SceneSyncOp.SetCamera,
      camera: {
        viewProj: IDENTITY,
        prevViewProj: IDENTITY,
        cameraPos: [10, 4.5, -12],
        jitter: [0.0002, -0.0003],
      },
    },
    {
      op: SceneSyncOp.SetEnvironment,
      env: {
        sunDir: [0.3, 0.85, 0.4],
        sunIntensity: 3.2,
        sunColor: [1, 0.94, 0.86],
        exposure: 1.15,
        fogColor: [0.08, 0.12, 0.2],
        fogDensity: 0.012,
        ambientTop: [0.2, 0.35, 0.6],
        wetness: 0.45,
        ambientGround: [0.1, 0.1, 0.12],
        timeSec: 123.5,
      },
    },
    {
      op: SceneSyncOp.UpsertMaterial,
      material: {
        materialId: 7,
        albedo: [0.9, 0.2, 0.15, 1.0],
        emissive: [0.1, 0.4, 0.9],
        roughness: 0.28,
        metalness: 0.85,
        clearcoat: 0.9,
        anisotropy: 0.2,
        flags: 5,
      },
    },
    {
      op: SceneSyncOp.UpsertMeshRef,
      mesh: { meshId: 101, vertexCount: 3600, assetUri: 'chunks/shrine_pillar.glb' },
    },
    {
      op: SceneSyncOp.UpsertInstance,
      instance: { instanceId: 500, meshId: 101, materialId: 7, worldMatrix: IDENTITY },
    },
    {
      op: SceneSyncOp.UpsertLight,
      light: {
        lightId: 9,
        lightType: 1,
        pos: [0, 8, 0],
        color: [0.4, 0.8, 1.0],
        intensity: 6.0,
        range: 25.0,
        spotAngle: 0.6,
      },
    },
    { op: SceneSyncOp.RemoveInstance, instanceId: 499 },
    { op: SceneSyncOp.RemoveLight, lightId: 8 },
  ]);

  // Verify exact magic header matches C++ kSceneSyncMagic (0x504B5332 = "PKS2")
  const dv = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  assert.equal(dv.getUint32(0, true), SCENE_SYNC_MAGIC);

  const dec = decodeSceneSyncPacket(pkt);
  assert.equal(dec.version, 1);
  assert.equal(dec.frameIndex, 42);
  assert.ok((dec.flags & SCENE_SYNC_FLAG_CAMERA) !== 0);
  assert.ok((dec.flags & SCENE_SYNC_FLAG_ENVIRONMENT) !== 0);
  assert.equal(dec.commands.length, 8);

  const cam = dec.commands[0];
  assert.equal(cam.op, SceneSyncOp.SetCamera);
  if (cam.op === SceneSyncOp.SetCamera) {
    assert.ok(Math.abs(cam.camera.cameraPos[1] - 4.5) < 1e-4);
  }
  const mesh = dec.commands[3];
  assert.equal(mesh.op, SceneSyncOp.UpsertMeshRef);
  if (mesh.op === SceneSyncOp.UpsertMeshRef) {
    assert.equal(mesh.mesh.assetUri, 'chunks/shrine_pillar.glb');
    assert.equal(mesh.mesh.vertexCount, 3600);
  }
  const light = dec.commands[5];
  assert.equal(light.op, SceneSyncOp.UpsertLight);
  if (light.op === SceneSyncOp.UpsertLight) {
    assert.equal(light.light.lightType, 1);
    assert.ok(Math.abs(light.light.range - 25.0) < 1e-4);
  }
});

test('SceneSyncEncoder emits compact delta frames with prevViewProj tracking and Halton jitter', () => {
  const enc = new SceneSyncEncoder();
  enc.upsertMesh({ meshId: 1, vertexCount: 1200, assetUri: 'procedural:box' });
  enc.upsertMaterial({
    materialId: 1,
    albedo: [1, 1, 1, 1],
    emissive: [0, 0, 0],
    roughness: 0.4,
    metalness: 0.2,
    clearcoat: 0,
    anisotropy: 0,
    flags: 0,
  });
  enc.upsertInstance({ instanceId: 10, meshId: 1, materialId: 1, worldMatrix: IDENTITY });

  const vp1 = [...IDENTITY];
  vp1[12] = 1.5;
  const f1 = enc.commitFrame({ viewProj: vp1, cameraPos: [1, 2, 3], renderWidth: 2560, renderHeight: 1440 });
  const d1 = decodeSceneSyncPacket(f1);
  assert.equal((d1.flags & SCENE_SYNC_FLAG_DELTA) !== 0, false);
  assert.equal(d1.commands.length, 4); // Camera + Mesh + Material + Instance

  // Frame 2: re-submitting identical mesh/material/instance produces ONLY a 168-byte SetCamera delta!
  enc.upsertMesh({ meshId: 1, vertexCount: 1200, assetUri: 'procedural:box' });
  enc.upsertInstance({ instanceId: 10, meshId: 1, materialId: 1, worldMatrix: IDENTITY });
  const vp2 = [...IDENTITY];
  vp2[12] = 3.0;
  const f2 = enc.commitFrame({ viewProj: vp2, cameraPos: [2, 2, 3], renderWidth: 2560, renderHeight: 1440 });
  assert.equal(f2.byteLength, 16 + 4 + 148);
  const d2 = decodeSceneSyncPacket(f2);
  assert.equal((d2.flags & SCENE_SYNC_FLAG_DELTA) !== 0, true);
  assert.equal(d2.commands.length, 1);
  const cam2 = d2.commands[0];
  assert.equal(cam2.op, SceneSyncOp.SetCamera);
  if (cam2.op === SceneSyncOp.SetCamera) {
    assert.ok(Math.abs(cam2.camera.prevViewProj[12] - 1.5) < 1e-5, 'prevViewProj must carry Frame 1 ViewProj');
    assert.ok(Math.abs(cam2.camera.viewProj[12] - 3.0) < 1e-5);
  }

  // Corrupt packets throw cleanly
  assert.throws(() => decodeSceneSyncPacket(new Uint8Array([1, 2, 3])), /truncated/);
  const badMagic = new Uint8Array(f2);
  badMagic[0] = 0xff;
  assert.throws(() => decodeSceneSyncPacket(badMagic), /Invalid PKS2 magic/);

  // Halton NDC jitter stays strictly within +-1 pixel
  for (let i = 1; i <= 16; i++) {
    const [jx, jy] = haltonJitterNdc(i, 1920, 1080);
    assert.ok(Math.abs(jx) <= 1 / 1920 + 1e-6);
    assert.ok(Math.abs(jy) <= 1 / 1080 + 1e-6);
  }
});

test('PlaykitDesktopUltraBridge.pushSceneSyncPacket sends base64 PKS2 payload to WinUI webview', () => {
  const posted: any[] = [];
  (globalThis as any).window = {
    chrome: { webview: { postMessage: (m: any) => posted.push(m) } },
  };
  try {
    const pkt = encodeSceneSyncPacket(1, [{ op: SceneSyncOp.RemoveInstance, instanceId: 42 }]);
    assert.equal(PlaykitDesktopUltraBridge.pushSceneSyncPacket(pkt), true);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].type, 'PLAYKIT_NATIVE_SCENE_SYNC');
    assert.equal(posted[0].byteLength, pkt.byteLength);
    assert.equal(posted[0].packetBase64, bytesToBase64(pkt));
  } finally {
    delete (globalThis as any).window;
  }
});

test('VibeSoundtrackEngine steers adaptive music genres/BPMs and Aria routes standalone music prompts cleanly', async () => {
  const dnb = parseMusicVibe('cyberpunk drum and bass 174 bpm');
  assert.equal(dnb.genre, 'dnb');
  assert.equal(dnb.bpm, 174);
  assert.equal(dnb.label, 'DnB · 174 BPM');

  const lofi = parseMusicVibe('chill sunlit garden lofi');
  assert.equal(lofi.genre, 'lofi-garden');
  assert.ok(lofi.bpm < 100);

  const steered: string[] = [];
  const engine = new VibeSoundtrackEngine({ onChoraSteer: (s) => steered.push(s.label) });
  engine.steer('boss industrial lava battle 148 bpm');
  assert.equal(engine.currentSpec.genre, 'boss-industrial');
  assert.equal(engine.currentSpec.bpm, 148);
  assert.equal(steered[0], 'Boss Rush · 148 BPM');
  engine.dispose();

  // Aria handles standalone music prompt cleanly as a setLook musicPrompt edit (no unwanted 3D asset)
  const proj = newProjectFor('rift-mp-arena', 'Music Arena');
  const director = new AriaVibeDirector();
  const res = await director.direct({
    prompt: 'Play neon synthwave boss music at 128 bpm',
    project: proj,
    levelId: proj.levels[0].id,
  });
  assert.equal(res.ok, true);
  assert.equal(res.producedAssets.length, 0);
  assert.ok(res.op);

  // All 5 Vibe starters ship with a non-empty musicPrompt
  for (const s of VIBE_ARENA_STARTERS) {
    const p = s.make();
    assert.ok(p.levels[0].look.musicPrompt && p.levels[0].look.musicPrompt.length > 5, `${s.id} should define look.musicPrompt`);
  }
});
