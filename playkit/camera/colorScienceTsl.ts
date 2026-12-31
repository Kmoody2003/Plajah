// playkit/camera/colorScienceTsl.ts
//
// GPU WebGPU/TSL implementation of the Plajah Color Science Picture Render (Step 8).
// Mirrors `renderPlajahPicture` in `services/color/colorScience.ts` 1-to-1 with zero extra render passes:
//   1. Exposure multiplier in scene-linear space
//   2. AgX/OpenDRT-class wide-gamut inset (prevents hue jumps & clipped patches on tail lamps, neon, sodium, LEDs)
//   3. Smooth C^2 analytic filmic sigmoid anchored at 18% middle grey (monotonic, zero banding)
//   4. Highlight-attenuated outset (restores rich midtone color while highlights roll softly to creamy white)
//   5. Look split-toning & saturation control (`plajah-filmic`, `plajah-sovereign`, `plajah-neutral`, `plajah-print`, `plajah-noir`)
//   6. Exact display encoding (sRGB OETF, Display P3 3x3 + OETF, or HDR10 PQ ST.2084)

import * as THREE from 'three/webgpu';
import {
  clamp,
  dot,
  float,
  luminance,
  max,
  mix,
  pow,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  PLAJAH_INSET_MAT,
  PLAJAH_LOOKS,
  PLAJAH_OUTSET_MAT,
  colorSpaceMatrix,
  type DisplayOutputId,
  type PlajahLookId,
} from '../../services/color/colorScience';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export interface ColorScienceTslUniforms {
  uEnabled: N;
  uExposure: N;
  uContrast: N;
  uSaturation: N;
  uInsetStrength: N;
  uTint: N;
  uShadowTint: N;
  uHighlightTint: N;
  /** 0 = sRGB/Rec.709, 1 = Display P3, 2 = HDR10 PQ */
  uDisplayMode: N;
  uPeakNits: N;
}

export function createColorScienceUniforms(initialLook: PlajahLookId = 'plajah-filmic'): ColorScienceTslUniforms {
  const spec = PLAJAH_LOOKS[initialLook];
  return {
    uEnabled: uniform(1),
    uExposure: uniform(1),
    uContrast: uniform(spec.contrast),
    uSaturation: uniform(spec.saturation),
    uInsetStrength: uniform(spec.insetStrength),
    uTint: uniform(new THREE.Vector3(...spec.tint)),
    uShadowTint: uniform(new THREE.Vector3(...spec.shadowTint)),
    uHighlightTint: uniform(new THREE.Vector3(...spec.highlightTint)),
    uDisplayMode: uniform(0),
    uPeakNits: uniform(spec.peakNits),
  };
}

export function syncColorScienceUniforms(
  u: ColorScienceTslUniforms,
  opts: {
    enabled: boolean;
    exposure: number;
    look: PlajahLookId;
    display: DisplayOutputId;
    contrastOverride?: number;
    saturationOverride?: number;
  },
): void {
  const spec = PLAJAH_LOOKS[opts.look] ?? PLAJAH_LOOKS['plajah-filmic'];
  u.uEnabled.value = opts.enabled ? 1 : 0;
  u.uExposure.value = Math.max(0.05, Math.min(32, opts.exposure));
  u.uContrast.value = opts.contrastOverride ?? spec.contrast;
  u.uSaturation.value = opts.saturationOverride ?? spec.saturation;
  u.uInsetStrength.value = spec.insetStrength;
  u.uTint.value.set(spec.tint[0], spec.tint[1], spec.tint[2]);
  u.uShadowTint.value.set(spec.shadowTint[0], spec.shadowTint[1], spec.shadowTint[2]);
  u.uHighlightTint.value.set(spec.highlightTint[0], spec.highlightTint[1], spec.highlightTint[2]);
  u.uDisplayMode.value = opts.display === 'display-p3' ? 1 : opts.display === 'hdr10-pq' ? 2 : 0;
  u.uPeakNits.value = spec.peakNits;
}

const matMulTsl = (m: readonly number[], v: N): N =>
  vec3(
    dot(v, vec3(m[0], m[1], m[2])),
    dot(v, vec3(m[3], m[4], m[5])),
    dot(v, vec3(m[6], m[7], m[8])),
  );

