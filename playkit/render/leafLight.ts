// playkit/render/leafLight.ts
// How light behaves on a living leaf, for three's WebGPU materials. One model for trees, shrubs, grass and petals.
//
// A leaf is a thin wet layer full of pigment under a clear skin. The skin mirrors some three or four hundredths of the light, white. The rest goes in,
// is scattered about, and what the pigment leaves of it comes out again, about as much through the back as through the front. So:
//  - the light that comes through has the leaf's colour without the skin's white in it: yellower and deeper than the leaf seen from the front;
//  - it is there only where a light really reaches the other side. It is worked out inside the lighting, light by light and after the shadows, so a leaf in
//    the shade of a wall does not glow, and a street lamp behind a hedge does shine through it;
//  - thick leaves, needles and veins let little through; a leaf with water in it a little more.
// No more light leaves a leaf than fell on it.
import * as THREE from 'three/webgpu';
import { clamp, dot, exp, float, max, mix, normalView, normalWorld, positionViewDirection, positionWorld, property, smoothstep, uniform, vec3 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type RGB = [number, number, number];

/** the share of light the leaf's clear skin sends back, uncoloured */
const SKIN = 0.035;
/** how much of what comes back out does so through the far side, in an ordinary leaf (thickness 1), against the near one */
const THROUGH = 1.25;
/** how fast a thicker leaf shuts */
const SHUT = 1.4;

/** the light through a leaf of this colour, of 1 that fell on it. The same sum as `through` below, for tests and tools */
export function leafThrough(colour: RGB, thick = 1, vein = 0, wet = 0): RGB {
  const k = THROUGH * Math.exp(-(thick - 1) * SHUT) * (1 - 0.65 * vein) * (1 + 0.2 * wet);
  return colour.map((r) => Math.min(Math.max(r - SKIN, r * 0.12) * k, 1) * (1 - r)) as RGB;
}
function through(colour: N, thick: N, vein: N, wet: N): N {
  const k: N = exp(thick.sub(1).mul(-SHUT)).mul(THROUGH).mul(float(1).sub(vein.mul(0.65))).mul(float(1).add(wet.mul(0.2)));
  return clamp(max(colour.sub(SKIN), colour.mul(0.12)).mul(k), 0.0, 1.0).mul(vec3(1).sub(colour));
}

/** 1 as above, 0 three's own light alone: for comparing */
export const leafLightAmount = uniform(1);

export interface LeafLight {
  /** the leaf's own colour, before any shade is painted into it */
  colour: N;
  /** 0..1: how much light finds its way to this leaf past the plant's other leaves, where shadows are too coarse to tell */
  open?: N;
  /** 1 a broad leaf, 0.6 a petal or young grass, 2 and more a needle or a whole crown on one card */
  thick?: N;
  /** 1 on a vein */
  vein?: N;
  /** 0..1 */
  wet?: N;
  /** the leaf's flat side toward the eye, in view space, when the material leans its normal some other way */
  side?: N;
  /** toward the sun, in the world: a leaf lit from behind is then not taken for its own shadow */
  sun?: N;
  /** light from the ground and from the sky that falls on a surface facing them; it comes through too */
  sky?: { up: N; down: N };
}

/** Light `mat` as a leaf. Its colour, roughness and normal stay its own. */
export function lightAsLeaf(mat: THREE.MeshStandardNodeMaterial, leaf: LeafLight): void {
  const own = (mat as N).setupLightingModel.bind(mat);
  const passed = property('vec3', 'LeafThrough') as N;
  // Shadows are looked up a little to the side the surface faces. A leaf seen against the light faces away from it, and would stand in its own shadow: step to the lit side
  if (leaf.sun) {
    const behind: N = smoothstep(0.0, 0.12, dot(normalWorld, leaf.sun).negate());
    mat.receivedShadowPositionNode = positionWorld.add(leaf.sun.mul(0.2).sub((normalWorld as N).mul(0.6)).mul(behind));
  }
  (mat as N).setupLightingModel = (builder: unknown) => {
    const model = own(builder), start = model.start.bind(model), direct = model.direct.bind(model), indirect = model.indirectDiffuse.bind(model);
    model.start = (b: unknown): void => {
      passed.assign(through(leaf.colour, leaf.thick ?? float(1), leaf.vein ?? float(0), leaf.wet ?? float(0)).mul(leaf.open ?? float(1)).mul(leafLightAmount)); start(b);   // (every light is reckoned inside start)
    };
    model.direct = (input: { lightDirection: N; lightColor: N; reflectedLight: N }, b: unknown): void => {
      direct(input, b);
      const L = input.lightDirection, far: N = clamp(dot(leaf.side ?? normalView, L).negate(), 0.0, 1.0);
      // most of it spreads evenly; some keeps its way, so a leaf is brightest when the light stands right behind it (over all directions 0.7 + 0.9 / 3 = 1: no more than came through)
      const on: N = clamp(dot(positionViewDirection, L).negate(), 0.0, 1.0), on2: N = on.mul(on), way: N = mix(float(0.7), float(1.6), on2.mul(on2));
      input.reflectedLight.directDiffuse.addAssign(input.lightColor.mul(passed).mul(far).mul(way).div(Math.PI));
    };
    model.indirectDiffuse = (b: { context: { reflectedLight: N } }): void => {
      indirect(b); if (!leaf.sky) return;
      const up: N = normalWorld.y.mul(-0.5).add(0.5);                             // (the far side's share of sky)
      b.context.reflectedLight.indirectDiffuse.addAssign(mix(leaf.sky.down, leaf.sky.up, up).mul(passed));
    };
    return model;
  };
}
