// Lumina's geometry kit: everything is collected into buckets (one per material) and merged at the end, so a whole district is a handful of draws.
// Every piece carries position, normal, uv and colour, so any bucket merges with any other piece.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];

export class Buckets {
  private map = new Map<string, THREE.BufferGeometry[]>();
  private col = new THREE.Color();
  add(bucket: string, g: THREE.BufferGeometry, hex = 0xffffff): void {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    if (!n.attributes.normal) n.computeVertexNormals();
    const cnt = n.attributes.position.count;
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    if (!n.attributes.color) {
      this.col.setHex(hex);
      const c = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) { c[i * 3] = this.col.r; c[i * 3 + 1] = this.col.g; c[i * 3 + 2] = this.col.b; }
      n.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') n.deleteAttribute(k);
    const l = this.map.get(bucket); if (l) l.push(n); else this.map.set(bucket, [n]);
  }
  /** a box centred at c, size (sx, sy, sz), turned yaw about y (x = across, z = along before the turn) */
  box(bucket: string, c: V3, sx: number, sy: number, sz: number, yaw = 0, hex = 0xffffff): void {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(c[0], c[1], c[2]));
    this.add(bucket, g, hex);
  }
  /** a square beam from a to b (w across, h up) */
  beam(bucket: string, a: V3, b: V3, w: number, h = w, hex = 0xffffff): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length();
    if (L < 1e-3) return;
    const g = new THREE.BoxGeometry(w, h, L);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), d, Math.abs(d.y / L) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    g.applyMatrix4(m);
    this.add(bucket, g, hex);
  }
  /** a quad strip between two polylines of equal length (uv: u 0..1 across, v = distance / vScale) */
  strip(bucket: string, A: V3[], B: V3[], vScale = 10, colors?: number[]): void {
    const n = Math.min(A.length, B.length);
    if (n < 2) return;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    let d = 0;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      if (i) d += Math.hypot(A[i][0] - A[i - 1][0], A[i][2] - A[i - 1][2]);
      pos.push(...A[i], ...B[i]); uv.push(0, d / vScale, 1, d / vScale);
      c.setHex(colors ? colors[i] : 0xffffff); col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    for (let i = 0; i < n - 1; i++) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.add(bucket, g);
  }
  /** merge every bucket into one mesh with its material (buckets with no material are dropped) */
  build(group: THREE.Group, mats: Record<string, THREE.Material>, shadows: Record<string, boolean> = {}): Record<string, THREE.Mesh> {
    const out: Record<string, THREE.Mesh> = {};
    for (const [k, list] of this.map) {
      const mat = mats[k]; if (!mat) { for (const g of list) g.dispose(); continue; }
      // merge in chunks of ~400k vertices so no single buffer grows huge
      let chunk: THREE.BufferGeometry[] = [], verts = 0, part = 0;
      const flush = (): void => {
        if (!chunk.length) return;
        const merged = mergeGeometries(chunk, false); for (const g of chunk) g.dispose(); chunk = []; verts = 0;
        if (!merged) return;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, mat); mesh.name = 'lumina-' + k + (part ? '-' + part : ''); part++;
        mesh.castShadow = shadows[k] ?? false; mesh.receiveShadow = shadows[k] ?? false;
        group.add(mesh); out[mesh.name] = mesh;
      };
      for (const g of list) { chunk.push(g); verts += g.attributes.position.count; if (verts > 400000) flush(); }
      flush();
    }
    this.map.clear();
    return out;
  }
}

/** centripetal Catmull-Rom through the points, resampled every `step` metres (x, z) */
export function catmullXZ(cp: [number, number][], step: number): [number, number][] {
  const P = [[2 * cp[0][0] - cp[1][0], 2 * cp[0][1] - cp[1][1]], ...cp, [2 * cp[cp.length - 1][0] - cp[cp.length - 2][0], 2 * cp[cp.length - 1][1] - cp[cp.length - 2][1]]];
  const dense: [number, number][] = [];
  const dist = (a: number[], b: number[]): number => Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const t0 = 0, t1 = t0 + Math.sqrt(dist(p0, p1)), t2 = t1 + Math.sqrt(dist(p1, p2)), t3 = t2 + Math.sqrt(dist(p2, p3));
    const n = Math.max(2, Math.ceil(dist(p1, p2)));
    for (let k = 0; k < n; k++) {
      const t = t1 + (t2 - t1) * k / n;
      const L = (a: number[], b: number[], ta: number, tb: number): number[] => [(tb - t) / (tb - ta) * a[0] + (t - ta) / (tb - ta) * b[0], (tb - t) / (tb - ta) * a[1] + (t - ta) / (tb - ta) * b[1]];
      const a1 = L(p0, p1, t0, t1), a2 = L(p1, p2, t1, t2), a3 = L(p2, p3, t2, t3);
      const b1 = L(a1, a2, t0, t2), b2 = L(a2, a3, t1, t3);
      const c = L(b1, b2, t1, t2);
      dense.push([c[0], c[1]]);
    }
  }
  dense.push([cp[cp.length - 1][0], cp[cp.length - 1][1]]);
  const s = [0];
  for (let i = 1; i < dense.length; i++) s.push(s[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const out: [number, number][] = [];
  let j = 0;
  for (let d = 0; d <= s[s.length - 1] + 1e-6; d += step) {
    while (j < s.length - 2 && s[j + 1] < d) j++;
    const u = (d - s[j]) / Math.max(1e-6, s[j + 1] - s[j]);
    out.push([dense[j][0] + (dense[j + 1][0] - dense[j][0]) * u, dense[j][1] + (dense[j + 1][1] - dense[j][1]) * u]);
  }
  const last = dense[dense.length - 1];
  if (Math.hypot(out[out.length - 1][0] - last[0], out[out.length - 1][1] - last[1]) > step * 0.3) out.push([last[0], last[1]]);
  return out;
}

export const smooth01 = (t: number): number => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** an LED material: vertex colours, unlit; `night` drives its brightness (HDR above 1 so the bloom picks it up) */
export function ledMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide });
  m.color.setScalar(0.12);
  return m;
}