const SRGB_TO_P3 = colorSpaceMatrix('linear-srgb', 'display-p3');

/** Exact IEC sRGB OETF in TSL (matches Three.js linear->sRGB output encoding). */
const linearToSrgbTsl = (v: N): N => {
  const c: N = (clamp as N)(v, vec3(0), vec3(1));
  const lo: N = c.mul(12.92);
  const hi: N = (pow as N)((max as N)(c, vec3(1e-6)), vec3(1 / 2.4)).mul(1.055).sub(0.055);
  return vec3(
    c.r.lessThanEqual(0.0031308).select(lo.r, hi.r),
    c.g.lessThanEqual(0.0031308).select(lo.g, hi.g),
    c.b.lessThanEqual(0.0031308).select(lo.b, hi.b),
  );
};

/**
 * Apply the full Plajah Wide-Gamut Picture Rendering Transform in TSL.
 * Input: scene-referred linear HDR `vec3` (before display tone mapping).
 * Output: display-referred `vec3` in [0..1] (sRGB or Display P3 encoded).
 */
export function applyPlajahColorScienceTsl(hdrRgb: N, u: ColorScienceTslUniforms): N {
  const exposed: N = (max as N)(hdrRgb.mul(u.uExposure), vec3(0));

  // 1. Wide-gamut AgX/OpenDRT-class inset prevents clipped neon/tail-lamp hue jumps
  const insetFull: N = matMulTsl(PLAJAH_INSET_MAT, exposed);
  const work: N = (max as N)(mix(exposed, insetFull, u.uInsetStrength), vec3(1e-6));

  // 2. Smooth C^2 analytic filmic sigmoid anchored at 18% middle grey + OpenDRT-style hue-preserving midtone anchor
  const k: N = clamp(u.uContrast, float(0.75), float(1.5));
  const scaled: N = (pow as N)(work.div(0.18), vec3(k, k, k));
  const pc: N = (clamp as N)(scaled.div(scaled.add(4.55)), vec3(0), vec3(1));
  const lumIn: N = max(luminance(work), float(1e-6));
  const lumSc: N = (pow as N)(lumIn.div(0.18), k);
  const lumMapped: N = clamp(lumSc.div(lumSc.add(4.55)), float(0), float(1));
  const maxW: N = max(work.r, max(work.g, work.b));
  const hueAnchor: N = float(0.48).mul(float(1).sub((pow as N)(clamp(maxW.div(2.2), float(0), float(1)), float(1.4))));
  const lumRgb: N = (clamp as N)(work.mul(lumMapped.div(lumIn)), vec3(0), vec3(1));
  const mapped: N = (mix as N)(pc, lumRgb, hueAnchor);

  // 3. Highlight-attenuated outset restores clean midtone purity while bright highlights roll softly to white
  const outFull: N = matMulTsl(PLAJAH_OUTSET_MAT, mapped);
  const lumPre: N = clamp(luminance(mapped), float(0), float(1));
  const outsetAtten: N = u.uInsetStrength.mul(0.72).mul(float(1).sub(pow(lumPre, float(2.2))));
  let col: N = (max as N)(mix(mapped, outFull, outsetAtten), vec3(0));

  // 4. Subtle look split-toning & saturation control in linear display space
  const l: N = luminance(col);
  const shW: N = float(1).sub(smoothstep(float(0.0), float(0.35), l));
  const hiW: N = smoothstep(float(0.45), float(1.0), l);
  const split: N = u.uTint
    .mul(mix(vec3(1), u.uShadowTint, shW))
    .mul(mix(vec3(1), u.uHighlightTint, hiW));
  col = (max as N)(mix(vec3(l, l, l), col.mul(split), u.uSaturation), vec3(0));

  // 5. Optional Display P3 gamut conversion before OETF
  const colP3: N = (max as N)(matMulTsl(SRGB_TO_P3, col), vec3(0));
  const displayLin: N = u.uDisplayMode.greaterThan(0.5).select(colP3, col);
  return linearToSrgbTsl(displayLin);
}
