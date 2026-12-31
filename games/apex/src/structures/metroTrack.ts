import * as THREE from 'three';
import type { Crossing, RailLine } from '../sim/rail';
import type { RailProfile } from '../sim/railProfile';

/**
 * City metro track (the subway, the elevated line and the street-level stretches between them); country and freight lines keep the timber ties and ballast
 * of railScenes.ts. Real metro practice:
 * - slab: in a tunnel, no ballast and no ties. The rails are clipped to two concrete plinths cast on the tunnel floor, a drain running between them.
 * - deck: on the elevated, an open steel deck. Timber bridge ties sit across steel stringers, one under each rail, and the street shows between them.
 * - ballast: at street level, ballast with concrete ties.
 * All three carry a covered third rail on the side of the track away from the platforms (between the tracks), broken where a road crosses.
 * Positions along the line are in profile samples (10 m each), whole or part.
 */
export type MetroBed = 'slab' | 'deck' | 'ballast';
export interface MetroRun { kind: MetroBed; from: number; to: number }
export interface MetroTrackPlan { line: RailLine; lats: number[]; runs: MetroRun[]; /** contact rail: its offset from the line's centre, and which way its track lies */ third: { from: number; to: number; lat: number; toTrack: 1 | -1 }[] }

/** the contact rail's centre from its track's centre: outside the ties' rail seats and clear of the car's trucks (1.17 m) */
export const THIRD_RAIL_OFF = 1.4;
/** how far the third rail stops short of a crossing road's edge */
export const THIRD_RAIL_GAP = 3;

export function planMetroTrack(line: RailLine, crossings: Crossing[], carried: { line: number; from: number; to: number }[] = []): MetroTrackPlan {
  const P = line.profile, n = P.pts.length, lats = line.tracks === 2 ? [-line.trackSpacing / 2, line.trackSpacing / 2] : [0];
  const runs: MetroRun[] = [];
  for (let k = 0; k + 1 < n; k++) {
    // the step into a portal is slab too, so the track runs unbroken through the mouth; a span another builder carries keeps ballast on that builder's deck
    const kind: MetroBed = P.mode[k] === 'tunnel' || P.mode[k + 1] === 'tunnel' ? 'slab'
      : P.mode[k] === 'bridge' && P.mode[k + 1] === 'bridge' && !carried.some((c) => c.line === line.index && k + 1 > c.from && k < c.to) ? 'deck' : 'ballast';
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.to = k + 1; else runs.push({ kind, from: k, to: k + 1 });
  }
  // the breaks at level crossings, in samples
  const gaps = crossings.filter((c) => c.level && c.line === line.index).map((c) => {
    const i = Math.max(0, Math.min(n - 1, Math.round(c.s / 10))), f = frame(P, i), sin = Math.max(0.35, Math.abs(c.rx * f.tz - c.rz * f.tx)), cos = Math.sqrt(Math.max(0, 1 - sin * sin));
    // the road's half width along the track, and the skew's extra reach out at the contact rail
    const r = (c.half + 1.2 * cos * (line.trackSpacing / 2 + THIRD_RAIL_OFF)) / sin + THIRD_RAIL_GAP;
    return [(c.s - r) / 10, (c.s + r) / 10] as [number, number];
  }).sort((a, b) => a[0] - b[0]);
  const third: MetroTrackPlan['third'] = [];
  for (const L of lats) {
    const toTrack = (L < 0 ? -1 : 1) as 1 | -1, lat = L - toTrack * THIRD_RAIL_OFF;
    let at = 0;
    for (const [a, b] of [...gaps, [n - 1, n - 1] as [number, number]]) { if (Math.min(a, n - 1) - at > 0.3) third.push({ from: at, to: Math.min(a, n - 1), lat, toTrack }); at = Math.max(at, b); }
  }
  return { line, lats, runs, third };
}

function frame(P: RailProfile, i: number): { tx: number; tz: number; nx: number; nz: number } {
  const a = P.pts[Math.max(0, i - 1)], b = P.pts[Math.min(P.pts.length - 1, i + 1)];
  let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  return { tx: dx, tz: dz, nx: -dz, nz: dx };
}
/** the line at a part sample: point, height, direction and normal, blended as the strips between two samples are */
export function at(P: RailProfile, s: number): { x: number; y: number; z: number; nx: number; nz: number; tx: number; tz: number } {
  const i = Math.max(0, Math.min(P.pts.length - 2, Math.floor(s))), t = s - i, a = frame(P, i), b = frame(P, i + 1), m = (p: number, q: number): number => p + (q - p) * t;
  return { x: m(P.pts[i][0], P.pts[i + 1][0]), y: m(P.y[i], P.y[i + 1]), z: m(P.pts[i][1], P.pts[i + 1][1]), nx: m(a.nx, b.nx), nz: m(a.nz, b.nz), tx: m(a.tx, b.tx), tz: m(a.tz, b.tz) };
}

