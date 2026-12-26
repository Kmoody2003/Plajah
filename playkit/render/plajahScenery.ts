// playkit/render/plajahScenery.ts
//
// Hands a three.js game's fixed scenery to the Plajah world renderer (docs/PLAYKIT_LIVING_SURFACES.md, step 1). Works in any Playkit game on WebGPU, with
// normal or reversed depth: nothing here knows which game it is in.
//
//   const scenery = createPlajahScenery({ renderer, scene, sun, hemi });
//   scenery.take(world.group);            // every mesh with a material it can draw; the rest stay with three
//   scenery.update();                     // once a frame, before the scene is rendered
//
// What it takes: still meshes and instanced meshes with an ordinary MeshStandardMaterial (colour, roughness, metalness, and optionally a colour picture, a
// normal picture, one picture for occlusion + roughness + metalness, vertex or instance colours). A material written in nodes is taken only when its maker
// says what it amounts to (plajahSurface.ts).
//
// Nothing is lost by a wrong guess: the original mesh stays in the scene, off the drawn layers. If it is ever moved, hidden, given another material or
// changed, it is given back to three on the next frame.
import * as THREE from 'three/webgpu';
import { buildPJWorld, pjWorldReady, type PJMaterial, type PJWorld } from '../world/pjworld/format';
import { PJBuildPool } from '../world/pjworld/buildPool';
import { mergePlacements, type PJMergeSpec, type PJPlacement, type PJSourceGeo } from '../world/pjworld/merge';
import { PJWorldRenderer, type PJPage, type PJPicture, type PJTexKind } from '../world/pjworld/renderer';
import { describedSurface } from './plajahSurface';
import { gpuDevice, hostPJWorld, type PJThreeHost } from '../world/pjworld/threeHost';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface PlajahSceneryOptions {
  renderer: THREE.WebGPURenderer; scene: THREE.Scene; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight;
  ambient?: THREE.AmbientLight;
  /** the scene's point lights; left out: all those in the scene, looked up now and then (the first 12 that are lit count) */
  points?: THREE.PointLight[];
  /** side of the pictures: all are brought to this size (default 1024) */
  pictureSize?: number;
  anisotropy?: number;
  /** the game's own haze: WGSL for airColor() (playkit/world/pjworld/shaders.ts NO_AIR) and its numbers, refreshed by the game */
  air?: { wgsl: string; numbers: Float32Array };
}

export interface PlajahScenery {
  host: PJThreeHost; world: PJWorldRenderer;
  /** look for scenery under `root` now, and again now and then while new things keep arriving */
  take(root: THREE.Object3D): void;
  update(): void;
  /** draw what was taken with three again (false), or with this renderer (true): for comparing the two */
  show(on: boolean): void;
  readonly stats: { taken: number; waiting: number; givenBack: number; refused: Record<string, number>; triangles: number; clusters: number; pictures: number; lastGivenBack: string };
}

/** the layer an original waits on: no camera of a Playkit game draws it (pagedGroup.ts uses the same one) */
const PARKED = 1 << 30;
const NODE_SLOTS = ['colorNode', 'normalNode', 'roughnessNode', 'metalnessNode', 'aoNode', 'emissiveNode', 'opacityNode', 'positionNode', 'outputNode', 'fragmentNode', 'vertexNode', 'mrtNode', 'envNode', 'lightsNode', 'backdropNode',
  'receivedShadowPositionNode', 'castShadowPositionNode', 'castShadowNode', 'receivedShadowNode', 'depthNode', 'alphaTestNode', 'maskNode', 'geometryNode'];
const OTHER_MAPS = ['emissiveMap', 'alphaMap', 'envMap', 'bumpMap', 'displacementMap', 'lightMap'];
/** the values of a material that a game may turn while it plays; read again now and then */
const valuesOf = (m: AnyObj, tint: THREE.Color): string => [tint.r, tint.g, tint.b, m.roughness, m.metalness, m.emissive.r, m.emissive.g, m.emissive.b, m.emissiveIntensity].join();

interface Look { id: string; material: PJMaterial; pictures: { kind: PJTexKind; name: string; texture: THREE.Texture }[]; source: AnyObj; tint: THREE.Color; values: string; clamped: boolean }
interface Taken { mesh: THREE.Mesh; material: unknown; geometry: THREE.BufferGeometry; matrix: Float32Array; mask: number; count: number; instances: number; page: PJPage | null; state: 'building' | 'held' | 'gone' }

