// The TSL detail layer for the part materials, for games on three/webgpu. Every look is a few ALU ops on
// existing attributes: no textures, no per-pixel noise (game_dev_canon: iGPUs are pixel-bound).
//   runePulse — glyph inlays breathe (sin of time), so they read as alive without a bloom pass
//   grain     — wood / bone: fine streaks along the part's length through roughness
//   hammered  — metal: soft facets through roughness from the UVs
//   weave     — leather / cloth wrap: a crossing weave in the colour
import * as THREE from 'three/webgpu';
import { color, float, sin, time, uv, positionLocal, mix, abs, fract } from 'three/tsl';
import { defaultMaterial } from './three';
import type { PartMaterial } from './materials';

export function tslMaterial(m: PartMaterial): THREE.MeshStandardNodeMaterial {
  const mat = defaultMaterial(m, THREE) as THREE.MeshStandardNodeMaterial;
  const rough = float(m.roughness);
  switch (m.look) {
    case 'runePulse':
      if ((m.emissiveIntensity ?? 0) > 0) mat.emissiveNode = color(m.emissive ?? m.color).mul(float(m.emissiveIntensity ?? 1).mul(sin(time.mul(2.4)).mul(0.22).add(0.85)));
      break;
    case 'grain':
      mat.roughnessNode = rough.add(sin(positionLocal.y.mul(220).add(sin(positionLocal.x.mul(37)).mul(3))).mul(0.06));
      break;
    case 'hammered': {
      const f = fract(uv().mul(46));
      mat.roughnessNode = rough.add(abs(f.x.sub(0.5)).add(abs(f.y.sub(0.5))).mul(0.12)).sub(0.05);
      break;
    }
    case 'weave': {
      const w = sin(uv().x.mul(420)).mul(sin(uv().y.mul(420)));
      mat.colorNode = mix(color(m.color).mul(0.82), color(m.color), w.mul(0.5).add(0.5));
      break;
    }
    default: break;
  }
  return mat;
}
