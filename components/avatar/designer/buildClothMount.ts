/**
 * buildClothMount.ts — mounts settled Plajah Build XPBD sewing-pattern garments (`services/soft/drape/*`)
 * directly onto a rigged Three.js character (`bodyContract` or `forge58`) as live `THREE.SkinnedMesh`
 * pieces shaded with Plajah Build's procedural KES fabric PBR materials (`components/soft/drape/fabricTextures.ts`).
 *
 * One cloth system across Plajah Build, Character Rigger, Game Studio, and Era Clash 3D.
 */

import * as THREE from 'three';
import {
  exportClothSimGrid,
  settleCharacterBuildWardrobe,
  setupCharacterBuildWardrobe,
  transferBodySkinWeightsToCloth,
} from '../../../services/soft/drape/characterBridge';
import { materialFor, TILE_MM } from '../../soft/drape/fabricTextures';
import type { ClothSimSpec } from '../../../playkit/character/clothSim';
import type { PlajahCharacterDoc } from '../../../playkit/character/holisticRig';

export interface MountedBuildCloth {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  clothSpecs: ClothSimSpec[];
  backend: 'webgpu' | 'cpu';
  simMs: number;
  verts: number;
  tris: number;
  size: string;
  garmentCount: number;
  dispose(): void;
}

/** Compute bind-space positions of a SkinnedMesh with its current relative morph targets baked in. */
function morphedBindPositions(mesh: THREE.SkinnedMesh): Float32Array {
  const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const out = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    out[i * 3] = posAttr.getX(i);
    out[i * 3 + 1] = posAttr.getY(i);
    out[i * 3 + 2] = posAttr.getZ(i);
  }
  const morphs = mesh.geometry.morphAttributes.position;
  const infl = mesh.morphTargetInfluences;
  if (morphs && infl) {
    const relative = mesh.geometry.morphTargetsRelative !== false;
    for (let m = 0; m < morphs.length; m++) {
      const w = infl[m] ?? 0;
      if (Math.abs(w) < 1e-4) continue;
      const attr = morphs[m] as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        if (relative) {
          out[i * 3] += attr.getX(i) * w;
          out[i * 3 + 1] += attr.getY(i) * w;
          out[i * 3 + 2] += attr.getZ(i) * w;
        } else {
          out[i * 3] += (attr.getX(i) - posAttr.getX(i)) * w;
          out[i * 3 + 1] += (attr.getY(i) - posAttr.getY(i)) * w;
          out[i * 3 + 2] += (attr.getZ(i) - posAttr.getZ(i)) * w;
        }
      }
    }
  }
  return out;
}

/**
 * Draft, settle (WebGPU XPBD preferred, chunked CPU fallback), skin-transfer, and mount all Plajah Build
 * garments from `doc.wardrobe.garments` onto `root` / `bodyMesh`.
 */
