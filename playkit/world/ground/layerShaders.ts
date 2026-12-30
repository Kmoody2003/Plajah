// playkit/world/ground/layerShaders.ts
//
// The same ground as shaders.ts, as a LAYER over a terrain that already exists: earth (dry or churned to mud) and snow, lit by the host's own lights. Its sums
// for tiles and marks are the ones renderer.ts uses. A place has one earth (its dry and its wet
// recipe) and may have snow on it; where two earths meet they scatter into each other. A pixel reads only the ones that show there.
import { BORDER, RING, SLOTS_SIDE, SQUARE } from './marks';
import { LARGE, SMALL, type BakedGround } from './bake';
import { STEP, WINDOW } from './landWindow';
import { SNOW, type GroundRecipe, type GroundTier } from './recipes';

const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const v3 = (c: readonly [number, number, number]): string => `vec3f(${c.map(f).join(', ')})`;
/** metres: the layer is whole within FADE[0] of the player and gone at FADE[1] */
export const FADE = [21, 29] as const;
/** metres of snow at full cover; how far the terrain under bare earth gives way, so earth can be pressed below where feet stand */
export const SNOW_DEPTH = 0.1, CUT = 0.07;

/** one of the grounds a game can lay down */
export interface LayerGround {
  dry: GroundRecipe;
  /** what rain turns it into; left out: it only darkens */
  wet?: GroundRecipe;
  /** metres it lies above the terrain: at least as deep as its marks, unless the terrain gives way under it (CUT) */
  plate?: number;
  /** the deepest mark, dry and wet; left out: a little more than its recipes sink under a foot */
  deep?: readonly [number, number];
  /** its colours come from the recipe, not from the game (`earthColor`) */
  own?: boolean;
  /** multiplies those colours, to sit in the game's own light and palette */
  tint?: readonly [number, number, number];
  /** it shows only where something has pressed it: grass over soil */
  torn?: boolean;
}
export const deepest = (g: LayerGround): [number, number] => { const d = g.deep ?? [g.dry.sink * 1.15, (g.wet ?? g.dry).sink * 1.1], most = g.plate ? g.plate - 0.003 : Infinity; return [Math.min(d[0], most), Math.min(d[1], most)]; };

