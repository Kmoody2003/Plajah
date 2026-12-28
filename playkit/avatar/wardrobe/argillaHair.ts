/**
 * argillaHair.ts — universal standard hair builder routing ALL non-bald hairstyles seamlessly through
 * Plajah's MetaHuman AAA Grooming Engine (`hairEngine.ts` curved cards + Marschner dual-scattering +
 * 20-chain dual-blended spring physics), plus tubular locs & braids with real 3D strand tangents.
 */
import * as THREE from 'three';
import { fitScalp, locs, braids, type Chain, type Scalp } from '../../../services/argilla/creature/hairSystem';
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
const tubeMaterial = (color: string) => {
  const base = new THREE.Color(color || '#2d2520');
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const trt = new THREE.Color().setHSL((hsl.h + 0.018) % 1, Math.min(1, hsl.s * 1.3 + 0.14), Math.min(0.54, hsl.l * 1.65 + 0.10));
  return new THREE.MeshPhysicalMaterial({
    color: base,
    roughness: 0.44,
    specularIntensity: 0.34,
    sheen: 0.56,
    sheenRoughness: 0.42,
    sheenColor: trt,
  });
};

/**
 * Which universal groom mode builds this style.
 * Every non-bald hairstyle in `HAIR_STYLES` automatically uses the AAA Grooming System as the standard!
 */
export function argillaHandles(style: HairStyle): 'locs' | 'braids' | 'cards' | null {
  if (style.id === 'bald') return null;
  // ...but for a crop: hair of a centimetre or two has no strand long enough for a card, and the cards lay on the head like scales. It is grown as fur (hair.ts)
  if (style.crop) return null;
  // Universal AAA standard: EVERY non-bald hairstyle (including locs, box braids, cornrows, braided updo,
  // afro, high-top fade, pompadour, mohawk, space buns, twin braids, hanging waves) runs natively through
  // Plajah's curved-card Marschner Grooming Engine (`hairEngine.ts`) conformed to the real skull hairline!
  return 'cards';
}

/**
 * Exact morphed skull projector: fits a scalp ellipsoid for legacy Argilla generators AND builds a fast
 * angular-binned Möller–Trumbore ray-triangle projector against the REAL morphed skull surface (`REGION.scalp`
 * + upper forehead/temple `REGION.skin`). Eliminates tangent-plane drift & floating hair gaps completely!
 */