/** why three must keep this mesh, or the look it has */
export function readSurface(mesh: THREE.Mesh): Omit<Look, 'values'> | string {
  const x = mesh as unknown as AnyObj, m = x.material as AnyObj | undefined, g = mesh.geometry as THREE.BufferGeometry | undefined;
  if (!m || Array.isArray(m)) return 'several materials';
  if (x.isSkinnedMesh || x.isBatchedMesh || g?.morphAttributes?.position?.length) return 'moves by itself';
  if (!m.isMeshStandardMaterial && !m.isMeshStandardNodeMaterial) return 'another kind of material';
  if (m.isMeshPhysicalMaterial || m.isMeshPhysicalNodeMaterial) return 'physical material';
  if (m.transparent || m.alphaTest > 0 || m.alphaHash || m.opacity < 1) return 'see-through';
  const said = describedSurface(m as THREE.Material);
  if (!said && NODE_SLOTS.some((k) => m[k])) return 'written in nodes';
  if (OTHER_MAPS.some((k) => m[k])) return 'a picture this renderer has no place for';
  if (m.flatShading || m.wireframe || m.polygonOffset || !m.depthWrite || !m.depthTest || !m.colorWrite || m.side === THREE.BackSide || m.fog === false || m.clippingPlanes?.length || m.blending !== THREE.NormalBlending) return 'special drawing state';
  if (!mesh.receiveShadow) return 'takes no shadows';
  if (mesh.renderOrder) return 'drawn in its own order';
  if (mesh.customDepthMaterial || (mesh as AnyObj).customShadowMaterial) return 'its own shadow';
  if (!g?.getAttribute('position') || !g.getAttribute('normal') || g.groups.length) return 'geometry';
  // a draw range that only leaves out what is off screen may be read as the whole mesh; any other one means something
  if (!mesh.userData.drawRangeCulls && (g.drawRange.start !== 0 || g.drawRange.count !== Infinity || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender)) return 'changes as it is drawn';

  const map = (said ? said.map : m.map) as THREE.Texture | null | undefined, normal = (said ? said.normalMap : m.normalMap) as THREE.Texture | null | undefined;
  const orm = (said ? said.ormMap : m.roughnessMap ?? m.metalnessMap ?? m.aoMap) as THREE.Texture | null | undefined;
  if (!said && orm && (m.roughnessMap !== orm || m.metalnessMap !== orm || (m.aoMap && m.aoMap !== orm))) return 'separate roughness and metalness pictures';
  if (!said && m.normalMap && (m.normalMapType !== THREE.TangentSpaceNormalMap || m.normalScale.x !== m.normalScale.y || g.getAttribute('tangent'))) return 'normal picture of another kind';
  const all = [map, normal, orm].filter((t): t is THREE.Texture => !!t), first = all[0];
  if (map && map.colorSpace !== THREE.SRGBColorSpace) return 'colour picture not in sRGB';
  let clamped = false;
  for (const t of all) {
    if (t.channel || t.rotation || !t.repeat.equals(first.repeat) || !t.offset.equals(first.offset) || (t as AnyObj).isVideoTexture || (t as AnyObj).isRenderTargetTexture) return 'picture laid out in its own way';
    if (t.wrapS === THREE.MirroredRepeatWrapping || t.wrapT === THREE.MirroredRepeatWrapping || t.magFilter === THREE.NearestFilter) return 'picture laid out in its own way';
    if (t.wrapS !== THREE.RepeatWrapping || t.wrapT !== THREE.RepeatWrapping) clamped = true;
  }
  if (first && !g.getAttribute('uv')) return 'geometry';
  const colors = (!!m.vertexColors && !!g.getAttribute('color')) || !!x.instanceColor, both = m.side === THREE.DoubleSide, tint = said?.color ?? (m.color as THREE.Color), name = (t: THREE.Texture | null | undefined): string => (t ? t.uuid : '');
  const id = `${m.uuid}|${colors ? 'c' : ''}`, scale = said ? said.normalScale ?? 1 : m.normalScale?.x ?? 1;
  const material: PJMaterial = {
    id, surface: both ? 'mappedBoth' : 'mapped', textureSet: '', tile: [1, 1], wall: null, tint: [tint.r, tint.g, tint.b], reflectTint: [1, 1, 1],
    emissive: [m.emissive.r * m.emissiveIntensity, m.emissive.g * m.emissiveIntensity, m.emissive.b * m.emissiveIntensity], roughness: m.roughness, metalness: m.metalness, normalScale: scale,
    weather: 0, patina: false, roofBallast: false, heritageLight: 0, modernLight: false,
    mesh: { base: name(map), normal: name(normal), orm: name(orm), height: '', wallA: '', wallN: '', uvScale: first ? [first.repeat.x, first.repeat.y] : [1, 1], uvOffset: first ? [first.offset.x, first.offset.y] : [0, 0],
      worldTile: 0, vertexColors: colors, metalTrim: false, lean: false, cityHeight: false, parallax: said ? said.aoIntensity ?? 0 : m.aoMap ? m.aoMapIntensity : 0 },
  };
  const pictures: Look['pictures'] = [];
  if (map) pictures.push({ kind: 'base', name: map.uuid, texture: map });
  if (normal) pictures.push({ kind: 'normal', name: normal.uuid, texture: normal });
  if (orm) pictures.push({ kind: 'rough', name: orm.uuid, texture: orm });
  return { id, material, pictures, source: m, tint, clamped };
}

