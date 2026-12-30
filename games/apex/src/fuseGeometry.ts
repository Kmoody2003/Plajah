// Many placed pieces into one plain geometry, written straight into its final arrays. The joining used to copy every piece, move the copy, copy it again without its index and copy it
// a third time into the result: a district took 200-400 ms in one go behind the menu. Here each corner is written once, and the work can stop between pieces (`yield`), so a caller can
// spread it over frames. The result is the same, corner for corner (fuseGeometry.test.ts).
import * as THREE from 'three';

const plain = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, size: number): boolean =>
  !!a && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.itemSize === size && !a.normalized && (a as THREE.BufferAttribute).array instanceof Float32Array;

/** a piece in the common form: position, normal and uv as plain floats (anything else is brought into it, which costs a copy) */
function readable(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (plain(g.attributes.position, 3) && plain(g.attributes.normal, 3) && (!g.attributes.uv || plain(g.attributes.uv, 2))) return g;
  const out = g.clone();
  const floats = (name: string, size: number): void => {
    const a = out.getAttribute(name); if (!a || plain(a, size)) return;
    const f = new Float32Array(a.count * size); for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) f[i * size + k] = k < a.itemSize ? a.getComponent(i, k) : 0;
    out.setAttribute(name, new THREE.BufferAttribute(f, size));
  };
  floats('position', 3); floats('uv', 2);
  if (!out.getAttribute('normal')) out.computeVertexNormals(); else floats('normal', 3);
  return out;
}

/** `extra`: other attributes to carry over as they are (every piece has them, in the same form). Null when they do not match. */
export function* fuseSteps(pieces: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[], extra: string[] = []): Generator<void, THREE.BufferGeometry | null> {
  let total = 0; const from: THREE.BufferGeometry[] = [];
  for (const p of pieces) { const g = readable(p.geometry); from.push(g); total += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const more = extra.map((name) => { const a = from[0].getAttribute(name) as THREE.BufferAttribute; return { name, size: a.itemSize, normalized: a.normalized, out: new (a.array.constructor as Float32ArrayConstructor)(total * a.itemSize) }; });
  for (const g of from) for (const m of more) { const a = g.getAttribute(m.name) as THREE.BufferAttribute; if ((a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || a.itemSize !== m.size || a.normalized !== m.normalized || a.array.constructor !== m.out.constructor) return null; }
  const n3 = new THREE.Matrix3(); let at = 0, x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let q = 0; q < from.length; q++) {
    const g = from[q], e = pieces[q].matrix.elements, n = n3.getNormalMatrix(pieces[q].matrix).elements;
    const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv?.array, I = g.index?.array, count = g.index ? g.index.count : g.attributes.position.count;
    for (let c = 0; c < count; c++, at++) {
      const i = I ? I[c] : c, a = i * 3, o = at * 3, x = P[a], y = P[a + 1], z = P[a + 2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      const X = pos[o] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w, Y = pos[o + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w, Z = pos[o + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
      const u = N[a], v = N[a + 1], t = N[a + 2], nx = n[0] * u + n[3] * v + n[6] * t, ny = n[1] * u + n[4] * v + n[7] * t, nz = n[2] * u + n[5] * v + n[8] * t, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      nor[o] = nx * l; nor[o + 1] = ny * l; nor[o + 2] = nz * l;
      if (U) { uv[at * 2] = U[i * 2]; uv[at * 2 + 1] = U[i * 2 + 1]; }
      if ((c & 8191) === 8191) yield;
    }
    for (const m of more) { const A = g.getAttribute(m.name).array; for (let c = 0, o = (at - count) * m.size; c < count; c++) { const i = (I ? I[c] : c) * m.size; for (let k = 0; k < m.size; k++) m.out[o++] = A[i + k]; } }
    yield;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const m of more) out.setAttribute(m.name, new THREE.BufferAttribute(m.out, m.size, m.normalized));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; let r = 0;
  for (let i = 0; i < pos.length; i += 3) { const dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz, d = dx * dx + dy * dy + dz * dz; if (d > r) r = d; if (i % 98304 === 98301) yield; }
  out.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)); out.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r));
  return out;
}

/** all of a job's steps at once */
export function runSteps<T>(job: Generator<void, T>): T { for (;;) { const s = job.next(); if (s.done) return s.value; } }
