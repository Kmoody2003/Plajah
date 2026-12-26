// The valley's haze and sea mist (look.ts, `fogNode`) written for the Plajah world renderer, so scenery it draws sits in the same air as everything three
// draws. The two must say the same thing: change one, change the other. scripts/eraclash3d/plajahCompare.mjs shows it when they drift apart.
import * as THREE from 'three/webgpu';

const c3 = (hex: number): string => { const c = new THREE.Color(hex); return `vec3f(${[c.r, c.g, c.b].map((v) => v.toFixed(8)).join(', ')})`; };

/** numbers, four to a slot: [0] sun direction, day | [1] night, cloud, precipitation, raid | [2] sea mist strength */
export function hazeWgsl(mist: { full: number; clear: number; lift: number; density: number }): string {
  const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : `${v}`);
  return `
fn hzStep(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn hzTone(gold: vec3f, day: vec3f, night: vec3f, raid: vec3f) -> vec3f {
  let k = scene.air[1]; var c = mix(mix(gold, day, scene.air[0].w), night, k.x);
  c = mix(c, ${c3(0x8d939a)} * (1.0 - k.x * 0.78), k.y * 0.85); return mix(c, raid, k.w * 0.85);
}
fn hzRho(y: f32, z: f32) -> f32 { return ${f(mist.density)} * hzStep(${f(mist.clear)}, ${f(mist.full)}, z) * exp(-max(y - 1.0, 0.0) / ${f(mist.lift)}); }
fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f {
  let day = scene.air[0].w; let night = scene.air[1].x; let cloud = scene.air[1].y; let precip = scene.air[1].z; let raid = scene.air[1].w;
  let warm = hzTone(${c3(0xf2c38e)}, ${c3(0xdfe2e2)}, ${c3(0x1c2436)}, ${c3(0x626468)});
  let cool = hzTone(${c3(0x8f9cb0)}, ${c3(0xaebfd2)}, ${c3(0x1c2436)}, ${c3(0x3c4658)});
  let glow = hzTone(${c3(0xffd9a0)}, ${c3(0xfff4dc)}, ${c3(0x2a3448)}, ${c3(0xc0603a)});
  let to = p - eye; let d = length(to); let s = max(dot(to / max(d, 1e-4), scene.air[0].xyz), 0.0);
  let hz0 = mix(cool, warm, pow(s, 3.0) * 0.85 + 0.1) + glow * (pow(s, 24.0) * 0.6) * (1.0 - cloud);
  let altitude = exp(max(p.y - 15.0, 0.0) / -700.0); let reach = -210.0 - day * 140.0 + precip * 110.0 + cloud * 25.0 + raid * 60.0;
  let twi = clamp(night * (1.0 - night) * 4.0, 0.0, 1.0);
  let far = clamp((1.0 - exp(-pow(d / -reach, 1.35))) * 0.82 * (altitude * 0.55 + 0.45) * (1.0 - twi * 0.32), 0.0, mix(0.86, 0.94, max(raid, precip)));
  let mid = (p + eye) * 0.5; let tau = d * (hzRho(eye.y, eye.z) + hzRho(mid.y, mid.z) * 4.0 + hzRho(p.y, p.z)) / 6.0 * scene.air[2].x; let fm = min(1.0 - exp(-tau), 0.995);
  let hz = mix(hz0, ${c3(0x8a9ab4)} * (dot(hz0, vec3f(0.2126, 0.7152, 0.0722)) * 1.1 + 0.02), twi * 0.62) * (1.0 - twi * 0.22);
  let sea = mix(hz * 0.82, ${c3(0x7d8a86)}, 0.55) * (1.0 - raid * 0.35 - night * 0.55);
  let total = 1.0 - (1.0 - far) * (1.0 - fm);
  return mix(lit, mix(hz, sea, fm / max(total, 0.001)), total);
}`;
}
