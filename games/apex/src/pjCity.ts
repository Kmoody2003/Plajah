// games/apex/src/pjCity.ts
//
// The city's buildings drawn by the Plajah world renderer (playkit/world/pjworld) instead of as three meshes: ?pjcity=1, a trial (docs/PLAJAH_RENDERER.md).
// CityCellBatches (cityBatch.ts) still merges each square near the player; with a sink set, the merged piece is clustered and added here as a page
// and no three mesh is made. A material this file does not know (the landmark sheets) is refused, and three draws that piece as before.
import { apexNight } from './nightLight';
import * as THREE from 'three/webgpu';
import { curbLook, type CurbLook } from './curbStrips';
import { buildPJWorld, pjWorldReady, type PJMaterial, type PJMeshLook } from '../../../playkit/world/pjworld/format';
import { PJBuildPool } from '../../../playkit/world/pjworld/buildPool';
import { mergePlacements, type PJMergeSpec, type PJPlacement, type PJSourceGeo } from '../../../playkit/world/pjworld/merge';
import { GROUND_PAINT_ORDER } from '../../../playkit/render/groundPaint';
import { grassTex, groundTex } from './tsl/groundSurf';
import { PJWorldRenderer, type PJPage, type PJPicture, type PJTexKind } from '../../../playkit/world/pjworld/renderer';
import { gpuDevice, hostPJWorld, type PJThreeHost } from '../../../playkit/world/pjworld/threeHost';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Slot { kind: PJTexKind; name: string; get: () => THREE.Texture | null | undefined; done: string }
/** what region.ts records on a city material when it makes it */
export interface PJCityLook { material: PJMaterial; slots: Slot[]; /** drawn with the streets, not the buildings */ ground?: boolean }

const lin = (c: THREE.Color): [number, number, number] => [c.r, c.g, c.b];
const nameOf = (t: THREE.Texture | null | undefined): string => (t ? String(t.userData?.srcKey ?? t.uuid) : '');
const base = (id: string, surface: PJMaterial['surface'], tint: [number, number, number], mesh: Partial<PJMeshLook>): PJMaterial => ({
  id, surface, textureSet: '', tile: [1, 1], wall: null, tint, reflectTint: [1, 1, 1], emissive: [0, 0, 0], roughness: 0.8, metalness: 0.04, normalScale: 1, weather: 0, patina: false, roofBallast: false, heritageLight: 0, modernLight: false,
  mesh: { base: '', normal: '', orm: '', height: '', wallA: '', wallN: '', uvScale: [1, 1], uvOffset: [0, 0], worldTile: 0, vertexColors: false, metalTrim: false, lean: false, cityHeight: true, parallax: 0, ...mesh },
});

/** Record how a wall material made by createApexFacadeTslMaterial looks, from the same options. Landmark sheets (isHero) are left to three. */
export function tagCityFacade(mat: THREE.Material, o: { map: THREE.Texture; normalMap?: THREE.Texture | null; ormMap?: THREE.Texture | null; heightMap?: THREE.Texture | null; isHero?: boolean; vertexColors?: boolean; tintHex?: number;
  worldTileM?: number; wall?: { set: { size: number; units: [number, number]; bond: number }; a: THREE.Texture; n: THREE.Texture; tint: THREE.Color } | null; metalTrim?: boolean; leanGi?: boolean }): void {
  if (o.isHero) return;
  const live = { map: o.map as THREE.Texture | null, normal: (o.normalMap ?? null) as THREE.Texture | null }, ud = mat.userData as AnyObj;
  // the streamed pictures replace the placeholders through these two hooks
  const a0 = ud.__setStreamedAlbedo, n0 = ud.__setStreamedNormal;
  ud.__setStreamedAlbedo = (t: THREE.Texture) => { a0?.(t); live.map = t; };
  ud.__setStreamedNormal = (t: THREE.Texture) => { n0?.(t); if (o.normalMap) live.normal = t; };
  const relief = o.heightMap && !o.worldTileM ? o.heightMap : null;
  const m = base(mat.uuid, 'facade', o.tintHex != null ? lin(new THREE.Color(o.tintHex)) : [1, 1, 1], {
    base: nameOf(o.map), normal: nameOf(o.normalMap), orm: nameOf(o.ormMap), height: nameOf(relief), wallA: o.wall ? 'wall:' + nameOf(o.wall.a) : '', wallN: o.wall ? 'wall:' + nameOf(o.wall.n) : '',
    worldTile: o.worldTileM ?? 0, vertexColors: !!o.vertexColors, metalTrim: !!o.metalTrim, lean: !!o.leanGi, parallax: 0.014,
  });
  m.normalScale = o.ormMap ? 1.1 : 1.25;
  if (o.wall) { m.wall = { size: o.wall.set.size, units: o.wall.set.units, bond: o.wall.set.bond }; m.reflectTint = lin(o.wall.tint); }
  const k = m.mesh!, slots: Slot[] = [{ kind: 'base', name: k.base, get: () => live.map, done: '' }];
  if (k.normal) slots.push({ kind: 'normal', name: k.normal, get: () => live.normal, done: '' });
  if (k.orm) slots.push({ kind: 'rough', name: k.orm, get: () => o.ormMap, done: '' });
  if (k.height) slots.push({ kind: 'height', name: k.height, get: () => relief, done: '' });
  if (o.wall) slots.push({ kind: 'wallA', name: k.wallA, get: () => o.wall!.a, done: '' }, { kind: 'wallN', name: k.wallN, get: () => o.wall!.n, done: '' });
  ud.pjLook = { material: m, slots } satisfies PJCityLook;
}

