// playkit/render/softSun.ts
//
// The sun is about half a degree wide, so a shadow's edge softens with the distance to what throws it: about 9 mm for each metre. A kerb's shadow is
// crisp, a tree's a hand wide, a tower's top blurs over most of a metre. The filter first looks round the point for what stands in the way and how far
// off it is, then blurs by that much. It replaces three's PCF filter on each cascade (csmShadows.ts); the Plajah renderer has the same in WGSL
// (world/pjworld/shaders.ts, softMap): change one, change the other.
//
// The blur is wide enough for a sloping surface to shade itself, so the compared depth follows the surface's own plane.
import * as THREE from 'three/webgpu';
import { float, interleavedGradientNoise, ivec2, max, min, normalWorldGeometry, reference, renderGroup, screenCoordinate, select, texture, textureLoad, uniform, vec2, vec3 } from 'three/tsl';
import { SOFT_LOOKS, SOFT_REACH, SOFT_TAPS, SUN_WIDTH } from './sunWidth';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const GOLDEN = 2.399963229728653;

/** a cascade's `shadow.filterNode` */
export function softSunFilter(shadow: THREE.DirectionalLightShadow, reversed: boolean): (inputs: { depthTexture: THREE.DepthTexture; shadowCoord: N }) => N {
  // the rows of the shadow matrix over their squared lengths turn a world normal into the shadow map's own space; scale = map widths per metre, metres per unit of depth
  const rows = [0, 1, 2].map(() => (uniform(new THREE.Vector3()) as N).setGroup(renderGroup));
  const scale = (uniform(new THREE.Vector2()) as N).setGroup(renderGroup).onRenderUpdate((_f: N, self: N) => {
    const e = shadow.matrix.elements, len: number[] = [];
    for (let r = 0; r < 3; r++) { const v = rows[r].value.set(e[r], e[4 + r], e[8 + r]) as THREE.Vector3; len.push(v.length() || 1); v.multiplyScalar(1 / (len[r] * len[r])); }
    return self.value.set(len[0], 1 / len[2]);
  });
  return ({ depthTexture, shadowCoord }) => {
    const size = (reference as N)('mapSize', 'vec2', shadow).setGroup(renderGroup), radius = (reference as N)('radius', 'float', shadow).setGroup(renderGroup);
    const phi = (interleavedGradientNoise as N)(screenCoordinate.xy).mul(6.28318530718).toVar();
    const n = vec3(rows[0].dot(normalWorldGeometry), rows[1].dot(normalWorldGeometry), rows[2].dot(normalWorldGeometry)).toVar() as N;
    const steep = float(4).div(scale.x.mul(scale.y)), c = select(n.z.abs().lessThan(1e-4), float(1e-4), n.z);
    const plane = vec2(n.x.div(c).negate(), n.y.div(c)).clamp(steep.negate(), steep).toVar() as N;       // the map's y runs down
    const spot = (i: number, of: number): N => { const a = phi.add(i * GOLDEN); return vec2(a.cos(), a.sin()).mul(Math.sqrt((i + 0.5) / of)); };
    const reach = scale.x.mul(SOFT_REACH);
    let sum: N = float(0), hits: N = float(0);
    for (let i = 0; i < SOFT_LOOKS; i++) {
      const o = spot(i, SOFT_LOOKS).mul(reach), d = (textureLoad as N)(depthTexture, ivec2(shadowCoord.xy.add(o).clamp(0, 0.99999).mul(size)), 0).r;
      const z = shadowCoord.z.add(o.dot(plane)), gap = (reversed ? d.sub(z) : z.sub(d)).mul(scale.y).toVar(), hit = select(gap.greaterThan(0.05), float(1), float(0)).toVar();
      sum = sum.add(gap.mul(hit)); hits = hits.add(hit);
    }
    const far = sum.div(max(hits, 1)), blur = max(radius.div(size.x), min(far.mul(SUN_WIDTH / 2), SOFT_REACH).mul(scale.x)).toVar();
    let lit: N = float(0);
    for (let i = 0; i < SOFT_TAPS; i++) { const o = spot(i, SOFT_TAPS).mul(blur).toVar(); lit = lit.add((texture(depthTexture, shadowCoord.xy.add(o)) as N).compare(shadowCoord.z.add(o.dot(plane)))); }
    return lit.div(SOFT_TAPS);
  };
}
