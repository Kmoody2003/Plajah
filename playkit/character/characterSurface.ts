import * as THREE from 'three/webgpu';
import { materialMetalness, materialRoughness, mx_noise_float, positionGeometry, varying } from 'three/tsl';
import { microdetailVisibility } from '../materials/microdetail';
import { asNodeMaterial } from './dqSkinning';

export type SurfaceTier = 'low' | 'intel' | 'high';

/** Apply once to a loaded template, before sharing materials across animated clones. */
export function characterSurface(source: THREE.Material, tier: SurfaceTier) {
  const std = source as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return source;
  for (const tex of new Set([std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap])) {
    if (tex && tier !== 'low') tex.anisotropy = Math.max(tex.anisotropy, tier === 'high' ? 8 : 4);
  }
  if (tier !== 'high' || !std.roughnessMap) return source;
  const mat = asNodeMaterial(source) as THREE.MeshStandardNodeMaterial;
  if (!mat.isNodeMaterial || mat.roughnessNode) return mat;
  // Bind space stays fixed through skinning and across UV seams. Reduce grain on polished metal.
  const rest = varying(positionGeometry);
  const grain = mx_noise_float(rest.mul(165)).mul(microdetailVisibility(rest, 165));
  const amplitude = (materialMetalness as unknown as THREE.Node<'float'>).mul(-0.055).add(0.085);
  mat.roughnessNode = (materialRoughness as unknown as THREE.Node<'float'>).add(grain.mul(amplitude)).clamp(0.045, 1);
  return mat;
}
