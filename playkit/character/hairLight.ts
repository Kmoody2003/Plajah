// playkit/character/hairLight.ts
// Hair lit by the lights that are really there.
//
// A strand is a clear, tinted cylinder covered in scales, and light leaves it three ways (Marschner): off the surface, white, tilted toward the root; in,
// off the back wall and out again, tinted twice, tilted toward the tip; and straight through, which is what makes hair burn at its edge with the sun
// behind it. Each depends on the angle to the strand, not to a surface. Playkit's hair had these, but for three lights fixed to the camera: it shone as
// brightly in a tunnel as in the sun. Here every light in the scene gets them, with its own colour and its own shadow.
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, dot, float, length, max, mix, modelViewMatrix, normalView, normalize, positionView, positionViewDirection, pow, property, sign, smoothstep, sqrt, step, uniform, uv, vec3, vec4 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const diffuseContribution = property('vec3', 'DiffuseContribution') as N;

/** 1 the scene's own lights, 0 the three fixed ones as before */
export const hairLightAmount = uniform(1);

/** which way the strands run at this pixel, in view space, after every bone and spring: root to tip (`uv.y` grows that way) */
export function strandView(): N {
  const u: N = uv(), dPdx: N = positionView.dFdx(), dPdy: N = positionView.dFdy(), ux: N = u.dFdx(), uy: N = u.dFdy();
  const bv: N = dPdy.mul(ux.x).sub(dPdx.mul(uy.x)).mul(sign(ux.x.mul(uy.y).sub(ux.y.mul(uy.x)).add(1e-7)));
  const raw: N = attribute('aHairTangent', 'vec3'), own: N = normalize(modelViewMatrix.mul(vec4(mix(vec3(0, -1, 0), raw, step(0.1, length(raw))), 0.0)).xyz);
  return normalize(mix(own, normalize(bv.add(own.mul(1e-5))), step(1e-5, length(bv))));
}

/** `prop`: the strand picture (x a strand's own tilt, z how proud of its clump it lies); `once`, `twice`: the colour light takes passing through, and in and back */
export function lightAsHair(mat: THREE.MeshPhysicalNodeMaterial, opts: { prop: N; once: N; twice: N }): void {
  const own = (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel.bind(mat), T: N = strandView().toVar();
  (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel = (builder) => {
    const model = own(builder), direct = model.direct.bind(model);
    model.direct = (input: { lightDirection: N; lightColor: N; reflectedLight: N }, b: unknown): void => {
      const L = input.lightDirection, V: N = positionViewDirection, n: N = normalView, out = input.reflectedLight, had = { d: out.directDiffuse.toVar(), s: out.directSpecular.toVar() };
      direct(input, b);
      const tilt: N = opts.prop.x.sub(0.5).mul(0.3), H: N = normalize(L.add(V)), nl: N = dot(n, L), sinTL: N = sqrt(max(float(1).sub(dot(T, L).mul(dot(T, L))), 0.0));
      const lobe = (shift: N, sharp: number): N => { const t: N = dot(normalize(T.add(n.mul(shift))), H); return pow(sqrt(max(float(1).sub(t.mul(t)), 0.0)), sharp).mul(smoothstep(-0.85, 0.15, t)); };
      const facing: N = smoothstep(-0.25, 0.6, nl), depth: N = float(0.42).add(opts.prop.z.mul(0.58));
      const first: N = lobe(float(-0.085).add(tilt), 90).mul(0.045).mul(facing);
      const second: N = lobe(float(0.145).add(tilt.mul(1.35)), 22).mul(0.17).mul(facing);
      const edge: N = pow(float(1).sub(clamp(abs(dot(n, V)), 0.0, 1.0)), 2.0), through: N = pow(clamp(dot(V, L.negate()), 0.0, 1.0), 3.0).mul(sinTL).mul(edge.mul(0.97).add(0.03)).mul(0.4);      // only at the outline: elsewhere there is a head behind it
      const shine: N = vec3(first).add(opts.twice.mul(second)).add(opts.once.mul(through)).mul(depth);
      // under the shine, light passed from strand to strand: soft round the head, and least where the strand points at the light
      const body: N = clamp(nl.add(0.4).div(1.4), 0.0, 1.0).mul(sinTL.mul(0.75).add(0.25));
      // and what has gone through so many strands that it no longer has a direction: it reaches round to the far side and is the reason dark hair is brown there, not black
      const lost: N = opts.once.mul(clamp(nl.add(0.8).div(1.8), 0.0, 1.0).pow(1.5)).mul(opts.prop.z.mul(0.6).add(0.4)).mul(0.22);
      out.directDiffuse.assign(mix(out.directDiffuse, had.d.add(input.lightColor.mul(diffuseContribution.mul(body).add(lost)).div(Math.PI)), hairLightAmount));
      out.directSpecular.assign(mix(out.directSpecular, had.s.add(input.lightColor.mul(shine)), hairLightAmount));
    };
    return model;
  };
}
