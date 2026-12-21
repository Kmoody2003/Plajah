import * as THREE from 'three/webgpu';
import { characterSurface, type SurfaceTier } from '../../../playkit/character/characterSurface';

let tier: SurfaceTier = 'high'; // standalone inspection labs
export function setCastQuality(profile: SurfaceTier) { tier = profile; }

export function finishCastMesh(mesh: THREE.Mesh) {
  const finish = (m: THREE.Material) => characterSurface(m, tier);
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(finish) : finish(mesh.material);
  mesh.castShadow = true;
  mesh.receiveShadow = tier !== 'low';
}

export function wildlifeSurface(std: THREE.MeshStandardMaterial, wasp = false, glow = 1.6) {
  // Preserve glTF packed channels, normal scale, cutouts and tint under custom motion/glow nodes.
  const mat = new THREE.MeshStandardNodeMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(mat, std);
  mat.side = THREE.DoubleSide;
  if (wasp) mat.alphaTest = Math.max(mat.alphaTest, 0.3);
  if (mat.emissiveMap) mat.emissiveIntensity = glow;
  characterSurface(mat, tier);
  return mat;
}