const GLASS_TINT: Record<string, [number, number, number]> = { obsidian: [0.22, 0.29, 0.38], bronze: [0.84, 0.68, 0.54], cerulean: [0.58, 0.78, 0.92], blue: [0.56, 0.70, 0.86] };
/** the same for createApexGlassTslMaterial({ cityHeight: true }) */
export function tagCityGlass(mat: THREE.Material, tint: string, lean: boolean): void {
  (mat.userData as AnyObj).pjLook = { material: base(mat.uuid, 'cityGlass', GLASS_TINT[tint] ?? GLASS_TINT.blue, { lean }), slots: [] } satisfies PJCityLook;
}

/** the same for groundMeshMaterial('city'): the curbs, sidewalks, tactile panels and grass strips along the city's streets */
export function tagCityGround(mat: THREE.Material): void {
  const m = base(mat.uuid, 'ground', [1, 1, 1], { base: 'walk_a', normal: 'walk_n', wallA: 'kerb_a', wallN: 'kerb_n', height: 'grass', cityHeight: false });
  (mat.userData as AnyObj).pjLook = { material: m, ground: true, slots: [
    { kind: 'ground', name: 'walk_a', get: () => groundTex('walk', 'a'), done: '' }, { kind: 'groundN', name: 'walk_n', get: () => groundTex('walk', 'n'), done: '' },
    { kind: 'small', name: 'kerb_a', get: () => groundTex('kerb', 'a'), done: '' }, { kind: 'smallN', name: 'kerb_n', get: () => groundTex('kerb', 'n'), done: '' },
    { kind: 'small', name: 'grass', get: grassTex, done: '' }] } satisfies PJCityLook;
}

// three's compressed-texture format numbers -> WebGPU names (linear, sRGB)
const COMPRESSED: Record<number, [GPUTextureFormat, GPUTextureFormat]> = {
  36492: ['bc7-rgba-unorm', 'bc7-rgba-unorm-srgb'], 33779: ['bc3-rgba-unorm', 'bc3-rgba-unorm-srgb'], 33777: ['bc1-rgba-unorm', 'bc1-rgba-unorm-srgb'], 33776: ['bc1-rgba-unorm', 'bc1-rgba-unorm-srgb'],
  37808: ['astc-4x4-unorm', 'astc-4x4-unorm-srgb'], 37496: ['etc2-rgba8unorm', 'etc2-rgba8unorm-srgb'], 37492: ['etc2-rgb8unorm', 'etc2-rgb8unorm-srgb'],
};

