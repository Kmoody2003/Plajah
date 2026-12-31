// playkit/character/skinLight.ts
// How light behaves on living skin, for three's WebGPU materials.
//
// Light enters skin, wanders and comes out somewhere else, red the furthest: 3-4 mm, against a fraction of a millimetre for blue. So the edge of a
// shadow on a face is not grey but warm and soft, softest where the flesh turns tightly (a nostril, an ear), and a pore that is sharp in the shine is
// nearly gone in the colour underneath. Both are measured facts, and both are cheap to have:
//  - the falloff from lit to unlit is worked out once, for every tightness of curve, from the measured spread of light in skin (the sum of six Gaussians
//    of d'Eon and Luebke, integrated round a ring as Penner does), into one 64 x 16 picture;
//  - each colour reads it with its own normal: red with the smooth one of the face, blue mostly with the one that has the pores.
// On top, skin's shine is two layers, not one (a tight oily one over a broad dull one), and the down on a cheek catches light at grazing angles.
import * as THREE from 'three/webgpu';
import { BRDF_GGX, clamp, dot, float, max, mix, normalView, normalViewGeometry, normalize, positionViewDirection, pow, property, roughness, sheen, sheenRoughness, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** variance in mm², and how much of each colour it carries */
const SPREAD: [number, [number, number, number]][] = [
  [0.0064, [0.233, 0.455, 0.649]], [0.0484, [0.1, 0.336, 0.344]], [0.187, [0.118, 0.198, 0]], [0.567, [0.113, 0.007, 0.007]], [1.99, [0.358, 0.004, 0]], [7.41, [0.078, 0, 0]],
];
/** light coming back from skin curved at `radius` mm where the sun stands `angle` radians off its normal: 1 facing it on a flat cheek */
export function skinFalloff(angle: number, radius: number, steps = 96): [number, number, number] {
  const sum = [0, 0, 0], all = [0, 0, 0];
  // (the narrowest Gaussian is 0.08 mm: even steps round a 100 mm ring would jump over it, so the steps crowd toward the middle)
  for (let i = -steps; i <= steps; i++) {
    const u = i / steps, x = Math.PI * u * u * u, w = 3 * u * u + 1e-9, d = 2 * radius * Math.sin(Math.abs(x) / 2), lit = Math.max(0, Math.cos(angle + x));
    for (const [v, c] of SPREAD) { const g = Math.exp(-d * d / (2 * v)) / (2 * Math.PI * v) * w; for (let k = 0; k < 3; k++) { all[k] += g * c[k]; sum[k] += g * c[k] * lit; } }
  }
  return [sum[0] / all[0], sum[1] / all[1], sum[2] / all[2]];
}
/** the surface's colour less its metal, as three's own light reads it (not among its exports) */
const diffuseContribution = property('vec3', 'DiffuseContribution') as N;
const W = 64, H = 16, TIGHT = 1 / 4, FLAT = 1 / 120;                             // across: cosine -1..1; down: curvature from 1/120 to 1/4 per mm, square root spaced
let lut: THREE.DataTexture | null = null;
function falloffTexture(): THREE.DataTexture {
  if (lut) return lut;
  const px = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < H; j++) { const s = j / (H - 1), r = 1 / (FLAT + (TIGHT - FLAT) * s * s); for (let i = 0; i < W; i++) { const c = skinFalloff(Math.acos(i / (W - 1) * 2 - 1), r, 64), o = (j * W + i) * 4; px[o] = half(c[0]); px[o + 1] = half(c[1]); px[o + 2] = half(c[2]); px[o + 3] = half(1); } }
  lut = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.HalfFloatType); lut.magFilter = lut.minFilter = THREE.LinearFilter; lut.generateMipmaps = false; lut.needsUpdate = true; lut.name = 'skin-falloff';
  return lut;
}

