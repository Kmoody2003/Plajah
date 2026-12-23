// mergeRig.ts — a rig-cast figure is 18-40 skinned pieces, each with its own painted texture, its own material and its own
// copy of the skeleton. On the main thread that is 18-40 objects in the view and as many again in every shadow cascade.
// Here, once per loaded file and before anything is cloned from it:
//   - the plain opaque pieces (cloth, armour, shoes) that share a tiled normal map become one mesh. Their painted maps go
//     side by side in one sheet at their own size; roughness, metalness and specular go to vertices. Same picture.
//   - one position-only mesh casts the whole figure's shadow (layer RIG_SHADOW_LAYER, which only the sun's shadow sees).
// Pieces that keep shapes (the face; on the hero every shaped piece), skin with clearcoat or sheen, hair and glass stay.
// Measured 2026-12-23 at sea, everything warmed (RTX 4070 laptop): 610 -> 395 draws, about 22% less main-thread work a frame. ?nomergerig turns it off.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';

export const RIG_SHADOW_LAYER = 1;
const params = new URLSearchParams(globalThis.location?.search ?? '');
export const MERGE_RIG = !params.has('nomergerig') && !params.has('nospeed');
/** A light whose shadow should show merged figures. Before its shadow is first drawn (CSM copies the camera's layers). */
export function seeRigShadows(light: THREE.DirectionalLight) { light.shadow.camera.layers.enable(0); light.shadow.camera.layers.enable(RIG_SHADOW_LAYER); }
/** Loaders switch castShadow on for every mesh they meet: a merged figure's pieces go back off (its stand-in casts). */
export function settleRigShadows(root: THREE.Object3D) { root.traverse((o) => { if (o.userData.rigNoShadow) o.castShadow = false; }); }

type Phys = THREE.MeshPhysicalMaterial;
// one set of nodes for every figure: three keys a built shader on its nodes' ids, so figures share their shaders
const surf = attribute('rigSurf', 'vec3') as unknown as { x: never; y: never; z: never };
const roughN = surf.x, metalN = surf.y, specN = surf.z;
/** three's node materials copy their nodes but not their maps and colours (r184): every foe clones its materials, so a clone came out white. */
class RigMaterial extends THREE.MeshPhysicalNodeMaterial {
  copy(source: this) {
    super.copy(source);
    THREE.MeshPhysicalMaterial.prototype.copy.call(this as unknown as THREE.MeshPhysicalMaterial, source as unknown as THREE.MeshPhysicalMaterial);
    return this;
  }
}
const PAD = 8;

function matKey(m: Phys): string | null {
  if (m.transparent || m.alphaTest > 0 || m.opacity < 1 || m.roughnessMap || m.metalnessMap || m.aoMap || m.emissiveMap) return null;
  if (m.clearcoat > 0 || m.sheen > 0 || m.transmission > 0 || (m.ior !== undefined && Math.abs(m.ior - 1.5) > 1e-3)) return null;
  if (m.map && m.map.channel !== 1) return null;                    // painted maps sit on the second uv set, 0..1, never tiled
  if (m.normalMap && m.normalMap.channel !== 0) return null;
  const n = m.normalMap;
  return `${n ? `${n.source.uuid}|${m.normalScale.x.toFixed(3)}|${m.normalScale.y.toFixed(3)}` : '-'}|${m.specularColor?.getHexString() ?? 'ffffff'}`;
}

/** The space of `m`'s bind pose → that of `ref`, or null when the two aren't the same skeleton up to one transform. */
function bindOffset(m: THREE.SkinnedMesh, ref: THREE.SkinnedMesh): THREE.Matrix4 | null {
  const a = m.skeleton, b = ref.skeleton;
  if (a.bones.length !== b.bones.length || a.bones.some((x, i) => x !== b.bones[i])) return null;
  const at = (i: number) => new THREE.Matrix4().copy(ref.bindMatrix).invert().multiply(b.boneInverses[i].clone().invert()).multiply(a.boneInverses[i]).multiply(m.bindMatrix);
  const d = at(0), e = at(a.bones.length - 1);
  const span = Math.max(...d.elements.map(Math.abs));
  return d.elements.every((v, i) => Math.abs(v - e.elements[i]) < 2e-3 * span) ? d : null;
}