export interface PJCity {
  host: PJThreeHost; renderer: PJWorldRenderer;
  /** CityCellBatches.sink: the returned function takes the piece out again; null = not taken, three draws it */
  take(geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean, maxDist: number): (() => void) | null;
  /** CityCellBatches.sinkRaw: the same before merging. Each list of placed models becomes one piece, merged and clustered in a worker. Null = not
   *  taken (no workers, or a material this file does not know): the caller merges as usual and offers the result to `take`. */
  takeRaw(pieces: { geometry: THREE.BufferGeometry; key: string; matrix: THREE.Matrix4; auxY: number }[][], material: THREE.Material, castShadow: boolean, maxDist: number): (() => void)[] | null;
  /** the streets' own renderer; its host belongs in the streets group, so it shows and hides with it */
  streets: { host: PJThreeHost; renderer: PJWorldRenderer };
  /** a curb mesh (cityCurbs.ts: position, normal, aG, aDir) whose material was tagged with tagCityGround. Its arrays are handed over unless `keepArrays`. */
  takeCurb(mesh: THREE.Mesh): (() => void) | null;
  /** street furniture has two renderers of its own, with small arenas: `props` (plain surfaces and wires) and `paint` (lids flush in the road, drawn
   *  where three draws ground paint). Their hosts belong in the group the furniture was in. */
  props: { host: PJThreeHost; renderer: PJWorldRenderer }; paint: { host: PJThreeHost; renderer: PJWorldRenderer };
  /**
   * Take the plain pieces under `root`: meshes and instanced meshes with a MeshStandardMaterial that has no maps, the same laid as ground paint,
   * and LineSegments with a LineBasicMaterial. Each is built when the player comes within its view distance (userData.maxDist, as the game's
   * culler reads it) and given back when they leave. Returns the objects taken: the caller takes them out of the scene (or hides them).
   */
  takeProps(root: THREE.Object3D): THREE.Object3D[];
  /** every host of the city, in no order (PJLeanShading.join) */
  hosts: PJThreeHost[];
  /** once a frame: distance limits, weather, bounce light, headlights, budgeted GPU page uploads, and pictures that arrived since */
  /** `curbReach`: how far curbs and sidewalks are drawn, 0 = any distance; `uploadBudgetMs`: max ms/frame for GPU page uploads */
  update(camera: THREE.Camera, viewDist: number, shadowDist: number, curbReach?: number, uploadBudgetMs?: number): void;
  /** buildMs / maxBuildMs: clustering done on the game thread (0 while the workers do it); lost: pieces whose build failed after they were taken */
  stats: { taken: number; refused: number; released: number; triangles: number; clusters: number; buildMs: number; maxBuildMs: number; pictures: number; picturesRefused: number; lost: number; curbs: number; props: number; propsHeld: number; workers: PJBuildPool['stats'] | null };
}

