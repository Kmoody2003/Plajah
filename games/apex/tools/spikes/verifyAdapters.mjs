// games/apex/tools/spikes/verifyAdapters.mjs
//
// Isolated live Chrome SwiftShader WebGPU verification spike for:
//   1. VirtualAtlasGpuAdapter (playkit/world/strata/atlasTextureAdapter.ts)
//      - proves slot-0 coarse fallback, live sub-rect RGBA8 uploads, RGBA8 page table textureLoad,
//        gutter clamping, and fence-retired eviction on screen.
//   2. createImpostorRingNodeMaterial (games/apex/src/foliage/impostorRing.ts)
//      - proves real WebGPURenderer rendering with Neon's baked 8x8 hemi-octahedral atlases,
//        yaw-rotated normals, wetness darkening, and complementary IGN fade across uNearR.
//
// Run: node games/apex/tools/spikes/verifyAdapters.mjs
// Captures written to D:/plajah-tmp/spikes/{virtual_atlas_webgpu,impostor_ring_webgpu}.png

import { build } from 'esbuild';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = 'D:/plajah-tmp/spikes';
fs.mkdirSync(outDir, { recursive: true });

const lockScript = 'D:/plajah-tmp/browserlock/lock.mjs';
const lockName = 'antigravity-adapter-spikes';

