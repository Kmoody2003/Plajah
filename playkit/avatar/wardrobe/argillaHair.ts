/**
 * argillaHair.ts — the avatar's hair from the real hair system (services/argilla/creature/hairSystem.ts): strand cards
 * with the generated strand atlas (alpha-tested, anisotropic highlight), locs and braids as real tubes, and a ponytail
 * on spring-chain bones. Grown on this body's own scalp: the scalp ellipsoid is fitted to its head, and roots and the
 * first segments snap to the actual scalp surface.
 *
 * Styles the Argilla generators cover directly (ponytail, locs, braids) use them; long, bob, lob, shag and wavy styles
 * lay strand-card guides with the same `cards()` builder. Short shells (buzz, fades, afros…) stay in hair.ts.
 */
import * as THREE from 'three';
import { fitScalp, ponytail, locs, braids, type Chain, type Scalp } from '../../../services/argilla/creature/hairSystem';
import { MeshBuilder } from '../../../services/argilla/creature/wardrobe';
import { REGION, type BodyMap } from './bodyMap';
import type { HairStyle } from './hair';
import type { SpringChainSpec } from '../../character/springBones';
import {
  buildCurvedHairCardsGeometry,
  buildSoftScalpUnderCap,
  createAaaHairMaterial,
  generateAaaHairGuides,
  type HairSheetProfile,
} from './hairEngine';

type V3 = [number, number, number];

export interface ArgillaHairResult {
  meshes: THREE.Object3D[];
  /** bones added to the skeleton for the springs (remove them on the next rebuild) */
  bones: THREE.Bone[];
  springs: SpringChainSpec[];
}

export function strandMaterial(color: string): THREE.MeshPhysicalMaterial {
  return createAaaHairMaterial({ color, mode: 'solid_cutout' });
}
const tubeMaterial = (color: string) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.50, sheen: 0.48, sheenRoughness: 0.45, sheenColor: new THREE.Color(color).offsetHSL(0.01, 0.05, 0.14) });

/** Which styles this module builds. */
export function argillaHandles(style: HairStyle): 'ponytail' | 'locs' | 'braids' | 'cards' | null {
  if (style.ponytail) return 'ponytail';
  if (style.strands?.kind === 'loc') return 'locs';
  if (style.strands?.kind === 'braid' || style.id === 'cornrows' || style.id === 'braidedUpdo') return 'braids';
  if (style.strands?.kind === 'ribbon') return 'cards';
  return null;
}

/** the head's scalp: fitted ellipsoid + a snap onto the real scalp vertices */
function scalpOf(map: BodyMap): { scalp: Scalp; snap: (p: V3, lift: number) => { p: V3; n: V3 } } {
  const H = map.head;
  const head: number[] = [];
  const pts: number[] = [];
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    if (r !== REGION.scalp && r !== REGION.skin) continue;
    if (map.pos[i * 3 + 1] < H.eyeL.y - 0.02) continue;
    head.push(map.pos[i * 3], map.pos[i * 3 + 1], map.pos[i * 3 + 2]);
    if (r === REGION.scalp) pts.push(i);
  }
  const browY = H.eyeL.y + 0.018;
  const scalp = fitScalp(new Float32Array(head), H.crown, browY);
  scalp.centre[0] = H.centre.x;
  const snap = (p: V3, lift: number) => {
    let best = -1, bd = Infinity;
    for (const i of pts) { const dx = map.pos[i * 3] - p[0], dy = map.pos[i * 3 + 1] - p[1], dz = map.pos[i * 3 + 2] - p[2]; const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = i; } }
    if (best < 0) return { p, n: [0, 1, 0] as V3 };
    const n: V3 = [map.normal[best * 3], map.normal[best * 3 + 1], map.normal[best * 3 + 2]];
    const l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l;
    // keep the point's own position along the surface; lift it to `lift` above the nearest scalp point's plane
    const q: V3 = [map.pos[best * 3], map.pos[best * 3 + 1], map.pos[best * 3 + 2]];
    const along = (p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1] + (p[2] - q[2]) * n[2];
    return { p: [p[0] + n[0] * (lift - along), p[1] + n[1] * (lift - along), p[2] + n[2] * (lift - along)] as V3, n };
  };
  return { scalp, snap };
}

