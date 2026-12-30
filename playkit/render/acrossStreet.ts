// playkit/render/acrossStreet.ts
// What stands across the street, for the walls and windows on this side of it.
//
// A pane at street level hardly ever mirrors the sky: it mirrors the building opposite. And a wall in shade is mostly lit by the sunlit wall that faces it. With
// one flat colour below the skyline, shaded glass went nearly black and shaded walls all had the same light (2026-12-27). Here the far side of the street is
// a row of houses worked out per pixel: a front 26 m away, a lot every 24 m with its own height, colour and rows of windows, lit by the sun if it faces it.
// The same thing twice, for three's node materials and for our own renderer's shaders: change one, change the other.
import { abs, clamp, dot, float, floor, fract, max, mix, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** `?across=0`: the flat colour below the skyline, even shade and even blocks, for A/B */
export const ACROSS = !(typeof location !== 'undefined' && /[?&]across=0/.test(location.search));

/** `?panes=0`: the city's glass as it was, its reflection lit and shaded like paint, every pane flat, for A/B */
export const PANES = !(typeof location !== 'undefined' && /[?&]panes=0/.test(location.search));

const hash: (v: N) => N = (v) => fract((sin(dot(v, vec2(127.1, 311.7)) as N) as N).mul(43758.5453));
/** `p` a point on the pane, `R` the way its reflection goes, `n` the wall's level normal, `far` metres to the eye. rgb and how much of it stands before the sky. */
export function acrossStreetTsl(p: N, R: N, n: N, far: N, sun: N, sunCol: N, night: N, overcast: N): N {
  const t: N = float(26).div(max(dot(R, n), 0.05)), q: N = p.add(R.mul(t)), u: N = q.x.mul(n.z.negate()).add(q.z.mul(n.x)), way: N = far.add(t);
  const street: N = floor(dot(p.xz, n.xz).div(12).add(0.5)), lotAt: N = u.div(24), lot: N = floor(lotAt), h: N = hash(vec2(lot, street)), h2: N = hash(vec2(lot.add(19.3), street.add(7.1)));
  const tall: N = h.mul(h).mul(58).add(11), soft: N = way.mul(0.004).add(0.15), k: N = float(1).sub(smoothstep(tall.sub(soft), tall.add(soft), q.y));
  const w: N = vec2(u.div(3.2), q.y.div(3.7)), f: N = abs(fract(w).sub(0.5)), s: N = way.mul(0.0011).add(0.03), blur: N = smoothstep(120, 320, way);
  const pane: N = mix((float(1).sub(smoothstep(float(0.30).sub(s), float(0.30).add(s), f.x)) as N).mul(float(1).sub(smoothstep(float(0.34).sub(s), float(0.34).add(s), f.y))), float(0.41), blur);
  const faces: N = clamp(dot(n.xz, sun.xz).negate(), 0, 1).mul(smoothstep(0.0, 0.1, sun.y)).mul(float(1).sub(overcast)), day: N = clamp(sun.y.mul(2.2), 0.12, 1).mul(float(1).sub(night));
  const lit: N = faces.mul(smoothstep(2, 20, q.y).mul(0.7).add(0.3)), tone: N = mix(mix(vec3(0.40, 0.33, 0.27), vec3(0.34, 0.35, 0.37), step(0.45, h2)), vec3(0.30, 0.17, 0.13), step(0.8, h2));
  const wall: N = tone.mul(vec3(0.34, 0.38, 0.45).mul(day).add(sunCol.mul(lit.mul(1.35)))), glass: N = vec3(0.07, 0.09, 0.12).mul(day.mul(lit.add(0.8)));
  const lamp: N = step(0.66, hash(floor(w).add(street))), room: N = vec3(1.0, 0.72, 0.42).mul(mix(lamp, float(0.34), blur)).mul(night.mul(0.34));
  const house: N = mix(wall.add(vec3(0.020, 0.018, 0.017).mul(night)), glass.add(room), pane), road: N = vec3(0.10, 0.10, 0.105).mul(day.mul(0.9)).add(night.mul(0.015));
  return vec4(mix(road, house, smoothstep(-0.4, 0.4, q.y)), k);
}
/** how much of the street's bounced light a wall gets: more where the wall it faces is the one in the sun. `n` the wall's normal, `sun` toward the sun */
export const facingLitTsl = (n: N, sun: N): N => (ACROSS ? clamp(dot(n.xz, sun.xz).negate(), 0, 1).mul(1.1).add(0.8) : float(1));

/** the same for our own renderer (world/pjworld/shaders.ts); reads its `scene` */
export const WGSL_ACROSS = /* wgsl */`
fn acrossStreet(p: vec3f, R: vec3f, n: vec3f, far: f32) -> vec4f {
  let sun = scene.sunDir.xyz; let night = scene.look.x;
  let t = 26.0 / max(dot(R, n), 0.05); let q = p + R * t; let u = q.x * -n.z + q.z * n.x; let way = far + t;
  let street = floor(dot(p.xz, n.xz) / 12.0 + 0.5); let lot = floor(u / 24.0); let h = hash2(vec2f(lot, street)); let h2 = hash2(vec2f(lot + 19.3, street + 7.1));
  let tall = h * h * 58.0 + 11.0; let soft = way * 0.004 + 0.15; let k = 1.0 - smoothstep(tall - soft, tall + soft, q.y);
  let w = vec2f(u / 3.2, q.y / 3.7); let f = abs(fract(w) - 0.5); let s = way * 0.0011 + 0.03; let blur = smoothstep(120.0, 320.0, way);
  let pane = mix((1.0 - smoothstep(0.30 - s, 0.30 + s, f.x)) * (1.0 - smoothstep(0.34 - s, 0.34 + s, f.y)), 0.41, blur);
  let faces = clamp(-dot(n.xz, sun.xz), 0.0, 1.0) * smoothstep(0.0, 0.1, sun.y) * (1.0 - scene.look.z); let day = clamp(sun.y * 2.2, 0.12, 1.0) * (1.0 - night);
  let lit = faces * (smoothstep(2.0, 20.0, q.y) * 0.7 + 0.3); let tone = mix(mix(vec3f(0.40, 0.33, 0.27), vec3f(0.34, 0.35, 0.37), step(0.45, h2)), vec3f(0.30, 0.17, 0.13), step(0.8, h2));
  let front = tone * (vec3f(0.34, 0.38, 0.45) * day + scene.sunTint.rgb * lit * 1.35); let glass = vec3f(0.07, 0.09, 0.12) * day * (lit + 0.8);
  let lamp = step(0.66, hash2(floor(w) + street)); let room = vec3f(1.0, 0.72, 0.42) * mix(lamp, 0.34, blur) * night * 0.34;
  let house = mix(front + vec3f(0.020, 0.018, 0.017) * night, glass + room, pane); let road = vec3f(0.10, 0.10, 0.105) * day * 0.9 + night * 0.015;
  return vec4f(mix(road, house, smoothstep(-0.4, 0.4, q.y)), ${ACROSS ? 'k' : '0.0'});
}
fn facingLit(n: vec3f) -> f32 { return ${ACROSS ? 'clamp(-dot(n.xz, scene.sunDir.xz), 0.0, 1.0) * 1.1 + 0.8' : '1.0'}; }
/** each block its own shade of the stone (sampleWall in parts/photorealArchMaterials.ts); gone before a block is a pixel wide */
fn unitTone(pick: f32, perPixel: f32) -> f32 { return 1.0 + (pick - 0.5) * ${ACROSS ? '0.13' : '0.0'} * (1.0 - smoothstep(0.2, 0.6, perPixel)); }`;
