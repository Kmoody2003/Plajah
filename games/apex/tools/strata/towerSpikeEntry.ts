// games/apex/tools/strata/towerSpikeEntry.ts
//
// Browser-side Strata tower submission & live traversal spike.
// Proves:
//   - Offline tower clusters unpack directly from `[byteOffset, byteOffset + byteLength)`.
//   - Persistent coarse root geometry stays resident for cold start & device-loss fallback.
//   - Live projected-error cuts switch visibly across far / mid / near / heatmap views.
//   - Probes WebGPU (`navigator.gpu?.requestAdapter()`) and executes the real WGSL compute
//     traversal shader when supported — reporting `measuredOnGpu: true | false` honestly.

import * as THREE from 'three';
import {
  StrataResidencyCache,
  buildStaticTowerFixture,
  buildStrataAsset,
  makeTestView,
  packStrataGpuBuffers,
  readClusterGeometry,
  runWebGpuStrataTraversal,
  selectStrataCut,
  verifyCutCompleteness,
} from '../../../../playkit/world/strata';

const LEVEL_COLORS = [
  0x22c55e, // L0 leaf (emerald)
  0x38bdf8, // L1 (sky)
  0xf59e0b, // L2 (amber)
  0xef4444, // L3 (red)
  0xa855f7, // L4+ root (violet)
];

