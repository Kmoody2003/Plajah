import{C as l}from"./camps-SK0KTR_8.js";import"./mobileStandard-DYUd_t9P.js";const e=a=>{const t=new l(a);return`vec3f(${[t.r,t.g,t.b].map(i=>i.toFixed(8)).join(", ")})`};function o(a){const t=i=>Number.isInteger(i)?`${i}.0`:`${i}`;return`
fn hzStep(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn hzTone(gold: vec3f, day: vec3f, night: vec3f, raid: vec3f) -> vec3f {
  let k = scene.air[1]; var c = mix(mix(gold, day, scene.air[0].w), night, k.x);
  c = mix(c, ${e(9278362)} * (1.0 - k.x * 0.78), k.y * 0.85); return mix(c, raid, k.w * 0.85);
}
fn hzRho(y: f32, z: f32) -> f32 { return ${t(a.density)} * hzStep(${t(a.clear)}, ${t(a.full)}, z) * exp(-max(y - 1.0, 0.0) / ${t(a.lift)}); }
fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f {
  let day = scene.air[0].w; let night = scene.air[1].x; let cloud = scene.air[1].y; let precip = scene.air[1].z; let raid = scene.air[1].w;
  let warm = hzTone(${e(15909774)}, ${e(14672610)}, ${e(1844278)}, ${e(6448232)});
  let cool = hzTone(${e(9411760)}, ${e(11452370)}, ${e(1844278)}, ${e(3950168)});
  let glow = hzTone(${e(16767392)}, ${e(16774364)}, ${e(2765896)}, ${e(12607546)});
  let to = p - eye; let d = length(to); let s = max(dot(to / max(d, 1e-4), scene.air[0].xyz), 0.0);
  let hz0 = mix(cool, warm, pow(s, 3.0) * 0.85 + 0.1) + glow * (pow(s, 24.0) * 0.6) * (1.0 - cloud);
  let altitude = exp(max(p.y - 15.0, 0.0) / -700.0); let reach = -210.0 - day * 140.0 + precip * 110.0 + cloud * 25.0 + raid * 60.0;
  let twi = clamp(night * (1.0 - night) * 4.0, 0.0, 1.0);
  let far = clamp((1.0 - exp(-pow(d / -reach, 1.35))) * 0.82 * (altitude * 0.55 + 0.45) * (1.0 - twi * 0.32), 0.0, mix(0.86, 0.94, max(raid, precip)));
  let mid = (p + eye) * 0.5; let tau = d * (hzRho(eye.y, eye.z) + hzRho(mid.y, mid.z) * 4.0 + hzRho(p.y, p.z)) / 6.0 * scene.air[2].x; let fm = min(1.0 - exp(-tau), 0.995);
  let hz = mix(hz0, ${e(9083572)} * (dot(hz0, vec3f(0.2126, 0.7152, 0.0722)) * 1.1 + 0.02), twi * 0.62) * (1.0 - twi * 0.22);
  let sea = mix(hz * 0.82, ${e(8227462)}, 0.55) * (1.0 - raid * 0.35 - night * 0.55);
  let total = 1.0 - (1.0 - far) * (1.0 - fm);
  return mix(lit, mix(hz, sea, fm / max(total, 0.001)), total);
}`}export{o as hazeWgsl};