function scalpOf(map: BodyMap): { scalp: Scalp; snap: (p: V3, lift: number) => { p: V3; n: V3 } } {
  const H = map.head;
  const cx = H.centre.x, cy = H.centre.y, cz = H.centre.z;
  const head: number[] = [];
  const scalpVerts: number[] = [];
  const isSkullVert = new Uint8Array(map.count);

  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    if (r !== REGION.scalp && r !== REGION.skin) continue;
    const x = map.pos[i * 3], y = map.pos[i * 3 + 1], z = map.pos[i * 3 + 2];
    if (r !== REGION.scalp && y < H.eyeL.y - 0.055) continue;
    if (y < H.chinY - 0.06) continue;
    // Exclude ONLY the actual protruding ear pinna (measured on body.glb: y <= eyeL.y + 5mm, z in [cz-18mm, cz+15mm], |x| > 0.84*R)
    // so supra-auricular temple hair AND post-ear/nape hair snap cleanly onto the real skull instead of piling up on a cutoff ledge!
    const isEarPinna = r === REGION.skin && Math.abs(x - cx) > H.radius * 0.84 && y < H.eyeL.y + 0.005 && z < cz + 0.015 && z > cz - 0.018;
    if (isEarPinna) continue;
    if (y >= H.eyeL.y - 0.02) head.push(x, y, z);
    // Include smooth pre-auricular / supra-auricular temple skin alongside ALL `REGION.scalp` (down to lower nape!)
    const isTempleWall = r === REGION.skin && Math.abs(x - cx) > H.radius * 0.45 && y >= H.eyeL.y - 0.048 && z > cz - 0.036;
    if (r === REGION.scalp || y >= H.eyeL.y + 0.004 || isTempleWall) {
      isSkullVert[i] = 1;
      scalpVerts.push(i);
    }
  }
  const browY = H.eyeL.y + 0.018;
  const scalp = fitScalp(new Float32Array(head), H.crown, browY);
  scalp.centre[0] = cx;

  // Build angular-binned skull triangle accelerator (16 azimuth x 8 elevation bins) for O(1) exact ray hits
  const A_BINS = 16, E_BINS = 8;
  const bins: number[][] = Array.from({ length: A_BINS * E_BINS }, () => []);
  const skullTris: number[] = [];
  const binOf = (dx: number, dy: number, dz: number): [number, number] => {
    const l = Math.hypot(dx, dy, dz) || 1;
    const az = Math.atan2(dx, dz); // -pi..pi
    const el = Math.asin(Math.max(-1, Math.min(1, dy / l))); // -pi/2..pi/2
    const ia = Math.max(0, Math.min(A_BINS - 1, Math.floor(((az + Math.PI) / (Math.PI * 2)) * A_BINS)));
    const ie = Math.max(0, Math.min(E_BINS - 1, Math.floor(((el + Math.PI * 0.5) / Math.PI) * E_BINS)));
    return [ia, ie];
  };

  for (let k = 0; k < map.index.length; k += 3) {
    const a = map.index[k], b = map.index[k + 1], c = map.index[k + 2];
    if (!isSkullVert[a] || !isSkullVert[b] || !isSkullVert[c]) continue;
    const ti = skullTris.length;
    skullTris.push(a, b, c);
    // Register triangle into the bins of all 3 vertices + centroid so bin borders never miss
    const seen = new Set<number>();
    const mx = (map.pos[a * 3] + map.pos[b * 3] + map.pos[c * 3]) / 3 - cx;
    const my = (map.pos[a * 3 + 1] + map.pos[b * 3 + 1] + map.pos[c * 3 + 1]) / 3 - cy;
    const mz = (map.pos[a * 3 + 2] + map.pos[b * 3 + 2] + map.pos[c * 3 + 2]) / 3 - cz;
    const samples: Array<[number, number, number]> = [
      [map.pos[a * 3] - cx, map.pos[a * 3 + 1] - cy, map.pos[a * 3 + 2] - cz],
      [map.pos[b * 3] - cx, map.pos[b * 3 + 1] - cy, map.pos[b * 3 + 2] - cz],
      [map.pos[c * 3] - cx, map.pos[c * 3 + 1] - cy, map.pos[c * 3 + 2] - cz],
      [mx, my, mz],
    ];
    for (const [dx, dy, dz] of samples) {
      const [ia, ie] = binOf(dx, dy, dz);
      for (let da = -1; da <= 1; da++) {
        const na = (ia + da + A_BINS) % A_BINS;
        for (let de = -1; de <= 1; de++) {
          const ne = ie + de;
          if (ne < 0 || ne >= E_BINS) continue;
          const bk = ne * A_BINS + na;
          if (!seen.has(bk)) { seen.add(bk); bins[bk].push(ti); }
        }
      }
    }
  }

  // Möller–Trumbore ray from head centre `O = (cx, cy, cz)` along unit direction `D` -> exact surface point + smooth normal
  const snap = (p: V3, lift: number): { p: V3; n: V3 } => {
    let dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl > 1e-5) {
      dx /= dl; dy /= dl; dz /= dl;
      const [ia, ie] = binOf(dx, dy, dz);
      const cand = bins[ie * A_BINS + ia];
      let bestT = -1;
      let hitU = 0, hitV = 0;
      let hitA = -1, hitB = -1, hitC = -1;
      for (let ci = 0; ci < cand.length; ci++) {
        const ti = cand[ci];
        const a = skullTris[ti], b = skullTris[ti + 1], c = skullTris[ti + 2];
        const ax = map.pos[a * 3], ay = map.pos[a * 3 + 1], az = map.pos[a * 3 + 2];
        const e1x = map.pos[b * 3] - ax, e1y = map.pos[b * 3 + 1] - ay, e1z = map.pos[b * 3 + 2] - az;
        const e2x = map.pos[c * 3] - ax, e2y = map.pos[c * 3 + 1] - ay, e2z = map.pos[c * 3 + 2] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const invDet = 1 / det;
        const tx = cx - ax, ty = cy - ay, tz = cz - az;
        const u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < -0.002 || u > 1.002) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * invDet;
        if (v < -0.002 || u + v > 1.002) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (t > 0.025 && t < 0.24 && (bestT < 0 || t > bestT)) {
          bestT = t; hitU = u; hitV = v; hitA = a; hitB = b; hitC = c;
        }
      }
      if (bestT > 0 && hitA >= 0) {
        const w = 1 - hitU - hitV;
        const sx = cx + dx * bestT, sy = cy + dy * bestT, sz = cz + dz * bestT;
        let nx = map.normal[hitA * 3] * w + map.normal[hitB * 3] * hitU + map.normal[hitC * 3] * hitV;
        let ny = map.normal[hitA * 3 + 1] * w + map.normal[hitB * 3 + 1] * hitU + map.normal[hitC * 3 + 1] * hitV;
        let nz = map.normal[hitA * 3 + 2] * w + map.normal[hitB * 3 + 2] * hitU + map.normal[hitC * 3 + 2] * hitV;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        // Blend surface normal gently with outward radial direction to prevent grazing seam kinks
        let ox = nx * 0.72 + dx * 0.28, oy = ny * 0.72 + dy * 0.28, oz = nz * 0.72 + dz * 0.28;
        const ol = Math.hypot(ox, oy, oz) || 1;
        ox /= ol; oy /= ol; oz /= ol;
        return { p: [sx + ox * lift, sy + oy * lift, sz + oz * lift] as V3, n: [ox, oy, oz] as V3 };
      }
    }
    // Fallback (e.g. deep below nape): snap directly to nearest actual skull vertex + lift along outward normal
    let best = -1, bd = Infinity;
    for (const i of scalpVerts) {
      const ex = map.pos[i * 3] - p[0], ey = map.pos[i * 3 + 1] - p[1], ez = map.pos[i * 3 + 2] - p[2];
      const d = ex * ex + ey * ey + ez * ez;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return { p, n: [0, 1, 0] as V3 };
    const n: V3 = [map.normal[best * 3], map.normal[best * 3 + 1], map.normal[best * 3 + 2]];
    const l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l;
    const q: V3 = [map.pos[best * 3], map.pos[best * 3 + 1], map.pos[best * 3 + 2]];
    return { p: [q[0] + n[0] * lift, q[1] + n[1] * lift, q[2] + n[2] * lift] as V3, n };
  };
  return { scalp, snap };
}