class Extrude {
  pos: number[] = []; uv: number[] = []; idx: number[] = [];
  /** a cross-section [across, up] swept along the line, each of its edges a face of its own */
  add(P: RailProfile, from: number, to: number, lat: number, section: [number, number][], uvLen = 4): void {
    const S = [from]; for (let i = Math.floor(from) + 1; i < to; i++) S.push(i); S.push(to);
    const Q = S.map((s) => at(P, s));
    for (let e = 0; e + 1 < section.length; e++) {
      const base = this.pos.length / 3;
      Q.forEach((q, k) => { for (const [u, [l, y]] of [section[e], section[e + 1]].entries()) { this.pos.push(q.x + q.nx * (lat + l), q.y + y, q.z + q.nz * (lat + l)); this.uv.push(u, S[k] * 10 / uvLen); } });
      for (let k = 0; k + 1 < Q.length; k++) { const b = base + k * 2; this.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
  }
  mesh(name: string, mat: THREE.Material, cast = false): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.castShadow = cast; return m;
  }
}

/** the small parts (ties, rail clips, third-rail brackets) come in pieces of about 300 m; the caller hides those far from the camera */
export interface MetroTrack { group: THREE.Group; near: { m: THREE.InstancedMesh; cx: number; cz: number }[] }

interface Own { line: number; from: number; to: number }
/** [from, to] less the ranges in `off` */
export function spare(from: number, to: number, off: number[][]): [number, number][] {
  let runs: [number, number][] = [[from, to]];
  for (const [a, b] of off) runs = runs.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]])).filter(([p, q]) => q - p > 1e-6);
  return runs;
}