export function createPJCity(rendererIn: THREE.WebGPURenderer, lights: { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight },
  ctx: { shared: AnyObj; gi?: AnyObj | null }, opts: { anisotropy: number; workers?: boolean; keepArrays?: boolean; /** detail chosen cluster by cluster on the card (playkit/world/pjworld/strata.ts); needs the workers */ strata?: boolean }): PJCity {
  const renderer = new PJWorldRenderer(gpuDevice(rendererIn), null, null, { textureSize: 2048, anisotropy: opts.anisotropy, objects: 32768 }), city = renderer;
  let pool: PJBuildPool | null = null;
  if (opts.workers !== false) try { pool = new PJBuildPool(); } catch (e) { console.warn('pjcity: no build workers, clustering on the game thread', e); }
  // the streets have a renderer of their own: they are shown and hidden apart from the buildings, and have a distance limit of their own (cityCurbs.ts curbReach)
  const ground = new PJWorldRenderer(gpuDevice(rendererIn), null, null, { textureSize: 2048, anisotropy: 8, objects: 1024, materials: 8 }), groundHost = hostPJWorld(rendererIn, ground, lights);
  groundHost.object.name = 'pjworld-streets';
  const small = (vertices: number): PJWorldRenderer => new PJWorldRenderer(gpuDevice(rendererIn), null, null, { textureSize: 2048, anisotropy: 1, objects: 8192, materials: 192, arena: { vertices, triangles: vertices, clusters: Math.ceil(vertices / 40) } });
  const props = small(1_000_000), propsHost = hostPJWorld(rendererIn, props, lights), paint = small(60_000), paintHost = hostPJWorld(rendererIn, paint, lights);
  propsHost.object.name = 'pjworld-props'; paintHost.object.name = 'pjworld-paint';
  // paint goes over the ground without writing depth, so it must come after everything it lies on: three draws its ground paint after its opaque
  // meshes (GROUND_PAINT_ORDER), and here the curbs and sidewalks are drawn by the streets host, last of the opaque objects. So: after that host.
  paintHost.object.renderOrder = groundHost.object.renderOrder + 1; paintHost.object.castShadow = false;
  for (const h of [propsHost, paintHost]) h.object.userData.noCull = true;      // the game's culler must not hide the stand-in by its own (empty) bounds
  const host = hostPJWorld(rendererIn, renderer, lights), backend = (rendererIn as unknown as AnyObj).backend as AnyObj;
  host.object.name = 'pjworld-city';
  const eye = { x: 0, y: 0, z: 0 }; host.range = { eye, view: 0, shadow: 0 }; propsHost.range = host.range; paintHost.range = host.range; groundHost.range = { eye, view: 0, shadow: 0 };
  const stats: PJCity['stats'] = { taken: 0, refused: 0, released: 0, triangles: 0, clusters: 0, buildMs: 0, maxBuildMs: 0, pictures: 0, picturesRefused: 0, lost: 0, curbs: 0, props: 0, propsHeld: 0, workers: pool?.stats ?? null };
  const looks = new Set<PJCityLook>(), refusedKinds = new Set<string>();
  let ready = false, serial = 0, tick = 0, lastCompactReleased = 0, compacting = false;
  void pjWorldReady.then(() => { ready = true; });

  const pictureOf = (t: THREE.Texture, kind: PJTexKind): PJPicture | null => {
    const x = t as unknown as AnyObj, srgb = t.colorSpace === THREE.SRGBColorSpace;
    if (x.userData?._isPlaceholder) return null;
    if (x.isCompressedTexture) {
      const f = COMPRESSED[t.format as number], mips = x.mipmaps as { data: ArrayBufferView; width: number; height: number }[] | undefined;
      // the whole chain or nothing: a sheet with fewer levels than its size needs would not fit the array
      return f && mips?.length === Math.floor(Math.log2(mips[0].width)) + 1 && mips.every((m) => m.data) ? { format: f[srgb ? 1 : 0], mips } : null;
    }
    const gpu = backend.get(t)?.texture as GPUTexture | undefined;            // three has it on the card already (its image may have been freed since)
    if (gpu && gpu.width >= 1024 && gpu.mipLevelCount > 1) return { texture: gpu };
    const img = t.image as ImageBitmap | HTMLImageElement | undefined;
    if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap && img.width >= 1024 && img.width === img.height) return { image: img, flipY: t.flipY };
    if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement && img.complete && img.naturalWidth >= 1024 && img.naturalWidth === img.naturalHeight) return { image: img, flipY: t.flipY };
    void kind; return null;
  };
  /** send any picture of this look that is new or has changed; false when `until` passed first (one frame sent them all once: 0.7 s) */
  const feed = (look: PJCityLook, until = Infinity): boolean => {
    const renderer = look.ground ? ground : city;
    for (const s of look.slots) {
      const t = s.get(); if (!t || refusedKinds.has(s.kind + '|' + s.name)) continue;
      const state = `${t.uuid}:${t.version}:${t.source?.version ?? 0}`;
      if (s.done === state || (renderer.layerOf(s.kind, s.name) >= 0 && sent.get(s.kind + '|' + s.name) === state)) { s.done = state; continue; }
      const pic = pictureOf(t, s.kind); if (!pic) continue;
      if (performance.now() > until) return false;
      if (renderer.setPicture(s.kind, s.name, pic)) { s.done = state; sent.set(s.kind + '|' + s.name, state); stats.pictures++; }
      else { refusedKinds.add(s.kind + '|' + s.name); stats.picturesRefused++; console.warn('pjcity: picture', s.kind, s.name, 'does not fit the others of its kind; left out'); }
    }
    return true;
  };
  let owing = false;                                                            // pictures still to send: carried on next frame
  const sent = new Map<string, string>();

  // Budgeted GPU page landing queue: worker results land smoothly across frames instead of slamming 100+ MB of writeBuffer calls in one frame!
  interface PendingLand { world: Parameters<PJWorldRenderer['addPage']>[0]; into: PJWorldRenderer; isDropped(): boolean; onPage(p: PJPage | null): void }
  const pendingLands: PendingLand[] = [];
  const drainPendingLands = (budgetMs: number, maxPages: number): number => {
    if (!pendingLands.length) return 0;
    const until = performance.now() + budgetMs;
    let landedCount = 0;
    while (pendingLands.length && landedCount < maxPages) {
      const item = pendingLands.shift()!;
      if (item.isDropped()) continue;
      const p = item.into.addPage(item.world);
      item.onPage(p);
      landedCount++;
      if (performance.now() >= until) break;
    }
    return landedCount;
  };

  /** a piece on its way back from a worker: it is queued to upload within per-frame GPU budget, and the returned function takes it out again (before or after) */
  const watch = (job: Promise<Parameters<PJWorldRenderer['addPage']>[0]>, into: PJWorldRenderer): (() => void) => {
    let page: PJPage | null = null, dropped = false; stats.taken++;
    void job.then((w) => {
      if (dropped) return;
      pendingLands.push({
        world: w,
        into,
        isDropped: () => dropped,
        onPage: (p) => {
          page = p;
          if (p) { stats.triangles += p.triangles; stats.clusters += p.clusters; } else { stats.lost++; console.warn('pjcity: no room for a piece'); }
        },
      });
    }, (e) => { stats.lost++; console.warn('pjcity: piece lost', e); });
    return () => { dropped = true; stats.released++; if (page) { stats.triangles -= page.triangles; stats.clusters -= page.clusters; into.removePage(page); page = null; } };
  };

  // ---- street furniture ------------------------------------------------------------------------------------------------------------------
  interface Prop { x: number; y: number; z: number; r: number; maxDist: number; start: () => (() => void); drop: (() => void) | null; gap: number }
  const propList: Prop[] = [], propMats = new Map<string, PJMaterial>(), v3 = new THREE.Vector3(), sph = new THREE.Sphere(), m4 = new THREE.Matrix4();
  const NO_MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'envMap', 'bumpMap', 'displacementMap', 'lightMap'];
  /** which of the plain surfaces an object is, or null where three must keep it */
  const propKind = (x: AnyObj): 'plain' | 'mappedBoth' | 'paint' | 'line' | null => {
    const mat = x.material as AnyObj, g = x.geometry as THREE.BufferGeometry | undefined, pos = g?.getAttribute('position') as AnyObj | undefined;
    if (!mat || Array.isArray(mat) || !pos || pos.isInterleavedBufferAttribute || !(pos.array instanceof Float32Array) || mat.transparent || mat.alphaTest) return null;
    // colours on the corners: instanced or static meshes whose colours are plain Float32 RGB triples
    if (mat.vertexColors && !(!mat.polygonOffset && g!.getAttribute('color')?.array instanceof Float32Array && g!.getAttribute('color').itemSize === 3)) return null;
    if (x.isLineSegments) return mat.type === 'LineBasicMaterial' ? 'line' : null;
    if (!x.isMesh || x.isSkinnedMesh || x.isBatchedMesh || x.morphTargetInfluences || mat.type !== 'MeshStandardMaterial' || (mat.side !== THREE.FrontSide && mat.side !== THREE.DoubleSide) || mat.flatShading || mat.envMapIntensity !== 1) return null;
    if (NO_MAPS.some((k) => mat[k]) || !(g!.getAttribute('normal')?.array instanceof Float32Array)) return null;
    if (!mat.polygonOffset && mat.depthWrite && !x.renderOrder) return mat.side === THREE.DoubleSide ? 'mappedBoth' : 'plain';
    return mat.side === THREE.FrontSide && mat.polygonOffset && !mat.depthWrite && x.renderOrder === GROUND_PAINT_ORDER && mat.polygonOffsetFactor === -4 && mat.polygonOffsetUnits === -4 ? 'paint' : null;
  };
  const propMaterial = (mat: AnyObj, kind: 'plain' | 'mappedBoth' | 'paint' | 'line', tinted = false): PJMaterial => {
    const id = mat.uuid + ':' + kind + (tinted ? ':tinted' : ''); let m = propMats.get(id);
    if (!m) {
      m = base(id, kind, lin(mat.color), { cityHeight: false, vertexColors: tinted }); m.roughness = mat.roughness ?? 1; m.metalness = mat.metalness ?? 0;
      if (mat.emissive) m.emissive = lin(mat.emissive).map((v) => v * (mat.emissiveIntensity ?? 1)) as [number, number, number];
      propMats.set(id, m);
    }
    return m;
  };
  const sequence = (n: number): Uint32Array => { const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };
  const takeProp = (o: THREE.Object3D): boolean => {
    const x = o as AnyObj, kind = propKind(x); if (!kind) return false;
    const g = x.geometry as THREE.BufferGeometry, tint = x.isInstancedMesh ? x.instanceColor?.array as Float32Array | undefined : undefined, own = x.material.vertexColors ? g.getAttribute('color').array as Float32Array : undefined, m = propMaterial(x.material, kind, !!tint || !!own), into = kind === 'paint' ? paint : props, name = `prop-${serial++}`;
    const P = g.getAttribute('position').array as Float32Array, idx = (): Uint32Array => (g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : sequence(P.length / 3));
    // where it is and how far it shows, as the game's culler works them out (enginePerf.ts): the bounding sphere, at least 2 m, and userData.maxDist
    if (x.isInstancedMesh) { if (!x.count) return false; x.computeBoundingSphere(); sph.copy(x.boundingSphere); } else { if (!g.boundingSphere) g.computeBoundingSphere(); sph.copy(g.boundingSphere!); }
    sph.applyMatrix4(o.matrixWorld);
    const far = typeof o.userData?.maxDist === 'number' ? o.userData.maxDist as number : Infinity, world = new Float32Array(o.matrixWorld.elements);
    let start: Prop['start'];
    if (kind === 'line') {
      // three's culler never indexes lines, so they have no distance limit there either
      start = () => {
        const n = P.length / 3, positions = new Float32Array(P.length), normals = new Float32Array(P.length);
        for (let i = 0; i < n; i++) { v3.fromArray(P, i * 3).applyMatrix4(m4.fromArray(world)).toArray(positions, i * 3); normals[i * 3 + 1] = 1; }
        const part = { object: 'prop', level: 0, material: m.id, castShadow: false, maxDist: -1, positions, normals, indices: idx() };
        return watch(pool ? pool.build(name, [part], [m]) : Promise.resolve().then(() => buildPJWorld(name, [part], [m])), into);
      };
    } else {
      const key = g.uuid, N = g.getAttribute('normal').array as Float32Array, geoOf = (): PJSourceGeo => ({ key, positions: P, normals: N, colors: own, indices: idx() });
      start = () => {
        const placements: PJPlacement[] = [];
        if (x.isInstancedMesh) for (let i = 0; i < x.count; i++) { x.getMatrixAt(i, m4); placements.push({ key, matrix: new Float32Array(m4.premultiply(o.matrixWorld).elements), color: tint?.slice(i * 3, i * 3 + 3) }); }
        else placements.push({ key, matrix: world });
        const spec: PJMergeSpec = { object: 'prop', level: 0, material: m.id, castShadow: (kind === 'plain' || kind === 'mappedBoth') && !!x.castShadow, maxDist: Number.isFinite(far) ? far : 0, colors: !!tint || !!own, placements };
        return watch(pool ? pool.buildMerged(name, spec, [m], geoOf, !!opts.strata && (kind === 'plain' || kind === 'mappedBoth')) : Promise.resolve().then(() => buildPJWorld(name, [mergePlacements(spec, geoOf)], [m])), into);
      };
    }
    propList.push({ x: sph.center.x, y: sph.center.y, z: sph.center.z, r: Math.max(2, sph.radius), maxDist: kind === 'line' ? Infinity : far, start, drop: null, gap: 0 });
    stats.props++; return true;
  };
  /** build the furniture the player is coming up to, and give back what they have left behind (a wire has no limit: it is built once, and stays) */
  const streamProps = (): void => {
    if (!ready) return;
    const lim = host.range!.view > 0 ? host.range!.view : Infinity;
    due.length = 0;
    for (const p of propList) {
      const reach = p.maxDist === Infinity ? Infinity : Math.min(p.maxDist, lim), d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - p.r;
      if (!p.drop) { if (d < reach + 150) { p.gap = d - reach; due.push(p); } } else if (d > reach + 400) { p.drop(); p.drop = null; stats.propsHeld--; }
    }
    due.sort((a, b) => b.gap - a.gap);                                          // the nearest to showing last: taken from the end
  };
  const due: Prop[] = [];
  /** a little of it each frame (a street corner's worth at once was 100 ms, 2026-12-25); all of what should already be on screen comes first */
  const startProps = (): void => {
    const until = performance.now() + (due.length > 400 ? 6 : 1.5);
    while (due.length) { const p = due.pop()!; if (!p.drop) { p.drop = p.start(); stats.propsHeld++; } if (performance.now() > until) break; }
  };

  return {
    host, renderer, stats,
    props: { host: propsHost, renderer: props }, paint: { host: paintHost, renderer: paint },
    takeProps(root) {
      const out: THREE.Object3D[] = [];
      root.updateMatrixWorld(true);
      root.traverse((o) => { if (takeProp(o)) out.push(o); });
      return out;
    },
    take(g, material, castShadow, maxDist) {
      const look = (material.userData as AnyObj).pjLook as PJCityLook | undefined, pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
      if (!ready || !look || !g.index || !pos || !nrm) { stats.refused++; return null; }
      const t0 = performance.now(), m = look.material, colors = m.mesh!.vertexColors ? g.getAttribute('color') : null;
      const idx = g.index.array instanceof Uint32Array ? g.index.array : Uint32Array.from(g.index.array as ArrayLike<number>);
      const part = { object: 'piece', level: 0, material: m.id, castShadow, maxDist: Number.isFinite(maxDist) ? maxDist : 0, positions: pos.array as Float32Array, normals: nrm.array as Float32Array, indices: idx,
        uvs: g.getAttribute('uv')?.array as Float32Array | undefined, aux: g.getAttribute('cityHeight')?.array as Float32Array | undefined, colors: colors?.array as Float32Array | undefined };
      // the arrays are handed to a worker; where the caller still needs them (the side-by-side measuring mode) the worker gets copies
      if (pool && opts.keepArrays) for (const k of ['positions', 'normals', 'indices', 'uvs', 'aux', 'colors'] as const) { const a = part[k] as Float32Array | undefined; if (a) (part as AnyObj)[k] = a.slice(); }
      if (!looks.has(look)) { looks.add(look); feed(look); }
      let page: PJPage | null = null, dropped = false;
      const landed = (world: Parameters<PJWorldRenderer['addPage']>[0]): boolean => {
        if (dropped) return true;
        page = renderer.addPage(world); if (!page) return false;
        stats.triangles += page.triangles; stats.clusters += page.clusters; return true;
      };
      const drop = (): void => { dropped = true; stats.released++; if (page) { stats.triangles -= page.triangles; stats.clusters -= page.clusters; renderer.removePage(page); page = null; } };
      if (pool) {
        // the arrays go to a worker (the merged geometry is thrown away by the caller either way); queued into budgeted per-frame GPU upload
        void pool.build(`city-${serial++}`, [part], [m], !!opts.strata && !look.ground).then((w) => {
          if (dropped) return;
          pendingLands.push({
            world: w,
            into: renderer,
            isDropped: () => dropped,
            onPage: (p) => {
              page = p;
              if (p) { stats.triangles += p.triangles; stats.clusters += p.clusters; } else { stats.lost++; console.warn('pjcity: no room for a piece'); }
            },
          });
        }, (e) => { stats.lost++; console.warn('pjcity: piece lost', e); });
        stats.taken++; return drop;
      }
      try { if (!landed(buildPJWorld(`city-${serial++}`, [part], [m]))) { stats.refused++; return null; } } catch (e) { console.warn('pjcity: piece refused', e); stats.refused++; return null; }
      const ms = performance.now() - t0; stats.taken++; stats.buildMs += ms; if (ms > stats.maxBuildMs) stats.maxBuildMs = ms;
      return drop;
    },
    takeRaw(pieces, material, castShadow, maxDist) {
      const look = (material.userData as AnyObj).pjLook as PJCityLook | undefined;
      if (!ready || !pool || opts.keepArrays || !look || look.ground) return null;
      const m = look.material, colors = !!m.mesh!.vertexColors, geos = new Map<string, THREE.BufferGeometry>();
      if (!looks.has(look)) { looks.add(look); feed(look); }
      const geoOf = (key: string): PJSourceGeo => {
        const g = geos.get(key)!, f = (n: string): Float32Array | undefined => g.getAttribute(n)?.array as Float32Array | undefined;
        return { key, positions: f('position')!, normals: f('normal')!, uvs: f('uv'), colors: colors ? f('color') : undefined, indices: g.index!.array as Uint32Array };
      };
      return pieces.map((list) => {
        const placements: PJPlacement[] = list.map((p) => { geos.set(p.key, p.geometry); return { key: p.key, matrix: p.matrix.elements, auxY: p.auxY }; });
        return watch(pool!.buildMerged(`city-${serial++}`, { object: 'piece', level: 0, material: m.id, castShadow, maxDist: Number.isFinite(maxDist) ? maxDist : 0, colors, placements }, [m], geoOf), renderer);
      });
    },
    hosts: [host, groundHost, propsHost, paintHost],
    streets: { host: groundHost, renderer: ground },
    takeCurb(mesh) {
      const g = mesh.geometry, look = (mesh.material as THREE.Material).userData.pjLook as PJCityLook | undefined, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), aG = g.getAttribute('aG'), aDir = g.getAttribute('aDir');
      if (!ready || !pool || !look?.ground || !g.index || !pos || !nrm || !aG || !aDir) return null;
      const { uvs, aux, colors } = g.userData.curbLook as CurbLook | undefined ?? curbLook(aG.array as ArrayLike<number>, aDir.array as ArrayLike<number>);      // the level worker has made it already for a compiled chunk
      const own = <T extends Float32Array | Uint32Array>(a: T): T => (opts.keepArrays ? a.slice() as T : a);
      const idx = g.index.array instanceof Uint32Array ? own(g.index.array) : Uint32Array.from(g.index.array as ArrayLike<number>);
      if (!looks.has(look)) { looks.add(look); feed(look); }
      stats.curbs++;
      // no limit of their own: the streets' host has one for all of them (update's curbReach)
      return watch(pool.build(`curb-${serial++}`, [{ object: 'curb', level: 0, material: look.material.id, castShadow: false, positions: own(pos.array as Float32Array), normals: own(nrm.array as Float32Array), indices: idx, uvs, aux, colors }], [look.material]), ground);
    },
    update(camera, viewDist, shadowDist, curbReach = 0, uploadBudgetMs = 2.5) {
      groundHost.range!.view = curbReach;
      eye.x = camera.position.x; eye.y = camera.position.y; eye.z = camera.position.z;
      host.range!.view = Number.isFinite(viewDist) ? viewDist : 0; host.range!.shadow = Number.isFinite(shadowDist) ? Math.max(shadowDist, 1e-3) : 0;
      const s = ctx.shared, a = host.atmosphere, gi = ctx.gi, dir = gi?.directional;
      a.night = s.uNight.value; a.wet = s.uWet.value; a.overcast = s.uOvercast.value; a.sunTint = [lights.sun.color.r, lights.sun.color.g, lights.sun.color.b];
      const lamps = apexNight.light ? apexNight.light.gpuBuffer(gpuDevice(rendererIn)) : undefined;
      for (const h of [host, groundHost, propsHost, paintHost]) h.nightLight = apexNight.light && apexNight.light.nodes.on.value > 0 ? lamps : undefined;   // unlit (day, outside a tunnel): no lamp lists either
      host.headlight = !lamps && s.uHlPower.value > 0 ? { position: s.uHlPos.value.toArray(), direction: s.uHlDir.value.toArray(), power: s.uHlPower.value } : undefined;
      host.gi = gi ? { upper: lin(gi.uGiUpper.value), lower: lin(gi.uGiLower.value), interiorMix: gi.uGiInteriorMix.value,
        horizon: dir ? { color: lin(dir.horizon.value), direction: dir.direction.value.toArray(), weight: dir.weight.value } : undefined } : undefined;
      for (const h of [groundHost, propsHost, paintHost]) { h.atmosphere.night = a.night; h.atmosphere.wet = a.wet; h.atmosphere.overcast = a.overcast; h.atmosphere.sunTint = a.sunTint; }
      const uploadedPages = drainPendingLands(uploadBudgetMs, uploadBudgetMs > 6 ? 24 : 4);
      if (tick % 20 === 7) streamProps();
      if (due.length && uploadedPages === 0) startProps();
      if (tick % 180 === 45 && uploadedPages === 0 && !(pool?.stats.pending)) { props.compact(); paint.compact(); }
      if (++tick % 30 === 0 || owing) { const until = performance.now() + 2; owing = false; for (const l of looks) if (!feed(l, until)) { owing = true; break; } }
      // memory left behind as the player moves on (or leaves map view): compact gently only on idle frames with zero uploads
      if (stats.released - lastCompactReleased >= 250) compacting = true;
      if ((tick % 180 === 90 || compacting) && uploadedPages === 0 && !pendingLands.length && !(pool?.stats.pending)) {
        const moved = renderer.compact();
        if (moved === 0) { lastCompactReleased = stats.released; compacting = false; }
      }
    },
  };
}