interface Piece { mesh: THREE.SkinnedMesh; off: THREE.Matrix4 }
const _v = new THREE.Vector3();
function mergeGeometry(pieces: Piece[], full: null | { rect: (m: Phys) => number[] }): THREE.BufferGeometry {
  let n = 0, ni = 0;
  for (const { mesh: { geometry: g } } of pieces) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), idx = n > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const nor = full && new Float32Array(n * 3), uv = full && new Float32Array(n * 2), uv1 = full && new Float32Array(n * 2), col = full && new Float32Array(n * 3), srf = full && new Float32Array(n * 3);
  const flutter = full && pieces.some((p) => p.mesh.geometry.attributes._flutter) ? new Float32Array(n) : null;
  let v0 = 0, i0 = 0;
  for (const { mesh, off } of pieces) {
    const g = mesh.geometry, A = g.attributes, c = A.position.count, m = mesh.material as Phys;
    const nm = new THREE.Matrix3().getNormalMatrix(off), tiled = m.normalMap; if (tiled?.matrixAutoUpdate) tiled.updateMatrix();
    const r = full?.rect(m), t2 = new THREE.Vector2();
    for (let i = 0; i < c; i++) {
      const v = v0 + i;
      _v.fromBufferAttribute(A.position as THREE.BufferAttribute, i).applyMatrix4(off).toArray(pos, v * 3);
      const w = A.skinWeight, s = A.skinIndex, sum = w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) || 1;
      si[v * 4] = s.getX(i); si[v * 4 + 1] = s.getY(i); si[v * 4 + 2] = s.getZ(i); si[v * 4 + 3] = s.getW(i);
      sw[v * 4] = w.getX(i) / sum; sw[v * 4 + 1] = w.getY(i) / sum; sw[v * 4 + 2] = w.getZ(i) / sum; sw[v * 4 + 3] = w.getW(i) / sum;
      if (!full || !r) continue;
      _v.fromBufferAttribute(A.normal as THREE.BufferAttribute, i).applyMatrix3(nm).normalize().toArray(nor!, v * 3);
      if (A.uv) { t2.fromBufferAttribute(A.uv as THREE.BufferAttribute, i); if (tiled) t2.applyMatrix3(tiled.matrix); t2.toArray(uv!, v * 2); }
      const u1 = m.map && A.uv1;
      uv1![v * 2] = r[0] + (u1 ? u1.getX(i) : 0.5) * r[2]; uv1![v * 2 + 1] = r[1] + (u1 ? u1.getY(i) : 0.5) * r[3];
      const vc = m.vertexColors && A.color;
      col![v * 3] = m.color.r * (vc ? vc.getX(i) : 1); col![v * 3 + 1] = m.color.g * (vc ? vc.getY(i) : 1); col![v * 3 + 2] = m.color.b * (vc ? vc.getZ(i) : 1);
      srf![v * 3] = m.roughness; srf![v * 3 + 1] = m.metalness; srf![v * 3 + 2] = m.specularIntensity ?? 1;
      if (flutter && A._flutter) flutter[v] = A._flutter.getX(i);
    }
    const k = g.index ? g.index.count : c;
    for (let i = 0; i < k; i++) idx[i0 + i] = v0 + (g.index ? g.index.getX(i) : i);
    v0 += c; i0 += k;
  }
  const out = new THREE.BufferGeometry(), add = (name: string, a: Float32Array | null, s: number) => { if (a) out.setAttribute(name, new THREE.BufferAttribute(a, s)); };
  add('position', pos, 3); out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); add('skinWeight', sw, 4);
  add('normal', nor, 3); add('_flutter', flutter, 1);
  // the rest in one buffer: a GPU may allow only 8 vertex buffers, and with the cloth wind's weight added (rigRuntime.ts) one apiece made 9.
  // The pipeline was refused without a word and the monk's robe was never drawn.
  if (full) {
    const all = new Float32Array(n * 10), buf = new THREE.InterleavedBuffer(all, 10);
    for (let v = 0; v < n; v++) {
      const o = v * 10;
      all[o] = uv![v * 2]; all[o + 1] = uv![v * 2 + 1]; all[o + 2] = uv1![v * 2]; all[o + 3] = uv1![v * 2 + 1];
      for (let k = 0; k < 3; k++) { all[o + 4 + k] = col![v * 3 + k]; all[o + 7 + k] = srf![v * 3 + k]; }
    }
    for (const [name, size, at] of [['uv', 2, 0], ['uv1', 2, 2], ['color', 3, 4], ['rigSurf', 3, 7]] as const) out.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, size, at));
  }
  if (!full) out.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.577), 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** The painted maps side by side at their own size, each with a few pixels of its own edge around it (mips). */
