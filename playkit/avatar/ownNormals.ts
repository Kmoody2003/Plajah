// A body's shape and a face's likeness are blend shapes of position only: the surface moved and its normals stayed those of the plain body it started
// from. So every character was lit as somebody else, and where the light grazed (a forehead from the side) shine fell where the real surface was in
// shadow and was cut off along the triangles. This gives a worn body, and what it wears, the normals of the shape it has.
import type * as THREE from 'three';

type Mesh = THREE.Mesh & { morphTargetDictionary?: Record<string, number>; morphTargetInfluences?: number[] };
/** the shapes that are who somebody is; an expression comes and goes and is left out */
const LASTS = /^(body_|sculpt_|likeness)/;

/** first point at each place, for normals that do not break at a texture seam (points facing apart stay apart: lips that touch) */
function* twins(pos: ArrayLike<number>, nor: ArrayLike<number>, n: number): Generator<void, Int32Array> {
  const id = new Int32Array(n), at = new Map<number, number[]>();
  for (let j = 0; j < n; j++) {
    if (j % 8000 === 7999) yield;
    // (a place as one number: hundredths of a millimetre, 2.6 m wide and high and 1.3 m deep, the 53 bits a number holds exactly)
    const o = j * 3, k = ((Math.round(pos[o] * 1e5) & 0x3ffff) * 0x40000 + (Math.round(pos[o + 1] * 1e5) & 0x3ffff)) * 0x20000 + (Math.round(pos[o + 2] * 1e5) & 0x1ffff), all = at.get(k); id[j] = j;
    if (!all) at.set(k, [j]); else { const s = all.find((q) => nor[q * 3] * nor[o] + nor[q * 3 + 1] * nor[o + 1] + nor[q * 3 + 2] * nor[o + 2] > 0.5); if (s === undefined) all.push(j); else id[j] = s; }
  }
  return id;
}
function faceNormals(pos: ArrayLike<number>, tris: ArrayLike<number>, id: Int32Array): Float32Array {
  const out = new Float32Array(id.length * 3);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k] * 3, b = tris[k + 1] * 3, c = tris[k + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let q = 0; q < 3; q++) { const o = id[tris[k + q]] * 3; out[o] += x; out[o + 1] += y; out[o + 2] += z; }
  }
  for (let j = 0; j < id.length; j++) { const o = j * 3, l = Math.hypot(out[o], out[o + 1], out[o + 2]); if (id[j] === j && l > 0) { out[o] /= l; out[o + 1] /= l; out[o + 2] /= l; } }
  return out;
}
/**
 * Normals for `shaped`, from the rest normals and how far the surface turned. The turn is evened out over a few neighbours (a likeness is stored in
 * quarter millimetres, which on a fine mesh is a ripple), so what was drawn into the rest normals stays sharp.
 */
