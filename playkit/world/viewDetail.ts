/** Relative projected-detail cost for a horizontal camera view. Lower wins.
 * Preserve the contact zone around the camera for offscreen casters.
 * The view vector may include pitch, so looking straight down is isotropic.
 */
export function detailCost(d2: number, forwardDepth: number, contactRadius: number): number {
  if (d2 <= contactRadius * contactRadius) return d2;
  const d = Math.sqrt(d2);
  const alignment = Math.max(-1, Math.min(1, forwardDepth / d));
  return d2 - 0.55 * alignment * (d2 - contactRadius * contactRadius);
}

/** Split occlusion between residual pigment detail and indirect illumination.
 * Shared by GLSL and node materials. Open surfaces have unit visibility.
 */
export const surfaceVisibility = {
  masonry: { directFloor: 0.82, ambientFloor: 0.46 },
  canopy: { directFloor: 0.66, ambientFloor: 0.64 },
} as const;
