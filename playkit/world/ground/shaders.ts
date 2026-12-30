// playkit/world/ground/shaders.ts
//
// The ground's WGSL. Every height here (relief + marks + standing water) is one function of the place on the map, used by the vertex stage for shape and by the
// fragment stage for shading, so what looks deep is deep.
import { BORDER, REACH_WALLS, RING, SLOTS_SIDE, SQUARE } from './marks';
import { LARGE, SMALL } from './bake';

const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** sky, sun and the way a lit surface leaves the shader; shared with whatever stands on the ground */
export const LIGHT_WGSL = /* wgsl */`
struct Frame {
  viewProj: mat4x4f, shadowProj: mat4x4f, invView: mat4x4f,
  camera: vec4f,              // xyz, time
  sun: vec4f,                 // towards it, and its climb: height gained per metre along the ground
  sunColor: vec4f,            // rgb, shadow map texel (metres)
  focus: vec4f,               // x, z, half the cells of a ring, finest cell (m)
  opts: vec4f,                // shade steps, shape 0/1, wet 0..1, view
  marks: vec4f,               // texels a square, texels a slot, texels of the sheet, -
  land: vec4f,                // origin x, z, metres a texel, texels
  rings: array<vec4f, 12>,
}
@group(0) @binding(0) var<uniform> F: Frame;
fn sky(d: vec3f, blur: f32) -> vec3f {
  let up = max(d.y, 0.0); let s = max(dot(d, F.sun.xyz), 0.0); let low = exp(-up * 5.0);
  var c = mix(vec3f(0.16, 0.30, 0.62), vec3f(0.62, 0.66, 0.72), low);
  c = mix(c, vec3f(1.05, 0.72, 0.44), low * pow(s, mix(6.0, 3.0, blur)) * 0.85);
  c += vec3f(1.0, 0.75, 0.5) * pow(s, mix(900.0, 40.0, blur)) * mix(14.0, 0.5, blur);
  let cloud = smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(d.x * 5.0 + sin(d.z * 7.0) * 1.3 + d.y * 9.0)) * smoothstep(0.02, 0.2, up) * (1.0 - up);
  return mix(c, vec3f(0.95, 0.88, 0.84), cloud * 0.16);
}
fn skyLight(n: vec3f) -> vec3f { return mix(vec3f(0.23, 0.22, 0.24), vec3f(0.42, 0.52, 0.74), 0.5 + 0.5 * n.y); }
fn airy(c: vec3f, p: vec3f) -> vec3f {
  let v = p - F.camera.xyz; let d = length(v); let a = 1.0 - exp(-pow(d / 190.0, 1.6));
  return mix(c, sky(normalize(vec3f(v.x, 0.02 * d, v.z)), 1.0), a);
}
fn shown(c: vec3f) -> vec4f { let x = c * 0.6; let a = clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); return vec4f(pow(a, vec3f(1.0 / 2.2)), 1.0); }
fn glint(n: vec3f, v: vec3f, rough: f32, f0: f32) -> f32 {
  let l = F.sun.xyz; let h = normalize(l + v); let nh = max(dot(n, h), 0.0); let nv = max(dot(n, v), 0.02); let nl = max(dot(n, l), 0.0);
  let a = rough * rough; let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0; let k = a * 0.5;
  return a2 / (3.1416 * d * d) * (f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0)) * nl / (4.0 * (nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
}
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
fn sunAt(p: vec3f, n: vec3f) -> f32 {
  let q = F.shadowProj * vec4f(p + n * F.sunColor.w * 1.6, 1.0); let uv = q.xy * vec2f(0.5, -0.5) + 0.5; let e = 1.3 / 2048.0;
  if (any(uv < vec2f(0.01)) || any(uv > vec2f(0.99))) { return 1.0; } var s = 0.0;
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(-e, -e * 0.4), q.z); s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(e * 0.4, -e), q.z);
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(e, e * 0.4), q.z); s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(-e * 0.4, e), q.z);
  return s * 0.25;
}
`;