/** an attribute as plain numbers, whatever it is stored as */
const numbers = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, n: number): Float32Array => {
  const src = a as THREE.BufferAttribute;
  if (!(a as AnyObj).isInterleavedBufferAttribute && src.array instanceof Float32Array && a.itemSize === n) return src.array;
  const out = new Float32Array(a.count * n), get = [(i: number) => a.getX(i), (i: number) => a.getY(i), (i: number) => a.getZ(i)];
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = get[k](i);
  return out;
};
const COMPRESSED = new Map<number, [GPUTextureFormat, GPUTextureFormat]>([[THREE.RGBA_BPTC_Format, ['bc7-rgba-unorm', 'bc7-rgba-unorm-srgb']], [THREE.RGBA_ASTC_4x4_Format, ['astc-4x4-unorm', 'astc-4x4-unorm-srgb']],
  [THREE.RGBA_ETC2_EAC_Format, ['etc2-rgba8unorm', 'etc2-rgba8unorm-srgb']], [THREE.RGBA_S3TC_DXT5_Format, ['bc3-rgba-unorm', 'bc3-rgba-unorm-srgb']]]);

export function createPlajahScenery(o: PlajahSceneryOptions): PlajahScenery {
  const backend = (o.renderer as unknown as AnyObj).backend as AnyObj;
  const world = new PJWorldRenderer(gpuDevice(o.renderer), null, null, { textureSize: o.pictureSize ?? 1024, fit: o.pictureSize ?? 1024, anisotropy: o.anisotropy ?? 8, objects: 8192, materials: 512,
    arena: { vertices: 400_000, triangles: 400_000, clusters: 12_000 }, reversedDepth: !!(o.renderer as unknown as AnyObj).reversedDepthBuffer, air: o.air?.wgsl });
  const host = hostPJWorld(o.renderer, world, { sun: o.sun, hemi: o.hemi });
  host.object.name = 'plajah-scenery'; host.ambient = o.ambient; host.points = o.points; host.air = o.air?.numbers;
  o.scene.add(host.object);
  let pool: PJBuildPool | null = null;
  try { pool = new PJBuildPool(2); } catch (e) { console.warn('[plajah] no build workers: clustering on the game thread', e); }

  const stats: PlajahScenery['stats'] = { taken: 0, waiting: 0, givenBack: 0, refused: {}, triangles: 0, clusters: 0, pictures: 0, lastGivenBack: '' };
  const list: Taken[] = [], seen = new WeakSet<THREE.Object3D>(), looks = new Map<string, Look>(), sent = new Set<string>(), roots = new Set<THREE.Object3D>(), v = new THREE.Matrix4();
  let ready = false, shown = true, tick = 0, serial = 0, quiet = 0;
  void pjWorldReady.then(() => { ready = true; });

  /** the picture in a form the renderer can read, or null while it is still loading; false when it never will be */
  const pictureOf = (t: THREE.Texture): PJPicture | null | false => {
    const x = t as unknown as AnyObj, srgb = t.colorSpace === THREE.SRGBColorSpace;
    if (x.isCompressedTexture) { const f = COMPRESSED.get(t.format as number), mips = x.mipmaps as { data: ArrayBufferView; width: number; height: number }[] | undefined; if (f && mips?.length && mips.every((m) => m.data)) return { format: f[srgb ? 1 : 0], mips }; }
    const image = t.image as (ImageBitmap | HTMLImageElement | HTMLCanvasElement | { data?: unknown; width?: number }) | null | undefined;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap && image.width) return { image, flipY: t.flipY };
    if (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) return { image: image as unknown as HTMLImageElement, flipY: t.flipY };
    if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) { if (image.complete && image.naturalWidth) return { image, flipY: t.flipY }; if (!image.complete) return null; }
    const gpu = backend.get(t)?.texture as GPUTexture | undefined;                // already on the card, its image given up since, or made there
    if (gpu && gpu.dimension === '2d' && gpu.depthOrArrayLayers === 1 && gpu.width > 1) return { texture: gpu };
    return image ? false : null;
  };

  const refuse = (mesh: THREE.Mesh, why: string): void => { seen.add(mesh); stats.refused[why] = (stats.refused[why] ?? 0) + 1; };
  const drawn = (m: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = m; p; p = p.parent) { if (!p.visible) return false; if (p === o.scene) return true; } return false; };

  /** true when it was dealt with; false to look at it again later */
  const consider = (mesh: THREE.Mesh): boolean => {
    const read = readSurface(mesh); if (typeof read === 'string') { refuse(mesh, read); return true; }
    const g = mesh.geometry, x = mesh as unknown as AnyObj, uv = g.getAttribute('uv');
    if (read.clamped && uv) for (let i = 0; i < uv.count; i++) if (uv.getX(i) < -1e-3 || uv.getX(i) > 1.001 || uv.getY(i) < -1e-3 || uv.getY(i) > 1.001) { refuse(mesh, 'picture that ends at its edges'); return true; }
    let look = looks.get(read.id);
    if (!look) {
      for (const p of read.pictures) {
        if (sent.has(p.kind + p.name)) continue;
        const pic = pictureOf(p.texture); if (pic === null) return false;
        if (pic === false || !world.setPicture(p.kind, p.name, pic)) { refuse(mesh, 'picture in an unknown form'); return true; }
        sent.add(p.kind + p.name); stats.pictures++;
      }
      looks.set(read.id, look = { ...read, values: valuesOf(read.source, read.tint) });
    }
    seen.add(mesh);
    const key = `${g.uuid}|${look.material.mesh!.vertexColors ? 'c' : ''}`, n = g.getAttribute('position').count, colors = look.material.mesh!.vertexColors;
    const geoOf = (): PJSourceGeo => {
      const c = look!.source.vertexColors ? g.getAttribute('color') : undefined;
      return { key, positions: numbers(g.getAttribute('position'), 3), normals: numbers(g.getAttribute('normal'), 3), uvs: uv ? numbers(uv, 2) : undefined, colors: colors && c ? numbers(c, 3) : undefined,
        indices: g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : Uint32Array.from({ length: n }, (_, i) => i) };
    };
    const world4 = mesh.matrixWorld, mirrored = world4.determinant() < 0, placements: PJPlacement[] = [];
    if (x.isInstancedMesh) for (let i = 0; i < x.count; i++) {
      x.getMatrixAt(i, v); const c = x.instanceColor as THREE.InstancedBufferAttribute | null;
      placements.push({ key, matrix: new Float32Array(v.premultiply(world4).elements), mirrored, color: c ? [c.getX(i), c.getY(i), c.getZ(i)] : undefined });
    } else placements.push({ key, matrix: new Float32Array(world4.elements), mirrored });
    if (!placements.length) { refuse(mesh, 'geometry'); return true; }
    const t: Taken = { mesh, material: mesh.material, geometry: g, matrix: new Float32Array(world4.elements), mask: mesh.layers.mask, count: x.count ?? 1, instances: x.instanceMatrix?.version ?? 0, page: null, state: 'building' };
    list.push(t); stats.waiting++;
    const spec: PJMergeSpec = { object: 'o', level: 0, material: look.material.id, castShadow: mesh.castShadow, colors, placements }, name = `scenery-${serial++}`, mats = [look.material];
    const job: Promise<PJWorld> = pool ? pool.buildMerged(name, spec, mats, geoOf) : Promise.resolve().then(() => buildPJWorld(name, [mergePlacements(spec, geoOf)], mats));
    void job.then((w) => {
      stats.waiting--; if (t.state === 'gone') return;
      t.page = world.addPage(w); if (!t.page) { t.state = 'gone'; console.warn('[plajah] no room for', mesh.name); return; }
      t.state = 'held'; stats.taken++; stats.triangles += w.triangleCount; stats.clusters += w.clusterCount; if (shown) mesh.layers.mask = PARKED;
    }, (e) => { stats.waiting--; t.state = 'gone'; console.warn('[plajah] a piece stays with three', mesh.name, e); });
    return true;
  };

  const giveBack = (t: Taken, why: string): void => {
    if (t.page) { stats.taken--; stats.triangles -= t.page.triangles; stats.clusters -= t.page.clusters; world.removePage(t.page); t.page = null; }
    if (t.mesh.layers.mask === PARKED) t.mesh.layers.mask = t.mask;
    t.state = 'gone'; stats.givenBack++; stats.lastGivenBack = `${t.mesh.name || (t.mesh.material as AnyObj)?.name || 'mesh'}: ${why}`;
  };
  const changed = (t: Taken): string | null => {
    const m = t.mesh, x = m as unknown as AnyObj, e = m.matrixWorld.elements;
    if (m.material !== t.material) return 'another material'; if (m.geometry !== t.geometry) return 'another shape';
    if (x.isInstancedMesh && (x.count !== t.count || (x.instanceMatrix.version as number) !== t.instances)) return 'its copies moved';
    for (let i = 0; i < 16; i++) if (Math.abs(e[i] - t.matrix[i]) > 1e-5 * Math.max(1, Math.abs(t.matrix[i]))) return 'it moved';
    return drawn(m) ? null : 'hidden';
  };
  const scan = (): number => {
    let found = 0;
    for (const root of roots) root.traverseVisible((n) => { if ((n as THREE.Mesh).isMesh && !seen.has(n) && n !== host.object && drawn(n)) { const before = list.length; consider(n as THREE.Mesh); found += list.length - before; } });
    return found;
  };

  return {
    host, world, stats,
    take(root) { root.updateWorldMatrix(true, true); roots.add(root); quiet = 0; tick = 0; },
    show(on) { shown = on; host.object.visible = on; for (const t of list) if (t.state === 'held') t.mesh.layers.mask = on ? PARKED : t.mask; },
    update() {
      if (!ready) return;
      if (o.scene.environment) host.prepareEnvironment(o.scene.environment);
      // models that load late are found by looking again: every two seconds, then every ten once nothing new has come for a while
      if (tick % (quiet < 8 ? 120 : 600) === 0) quiet = scan() ? 0 : quiet + 1;
      if (!o.points && tick % 120 === 0) { const found: THREE.PointLight[] = []; o.scene.traverseVisible((n) => { if ((n as THREE.PointLight).isPointLight) found.push(n as THREE.PointLight); }); host.points = found; }
      tick++;
      let gone = false;
      for (const t of list) if (t.state !== 'gone') { const why = changed(t); if (why) { giveBack(t, why); gone = true; } }
      if (gone || tick % 600 === 0) for (let i = list.length - 1; i >= 0; i--) if (list[i].state === 'gone') list.splice(i, 1);
      if (tick % 30 === 0) for (const l of looks.values()) {
        const now = valuesOf(l.source, l.tint); if (now === l.values) continue;
        const s = l.source, k = s.emissiveIntensity as number; l.values = now;
        Object.assign(l.material, { tint: [l.tint.r, l.tint.g, l.tint.b], roughness: s.roughness, metalness: s.metalness, emissive: [s.emissive.r * k, s.emissive.g * k, s.emissive.b * k] }); world.addMaterial(l.material);
      }
    },
  };
}