const entry = `
import * as THREE from 'three';
import * as T from 'three/webgpu';
import { uv, uniform } from 'three/tsl';
import { buildSyntheticAtlasManifest } from './playkit/world/strata/atlasPageCache';
import { VirtualAtlasGpuAdapter } from './playkit/world/strata/atlasTextureAdapter';
import { createImpostorRingNodeMaterial } from './games/apex/src/foliage/impostorRing';
import manifest from './games/apex/src/foliage/generated/foliage-manifest.json';

function makeCheckerTile(padded, r0, g0, b0, r1, g1, b1) {
  const buf = new Uint8Array(padded * padded * 4);
  for (let y = 0; y < padded; y++) {
    for (let x = 0; x < padded; x++) {
      const i = (y * padded + x) * 4;
      const edge = x === 0 || y === 0 || x === padded - 1 || y === padded - 1;
      const c = ((Math.floor(x / 4) + Math.floor(y / 4)) & 1) === 0;
      buf[i + 0] = edge ? 255 : (c ? r0 : r1);
      buf[i + 1] = edge ? 0   : (c ? g0 : g1);
      buf[i + 2] = edge ? 255 : (c ? b0 : b1);
      buf[i + 3] = 255;
    }
  }
  return buf;
}

window.runSpikes = async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  document.body.append(canvas);
  const renderer = new T.WebGPURenderer({ canvas, antialias: true });
  renderer.setSize(960, 540);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  await renderer.init();
  const isWebGPU = Boolean(renderer.backend?.isWebGPUBackend);

  // ── Spike 1: VirtualAtlasGpuAdapter ──
  const m = buildSyntheticAtlasManifest(2, 2, 2, 16, 2); // 4 physical slots, padded 20x20, atlas 40x40
  const fallback = makeCheckerTile(20, 120, 120, 128, 76, 76, 84);
  const adapter = new VirtualAtlasGpuAdapter(m, fallback, { colorSpace: THREE.SRGBColorSpace });
  adapter.advanceFrame(0);
  // Intentionally leave (0,0) unloaded (must show grey fallback slot 0) and stream 3 colored tiles.
  const t10 = makeCheckerTile(20, 235, 92, 66, 165, 50, 38);   // coral-red
  const t01 = makeCheckerTile(20, 62, 198, 120, 36, 130, 82);  // emerald
  const t11 = makeCheckerTile(20, 68, 148, 240, 38, 92, 168);  // cobalt
  const r1 = await adapter.requestPage('0:1:0', new Set(['0:1:0']), async () => t10);
  const r2 = await adapter.requestPage('0:0:1', new Set(['0:0:1']), async () => t01);
  const r3 = await adapter.requestPage('0:1:1', new Set(['0:1:1']), async () => t11);
  adapter.syncPageTable();

  const atlasScene = new T.Scene();
  atlasScene.background = new THREE.Color(0x161c24);
  const atlasCam = new THREE.OrthographicCamera(-1.2, 1.2, 0.675, -0.675, 0.1, 10);
  atlasCam.position.z = 2;
  const atlasMat = new T.MeshBasicNodeMaterial();
  atlasMat.colorNode = adapter.sampleNode(uv());
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), atlasMat);
  atlasScene.add(quad);
  await renderer.renderAsync(atlasScene, atlasCam);
  const atlasDataUrl = canvas.toDataURL('image/png');

  // Evict (0:1:0) safely after fence retires; verify (0:0:0) takes its slot cleanly.
  adapter.advanceFrame(0);
  const blocked = await adapter.requestPage('0:0:0', new Set(['0:0:1', '0:1:1']), async () => makeCheckerTile(20, 245, 204, 70, 175, 140, 32));
  adapter.advanceFrame(2);
  const evicted = await adapter.requestPage('0:0:0', new Set(['0:0:1', '0:1:1']), async () => makeCheckerTile(20, 245, 204, 70, 175, 140, 32));
  const evictedFallback = adapter.runtime.lookup('0:1:0').isFallback;
  const newResident = adapter.runtime.lookup('0:0:0').slot;
  adapter.syncPageTable();
  await renderer.renderAsync(atlasScene, atlasCam);
  const atlasEvictUrl = canvas.toDataURL('image/png');

  // ── Spike 2: createImpostorRingNodeMaterial ──
  const loadTex = (url, srgb) => new Promise((res, rej) => {
    new THREE.TextureLoader().load(url, (tx) => {
      tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      res(tx);
    }, undefined, rej);
  });
  const conV = manifest.variants.find((v) => v.species === 'conifer' && v.isHero && v.impostor);
  const oakV = manifest.variants.find((v) => v.species === 'deciduous' && v.isHero && v.impostor);
  const [conA, conN, oakA, oakN] = await Promise.all([
    loadTex('/impostors/' + conV.impostor.albedoFile, true),
    loadTex('/impostors/' + conV.impostor.normalFile, false),
    loadTex('/impostors/' + oakV.impostor.albedoFile, true),
    loadTex('/impostors/' + oakV.impostor.normalFile, false),
  ]);

  const uNearR = uniform(40);
  const uWet = uniform(0.0);
  const uWind = uniform(0.5);
  const uTime = uniform(1.2);
  const mkBatch = (variant, albedo, normal, pts) => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const ps = new Float32Array(pts.length * 4);
    const yt = new Float32Array(pts.length * 2);
    pts.forEach((p, i) => {
      ps[i * 4 + 0] = p.x; ps[i * 4 + 1] = 0; ps[i * 4 + 2] = p.z; ps[i * 4 + 3] = p.s;
      yt[i * 2 + 0] = p.yaw; yt[i * 2 + 1] = p.tint;
    });
    geo.setAttribute('aPosScale', new THREE.InstancedBufferAttribute(ps, 4));
    geo.setAttribute('aYawTint', new THREE.InstancedBufferAttribute(yt, 2));
    const mat = createImpostorRingNodeMaterial(variant, { albedo, normal }, {
      nodes: { uNearR, uWet, uWind, uTime }, fadeInnerM: 12, fadeOuterM: 14, enableFadeRing: true,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, pts.length);
    mesh.frustumCulled = false;
    const id = new THREE.Matrix4();
    for (let i = 0; i < pts.length; i++) mesh.setMatrixAt(i, id);
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  };

  const impScene = new T.Scene();
  impScene.background = new THREE.Color(0x9fb8d4);
  impScene.fog = new THREE.FogExp2(0x9fb8d4, 0.0045);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.8);
  sun.position.set(40, 55, 25);
  impScene.add(sun, new THREE.HemisphereLight(0xcde2ff, 0x566146, 1.35));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new T.MeshStandardNodeMaterial({ color: 0x4b5c3e, roughness: 0.92 }));
  ground.rotation.x = -Math.PI / 2;
  impScene.add(ground);

  const conBatch = mkBatch(conV, conA, conN, [
    { x: -16, z: -36, s: 1.0, yaw: 0.0, tint: 0.95 },   // inside IGN fade ring
    { x: -24, z: -58, s: 1.05, yaw: 1.2, tint: 1.02 },  // fully opaque outer ring
    { x: 0,   z: -74, s: 1.1, yaw: 2.3, tint: 0.90 },
    { x: 22,  z: -62, s: 0.95, yaw: -0.9, tint: 1.04 },
    { x: 34,  z: -88, s: 1.15, yaw: 0.7, tint: 0.94 },
    { x: -38, z: -86, s: 1.08, yaw: 1.9, tint: 0.98 },
  ]);
  const oakBatch = mkBatch(oakV, oakA, oakN, [
    { x: 14,  z: -38, s: 0.95, yaw: 0.4, tint: 0.98 },  // inside IGN fade ring
    { x: -8,  z: -64, s: 1.0, yaw: 1.7, tint: 1.04 },   // fully opaque outer ring
    { x: 18,  z: -82, s: 1.08, yaw: 2.8, tint: 0.92 },
    { x: -18, z: -90, s: 1.02, yaw: -1.3, tint: 1.00 },
  ]);
  impScene.add(conBatch, oakBatch);

  const impCam = new THREE.PerspectiveCamera(46, 960 / 540, 0.5, 400);
  impCam.position.set(0, 12, 16);
  impCam.lookAt(0, 11, -60);
  await renderer.renderAsync(impScene, impCam);
  const impSunUrl = canvas.toDataURL('image/png');

  uWet.value = 0.85;
  impScene.background = new THREE.Color(0x6d7b8c);
  impScene.fog = new THREE.FogExp2(0x6d7b8c, 0.0085);
  sun.intensity = 1.25;
  await renderer.renderAsync(impScene, impCam);
  const impRainUrl = canvas.toDataURL('image/png');

  return {
    isWebGPU,
    atlas: { r1, r2, r3, blocked, evicted, evictedFallback, newResident, stats: adapter.runtime.stats },
    atlasDataUrl,
    atlasEvictUrl,
    impSunUrl,
    impRainUrl,
  };
};
`;

