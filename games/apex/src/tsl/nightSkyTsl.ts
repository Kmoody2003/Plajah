// The clear night sky's stars and city light (WebGPU). Stars are points at real-sky proportions, a few bright and many faint, so raising the
// faintest one that shows is all it takes to go from open country to a city.
import * as THREE from 'three/webgpu';
import { abs, dFdx, dFdy, exp, float, floor, hash, length, max, mix, normalize, pow, sin, smoothstep, step, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const CELLS = 72;          // per cube face side: 6 x 72 x 72 cells over the sphere
const FILLED = 0.17;       // share of cells with a star: about 2,600 above the horizon, what a dark site shows

/** light added by stars in direction `dir`; `city` 0..1 is how washed out the sky is */
export function nightStarsTsl(dir: N, city: N, time: N): N {
  // cube faces, so a cell never slices through its star
  const a: N = abs(dir);
  const onX: N = step(a.y, a.x).mul(step(a.z, a.x));
  const onY: N = float(1).sub(onX).mul(step(a.z, a.y));
  const onZ: N = float(1).sub(onX).sub(onY);
  const major: N = dir.x.mul(onX).add(dir.y.mul(onY)).add(dir.z.mul(onZ));
  const side: N = step(0, major).mul(2).sub(1);
  const q: N = vec2(dir.z, dir.y).mul(onX).add(vec2(dir.x, dir.z).mul(onY)).add(vec2(dir.x, dir.y).mul(onZ)).div(max(abs(major), 1e-4));
  const cell: N = floor(q.mul(0.5).add(0.5).mul(CELLS)).clamp(0, CELLS - 1);
  const face: N = onY.mul(2).add(onZ.mul(4)).add(step(0, major));
  const seed: N = face.mul(CELLS).add(cell.y).mul(CELLS).add(cell.x).mul(5);
  const jitter: N = vec2(hash(seed.add(1)), hash(seed.add(2))).sub(0.5).mul(0.7);
  const p: N = cell.add(0.5).add(jitter).div(CELLS).mul(2).sub(1);
  const at: N = normalize(vec3(side, p.y, p.x).mul(onX).add(vec3(p.x, side, p.y).mul(onY)).add(vec3(p.x, p.y, side).mul(onZ)));

  // star counts rise about 3x per magnitude: with rank r uniform in 0..1, light goes as r^-0.8
  const h: N = hash(seed);
  const rank: N = max(h.div(FILLED), 1e-4);
  const up: N = max(dir.y, 0);
  // the faintest rank still showing: all of them in the country, about 1 in 50 in the city, fewer through the thick air near the horizon
  const limit: N = pow(float(0.018), city).mul(smoothstep(0.02, 0.42, up).mul(0.94).add(0.06));
  const shown: N = smoothstep(limit, limit.mul(0.45), rank).mul(step(h, FILLED)).mul(smoothstep(0.015, 0.10, up));
  const bright: N = pow(rank, -0.52).mul(0.115).min(2.2);
  const px: N = max(length(dFdx(dir)), length(dFdy(dir)));
  const radius: N = max(px.mul(0.95), 0.0008).mul(smoothstep(0.1, 1.2, bright).mul(0.7).add(1));
  const dot2: N = smoothstep(radius, radius.mul(0.15), length(dir.sub(at)));
  // twinkling is the air: strong low down, hardly there overhead
  const twinkle: N = sin(time.mul(hash(seed.add(3)).mul(4).add(3)).add(h.mul(900))).mul(mix(float(0.30), float(0.07), smoothstep(0.1, 0.7, up))).add(1);
  const hue: N = mix(vec3(0.80, 0.89, 1.0), vec3(1.0, 0.86, 0.70), smoothstep(0.35, 1.0, hash(seed.add(4))));
  return hue.mul(bright).mul(dot2).mul(shown).mul(twinkle);
}

/** the sky over a lit city: streetlight scattered in haze, brightest low down */
export function citySkyTsl(dir: N): N {
  const up: N = max(dir.y, 1e-4);
  return mix(vec3(0.062, 0.050, 0.044), vec3(0.0135, 0.0145, 0.0205), pow(up, 0.42));
}

/** the dome of light a distant city puts on the horizon. glow: unit direction (x, z), strength */
export function cityDomeTsl(dir: N, glow: N): N {
  const flat: N = max(length(dir.xz), 1e-3);
  const toward: N = dir.x.mul(glow.x).add(dir.z.mul(glow.y)).div(flat).mul(0.5).add(0.5);
  const up: N = max(dir.y, 0);
  return vec3(0.105, 0.074, 0.050).mul(pow(max(toward, 1e-4), 9)).mul(exp(up.mul(-7))).mul(glow.z);
}
export const glowUniformValue = (): THREE.Vector3 => new THREE.Vector3(1, 0, 0);