function geometryOf(mb: MeshBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(mb.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(mb.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(mb.uv, 2));
  g.setIndex(mb.idx);
  return g;
}

/** Add the springs' chain bones to the skeleton's hierarchy (rest positions given in body space). */
function addChainBones(map: BodyMap, chains: Chain[]): THREE.Bone[] {
  const byName = new Map(map.body.skeleton.bones.map((b) => [b.name, b] as const));
  const scene = map.body.parent ?? map.body;
  scene.updateMatrixWorld(true);
  const added: THREE.Bone[] = [];
  for (const c of chains) {
    const parent = byName.get(c.parent === 'Head' ? 'head' : c.parent) ?? byName.get('head')!;
    const b = new THREE.Bone(); b.name = c.name;
    parent.add(b);
    parent.updateMatrixWorld(true);
    const w = map.body.localToWorld(new THREE.Vector3(...c.at));
    b.position.copy(parent.worldToLocal(w));
    b.updateMatrixWorld(true);
    byName.set(c.name, b); added.push(b);
  }
  return added;
}

/** A skinned mesh whose vertices name their bones (MeshBuilder.bone): head, or a spring chain bone. */
function skinnedByName(map: BodyMap, mb: MeshBuilder, mat: THREE.Material, extra: THREE.Bone[], name: string): THREE.SkinnedMesh {
  const geo = geometryOf(mb);
  const bones = [...map.body.skeleton.bones, ...extra];
  const index = new Map(bones.map((b, i) => [b.name, i] as const));
  const n = mb.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const bn = mb.bone[i] === 'Head' ? 'head' : mb.bone[i]; si[i * 4] = index.get(bn) ?? index.get('head') ?? 0; sw[i * 4] = 1; }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = name; mesh.castShadow = true; mesh.frustumCulled = false;
  bones.forEach((b) => b.updateMatrixWorld(true));
  const inverses = bones.map((b) => new THREE.Matrix4().copy(b.matrixWorld).invert());
  mesh.bind(new THREE.Skeleton(bones, inverses), map.body.bindMatrix);
  return mesh;
}

/** Bind a `BufferGeometry` rigidly to the head bone so spring-chain hair rigging (`rigHangingHair`) can re-skin lower segments. */
function skinnedToHead(map: BodyMap, geo: THREE.BufferGeometry, mat: THREE.Material, name: string, renderOrder = 0): THREE.SkinnedMesh {
  const n = geo.getAttribute('position').count;
  const bones = map.body.skeleton.bones;
  const headIdx = bones.findIndex((b) => b.name === 'head');
  const bi = headIdx >= 0 ? headIdx : 0;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = renderOrder === 0;
  mesh.receiveShadow = true;
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  mesh.bind(map.body.skeleton, map.body.bindMatrix);
  return mesh;
}

export function buildArgillaHair(
  map: BodyMap,
  style: HairStyle,
  color: string,
  profile?: HairSheetProfile | null,
  paintedScalp = false,
): ArgillaHairResult | null {
  const kind = argillaHandles(style);
  if (!kind) return null;
  const { scalp, snap } = scalpOf(map);
  const opts = { headBone: 'head', snap };
  if (kind === 'cards') {
    const groomed = generateAaaHairGuides(map, style, color, scalp, snap, profile, paintedScalp);
    const meshes: THREE.Object3D[] = [];
    // Soft feathered scalp tint under-cap eliminates hard polygonal hairline edges when scalp isn't photo-painted
    if (!paintedScalp) {
      const scalpCap = buildSoftScalpUnderCap(map, profile?.rootHex ?? color);
      if (scalpCap) meshes.push(scalpCap);
    }
    if (groomed.coreGuides.length) {
      const coreGeo = buildCurvedHairCardsGeometry(groomed.coreGuides, groomed.palette);
      const coreMat = createAaaHairMaterial({
        color: profile?.midHex ?? color,
        rootColor: profile?.rootHex,
        tipColor: profile?.tipHex,
        mode: 'solid_cutout',
      });
      meshes.push(skinnedToHead(map, coreGeo, coreMat, 'hair:cards', 0));
    }
    if (groomed.softGuides.length) {
      const softGeo = buildCurvedHairCardsGeometry(groomed.softGuides, groomed.palette);
      const softMat = createAaaHairMaterial({
        color: profile?.midHex ?? color,
        rootColor: profile?.rootHex,
        tipColor: profile?.tipHex,
        mode: 'soft_blend',
      });
      meshes.push(skinnedToHead(map, softGeo, softMat, 'hair:flyaways', 2));
    }
    return { meshes, bones: [], springs: [] };
  }
  const res = kind === 'ponytail'
    ? ponytail(scalp, { ...opts, columns: 4, length: style.ponytail?.length })
    : kind === 'locs'
      ? locs(scalp, { ...opts, count: style.strands?.count, length: style.strands?.length })
      : braids(scalp, { ...opts, count: 60, backLength: style.strands?.length ?? (style.id === 'cornrows' ? 0 : 0.08), frontPlaits: style.id === 'boxbraids' ? 0.2 : 0, crown: style.id === 'braidedUpdo' });
  const bones = addChainBones(map, res.bones);
  const meshes: THREE.Object3D[] = [];
  const mat = kind === 'ponytail' ? strandMaterial(color) : tubeMaterial(color);
  if (res.mesh.count) meshes.push(skinnedByName(map, res.mesh, mat, bones, `hair:${kind}`));
  if (res.cord.count) meshes.push(skinnedByName(map, res.cord, kind === 'ponytail' ? tubeMaterial('#141414') : new THREE.MeshPhysicalMaterial({ color: '#c8a85a', metalness: 1, roughness: 0.3 }), bones, 'hair:ties'));
  const springs = res.springs.map((s) => ({ ...s, bones: s.bones.map((b) => (b === 'Head' ? 'head' : b)) }));
  return { meshes, bones, springs };
}
