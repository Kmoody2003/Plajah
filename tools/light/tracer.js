/**
 * Plajah Light: our own light tracer for rooms built by code. WebGPU compute, no outside program.
 *
 * Every light-map texel gathers light over its half of the world, bounce after bounce: each pass reads what the last one left on the surfaces its rays reach, so eight
 * passes are eight bounces. Lamps are also aimed at directly, and the two ways of finding them are weighed against each other (balance heuristic), which keeps
 * thin neon and small sconces from speckling. Values are radiance off a white surface.
 *
 *   const light = await createTracer(device, scene); const house = await light.bake({ emit: true, spots: false }); await light.picture(...)
 *
 * scene: { size, mats: [{ name, pos, idx, luv, tint, emit (strength, 0 = none), ghost, metal, rough }], spots: [{ from, to, angle, color, watts }] }
 */
const WGSL = /* wgsl */`
struct Node { lo: vec3f, first: u32, hi: vec3f, count: u32 }
struct Tri { a: vec3f, mat: f32, e1: vec3f, u0: f32, e2: vec3f, v0: f32, uv: vec4f }
struct Mat { tint: vec3f, emit: f32, ghost: f32, metal: f32, rough: f32, pad: f32 }
struct Lamp { tri: u32, cum: f32 }
struct Spot { at: vec3f, cosOut: f32, dir: vec3f, cosIn: f32, col: vec3f, pad: f32 }
struct U { count: u32, start: u32, samples: u32, seed: u32, size: f32, lamps: u32, power: f32, lampsOn: f32, spotsOn: f32, w: f32, h: f32, pano: f32, eye: vec3f, fov: f32, right: vec3f, total: f32, up: vec3f, gain: f32, fwd: vec3f, nspots: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> mats: array<Mat>;
@group(0) @binding(4) var<storage, read> lamps: array<Lamp>;
@group(0) @binding(5) var<storage, read> spots: array<Spot>;
@group(0) @binding(6) var<storage, read> texels: array<vec4f>;
@group(0) @binding(7) var<storage, read> was: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> now: array<vec4f>;
const PI = 3.14159265;
struct Hit { t: f32, tri: u32, b: vec2f, front: bool }
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rnd(h: u32) -> f32 { return f32(pcg(h)) / 4294967296.0; }
fn box(n: Node, o: vec3f, inv: vec3f, far: f32) -> f32 { let a = (n.lo - o) * inv; let b = (n.hi - o) * inv; let lo = min(a, b); let hi = max(a, b); let t0 = max(max(lo.x, lo.y), max(lo.z, 0.0)); let t1 = min(min(hi.x, hi.y), min(hi.z, far)); return select(1e30, t0, t0 <= t1); }
fn trace(o: vec3f, d: vec3f, far: f32, any: bool) -> Hit {
  var h = Hit(far, 0xffffffffu, vec2f(0), true); let inv = 1.0 / select(d, vec3f(1e-9), abs(d) < vec3f(1e-9)); var stack: array<u32, 40>; var sp = 0; var at = 0u;
  loop {
    let n = nodes[at];
    if (n.count > 0u) {
      for (var i = n.first; i < n.first + n.count; i++) {
        let T = tris[i]; let p = cross(d, T.e2); let det = dot(T.e1, p); if (abs(det) < 1e-12) { continue; } let f = 1.0 / det; let s = o - T.a; let b = f * dot(s, p); if (b < 0.0 || b > 1.0) { continue; }
        let q = cross(s, T.e1); let c = f * dot(d, q); if (c < 0.0 || b + c > 1.0) { continue; } let t = f * dot(T.e2, q); if (t > 1e-5 && t < h.t) { h = Hit(t, i, vec2f(b, c), det > 0.0); if (any) { return h; } }
      }
      if (sp == 0) { break; } sp--; at = stack[sp];
    } else {
      var a = n.first; var b = n.first + 1u; var ta = box(nodes[a], o, inv, h.t); var tb = box(nodes[b], o, inv, h.t); if (tb < ta) { let x = a; a = b; b = x; let y = ta; ta = tb; tb = y; }
      if (ta >= 1e30) { if (sp == 0) { break; } sp--; at = stack[sp]; } else { at = a; if (tb < 1e30 && sp < 39) { stack[sp] = b; sp++; } }
    }
  }
  return h;
}
fn luv(h: Hit) -> vec2f { let T = tris[h.tri]; let a = vec2f(T.u0, T.v0); return a + (T.uv.xy - a) * h.b.x + (T.uv.zw - a) * h.b.y; }
fn lit(p: vec2f) -> vec3f { let s = i32(u.size); let q = clamp(vec2i(p * u.size), vec2i(0), vec2i(s - 1)); return was[q.y * s + q.x].rgb; }
fn smoothLit(p: vec2f) -> vec3f { let s = i32(u.size); let q = p * u.size - 0.5; let i = vec2i(floor(q)); let f = q - floor(q); var c = vec3f(0); var w = 0.0;
  for (var k = 0; k < 4; k++) { let o = vec2i(k & 1, k >> 1); let j = clamp(i + o, vec2i(0), vec2i(s - 1)); let v = was[j.y * s + j.x]; let g = mix(1.0 - f.x, f.x, f32(o.x)) * mix(1.0 - f.y, f.y, f32(o.y)) * select(0.0, 1.0, v.w > 0.0); c += v.rgb * g; w += g; } return c / max(w, 1e-4); }
fn basis(n: vec3f) -> mat3x3f { let s = select(-1.0, 1.0, n.z >= 0.0); let a = -1.0 / (s + n.z); let b = n.x * n.y * a; return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n); }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
/** what leaves the point a ray reached, back along the ray; lamps are left to the caller */
fn off(h: Hit, sm: bool) -> vec3f { let m = mats[u32(tris[h.tri].mat)]; if (m.emit > 0.0 || !h.front) { return vec3f(0); } if (m.ghost > 0.5) { return m.tint * 0.12; } return m.tint * select(lit(luv(h)), smoothLit(luv(h)), sm); }
fn spotAt(p: vec3f, n: vec3f, jx: f32, jy: f32) -> vec3f {
  var c = vec3f(0); for (var i = 0u; i < u32(u.nspots); i++) { let s = spots[i]; let B = basis(s.dir); let r = 0.12 * sqrt(jx); let at = s.at + B[0] * r * cos(jy * 2.0 * PI) + B[1] * r * sin(jy * 2.0 * PI); let v = at - p; let d2 = dot(v, v); let l = v / sqrt(d2); let k = dot(n, l); if (k <= 0.0) { continue; }
    let cone = smoothstep(s.cosOut, s.cosIn, -dot(l, s.dir)); if (cone <= 0.0) { continue; } if (trace(p, l, sqrt(d2) - 0.002, true).tri != 0xffffffffu) { continue; } c += s.col * cone * k / (PI * PI * d2); } return c;
}
@compute @workgroup_size(64) fn gather(@builtin(global_invocation_id) id: vec3u) {
  let i = u.start + id.x; if (i >= u.count) { return; } let q = texels[i * 2u]; let n = texels[i * 2u + 1u].xyz; let slot = bitcast<u32>(q.w); let p = q.xyz + n * 0.0012; let B = basis(n); let h0 = pcg(slot * 2u + 1u); let r1 = rnd(h0); let r2 = rnd(h0 + 77u); let r3 = rnd(h0 + 191u); let r4 = rnd(h0 + 311u);
  var sum = vec3f(0);
  for (var k = 0u; k < u.samples; k++) {
    let g = f32(u.seed + k); let a = fract(r1 + g * 0.754877666); let b = fract(r2 + g * 0.569840291); let r = sqrt(a); let d = B * vec3f(r * cos(2.0 * PI * b), r * sin(2.0 * PI * b), sqrt(1.0 - a));
    let h = trace(p, d, 1e6, false);
    if (h.tri != 0xffffffffu) { let T = tris[h.tri]; let m = mats[u32(T.mat)]; if (m.emit > 0.0) { if (u.lampsOn > 0.5) { let N = cross(T.e1, T.e2); let ct = abs(dot(normalize(N), d)); let pb = sqrt(1.0 - a) / PI; let pl = lum(m.tint) * m.emit / u.power * h.t * h.t / max(ct, 1e-4); sum += m.tint * m.emit * pb / (pb + pl); } } else { sum += off(h, false); } }
    if (u.lampsOn > 0.5) {
      let c = fract(r3 + g * 0.8191725134) ; let w1 = fract(r4 + g * 0.6710436067); let w2 = fract(r1 + r3 + g * 0.5497004779); var lo = 0u; var hi = u.lamps - 1u; loop { if (lo >= hi) { break; } let mid = (lo + hi) / 2u; if (lamps[mid].cum < c) { lo = mid + 1u; } else { hi = mid; } }
      let T = tris[lamps[lo].tri]; let m = mats[u32(T.mat)]; let s1 = sqrt(w1); let x = T.a + T.e1 * (1.0 - s1) + T.e2 * (w2 * s1); let v = x - p; let d2 = dot(v, v); let l = v / sqrt(d2); let k0 = dot(n, l); let ct = abs(dot(normalize(cross(T.e1, T.e2)), l));
      if (k0 > 0.0 && ct > 1e-4) { let t = trace(p, l, sqrt(d2) - 0.0015, true); if (t.tri == 0xffffffffu) { let pl = lum(m.tint) * m.emit / u.power * d2 / ct; let pb = k0 / PI; sum += m.tint * m.emit * pb / (pb + pl); } }
    }
    if (u.spotsOn > 0.5) { sum += spotAt(p, n, a, b); }
  }
  let old = now[slot]; now[slot] = vec4f(old.rgb + sum / u.total, 1.0);
}
@compute @workgroup_size(8, 8) fn picture(@builtin(global_invocation_id) id: vec3u) {
  if (f32(id.x) >= u.w || f32(id.y) >= u.h) { return; } let at = id.y * u32(u.w) + id.x; var sum = vec3f(0);
  for (var k = 0u; k < u.samples; k++) {
    let s = pcg(at * 31u + u.seed + k); let x = (f32(id.x) + rnd(s)) / u.w; let y = (f32(id.y) + rnd(s + 5u)) / u.h; var d: vec3f;
    if (u.pano > 0.5) { let t = (x - 0.5) * 2.0 * PI; let f = (0.5 - y) * PI; d = vec3f(cos(f) * cos(t), sin(f), cos(f) * sin(t)); } else { d = normalize(u.fwd + u.right * (x * 2.0 - 1.0) * u.fov * u.w / u.h + u.up * (1.0 - y * 2.0) * u.fov); }
    var o = u.eye; var c = vec3f(1);
    for (var j = 0; j < 3; j++) { let h = trace(o, d, 1e6, false); if (h.tri == 0xffffffffu) { break; } let T = tris[h.tri]; let m = mats[u32(T.mat)]; if (m.emit > 0.0) { sum += c * m.tint * m.emit * u.gain; break; }
      let N = normalize(cross(T.e1, T.e2)) * select(-1.0, 1.0, h.front); if (m.rough < 0.5 && m.ghost < 0.5) { let F = 0.045 + 0.955 * pow(1.0 - clamp(-dot(d, N), 0.0, 1.0), 5.0); if (m.metal < 0.5) { sum += c * off(h, true); c *= F; } else { c *= m.tint; } o += d * h.t + N * 0.001; let z = vec3f(rnd(s + 11u + u32(j)), rnd(s + 23u + u32(j)), rnd(s + 37u + u32(j))) - 0.5; d = normalize(reflect(d, N) + z * m.rough * m.rough * 2.0); } else { sum += c * off(h, true); break; } }
  }
  now[at] = vec4f(now[at].rgb + sum / u.total, 1.0);
}`;

