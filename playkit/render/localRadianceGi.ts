// playkit/render/localRadianceGi.ts
//
// WebGPU glue for playkit/world/radiance/radianceMap.ts: a half-float texture of the map plus the TSL node that turns a pixel's world
// position into three GI multipliers (up, down, horizon). enhanceMaterialWithPlaykitGi applies them to the hemisphere colours when
// `gi.localRadiance` is set. One texture per material (WebGPU allows 16 per stage). The WebGL fallback is unchanged.

import * as THREE from 'three/webgpu';
import { abs, float, max, mix, positionWorld, smoothstep, texture, vec3 } from 'three/tsl';
import { frameUniform as uniform } from './frameUniform';
import type { RadianceMap } from '../world/radiance/radianceMap';

export interface LocalRadianceGi {
  /** (up, down, horizon) multipliers for the current pixel: 1 at the focus and outside the map */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  relNode(): any;
  /** push map changes to the GPU (cheap when nothing changed) */
  upload(): void;
  readonly map: RadianceMap;
}

export function createLocalRadianceGi(map: RadianceMap): LocalRadianceGi {
  const n = map.n, half = new Uint16Array(n * n * 4);
  const tex = new THREE.DataTexture(half, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;   // half floats filter everywhere; 32-bit floats need an optional WebGPU feature
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  let uploaded = -1;
  const uSize = uniform(map.size);
  const uCentre = uniform(new THREE.Vector2());
  const uFocus = uniform(new THREE.Vector3(1, 1, 1));
  const upload = () => {
    uCentre.value.set(map.centreX, map.centreZ);
    uFocus.value.set(map.focus[0], map.focus[1], map.focus[2]);
    if (uploaded === map.version) return;
    uploaded = map.version;
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(map.data[i]);
    tex.needsUpdate = true;
  };
  upload();
  return {
    map,
    upload,
    relNode() {
      const xz = positionWorld.xz;
      const d = xz.sub(uCentre), r = uSize.mul(0.5);
      // neutral before the toroidal wrap can show: full strength inside 70 % of the half-size, gone by 92 %
      const fade = float(1).sub(smoothstep(r.mul(0.7), r.mul(0.92), max(abs(d.x), abs(d.y))));
      const s = texture(tex, xz.div(uSize)).xyz;
      return mix(vec3(1, 1, 1), s.div(max(uFocus, vec3(0.05, 0.05, 0.05))), fade).clamp(0.25, 4);
    },
  };
}