export const GROUND_WGSL = LIGHT_WGSL + /* wgsl */`
struct Recipe { low: vec4f, high: vec4f, pressed: vec4f, a: vec4f, b: vec4f }   // low.w relief half height, high.w steepest slope, pressed.w small steepest; a: rough, rough pressed, sparkle, soft; b: water, has water, lift, small half height
@group(1) @binding(0) var<uniform> R: array<Recipe, 2>;
@group(1) @binding(1) var tiled: sampler;
@group(1) @binding(2) var plain: sampler;
@group(1) @binding(3) var landHeight: texture_2d<f32>;
@group(1) @binding(4) var landSlope: texture_2d<f32>;                             // slope x, slope z, how much of the second ground, -
@group(1) @binding(5) var relief: texture_2d_array<f32>;
@group(1) @binding(6) var skin: texture_2d_array<f32>;                            // two layers a ground: large, small
@group(1) @binding(7) var index: texture_2d<f32>;
@group(1) @binding(8) var sheet: texture_2d<f32>;                                 // metres pressed, metres raised

const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
/** which of two turned copies of a tile shows here: no tile ever lines up with its neighbour for long */
fn patchwork(p: vec2f) -> f32 { return smoothstep(0.38, 0.62, 0.5 + 0.25 * (sin(p.x * 0.57 + sin(p.y * 0.33) * 1.7) + sin(p.y * 0.61 + sin(p.x * 0.29) * 2.1))); }
fn landAt(p: vec2f) -> f32 {
  let q = clamp((p - F.land.xy) / F.land.z - 0.5, vec2f(0.0), vec2f(F.land.w - 1.001)); let i = vec2i(floor(q)); let t = q - floor(q);
  return mix(mix(textureLoad(landHeight, i, 0).x, textureLoad(landHeight, i + vec2i(1, 0), 0).x, t.x), mix(textureLoad(landHeight, i + vec2i(0, 1), 0).x, textureLoad(landHeight, i + vec2i(1, 1), 0).x, t.x), t.y);
}
fn landUv(p: vec2f) -> vec2f { return (p - F.land.xy) / (F.land.z * F.land.w); }
/** the slot of the square a place is in, or -1 */
fn slotAt(p: vec2f) -> i32 {
  let c = vec2i(floor(p / ${f(SQUARE)})); let e = vec2u(textureLoad(index, c & vec2i(${RING - 1}), 0).xy * 255.0 + 0.5); let tag = u32(((c.x >> 8) & 15) | (((c.y >> 8) & 15) << 4));
  return select(-1, i32(e.x) - 1, e.x > 0u && e.y == tag);
}
fn slotUv(slot: i32, p: vec2f) -> vec2f {
  let inside = p - floor(p / ${f(SQUARE)}) * ${f(SQUARE)}; let o = vec2f(f32(slot % ${SLOTS_SIDE}), f32(slot / ${SLOTS_SIDE})) * F.marks.y + ${f(BORDER)};
  return (o + inside / ${f(SQUARE)} * F.marks.x) / F.marks.z;
}
fn markShape(m: vec2f) -> f32 { return m.y * (1.0 - sat(m.x / 0.02)) - m.x; }
/** share of the second ground: its own high places come through first, so the edge is ragged as a thaw is */
fn mixOf(mask: f32, h: vec2f) -> f32 { return smoothstep(0.36, 0.64, mask + (h.y / R[1].low.w - h.x / R[0].low.w) * 0.16); }
/** height over the terrain: relief and marks, then water lying in what is lower than it */
fn together(p: vec2f, w: f32, h: vec2f, m: vec2f) -> vec2f {                        // height, depth of water
  let flat = 1.0 - 0.8 * sat(m.x / 0.03); let lift = mix(R[0].b.z, R[1].b.z, w);
  let g = mix(h.x, h.y, w) * flat + lift + markShape(m);
  let level = mix(R[0].b.x, R[1].b.x, w) + lift + 0.02 * (sin(p.x * 0.41 + 1.0) * sin(p.y * 0.37)) - (1.0 - F.opts.z) * 0.2 - (1.0 - smoothstep(0.75, 1.0, w)) * 0.12;
  let water = select(0.0, level - g, R[1].b.y > 0.5 && w > 0.05);
  return vec2f(g + max(water, 0.0), water);
}

/** a ground's relief at one level of detail, both turned copies blended as everywhere else */
fn reliefAt(p: vec2f, i: i32, lod: f32, k: f32) -> f32 {
  let u = p / ${f(LARGE)}; var a = 0.0; var b = 0.0; if (k < 0.999) { a = textureSampleLevel(relief, tiled, u, i, lod).x; } if (k > 0.001) { b = textureSampleLevel(relief, tiled, TURN * u * 0.83, i, lod).x; }
  return mix(a, b, k);
}
struct V { @builtin(position) pos: vec4f, @location(0) at: vec3f }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ring: u32) -> V {
  let side = u32(F.focus.z) * 2u + 1u; let g = vec2f(f32(vi % side), f32(vi / side)); let r = F.rings[ring]; let s = r.z;
  var p = r.xy + (g - F.focus.z) * s;
  // towards its outer edge a ring takes the shape of the next one out: every other corner slides onto its neighbour
  let d = max(abs(p.x - F.focus.x), abs(p.y - F.focus.y)); let edge = F.focus.z - 2.0; let melt = sat((d / s - edge * 0.7) / (edge * 0.3 - 0.01));
  p -= (g - 2.0 * floor(g * 0.5)) * s * melt;
  let away = max(abs(p.x - F.focus.x), abs(p.y - F.focus.y)); let cell = F.focus.w * max(1.0, away / (F.focus.z * 0.5 * F.focus.w));
  var y = landAt(p);
  if (F.opts.y > 0.5) {
    let mask = textureSampleLevel(landSlope, plain, landUv(p), 0.0).z; let lod = log2(max(cell / ${f(LARGE / 512)}, 1.0)); let k = patchwork(p);
    var h = vec2f(0.0); if (mask < 0.86) { h.x = reliefAt(p, 0, lod, k); } if (mask > 0.14) { h.y = reliefAt(p, 1, lod, k); }
    var m = vec2f(0.0); let strength = 1.0 - smoothstep(0.1, 0.3, cell);
    if (strength > 0.0) { let slot = slotAt(p); if (slot >= 0) { m = textureSampleLevel(sheet, plain, slotUv(slot, p), 0.0).xy * strength; } }
    y += together(p, mixOf(mask, h), h, m).x;
  }
  var o: V; o.at = vec3f(p.x, y, p.y); o.pos = F.viewProj * vec4f(o.at, 1.0); return o;
}

struct Skin { slope: vec2f, height: f32, tone: f32 }
fn skinAt(i: i32, p: vec2f, dx: vec2f, dy: vec2f, k: f32, near: f32) -> Skin {
  let u = p / ${f(LARGE)}; var a = vec4f(0.0); var b = vec4f(0.0);                    // most places show one copy only
  if (k < 0.999) { a = textureSampleGrad(skin, tiled, u, i * 2, dx / ${f(LARGE)}, dy / ${f(LARGE)}); }
  if (k > 0.001) { b = textureSampleGrad(skin, tiled, TURN * u * 0.83, i * 2, TURN * dx * ${f(0.83 / LARGE)}, TURN * dy * ${f(0.83 / LARGE)}); }
  var s: Skin; s.slope = mix(a.xy, transpose(TURN) * b.xy * 0.83, k) * R[i].high.w; s.height = mix(a.z, b.z, k) * R[i].low.w; s.tone = mix(a.w, b.w, k);
  if (near > 0.01) { let c = textureSampleGrad(skin, tiled, p / ${f(SMALL)} + s.slope * 0.03, i * 2 + 1, dx / ${f(SMALL)}, dy / ${f(SMALL)}); s.slope += c.xy * R[i].pressed.w * near; s.tone += c.w * 0.5 * near; s.height += c.z * R[i].b.w * near; }
  return s;
}
fn grain(p: vec2f) -> vec3f { var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }

@fragment fn fs(in: V) -> @location(0) vec4f { return ground(in.at, dpdx(in.at.xz), dpdy(in.at.xz), in.pos.xy); }

// SHAPE FIRST: the rings lay down depth and nothing else, then one full-screen triangle works out each pixel once. Small triangles cost no shading.
@group(2) @binding(0) var laid: texture_depth_multisampled_2d;
@vertex fn whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
fn ray(px: vec2f, size: vec2f) -> vec3f { let a = F.invView * vec4f(px / size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.5, 1.0); return a.xyz / a.w - F.camera.xyz; }
@fragment fn late(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(laid)); let px = vec2i(pos.xy); var z = 1.0; for (var i = 0; i < 4; i++) { z = min(z, textureLoad(laid, px, i)); }
  if (z >= 1.0) { discard; }
  let q = F.invView * vec4f(pos.xy / size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), z, 1.0); let at = q.xyz / q.w;
  // how far one pixel reaches along the ground: neighbouring rays met with the terrain's own plane here
  let s = textureSampleLevel(landSlope, plain, landUv(at.xz), 0.0).xy; let n = vec3f(-s.x, 1.0, -s.y); let e = at - F.camera.xyz; let h = dot(n, e); let least = -0.02 * length(e) / max(length(e), 1e-3);
  let a = ray(pos.xy + vec2f(1.0, 0.0), size); let b = ray(pos.xy + vec2f(0.0, 1.0), size); let na = min(dot(n, normalize(a)), least); let nb = min(dot(n, normalize(b)), least); let n0 = min(dot(n, normalize(e)), least);
  let far = min(h, -0.01); return ground(at, (normalize(a) * (far / na) - normalize(e) * (far / n0)).xz, (normalize(b) * (far / nb) - normalize(e) * (far / n0)).xz, pos.xy);
}

fn ground(at: vec3f, dx: vec2f, dy: vec2f, pixel: vec2f) -> vec4f {
  let p = at.xz; let v = F.camera.xyz - at; let dist = length(v); let V0 = v / dist; let foot = max(length(dx), length(dy));
  let land = textureSampleLevel(landSlope, plain, landUv(p), 0.0); let k = patchwork(p); let near = 1.0 - smoothstep(4.0, 13.0, dist);
  // both grounds are read only where both are near
  var A = Skin(vec2f(0.0), 0.0, 0.0); var B = A; if (land.z < 0.86) { A = skinAt(0, p, dx, dy, k, near); } if (land.z > 0.14) { B = skinAt(1, p, dx, dy, k, near); }
  let w = mixOf(land.z, vec2f(A.height, B.height)); let h = vec2f(A.height, B.height);

  // marks: the height and its slope from the sheet; far off, where a texel is smaller than a pixel, only their tone is left
  var m = vec2f(0.0); var ms = vec2f(0.0); let slot = slotAt(p); let texel = ${f(SQUARE)} / F.marks.x; let sharp = 1.0 - smoothstep(2.0, 6.0, foot / texel);
  if (slot >= 0) {
    let uv = slotUv(slot, p); let e = 1.0 / F.marks.z; m = textureSampleLevel(sheet, plain, uv, 0.0).xy;
    let l = markShape(textureSampleLevel(sheet, plain, uv - vec2f(e, 0.0), 0.0).xy); let r = markShape(textureSampleLevel(sheet, plain, uv + vec2f(e, 0.0), 0.0).xy);
    let u = markShape(textureSampleLevel(sheet, plain, uv - vec2f(0.0, e), 0.0).xy); let d = markShape(textureSampleLevel(sheet, plain, uv + vec2f(0.0, e), 0.0).xy);
    ms = vec2f(r - l, d - u) / (2.0 * texel) * sharp;
  }
  let press = sat(m.x / 0.03); let hw = together(p, w, h, m); let wet = F.opts.z * w;
  let slope = land.xy + mix(A.slope, B.slope, w) * (1.0 - 0.75 * press) + ms;
  let depth = hw.y; let water = smoothstep(-0.002, 0.006, depth);
  var n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let rip = vec2f(sin(p.x * 31.0 + F.camera.w * 2.3 + sin(p.y * 17.0)), sin(p.y * 27.0 - F.camera.w * 1.9 + sin(p.x * 19.0))) * 0.004 * near;
  n = normalize(mix(n, vec3f(rip.x - land.x, 1.0, rip.y - land.y), water));

  let tone = mix(A.tone, B.tone, w); let hi = sat(0.5 + 0.5 * mix(h.x / R[0].low.w, h.y / R[1].low.w, w) + 0.22 * tone);
  var color = mix(mix(R[0].low.rgb, R[0].high.rgb, hi), mix(R[1].low.rgb, R[1].high.rgb, hi), w);
  color *= mix(vec3f(1.0), mix(R[0].pressed.rgb, R[1].pressed.rgb, w), press);
  let damp = wet * sat(1.0 - depth * -14.0); color *= mix(1.0, 0.55, damp);
  let a = mix(R[0].a, R[1].a, w); var rough = mix(mix(a.x, a.y, press), 0.3, damp * 0.75);
  // muddy water: dark, thicker with depth
  color = mix(color, mix(color * 0.6, vec3f(0.035, 0.026, 0.018), sat(depth * 22.0)), water); rough = mix(rough, 0.05, water);

  // light: what stands on the ground, then the ground's own edges
  let up = normalize(vec3f(-land.x, 1.0, -land.y)); var lit = sunAt(at, up);
  let steps = i32(F.opts.x);
  let dir = normalize(F.sun.xz);
  // clods shade each other on the strongest devices; elsewhere only marks throw a shadow, so ground nobody touched costs nothing
  if (steps > 0 && dist < 26.0 && lit > 0.02 && water < 0.9 && (steps > 4 || slot >= 0 || slotAt(p + dir * 0.34) >= 0)) {
    let clods = steps > 4; let climb = F.sun.w; let kind = select(0, 1, w > 0.5); let bare = 1.0 - 0.8 * press; var here = markShape(m); if (clods) { here += reliefAt(p, kind, 1.0, k) * bare; } let reach = 0.34; var over = 0.0; let j = grain(floor(pixel)).x;
    for (var i = 0; i < steps; i++) {
      let t = reach * pow((f32(i) + 0.35 + 0.65 * j) / f32(steps), 1.6); let q = p + dir * t; var mm = vec2f(0.0); let s2 = slotAt(q); if (s2 >= 0) { mm = textureSampleLevel(sheet, plain, slotUv(s2, q), 0.0).xy; }
      var hh = markShape(mm); if (clods) { hh += reliefAt(q, kind, 1.0, patchwork(q)) * (1.0 - 0.8 * sat(mm.x / 0.03)); } over = max(over, (hh - here - climb * t - 0.003) / (0.006 + 0.07 * t));
    }
    lit *= 1.0 - sat(over) * (1.0 - smoothstep(18.0, 26.0, dist));
  }
  let nl = dot(n, F.sun.xyz); let soft = a.w * 0.45; let direct = max((nl + soft) / (1.0 + soft), 0.0) * mix(lit, 1.0, 0.0);
  // the sky a point in a hole sees
  let open = (1.0 - 0.62 * sat(m.x / 0.13) * (1.0 - 0.35 * sat(length(ms)))) * mix(1.0, 0.72 + 0.28 * hi, 0.9);
  var c = color * (F.sunColor.rgb * direct / 3.1416 + skyLight(n) * mix(open, 1.0, water));
  c += color * vec3f(0.10, 0.20, 0.36) * a.w * (1.0 - lit) * 0.35;                    // light that has come through the snow
  let f0 = mix(0.03, 0.02, water); c += F.sunColor.rgb * glint(n, V0, max(rough, 0.09), f0) * lit * mix(1.0, 0.6, water);
  let mirror = reflect(-V0, n); let fres = f0 + (1.0 - f0) * pow(1.0 - max(dot(n, V0), 0.0), 5.0);
  let shine = fres * pow(1.0 - rough, 1.5) * mix(open, 1.0, water); if (shine > 0.006) { c = mix(c, sky(normalize(vec3f(mirror.x, abs(mirror.y), mirror.z)), rough), shine); }
  // single crystals catching the sun
  if (a.z > 0.05 && near > 0.0) { let cellp = floor(p * 420.0); let g = grain(cellp); let facet = normalize(vec3f(g.x - 0.5, 0.75, g.y - 0.5)); let s = pow(max(dot(facet, normalize(F.sun.xyz + V0)), 0.0), 220.0); c += F.sunColor.rgb * s * step(0.86, g.z) * a.z * lit * near * 0.8 * (1.0 - smoothstep(0.002, 0.006, foot)); }
  if (F.opts.w > 0.5 && F.opts.w < 1.5) { return vec4f(n * 0.5 + 0.5, 1.0); }
  if (F.opts.w > 1.5) { let e = log2(max(1.0, max(abs(p.x - F.focus.x), abs(p.y - F.focus.y)) / (F.focus.z * F.focus.w))); return vec4f(0.5 + 0.5 * cos(vec3f(0.0, 2.1, 4.2) + floor(e + 1.0) * 1.7), 1.0) * (0.4 + 0.6 * max(nl, 0.0)); }
  if (dist > 8.0) { c = airy(c, at); } return shown(c);
}
`;