/** kinds: every recipe in use, snow first; grounds: which of them each ground is */
export const layerWgsl = (kinds: readonly GroundRecipe[], tiles: readonly BakedGround[], t: GroundTier, grounds: readonly LayerGround[]): string => {
  const pick = (name: string, g: (r: GroundRecipe, b: BakedGround) => number): string => `const ${name} = array<f32, ${kinds.length}>(${kinds.map((r, i) => f(g(r, tiles[i]))).join(', ')});`;
  const each = (name: string, type: string, g: (r: LayerGround) => string): string => `const ${name} = array<${type}, ${grounds.length}>(${grounds.map(g).join(', ')});`;
  const own = (w: 'low' | 'high' | 'pressed', wet: boolean): string => each(`l${wet ? 'Wet' : 'Dry'}${w}`, 'vec3f', (g) => tinted(g, w, wet && !g.wet ? (g.dry[w].map((c) => c * (w === 'pressed' ? 1 : 0.52)) as [number, number, number]) : (wet ? g.wet! : g.dry)[w]));
  const tinted = (g: LayerGround, w: string, c: readonly [number, number, number]): string => v3(w === 'pressed' || !g.tint ? c : [c[0] * g.tint[0], c[1] * g.tint[1], c[2] * g.tint[2]]);
  return /* wgsl */`
${pick('gHalf', (_, b) => b.large.half)}
${pick('gSteep', (_, b) => b.large.steep)}
${pick('gHalfSmall', (_, b) => b.small.half)}
${pick('gSteepSmall', (_, b) => b.small.steep)}
${pick('gRough', (r) => r.rough)}
${pick('gRoughPressed', (r) => r.roughPressed)}
${each('lDry', 'i32', (g) => String(kinds.indexOf(g.dry)))}
${each('lWet', 'i32', (g) => String(kinds.indexOf(g.wet ?? g.dry)))}
${each('lPlate', 'f32', (g) => f(g.plate ?? 0))}
${each('lDeep', 'vec2f', (g) => `vec2f(${deepest(g).map(f).join(', ')})`)}
${each('lOwn', 'bool', (g) => String(!!g.own))}
${each('lTorn', 'bool', (g) => String(!!g.torn))}
${each('lMuddy', 'f32', (g) => (g.wet ? '1.0' : '0.0'))}
${(['low', 'high', 'pressed'] as const).flatMap((w) => [own(w, false), own(w, true)]).join('\n')}
const gTurn = mat2x2f(0.8, 0.6, -0.6, 0.8);
fn gSat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn gPatch(p: vec2f) -> f32 { return smoothstep(0.38, 0.62, 0.5 + 0.25 * (sin(p.x * 0.57 + sin(p.y * 0.33) * 1.7) + sin(p.y * 0.61 + sin(p.x * 0.29) * 2.1))); }
fn gLandUv(p: vec2f) -> vec2f { return p / ${f(WINDOW * STEP)}; }
fn gSlot(index: texture_2d<f32>, p: vec2f) -> i32 {
  let c = vec2i(floor(p / ${f(SQUARE)})); let e = vec2u(textureLoad(index, c & vec2i(${RING - 1}), 0).xy * 255.0 + 0.5); let tag = u32(((c.x >> 8) & 15) | (((c.y >> 8) & 15) << 4));
  return select(-1, i32(e.x) - 1, e.x > 0u && e.y == tag);
}
fn gSlotUv(slot: i32, p: vec2f) -> vec2f {
  let inside = p - floor(p / ${f(SQUARE)}) * ${f(SQUARE)}; let o = vec2f(f32(slot % ${SLOTS_SIDE}), f32(slot / ${SLOTS_SIDE})) * ${f(t.markTexels + BORDER * 2)} + ${f(BORDER)};
  return (o + inside / ${f(SQUARE)} * ${f(t.markTexels)}) / ${f((t.markTexels + BORDER * 2) * SLOTS_SIDE)};
}
fn gMark(sheet: texture_2d<f32>, s: sampler, index: texture_2d<f32>, p: vec2f) -> vec2f { let i = gSlot(index, p); if (i < 0) { return vec2f(0.0); } return textureSampleLevel(sheet, s, gSlotUv(i, p), 0.0).xy; }
fn gMarkShape(m: vec2f) -> f32 { return m.y * (1.0 - gSat(m.x / 0.02)) - m.x; }
fn gRelief(skin: texture_2d_array<f32>, s: sampler, p: vec2f, kind: i32, lod: f32, k: f32) -> f32 {
  let u = p / ${f(LARGE)}; var a = 0.0; var b = 0.0; if (k < 0.999) { a = textureSampleLevel(skin, s, u, kind * 2, lod).z; } if (k > 0.001) { b = textureSampleLevel(skin, s, gTurn * u * 0.83, kind * 2, lod).z; }
  return mix(a, b, k) * gHalf[kind];
}
fn gFade(p: vec2f, focus: vec4f) -> f32 { return focus.w * (1.0 - smoothstep(${f(FADE[0])}, ${f(FADE[1])}, distance(p, focus.xy))); }
fn gWet(wet: f32) -> f32 { return smoothstep(0.3, 0.75, wet); }

/** which ground lies at a place: a little of each is thrown into the other where two meet */
fn gWhich(shape: texture_2d<f32>, p: vec2f) -> i32 { let j = gGrain(floor(p * 70.0) + 9.0).xy - 0.5; return clamp(i32(textureLoad(shape, vec2i(floor((p + j * 0.34) / ${f(STEP)})) & vec2i(${WINDOW - 1}), 0).w), 0, ${grounds.length - 1}); }
/** the same for a corner of the grid, which must not jump: the ground that is laid whole wins near an edge. y: how much of the place is laid whole, 0..1 */
fn gLaid(shape: texture_2d<f32>, p: vec2f) -> vec2f {
  let q = p / ${f(STEP)} - 0.5; let i = vec2i(floor(q)); let e = q - floor(q); let W = vec2i(${WINDOW - 1}); var best = -1.0; var g = 0.0; var laid = 0.0;
  for (var n = 0; n < 4; n++) {
    let o = vec2i(n & 1, n >> 1); let k = i32(textureLoad(shape, (i + o) & W, 0).w); let w = select(1.0 - e.x, e.x, o.x == 1) * select(1.0 - e.y, e.y, o.y == 1);
    let whole = !lTorn[clamp(k, 0, ${grounds.length - 1})]; if (whole) { laid += w; } let v = w + select(0.0, 2.0, whole && w > 0.001); if (v > best) { best = v; g = f32(clamp(k, 0, ${grounds.length - 1})); }
  }
  return vec2f(g, laid);
}
fn gOwn(at: vec3f, shape: texture_2d<f32>) -> f32 {
  let q = at.xz / ${f(STEP)} - 0.5; let i = vec2i(floor(q)); let e = q - floor(q); let W = vec2i(${WINDOW - 1}); let a = vec4f(textureLoad(shape, i & W, 0).w, textureLoad(shape, (i + vec2i(1, 0)) & W, 0).w, textureLoad(shape, (i + vec2i(0, 1)) & W, 0).w, textureLoad(shape, (i + 1) & W, 0).w);
  let c = fract(a); return mix(mix(c.x, c.y, e.x), mix(c.z, c.w, e.x), e.y);
}
struct GPile { height: f32, water: f32, snow: f32, earth: f32, press: f32, wall: f32, shown: f32 }
/** everything piled on the terrain at a place. g: which ground; h: relief of snow, its wet and its dry recipe; cover: slope x, slope z, earth, open; sky: wet, snow cover */
fn gPile(p: vec2f, g: i32, h: vec3f, cover: vec4f, dip: f32, m0: vec2f, sky: vec2f, fade: f32) -> GPile {
  var o: GPile; let wk = gWet(sky.x); let snow = sky.y * cover.w * fade; let earth = cover.z * fade;
  let he = mix(h.z, h.y * 0.62, wk); o.snow = smoothstep(0.1, 0.42, snow + h.x / gHalf[0] * 0.1 * step(0.001, snow)); o.earth = smoothstep(0.05, 0.25, earth);
  let ground = o.earth; o.shown = 1.0; if (lTorn[g]) { o.shown = smoothstep(0.004, 0.019, m0.x + m0.y * 0.8 + he * 0.12 * step(0.001, m0.x + m0.y)); o.earth *= o.shown; }
  let lift = lPlate[g] * o.shown * smoothstep(0.0, 0.95, earth) + mix(0.004, 0.016, wk * lMuddy[g]); let depth = 0.012 + snow * ${f(SNOW_DEPTH)};
  // a mark can be no deeper than what lies here
  let most = mix(mix(lDeep[g].x, lDeep[g].y, wk) * o.earth, depth + 0.012, o.snow); let m = vec2f(min(m0.x, most), m0.y * gSat(most / max(m0.x, 0.004)));
  o.press = gSat(m.x / 0.03); let flat = 1.0 - 0.8 * o.press;
  let te = dip + he * flat + lift - (1.0 - ground) * mix(0.14, 0.05, step(0.001, lPlate[g])); let ts = dip * 0.6 + depth + h.x * snow * flat * 0.8;
  o.wall = gMarkShape(m); let top = mix(te, ts, o.snow) + o.wall;
  let level = lift - 0.019 + 0.014 * (sin(p.x * 0.41 + 1.0) * sin(p.y * 0.37)) - (1.0 - sky.x) * 0.12 - (1.0 - lMuddy[g]) - 0.35 * max(length(cover.xy) - 0.13, 0.0) - (1.0 - o.earth) - o.snow;
  o.water = level - top; o.height = top + max(o.water, 0.0); return o;
}
fn gGrain(p: vec2f) -> vec3f { var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
struct GSkin { slope: vec2f, height: f32, tone: f32 }
fn gSkin(skin: texture_2d_array<f32>, s: sampler, i: i32, p: vec2f, dx: vec2f, dy: vec2f, k: f32, near: f32) -> GSkin {
  let u = p / ${f(LARGE)}; var a = vec4f(0.0); var b = vec4f(0.0);
  if (k < 0.999) { a = textureSampleGrad(skin, s, u, i * 2, dx / ${f(LARGE)}, dy / ${f(LARGE)}); }
  if (k > 0.001) { b = textureSampleGrad(skin, s, gTurn * u * 0.83, i * 2, gTurn * dx * ${f(0.83 / LARGE)}, gTurn * dy * ${f(0.83 / LARGE)}); }
  var o: GSkin; o.slope = mix(a.xy, transpose(gTurn) * b.xy * 0.83, k) * gSteep[i]; o.height = mix(a.z, b.z, k) * gHalf[i]; o.tone = mix(a.w, b.w, k);
  if (near > 0.01) { let c = textureSampleGrad(skin, s, p / ${f(SMALL)} + o.slope * 0.03, i * 2 + 1, dx / ${f(SMALL)}, dy / ${f(SMALL)}); o.slope += c.xy * gSteepSmall[i] * near; o.tone += c.w * 0.5 * near; o.height += c.z * gHalfSmall[i] * near; }
  return o;
}
const gSnowLow = ${v3(SNOW.low)}; const gSnowHigh = ${v3(SNOW.high)}; const gSnowPressed = ${v3(SNOW.pressed)}; 
`; };

