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
import { fitScalp, ponytail, locs, braids, cards, strandAtlas, type Guide, type Chain, type Scalp } from '../../../services/argilla/creature/hairSystem';
import { MeshBuilder } from '../../../services/argilla/creature/wardrobe';
import { REGION, type BodyMap } from './bodyMap';
import type { HairStyle } from './hair';
import type { SpringChainSpec } from '../../character/springBones';
import { fineStrandAtlas } from './furShells';

type V3 = [number, number, number];

export interface ArgillaHairResult {
  meshes: THREE.Object3D[];
  /** bones added to the skeleton for the springs (remove them on the next rebuild) */
  bones: THREE.Bone[];
  springs: SpringChainSpec[];
}

let atlas: THREE.DataTexture | null = null;
/** the fine strand atlas (8 clump columns of 70–120 tapered strands each); Argilla's 512² atlas is the fallback */
function strandTexture(): THREE.DataTexture {
  if (atlas) return atlas;
  try { atlas = fineStrandAtlas(1024, 8); } catch {
    const px = strandAtlas(512, 4);
    atlas = new THREE.DataTexture(px, 512, 512, THREE.RGBAFormat);
    atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
    atlas.magFilter = THREE.LinearFilter; atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.generateMipmaps = true;
    atlas.needsUpdate = true;
  }
  return atlas;
}

export function strandMaterial(color: string): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color, map: strandTexture(), alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.42,
    anisotropy: 0.8, anisotropyRotation: Math.PI / 2, sheen: 0.15, sheenRoughness: 0.6, sheenColor: new THREE.Color(color),
  });
}
const tubeMaterial = (color: string) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color(color).offsetHSL(0, 0, 0.12) });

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

/**
 * long / bob / lob / shag / wavy: strand-card guides that lie along the scalp from the root (a few millimetres above
 * it, layered) down to below the ear line, then hang with gravity, close to the head and the shoulders.
 */
function cardGuides(map: BodyMap, style: HairStyle, scalp: Scalp, snap: (p: V3, l: number) => { p: V3; n: V3 }): Guide[] {
  const o = style.strands!;
  const H = map.head, guides: Guide[] = [];
  const count = Math.round(o.count * 2.2);
  let r = 23; const rand = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const onScalp = (a: number, e: number, lift: number): V3 => {
    const d: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    return snap([scalp.centre[0] + d[0] * scalp.radii[0], scalp.centre[1] + d[1] * scalp.radii[1], scalp.centre[2] + d[2] * scalp.radii[2]], lift).p;
  };
  for (let k = 0; k < count; k++) {
    const a = k * 2.39996 + rand() * 0.3;                       // golden-angle spiral of roots
    const front = Math.cos(a);
    if (front > 0.6 && !o.bangs) continue;                      // keep the face clear
    const back = o.from === 'back';                             // half-up: grown from behind the ears, the front is swept up (or painted)
    if (back && front > 0.42) continue;
    const e0 = 0.35 + (Math.PI / 2 - 0.4) * Math.sqrt((k + 0.5) / count);
    const layer = 0.004 + 0.006 * (1 - (k + 0.5) / count);      // later (lower) roots lie under earlier ones
    // where the hair leaves the head: below the ears at the sides, at the nape behind; sweep back from the face
    const eHang = -0.35 - 0.25 * Math.max(0, -front);
    let aHang = front > 0 ? a + Math.sign(Math.sin(a) || 1) * 0.35 * front : a;
    if (back) { const an = Math.atan2(Math.sin(a), Math.cos(a)); aHang = a + ((an >= 0 ? Math.PI : -Math.PI) - an) * 0.16; }   // it falls behind the shoulders
    const points: V3[] = [], facing: V3[] = [], bones: string[] = [];
    const push = (p: V3) => {
      const n = [p[0] - scalp.centre[0], p[1] - scalp.centre[1], p[2] - scalp.centre[2]];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      points.push(p); facing.push([n[0] / l, n[1] / l, n[2] / l]); bones.push('head');
    };
    // 1) along the scalp, from the root down to the hang point
    const over = 6;
    for (let i = 0; i <= over; i++) {
      const t = i / over;
      push(onScalp(a + (aHang - a) * t, e0 + (eHang - e0) * t, layer + 0.002 * t));
    }
    // 2) hang: down with gravity, a little out so it clears the neck and shoulders; waves swing it side to side
    const last = points[points.length - 1];
    const outX = Math.sin(aHang), outZ = Math.cos(aHang);
    const len = o.length * (0.85 + rand() * 0.3) + 0.04;
    const steps = Math.max(5, Math.round(len / 0.025));
    let p: V3 = [...last];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const wave = o.wave ? Math.sin(t * 8 + k) * 0.012 * o.wave : 0;
      const out = 0.004 + (p[1] < H.chinY - 0.03 ? 0.006 : 0);  // over the shoulders the hair stands off a little more
      p = [p[0] + outX * out + -outZ * wave, p[1] - len / steps, p[2] + outZ * out * (outZ < 0 ? 1 : 0.4) + outX * wave];
      push(p);
    }
    guides.push({ points, facing, width: o.width * 1.35, bones });
  }
  return guides;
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

export function buildArgillaHair(map: BodyMap, style: HairStyle, color: string): ArgillaHairResult | null {
  const kind = argillaHandles(style);
  if (!kind) return null;
  const { scalp, snap } = scalpOf(map);
  const opts = { headBone: 'head', snap };
  if (kind === 'cards') {
    const mb = new MeshBuilder();
    cards(mb, cardGuides(map, style, scalp, snap), 8);
    return { meshes: [skinnedByName(map, mb, strandMaterial(color), [], 'hair:cards')], bones: [], springs: [] };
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
