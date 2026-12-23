// The building surfaces drawn at real size by tools/arch/surfaces.py, the way Apex's subway station does its own: colour
// is the material's measured reflectance, the relief is a height in metres that the normals are worked out from, the
// roughness belongs to each stone, tile and board, and hollows lose the sky they cannot see. Nothing is lit in the picture.
//   <name>_a colour · <name>_n normal x, y + roughness · <name>_h height + sky seen from the hollow
import * as THREE from 'three/webgpu';
import { cameraPosition, dFdx, dFdy, float, max, mix, normalMap, positionWorld, smoothstep, sqrt, texture, uv, vec2, vec3 } from 'three/tsl';
import { detailOn, parallaxUv } from './core/materials';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Metres one repeat covers (u, v), and the depth in metres the height picture spans. */
export const BUILT = {
  ishigaki: { m: [5, 5], relief: 0.16 }, granite: { m: [1.2, 1.2], relief: 0.012 }, shikkui: { m: [2.4, 2.4], relief: 0.012 }, kawara: { m: [2, 2], relief: 0.11 },
  shitami: { m: [2, 2], relief: 0.03 }, timber: { m: [0.8, 1.6], relief: 0.012 }, hemp: { m: [0.5, 0.5], relief: 0.006 }, bronze: { m: [0.5, 0.5], relief: 0.004 },
} as const satisfies Record<string, { m: readonly [number, number]; relief: number }>;
export type Built = keyof typeof BUILT;
export interface BuiltOpts {
  /** Reflectance multiplied over the picture (linear). */ tint?: [number, number, number];
  rough?: number; metal?: number; bump?: number;
  /** Metres one unit of the mesh's uv covers (default 1). */ unit?: number;
  /** Size of the pattern against life (0.6: smaller stones). */ scale?: number;
  /** A finer surface laid over it close by, so a big stone has a face at arm's length. */ detail?: Built;
  side?: THREE.Side;
}
const loader = new THREE.TextureLoader(), cache = new Map<string, THREE.Texture>();
function picture(name: Built, f: 'a' | 'n' | 'h') {
  const k = `${name}_${f}`; let t = cache.get(k); if (t) return t;
  t = loader.load(`/games/era-clash/3d/assets/textures/built/${k}.webp`, undefined, undefined, () => console.warn('[built] missing surface', k));
  t.colorSpace = f === 'a' ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; cache.set(k, t); return t;
}
export function builtMaterial(name: Built, o: BuiltOpts = {}) {
  const B = BUILT[name], s = (o.unit ?? 1) / (o.scale ?? 1), m = new THREE.MeshStandardNodeMaterial({ side: o.side ?? THREE.FrontSide });
  const A = picture(name, 'a'), Nm = picture(name, 'n'), H = picture(name, 'h'), u0: N = uv().mul(vec2(s / B.m[0], s / B.m[1]));
  // relief deep enough to see is looked into, not painted on
  const deep = B.relief >= 0.03 && detailOn(), u: N = deep ? parallaxUv(u0, (q: N, gx: N, gy: N) => texture(H, q).grad(gx, gy).r, B.relief / B.m[0], name === 'ishigaki' ? 6 : 4) : u0;
  const at = (t: THREE.Texture): N => deep ? texture(t, u).grad(dFdx(u0), dFdy(u0)) : texture(t, u);
  const n: N = at(Nm), sky: N = at(H).g; let xy: N = n.xy.mul(2).sub(1).mul(o.bump ?? 1), rough: N = n.z, c: N = at(A).rgb;
  if (o.detail && detailOn()) {
    const D = BUILT[o.detail], q: N = uv().mul(vec2((o.unit ?? 1) / (D.m[0] * 0.8), (o.unit ?? 1) / (D.m[1] * 0.8))), near: N = smoothstep(14, 3, positionWorld.distance(cameraPosition));
    const d: N = texture(picture(o.detail, 'n'), q); xy = xy.add(d.xy.mul(2).sub(1).mul(near.mul(0.8)));
    c = c.mul(mix(float(1), (texture(picture(o.detail, 'a'), q) as N).g.div(0.3).clamp(0.5, 1.5), near.mul(0.55)));
  }
  m.colorNode = o.tint ? c.mul(vec3(...o.tint)) : c;
  m.roughnessNode = rough = rough.mul(o.rough ?? 1).clamp(0.05, 1); m.metalnessNode = float(o.metal ?? 0);
  m.normalNode = normalMap(vec3(xy.mul(0.5).add(0.5), sqrt(max(0.02, float(1).sub(xy.dot(xy)))).mul(0.5).add(0.5)) as N);
  m.aoNode = sky; m.name = `built:${name}`;
  return m;
}
/** What the timber picture (a neutral wood) is multiplied by. */
export const WOODS = {
  /** posts and beams under eaves, smoked and oiled */ aged: [0.125, 0.1, 0.078], /** decks, stakes, racks: bare and rained on */ bare: [0.42, 0.385, 0.335],
  /** bengara and vermilion over lacquer */ red: [0.42, 0.06, 0.032], /** new-cut poles */ pole: [0.62, 0.5, 0.36],
} satisfies Record<string, [number, number, number]>;
