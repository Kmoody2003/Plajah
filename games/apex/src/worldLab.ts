// games/apex/src/worldLab.ts  (world-lab.html)
//
// The same Ironport buildings drawn by three.js and by the Plajah world renderer (playkit/world/pjworld), in one scene, to decide whether ours earns
// a place in the game. Nothing here is loaded by Apex. Keys: 1..5 pick the renderer, N night.
//   ?towers=190   nearest towers to the densest corner (650 = all of downtown)
//   ?px=2         render scale, to make the GPU the limit
//   ?ownkeys      give every three.js material its own shader key instead of the shared one the game uses
//   ?mode=plajah  none | game (batched the way Apex does it) | bundles (game + render bundles) | cells (150 m cells, culled) | plajah
import * as THREE from 'three/webgpu';
import { mrt, output, directionToColor, normalView, vec2, metalness, roughness, velocity } from 'three/tsl';
import { createPhotorealWebGPUArchMaterial, getArchWallTint, getPhotorealTexSpec, getWallSet, WALL_SETS, updatePhotorealWebGPUAtmosphere } from '../../../playkit/parts/photorealArchMaterials';
import type { PartMaterial } from '../../../playkit/parts/materials';
import { installRenderBundles } from '../../../playkit/render/renderBundles';
import { buildPJWorld, encodePJWorld, pjWorldReady, type PJMaterial, type PJWorldPart } from '../../../playkit/world/pjworld/format';
import { visibleClusters } from '../../../playkit/world/pjworld/cull';
import { PJWorldRenderer, type PJTextureSet } from '../../../playkit/world/pjworld/renderer';
import { gpuDevice, hostPJWorld, PJLeanShading } from '../../../playkit/world/pjworld/threeHost';
import { archCastsShadow as casts, loadArchTextureSet, releaseArchImages, toPJMaterial } from './pjWorldArch';
import { buildIronportTowerWave, type TowerChunkPayload } from './ironportTowerMeshBuilder';
import type { PersistentTowerEntry } from './ironportTowerRuntime';

export type Mode = 'none' | 'game' | 'bundles' | 'cells' | 'plajah';
const MODES: Mode[] = ['none', 'game', 'bundles', 'cells', 'plajah'];
const q = new URLSearchParams(location.search), TEX = '/games/apex/tex/bld/', TEX_SIZE = 1024, ANISO = 4;
const hud = document.getElementById('hud')!;

const frontRow = (e: PersistentTowerEntry): boolean => { const c = e.collection === 'catholic_cathedrals' || e.style.startsWith('cathedral_'); return (c && e.circuitDist < 220) || e.circuitDist < 75; };