/** the share of light a sheen layer keeps for itself, as three reckons it (PhysicalLightingModel's IBLSheenBRDF, not among its exports) */
function sheenShare(cosine: N): N {
  const r: N = sheenRoughness, r2: N = r.mul(r), inv: N = r.add(0.1).reciprocal();
  const a: N = float(-1.9362).add(r.mul(1.0678)).add(r2.mul(0.4573)).sub(inv.mul(0.8469)), b: N = float(-0.6014).add(r.mul(0.5538)).sub(r2.mul(0.467)).sub(inv.mul(0.1255));
  return clamp(a.mul(clamp(cosine, 0.0, 1.0)).add(b).exp(), 0.0, 1.0);
}

/** 1 as above, 0 three's own light: for comparing, and for a game to ease it out far from the camera */
export const skinLightAmount = uniform(1);

/**
 * Light `mat` as skin. `curve`: how tightly the flesh turns, 1/mm, as a node (a brow 1/80, a nose 1/11, a lip 1/8); `skin`: 1 on skin, 0 on what is not (teeth);
 * `down`: how much fine hair catches the light.
 */
export function lightAsSkin(mat: THREE.MeshPhysicalNodeMaterial, opts: { curve: N; skin?: N; down?: N }): void {
  const own = (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel.bind(mat), tex = falloffTexture();
  const on: N = (opts.skin ?? float(1)).mul(skinLightAmount), row: N = clamp(opts.curve.sub(FLAT).div(TIGHT - FLAT), 0.0, 1.0).sqrt().mul((H - 1) / H).add(0.5 / H);
  (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel = (builder) => {
    const model = own(builder), direct = model.direct.bind(model);
    model.direct = (input: { lightDirection: N; lightColor: N; reflectedLight: N }, b: unknown): void => {
      const out = input.reflectedLight, shone: N = out.directSpecular.toVar();
      const more = [model.clearcoatSpecularDirect, model.sheenSpecularDirect].filter(Boolean).map((v: N) => [v, v.toVar()] as const);   // the wet film and the sheen, where the material has them
      direct(input, b);
      const L = input.lightDirection, smooth: N = normalViewGeometry, fine: N = normalView, was: N = clamp(dot(fine, L), 0.0, 1.0);
      const read = (k: number): N => texture(tex, vec2(dot(normalize(mix(fine, smooth, k)), L).mul(0.5).add(0.5).mul((W - 1) / W).add(0.5 / W), row)).level(float(0));
      const lit: N = vec3(read(0.9).r, read(0.6).g, read(0.3).b);
      // (three's own light has already given up what its sheen takes: what is taken back out here must be the same, or a face loses light it never had)
      const kept: N = model.sheen === true ? float(1).sub(max((sheen as N).r, max((sheen as N).g, (sheen as N).b)).mul(max(sheenShare(dot(fine, positionViewDirection)), sheenShare(dot(fine, L))))) : float(1);
      input.reflectedLight.directDiffuse.addAssign(input.lightColor.mul(diffuseContribution).mul(lit.sub(was)).mul(kept).mul(on).div(Math.PI));
      // Energy-conserving dual-lobe dermal specular (tight oil lobe + broad velvety lobe; total <= 0.72 so sunlit skin never looks plastic!)
      const broad: N = BRDF_GGX({ lightDirection: L, f0: vec3(0.024), f90: float(0.85), roughness: clamp((roughness as N).mul(1.65), 0.35, 1.0) } as never);
      // a face's own shadow falls a whole triangle at a time, right where light grazes and shine is strongest: a saw's edge of glare down a forehead.
      // Shine is gone before the shadow line, as it is on real skin, whose roughness shades itself there
      const clear: N = smoothstep(0.08, 0.55, dot(smooth, L));
      out.directSpecular.assign(mix(out.directSpecular, shone.add(out.directSpecular.sub(shone).mul(0.44).mul(clear)).add(input.lightColor.mul(was).mul(broad).mul(0.26).mul(clear)), on));
      for (const [now, was0] of more) now.assign(mix(now, was0.add(now.sub(was0).mul(clear)), on));
      const graze: N = pow(float(1).sub(clamp(dot(smooth, positionViewDirection), 0.0, 1.0)), 4.0);
      input.reflectedLight.directDiffuse.addAssign(input.lightColor.mul(max(lit.g, 0.0)).mul(graze).mul(on).mul(opts.down ?? float(0)).mul(vec3(0.05, 0.045, 0.04)));
    };
    return model;
  };
}
