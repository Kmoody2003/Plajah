/**
 * exportGlb.ts — Three.js GLB / VRM-ready binary exporter for the Plajah Holistic Character Rigger.
 *
 * Packages the live character hierarchy (`sceneRoot`, including morphed body, hair, eyes, and any
 * mounted Plajah Build XPBD cloth `SkinnedMesh`es) into one binary `.glb` with embedded
 * `extras.plajahCharacter`, `extras.forge` (including `ClothSimSpec[]`), and `extras.vrmHumanoid`.
 */

import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  buildForgeExtrasPayload,
  buildVrmHumanoidExtension,
} from '../../../services/characterRigger/exportCharacter';
import type { ClothSimSpec } from '../../../playkit/character/clothSim';
import type { PlajahCharacterDoc } from '../../../playkit/character/holisticRig';

export interface HolisticGlbExportResult {
  blob: Blob;
  byteLength: number;
  filename: string;
}

/** Validate only meshes that GLTFExporter will visit. Never modify the live skin. */
export function checkExportSkin(root: THREE.Object3D): void {
  root.traverseVisible(node => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
    const label = mesh.name || 'Skinned mesh';
    if (!mesh.skeleton?.bones.length || !position || skinWeight?.itemSize !== 4 || skinIndex?.itemSize !== 4 ||
        skinWeight.count !== position.count || skinIndex.count !== position.count) {
      throw new Error(label + ' needs a skeleton and four weights and joint indices per vertex.');
    }
    for (let i = 0; i < position.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k), j = skinIndex.getComponent(i, k);
        if (!Number.isFinite(w) || w < 0 || !Number.isInteger(j) || j < 0 || j >= mesh.skeleton.bones.length)
          throw new Error(label + ' has an invalid bone influence at vertex ' + i);
        sum += w;
      }
      if (Math.abs(sum - 1) > 0.01) throw new Error(label + ' needs normalized weights at vertex ' + i);
    }
  });
}

/** Export the live character root as a self-contained binary GLB carrying Forge cloth & VRM metadata. */
export async function exportSceneToHolisticGlb(
  root: THREE.Object3D,
  doc: PlajahCharacterDoc,
  clothSpecs: readonly ClothSimSpec[] = [],
  ext: 'glb' | 'vrm' = 'glb',
): Promise<HolisticGlbExportResult> {
  checkExportSkin(root);
  const prevPlajah = root.userData.plajahCharacter;
  const prevForge = root.userData.forge;
  const prevVrm = root.userData.vrmHumanoid;

  root.userData.plajahCharacter = { ...doc, updatedAt: Date.now() };
  root.userData.forge = buildForgeExtrasPayload(doc, clothSpecs);
  root.userData.vrmHumanoid = buildVrmHumanoidExtension(doc);

  try {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(root, { binary: true });
    if (!(result instanceof ArrayBuffer)) {
      throw new Error('Expected binary ArrayBuffer from GLTFExporter');
    }
    const slug = (doc.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'character';
    const blob = new Blob([result], { type: 'model/gltf-binary' });
    return {
      blob,
      byteLength: result.byteLength,
      filename: `${slug}.${ext}`,
    };
  } finally {
    if (prevPlajah === undefined) delete root.userData.plajahCharacter;
    else root.userData.plajahCharacter = prevPlajah;
    if (prevForge === undefined) delete root.userData.forge;
    else root.userData.forge = prevForge;
    if (prevVrm === undefined) delete root.userData.vrmHumanoid;
    else root.userData.vrmHumanoid = prevVrm;
  }
}