/** where a corner of the grid stands. `corner`: x, z from the grid's middle, slide to the next ring's lattice (x, z); `ring`: half its width, its cell */
export const layerVertex = (t: GroundTier): string => /* wgsl */`
fn groundCorner(corner: vec4f, ring: vec2f, middle: vec2f, focus: vec4f, sky: vec4f, shape: texture_2d<f32>, cover: texture_2d<f32>, coverS: sampler, skin: texture_2d_array<f32>, skinS: sampler, index: texture_2d<f32>, sheet: texture_2d<f32>, sheetS: sampler) -> vec3f {
  var p = middle + corner.xy; let d = max(abs(p.x - focus.x), abs(p.y - focus.y)); p -= corner.zw * gSat((d - ring.x * 0.6) / (ring.x * 0.4 - 0.26));
  let q = p / ${f(STEP)} - 0.5; let i = vec2i(floor(q)); let e = q - floor(q); let W = vec2i(${WINDOW - 1});
  let a = textureLoad(shape, i & W, 0).xyz; let b = textureLoad(shape, (i + vec2i(1, 0)) & W, 0).xyz; let c = textureLoad(shape, (i + vec2i(0, 1)) & W, 0).xyz; let g = textureLoad(shape, (i + 1) & W, 0).xyz;
  let land = mix(mix(a.x + a.y, b.x + b.y, e.x), mix(c.x + c.y, g.x + g.y, e.x), e.y); let dip = mix(mix(a.z, b.z, e.x), mix(c.z, g.z, e.x), e.y);
  let cov = textureSampleLevel(cover, coverS, gLandUv(p), 0.0); let fade = gFade(p, focus); let k = gPatch(p); let which = gLaid(shape, p); let g0 = i32(which.x); let lod = log2(max(ring.y / ${f(LARGE / 512)}, 1.0)); let wk = gWet(sky.x);
  var h = vec3f(0.0); if (sky.y * cov.w > 0.001) { h.x = gRelief(skin, skinS, p, 0, lod, k); } if (cov.z > 0.01) { if (wk > 0.001) { h.y = gRelief(skin, skinS, p, lWet[g0], lod, k); } if (wk < 0.999) { h.z = gRelief(skin, skinS, p, lDry[g0], lod, k); } }
  var covered = cov; if (!lTorn[g0]) { covered.z *= which.y; }
  let m = gMark(sheet, sheetS, index, p) * ${t.shape ? '(1.0 - smoothstep(0.1, 0.3, ring.y))' : '0.0'};
  return vec3f(p.x, land + gPile(p, g0, h, covered, dip, m, sky.xy, fade).height, p.y);
}`;