function sheet(mats: Phys[]): { map: THREE.Texture; rect: (m: Phys) => number[] } | null {
  const cells = new Map<unknown, { img: ImageBitmap | null; w: number; h: number; x: number; y: number }>();
  for (const m of mats) {
    const key = m.map?.source ?? 'white', img = (m.map?.image ?? null) as ImageBitmap | null;
    if (!cells.has(key)) cells.set(key, { img, w: img?.width ?? 8, h: img?.height ?? 8, x: 0, y: 0 });
  }
  const list = [...cells.values()].sort((a, b) => b.h - a.h || b.w - a.w);
  const area = list.reduce((s, c) => s + (c.w + PAD * 2) * (c.h + PAD * 2), 0);
  const need = Math.max(...list.map((c) => c.w)) + PAD * 2;
  let W = 256; while (W < need || (W < 8192 && W * W < area)) W *= 2;
  let x = 0, y = 0, row = 0;
  for (const c of list) {
    const w = c.w + PAD * 2, h = c.h + PAD * 2;
    if (x + w > W) { x = 0; y += row; row = 0; }
    c.x = x + PAD; c.y = y + PAD; x += w; row = Math.max(row, h);
  }
  const H = Math.ceil((y + row) / 16) * 16;
  if (W > 8192 || H > 8192 || typeof OffscreenCanvas === 'undefined') return null;
  const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d', { alpha: false }); if (!g) return null;
  g.imageSmoothingQuality = 'high';
  for (const c of list) {
    if (!c.img) { g.fillStyle = '#fff'; g.fillRect(c.x - PAD, c.y - PAD, c.w + PAD * 2, c.h + PAD * 2); continue; }
    g.drawImage(c.img, c.x - PAD, c.y - PAD, c.w + PAD * 2, c.h + PAD * 2);
    g.drawImage(c.img, c.x, c.y);
  }
  const src = mats.find((m) => m.map)?.map;
  const map = new THREE.Texture(cv.transferToImageBitmap());
  map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.channel = 1; map.anisotropy = src?.anisotropy ?? 1;
  map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.needsUpdate = true; map.name = 'rigSheet';
  return { map, rect: (m) => { const c = cells.get(m.map?.source ?? 'white')!; return [c.x / W, c.y / H, c.w / W, c.h / H]; } };
}

/** Merge a loaded rig figure in place. `keepShapes`: pieces with blend shapes stay as they are (the hero's muscles). */
export function mergeRig(root: THREE.Object3D, keepShapes: boolean): { before: number; after: number } | null {
  if (!MERGE_RIG) return null;
  let rig = false; root.traverse((o) => { if (o.userData?.plajahRig) rig = true; });
  if (!rig) return null;
  const all: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && !Array.isArray(m.material) && m.geometry.attributes.skinIndex) all.push(m); });
  if (all.length < 4) return null;
  const ref = all[0], offs = new Map(all.map((m) => [m, bindOffset(m, ref)] as const));
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
    const m = new THREE.SkinnedMesh(geo, mat); m.name = name;
    m.position.copy(ref.position); m.quaternion.copy(ref.quaternion); m.scale.copy(ref.scale);
    ref.parent!.add(m); m.bind(new THREE.Skeleton(ref.skeleton.bones, ref.skeleton.boneInverses), ref.bindMatrix);
    return m;
  };
  // the shadow first, from every solid piece while it is still there; hair cards keep casting their own strands
  const solid = all.filter((m) => { const x = m.material as Phys; return offs.get(m) && !x.transparent && !(x.alphaTest > 0); });
  const shadowMat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }); shadowMat.name = 'rigShadow';
  const caster = add(mergeGeometry(solid.map((mesh) => ({ mesh, off: offs.get(mesh)! })), null), shadowMat, 'rig_shadow');
  caster.layers.set(RIG_SHADOW_LAYER); caster.castShadow = true; caster.receiveShadow = false;

  const groups = new Map<string, THREE.SkinnedMesh[]>();
  for (const m of solid) {
    const dict = m.morphTargetDictionary, shaped = !!dict && (keepShapes || 'eyeBlinkLeft' in dict || 'jawOpen' in dict);
    const key = shaped || m.children.length || m.parent !== ref.parent ? null : matKey(m.material as Phys);
    if (key) groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const lists = [...groups.values()].filter((l) => l.length > 1), taken = lists.flat();
  const atlas = taken.length ? sheet(taken.map((m) => m.material as Phys)) : null;
  if (atlas) for (const list of lists) {
    const a = list[0].material as Phys;
    const mat = new RigMaterial({ map: atlas.map, vertexColors: true, side: list.some((m) => (m.material as Phys).side === THREE.DoubleSide) ? THREE.DoubleSide : THREE.FrontSide });
    mat.name = 'rigMerged'; mat.roughnessNode = roughN; mat.metalnessNode = metalN; mat.specularIntensityNode = specN;
    if (a.specularColor) mat.specularColor.copy(a.specularColor);
    if (a.normalMap) {
      const nm = a.normalMap.clone(); nm.repeat.set(1, 1); nm.offset.set(0, 0); nm.rotation = 0; nm.updateMatrix(); nm.needsUpdate = true;   // its tiling is in the uvs now
      mat.normalMap = nm; mat.normalScale.copy(a.normalScale);
    }
    add(mergeGeometry(list.map((mesh) => ({ mesh, off: offs.get(mesh)! })), atlas), mat, `rig_merged_${list[0].name}`);
    for (const m of list) m.removeFromParent();
  }
  if (atlas) {
    const kept = new Set<THREE.Texture['source']>(); root.traverse((o) => { const m = (o as THREE.Mesh).material as Phys | undefined; if (m?.map) kept.add(m.map.source); });
    for (const m of taken) { const t = (m.material as Phys).map; if (t && !kept.has(t.source)) (t.image as ImageBitmap | null)?.close?.(); m.geometry.dispose(); }
  }
  let after = 0;
  root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; after++; if (m !== caster && !((m.material as Phys).alphaTest > 0)) { m.userData.rigNoShadow = true; m.castShadow = false; } });
  return { before: all.length, after };
}