/** binned surface-area tree over the triangles; returns the nodes and the triangles' new order */
function tree(lo, hi, n) {
  const order = Uint32Array.from({ length: n }, (_, i) => i), nodes = [], C = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) C[i] = (lo[i] + hi[i]) / 2;
  const make = () => { nodes.push({ lo: [1e30, 1e30, 1e30], hi: [-1e30, -1e30, -1e30], first: 0, count: 0 }); return nodes.length - 1; }, todo = [[make(), 0, n]], area = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  while (todo.length) {
    const [k, s, e] = todo.pop(), N = nodes[k], cl = [1e30, 1e30, 1e30], ch = [-1e30, -1e30, -1e30];
    for (let i = s; i < e; i++) { const t = order[i] * 3; for (let a = 0; a < 3; a++) { N.lo[a] = Math.min(N.lo[a], lo[t + a]); N.hi[a] = Math.max(N.hi[a], hi[t + a]); cl[a] = Math.min(cl[a], C[t + a]); ch[a] = Math.max(ch[a], C[t + a]); } }
    let best = (e - s) * area(N.lo, N.hi), ax = -1, cut = 0; const B = 16;
    if (e - s > 2) for (let a = 0; a < 3; a++) {
      const w = ch[a] - cl[a]; if (w < 1e-7) continue; const cnt = new Uint32Array(B), bl = Array.from({ length: B }, () => [1e30, 1e30, 1e30]), bh = Array.from({ length: B }, () => [-1e30, -1e30, -1e30]);
      for (let i = s; i < e; i++) { const t = order[i] * 3, b = Math.min(B - 1, Math.floor(((C[t + a] - cl[a]) / w) * B)); cnt[b]++; for (let q = 0; q < 3; q++) { bl[b][q] = Math.min(bl[b][q], lo[t + q]); bh[b][q] = Math.max(bh[b][q], hi[t + q]); } }
      const R = new Float64Array(B); { const l = [1e30, 1e30, 1e30], h = [-1e30, -1e30, -1e30]; let c = 0; for (let b = B - 1; b > 0; b--) { c += cnt[b]; for (let q = 0; q < 3; q++) { l[q] = Math.min(l[q], bl[b][q]); h[q] = Math.max(h[q], bh[b][q]); } R[b] = c * area(l, h); } }
      const l = [1e30, 1e30, 1e30], h = [-1e30, -1e30, -1e30]; let c = 0; for (let b = 0; b < B - 1; b++) { c += cnt[b]; for (let q = 0; q < 3; q++) { l[q] = Math.min(l[q], bl[b][q]); h[q] = Math.max(h[q], bh[b][q]); } if (!c || c === e - s) continue; const cost = c * area(l, h) + R[b + 1] + area(N.lo, N.hi); if (cost < best) { best = cost; ax = a; cut = cl[a] + (w * (b + 1)) / B; } }
    }
    let m = s; if (ax >= 0) { let j = e - 1; m = s; while (m <= j) { if (C[order[m] * 3 + ax] < cut) m++; else { const t = order[m]; order[m] = order[j]; order[j--] = t; } } } else if (e - s > 12) m = (s + e) >> 1;
    if (m <= s || m >= e) { N.first = s; N.count = e - s; continue; }
    const a = make(), b = make(); N.first = a; todo.push([a, s, m], [b, m, e]);
  }
  return { nodes, order };
}

