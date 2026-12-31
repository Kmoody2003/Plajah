// playkit/world/pjworld/shaders.ts
//
// WGSL of the Plajah world renderer: GPU culling (three small compute passes) and the surface shaders. No three.js here.
//
// Geometry lives in arenas, one surface class each (renderer.ts). Culling keeps an arena's clusters in their stored order (mask -> prefix sum ->
// scatter). A plain atomic append would be shorter, but its order changes from frame to frame, and coplanar faces would flicker.
//
// The surface shaders are a line-by-line port of playkit/parts/photorealArchMaterials.ts (createPhotorealWebGPUArchMaterial) plus three r184's
// MeshStandardNodeMaterial lighting for one shadowed sun and one hemisphere light, so the two renderers can be compared pixel for pixel. If a
// constant changes there, change it here.
import { CLOUD_NOISE_WGSL, CLOUD_SHADE_WGSL } from '../../render/cloudShade';
import { SOFT_LOOKS, SOFT_REACH, SOFT_TAPS } from '../../render/sunWidth';

/** sRGB hex -> linear WGSL vec3 */
const C = (hex: number): string => 'vec3f(' + [16, 8, 0].map((s) => { const c = ((hex >> s) & 255) / 255; return (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(6); }).join(', ') + ')';

const STRUCTS = /* wgsl */`
struct View {
  viewProj: mat4x4f,
  planes: array<vec4f, 6>,
  camera: vec4f,        // xyz, w = 1 for a directional view
  lod: vec4f,           // pixels per metre at 1 m, max error px, shadow (1/0), cluster slots in use
  viewX: vec4f, viewY: vec4f, viewZ: vec4f,
  range: vec4f,         // the player's eye, and how far from it the world is drawn (w; 0 = any distance)
  motionNow: mat4x4f,   // world to clip without the anti-aliasing jitter, this frame and the last: the motion layer is the difference
  motionPrev: mat4x4f,
  more: vec4f,          // x: how far from the player's eye shadows are cast (0 = any distance)
};
struct Cluster { sphere: vec4f, cone: vec4f, firstVertex: u32, firstTriangle: u32, triangleCount: u32, material: u32, object: u32, level: u32, flags: u32, far: f32 };
struct Obj { sphere: vec4f, errors: vec3f, levels: u32 };
struct Vertex { a: u32, b: u32, color: u32, uv: u32, aux: f32 };          // format.ts: 18-bit positions, 9-bit octahedral normal, colour, uv, aux
`;

import { WGSL_NIGHT } from '../radiance/nightField';
import { ACROSS, PANES, WGSL_ACROSS } from '../../render/acrossStreet';
export const CULL_WGSL = /* wgsl */`${STRUCTS}
struct Args { vertexCount: u32, instanceCount: u32, firstVertex: u32, firstInstance: u32 };
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(2) var<storage, read> objects: array<Obj>;
@group(0) @binding(3) var<storage, read_write> masks: array<u32>;      // one bit per cluster slot
@group(0) @binding(4) var<storage, read_write> offsets: array<u32>;    // visible clusters before this word
@group(0) @binding(5) var<storage, read_write> visible: array<u32>;
@group(0) @binding(6) var<storage, read_write> args: Args;

fn levelOf(o: Obj) -> u32 {
  let d = select(max(distance(o.sphere.xyz, view.camera.xyz) - o.sphere.w, 1.0), 1.0, view.camera.w > 0.5);
  for (var l = i32(o.levels) - 1; l > 0; l--) { if (o.errors[l] * view.lod.x / d <= view.lod.y) { return u32(l); } }
  return 0u;
}
/** a Strata group is good enough for this view (strata.ts) */
fn fineEnough(o: Obj) -> bool {
  let d = select(max(distance(o.sphere.xyz, view.camera.xyz) - o.sphere.w, 1.0), 1.0, view.camera.w > 0.5);
  return o.errors.x * view.lod.x / d <= view.lod.y;
}
fn isVisible(c: Cluster) -> bool {
  if (c.triangleCount == 0u) { return false; }                          // an empty slot
  let o = objects[c.object];
  if ((c.flags & 2u) != 0u) {
    if (fineEnough(o)) { return false; }                                 // something simpler will do here
    if (c.level != 0xffffffffu && !fineEnough(objects[c.level])) { return false; }
  } else if (c.level != levelOf(o)) { return false; }
  let shadow = view.lod.z > 0.5;
  if (shadow && (c.flags & 1u) == 0u) { return false; }
  // distance limits are measured from the player's eye in every view, and for the object as a whole, so a building never draws in part
  var reach = select(1e30, view.range.w, view.range.w > 0.0);
  if (c.far > 0.0) { reach = min(reach, c.far); } else if (c.far < 0.0) { reach = 1e30; }
  if (shadow && view.more.x > 0.0) { reach = min(reach, view.more.x); }
  if (reach < 1e29 && distance(o.sphere.xyz, view.range.xyz) >= reach + o.sphere.w) { return false; }
  for (var p = 0; p < 6; p++) { if (dot(view.planes[p].xyz, c.sphere.xyz) + view.planes[p].w < -c.sphere.w) { return false; } }
  if (!shadow && view.camera.w < 0.5) {
    let d = c.sphere.xyz - view.camera.xyz;
    if (dot(d, c.cone.xyz) >= c.cone.w * length(d) + c.sphere.w) { return false; }
  }
  return true;
}

@compute @workgroup_size(64) fn mark(@builtin(global_invocation_id) id: vec3u) {
  let count = u32(view.lod.w); var bits = 0u;
  for (var b = 0u; b < 32u; b++) { let i = id.x * 32u + b; if (i < count && isVisible(clusters[i])) { bits |= 1u << b; } }
  if (id.x * 32u < count) { masks[id.x] = bits; }
}
// parallel workgroup prefix sum over the bitmask words: keeps exact cluster order while running 256 threads wide
var<workgroup> wgSums: array<u32, 256>;
@compute @workgroup_size(256) fn scan(@builtin(local_invocation_id) lid: vec3u) {
  let tid = lid.x;
  let words = (u32(view.lod.w) + 31u) >> 5u;
  let per = (words + 255u) >> 8u;
  let start = tid * per;
  let end = min(start + per, words);
  var sum = 0u;
  for (var w = start; w < end; w++) { sum += countOneBits(masks[w]); }
  wgSums[tid] = sum;
  workgroupBarrier();
  for (var stride = 1u; stride < 256u; stride <<= 1u) {
    let idx = (tid + 1u) * (stride << 1u) - 1u;
    if (idx < 256u) { wgSums[idx] += wgSums[idx - stride]; }
    workgroupBarrier();
  }
  if (tid == 0u) { args.instanceCount = wgSums[255u]; wgSums[255u] = 0u; }
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    let idx = (tid + 1u) * (stride << 1u) - 1u;
    if (idx < 256u) { let t = wgSums[idx - stride]; wgSums[idx - stride] = wgSums[idx]; wgSums[idx] += t; }
    workgroupBarrier();
  }
  var base = wgSums[tid];
  for (var w = start; w < end; w++) { offsets[w] = base; base += countOneBits(masks[w]); }
}
@compute @workgroup_size(64) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let first = id.x * 32u; if (first >= u32(view.lod.w)) { return; }
  let bits = masks[id.x];
  for (var b = 0u; b < 32u; b++) {
    if ((bits & (1u << b)) == 0u) { continue; }
    visible[offsets[id.x] + countOneBits(bits & ((1u << b) - 1u))] = first + b;
  }
}`;

/** the vertex stage reads geometry straight from storage buffers: no vertex buffers, no per-object state */
const VERTEX = /* wgsl */`
override PER: u32 = 3u;   // corners per packed primitive: 3 for triangles, 2 for line segments
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(0) @binding(2) var<storage, read> vertices: array<Vertex>;
@group(0) @binding(3) var<storage, read> triangles: array<u32>;
@group(0) @binding(4) var<storage, read> visible: array<u32>;

struct V2F { @invariant @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) @interpolate(flat) material: u32, @location(3) uv: vec2f, @location(4) aux: f32, @location(5) color: vec3f };
fn power(flags: u32, at: u32) -> f32 { return bitcast<f32>(((flags >> at) & 255u) << 23u); }
fn unoct9(p: u32) -> vec3f {
  let e = max(vec2f(f32(i32(p << 23u) >> 23u), f32(i32(p << 14u) >> 23u)) / 255.0, vec2f(-1.0)); var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V2F {
  let c = clusters[visible[ii]]; var o: V2F;
  let t = vi / PER;
  if (t >= c.triangleCount) { o.clip = vec4f(0.0, 0.0, 2.0, 1.0); return o; }   // padding: a degenerate triangle past the far plane
  let v = vertices[c.firstVertex + ((triangles[c.firstTriangle + t] >> (8u * (vi % PER))) & 255u)];
  let q = vec3i(vec3u(v.a & 0x3ffffu, (v.a >> 18u) | ((v.b & 15u) << 14u), (v.b >> 4u) & 0x3ffffu)) - 131072;
  let p = c.sphere.xyz + vec3f(q) * power(c.flags, 8u);                 // both parts lie on one grid, so neighbours agree to the last bit
  o.clip = view.viewProj * vec4f(p, 1.0); o.world = p; o.normal = unoct9((v.b >> 22u) | ((v.color >> 24u) << 10u)); o.material = c.material; o.uv = unpack2x16snorm(v.uv) * power(c.flags, 16u); o.aux = v.aux; o.color = unpack4x8unorm(v.color).rgb;
  return o;
}`;

export const SHADOW_WGSL = /* wgsl */`${STRUCTS}${VERTEX}
@fragment fn fs() -> @location(0) vec4f { return vec4f(0.0); }
override IDS: u32 = 0u;   // renderer.ts drawDepth: which chart is in front
@fragment fn ids(@location(4) aux: f32) -> @location(0) u32 { return IDS * u32(aux + 0.5); }`;

export const SURFACE_BODY = /* wgsl */`${STRUCTS}${VERTEX}${CLOUD_NOISE_WGSL}${CLOUD_SHADE_WGSL}
override CLASS: u32 = 0u;
// the mesh surfaces (facade, cityGlass) also read: mesh = orm layer, height layer, relief depth, spare | uvT = uv scale xy, offset xy | bits = vertex colours,
// metal trim, metres per repeat when the wall is laid out in world metres (0 = the mesh's own UVs), lean | more = aux is a city height, drawn-wall colour
// layer, drawn-wall relief layer. A layer under 0 means no picture. For a drawn wall, reflectTint is its tint.
struct Material { tint: vec4f, reflectTint: vec4f, emissive: vec4f, phys: vec4f, flags: vec4f, tex: vec4f, wall: vec4f, mesh: vec4f, uvT: vec4f, bits: vec4f, more: vec4f };  // tint.w normalScale | reflectTint.w rough layer | phys rough, metal, weather, patina | flags ballast, heritage uplight strength, modern | tex 1/tile.xy, base layer, normal layer | wall size (0 = photo), units.xy, bond
struct Scene {
  shadowMatrix: mat4x4f,
  sunDir: vec4f,        // towards the sun; w = shadow intensity (0 = no shadow map)
  sunColor: vec4f,      // w = shadow bias
  sky: vec4f,           // hemisphere sky colour * intensity; w = shadow normal bias
  ground: vec4f,        // w = shadow radius / map size
  look: vec4f,          // night, wet, overcast
  sunTint: vec4f,       // the sun's colour without its strength (the game's glass and street-bounce tint)
  env: vec4f,           // environment map: intensity (0 = none), texel width, texel height, top mip
  giUp: vec4f,          // bounce light from above; w = how much of it is warm interior light
  giDown: vec4f,        // bounce light from below; w = weight of the bounce on a surface when there is a horizon lobe
  giHorizon: vec4f,     // light from the horizon; w = 1 when there is one
  giDir: vec4f,         // towards the brightest indirect light
  hlPos: vec4f,         // the player's headlights: position; w = power (0 = off)
  hlDir: vec4f,
  fog: vec4f,           // colour; w = where it starts (metres of view depth)
  fog2: vec4f,          // x = where it is complete (0 = no fog)
  shadowMatrix2: mat4x4f, // the far cascade, when the sun's shadow is two cascades (shadowMatrix is then the near one)
  breaks: vec4f,        // near cascade from, to; far cascade from, to: fractions of the shadowed depth
  csm: vec4f,           // 1 = two cascades, camera near, shadowed depth (metres), 1 = three's PCFSoftShadowMap filter
  csm2: vec4f,          // far cascade: bias, normal bias, radius / map size; w = the sun's width, for shadows that soften with distance (0 = off, below 0 = reversed depth)
  envTurn: mat3x3f,     // turns a direction into the environment map's own frame (three's scene.environmentRotation)
  points: array<Point, 12>, // the game's point lights, fog2.y of them
  air: array<vec4f, 16>, // the game's own haze: numbers for the airColor() it supplies (PJRendererOptions.air)
  clouds: array<vec4f, 2>, // clouds that shade the land (playkit/render/cloudShade.ts, packCloudShade); [0].w = 0: none
};
struct Point { at: vec4f, light: vec4f };   // position, cutoff distance (0 = none) | colour * intensity, decay
@group(1) @binding(0) var<uniform> scene: Scene;
@group(1) @binding(1) var<storage, read> materials: array<Material>;
@group(1) @binding(2) var samp: sampler;
@group(1) @binding(3) var texBase: texture_2d_array<f32>;
@group(1) @binding(4) var texNormal: texture_2d_array<f32>;
@group(1) @binding(5) var texRough: texture_2d_array<f32>;
@group(1) @binding(6) var shadowSamp: sampler_comparison;
@group(1) @binding(7) var shadowMap: texture_depth_2d;
@group(1) @binding(8) var envSamp: sampler;
@group(1) @binding(9) var envMap: texture_2d<f32>;   // three's prefiltered environment (PMREM, the packed CubeUV layout)
@group(1) @binding(10) var texHeight: texture_2d_array<f32>;
@group(1) @binding(11) var texWallA: texture_2d_array<f32>;
@group(1) @binding(12) var texWallN: texture_2d_array<f32>;
@group(1) @binding(13) var shadowMap2: texture_depth_2d;
// the 'ground' surface's pictures: two sizes, colour and normal + roughness each
@group(1) @binding(14) var texGround: texture_2d_array<f32>;
@group(1) @binding(15) var texGroundN: texture_2d_array<f32>;
@group(1) @binding(16) var texSmall: texture_2d_array<f32>;
@group(1) @binding(17) var texSmallN: texture_2d_array<f32>;
@group(1) @binding(18) var<storage, read> night: Night;   // street lamps, headlamps and their bounced light (world/radiance/nightField.ts)

@group(1) @binding(19) var lampLists: texture_2d<u32>;   // lampLists.ts: a bit for each night lamp that reaches a 16-pixel square; one pixel in size = not made

const PI = 3.141592653589793;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
${WGSL_NIGHT}
fn hash2(v: vec2f) -> f32 { return fract(sin(dot(v, vec2f(127.1, 311.7))) * 43758.5453); }

/** sunlight the street and the walls opposite throw back at a wall, per unit of albedo (streetBounceTsl in photorealArchMaterials.ts) */
fn streetBounce(p: vec3f, n: vec3f) -> vec3f {
  let day = sat(scene.sunDir.y) * (1.0 - scene.look.x) * (1.0 - scene.look.z * 0.75);
  let low = mix(0.42, 1.0, exp(max(p.y, 0.0) * (-1.0 / 32.0)));
  return ${C(0xfff0dc)} * scene.sunTint.rgb * clamp(1.0 - n.y, 0.0, 2.0) * low * day * facingLit(n) * ${ACROSS ? "0.42" : "0.26"};
}
${WGSL_ACROSS}
struct Surface { color: vec3f, emissive: vec3f, normal: vec3f, roughness: f32, metalness: f32, ao: f32 };
struct Common { p: vec3f, n: vec3f, wall: f32, bHash: f32, bHash2: f32, night: f32, horiz: f32, uvWall: vec2f, uvAny: vec2f, metres: vec2f, wallT: vec3f, anyT: vec3f, anyB: vec3f, dist: f32 };
fn common_(in: V2F, m: Material) -> Common {
  var c: Common; c.p = in.world; c.n = normalize(in.normal);
  c.wall = sat(1.0 - abs(c.n.y));
  let cell = floor(c.p.xz / 44.0); c.bHash = hash2(cell); c.bHash2 = hash2(cell + vec2f(17.3, 41.9));
  c.night = smoothstep(0.12, 0.92, scene.look.x);
  c.horiz = select(c.p.x, c.p.z, abs(c.n.x) > 0.5);
  let xDom = abs(c.n.x) > abs(c.n.z); let yDom = abs(c.n.y) > 0.62;
  c.uvWall = select(c.p.xy, c.p.zy, xDom) * m.tex.xy;
  c.uvAny = select(c.uvWall, c.p.xz * m.tex.xy, yDom); c.metres = select(select(c.p.xy, c.p.zy, xDom), c.p.xz, yDom);
  c.wallT = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), xDom);
  c.anyT = select(c.wallT, vec3f(1.0, 0.0, 0.0), yDom);
  c.anyB = select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), yDom);
  c.dist = distance(c.p, view.camera.xyz);
  return c;
}

fn opaqueSurface(c: Common, m: Material) -> Surface {
  let lb = u32(m.tex.z); let ln = u32(m.tex.w); let lr = u32(m.reflectTint.w); var s: Surface; let drawn = m.wall.x > 0.0;
  let p = c.p; let ws = m.phys.z; let metal = m.phys.y;
  // both kinds of wall go through one pipeline, so the gradients are taken before the branch
  let uv = select(c.uvAny, c.metres / max(m.wall.x, 1e-3), drawn); let gx = dpdx(uv); let gy = dpdy(uv);
  let guv = vec2f(c.horiz, p.y) / 8.0; let hx = dpdx(guv); let hy = dpdy(guv);
  var base: vec3f; var rgh: f32; var grimeT = vec2f(0.0);
  if (drawn) {
    // sampleWall(): each brick, block or panel borrows the picture of another one; whole units across, pairs of courses up, so the joints still meet
    let course = floor(uv.y * m.wall.z); let unit = vec2f(floor(uv.x * m.wall.y + fract(course * 0.5) * 2.0 * m.wall.w), course);
    let pick = fract(sin(vec2f(dot(unit, vec2f(127.1, 311.7)), dot(unit, vec2f(269.5, 183.3)))) * 43758.5453);
    let cells = vec2f(m.wall.y, m.wall.z / 2.0); let suv = uv + floor(pick * cells) / cells;
    base = textureSampleGrad(texBase, samp, suv, lb, gx, gy).rgb * unitTone(pick.x, max(length(gx), length(gy)) * m.wall.y); let nr = textureSampleGrad(texNormal, samp, suv, ln, gx, gy).rgb;
    let xy = nr.xy * 2.0 - 1.0; rgh = nr.z; grimeT = textureSampleGrad(texRough, samp, guv, lr, hx, hy).rg;
    s.normal = normalize(c.anyT * xy.x + c.anyB * xy.y + c.n * sqrt(max(0.01, 1.0 - dot(xy, xy))));
  } else {
    base = textureSampleGrad(texBase, samp, uv, lb, gx, gy).rgb; rgh = textureSampleGrad(texRough, samp, uv, lr, gx, gy).g;
    let tn = textureSampleGrad(texNormal, samp, uv, ln, gx, gy).rgb * 2.0 - 1.0;
    s.normal = normalize(c.anyT * (tn.x * m.tint.w) + c.anyB * (tn.y * m.tint.w) + c.n * max(0.08, tn.z));
  }
  let blkH = hash2(floor(vec2f(c.horiz / 2.4, p.y / 1.2)));
  let aa = 1.0 - smoothstep(140.0, 480.0, c.dist);
  let blkVar = select(1.0 + (blkH - 0.5) * 0.09 * ws * c.wall * aa, 1.0, drawn);
  let storyF = fract(p.y / 3.7);
  let ledge = 1.0 - (1.0 - smoothstep(0.0, 0.24, 1.0 - storyF)) * 0.16 * ws * c.wall * aa;
  let h1 = fract(sin(floor((p.x + p.z) * 2.15) * 12.9898) * 43758.5453); let h2 = fract(h1 * 7.13 + 0.37);
  let run1 = fract(p.y / (4.2 + h2 * 5.8) + h1);
  let streak = select(smoothstep(0.64, 0.96, h1) * pow(run1, 1.85) * aa, smoothstep(0.34, 0.86, grimeT.g) * (0.35 + storyF * 0.65), drawn) * c.wall;
  let soot = select(0.0, smoothstep(0.44, 0.80, grimeT.r), drawn);
  let grime = (1.0 - smoothstep(0.0, 16.0, p.y)) * 0.30 * c.wall;
  let macro1 = sin(p.x * 0.055 + sin(p.z * 0.042)) * sin(p.z * 0.06 + p.y * 0.015) * 0.5 + 0.5;
  let dark = clamp((1.0 - soot * ((1.0 - metal) * 0.22 + 0.05)) * (1.0 - (streak * 0.32 + grime + macro1 * 0.15) * ws), 0.48, 1.08);
  let raw = base * m.tint.rgb * blkVar * ledge * dark;
  let patS = smoothstep(0.32, 0.78, macro1 * 0.65 + streak * 0.7);
  let pat = mix(raw, mix(raw * 0.85 + ${C(0x569480)} * 0.22, ${C(0x30281e)}, patS * 0.48), m.phys.w);
  let top = smoothstep(0.68, 0.90, c.n.y);
  let baseCol = mix(pat, mix(${C(0x2e3033)}, ${C(0x474540)}, macro1), top * 0.78 * m.flags.x);
  let wet = scene.look.y;
  let wallWet = wet * (0.62 + streak * 0.34 + (1.0 - smoothstep(0.0, 14.0, p.y)) * 0.22);
  let surfWet = sat(mix(wallWet, wet, top));
  s.color = baseCol * (1.0 - surfWet * 0.36 * (1.0 - metal));
  let dry = clamp(rgh * m.phys.x + (macro1 - 0.45) * select(0.18, 0.07, drawn) * ws + soot * 0.12 + grime * 0.5, 0.12, 0.97);
  s.roughness = mix(dry, max(0.10, dry * 0.24), surfWet); s.metalness = metal;

  let tier = fract(p.y / 16.0); let cone = pow(max(sin(c.horiz * 0.74 + c.bHash * 6.283), 0.0), 4.0);
  let beam = (1.0 - smoothstep(0.0, 0.88, tier)) * smoothstep(0.0, 0.06, tier);
  let crown = smoothstep(32.0, 88.0, p.y) * (0.45 + cone * 0.55);
  let up = smoothstep(0.34, 0.42, c.bHash) * c.wall * (beam * cone * 0.72 + crown * 0.68);
  let heritage = s.color * mix(${C(0xffbd66)}, ${C(0xffd694)}, c.bHash2) * up * c.night * 1.15 * m.flags.y;
  let high = smoothstep(42.0, 125.0, p.y);
  let para = smoothstep(0.90, 0.985, fract(p.y / 14.8)) * c.wall;
  let fin = smoothstep(0.92, 0.99, abs(sin(c.horiz * 0.24 + c.bHash * 3.14))) * high * c.wall;
  let sig = smoothstep(0.71, 0.73, c.bHash); let cons = smoothstep(0.29, 0.31, c.bHash) * (1.0 - sig);
  let hue = mix(${C(0xfce6b8)}, mix(${C(0x6bd1ff)}, ${C(0x42e0ad)}, smoothstep(0.50, 0.72, c.bHash2)), smoothstep(0.25, 0.50, c.bHash2));
  let metalEm = (hue * sat(para * (0.45 + high * 0.55) + fin * 0.65) * sig * 1.45 + ${C(0xf5e0bc)} * para * high * 0.70 * cons * 0.75) * c.night * m.flags.z;
  s.emissive = heritage + metalEm + m.emissive.rgb * mix(0.25, 1.35, c.night) + s.color * streetBounce(p, c.n) * (1.0 - metal * 0.45);
  return s;
}

fn stainedSurface(c: Common) -> Surface {
  var s: Surface; let p = c.p;
  let mull = smoothstep(0.06, 0.14, abs(fract(c.horiz / 1.15) - 0.5)); let bar = smoothstep(0.04, 0.09, abs(fract(p.y / 1.45) - 0.5));
  let q = fract(vec2f(c.horiz * 2.8 + p.y * 1.5, c.horiz * 2.8 - p.y * 1.5));
  let lead = smoothstep(0.08, 0.16, q.x) * (1.0 - smoothstep(0.84, 0.92, q.x)) * smoothstep(0.08, 0.16, q.y) * (1.0 - smoothstep(0.84, 0.92, q.y));
  let mask = mull * bar * lead; let h = hash2(floor(vec2f(c.horiz * 0.9, p.y * 0.7)));
  let jewel = mix(mix(${C(0xad6b1a)}, ${C(0x751714)}, smoothstep(0.38, 0.52, h)), ${C(0x182957)}, smoothstep(0.68, 0.84, h));
  s.color = mix(${C(0x0c0c0e)}, jewel * 0.34, mask);
  s.emissive = mix(jewel, ${C(0xf29e38)}, 0.38) * mask * mix(0.03, 1.25, smoothstep(0.18, 0.92, scene.look.x));
  s.normal = c.n; s.roughness = 0.15; s.metalness = 0.14;
  return s;
}

fn glassSurface(c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let N = c.n;
  let baseTex = textureSample(texBase, samp, c.uvWall, u32(m.tex.z)).rgb; let rgh = textureSample(texRough, samp, c.uvWall, u32(m.reflectTint.w)).g;
  let tn = textureSample(texNormal, samp, c.uvWall, u32(m.tex.w)).rgb * 2.0 - 1.0;
  s.normal = normalize(c.wallT * (tn.x * m.tint.w) + vec3f(0.0, tn.y * m.tint.w, 0.0) + N * max(0.18, tn.z));
  let nightK = scene.look.x; let wet = scene.look.y; let overcast = scene.look.z;
  let gN = normalize(vec3f(N.x + 1e-5, 0.0, N.z)); let gT = normalize(vec3f(-gN.z, 0.0, gN.x)); let V = normalize(p - view.camera.xyz);
  let vWall = smoothstep(0.45, 0.85, c.wall); let ground = 1.0 - step(4.6, p.y);
  let bayW = mix(2.3, 3.0, ground); let floorH = mix(3.7, 4.6, ground); let along = dot(p.xz, gT.xz);
  let floorV = mix((p.y - 4.6) / 3.7 + 1.0, p.y / 4.6, ground);
  let uvC = vec2f(along / bayW, floorV); let pane = floor(uvC); let bayF = fract(uvC); let room = floor(vec2f(uvC.x * 0.5, floorV));
  let far = smoothstep(140.0, 260.0, c.dist);
  let h = mix(hash2(room + vec2f(3.1, 7.7)), 0.5, far); let h2 = mix(hash2(pane + vec2f(11.3, 19.7)), 0.5, far); let h3 = mix(hash2(room + vec2f(29.3, 5.3)), 0.5, far);
  let rf = vec2f(fract(uvC.x * 0.5), bayF.y);
  let rd = vec3f(dot(V, gT) / (bayW * 2.0), V.y / floorH, max(dot(V, -gN), 0.06) / mix(3.6, 5.6, ground));
  let sx = mix(-1e-4, 1e-4, step(0.0, rd.x)); let sy = mix(-1e-4, 1e-4, step(0.0, rd.y));
  let tx = (step(0.0, rd.x) - rf.x) / (rd.x + sx); let ty = (step(0.0, rd.y) - rf.y) / (rd.y + sy); let tz = 1.0 / rd.z;
  let tHit = min(tz, min(tx, ty)); let hit = vec3f(rf + rd.xy * tHit, rd.z * tHit);
  let isBack = step(tz, min(tx, ty)); let isY = (1.0 - isBack) * step(ty, tx); let isCeil = isY * step(0.0, rd.y); let isFloor = isY - isCeil; let isSide = 1.0 - isBack - isY;
  let cg = fract(hit.xz * 2.0);
  let troffer = smoothstep(0.18, 0.26, cg.x) * (1.0 - smoothstep(0.74, 0.82, cg.x)) * smoothstep(0.22, 0.30, cg.y) * (1.0 - smoothstep(0.70, 0.78, cg.y)) * isCeil;
  let desk = mix(mix(0.56, 0.72, ground), 1.0, smoothstep(0.28, 0.34, hit.y));
  let wallTone = mix(mix(${C(0x474036)}, ${C(0x2e3640)}, h), ${C(0xa08e78)}, ground); let floorTone = mix(${C(0x141312)}, ${C(0x746b60)}, ground);
  let box = mix(${C(0x525257)}, ${C(0xa6a29a)}, ground) * isCeil + floorTone * isFloor + wallTone * desk * isBack + wallTone * (0.50 + (1.0 - hit.z) * 0.42) * isSide;
  let edgeAO = 0.56 + smoothstep(0.0, 0.14, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.14, min(hit.y, 1.0 - hit.y)) * 0.44;
  let inBlind = step(0.38 + h3 * 0.44, bayF.y) * step(0.52, h2) * (1.0 - ground) * (1.0 - far);
  let slat = (0.62 + (sin(bayF.y * 54.0) * 0.5 + 0.5) * 0.38) * (0.22 + h3 * 0.14);
  let boxShade = mix(box * edgeAO, ${C(0x29292b)}, far);
  let clust = hash2(vec2f(c.bHash * 19.3 + pane.y * 0.37, floor(pane.y * 0.5)));
  let occ = select(select(0.78, 0.66, c.bHash > 0.30), 0.52, c.bHash > 0.68);
  let roomLit = mix(smoothstep(occ, occ + 0.10, mix(h, clust, 0.48)), 1.0 - occ, far);
  let lit = sat(max(roomLit, ground * smoothstep(0.22, 0.55, h3)));
  let lamp = mix(mix(${C(0xffd694)}, ${C(0xd6ecff)}, smoothstep(0.58, 0.92, h3)), ${C(0xffd18f)}, ground * 0.65);
  let dayIn = (0.44 + ground * 0.22) * (1.0 - nightK * 0.84) * (1.0 - overcast * 0.25);
  let lampK = lit * (0.20 + nightK * 1.15) * (0.55 + h2 * 0.45);
  let roomBase = boxShade * (lamp * lampK + dayIn) + lamp * troffer * lampK * 0.95;
  let roomCol = mix(roomBase, ${C(0xf2e8db)} * slat * (lamp * (lampK * 0.5) + dayIn + 0.18), inBlind);
  let bow = (bayF - 0.5) * (1.0 - smoothstep(60.0, 200.0, c.dist)) * ${PANES ? '(h2 * 0.030 - 0.009)' : '0.0'};   // sealed panes bow (cityGlassSurface)
  let pn = normalize(N + vec3f((h2 - 0.5) * 0.020, (h3 - 0.5) * 0.014, (h - 0.5) * 0.020) + gT * bow.x + vec3f(0.0, bow.y, 0.0)); let R = V - pn * (dot(V, pn) * 2.0);
  let fres = clamp(0.11 + pow(sat(1.0 - abs(dot(V, pn))), 4.2) * 0.69, 0.04, 0.80);
  let sy1 = scene.sunDir.y; let elev = sat(sy1 * 1.7); let gold = smoothstep(0.02, 0.14, sy1) * (1.0 - smoothstep(0.24, 0.48, sy1));
  let ray = min(3200.0, (1500.0 - p.y) / max(R.y, 0.22)); let cl = (p.xz + R.xz * ray) / 1800.0;
  let cw1 = sin(cl.x * 2.3 + sin(cl.y * 1.7) * 0.9) * 0.5 + 0.5; let cw2 = sin(cl.y * 3.1 - cl.x * 1.4 + 1.3) * 0.5 + 0.5; let band = cw1 * 0.62 + cw2 * 0.38;
  let horizon = mix(mix(${C(0x9fb8d4)}, ${C(0xbfd4e8)}, elev), ${C(0xd98f55)}, gold * 0.72);
  let zenith = mix(mix(${C(0x284d8a)}, ${C(0x1f52a0)}, elev), ${C(0x243b6d)}, gold * 0.58);
  let clouds = mix(mix(horizon, zenith, smoothstep(0.0, 0.55, R.y)), mix(${C(0xf5c898)}, ${C(0xf2f6fa)}, elev), smoothstep(0.48, 0.80, band) * smoothstep(0.06, 0.28, R.y) * 0.42);
  let sky = mix(clouds, mix(${C(0x6e7884)}, ${C(0x363e49)}, smoothstep(0.0, 0.62, R.y)), overcast);
  let street = smoothstep(-0.35, 0.08, R.y);
  let canyon = mix(mix(${C(0x5c5f61)}, ${C(0x9c968c)}, street), mix(${C(0x0a0c0f)}, ${C(0x201d1a)}, street), max(nightK, overcast * 0.45)); let cv = mix(0.28, 0.88, smoothstep(3.0, 38.0, p.y));
  let far4 = acrossStreet(p, R, gN, c.dist);
  let refl = mix(mix(canyon, sky, smoothstep(mix(0.14, -0.02, cv), mix(0.36, 0.12, cv), R.y)), far4.rgb, far4.a);
  let rawGlass = baseTex * m.tint.rgb; let glassBase = mix(rawGlass, vec3f(dot(rawGlass, vec3f(0.299, 0.587, 0.114)) * 0.82), overcast * 0.70);
  let jamb = 1.0 - smoothstep(0.448, 0.498, abs(bayF.x - 0.5)) * (1.0 - smoothstep(70.0, 165.0, c.dist)) * vWall * 0.68;
  let slab = mix(1.0, smoothstep(0.0, 0.05, bayF.y) * (1.0 - smoothstep(0.93, 1.0, bayF.y)), vWall * (1.0 - ground * 0.4));
  let sheen = mix(m.reflectTint.rgb, ${C(0x8a939e)}, overcast * 0.60);
  let day = mix(roomCol * mix(vec3f(1.0), m.reflectTint.rgb, 0.22), refl * sheen, clamp(fres * mix(0.58, 0.92, cv), 0.06 + far4.a * 0.24, 0.78));
  let sheetW = mix(0.28, 0.06, ground); let sheet = glassBase * sheetW + day * (1.0 - sheetW * 0.45);
  s.color = mix(glassBase * 0.90, mix(glassBase * 0.30, sheet, slab), vWall) * jamb;
  let glow = mix(boxShade * lamp * lampK * 0.90 + lamp * troffer * lampK * 0.75, lamp * lampK * slat * 0.40, inBlind) * slab * vWall * mix(0.08, 1.25, c.night) * jamb;
  let rim = refl * mix(sheen, ${C(0xd8dee4)}, 0.5) * fres * mix(mix(0.95, 0.62, cv), 0.14, smoothstep(0.18, 0.90, nightK)) * slab * vWall * jamb;
  let crown = smoothstep(65.0, 140.0, p.y) * smoothstep(0.88, 0.98, fract(p.y / 14.8)) * c.wall;
  let sig = mix(${C(0xf8e0ad)}, ${C(0x6cd6ff)}, smoothstep(0.35, 0.65, c.bHash2)) * smoothstep(0.71, 0.73, c.bHash) * crown * c.night * 0.95;
  // by day a room is lit from inside and through its own glass, not by the light on the wall outside
  let dayRoom = lamp * lit * 0.24 + ${C(0xe6f0ff)} * exp(rd.z * tHit * -1.5) * sat(scene.sunDir.y) * 0.26;
  let dayGlow = mix(boxShade * mix(2.4, 2.2, ground) * dayRoom + lamp * troffer * lit * 0.42, ${C(0xf2e8db)} * slat * 0.10, inBlind)
    * mix(vec3f(1.0), m.reflectTint.rgb, 0.35) * (1.0 - fres) * (1.0 - nightK) * slab * vWall * jamb;
  s.emissive = glow + dayGlow + sig + rim;
  s.roughness = mix(clamp(rgh * m.phys.x * 1.25, 0.06, 0.30), 0.045, wet * 0.65); s.metalness = m.phys.y * 0.35;
  return s;
}

// ---- the city's meshes: line-by-line ports of games/apex/src/tsl/apexMaterialsTsl.ts (createApexFacadeTslMaterial without its landmark branch,
// createApexGlassTslMaterial, archSkyReflectionTsl, apexHeadlightSpotTsl) and playkit/render/liveLighting.ts (the bounce light of
// enhanceMaterialWithPlaykitGi, without its close-up roughness noise and per-place lookup). If a constant changes there, change it here.
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
struct CityLevel { y: f32, seed: f32 };
/** height above the building's base and its 0..1 seed, from the packed vertex number (cityBatch.ts: CITY_SEED_STEP 2048, CITY_SEED_LEVELS 32) */
fn cityLevel(aux: f32, worldY: f32, sweep: f32, on: f32) -> CityLevel {
  if (on < 0.5) { return CityLevel(worldY, sweep * 0.5 + 0.5); }
  let idx = floor((aux + 1024.0) / 2048.0);
  return CityLevel(aux - idx * 2048.0, (idx + 0.5) / 32.0);
}
fn citySky(R: vec3f, p: vec3f, glint: f32) -> vec3f {
  let sunDir = scene.sunDir.xyz; let ry = R.y; let overcast = scene.look.z;
  let sunElev = sat(sunDir.y * 1.7);
  let gold = smoothstep(0.02, 0.14, sunDir.y) * (1.0 - smoothstep(0.24, 0.46, sunDir.y));
  let canyon = mix(vec3f(0.025, 0.036, 0.056), vec3f(0.10, 0.115, 0.145), smoothstep(-0.45, 0.02, ry));
  let horizDay = mix(mix(vec3f(0.46, 0.58, 0.74), vec3f(0.54, 0.70, 0.88), sunElev), vec3f(0.84, 0.54, 0.32), gold * 0.75);
  let zenithDay = mix(mix(vec3f(0.10, 0.26, 0.58), vec3f(0.08, 0.28, 0.66), sunElev), vec3f(0.12, 0.22, 0.46), gold * 0.65);
  var sky = mix(horizDay, zenithDay, smoothstep(-0.02, 0.52, ry));
  let cl = (p.xz + R.xz * min(3200.0, (1500.0 - p.y) / max(ry, 0.22))) / 1100.0;
  let cw1 = sin(cl.x * 2.3 + sin(cl.y * 1.7) * 0.9) * 0.5 + 0.5; let cw2 = sin(cl.y * 3.1 - cl.x * 1.4 + 1.3) * 0.5 + 0.5;
  let clMask = smoothstep(0.48, 0.80, cw1 * 0.62 + cw2 * 0.38) * smoothstep(0.02, 0.24, ry);
  sky = mix(sky, mix(vec3f(0.96, 0.78, 0.58), vec3f(0.96, 0.97, 0.98), sunElev), clMask * 0.48);
  let envDay = mix(canyon, sky, smoothstep(-0.08, 0.05, ry));
  let sDot = max(dot(R, normalize(sunDir)), 0.0);
  let sunTint = mix(vec3f(1.0, 0.68, 0.36), vec3f(1.0, 0.95, 0.86), sat(sunDir.y * 1.8));
  let sunGlint = sunTint * (pow(sDot, 54.0) * 1.25 + pow(sDot, 9.0) * 0.14);
  let envNight = mix(vec3f(0.11, 0.125, 0.175), vec3f(0.055, 0.09, 0.19), smoothstep(-0.05, 0.58, ry)) + vec3f(0.085, 0.068, 0.052) * (1.0 - smoothstep(-0.18, 0.14, ry));
  let cloudSky = mix(vec3f(0.43, 0.47, 0.52), vec3f(0.19, 0.23, 0.28), smoothstep(0.0, 0.65, ry));
  let diffuseSky = mix(envDay, cloudSky, overcast * smoothstep(-0.08, 0.06, ry));
  let sunVisible = (1.0 - overcast) * smoothstep(-0.04, 0.08, sunDir.y);
  return mix(diffuseSky + sunGlint * sunVisible * glint, envNight, scene.look.x);
}
fn headlight(p: vec3f, n: vec3f, base: vec3f) -> vec3f {
  let toFrag = p - scene.hlPos.xyz; let dist = length(toFrag); let L = toFrag / max(dist, 0.25); let fwd = dot(L, scene.hlDir.xyz);
  let wide = smoothstep(0.56, 0.90, fwd); let core = smoothstep(0.86, 0.992, fwd);
  let vCut = smoothstep(-0.48, -0.02, L.y) * (1.0 - smoothstep(0.14, 0.42, L.y));
  let atten = 1.0 / (1.0 + dist * 0.048 + dist * dist * 0.0019);
  let nearFill = (1.0 - smoothstep(2.0, 20.0, dist)) * smoothstep(0.26, 0.78, fwd) * 0.60;
  let ndl = 0.48 + sat(dot(n, -L)) * 0.52;
  let energy = ((wide * 1.35 + core * 1.90) * vCut + nearFill) * atten * ndl * scene.hlPos.w;
  return (base + vec3f(0.085, 0.085, 0.09)) * vec3f(1.00, 0.94, 0.84) * energy * 1.60;
}
fn giBounce(n: vec3f, albedo: vec3f, metal: f32, strength: f32) -> vec3f {
  let hemi = mix(scene.giDown.rgb, scene.giUp.rgb, sat(n.y * 0.5 + 0.5));
  var incident = hemi; var alb = albedo;
  if (scene.giHorizon.w > 0.5) {
    incident = mix(hemi, scene.giHorizon.rgb, sat(dot(n, scene.giDir.xyz) * 0.5 + 0.5) * 0.34);
    alb = albedo * (1.0 - sat(metal) * 0.75) * scene.giDown.w;
  }
  return mix(incident, vec3f(0.55, 0.34, 0.14), scene.giUp.w * 0.65) * alb * strength;
}

fn facadeSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let nG = c.n;
  let sweep = sin(dot(p.xz, vec2f(0.061, 0.037)));
  let lv = cityLevel(in.aux, p.y, sweep, m.more.x); let levelY = lv.y; let bSeed = lv.seed; let bAge = fract(bSeed * 7.31);
  let tile = m.bits.z; let world = tile > 0.0; let drawn = world && m.wall.x > 0.0 && m.more.y >= 0.0 && m.more.z >= 0.0; let hasOrm = m.mesh.x >= 0.0; let lean = m.bits.w > 0.5;
  // walls run along their horizontal tangent (right-handed with up and the face normal), roofs on x / -z
  let nA = abs(nG); let isRoof = step(max(nA.x, nA.z), nA.y);
  let nH = normalize(vec3f(nG.x + 1e-5, 0.0, nG.z)); let tH = vec3f(nH.z, 0.0, -nH.x);
  let metres = mix(vec2f(dot(p, tH), levelY), vec2f(p.x, -p.z), isRoof);
  let worldT = mix(tH, vec3f(1.0, 0.0, 0.0), isRoof); let worldB = mix(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, -1.0), isRoof);
  let meshUv = in.uv * m.uvT.xy + m.uvT.zw;
  var uv = select(meshUv, metres / max(tile, 1e-3), world);
  // every gradient is taken here, before anything branches on the material
  let gx = dpdx(uv); let gy = dpdy(uv); let wm = metres / max(m.wall.x, 1e-3); let wx = dpdx(wm); let wy = dpdy(wm);
  let dp1 = dpdx(p); let dp2 = dpdy(p); let mx = dpdx(meshUv); let my = dpdy(meshUv);
  let tA = normalize(vec3f(nG.z + 1e-5, 0.0, -nG.x)); let alongM = dot(p.xz, tA.xz); let colU = alongM / 0.62 + bSeed * 17.0; let colW = fwidth(colU);
  let V = normalize(view.camera.xyz - p);

  var heightRel = 0.5; let relief = m.mesh.y >= 0.0 && !world;
  if (relief) {
    let lh = u32(m.mesh.y); let tP = normalize(vec3f(-nH.z + 1e-5, 0.0, nH.x)); let shift = vec2f(dot(V, tP), V.y);
    let depth = m.mesh.z * (1.0 - smoothstep(24.0, 72.0, c.dist));
    let h0 = textureSampleGrad(texHeight, samp, uv, lh, gx, gy).r;
    let h1 = textureSampleGrad(texHeight, samp, uv + shift * (h0 - 0.5) * depth, lh, gx, gy).r;
    uv = uv + shift * (mix(h0, h1, 0.5) - 0.5) * depth; heightRel = h1;
  }
  var raw = vec3f(0.5); var N = nG; var drawnRough = 0.8;
  if (drawn) {
    // sampleWall(): each brick, block or panel borrows the picture of another one; whole units across, pairs of courses up, so the joints still meet
    let course = floor(wm.y * m.wall.z); let unit = vec2f(floor(wm.x * m.wall.y + fract(course * 0.5) * 2.0 * m.wall.w), course);
    let pick = fract(sin(vec2f(dot(unit, vec2f(127.1, 311.7)), dot(unit, vec2f(269.5, 183.3)))) * 43758.5453);
    let cells = vec2f(m.wall.y, m.wall.z / 2.0); let suv = wm + floor(pick * cells) / cells;
    raw = textureSampleGrad(texWallA, samp, suv, u32(max(m.more.y, 0.0)), wx, wy).rgb * m.reflectTint.rgb * unitTone(pick.x, max(length(wx), length(wy)) * m.wall.y);
    let nr = textureSampleGrad(texWallN, samp, suv, u32(max(m.more.z, 0.0)), wx, wy).rgb; let xy = nr.xy * 2.0 - 1.0; drawnRough = nr.z;
    N = normalize(worldT * xy.x + worldB * xy.y + nG * sqrt(max(0.01, 1.0 - dot(xy, xy))));
  } else {
    if (m.tex.z >= 0.0) { raw = textureSampleGrad(texBase, samp, uv, u32(m.tex.z), gx, gy).rgb; }
    if (m.tex.w >= 0.0) {
      let tn = textureSampleGrad(texNormal, samp, uv, u32(m.tex.w), gx, gy).rgb * 2.0 - 1.0; let ns = m.tint.w;
      if (world) { N = normalize(worldT * (tn.x * ns) + worldB * (tn.y * ns) + nG * tn.z); }
      else {
        // three's tangent frame from screen-space derivatives (no tangents on the mesh)
        let q1 = cross(dp2, nG); let q0 = cross(nG, dp1); let T = q1 * mx.x + q0 * my.x; let B = q1 * mx.y + q0 * my.y;
        let k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
        N = normalize(T * (tn.x * ns * k) + B * (tn.y * ns * k) + nG * tn.z);
      }
    }
  }
  var col = raw * m.tint.rgb;
  // continuous weathering across cell boundaries
  let streak = sin(dot(p.xz, vec2f(1.37, 1.91)) + sweep * 3.0) * 0.5 + 0.5;
  let wall = 1.0 - smoothstep(0.35, 0.6, abs(nG.y));
  let splash = (1.0 - smoothstep(0.08, 1.65, levelY)) * wall;
  let stain = splash * (streak * 0.18 + 0.12);
  let canyonAO = mix(0.78, 1.0, smoothstep(0.0, 18.0, levelY));
  let lum = dot(col, LUMA); let mortarAO = smoothstep(0.06, 0.48, lum);
  col = col * (vec3f(1.0) + vec3f(0.045, 0.018, -0.015) * sweep) * (0.88 + mortarAO * 0.14) * canyonAO * (1.0 - stain);
  if (relief) { col *= mix(0.9, 1.04, heightRel); }
  // per-building identity, then the contact shadow at the pavement and the undersides of ledges
  col = col * mix(vec3f(0.95, 0.965, 0.99), vec3f(1.035, 1.0, 0.955), bSeed) * (0.93 + fract(bSeed * 3.17) * 0.12);
  col = col * (1.0 - (1.0 - smoothstep(-0.1, 0.9, levelY)) * wall * 0.2) * mix(1.0, 0.72, smoothstep(0.25, 0.9, -nG.y));
  var grime = 0.0;
  if (!lean) {
    // dirt runs hanging under each storey ledge in random columns, plus broad rain staining on older buildings
    let colF = fract(colU); let colR = hash2(vec2f(floor(colU), bSeed * 31.0));
    let storeyT = fract(levelY / 3.6 + colR * 0.3);
    let drip = pow(storeyT, 3.0) * step(0.55, colR) * smoothstep(0.0, 0.5, min(colF, 1.0 - colF));
    let dripAA = mix(0.056, drip, 1.0 - smoothstep(0.35, 1.0, colW));
    let rainBand = smoothstep(0.62, 1.0, sin(alongM * 0.83 + sin(levelY * 0.11 + bSeed * 6.2) * 1.7 + bSeed * 40.0) * 0.5 + 0.5);
    grime = sat(wall * (dripAA * (0.55 + bAge * 0.9) + rainBand * bAge * 0.5) * smoothstep(1.2, 4.0, levelY));
    col = col * (1.0 - grime * 0.44) * mix(vec3f(1.0), vec3f(0.94, 0.91, 0.86), grime);
  }
  let wetSurface = sat(scene.look.y * (mix(1.0, 0.58 + streak * 0.32, wall) + splash * 0.42));
  col *= 1.0 - wetSurface * 0.34;
  var rough = 0.80; var metal = 0.04; s.ao = 1.0;
  if (drawn) { rough = drawnRough; metal = 0.0; }
  else if (hasOrm) {
    let orm = textureSampleGrad(texRough, samp, uv, u32(m.mesh.x), gx, gy).rgb; let ao = clamp(orm.r, 0.28, 1.0);
    rough = clamp(orm.g, 0.04, 0.97); metal = sat(orm.b);
    col *= mix(0.82, 1.05, ao); s.ao = mix(0.46, 1.0, ao);             // surfaceVisibility.masonry (playkit/world/viewDetail.ts)
  } else {
    let t = smoothstep(0.18, 0.76, lum); let trim = m.bits.y > 0.5;
    rough = select(mix(0.93, 0.80, t), mix(0.46, 0.30, t), trim); metal = select(0.0, 0.72, trim);
  }
  rough += grime * 0.08;
  // windows painted into ordinary sheets: smooth glass with a sky / canyon reflection instead of flat blue paint
  var painted = 0.0;
  if (!drawn && !lean) {
    let blue = smoothstep(1.1, 1.4, raw.b / max(raw.r, 0.04)) * (1.0 - smoothstep(0.32, 0.6, dot(raw, LUMA)));
    painted = wall * select(blue, max((1.0 - smoothstep(0.12, 0.26, rough)) * (1.0 - smoothstep(0.3, 0.5, metal)), blue * 0.8), hasOrm);
    let fres = 0.04 + pow(1.0 - sat(dot(nH, V)), 5.0) * 0.96;
    let behind = col * vec3f(0.42, 0.46, 0.52);
    let canyonRefl = mix(0.32, 0.5, smoothstep(3.0, 40.0, levelY)); let far5 = acrossStreet(p, reflect(-V, nH), nH, c.dist);
    col = mix(col, mix(behind, mix(citySky(reflect(-V, nH), p, 0.0) * canyonRefl, far5.rgb, far5.a), clamp(fres * 1.6 + 0.22, 0.0, 0.92)), painted * 0.9);
    rough = mix(rough, 0.16, painted); metal = mix(metal, 0.0, painted);
  }
  // warm street-level bounce on lower walls at night, and the player's headlights
  let streetUp = (1.0 - smoothstep(1.5, 14.5, levelY)) * scene.look.x * wall;
  var em = col * vec3f(0.24, 0.15, 0.075) * streetUp;
  if (scene.hlPos.w > 0.0) { em += headlight(p, N, col) * 0.60 * (1.0 - painted); }
  rough = mix(rough, clamp(rough * 0.26, 0.11, 0.34), wetSurface * (1.0 - painted));
  em += col * streetBounce(p, nG) * (0.8 - metal * 0.4);
  s.roughness = clamp(rough, 0.03, 0.98); s.metalness = metal; s.normal = N;
  s.emissive = em + giBounce(N, col, metal, 0.16);
  s.color = col * mix(vec3f(1.0), in.color, m.bits.x);
  return s;
}

fn cityGlassSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let p = c.p; let lv = cityLevel(in.aux, p.y, 0.0, m.more.x); let levelY = lv.y; let tint = m.tint.rgb; let night = scene.look.x;
  let gWall = 1.0 - smoothstep(0.35, 0.6, abs(c.n.y));
  let gN = normalize(vec3f(c.n.x + 1e-5, 0.0, c.n.z)); let gT = normalize(vec3f(-gN.z + 1e-5, 0.0, gN.x));
  // one storefront floor, then the office stack
  let ground = 1.0 - step(4.6, levelY); let bayW = mix(1.85, 3.0, ground); let bayH = mix(3.65, 4.6, ground);
  let along = dot(p.xz, gT.xz); let floorV = mix((levelY - 4.6) / 3.65 + 1.0, levelY / 4.6, ground);
  let uvC = vec2f(along / bayW, floorV); let f = fract(uvC); let paneId = floor(uvC); let roomId = floor(vec2f(uvC.x * 0.5, floorV));
  // the bars are box-filtered over the pixel's footprint; once a bay is a few pixels across, grid and randomness fade to their average
  let fw = max(vec2f(fwidth(along) / bayW, fwidth(levelY) / bayH), vec2f(1e-4)); let farFw = smoothstep(0.22, 0.55, max(fw.x, fw.y));
  let ex = min(f.x, 1.0 - f.x);
  let mull = 1.0 - smoothstep(0.032 - fw.x, 0.032 + fw.x, ex);
  let trans = max(smoothstep(0.955 - fw.y, 0.955 + fw.y, f.y), 1.0 - smoothstep(0.035 - fw.y, 0.035 + fw.y, f.y));
  let spand = (1.0 - ground) * smoothstep(14.0, 22.0, levelY) * mix(1.0 - smoothstep(0.11 - fw.y, 0.11 + fw.y, f.y), 0.11, farFw);
  let bars = mix(sat(mull + trans), 0.14, farFw); let gGlass = (1.0 - spand) * (1.0 - bars);
  let pRand = mix(vec2f(hash2(paneId + vec2f(7.1, 2.3)), hash2(paneId + vec2f(19.7, 5.1))), vec2f(0.5), farFw);
  // a sealed double pane is never flat: it bows with the air shut inside it, each by its own amount, so what it mirrors bends from pane to pane
  let bow = (f - 0.5) * (1.0 - farFw) * ${PANES ? '(pRand.y * 0.030 - 0.009)' : '0.0'};
  let warpN = normalize(gN + gT * ((pRand.x - 0.5) * 0.022 + bow.x) + vec3f(0.0, (pRand.y - 0.5) * 0.016 + bow.y, 0.0));
  let rdW = normalize(p - view.camera.xyz);
  let fres = ${PANES ? '0.16' : '0.045'} + pow(1.0 - sat(dot(warpN, -rdW)), 3.8) * ${PANES ? '0.70' : '0.78'};   // coated double glazing
  let reflSky = citySky(reflect(rdW, warpN), p, 1.0) * tint * (0.955 + pRand.x * 0.09);
  let unlit = mix(vec3f(0.032, 0.048, 0.076), vec3f(0.045, 0.064, 0.098), night);
  var roomEmis: vec3f; var roomCol: vec3f;
  if (m.bits.w > 0.5) {
    let occ = mix(0.10 + night * 0.24, 0.42 + night * 0.20, ground);
    let lit = mix(step(1.0 - occ, hash2(roomId + vec2f(41.3, 13.7))), occ, farFw);
    let lamp = mix(vec3f(1.00, 0.76, 0.44), vec3f(0.74, 0.86, 1.00), step(0.76, pRand.x));
    roomEmis = lamp * lit * (smoothstep(0.08, 0.75, f.y) * 0.62 + 0.32) * (0.025 + night * 0.54);
    roomCol = mix(unlit, roomEmis * 0.55 + vec3f(0.05, 0.048, 0.045), lit);
  } else {
    // clustered floor suites, then each two-pane room as a real box behind the glass
    let bCluster = floor(paneId / 8.0);
    let suite = smoothstep(0.30, 0.76, hash2(vec2f(bCluster.x + bCluster.y * 3.7, paneId.y + 17.0))) * 0.28;
    let occ = mix(0.07 + night * 0.16 + suite * night, 0.42 + night * 0.20, ground);
    let lit = mix(step(1.0 - occ, hash2(roomId + vec2f(41.3, 13.7))), occ, farFw);
    let tempRoll = hash2(roomId + vec2f(29.3, 7.7));
    let lamp = mix(mix(vec3f(1.00, 0.66, 0.30), vec3f(1.00, 0.84, 0.60), smoothstep(0.22, 0.68, tempRoll)), vec3f(0.72, 0.85, 1.00), step(0.80, tempRoll));
    let roomD = mix(3.4, 5.5, ground); let rf = vec2f(fract(uvC.x * 0.5), f.y);
    let rd = vec3f(dot(rdW, gT) / (bayW * 2.0), rdW.y / bayH, max(dot(rdW, -gN), 0.06) / roomD);
    let sx = mix(-1e-4, 1e-4, step(0.0, rd.x)); let sy = mix(-1e-4, 1e-4, step(0.0, rd.y));
    let tx = (step(0.0, rd.x) - rf.x) / (rd.x + sx); let ty = (step(0.0, rd.y) - rf.y) / (rd.y + sy); let tz = 1.0 / rd.z;
    let tHit = min(tz, min(tx, ty)); let hit = vec3f(rf + rd.xy * tHit, rd.z * tHit);
    let isBack = step(tz, min(tx, ty)); let isY = (1.0 - isBack) * step(ty, tx); let isCeil = isY * step(0.0, rd.y); let isFloor = isY - isCeil; let isSide = 1.0 - isBack - isY;
    let r1 = hash2(roomId + vec2f(3.3, 8.1)); let r2 = hash2(roomId + vec2f(13.7, 2.9));
    let wallTone = mix(mix(vec3f(0.30, 0.27, 0.23), vec3f(0.19, 0.22, 0.26), r1), vec3f(0.34, 0.31, 0.27), ground);
    let cg = fract(hit.xz * 2.0);
    let troffer = smoothstep(0.18, 0.26, cg.x) * (1.0 - smoothstep(0.74, 0.82, cg.x)) * smoothstep(0.22, 0.30, cg.y) * (1.0 - smoothstep(0.70, 0.78, cg.y)) * isCeil;
    let desk = mix(0.62, 1.0, smoothstep(0.28, 0.33, hit.y));
    let surf = vec3f(0.33, 0.33, 0.34) * isCeil + mix(vec3f(0.09, 0.08, 0.075), vec3f(0.15, 0.12, 0.09), r2) * isFloor + wallTone * desk * isBack + wallTone * (0.5 + (1.0 - hit.z) * 0.42) * isSide;
    let edgeAO = smoothstep(0.0, 0.12, min(hit.x, 1.0 - hit.x)) * smoothstep(0.0, 0.12, min(hit.y, 1.0 - hit.y)) * 0.45 + 0.55;
    let inBlind = step(0.36 + hash2(roomId + vec2f(9.4, 31.2)) * 0.58, f.y) * step(0.50, hash2(roomId + vec2f(13.1, 47.7))) * (1.0 - ground) * (1.0 - farFw);
    let slat = (0.62 + (sin(f.y * 54.0) * 0.5 + 0.5) * 0.38) * mix(0.20, 0.34, r2);
    let boxShade = mix(surf * edgeAO, vec3f(0.2, 0.19, 0.18), farFw);
    let lampK = lit * (0.45 + hash2(roomId) * 0.55) * (0.06 + night * 1.1);
    let dayIn = 0.22 * (1.0 - night * 0.85);
    let litBox = boxShade * (lamp * lampK + dayIn) + lamp * troffer * lampK * 0.9;
    roomCol = mix(mix(unlit, litBox, 0.7 + lit * 0.3), vec3f(1.0, 0.96, 0.9) * slat * (lamp * (lampK * 0.6) + (dayIn + 0.2)), inBlind);
    roomEmis = mix(boxShade * lamp * lampK * 0.95 + lamp * troffer * lampK * 0.7, lamp * lampK * slat * 0.45, inBlind) * (night * 0.9 + 0.1);
  }
  let canyonAO = mix(0.62, 1.0, smoothstep(0.0, 18.0, levelY));
  let faceSun = mix(0.56, 1.08, smoothstep(-0.22, 0.68, dot(gN, normalize(scene.sunDir.xyz))));
  let far4 = acrossStreet(p, reflect(rdW, warpN), gN, c.dist); let refl = mix(reflSky * faceSun, far4.rgb * tint, far4.a);
  // a mirror shows the sky and the street at their own brightness, whether or not the sun reaches the pane: by day it is light given off, not paint
  let shown = mix(reflSky, far4.rgb * mix(tint, vec3f(1.0), 0.4), far4.a) * fres * (1.0 - night) * ${PANES ? '1.0' : '0.0'};
  let glassCol = ${PANES ? 'mix(roomCol, refl, clamp(fres * 0.84, 0.10, 0.84) * night) * (1.0 - fres * 0.5) * mix(canyonAO, 1.0, 0.3)' : 'mix(roomCol, refl, clamp(fres * 0.84, 0.10 + far4.a * 0.20, 0.84)) * mix(canyonAO, 1.0, far4.a * 0.6)'};
  let spandCol = mix(vec3f(0.042, 0.056, 0.082) * tint, reflSky * 0.42, clamp(fres * 0.54, 0.14, 0.48)) * canyonAO;
  // a recessed edge darkens near the gasket, with reflected room light on its inner lip
  let inset = min(ex - 0.032, min(f.y - 0.035, 0.955 - f.y));
  let reveal = (1.0 - smoothstep(0.0, 0.055, inset)) * (1.0 - farFw); let lip = smoothstep(-0.024, 0.0, inset) * reveal;
  let cw = mix(mix(glassCol * (1.0 - reveal * 0.24), spandCol, spand), vec3f(0.068, 0.078, 0.096) * canyonAO * (1.0 + lip * 0.48), bars);
  s.color = mix(vec3f(0.11, 0.125, 0.15), cw, gWall);
  s.roughness = mix(0.65, mix(mix(0.04, 0.16, spand), 0.28, bars), gWall);
  s.metalness = mix(0.12, mix(mix(${PANES ? 'mix(0.05, 0.22, night)' : '0.22'}, 0.32, spand), 0.82, bars), gWall);
  // the sky glint glows only at dusk and night, so daytime towers keep sunlit and shadowed faces
  let glint = reflSky * (fres * mix(0.025, 0.24, night));
  s.emissive = (roomEmis * (0.84 + (1.0 - fres) * 0.26) + glint) * gGlass * gWall + shown * (1.0 - reveal * 0.3) * (1.0 - bars) * (1.0 - spand * 0.45) * gWall + roomEmis * lip * gWall * 0.085 + giBounce(c.n, s.color, s.metalness, 0.04);
  s.normal = c.n; s.ao = 1.0;
  return s;
}

/** three's PCFShadowFilter: five Vogel-disk taps turned by interleaved gradient noise */
fn tap(map: texture_depth_2d, uv: vec2f, z: f32) -> f32 { return textureSampleCompareLevel(map, shadowSamp, uv, z); }
/** three's PCFSoftShadowFilter, line for line */
fn softTaps(map: texture_depth_2d, at: vec2f, z: f32) -> f32 {
  let size = vec2f(textureDimensions(map)); let t = 1.0 / size; let f = fract(at * size + 0.5); let uv = at - f * t; let x = vec2f(t.x, 0.0); let y = vec2f(0.0, t.y);
  return (tap(map, uv, z) + tap(map, uv + x, z) + tap(map, uv + y, z) + tap(map, uv + t, z)
    + mix(tap(map, uv - x, z), tap(map, uv + 2.0 * x, z), f.x) + mix(tap(map, uv - x + y, z), tap(map, uv + 2.0 * x + y, z), f.x)
    + mix(tap(map, uv - y, z), tap(map, uv + 2.0 * y, z), f.y) + mix(tap(map, uv + x - y, z), tap(map, uv + x + 2.0 * y, z), f.y)
    + mix(mix(tap(map, uv - x - y, z), tap(map, uv + 2.0 * x - y, z), f.x), mix(tap(map, uv - x + 2.0 * y, z), tap(map, uv + 2.0 * x + 2.0 * y, z), f.x), f.y)) / 9.0;
}
fn mapVisibility(map: texture_depth_2d, m: mat4x4f, bias: f32, normalBias: f32, radius: f32, world: vec3f, normal: vec3f, phi: f32) -> f32 {
  let q = m * vec4f(world + normal * normalBias, 1.0); let uv = vec2f(q.x, 1.0 - q.y); let z = q.z + bias; var lit = 0.0;
  if (scene.csm.w > 0.5) { return mix(1.0, select(1.0, softTaps(map, uv, z), all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && z <= 1.0), scene.sunDir.w); }
  for (var i = 0; i < 5; i++) { let r = sqrt((f32(i) + 0.5) / 5.0); let a = f32(i) * 2.399963229728653 + phi; lit += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(cos(a), sin(a)) * r * radius, z); }
  let inside = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && z <= 1.0;
  return mix(1.0, select(1.0, lit / 5.0, inside), scene.sunDir.w);
}
/** playkit/render/softSun.ts, line for line: the blur grows with the distance to what throws the shadow */
fn softMap(map: texture_depth_2d, m: mat4x4f, bias: f32, normalBias: f32, radius: f32, world: vec3f, normal: vec3f, face: vec3f, phi: f32) -> f32 {
  let q = m * vec4f(world + normal * normalBias, 1.0); let uv = vec2f(q.x, 1.0 - q.y); let z = q.z + bias;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || z > 1.0) { return 1.0; }
  let r0 = vec3f(m[0].x, m[1].x, m[2].x); let r1 = vec3f(m[0].y, m[1].y, m[2].y); let r2 = vec3f(m[0].z, m[1].z, m[2].z);
  let perMetre = length(r0); let metres = 1.0 / length(r2); let steep = 4.0 / (perMetre * metres); let n = vec3f(dot(r0, face) / dot(r0, r0), dot(r1, face) / dot(r1, r1), dot(r2, face) / dot(r2, r2));
  let c = select(n.z, 1e-4, abs(n.z) < 1e-4); let plane = clamp(vec2f(-n.x / c, n.y / c), vec2f(-steep), vec2f(steep)); let size = vec2f(textureDimensions(map)); let side = sign(scene.csm2.w);
  var sum = 0.0; var hits = 0.0;
  for (var i = 0; i < ${SOFT_LOOKS}; i++) { let a = f32(i) * 2.399963229728653 + phi; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / ${SOFT_LOOKS}.0) * ${SOFT_REACH} * perMetre;
    let gap = (z + dot(o, plane) - textureLoad(map, vec2i(clamp(uv + o, vec2f(0.0), vec2f(0.99999)) * size), 0)) * side * metres; if (gap > 0.05) { sum += gap; hits += 1.0; } }
  let blur = max(radius, min(sum / max(hits, 1.0) * abs(scene.csm2.w) * 0.5, ${SOFT_REACH}) * perMetre); var lit = 0.0;
  for (var i = 0; i < ${SOFT_TAPS}; i++) { let a = f32(i) * 2.399963229728653 + phi; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / ${SOFT_TAPS}.0) * blur; lit += tap(map, uv + o, z + dot(o, plane)); }
  return mix(1.0, lit / ${SOFT_TAPS}.0, scene.sunDir.w);
}
// depth = metres in front of the camera. Two cascades: playkit/render/csmShadows.ts (_setupFade), line for line.
fn sunVisibility(world: vec3f, normal: vec3f, face: vec3f, frag: vec2f, depth: f32) -> f32 {
  let phi = fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715)))) * 6.28318530718;
  if (scene.csm.x < 0.5) { return mapVisibility(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, phi); }
  let ld = (depth - scene.csm.y) / (scene.csm.z - scene.csm.y); var ret = 1.0; let soft = scene.csm2.w != 0.0; var near = 1.0; var far = 1.0;
  // each map is read only where it is used (0.12: more than half the widest cross-fade, 0.22 of a break squared)
  if (ld <= scene.breaks.y + 0.12) { if (soft) { near = softMap(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, face, phi); } else { near = mapVisibility(shadowMap, scene.shadowMatrix, scene.sunColor.w, scene.sky.w, scene.ground.w, world, normal, phi); } }
  if (ld >= scene.breaks.z - 0.12 && ld <= scene.breaks.w) { if (soft) { far = softMap(shadowMap2, scene.shadowMatrix2, scene.csm2.x, scene.csm2.y, scene.csm2.z, world, normal, face, phi); } else { far = mapVisibility(shadowMap2, scene.shadowMatrix2, scene.csm2.x, scene.csm2.y, scene.csm2.z, world, normal, phi); } }
  { let x = scene.breaks.x; let y = scene.breaks.y; let c = (x + y) * 0.5; let edge = select(y, x, ld < c); let margin = max(0.22 * edge * edge, 1e-4); let hi = y + margin * 0.5;
    if (ld >= 0.0 && ld <= hi) { ret -= (1.0 - near) * select(1.0, clamp(min(ld, hi - ld) / margin, 0.0, 1.0), ld > c); } }
  { let x = scene.breaks.z; let y = scene.breaks.w; let c = (x + y) * 0.5; let edge = select(y, x, ld < c); let margin = max(0.22 * edge * edge, 1e-4); let lo = x - margin * 0.5;
    if (ld >= lo && ld <= y) { ret -= (1.0 - far) * clamp(min(ld - lo, y - ld) / margin, 0.0, 1.0); } }
  return clamp(ret, 0.0, 1.0);
}
// three r184 PMREMUtils.js (getFace, getUV, roughnessToMip, bilinearCubeUV, textureCubeUV), line for line
fn cubeFace(d: vec3f) -> f32 {
  let a = abs(d);
  if (a.x > a.z) { if (a.x > a.y) { return select(3.0, 0.0, d.x > 0.0); } return select(4.0, 1.0, d.y > 0.0); }
  if (a.z > a.y) { return select(5.0, 2.0, d.z > 0.0); } return select(4.0, 1.0, d.y > 0.0);
}
fn cubeFaceUV(d: vec3f, face: f32) -> vec2f {
  var uv: vec2f;
  if (face == 0.0) { uv = vec2f(d.z, d.y) / abs(d.x); } else if (face == 1.0) { uv = vec2f(-d.x, -d.z) / abs(d.y); } else if (face == 2.0) { uv = vec2f(-d.x, d.y) / abs(d.z); }
  else if (face == 3.0) { uv = vec2f(-d.z, d.y) / abs(d.x); } else if (face == 4.0) { uv = vec2f(-d.x, d.z) / abs(d.y); } else { uv = vec2f(d.x, d.y) / abs(d.z); }
  return 0.5 * (uv + 1.0);
}
fn roughMip(r: f32) -> f32 {
  if (r >= 0.8) { return (1.0 - r) * (-1.0 + 2.0) / (1.0 - 0.8) - 2.0; }
  if (r >= 0.4) { return (0.8 - r) * (2.0 + 1.0) / (0.8 - 0.4) - 1.0; }
  if (r >= 0.305) { return (0.4 - r) * (3.0 - 2.0) / (0.4 - 0.305) + 2.0; }
  if (r >= 0.21) { return (0.305 - r) * (4.0 - 3.0) / (0.305 - 0.21) + 3.0; }
  return -2.0 * log2(1.16 * r);
}
fn cubeTap(d: vec3f, mipIn: f32) -> vec3f {
  var face = cubeFace(d); let filterInt = max(4.0 - mipIn, 0.0); let mip = max(mipIn, 4.0); let faceSize = exp2(mip);
  var uv = cubeFaceUV(d, face) * (faceSize - 2.0) + 1.0;
  if (face > 2.0) { uv.y += faceSize; face -= 3.0; }
  uv.x += face * faceSize + filterInt * 48.0; uv.y += 4.0 * (exp2(scene.env.w) - faceSize);
  return textureSampleLevel(envMap, envSamp, uv * scene.env.yz, 0.0).rgb;
}
/** the environment in direction d (world space) blurred for this roughness */
fn environment(dWorld: vec3f, roughness: f32) -> vec3f {
  let d = scene.envTurn * vec3f(dWorld.x, -dWorld.y, dWorld.z);            // PMREMNode flips y, then turns
  let mip = clamp(roughMip(roughness), -2.0, scene.env.w); let f = fract(mip); let i = floor(mip);
  let c0 = cubeTap(d, i); if (f == 0.0) { return c0; }
  return mix(c0, cubeTap(d, i + 1.0), f);
}
/** split-sum environment term (Karis' fit of the table three samples) */
fn dfgFit(rough: f32, nv: f32) -> vec2f { let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04); let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return vec2f(-1.04, 1.04) * a + r.zw; }
// the table itself (three r184's DFGLUT.js, MIT: 16 roughnesses across, 16 view angles down, two half floats each), for the general material: the fit
// is up to four times too dark on a rough surface seen edge on, which shows as a missing bright rim beside pieces three draws
const DFG_TABLE = array<u32, 256>(
0x3ad130b5u,0x3a4d314cu,0x391c33d2u,0x382835efu,0x36a637f3u,0x353938d1u,0x34103979u,0x325239f8u,0x30f03a53u,0x2fc93a94u,0x2e353abfu,0x2d053adau,0x2c1f3ae8u,0x2ae03aedu,0x29d13aeau,0x28ff3ae1u,
0x38e43638u,0x38ce364au,0x385e3699u,0x372c374eu,0x35a43839u,0x346238dcu,0x32c4396eu,0x313439deu,0x30033a2bu,0x2e3a3a59u,0x2ce13a6du,0x2bba3a6eu,0x2a333a5fu,0x290a3a49u,0x28263a2du,0x26e83a0au,
0x36d73894u,0x36c93897u,0x367538a3u,0x35ac38bcu,0x349c38eeu,0x3332393eu,0x31863997u,0x303839e2u,0x2e753a13u,0x2cf53a29u,0x2bac3a2du,0x29ff3a21u,0x28bc3a04u,0x279039dcu,0x261a39adu,0x24fa3978u,
0x34a839acu,0x34a339acu,0x348039aeu,0x342339aeu,0x330e39b1u,0x31a939c2u,0x306339e0u,0x2eb539fcu,0x2d1d3a0cu,0x2bcf3a14u,0x29ff3a07u,0x28a339e9u,0x273c39beu,0x25b33989u,0x2488394au,0x23453907u,
0x32233a77u,0x321f3a76u,0x32043a73u,0x31b33a6au,0x31143a58u,0x303b3a45u,0x2eb63a34u,0x2d313a26u,0x2bef3a1eu,0x2a0d3a0bu,0x28a139ecu,0x271b39c0u,0x25803987u,0x24493944u,0x22bd38fau,0x215538acu,
0x2fca3b07u,0x2fca3b06u,0x2fb83b00u,0x2f7c3af4u,0x2eea3adbu,0x2e003ab4u,0x2cec3a85u,0x2bc53a5eu,0x2a003a36u,0x28993a0du,0x270739dcu,0x256239a0u,0x2424395au,0x2268390bu,0x20fd38b7u,0x1fd1385fu,
0x2cb93b69u,0x2cbb3b68u,0x2cbb3b62u,0x2cae3b56u,0x2c783b3bu,0x2c0a3b0du,0x2ae33acfu,0x29983a92u,0x28673a54u,0x26d03a17u,0x253c39d3u,0x24023989u,0x22263935u,0x20bd38dcu,0x1f54387du,0x1db3381du,
0x296b3ba9u,0x296f3ba8u,0x297b3ba3u,0x29873b98u,0x29763b7fu,0x29273b4eu,0x28953b0eu,0x27b73ac2u,0x263b3a73u,0x24e73a23u,0x239b39d0u,0x21d93976u,0x207e3917u,0x1ee738b2u,0x1d53384bu,0x1c1e37c7u,
0x25cb3bd2u,0x25d33bd1u,0x25f03bcdu,0x261f3bc2u,0x26453badu,0x262d3b7du,0x25c43b3eu,0x250f3aecu,0x243a3a93u,0x22ce3a32u,0x215b39d0u,0x202a3969u,0x1e6e38feu,0x1cf1388fu,0x1b9b381fu,0x19dd3762u,
0x21ab3be9u,0x21b73be9u,0x21e53be5u,0x22413bddu,0x22a73bc9u,0x22ec3ba0u,0x22cd3b62u,0x22473b0fu,0x21753aaeu,0x20883a44u,0x1f4939d4u,0x1dbe3960u,0x1c7738e9u,0x1ae83870u,0x195337f1u,0x181b3708u,
0x1cea3bf6u,0x1cfb3bf6u,0x1d383bf3u,0x1dbd3becu,0x1e7c3bdau,0x1f253bb7u,0x1f793b7du,0x1f4c3b2cu,0x1ea63ac6u,0x1dbb3a55u,0x1cbd39dau,0x1b9d395au,0x1a0038d8u,0x18ac3855u,0x173c37abu,0x159836b7u,
0x17363bfcu,0x17593bfcu,0x17e73bf9u,0x18963bf4u,0x19973be4u,0x1aa83bc6u,0x1b843b91u,0x1bd23b43u,0x1b8a3adeu,0x1acd3a65u,0x19d339e2u,0x18cd3957u,0x17b338cau,0x1613383eu,0x14bf376du,0x135e366fu,
0x101b3bffu,0x10393bffu,0x10c83bfcu,0x12263bf9u,0x14283beau,0x15843bcfu,0x16c53b9fu,0x179a3b54u,0x17ce3af0u,0x17713a76u,0x16a439eau,0x15a73956u,0x14a738bfu,0x13793829u,0x11ea3735u,0x10a1362du,
0x061b3c00u,0x066a3c00u,0x081c3bfeu,0x0a4c3bfau,0x0d163bedu,0x0fb33bd5u,0x114d3ba9u,0x127c3b63u,0x132f3b01u,0x13443a85u,0x12d239f4u,0x120d3957u,0x112238b5u,0x103c3817u,0x0ed33703u,0x0d6d35f0u,
0x007a3c00u,0x00893c00u,0x011d3bfeu,0x027c3bfbu,0x04fa3bf0u,0x08813bdau,0x0acd3bb1u,0x0c973b6fu,0x0d7b3b10u,0x0df13a93u,0x0def39feu,0x0d8a3959u,0x0ce938afu,0x0c313808u,0x0af036d5u,0x09a335b9u,
0x00003c00u,0x00013c00u,0x00153bffu,0x00593bfbu,0x00fd3bf2u,0x01df3bddu,0x031c3bb7u,0x047c3b79u,0x05d43b1du,0x06d53aa0u,0x075a3a08u,0x075e395du,0x06f738aau,0x064837f4u,0x057636acu,0x049f3586u,
);
fn dfgAt(x: i32, y: i32) -> vec2f { return unpack2x16float(DFG_TABLE[clamp(y, 0, 15) * 16 + clamp(x, 0, 15)]); }
fn dfg(rough: f32, nv: f32) -> vec2f {
  if (CLASS < 9u) { return dfgFit(rough, nv); }
  let q = vec2f(rough, nv) * 16.0 - 0.5; let i = vec2i(floor(q)); let f = fract(q);
  return mix(mix(dfgAt(i.x, i.y), dfgAt(i.x + 1, i.y), f.x), mix(dfgAt(i.x, i.y + 1), dfgAt(i.x + 1, i.y + 1), f.x), f.y);
}

struct Lit { color: vec4f, normal: vec3f, metalRough: vec2f };
// The street underfoot along a line: sidewalk slabs, curb and gutter, tactile panels, grass strips. A port of Apex's lineMaterial('city')
// (games/apex/src/tsl/groundSurf.ts), line for line. The vertex carries metres along and across the line in uv, what it is made of in aux
// (0 slab, 1 curb and gutter, 2 tactile panel, 3 grass) and the line's direction in colour.rg. Layers: tex.z slab colour, tex.w slab normal (texGround*),
// more.y curb colour, more.z curb normal, mesh.y grass (texSmall*).
fn gHash(p: vec2f) -> f32 { let q = fract(p * vec2f(123.34, 456.21)); let r = q + dot(q, q + 45.32); return fract(r.x * r.y); }
fn gNoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2f(1.0, 0.0)), u.x), mix(gHash(i + vec2f(0.0, 1.0)), gHash(i + vec2f(1.0, 1.0)), u.x), u.y); }
/** trodden chewing gum: flat dark spots 2 to 6 cm across; px = spots' cells to a pixel */
fn gGum(p: vec2f, px: f32) -> f32 {
  let q = p / 0.42; let c = floor(q); let at = vec2f(gHash(c + 1.3), gHash(c + 9.1)) * 0.6 + 0.2; let r = gHash(c + 5.7) * 0.05 + 0.035; let d = length(fract(q) - at);
  return 1.0 - (1.0 - smoothstep(r - 0.012 - px, r + px, d)) * smoothstep(0.52, 0.62, gHash(c + 21.3) * 0.55 + gNoise(p / 6.1) * 0.5) * (1.0 - smoothstep(0.06, 0.16, px)) * 0.42;
}
fn groundSurface(in: V2F, c: Common, m: Material) -> Surface {
  let wp = c.p; let g0 = c.n; let camD = c.dist; let up = abs(g0.y) > 0.6;
  let ng = select(g0 * sign(dot(g0, view.camera.xyz - wp)), g0 * sign(g0.y), up);
  let p = in.uv; let id = floor(in.aux + 0.5); let dir = normalize(in.color.rg * 2.0 - 1.0 + vec2f(1e-5, 0.0));
  let k1 = 1.0 - smoothstep(0.2, 0.4, abs(id - 1.0)); let k2 = 1.0 - smoothstep(0.2, 0.4, abs(id - 2.0)); let k3 = 1.0 - smoothstep(0.2, 0.4, abs(id - 3.0));
  // sidewalk: the 1.7 m joint grid stays put, each slab is one of the picture's four
  let slab = floor(p / 1.7); let h = gHash(slab + 3.7); let h2 = gHash(slab + 11.3); let uv0 = p / 3.4; let uvW = uv0 + vec2f(floor(h * 2.0), floor(h2 * 2.0)) * 0.5;
  let gx = dpdx(uv0); let gy = dpdy(uv0);
  let wa = textureSampleGrad(texGround, samp, uvW, i32(m.tex.z), gx, gy).rgb; let wn = textureSampleGrad(texGroundN, samp, uvW, i32(m.tex.w), gx, gy);
  let year = 0.66 + gHash(slab + 27.1) * 0.20 - smoothstep(0.93, 0.95, h) * 0.12; let soil = (1.0 - smoothstep(0.30, 0.90, gNoise(p / 5.3) * 0.6 + gNoise(p / 1.9) * 0.4) * 0.36) * gGum(p, max(length(dpdx(p)), length(dpdy(p))) / 0.42);
  let wCol = wa * year * soil * mix(vec3f(1.0, 0.985, 0.955), vec3f(0.985, 1.0, 1.01), h2);
  // cast concrete: the curb's stone grain, greyed and warmed
  let uvK = p / 1.2; let ka = textureSample(texSmall, samp, uvK, i32(m.more.y)).rgb; let kn = textureSample(texSmallN, samp, uvK, i32(m.more.z));
  let kCol = ka * (0.88 + gHash(floor(uvK) + 5.1) * 0.16); let cCol = vec3f(dot(kCol, vec3f(0.3, 0.6, 0.1))) * vec3f(1.02, 0.995, 0.94);
  let gs = textureSample(texSmall, samp, wp.xz / 5.6, i32(m.mesh.y)).rgb; let grass = mix(vec3f(dot(gs, vec3f(0.3, 0.6, 0.1))), gs, 0.78) * vec3f(0.78, 0.76, 0.66) * (0.84 + gNoise(wp.xz / 1.9) * 0.32);
  let gutterJoint = 1.0 - smoothstep(0.006, 0.016, abs(fract(p.x / 3.05) - 0.5) * 3.05);
  // truncated domes on a 60 mm grid, brick red
  let cd = fract(p / 0.06) - 0.5; let r = length(cd); let dome = 1.0 - smoothstep(0.16, 0.30, r); let slope = smoothstep(0.14, 0.2, r) * (1.0 - smoothstep(0.26, 0.32, r)); let near = 1.0 - smoothstep(8.0, 26.0, camD);
  var col = mix(wCol, cCol * 0.98 * (1.0 - gutterJoint * 0.45), k1);
  col = mix(col, vec3f(0.30, 0.072, 0.048) * (0.82 + dome * near * 0.3) * (0.8 + gNoise(p / 0.3) * 0.35), k2); col = mix(col, grass / 0.80, k3);
  var rough = mix(mix(wn.z, kn.z, k1), 0.78, max(k2, k3));
  let n = mix(mix(wn.xy * 2.0 - 1.0, kn.xy * 2.0 - 1.0, k1), cd / max(r, 0.05) * slope * near * 0.8, k2) * (1.0 - k3);
  let t = n * (1.0 - smoothstep(60.0, 220.0, camD)) * 1.15;
  let nw = normalize(select(ng + vec3f(dir.x * t.x, t.y, dir.y * t.x), ng + vec3f(dir.x * t.x - dir.y * t.y, 0.0, dir.y * t.x + dir.x * t.y), up));
  // rain: darker porous stone + glistening drainage film along curbs, gutters, and low sidewalk spots
  let wet = scene.look.y;
  let film = smoothstep(0.12, 0.88, wet) * sat(smoothstep(0.25, 0.72, gNoise(wp.xz / 2.3) * 0.6 + gNoise(wp.xz / 0.7) * 0.4) + k1 * 0.38) * select(0.55, 1.0, up) * (1.0 - k3);
  col = col * (1.0 - wet * 0.42); rough = mix(rough * (1.0 - wet * 0.42), 0.08, film);
  var s: Surface; s.color = col * 0.80; s.emissive = vec3f(0.0); s.normal = nw; s.roughness = rough; s.metalness = 0.0; s.ao = 1.0; return s;
}

// one colour, roughness and metalness: three's MeshStandardMaterial without maps (street furniture, storm grates, manhole lids, bollards, railings).
fn plainSurface(in: V2F, c: Common, m: Material) -> Surface {
  let wet = scene.look.y;
  let upWet = wet * mix(0.58, 1.0, sat(c.n.y));
  var s: Surface;
  s.color = m.tint.rgb * mix(vec3f(1.0), in.color, m.bits.x) * (1.0 - upWet * 0.30 * (1.0 - m.phys.y));
  s.normal = c.n;
  s.roughness = mix(m.phys.x, clamp(m.phys.x * 0.22, 0.06, 0.22), upWet);
  s.metalness = m.phys.y;
  s.ao = 1.0;
  s.emissive = m.emissive.rgb;
  return s;
}
// the general material: three's MeshStandardMaterial with map, normalMap and one picture for ao (r), roughness (g) and metalness (b), on the mesh's
// own UVs. Layers under 0 = no picture. bits.x vertex colours, mesh.z how much of the picture's occlusion counts.
fn mappedSurface(in: V2F, c: Common, m: Material) -> Surface {
  var s: Surface; let uv = in.uv * m.uvT.xy + m.uvT.zw; let gx = dpdx(uv); let gy = dpdy(uv); let dp1 = dpdx(c.p); let dp2 = -dpdy(c.p);   // -: up the screen, as three's dFdy
  var col = m.tint.rgb * mix(vec3f(1.0), in.color, m.bits.x); s.normal = c.n; s.roughness = m.phys.x; s.metalness = m.phys.y; s.ao = 1.0; s.emissive = m.emissive.rgb;
  if (m.tex.z >= 0.0) { col *= textureSampleGrad(texBase, samp, uv, u32(m.tex.z), gx, gy).rgb; }
  if (m.tex.w >= 0.0) {
    let tn = textureSampleGrad(texNormal, samp, uv, u32(m.tex.w), gx, gy).rgb * 2.0 - 1.0;
    let q1 = cross(dp2, c.n); let q0 = cross(c.n, dp1); let T = q1 * gx.x - q0 * gy.x; let B = q1 * gx.y - q0 * gy.y;
    let k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); s.normal = normalize((T * tn.x + B * tn.y) * (m.tint.w * k) + c.n * tn.z);
  }
  if (m.mesh.x >= 0.0) { let orm = textureSampleGrad(texRough, samp, uv, u32(m.mesh.x), gx, gy).rgb; s.ao = mix(1.0, orm.r, m.mesh.z); s.roughness *= orm.g; s.metalness *= orm.b; }
  s.color = col; return s;
}
fn shade(inn: V2F, front: bool) -> Lit {
  var in = inn; if (CLASS == 10u && !front) { in.normal = -in.normal; }   // seen from behind: the surface faces the eye there too
  let m = materials[in.material]; let c = common_(in, m); var s: Surface;
  if (CLASS == 0u) { s = opaqueSurface(c, m); } else if (CLASS == 1u) { s = glassSurface(c, m); } else if (CLASS == 2u) { s = stainedSurface(c); }
  else if (CLASS == 3u) { s = facadeSurface(in, c, m); } else if (CLASS == 4u) { s = cityGlassSurface(in, c, m); } else if (CLASS == 5u) { s = groundSurface(in, c, m); } else if (CLASS >= 9u) { s = mappedSurface(in, c, m); } else { s = plainSurface(in, c, m); }
  if (CLASS < 3u) { s.ao = 1.0; }
  let vn = vec3f(dot(view.viewX.xyz, c.n), dot(view.viewY.xyz, c.n), dot(view.viewZ.xyz, c.n)); let dn = max(abs(dpdx(vn)), abs(dpdy(vn)));
  return lightSurface(c, s, max(dn.x, max(dn.y, dn.z)), in.clip.xy);
}
/** every light on a surface; spread: roughness added for the curve of the geometry inside this pixel */
fn lightSurface(c: Common, s: Surface, spread: f32, frag: vec2f) -> Lit {
  let rough = min(max(s.roughness, 0.0525) + spread, 1.0);
  let N = s.normal; let V = normalize(view.camera.xyz - c.p); let L = scene.sunDir.xyz; let H = normalize(L + V);
  let nl = sat(dot(N, L)); let nv = sat(dot(N, V)); let nh = sat(dot(N, H)); let vh = sat(dot(V, H));
  let diffuse = s.color * (1.0 - s.metalness); let f0 = mix(vec3f(0.04), s.color, s.metalness);
  let a = rough * rough; let a2 = a * a; let fr = exp2((vh * -5.55473 - 6.98316) * vh); let F = f0 * (1.0 - fr) + fr;
  let vis = 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-6); let dd = nh * nh * (a2 - 1.0) + 1.0;
  let dv = dfg(rough, nv); let dl = dfg(rough, nl); let ev = 1.0 - dv.x - dv.y; let el = 1.0 - dl.x - dl.y; let favg = f0 + (1.0 - f0) * 0.047619;
  let multi = (f0 * dv.x + dv.y) * (f0 * dl.x + dl.y) * favg / (1.0 - ev * el * favg * favg + 1e-6) * ev * el;
  let sun = scene.sunColor.rgb * nl * sunVisibility(c.p, N, c.n, frag, dot(view.camera.xyz - c.p, view.viewZ.xyz)) * pkCloudShade(c.p, scene.sunDir.xyz, scene.clouds[0], scene.clouds[1]);
  let hemi = mix(scene.ground.rgb, scene.sky.rgb, dot(N, vec3f(0.0, 1.0, 0.0)) * 0.5 + 0.5);
  // light from the environment map, as three's EnvironmentNode + PhysicalLightingModel.indirectSpecular: single scattering from the blurred reflection,
  // the rest of the energy and the diffuse part from the irradiance (roughness 1)
  // occlusion from the surface's own picture dims the light that comes from all round it (three's ambientOcclusion: the reflection less so when rough)
  let aoSpec = sat(s.ao - (1.0 - pow(nv + s.ao, exp2(-16.0 * rough - 1.0))));
  var ibl = vec3f(0.0);
  if (scene.env.x > 0.0) {
    let rr = rough * rough; let Rm = normalize(mix(reflect(-V, N), N, rr * rr));
    let radiance = environment(Rm, rough) * scene.env.x; let irr = environment(N, 1.0) * scene.env.x;   // irr = iblIrradiance / PI
    let ess = dv.x + dv.y; let ems = 1.0 - ess;
    let fd = vec3f(0.04); let ssD = fd * dv.x + dv.y; let avD = fd + (1.0 - fd) * 0.047619; let msD = ssD * avD / (1.0 - ems * avD) * ems;
    let fm = s.color; let ssM = fm * dv.x + dv.y; let avM = fm + (1.0 - fm) * 0.047619; let msM = ssM * avM / (1.0 - ems * avM) * ems;
    ibl = (radiance * mix(ssD, ssM, s.metalness) + mix(msD, msM, s.metalness) * irr) * aoSpec + diffuse * (1.0 - (ssD + msD)) * irr * s.ao;
  }
  var lit = (sun + hemi * s.ao) * diffuse / PI + sun * (F * vis * (a2 / (PI * dd * dd)) + multi) + ibl + s.emissive;
  if (night.on > 0.0 && CLASS != 8u) {
    lit += nightBounce(c.p, N) * diffuse * s.ao / PI;
    var lampsHere = (1u << u32(night.count)) - 1u; if (CLASS != 7u && textureDimensions(lampLists).x > 1u) {   // paint (7) may lie on a road this renderer does not draw, so lists made from depth do not know it
      lampsHere &= textureLoad(lampLists, vec2u(frag) / 16u, 0).r; }
    while (lampsHere != 0u) {
      let i = firstTrailingBit(lampsHere); lampsHere &= lampsHere - 1u;
      let l = nightAt(i, c.p, N); if (l.light.x + l.light.y + l.light.z <= 0.0) { continue; }
      let h = normalize(l.dir + V); let n1 = sat(dot(N, l.dir)); let nh1 = sat(dot(N, h)); let fr1 = exp2((sat(dot(V, h)) * -5.55473 - 6.98316) * sat(dot(V, h)));
      let v1 = 0.5 / max(n1 * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * n1 * n1), 1e-6); let d1 = nh1 * nh1 * (a2 - 1.0) + 1.0;
      lit += l.light * n1 * (diffuse / PI + min((f0 * (1.0 - fr1) + fr1) * v1 * a2 / (PI * d1 * d1), vec3f(3.5)));
    }
  }
  for (var i = 0u; i < u32(scene.fog2.y) && CLASS != 8u; i++) {
    // three's PointLight: getDistanceAttenuation, then the same surface response as the sun
    let q = scene.points[i]; let to = q.at.xyz - c.p; let d = length(to); if (q.at.w > 0.0 && d >= q.at.w) { continue; }
    let ld = to / max(d, 1e-4); let h1 = normalize(ld + V); let n1 = sat(dot(N, ld)); if (n1 <= 0.0) { continue; }
    let fall = 1.0 / max(pow(d, q.light.w), 0.01); let r4 = pow(d / max(q.at.w, 1e-4), 4.0); let win = select(1.0, sat(1.0 - r4) * sat(1.0 - r4), q.at.w > 0.0);
    let nh1 = sat(dot(N, h1)); let vh1 = sat(dot(V, h1)); let fr1 = exp2((vh1 * -5.55473 - 6.98316) * vh1); let d1 = nh1 * nh1 * (a2 - 1.0) + 1.0;
    let v1 = 0.5 / max(n1 * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * n1 * n1), 1e-6);
    let dl1 = dfg(rough, n1); let el1 = 1.0 - dl1.x - dl1.y; let multi1 = (f0 * dv.x + dv.y) * (f0 * dl1.x + dl1.y) * favg / (1.0 - ev * el1 * favg * favg + 1e-6) * ev * el1;
    lit += q.light.rgb * (fall * win * n1) * (diffuse / PI + (f0 * (1.0 - fr1) + fr1) * v1 * a2 / (PI * d1 * d1) + multi1);
  }
  if (CLASS == 8u) { lit = s.color; }
  if (scene.fog2.x > 0.0) { lit = mix(lit, scene.fog.rgb, smoothstep(scene.fog.w, scene.fog2.x, dot(view.camera.xyz - c.p, view.viewZ.xyz))); }
  lit = airColor(lit, c.p, view.camera.xyz);
  return Lit(vec4f(lit, 1.0), N, vec2f(s.metalness, rough));
}
`;

/** the pictures a frame may ask of a surface besides its colour (three's MRT names: output, normal, metalrough, velocity); 'none' is a target left alone */
export type PJLayer = 'color' | 'normal' | 'metalRough' | 'velocity' | 'none';
export const LAYER_WGSL: Record<PJLayer, string> = {
  color: 'l.color',
  // view-space shading normal packed to 0..1, as three's directionToColor(normalView)
  normal: 'vec4f(vec3f(dot(view.viewX.xyz, l.normal), dot(view.viewY.xyz, l.normal), dot(view.viewZ.xyz, l.normal)) * 0.5 + 0.5, 1.0)',
  metalRough: 'vec4f(l.metalRough, 0.0, 1.0)',
  // screen motion since last frame in NDC units, as three's VelocityNode (nothing in a PJWorld moves: only the camera does)
  velocity: 'vec4f(now.xy / now.w - prev.xy / prev.w, 0.0, 1.0)',
  none: 'vec4f(0.0)',
};
/** a game's own haze: WGSL that defines `fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f` (linear light at world point p seen from eye) and reads
 *  its numbers from scene.air[0..15]. This one does nothing. */
export const NO_AIR = 'fn airColor(lit: vec3f, p: vec3f, eye: vec3f) -> vec3f { return lit; }';
/** the surface shader for a frame whose colour targets are these layers, in this order */
export function surfaceWgsl(layers: readonly PJLayer[] = ['color'], air = NO_AIR): string {
  const motion = layers.includes('velocity');
  return `${SURFACE_BODY}
${air}
struct Out { ${layers.map((_, i) => `@location(${i}) o${i}: vec4f`).join(', ')} };
@fragment fn fs(in: V2F, @builtin(front_facing) front: bool) -> Out {
  let l = shade(in, front);${motion ? '\n  let now = view.motionNow * vec4f(in.world, 1.0); let prev = view.motionPrev * vec4f(in.world, 1.0);' : ''}
  return Out(${layers.map((k) => LAYER_WGSL[k]).join(', ')});
}`;
}
export const SURFACE_WGSL = surfaceWgsl();