export function buildMetroTrack(plans: MetroTrackPlan[], mats: { rail: THREE.Material; concrete: THREE.Material; ballast: THREE.Material }, /** where someone else lays the track: whole (the station halls) or its floor (the lined tunnels) */ own: { halls: Own[]; floors: Own[] } = { halls: [], floors: [] }): MetroTrack {
  const group = new THREE.Group(); group.name = 'metro-track';
  const near: MetroTrack['near'] = [];
  const std = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  const girder = std(0x3b444b, 0.55, 0.6), cover = std(0xa9a287, 0.8), drain = std(0x1d1e1f, 0.6), plate = std(0x565c60, 0.7, 0.5);
  const railMat = mats.rail.clone(); railMat.side = THREE.DoubleSide;
  // tunnel concrete: the floor black with brake dust, the plinths paler where the clips are kept clean
  const tint = (c: number): THREE.Material => { const m = mats.concrete.clone() as THREE.MeshStandardMaterial; m.color.setHex(c); return m; };
  const E = { rail: new Extrude(), floor: new Extrude(), slab: new Extrude(), bed: new Extrude(), girder: new Extrude(), cover: new Extrude(), drain: new Extrude(), walk: new Extrude() };
  const parts = {
    deckTie: { geo: new THREE.BoxGeometry(3.0, 0.2, 0.24), mat: new THREE.MeshStandardMaterial({ color: 0x453a30, roughness: 0.95 }), y: -0.23 },
    concTie: { geo: new THREE.BoxGeometry(2.6, 0.2, 0.28), mat: new THREE.MeshStandardMaterial({ color: 0x9b978e, roughness: 0.9 }), y: -0.23 },
    clip: { geo: new THREE.BoxGeometry(0.4, 0.05, 0.2), mat: new THREE.MeshStandardMaterial({ color: 0x4a3f38, roughness: 0.7, metalness: 0.5 }), y: -0.115 },
    bracket: { geo: new THREE.BoxGeometry(0.07, 0.52, 0.1), mat: new THREE.MeshStandardMaterial({ color: 0x8d8674, roughness: 0.8 }), y: -0.02 },
  };
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const row = (P: RailProfile, from: number, to: number, lat: number, every: number, part: { geo: THREE.BufferGeometry; mat: THREE.Material; y: number }): void => {
    const count = Math.floor((to - from) * 10 / every); if (count < 1) return;
    const pieces = Math.ceil(count * every / 300);
    for (let c = 0; c < pieces; c++) {
      const a = Math.floor(count * c / pieces), b = Math.floor(count * (c + 1) / pieces), im = new THREE.InstancedMesh(part.geo, part.mat, b - a);
      let cx = 0, cz = 0;
      for (let k = a; k < b; k++) {
        const p = at(P, from + (k + 0.5) * every / 10); v.set(p.x + p.nx * lat, p.y + part.y, p.z + p.nz * lat); cx += v.x; cz += v.z;
        im.setMatrixAt(k - a, new THREE.Matrix4().compose(v, q.setFromAxisAngle(up, Math.atan2(p.tx, p.tz)), one));
      }
      im.receiveShadow = true; im.userData.maxDist = 420; im.computeBoundingSphere(); group.add(im); near.push({ m: im, cx: cx / (b - a), cz: cz / (b - a) });
    }
  };
  for (const plan of plans) {
    const P = plan.line.profile, dbl = plan.lats.length === 2, n = P.pts.length, off = (o: Own[]): number[][] => o.filter((q) => q.line === plan.line.index).map((q) => [q.from, q.to]), hall = off(own.halls), floored = [...hall, ...off(own.floors)];
    for (const L of plan.lats) for (const s of [-0.7175, 0.7175]) for (const [a, b] of spare(0, n - 1, hall)) E.rail.add(P, a, b, L + s, [[-0.06, -0.09], [-0.037, -0.02], [-0.037, 0.03], [0.037, 0.03], [0.037, -0.02], [0.06, -0.09]], 6);
    for (const { kind, from, to } of plan.runs) {
      if (kind === 'slab') {
        const ow = dbl ? 6.4 : 3.6;
        for (const [a, b] of spare(from, to, floored)) E.floor.add(P, a, b, 0, [[-ow, -0.3], [ow, -0.3]], 6);
        for (const L of plan.lats) {
          for (const [a, b] of spare(from, to, hall)) E.drain.add(P, a, b, L, [[-0.2, -0.28], [0.2, -0.28]]);
          for (const s of [-0.7175, 0.7175]) { for (const [a, b] of spare(from, to, floored)) E.slab.add(P, a, b, L + s, [[-0.36, -0.31], [-0.32, -0.14], [0.32, -0.14], [0.36, -0.31]]); for (const [a, b] of spare(from, to, hall)) row(P, a, b, L + s, 0.7, parts.clip); }
        }
      } else if (kind === 'deck') {
        for (const L of plan.lats) {
          // an I-girder under each rail, its foot on the cross-beams of the elevated structure (railStructures.ts)
          for (const s of [-0.7175, 0.7175]) { E.girder.add(P, from, to, L + s, [[-0.17, -0.335], [0.17, -0.335]]); E.girder.add(P, from, to, L + s, [[0, -0.335], [0, -1.24]]); E.girder.add(P, from, to, L + s, [[-0.17, -1.24], [0.17, -1.24]]); }
          row(P, from, to, L, 0.6, parts.deckTie);
          // the walkway outside each track, on the edge girder
          const sd = L < 0 ? -1 : 1, in0 = Math.abs(L) + 1.6, out = in0 + 0.95;
          for (const d of dbl ? [sd] : [-1, 1]) E.walk.add(P, from, to, 0, [[d * in0, -0.24], [d * in0, -0.16], [d * out, -0.16], [d * out, -0.24]]);
        }
      } else for (const L of plan.lats) { E.bed.add(P, from, to, L, [[-2.45, -0.62], [-1.5, -0.17], [1.5, -0.17], [2.45, -0.62]], 6); row(P, from, to, L, 0.65, parts.concTie); }
    }
    for (const t of plan.third.flatMap((q) => spare(q.from, q.to, hall).map(([from, to]) => ({ ...q, from, to })))) {
      const d = t.toTrack;
      E.rail.add(P, t.from, t.to, t.lat, [[-0.04, -0.02], [-0.04, 0.12], [0.04, 0.12], [0.04, -0.02]], 6);
      // the cover board over it, open towards the train's shoe
      E.cover.add(P, t.from, t.to, t.lat, [[d * 0.13, 0.22], [d * 0.13, 0.26], [-d * 0.13, 0.26], [-d * 0.13, 0.02]]);
      row(P, t.from, t.to, t.lat - d * 0.1, 3, parts.bracket);
    }
  }
  for (const m of [E.rail.mesh('metro-rails', railMat), E.floor.mesh('metro-floor', tint(0x4e4b47)), E.slab.mesh('metro-slab', tint(0xa39e94)), E.bed.mesh('metro-ballast', mats.ballast), E.girder.mesh('metro-stringers', girder, true), E.cover.mesh('metro-third-rail', cover), E.drain.mesh('metro-drain', drain), E.walk.mesh('metro-walkway', plate, true)]) if (m) group.add(m);
  return { group, near };
}
