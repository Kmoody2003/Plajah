import * as THREE from 'three';
import type { RailNetwork } from '../sim/rail';
import { type RailProfile, profileModeAt } from '../sim/railProfile';
import { at } from './metroTrack';

/** a station hall's inside: half its length along the track, its height over the rails */
export const HALL_HALF = 50, HALL_H = 7.4;
/** a city tunnel's lining: half width (double, single track), height over the rails, and its sloped haunch */
export const tubeHalf = (tracks: number): number => (tracks === 2 ? 6.4 : 3.6);
export const TUBE_H = 6.2, HAUNCH_X = 1.4, HAUNCH_Y = 1.1;
export const hallHalfWidth = (tracks: number, spacing: number): number => (tracks === 2 ? spacing / 2 : 0) + 1.8 + 4.6 + 0.6;

/** a point `lx` to the side, `ly` up and `lz` metres along the track from sample i (axes as a group standing at sample i with +z along the line) */
export function onTrack(P: RailProfile, i: number, lx: number, ly: number, lz: number): { x: number; y: number; z: number; yaw: number } {
  const p = at(P, i + lz / 10), n = Math.hypot(p.nx, p.nz) || 1;
  return { x: p.x - p.nx / n * lx, y: p.y + ly, z: p.z - p.nz / n * lx, yaw: Math.atan2(p.tx, p.tz) };
}

/**
 * Bends what was built straight and level around sample i so it follows the track, sideways and up and down. Platforms and station halls are drawn as
 * straight boxes; on a curve the rails ran up to 8 m out of line with them, through the platform. `root` stands at sample i, turned to the track there.
 */
export function bendToTrack(root: THREE.Object3D, meshes: THREE.Mesh[], P: RailProfile, i: number): void {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const m of meshes) {
    let g = m.geometry;
    const b = (g as THREE.BoxGeometry).parameters;
    if (g.type === 'BoxGeometry' && b.depth > 6) { g.dispose(); g = new THREE.BoxGeometry(b.width, b.height, b.depth, 1, 1, Math.ceil(b.depth / 5)); }
    m4.multiplyMatrices(inv, m.matrixWorld);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m4);
      const q = onTrack(P, i, v.x, v.y, v.z);
      v.set(q.x, q.y, q.z).applyMatrix4(inv); p.setXYZ(k, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
    m.geometry = g; m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.set(1, 1, 1);
    if (m.parent !== root) root.add(m);
    m.updateMatrixWorld(true);
  }
}

/** the wall across a station hall's end, open where the running tunnel comes in (its opening is the tunnel's own section, so no gap is left round it) */
export function hallEndWall(tracks: number, spacing: number): THREE.BufferGeometry {
  const W = hallHalfWidth(tracks, spacing) + 0.6, ow = tubeHalf(tracks), s = new THREE.Shape(), h = new THREE.Path();
  s.moveTo(-W, -1.1); s.lineTo(W, -1.1); s.lineTo(W, HALL_H + 0.1); s.lineTo(-W, HALL_H + 0.1); s.closePath();
  h.moveTo(-ow, -0.31); h.lineTo(-ow, TUBE_H - HAUNCH_Y); h.lineTo(-ow + HAUNCH_X, TUBE_H); h.lineTo(ow - HAUNCH_X, TUBE_H); h.lineTo(ow, TUBE_H - HAUNCH_Y); h.lineTo(ow, -0.31); h.closePath();
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false }); g.translate(0, 0, -0.15);
  // the side walls' tiling: 96 m and the hall's height to one turn of the texture
  const p = g.getAttribute('position'), uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / 96, Math.max(0, p.getY(k)) / HALL_H);
  return g;
}

/** is this point inside a railway tunnel or an underground station? (the street over one is not) */
export function railShelter(net: RailNetwork): (x: number, y: number, z: number) => boolean {
  const CELL = 32, cells = new Map<number, number[]>(), S: number[] = [];                // x0 y0 z0 x1 y1 z1 half height
  const key = (i: number, j: number): number => i * 65536 + j;
  for (const l of net.lines) {
    const P = l.profile, halls = l.city ? l.stops.filter((s) => s.kind !== 'terminus' && profileModeAt(P, s.s) === 'tunnel').map((s) => Math.round(s.s / 10)) : [];
    for (let k = 0; k + 1 < P.pts.length; k++) {
      if (P.mode[k] !== 'tunnel' || P.mode[k + 1] !== 'tunnel') continue;
      const hall = halls.some((h) => k >= h - 5 && k < h + 5), id = S.length, a = P.pts[k], b = P.pts[k + 1];
      const half = hall ? hallHalfWidth(l.tracks, l.trackSpacing) : tubeHalf(l.tracks);
      S.push(a[0], P.y[k], a[1], b[0], P.y[k + 1], b[1], half, hall ? HALL_H : TUBE_H);
      for (let i = Math.floor((Math.min(a[0], b[0]) - half) / CELL); i <= Math.floor((Math.max(a[0], b[0]) + half) / CELL); i++)
        for (let j = Math.floor((Math.min(a[1], b[1]) - half) / CELL); j <= Math.floor((Math.max(a[1], b[1]) + half) / CELL); j++) { const c = cells.get(key(i, j)); if (c) c.push(id); else cells.set(key(i, j), [id]); }
    }
  }
  return (x, y, z) => {
    const c = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!c) return false;
    for (const q of c) {
      const dx = S[q + 3] - S[q], dz = S[q + 5] - S[q + 2], t = Math.max(0, Math.min(1, ((x - S[q]) * dx + (z - S[q + 2]) * dz) / (dx * dx + dz * dz || 1)));
      const up = y - (S[q + 1] + (S[q + 4] - S[q + 1]) * t);
      if (up > -1.2 && up < S[q + 7] + 0.3 && Math.hypot(x - S[q] - dx * t, z - S[q + 2] - dz * t) < S[q + 6]) return true;
    }
    return false;
  };
}
