// Library pieces in Vesselbound: models from the Game Studio's asset library, handed over as bytes by the Studio
// (the game page can't read the library itself). Shared by the World view (studioMain.ts) and Play
// (projectHook.ts), so a piece sits, turns and scales the same in both.

import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Instance } from '../../../../services/gamestudio/schema';

const loader = new GLTFLoader();
const templates = new Map<string, Promise<THREE.Object3D>>();

/** Parse a model once per asset; every piece is a clone. */
export function libraryTemplate(assetId: string, glb: ArrayBuffer): Promise<THREE.Object3D> {
  let t = templates.get(assetId);
  if (!t) { t = loader.parseAsync(glb.slice(0), '').then(r => r.scene); templates.set(assetId, t); }
  return t;
}

/** A clone of the model at the instance's position, turn (degrees) and scale, tagged with its instance id. */
export function placeLibraryModel(template: THREE.Object3D, inst: Instance): THREE.Object3D {
  const model = template.clone(true);
  model.name = `library:${inst.id}`;
  model.position.set(inst.pos[0], inst.pos[1], inst.pos[2]);
  model.rotation.set(THREE.MathUtils.degToRad(inst.rot[0]), THREE.MathUtils.degToRad(inst.rot[1]), THREE.MathUtils.degToRad(inst.rot[2]));
  model.scale.set(inst.scale[0], inst.scale[1], inst.scale[2]);
  model.traverse(o => { o.userData.instanceId = inst.id; if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return model;
}