/** the sky behind everything */
export const SKY_WGSL = LIGHT_WGSL + /* wgsl */`
struct V { @builtin(position) pos: vec4f, @location(0) ndc: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0; var o: V; o.pos = vec4f(q, 1.0, 1.0); o.ndc = q; return o; }
@fragment fn fs(in: V) -> @location(0) vec4f { let a = F.invView * vec4f(in.ndc, 0.5, 1.0); return shown(sky(normalize(a.xyz / a.w - F.camera.xyz), 0.0)); }
`;

/** strokes drawn into the sheet: red = metres pressed, green = metres raised; the deeper wins (max blending) */
export const STROKE_WGSL = /* wgsl */`
struct S { @location(0) line: vec4f, @location(1) size: vec4f, @location(2) place: vec4f, @location(3) more: vec4f }   // a, b in the square (m); half, wall, depth, rim; slot's corner in the sheet (texels), square's corner on the map (m); kind, phase, tread depth, -
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) line: vec4f, @location(2) @interpolate(flat) size: vec4f, @location(3) @interpolate(flat) more: vec4f, @location(4) @interpolate(flat) corner: vec2f }
@group(0) @binding(0) var<uniform> sheet: vec4f;      // texels a square, border, texels of the sheet, -
@vertex fn vs(@builtin(vertex_index) i: u32, s: S) -> V {
  let c = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0; let ab = s.line.zw - s.line.xy; let l = length(ab); let d = select(vec2f(1.0, 0.0), ab / max(l, 1e-5), l > 1e-4); let r = s.size.x * 1.05 + s.size.y * ${f(REACH_WALLS)};
  let p = (s.line.xy + s.line.zw) * 0.5 + d * c.x * (l * 0.5 + r) + vec2f(-d.y, d.x) * c.y * r; let t = (s.place.xy + sheet.y + p / ${f(SQUARE)} * sheet.x) / sheet.z;
  var o: V; o.pos = vec4f(t.x * 2.0 - 1.0, 1.0 - t.y * 2.0, 0.0, 1.0); o.p = p; o.line = s.line; o.size = s.size; o.more = s.more; o.corner = s.place.zw; return o;
}
fn h2(p: vec2f) -> f32 { let q = vec2u(bitcast<u32>(i32(p.x)), bitcast<u32>(i32(p.y))); var h = (q.x * 374761393u) ^ (q.y * 668265263u); h = (h ^ (h >> 13u)) * 1103515245u; return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0; }
fn lumps(p: vec2f) -> f32 { let i = floor(p); let t = p - i; let s = t * t * (3.0 - 2.0 * t); return mix(mix(h2(i), h2(i + vec2f(1.0, 0.0)), s.x), mix(h2(i + vec2f(0.0, 1.0)), h2(i + 1.0), s.x), s.y); }
@fragment fn fs(in: V) -> @location(0) vec4f {
  let half = in.size.x; let wall = in.size.y; let ab = in.line.zw - in.line.xy; let l = length(ab); let q = in.p - in.line.xy; let t = select(0.0, clamp(dot(q, ab) / (l * l), 0.0, 1.0), l > 1e-4);
  let away = q - ab * t; let axis = select(vec2f(1.0, 0.0), ab / max(l, 1e-5), l > 1e-4); let across = dot(q, vec2f(-axis.y, axis.x)); let along = dot(q, axis); let kind = i32(in.more.x);
  var r = half; if (kind == 0) { r = half * (0.8 + 0.22 * smoothstep(0.45, 0.8, t) - 0.2 * smoothstep(0.1, 0.4, t) * (1.0 - smoothstep(0.45, 0.75, t))); }
  let world = in.corner + in.p; let n = lumps(world * 11.0) * 0.35 + lumps(world * 29.0 + 7.0) * 0.4 + lumps(world * 71.0) * 0.25;
  // the outline crumbles a little; nothing is cut with a knife
  let d = length(away) - r + (n - 0.5) * wall * 0.5;
  let inside = 1.0 - smoothstep(-0.5 * wall, 0.5 * wall, d);
  var tread = 0.0;
  if (kind == 0) { tread = smoothstep(0.35, 0.65, abs(fract(along * 34.0) - 0.5) * 2.0) * (1.0 - smoothstep(-0.018, -0.006, d)) * select(1.0, 0.25, t > 0.3 && t < 0.42); }
  if (kind == 1) { let s = in.more.y + along; let side = across / half; let rib = smoothstep(0.3, 0.55, abs(fract(s * 7.5 + abs(side) * 0.9 + select(0.0, 0.5, side > 0.0)) - 0.5) * 2.0); tread = rib * smoothstep(0.08, 0.16, abs(side)) * (1.0 - smoothstep(-0.02, -0.004, d)); }
  let e = (d - wall * 1.15) / (wall * 0.85); let raised = in.size.w * exp(-e * e) * (0.35 + 1.3 * n);
  return vec4f(max(in.size.z * inside - tread * in.more.z + (n - 0.5) * 0.008 * inside, 0.0), raised, 0.0, 0.0);
}
struct K { @builtin(position) pos: vec4f }
@vertex fn wipe(@builtin(vertex_index) i: u32) -> K { var o: K; o.pos = vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); return o; }
@fragment fn none() -> @location(0) vec4f { return vec4f(0.0); }
`;