/** four columns: colour + roughness; normal (world) + open sky; own shadow, water, snow, pressed */
export const layerPixel = (t: GroundTier): string => /* wgsl */`
fn groundPixel(at: vec3f, eye: vec3f, dx: vec2f, dy: vec2f, focus: vec4f, sky: vec4f, sun: vec4f, earthColor: vec3f, shape: texture_2d<f32>, cover: texture_2d<f32>, coverS: sampler, skin: texture_2d_array<f32>, skinS: sampler, index: texture_2d<f32>, sheet: texture_2d<f32>, sheetS: sampler) -> mat4x4f {
  let p = at.xz; let dist = distance(at, eye); let foot = max(length(dx), length(dy)); let near = 1.0 - smoothstep(4.0, 13.0, dist); let k = gPatch(p); let wk = gWet(sky.x);
  let cov = textureSampleLevel(cover, coverS, gLandUv(p), 0.0); let dip = textureSampleLevel(shape, coverS, gLandUv(p), 0.0).z; let fade = gFade(p, focus);
  if ((cov.z < 0.01 && sky.y * cov.w < 0.001) || fade < 0.004) { return mat4x4f(vec4f(0.0), vec4f(0.0, 1.0, 0.0, 1.0), vec4f(1.0, 0.0, 0.0, 0.0), vec4f(0.0)); }
  let g0 = gWhich(shape, p); let iw = lWet[g0]; let id = lDry[g0]; let muddy = lMuddy[g0]; var S = GSkin(vec2f(0.0), 0.0, 0.0); var M = S; var D = S;
  if (sky.y * cov.w > 0.001) { S = gSkin(skin, skinS, 0, p, dx, dy, k, near); }
  if (cov.z > 0.01 && sky.y * cov.w < 0.75) { if (wk > 0.001) { M = gSkin(skin, skinS, iw, p, dx, dy, k, near); } if (wk < 0.999) { D = gSkin(skin, skinS, id, p, dx, dy, k, near); } }
  var m = vec2f(0.0); var ms = vec2f(0.0); let slot = gSlot(index, p); let texel = ${f(SQUARE / t.markTexels)};
  if (slot >= 0) {
    let uv = gSlotUv(slot, p); let e = ${f(1 / ((t.markTexels + BORDER * 2) * SLOTS_SIDE))}; m = textureSampleLevel(sheet, sheetS, uv, 0.0).xy;
    let l = gMarkShape(textureSampleLevel(sheet, sheetS, uv - vec2f(e, 0.0), 0.0).xy); let r = gMarkShape(textureSampleLevel(sheet, sheetS, uv + vec2f(e, 0.0), 0.0).xy);
    let u = gMarkShape(textureSampleLevel(sheet, sheetS, uv - vec2f(0.0, e), 0.0).xy); let d = gMarkShape(textureSampleLevel(sheet, sheetS, uv + vec2f(0.0, e), 0.0).xy);
    ms = vec2f(r - l, d - u) / (2.0 * texel) * (1.0 - smoothstep(2.0, 6.0, foot / texel));
  }
  let G = gPile(p, g0, vec3f(S.height, M.height, D.height), cov, dip, m, sky.xy, fade); let w = G.snow; ms *= gSat(-G.wall / max(m.x, 0.001) + step(m.x, 0.004));
  let earthSlope = mix(D.slope, M.slope * mix(1.0, 0.62, muddy), wk); let slope = cov.xy + mix(earthSlope, S.slope * sky.y * 0.5, w) * (1.0 - 0.75 * G.press) + ms;
  let water = smoothstep(-0.002, 0.006, G.water); let T = focus.z;
  let ring = vec2f(sin(p.x * 31.0 + T * 2.3 + sin(p.y * 17.0)), sin(p.y * 27.0 - T * 1.9 + sin(p.x * 19.0))) * (0.003 + 0.05 * sky.z) * near;
  var n = normalize(mix(normalize(vec3f(-slope.x, 1.0, -slope.y)), normalize(vec3f(ring.x - cov.x * 0.4, 1.0, ring.y - cov.y * 0.4)), water));
  let he = mix(D.height / gHalf[id], M.height / gHalf[iw], wk); let hi = gSat(0.5 + 0.5 * mix(he, S.height / gHalf[0], w) + 0.22 * mix(mix(D.tone, M.tone, wk), S.tone, w));
  let snowColor = mix(gSnowLow, gSnowHigh, hi) * mix(vec3f(1.0), gSnowPressed, G.press);
  let press3 = mix(vec3f(1.0), mix(lDrypressed[g0], lWetpressed[g0], wk), G.press); var earth = earthColor * (0.78 + 0.5 * hi) * press3; if (lOwn[g0]) { earth = mix(mix(lDrylow[g0], lDryhigh[g0], hi), mix(lWetlow[g0], lWethigh[g0], hi), wk) * press3; }
  let damp = wk * gSat(1.0 + G.water * 16.0) * mix(0.35, 1.0, muddy); earth *= mix(1.0, 0.95, damp);
  var rough = mix(mix(gRough[id], gRoughPressed[id], G.press), mix(gRough[iw], gRoughPressed[iw], G.press), wk); rough = mix(rough, 0.24, damp * 0.85);
  earth = mix(earth, mix(earth * 0.6, vec3f(0.095, 0.08, 0.064), gSat(G.water * 26.0)), water); rough = mix(rough, 0.05, water);
  var color = mix(earth, snowColor, w); rough = mix(rough, mix(gRough[0], gRoughPressed[0], G.press), w);
  // single crystals: a few grains turned their own way and polished, lit by whatever lights the scene has
  if (w > 0.6 && near > 0.0 && foot < 0.006) { let g = gGrain(floor(p * 420.0)); let on = step(0.93, g.z) * near * (1.0 - smoothstep(0.002, 0.006, foot)); n = normalize(n + vec3f(g.x - 0.5, 0.0, g.y - 0.5) * 0.3 * on); rough = mix(rough, 0.24, on); }
  // marks (and, on the strongest devices, clods) shade the ground beside them
  var own = 1.0;
  ${t.shadeSteps ? `let dir = sun.xy;
  if (sun.w > 0.01 && dist < 26.0 && water < 0.9 && (${t.shadeSteps > 4} || slot >= 0 || gSlot(index, p + dir * 0.34) >= 0)) {
    let kind = select(select(id, iw, wk > 0.5), 0, w > 0.5); let much = select(1.0, sky.y * 0.8, w > 0.5); var here = G.wall; ${t.shadeSteps > 4 ? 'here += gRelief(skin, skinS, p, kind, 1.0, k) * much * (1.0 - 0.8 * G.press);' : ''} let j = gGrain(floor(p * 900.0)).x; var over = 0.0;
    for (var i = 0; i < ${t.shadeSteps}; i++) {
      let s = 0.34 * pow((f32(i) + 0.35 + 0.65 * j) / ${f(t.shadeSteps)}, 1.6); let q = p + dir * s; let mm = gMark(sheet, sheetS, index, q); var hh = max(gMarkShape(mm), -0.12);
      ${t.shadeSteps > 4 ? 'hh += gRelief(skin, skinS, q, kind, 1.0, gPatch(q)) * much * (1.0 - 0.8 * gSat(mm.x / 0.03));' : ''} over = max(over, (hh - here - sun.z * s - 0.003) / (0.006 + 0.07 * s));
    }
    own = 1.0 - gSat(over) * sun.w * (1.0 - smoothstep(18.0, 26.0, dist));
  }` : ''}
  // where it ends it thins out into scattered grit and flecks, never a line
  let speck = gGrain(floor(p * 260.0) + 3.0); let e0 = cov.z * fade; let s0 = sky.y * cov.w * fade;
  let bare = smoothstep(0.22, 0.85, e0 * G.shown + he * 0.22 * step(0.001, e0 * G.shown)); let white = smoothstep(0.06, 0.4, s0 + S.height / gHalf[0] * 0.08 * step(0.001, s0)); let there = step(speck.x * 0.96 + 0.02, max(bare, white));
  let open = (1.0 - 0.62 * gSat(-G.wall / 0.13)) * mix(0.72 + 0.28 * hi, 1.0, water);
  return mat4x4f(vec4f(color, rough), vec4f(n, open), vec4f(own, water, w, G.press), vec4f(there, 0.0, 0.0, 0.0));
}`;
