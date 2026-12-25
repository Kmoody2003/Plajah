// Paint and flush covers on a road: crosswalks, stop lines, lane lines, manhole lids, gutter grates.
//
// A marking modelled as its own mesh sits a few centimetres over the road, plus a polygon offset so the two don't flicker. If it writes that depth,
// everything that reads the depth buffer (ambient occlusion, screen-space contact shadows) sees a raised slab and draws a dark edge round it: the
// paint looks like floating geometry. So a marking tests depth but never writes it, and is drawn after the ordinary opaque geometry, whose depth
// (the road's) stays in the buffer.
//
//   group.add(asGroundPaint(new THREE.Mesh(geo, paintMaterial)));
//   im.setMatrixAt(i, layOnGround(ground, x, z, yaw, width, length, 0.03));   // a unit XZ plane, tilted to the road under it

import * as THREE from 'three';

/** after every ordinary opaque mesh (0) and the few ordered ones; transparent objects are drawn later still */
export const GROUND_PAINT_ORDER = 12;

/** Mark a mesh as paint. Its material must belong to paint only: it stops writing depth. */
export function asGroundPaint<T extends THREE.Mesh>(mesh: T): T {
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.depthWrite = false;
  mesh.renderOrder = GROUND_PAINT_ORDER;
  mesh.castShadow = false;
  return mesh;
}

/** steeper than any street: a sample that caught a kerb or a wall, not the road's own grade */
const MAX_SLOPE = 0.2;
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();

/**
 * Matrix that lays a unit plane in XZ on the ground at (x, z): `w` metres along its local x, `l` along its local z, turned by `yaw` about up, tilted
 * to the slope under it both ways and held `lift` over it. The outline seen from above stays exactly w by l.
 */
export function layOnGround(ground: (x: number, z: number) => number, x: number, z: number, yaw: number, w: number, l: number, lift: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2, hl = l / 2;
  const x0 = ground(x - c * hw, z + s * hw), x1 = ground(x + c * hw, z - s * hw), z0 = ground(x - s * hl, z - c * hl), z1 = ground(x + s * hl, z + c * hl);
  const slope = (a: number, b: number, d: number): number => Math.max(-MAX_SLOPE, Math.min(MAX_SLOPE, (b - a) / Math.max(d, 1e-3)));
  X.set(c, slope(x0, x1, w), -s); Z.set(s, slope(z0, z1, l), c);
  Y.crossVectors(Z, X).normalize();
  // Height from the two ends of the long side, not the middle: pieces laid end to end then sample the same point where they meet and join without a step.
  // (Ends too far apart for a road mean one of them caught a kerb: then the middle is the road.)
  const [a, b, d] = l >= w ? [z0, z1, l] : [x0, x1, w], y = Math.abs(b - a) > MAX_SLOPE * d ? ground(x, z) : (a + b) / 2;
  return out.makeBasis(X.multiplyScalar(w), Y, Z.multiplyScalar(l)).setPosition(x, y + lift, z);
}