export async function createTracer(device, scene) {
  const S = scene.size, n = scene.mats.reduce((a, m) => a + m.idx.length / 3, 0), lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), T = []; let k = 0;
  scene.mats.forEach((m, mi) => { for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]], p = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], l = (v) => [m.luv[v * 2], m.luv[v * 2 + 1]], A = p(a), B = p(b), C = p(c); for (let q = 0; q < 3; q++) { lo[k * 3 + q] = Math.min(A[q], B[q], C[q]) - 1e-5; hi[k * 3 + q] = Math.max(A[q], B[q], C[q]) + 1e-5; } T.push({ mi, A, B, C, l: [l(a), l(b), l(c)] }); k++; } });
  const { nodes, order } = tree(lo, hi, n), tb = new Float32Array(n * 16), nb = new ArrayBuffer(nodes.length * 32), nf = new Float32Array(nb), nu = new Uint32Array(nb), lamps = []; let power = 0;
  order.forEach((t, i) => { const { mi, A, B, C, l } = T[t], e1 = [0, 1, 2].map((q) => B[q] - A[q]), e2 = [0, 1, 2].map((q) => C[q] - A[q]), M = scene.mats[mi]; tb.set([...A, mi, ...e1, l[0][0], ...e2, l[0][1], ...l[1], ...l[2]], i * 16);
    if (M.emit > 0) { const x = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], w = (Math.hypot(...x) / 2) * M.emit * (0.2126 * M.tint[0] + 0.7152 * M.tint[1] + 0.0722 * M.tint[2]); if (w > 0) { power += w; lamps.push([i, power]); } } });
  nodes.forEach((N, i) => { nf.set(N.lo, i * 8); nu[i * 8 + 3] = N.first; nf.set(N.hi, i * 8 + 4); nu[i * 8 + 7] = N.count; });
  // every texel of the light map that lies on a surface: where it is and which way it faces. Texels a surface only grazes take the nearest point of it, so edges are filled
  const owner = new Int32Array(S * S).fill(-1), near = new Float32Array(S * S).fill(9);
  for (let t = 0; t < n; t++) { const q = T[t], M = scene.mats[q.mi]; if (M.emit > 0 || M.ghost) continue; const P = q.l.map(([a, b]) => [a * S - 0.5, b * S - 0.5]), D = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]);
    const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]) - 1)), x1 = Math.min(S - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0]) + 1)), y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]) - 1)), y1 = Math.min(S - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1]) + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { let b = Math.abs(D) < 1e-9 ? 0 : ((x - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (y - P[0][1])) / D, c = Math.abs(D) < 1e-9 ? 0 : ((P[1][0] - P[0][0]) * (y - P[0][1]) - (x - P[0][0]) * (P[1][1] - P[0][1])) / D; let d = 0;
      if (b < 0 || c < 0 || b + c > 1) { b = Math.max(0, b); c = Math.max(0, c); if (b + c > 1) { const s = b + c; b /= s; c /= s; } d = Math.hypot(P[0][0] + (P[1][0] - P[0][0]) * b + (P[2][0] - P[0][0]) * c - x, P[0][1] + (P[1][1] - P[0][1]) * b + (P[2][1] - P[0][1]) * c - y); if (d > 1.45) continue; }
      const i = y * S + x; if (d < near[i]) { near[i] = d; owner[i] = t; } } }
  let count = 0; for (const o of owner) if (o >= 0) count++;
  const xb = new ArrayBuffer(count * 32), xf = new Float32Array(xb), xu = new Uint32Array(xb); let w = 0;
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) { const t = owner[i]; if (t < 0) continue; const q = T[t], P = q.l.map(([a, b]) => [a * S - 0.5, b * S - 0.5]), D = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]); let b = 1 / 3, c = 1 / 3; if (Math.abs(D) >= 1e-9) { b = Math.max(0.001, ((x - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (y - P[0][1])) / D); c = Math.max(0.001, ((P[1][0] - P[0][0]) * (y - P[0][1]) - (x - P[0][0]) * (P[1][1] - P[0][1])) / D); if (b + c > 0.999) { const s = (b + c) / 0.999; b /= s; c /= s; } }
    const e1 = [0, 1, 2].map((j) => q.B[j] - q.A[j]), e2 = [0, 1, 2].map((j) => q.C[j] - q.A[j]), N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(...N) || 1; for (let j = 0; j < 3; j++) { xf[w * 8 + j] = q.A[j] + e1[j] * b + e2[j] * c; xf[w * 8 + 4 + j] = N[j] / L; } xu[w * 8 + 3] = i; w++; }
  const buf = (data, usage = GPUBufferUsage.STORAGE) => { const b = device.createBuffer({ size: Math.max(32, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const mb = buf(new Float32Array(scene.mats.flatMap((m) => [...m.tint, m.emit || 0, m.ghost ? 1 : 0, m.metal || 0, m.rough ?? 1, 0]))), lb = new ArrayBuffer(Math.max(1, lamps.length) * 8); lamps.forEach(([i, c], j) => { new Uint32Array(lb)[j * 2] = i; new Float32Array(lb)[j * 2 + 1] = c / power; });
  const sb = buf(new Float32Array((scene.spots.length ? scene.spots : [{ from: [0, 0, 0], to: [0, 1, 0], angle: 0.1, color: [0, 0, 0], watts: 0 }]).flatMap((s) => { const d = s.to.map((v, i) => v - s.from[i]), l = Math.hypot(...d); return [...s.from, Math.cos(s.angle), ...d.map((v) => v / l), Math.cos(s.angle * 0.72), ...s.color.map((c) => c * s.watts), 0]; })));
  const fixed = [buf(nb), buf(tb), mb, buf(lb), sb, buf(xb)], ub = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), field = () => device.createBuffer({ size: S * S * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const mod = device.createShaderModule({ code: WGSL }), info = await mod.getCompilationInfo(); for (const m of info.messages) if (m.type === 'error') throw new Error(`WGSL ${m.lineNum}: ${m.message}`);
  const layout = device.createBindGroupLayout({ entries: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: binding === 0 ? 'uniform' : binding === 8 ? 'storage' : 'read-only-storage' } })) }), pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const [gather, picture] = await Promise.all(['gather', 'picture'].map((entryPoint) => device.createComputePipelineAsync({ layout: pl, compute: { module: mod, entryPoint } })));
  const bind = (from, to) => device.createBindGroup({ layout, entries: [ub, ...fixed, from, to].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  const set = (o) => { const b = new ArrayBuffer(256), f = new Float32Array(b), x = new Uint32Array(b); x[0] = o.count ?? count; x[1] = o.start ?? 0; x[2] = o.samples; x[3] = o.seed; f[4] = S; x[5] = lamps.length; f[6] = power; f[7] = o.emit ? 1 : 0; f[8] = o.spots ? 1 : 0; f[9] = o.w ?? 0; f[10] = o.h ?? 0; f[11] = o.pano ? 1 : 0; f.set(o.eye ?? [0, 0, 0], 12); f[15] = o.fov ?? 0; f.set(o.right ?? [0, 0, 0], 16); f[19] = o.total; f.set(o.up ?? [0, 0, 0], 20); f[23] = o.gain ?? 1; f.set(o.fwd ?? [0, 0, 0], 24); f[27] = scene.spots.length; device.queue.writeBuffer(ub, 0, b); };
  const run = async (pipe, group, x, y = 1) => { const e = device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, group); p.dispatchWorkgroups(x, y); p.end(); device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone(); };
  const read = async (b, bytes) => { const r = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = device.createCommandEncoder(); e.copyBufferToBuffer(b, 0, r, 0, bytes); device.queue.submit([e.finish()]); await r.mapAsync(GPUMapMode.READ); const f = new Float32Array(r.getMappedRange().slice(0)); r.unmap(); r.destroy(); return f; };
  const clear = (b) => { const e = device.createCommandEncoder(); e.clearBuffer(b); device.queue.submit([e.finish()]); };
  return {
    stats: { triangles: n, nodes: nodes.length, texels: count, lamps: lamps.length },
    /** the light on every texel. `early`: rays a texel for each bounce but the last; `last`: for the last, which is the one you see */
    async bake({ emit, spots, bounces = 7, early = 48, last = 640, step = 16, chunk = 64 * 8192 }) {
      let a = field(), b = field(), seed = 0;
      for (let k = 0; k < bounces; k++) { const all = k === bounces - 1 ? last : early; clear(b); const g = bind(a, b); for (let s = 0; s < all; s += step) { for (let start = 0; start < count; start += chunk) { set({ start, samples: Math.min(step, all - s), seed: seed + s, total: all, emit, spots }); await run(gather, g, Math.ceil(Math.min(chunk, count - start) / 64)); } } seed += all; [a, b] = [b, a]; }
      b.destroy(); return { data: await read(a, S * S * 16), field: a };
    },
    /** light maps summed into one, for a picture of the room lit by all of it */
    sum(...maps) { const t = new Float32Array(S * S * 4); for (const m of maps) for (let i = 0; i < t.length; i += 4) { t[i] += m[i]; t[i + 1] += m[i + 1]; t[i + 2] += m[i + 2]; t[i + 3] = Math.max(t[i + 3], m[i + 3]); } const f = field(); device.queue.writeBuffer(f, 0, t); return f; },
    /** a picture: a panorama from `eye` (+x in the middle, +z a quarter turn to the right), or what a camera sees */
    async picture(from, { w, h, eye, to, fov = 50, pano = false, samples = 64, gain = 1 }) {
      const out = field(); let fwd = [1, 0, 0], right = [0, 0, 1], up = [0, 1, 0]; if (to) { const nz = (v) => { const l = Math.hypot(...v); return v.map((q) => q / l); }, x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; fwd = nz(to.map((v, i) => v - eye[i])); right = nz(x(fwd, [0, 1, 0])); up = x(right, fwd); }
      const g = bind(from, out); for (let s = 0; s < samples; s += 8) { set({ samples: 8, seed: s * 7919 + 1, total: samples, w, h, pano, eye, fov: Math.tan((fov * Math.PI) / 360), fwd, right, up, gain }); await run(picture, g, Math.ceil(w / 8), Math.ceil(h / 8)); } const d = await read(out, w * h * 16); out.destroy(); return d;
    },
  };
}