async function main(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, trackTimestamp: q.has('gpu'), powerPreference: 'high-performance' });
  await renderer.init(); const device = gpuDevice(renderer), gpuErrors: string[] = [];
  device.addEventListener('uncapturederror', (e) => { gpuErrors.push((e as GPUUncapturedErrorEvent).error.message); hud.textContent = gpuErrors[0]; });
  renderer.setPixelRatio(Number(q.get('px') ?? 1)); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; document.body.appendChild(renderer.domElement);
  installRenderBundles(renderer);

  const plan = await (await fetch('/games/apex/region/ironport_architecture_plan.json')).json() as { towers: PersistentTowerEntry[] };
  const mid = plan.towers.find((t) => t.id === 'IPT-018')!, far = (t: PersistentTowerEntry): number => Math.hypot(t.x - mid.x, t.z - mid.z);
  const towers = [...plan.towers].sort((a, b) => far(a) - far(b)).slice(0, Number(q.get('towers') ?? 190));
  const wave = (entries: PersistentTowerEntry[], cellSize: number) => buildIronportTowerWave({ entries, groundYs: entries.map(() => 0), partTier: 'high', lodProfile: 'high', cellSize, suffix: 'lab' });

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb8d4);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a4a38, 1.25), sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0012; sun.shadow.normalBias = 1.1;
  Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 10, far: 1600 }); scene.add(hemi, sun, sun.target);
  if (q.has('env')) {   // an environment map as in the game (scene.environment is a PMREM there): a sky, a warm horizon, a dark street and a few bright panels
    const es = new THREE.Scene(), box = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, k = 1): void => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.BackSide })); m.position.set(x, y, z); es.add(m); };
    es.background = new THREE.Color(0x6f9fd8); box(0x3a3d42, 0, -30, 0, 400, 20, 400); box(0xffe2b0, 60, 30, -40, 20, 40, 20, 6); box(0x2f6fff, -70, 10, 50, 30, 60, 10, 2); box(0xd9d2c4, 0, 5, 90, 200, 50, 4);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0.02).texture; scene.environmentIntensity = Number(q.get('env') || 0.9);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x55585c, roughness: 0.9 }));
  ground.position.set(mid.x, -0.05, mid.z); ground.receiveShadow = true; scene.add(ground);
  // three.js objects moving between the buildings: they must sort, and swap shadows, correctly with both renderers
  const movers = Array.from({ length: 12 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(4.4, 6, 9), new THREE.MeshStandardNodeMaterial({ color: [0xff5a36, 0xffc83d, 0x36c5ff][i % 3], roughness: 0.4 })); m.castShadow = m.receiveShadow = true; scene.add(m); return m; });

  // --- three.js versions
  const pm = new Map<string, PartMaterial>(), mats = new Map<string, THREE.Material>();
  const material = (id: string): THREE.Material => { let m = mats.get(id); if (!m) { mats.set(id, m = createPhotorealWebGPUArchMaterial(id, pm.get(id), { texBase: TEX, maxTexSize: TEX_SIZE, anisotropy: ANISO })); if (q.has('ownkeys')) m.customProgramCacheKey = () => `lab-${id}`; } return m; };
  const meshOf = (c: TowerChunkPayload, shadow: boolean): THREE.Mesh => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(c.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3)); g.setAttribute('uv', new THREE.BufferAttribute(c.uvs, 2)); g.setIndex(new THREE.BufferAttribute(c.indices, 1));
    const m = new THREE.Mesh(g, material(c.matId)); m.castShadow = shadow && casts(c.matId); m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
  };
  const front = towers.filter(frontRow), back = towers.filter((t) => !frontRow(t));
  const build = (cell: number): THREE.Mesh[] => [[front, true], [back, false]].flatMap(([list, shadow]) => {
    if (!(list as PersistentTowerEntry[]).length) return [];
    const w = wave(list as PersistentTowerEntry[], cell); for (const m of w.materials) if (!pm.has(m.id)) pm.set(m.id, m);
    return w.chunks.map((c) => meshOf(c, shadow as boolean));
  });
  const groups = new Map<Mode, THREE.Object3D>(), gameMeshes = build(50000);
  const want = (q.get('modes')?.split(',') ?? MODES) as Mode[];
  const game = new THREE.Group(); game.add(...gameMeshes); groups.set('game', game);
  if (want.includes('bundles')) { const b = new THREE.BundleGroup(); b.add(...gameMeshes.map((m) => { const c = m.clone(); c.matrixAutoUpdate = false; c.frustumCulled = false; return c; })); groups.set('bundles', b); }
  if (want.includes('cells')) { const g = new THREE.Group(); g.add(...build(150)); groups.set('cells', g); }

  // --- the Plajah version: one object per tower
  await pjWorldReady; const t0 = performance.now(), parts: PJWorldPart[] = [];
  for (const t of towers) for (const c of wave([t], 50000).chunks) parts.push({ object: t.id, level: 0, material: c.matId, castShadow: frontRow(t) && casts(c.matId), positions: c.positions, normals: c.normals, indices: c.indices });
  const used = [...new Set(parts.map((p) => p.material))], world = buildPJWorld('ironport-block', parts, used.map((id) => toPJMaterial(id, pm.get(id)))), buildMs = Math.round(performance.now() - t0);
  const sets = new Map(await Promise.all([...new Set(world.materials.map((m) => m.textureSet))].map(async (s) => [s, await loadArchTextureSet(s, TEX_SIZE)] as const)));
  const ours = new PJWorldRenderer(device, world, sets, { textureSize: TEX_SIZE, anisotropy: ANISO }), host = hostPJWorld(renderer, ours, { sun, hemi });
  if (q.has('lean')) { const f = new PJLeanShading(device); f.join(host); (window as unknown as { pjLean?: PJLeanShading }).pjLean = f; }   // ?lean: as the game does it
  releaseArchImages();
  groups.set('plajah', host.object);
  for (const g of groups.values()) { g.visible = false; scene.add(g); }

  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 5000); let mode: Mode = 'none', night = 0;
  /** a street-level loop through the block; k = 0..1 */
  const place = (k: number): void => {
    const a = k * Math.PI * 2, at = (s: number, y: number): THREE.Vector3 => new THREE.Vector3(mid.x + Math.cos(s) * 170, y, mid.z + Math.sin(s) * 170);
    camera.position.copy(at(a, 22 + 14 * Math.sin(a * 3))); camera.lookAt(at(a + 0.9, 30)); camera.updateMatrixWorld();
    sun.target.position.set(camera.position.x, 0, camera.position.z); sun.position.copy(sun.target.position).add(new THREE.Vector3(-0.62, 0.72, 0.58).normalize().multiplyScalar(800));
    movers.forEach((m, i) => { const s = a + 0.12 + i * 0.09; m.position.copy(at(s, 3)); m.position.x += Math.sin(i * 2.1) * 14; m.rotation.y = -s; });
  };
  const setMode = (m: Mode): void => { mode = m; for (const [k, g] of groups) g.visible = k === m; };
  const setNight = (n: number): void => { night = n; hemi.intensity = 1.25 - 1.05 * n; sun.intensity = 2.4 - 2.2 * n; (scene.background as THREE.Color).set(n > 0.5 ? 0x0b1220 : 0x9fb8d4); updatePhotorealWebGPUAtmosphere(n, undefined, { sunDir: new THREE.Vector3(-0.62, 0.72, 0.58) }); host.atmosphere.night = n; };
  setNight(0); place(0.1);

  const lab = {
    ready: true, modes: [...groups.keys()], errors: gpuErrors, place, setMode, setNight, render: () => renderer.render(scene, camera),
    info: { towers: towers.length, triangles: world.triangleCount, clusters: world.clusterCount, vertices: world.vertexCount, sourceVertices: gameMeshes.reduce((s, m) => s + m.geometry.attributes.position.count, 0), materials: world.materials.length, fileMB: +(encodePJWorld(world).byteLength / 1e6).toFixed(1), buildMs, gpuBytes: ours.gpuBytes },
    /** finish texture loads and pipelines for a mode */
    async warm(m: Mode) { setMode(m); for (let i = 0; i < 6; i++) { place(i / 6); renderer.render(scene, camera); await device.queue.onSubmittedWorkDone(); } },
    /**
     * Every mode draws the same camera position before the camera moves on, in rotating order, so other load on the machine hits them all alike.
     * cpu = ms inside render(); whole = ms until the GPU is done; gpu = ms of the render passes (needs ?gpu, which slows the CPU side: read cpu without it).
     * `added` is what the buildings cost: the median over frames of (mode - no buildings).
     */
    async compare(modes: Mode[], frames = 60) {
      for (const m of modes) await lab.warm(m);
      const stamps = q.has('gpu'), rows = new Map(modes.map((m) => [m, { cpu: [] as number[], whole: [] as number[], gpu: [] as number[], draws: 0 }]));
      for (let i = 0; i < frames; i++) for (let k = 0; k < modes.length; k++) {
        const m = modes[(k + i) % modes.length], r = rows.get(m)!; setMode(m); place(i / frames);
        renderer.render(scene, camera); await device.queue.onSubmittedWorkDone(); if (stamps) await renderer.resolveTimestampsAsync('render');   // first frame after a switch is not measured
        host.stats.draws = 0; const s = performance.now(); renderer.render(scene, camera); r.cpu.push(performance.now() - s);
        r.draws += (renderer.info.render as unknown as { drawCalls: number }).drawCalls + host.stats.draws; await device.queue.onSubmittedWorkDone(); r.whole.push(performance.now() - s);
        if (stamps) { await renderer.resolveTimestampsAsync('render'); r.gpu.push(renderer.info.render.timestamp); }
      }
      const med = (l: number[]): number => (l.length ? +[...l].sort((x, y) => x - y)[l.length >> 1].toFixed(3) : 0), base = rows.get(modes[0])!;
      return modes.map((m) => { const r = rows.get(m)!, add = (k: 'cpu' | 'whole' | 'gpu'): number => med(r[k].map((v, i) => v - base[k][i])); return { mode: m, draws: Math.round(r.draws / frames), cpu: med(r.cpu), gpu: med(r.gpu), added: { cpu: add('cpu'), whole: add('whole'), gpu: add('gpu') } }; });
    },
    /**
     * The extra pictures the game's frame asks of every surface (playkit/render/unifiedPost.ts): view normal for ambient shading and reflections,
     * metalness + roughness for reflections, screen motion for anti-aliasing. Both renderers draw two frames a small camera step apart into the same
     * four targets; per layer, the mean and the 99th percentile of the difference over the pixels the buildings cover.
     */
    async layers(k: number, step = 0.002, plain = false) {
      const w = 640, h = 360, names = ['output', 'normal', 'metalrough', 'velocity'], rt = new THREE.RenderTarget(w, h, { count: plain ? 1 : 4, type: THREE.HalfFloatType });
      rt.textures.forEach((t, i) => { t.name = names[i]; });
      const spec = mrt({ output, normal: directionToColor(normalView), metalrough: vec2(metalness, roughness), velocity });
      const shot = async (m: Mode): Promise<Float32Array[]> => {
        setMode(m); if (!plain) renderer.setMRT(spec); renderer.setRenderTarget(rt);
        for (const at of [k - step, k - step, k]) { place(at); renderer.render(scene, camera); await device.queue.onSubmittedWorkDone(); }
        const out: Float32Array[] = [];
        for (let i = 0; i < (plain ? 1 : 4); i++) { const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h, i) as Uint16Array | Float32Array; out.push(px instanceof Float32Array ? px : Float32Array.from(px, (v) => THREE.DataUtils.fromHalfFloat(v))); }
        renderer.setRenderTarget(null); renderer.setMRT(null); return out;
      };
      const none = await shot('none'), a = await shot('game'), b = await shot('plajah'), res: Record<string, unknown> = {};
      // a building pixel: the colour differs from the empty scene in both
      const on: number[] = []; for (let p = 0; p < w * h; p++) { const d = (x: Float32Array[]): number => Math.abs(x[0][p * 4] - none[0][p * 4]) + Math.abs(x[0][p * 4 + 1] - none[0][p * 4 + 1]) + Math.abs(x[0][p * 4 + 2] - none[0][p * 4 + 2]); if (d(a) > 1e-3 && d(b) > 1e-3) on.push(p); }
      names.slice(0, plain ? 1 : 4).forEach((name, i) => {
        const ch = name === 'metalrough' || name === 'velocity' ? 2 : 3, diffs: number[] = []; let sum = 0, mag = 0;
        for (const p of on) { let d = 0; for (let c = 0; c < ch; c++) { d = Math.max(d, Math.abs(a[i][p * 4 + c] - b[i][p * 4 + c])); mag += Math.abs(a[i][p * 4 + c]) / ch; } diffs.push(d); sum += d; }
        diffs.sort((x, y) => x - y);
        res[name] = { mean: +(sum / on.length).toPrecision(3), p99: +diffs[Math.floor(diffs.length * 0.99)].toPrecision(3), typicalValue: +(mag / on.length).toPrecision(3) };
      });
      // colour: the two means, and how the per-pixel ratio spreads (a constant ratio is a scale such as exposure; a spread is a shading difference)
      { const ma = [0, 0, 0], mb = [0, 0, 0], ratios: number[] = []; for (const p of on) { for (let c = 0; c < 3; c++) { ma[c] += a[0][p * 4 + c]; mb[c] += b[0][p * 4 + c]; } const la = a[0][p * 4 + 1], lb = b[0][p * 4 + 1]; if (la > 0.01 && lb > 0.01) ratios.push(la / lb); }
        ratios.sort((x, y) => x - y); const q = (t: number): number => +ratios[Math.floor(ratios.length * t)].toFixed(3);
        res.colour = { three: ma.map((v) => +(v / on.length).toFixed(4)), plajah: mb.map((v) => +(v / on.length).toFixed(4)), greenRatio: [q(0.05), q(0.25), q(0.5), q(0.75), q(0.95)] }; }
      rt.dispose(); return { pixels: on.length, of: w * h, ...res };
    },
    /** does the GPU's visible list equal cull.ts, cluster for cluster and in order? */
    async verifyCull(k: number) {
      setMode('plajah'); place(k); renderer.render(scene, camera); const out: Record<string, unknown> = {};
      for (const [name, cam] of [['view', camera], ['shadow', sun.shadow.camera]] as const) {
        const e = cam.matrixWorld.elements, p = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), shadow = name === 'shadow';
        const cpu = visibleClusters(world, { viewProj: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements, camera: [p.x, p.y, p.z], direction: shadow ? [-e[8], -e[9], -e[10]] : undefined, shadow, pixelScale: 1, maxErrorPx: 1 });
        const g = await ours.readVisible(cam), gs = new Set(g), cs = new Set(cpu); out[name] = { cpu: cpu.length, gpu: g.length, differ: cpu.filter((c) => !gs.has(c)).length + g.filter((c) => !cs.has(c)).length, ordered: g.every((c, i) => !i || c > g[i - 1]) };
      }
      return out;
    },
  };
  (window as unknown as { lab: typeof lab }).lab = lab;
  if (q.has('manual')) { hud.style.display = 'none'; return; }
  setMode((q.get('mode') as Mode) ?? 'plajah');
  addEventListener('keydown', (e) => { const n = Number(e.key); if (n >= 1 && n <= 5 && groups.has(MODES[n - 1])) setMode(MODES[n - 1]); if (n === 1) setMode('none'); if (e.key === 'n') setNight(night ? 0 : 1); });
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  let cpu = 0, last = performance.now(), dt = 16, shown = 0;
  renderer.setAnimationLoop((t) => {
    place((t / 60000) % 1); host.stats.draws = 0; const s = performance.now(); renderer.render(scene, camera); cpu += (performance.now() - s - cpu) * 0.05; dt += (s - last - dt) * 0.05; last = s;
    if (t - shown > 250) { shown = t; hud.textContent = `${mode === 'plajah' ? 'Plajah world renderer' : mode === 'none' ? 'no buildings' : 'three.js, ' + mode}\nrender() ${cpu.toFixed(2)} ms   frame ${dt.toFixed(1)} ms\n${towers.length} towers, ${world.triangleCount.toLocaleString()} triangles\n1 none  2 game  3 bundles  4 cells  5 Plajah  N night`; }
  });
}
main().catch((e) => { hud.textContent = String(e); (window as unknown as { labError: string }).labError = String(e?.stack ?? e); });