function clusterToMesh(
  asset: ReturnType<typeof buildStrataAsset>,
  id: number,
  heatmap: boolean,
): THREE.Mesh {
  const c = asset.clusters[id];
  const decoded = readClusterGeometry(asset, id);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(decoded.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(decoded.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(decoded.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(decoded.indices, 1));
  const matDef = asset.materials[c.materialId];
  const col = heatmap
    ? new THREE.Color(LEVEL_COLORS[Math.min(LEVEL_COLORS.length - 1, c.level)])
    : new THREE.Color().setRGB(matDef.baseColor[0], matDef.baseColor[1], matDef.baseColor[2]);
  const mat = new THREE.MeshStandardMaterial({
    color: col,
    roughness: heatmap ? 0.55 : matDef.roughness,
    metalness: heatmap ? 0.05 : matDef.metalness,
    wireframe: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

(async () => {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') ?? 'mid';
  const W = Number(params.get('w') ?? '1280');
  const H = Number(params.get('h') ?? '720');
  const heatmap = mode === 'heatmap';

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  document.body.style.margin = '0';
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fb8cf);
  scene.fog = new THREE.FogExp2(0x9fb8cf, 0.0018);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400),
    new THREE.MeshStandardMaterial({ color: 0x454a4f, roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const hemi = new THREE.HemisphereLight(0xdceaff, 0x3b3d3a, 1.35);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(85, 110, 95);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 120, bottom: -20, near: 10, far: 320 });
  scene.add(hemi, sun);

  const parts = buildStaticTowerFixture(18);
  const asset = buildStrataAsset(parts, { name: 'apex-strata-tower-18f', maxTrisPerCluster: 128, branchFactor: 4 });
  const cache = new StrataResidencyCache(asset, asset.totalBytes * 2);
  for (const c of asset.clusters) cache.markReady(c.id);

  // Persistent coarse root group stays uploaded independently for cold start / device loss fallback.
  const rootFallbackGroup = new THREE.Group();
  for (const rid of asset.rootIds) rootFallbackGroup.add(clusterToMesh(asset, rid, heatmap));

  const cam = new THREE.PerspectiveCamera(50, W / H, 0.5, 1600);
  if (mode === 'far') {
    cam.position.set(160, 75, 290);
    cam.lookAt(0, 42, 0);
  } else if (mode === 'near') {
    cam.position.set(28, 36, 48);
    cam.lookAt(0, 38, 0);
  } else if (mode === 'seam') {
    cam.position.set(20, 12, 24);
    cam.lookAt(0, 14, 0);
  } else if (mode === 'deviceloss') {
    cache.handleDeviceLoss();
    cam.position.set(42, 42, 82);
    cam.lookAt(0, 40, 0);
  } else {
    // mid / heatmap
    cam.position.set(55, 52, 112);
    cam.lookAt(0, 40, 0);
  }

  const thresholdPx = mode === 'far' ? 18.0 : mode === 'near' || mode === 'seam' ? 1.2 : 2.8;
  const view = makeTestView([cam.position.x, cam.position.y, cam.position.z], thresholdPx, H, 50, 1.15);
  const cut = selectStrataCut(asset, cache, view);
  const completeness = verifyCutCompleteness(asset, cut.selectedIds);

  if (cut.usedDeviceLossFallback) {
    scene.add(rootFallbackGroup);
  } else {
    const activeGroup = new THREE.Group();
    for (const id of cut.selectedIds) activeGroup.add(clusterToMesh(asset, id, heatmap));
    scene.add(activeGroup);
  }

  renderer.render(scene, cam);

  // Live WebGPU compute probe (runs only if browser exposes a live GPUAdapter).
  let gpuProbe: Record<string, unknown> = { available: false, measuredOnGpu: false, reason: 'navigator.gpu missing' };
  const navGpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (navGpu && mode === 'mid') {
    try {
      const adapter = await navGpu.requestAdapter();
      if (!adapter) {
        gpuProbe = { available: false, measuredOnGpu: false, reason: 'requestAdapter() returned null' };
      } else {
        const device = await adapter.requestDevice();
        const packed = packStrataGpuBuffers(asset);
        const mask = cache.exportResidencyMask();
        const prev = new Uint32Array(asset.clusters.length);
        const gpuCut = await runWebGpuStrataTraversal(device, packed, view, mask, prev);
        const cpuSorted = [...cut.selectedIds].sort((a, b) => a - b);
        const gpuSorted = [...gpuCut.selectedIds].sort((a, b) => a - b);
        const exactMatch = cpuSorted.length === gpuSorted.length && cpuSorted.every((v, i) => v === gpuSorted[i]);
        gpuProbe = {
          available: true,
          measuredOnGpu: true,
          exactMatch,
          dispatchMs: Number(gpuCut.dispatchMs.toFixed(3)),
          gpuClusterCount: gpuSorted.length,
          cpuClusterCount: cpuSorted.length,
        };
        device.destroy();
      }
    } catch (err) {
      gpuProbe = { available: false, measuredOnGpu: false, reason: String(err) };
    }
  }

  const levelsUsed: Record<number, number> = {};
  for (const id of cut.selectedIds) {
    const lv = asset.clusters[id].level;
    levelsUsed[lv] = (levelsUsed[lv] ?? 0) + 1;
  }

  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:10px;top:10px;padding:6px 10px;background:rgba(10,14,18,0.78);color:#eef;font:12px/1.35 ui-monospace,Consolas,monospace;border-radius:4px;border:1px solid rgba(255,255,255,0.2)';
  hud.textContent = `strata mode=${mode} | clusters=${cut.selectedIds.length}/${asset.clusters.length} tris=${cut.totalTriangles} draws=${renderer.info.render.calls} holes=${completeness.holes.length} fallback=${cut.usedDeviceLossFallback} | levels=${JSON.stringify(levelsUsed)}`;
  document.body.appendChild(hud);

  (window as unknown as { __STRATA_READY__: unknown }).__STRATA_READY__ = {
    mode,
    totalClusters: asset.clusters.length,
    selectedClusters: cut.selectedIds.length,
    totalTriangles: cut.totalTriangles,
    renderTriangles: renderer.info.render.triangles,
    calls: renderer.info.render.calls,
    residentBytes: cut.residentBytes,
    totalAssetBytes: asset.totalBytes,
    usedDeviceLossFallback: cut.usedDeviceLossFallback,
    completeness,
    levelsUsed,
    gpuProbe,
  };
})();