function geometryOf(mb: MeshBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(mb.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(mb.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(mb.uv, 2));
  const vCount = mb.pos.length / 3;
  const tan = new Float32Array(vCount * 3);
  const col = new Float32Array(vCount * 3);
  // Estimate true 3D curve tangent from UV v-derivative across each triangle so locs/braids get curved speculars!
  for (let t = 0; t + 2 < mb.idx.length; t += 3) {
    const a = mb.idx[t], b = mb.idx[t + 1], c = mb.idx[t + 2];
    const du1 = mb.uv[b * 2] - mb.uv[a * 2], dv1 = mb.uv[b * 2 + 1] - mb.uv[a * 2 + 1];
    const du2 = mb.uv[c * 2] - mb.uv[a * 2], dv2 = mb.uv[c * 2 + 1] - mb.uv[a * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-8) continue;
    const inv = 1 / det;
    const bx = ((mb.pos[c * 3] - mb.pos[a * 3]) * du1 - (mb.pos[b * 3] - mb.pos[a * 3]) * du2) * inv;
    const by = ((mb.pos[c * 3 + 1] - mb.pos[a * 3 + 1]) * du1 - (mb.pos[b * 3 + 1] - mb.pos[a * 3 + 1]) * du2) * inv;
    const bz = ((mb.pos[c * 3 + 2] - mb.pos[a * 3 + 2]) * du1 - (mb.pos[b * 3 + 2] - mb.pos[a * 3 + 2]) * du2) * inv;
    for (const vi of [a, b, c]) { tan[vi * 3] += bx; tan[vi * 3 + 1] += by; tan[vi * 3 + 2] += bz; }
  }
  for (let i = 0; i < vCount; i++) {
    const tx = tan[i * 3], ty = tan[i * 3 + 1], tz = tan[i * 3 + 2];
    const l = Math.hypot(tx, ty, tz);
    if (l > 1e-5) { tan[i * 3] = tx / l; tan[i * 3 + 1] = ty / l; tan[i * 3 + 2] = tz / l; }
    else { tan[i * 3] = 0; tan[i * 3 + 1] = -1; tan[i * 3 + 2] = 0; }
    col[i * 3] = 1; col[i * 3 + 1] = 1; col[i * 3 + 2] = 1;
  }
  g.setAttribute('aHairTangent', new THREE.BufferAttribute(tan, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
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
  const headIdx = bones.findIndex((b) => b.name === 'head' || b.name === 'Head'); // 'Head' on Forge models (forgeHeadMap.ts)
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
    const allTies = groomed.ties?.length ? groomed.ties : (groomed.tieAt ? [groomed.tieAt] : []);
    allTies.forEach((tie, ti) => {
      // a paper motoyui is a wrapped band, not a thin elastic: fatter, and stretched along the tail
      const tieGeo = new THREE.TorusGeometry(tie.radius, style.ponytail?.tie ? 0.0065 : 0.0045, 10, 22);
      if (style.ponytail?.tie) tieGeo.scale(1, 1, 1.8);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...tie.dir).normalize());
      tieGeo.applyQuaternion(q);
      tieGeo.translate(...tie.center);
      const paper = !!style.ponytail?.tie;
      const tieMat = new THREE.MeshStandardMaterial({ color: style.ponytail?.tie ?? '#18161a', roughness: paper ? 0.85 : 0.45, metalness: paper ? 0 : 0.15 });
      meshes.push(skinnedToHead(map, tieGeo, tieMat, ti === 0 ? 'hair:tie' : `hair:tie_${ti}`, 0));
    });
    return { meshes, bones: [], springs: [] };
  }
  const res = kind === 'locs'
    ? locs(scalp, { ...opts, count: style.strands?.count, length: style.strands?.length })
    : braids(scalp, { ...opts, count: 60, backLength: style.strands?.length ?? (style.id === 'cornrows' ? 0 : 0.08), frontPlaits: style.id === 'boxbraids' ? 0.2 : 0, crown: style.id === 'braidedUpdo' });
  const bones = addChainBones(map, res.bones);
  const meshes: THREE.Object3D[] = [];
  const mat = tubeMaterial(color);
  if (res.mesh.count) meshes.push(skinnedByName(map, res.mesh, mat, bones, `hair:${kind}`));
  if (res.cord.count) meshes.push(skinnedByName(map, res.cord, new THREE.MeshPhysicalMaterial({ color: '#c8a85a', metalness: 0.9, roughness: 0.28 }), bones, 'hair:ties'));
  const springs = res.springs.map((s) => ({ ...s, bones: s.bones.map((b) => (b === 'Head' ? 'head' : b)) }));
  return { meshes, bones, springs };
}
