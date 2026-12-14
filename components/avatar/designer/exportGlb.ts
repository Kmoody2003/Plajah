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

/** Export the live character root as a self-contained binary GLB carrying Forge cloth & VRM metadata. */
export async function exportSceneToHolisticGlb(
  root: THREE.Object3D,
  doc: PlajahCharacterDoc,
  clothSpecs: readonly ClothSimSpec[] = [],
  ext: 'glb' | 'vrm' = 'glb',
): Promise<HolisticGlbExportResult> {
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