export function turnNormals(rest: ArrayLike<number>, shaped: ArrayLike<number>, nor: ArrayLike<number>, tris: ArrayLike<number>, passes = 6): Float32Array {
  const g = turnSteps(rest, shaped, nor, tris, passes); for (;;) { const s = g.next(); if (s.done) return s.value; }
}
/** the same in steps of a few milliseconds */
export function* turnSteps(rest: ArrayLike<number>, shaped: ArrayLike<number>, nor: ArrayLike<number>, tris: ArrayLike<number>, passes = 6): Generator<void, Float32Array> {
  const n = rest.length / 3, id = yield* twins(rest, nor, n); yield; const A = faceNormals(rest, tris, id); yield; const d = faceNormals(shaped, tris, id); yield; const sum = new Float32Array(n * 3), cnt = new Float32Array(n), out = new Float32Array(n * 3);
  // A fold turns right over from one point to the next (a mouth's corner, an eyelid's rim): how far it turned says nothing about the skin beside it,
  // and at full strength it was a dark smudge at each corner of the mouth. Past 25 degrees a turn counts less and less
  for (let j = 0; j < n; j++) { const o = j * 3; for (let i = 0; i < 3; i++) d[o + i] -= A[o + i]; const l = Math.hypot(d[o], d[o + 1], d[o + 2]); if (l > 0.44) { const k = 0.44 * 0.44 / (l * l); d[o] *= k; d[o + 1] *= k; d[o + 2] *= k; } }
  const like = (a: number, b: number): number => { const c = nor[a * 3] * nor[b * 3] + nor[a * 3 + 1] * nor[b * 3 + 1] + nor[a * 3 + 2] * nor[b * 3 + 2]; return c > 0.6 ? (c - 0.6) * 2.5 : 0; };
  for (let p = 0; p < passes; p++) {
    yield; sum.fill(0); cnt.fill(0);
    for (let k = 0; k < tris.length; k += 3) for (let q = 0; q < 3; q++) { const a = id[tris[k + q]], b = id[tris[k + (q + 1) % 3]], u = like(a, b); sum[a * 3] += d[b * 3] * u; sum[a * 3 + 1] += d[b * 3 + 1] * u; sum[a * 3 + 2] += d[b * 3 + 2] * u; cnt[a] += u; sum[b * 3] += d[a * 3] * u; sum[b * 3 + 1] += d[a * 3 + 1] * u; sum[b * 3 + 2] += d[a * 3 + 2] * u; cnt[b] += u; }
    for (let j = 0; j < n; j++) if (cnt[j]) for (let i = 0; i < 3; i++) d[j * 3 + i] = (d[j * 3 + i] + sum[j * 3 + i] / cnt[j]) / 2;
  }
  for (let j = 0; j < n; j++) { const s = id[j] * 3, o = j * 3, x = nor[o] + d[s], y = nor[o + 1] + d[s + 1], z = nor[o + 2] + d[s + 2], l = Math.hypot(x, y, z); if (l > 0.05) { out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l; } else { out[o] = nor[o]; out[o + 1] = nor[o + 1]; out[o + 2] = nor[o + 2]; } }
  return out;
}

/** light this mesh by the shape it wears now. Call again when its lasting shapes change; `restNormals` first for code that builds on the plain body */
export function wearOwnNormals(mesh: Mesh): boolean { const g = wearNormalSteps(mesh); for (;;) { const s = g.next(); if (s.done) return s.value; } }
export function* wearNormalSteps(mesh: Mesh): Generator<void, boolean> {
  const g = mesh.geometry, P = g.getAttribute('position') as THREE.BufferAttribute, N = g.getAttribute('normal') as THREE.BufferAttribute | undefined, dict = mesh.morphTargetDictionary, shapes = g.morphAttributes.position, all = (g.userData.wholeIndex as ArrayLike<number> | undefined) ?? g.index?.array;
  if (!N || !dict || !shapes || !all || (P as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || !(N.array instanceof Float32Array)) return false;
  const rest = (g.userData.restNormal ??= N.array.slice()) as Float32Array, worn = Float32Array.from(P.array as ArrayLike<number>); let any = false;
  for (const [k, i] of Object.entries(dict)) { const w = LASTS.test(k) ? mesh.morphTargetInfluences?.[i] ?? 0 : 0; if (!w || !shapes[i]) continue; if (any) yield; any = true; const a = shapes[i] as THREE.BufferAttribute; if (a.array instanceof Float32Array) for (let q = 0; q < worn.length; q++) worn[q] += a.array[q] * w; else for (let j = 0; j < a.count; j++) { worn[j * 3] += a.getX(j) * w; worn[j * 3 + 1] += a.getY(j) * w; worn[j * 3 + 2] += a.getZ(j) * w; } }
  yield; N.array.set(any ? yield* turnSteps(P.array as ArrayLike<number>, worn, rest, all) : rest); N.needsUpdate = true;
  // cloth that spans the body has nothing drawn into its rest normals to keep: it is lit by the surface it has, exactly
  const plain = g.userData.plainCloth as Uint8Array | undefined;
  if (any && plain) { yield; const n = plain.length, id = yield* twins(P.array as ArrayLike<number>, rest, n), own = faceNormals(worn, all, id); for (let j = 0; j < n; j++) if (plain[j]) { const s = id[j] * 3; if (own[s] || own[s + 1] || own[s + 2]) N.array.set(own.subarray(s, s + 3), j * 3); } }
  return any;
}
/** the plain body's normals back */
export function restNormals(mesh: Mesh): void {
  const g = mesh.geometry, rest = g.userData.restNormal as Float32Array | undefined, N = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (rest && N) { N.array.set(rest); N.needsUpdate = true; }
}