const built = await build({
  stdin: { contents: entry, resolveDir: process.cwd() },
  format: 'esm',
  platform: 'browser',
  bundle: true,
  write: false,
});

const executablePath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

execFileSync(process.execPath, [lockScript, 'acquire', lockName], { stdio: 'inherit' });
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--ignore-gpu-blocklist', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><script type="module" src="/entry.js"></script>' });
    if (url.pathname === '/entry.js') return route.fulfill({ contentType: 'text/javascript', body: built.outputFiles[0].text });
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204, body: '' });
    if (url.pathname.startsWith('/impostors/impostors/')) {
      const fp = path.resolve('games/apex/src/foliage/generated', url.pathname.slice('/impostors/'.length));
      if (fs.existsSync(fp)) return route.fulfill({ path: fp });
    }
    errors.push(`unexpected route: ${url.pathname}`);
    return route.abort();
  });

  await page.goto('http://127.0.0.1/', { waitUntil: 'domcontentloaded' });
  const res = await page.evaluate(() => window.runSpikes());
  const writePng = (name, dataUrl) => {
    fs.writeFileSync(path.join(outDir, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  };
  writePng('virtual_atlas_webgpu.png', res.atlasDataUrl);
  writePng('virtual_atlas_evicted_webgpu.png', res.atlasEvictUrl);
  writePng('impostor_ring_sun_webgpu.png', res.impSunUrl);
  writePng('impostor_ring_rain_webgpu.png', res.impRainUrl);
  console.log(JSON.stringify({ isWebGPU: res.isWebGPU, atlas: res.atlas, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser?.close();
  try { execFileSync(process.execPath, [lockScript, 'release', lockName], { stdio: 'inherit' }); } catch {}
}