export async function mountCharacterBuildCloth(
  doc: PlajahCharacterDoc,
  root: THREE.Object3D,
  bodyMesh: THREE.SkinnedMesh | null,
  opts: {
    seconds?: number;
    spacingMm?: number;
    preferWebGpu?: boolean;
    onProgress?: (pct: number) => void;
  } = {},
): Promise<MountedBuildCloth | null> {
  // Drape in T-pose so settled cloth vertices match the bodyContract SkinnedMesh bind pose 1:1
  // during skeleton skin-weight transfer (keeps sleeves cleanly aligned with arms when posed).
  const draped = setupCharacterBuildWardrobe(doc, {
    pose: 't-pose',
    spacingMm: opts.spacingMm ?? 26,
  });
  if (!draped) return null;

  const settled = await settleCharacterBuildWardrobe(draped, {
    seconds: opts.seconds ?? 0.85,
    preferWebGpu: opts.preferWebGpu ?? true,
    onProgress: opts.onProgress,
  });

  const { positions, uvs, indices, pieces } = settled.buffers;

  // Align settled cloth height to the live morphed body mesh so shoulders & waist match cleanly.
  let bodyPositions: Float32Array | null = null;
  let bodySkinIndices: ArrayLike<number> | null = null;
  let bodySkinWeights: ArrayLike<number> | null = null;

  if (bodyMesh) {
    bodyPositions = morphedBindPositions(bodyMesh);
    const si = bodyMesh.geometry.getAttribute('skinIndex');
    const sw = bodyMesh.geometry.getAttribute('skinWeight');
    if (si && sw) {
      bodySkinIndices = si.array as ArrayLike<number>;
      bodySkinWeights = sw.array as ArrayLike<number>;
    }
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < bodyPositions.length; i += 3) {
      const y = bodyPositions[i];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const actualH = maxY - minY;
    const drapedH = Math.max(0.5, draped.measures.height * 0.001);
    if (Number.isFinite(actualH) && actualH > 0.6) {
      const sy = Math.max(0.88, Math.min(1.12, actualH / drapedH));
      for (let i = 0; i < positions.length; i += 3) {
        positions[i + 1] = minY + positions[i + 1] * sy;
      }
    }
  }

  // Transfer skeleton skinning weights from the morphed body onto every cloth vertex.
  const skinTransfer =
    bodyPositions && bodySkinIndices && bodySkinWeights
      ? transferBodySkinWeightsToCloth(positions, bodyPositions, bodySkinIndices, bodySkinWeights)
      : null;

  const group = new THREE.Group();
  group.name = 'plajah_build_wardrobe';
  const meshes: THREE.Mesh[] = [];
  const materials: THREE.Material[] = [];

  for (const piece of pieces) {
    if (piece.vn <= 0 || piece.triCount <= 0) continue;

    // Build a compact per-piece BufferGeometry so each sewing panel gets its own KES fabric finish & UV tiling.
    const pos = new Float32Array(piece.vn * 3);
    const uv = new Float32Array(piece.vn * 2);
    const col = new Float32Array(piece.vn * 3);
    const c = new THREE.Color(piece.colour || '#b8a99a');
    const tileScale = 1000 / Math.max(4, TILE_MM[piece.finish] ?? 8); // metre UV -> tile repeats

    for (let i = 0; i < piece.vn; i++) {
      const srcV = piece.v0 + i;
      pos[i * 3] = positions[srcV * 3];
      pos[i * 3 + 1] = positions[srcV * 3 + 1];
      pos[i * 3 + 2] = positions[srcV * 3 + 2];
      uv[i * 2] = uvs[srcV * 2] * tileScale;
      uv[i * 2 + 1] = uvs[srcV * 2 + 1] * tileScale;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    const triIdx = new Uint32Array(piece.triCount);
    for (let t = 0; t < piece.triCount; t++) {
      const gIdx = indices[piece.triStart + t];
      triIdx[t] = Math.max(0, Math.min(piece.vn - 1, gIdx - piece.v0));
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setIndex(new THREE.BufferAttribute(triIdx, 1));
    geom.computeVertexNormals();

    const mat = materialFor(piece.finish);
    mat.name = `plajah_build_${piece.fabricId}_${piece.id}`;
    materials.push(mat);

    let mesh: THREE.Mesh;
    if (skinTransfer && bodyMesh?.skeleton) {
      const si = new Uint16Array(piece.vn * 4);
      const sw = new Float32Array(piece.vn * 4);
      for (let i = 0; i < piece.vn; i++) {
        const srcV = piece.v0 + i;
        for (let k = 0; k < 4; k++) {
          si[i * 4 + k] = skinTransfer.skinIndex[srcV * 4 + k];
          sw[i * 4 + k] = skinTransfer.skinWeight[srcV * 4 + k];
        }
      }
      geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      const sm = new THREE.SkinnedMesh(geom, mat);
      sm.bind(bodyMesh.skeleton, bodyMesh.bindMatrix);
      mesh = sm;
    } else {
      mesh = new THREE.Mesh(geom, mat);
    }

    mesh.name = `build_cloth:${piece.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
  }

  const parent = bodyMesh?.parent ?? root;
  parent.add(group);

  const primaryFabric = draped.fabrics[0];
  const clothSpecs: ClothSimSpec[] = primaryFabric
    ? [exportClothSimGrid(draped.setup.model, primaryFabric, { name: `plajah_build_${primaryFabric.id}` })]
    : [];

  return {
    group,
    meshes,
    clothSpecs,
    backend: settled.backend,
    simMs: settled.simMs,
    verts: draped.setup.model.n,
    tris: draped.setup.model.tris.length / 3,
    size: draped.size,
    garmentCount: draped.patterns.length,
    dispose() {
      group.parent?.remove(group);
      for (const m of meshes) m.geometry.dispose();
      // Preserve cached canvas normalMap textures from fabricTextures.ts; dispose only material instances.
      for (const mat of materials) mat.dispose();
    },
  };
}
