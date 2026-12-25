import * as THREE from 'three';
import { asGroundPaint, layOnGround } from '../../../playkit/render/groundPaint';
import { sampleAt } from './sim/geom';
import type { RoadGraph } from './sim/network';
import type { Lamp, SignalSystem } from './sim/signals';

/**
 * What a driver sees at a junction, from the sim's junction control (src/sim/signals.ts), so what is drawn is exactly what the traffic obeys:
 *  - a white stop line across the approach lanes, and a continental crosswalk in front of it where people cross (signals and all-way stops on city and town
 *    streets, one per approach, never over other paint);
 *  - signals: a far-side galvanised mast arm over the approach with one three-lamp head per lane, and a second head on the pole, lit from the live phase;
 *  - stop signs on the near right corner, with an ALL WAY plaque at all-way stops.
 * Everything is instanced: about a dozen draws for the whole map. `update` recolours the lamps only when a phase changes.
 */
export interface IntersectionLayer { group: THREE.Group; update: (cam?: THREE.Vector3) => void; near: (x: number, z: number, r: number) => boolean }

const LIT: Record<Lamp, number> = { R: 0xff2a14, Y: 0xffb300, G: 0x1dff6a };
const DARK = [0x2b0b08, 0x2b2108, 0x082b14];

function stopTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const oct = (r: number): void => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(128 + r * Math.cos(a), 128 + r * Math.sin(a)); } g.closePath(); };
  g.fillStyle = '#ffffff'; oct(127); g.fill();
  g.fillStyle = '#c4161c'; oct(116); g.fill();
  g.fillStyle = '#ffffff'; g.font = 'bold 82px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 128, 132);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function plaqueTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c4161c'; g.fillRect(0, 0, 256, 96); g.fillStyle = '#ffffff'; g.fillRect(6, 6, 244, 84); g.fillStyle = '#c4161c'; g.fillRect(12, 12, 232, 72);
  g.fillStyle = '#ffffff'; g.font = 'bold 50px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ALL WAY', 128, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** keepOut: where no pole or post may stand besides the sim's own carriageways (the painted streets, the race circuit inside its barriers).
 *  paintOk: where a crosswalk may be painted (a city or town street with footways, not a race course); without it every crosswalk the sim marks is drawn */
export function buildIntersections(sig: SignalSystem, g: RoadGraph, ground: (x: number, z: number) => number, keepOut?: (x: number, z: number) => boolean, paintOk?: (x: number, z: number) => boolean): IntersectionLayer {
  const group = new THREE.Group(); group.name = 'intersections';
  const m4 = new THREE.Matrix4(), frame = new THREE.Matrix4(), local = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3();
  const lists: Record<string, THREE.Matrix4[]> = { line: [], zebra: [], pole: [], arm: [], head: [], lamp: [], post: [], sign: [], plaque: [] };
  const lampRef: { j: number; a: number; k: number }[] = [];
  const poles: number[] = [];
  /** a world matrix at (x, z) on the ground, facing back toward a driver heading (dx, dz), with local +x to that driver's right */
  const at = (x: number, z: number, dx: number, dz: number, y?: number): THREE.Matrix4 => {
    q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
    return frame.compose(v.set(x, y ?? ground(x, z), z), q, one).clone();
  };
  const put = (list: THREE.Matrix4[], F: THREE.Matrix4, lx: number, ly: number, lz: number, sx = 1, sy = 1, sz = 1): void => {
    local.compose(v.set(lx, ly, lz), new THREE.Quaternion(), sc.set(sx, sy, sz));
    m4.multiplyMatrices(F, local);
    list.push(m4.clone());
  };
  // a pole or post stands only off the road: clear of every carriageway the sim knows (with a margin) and of keepOut
  const clear = (x: number, z: number): boolean => { const n = g.nearestEdge(x, z, 16); if (n && n.d < n.edge.half + 0.7) return false; return !keepOut?.(x, z); };
  /** slide a pole out from offset ox (to the driver's right of F's origin along r) until it is clear; null when nothing within 4 m is */
  const clearOffset = (x0: number, z0: number, rx: number, rz: number, ox: number): number | null => { for (let k = 0; k <= 8; k++) { const o = ox + k * 0.5; if (clear(x0 + rx * o, z0 + rz * o)) return o; } return null; };
  /** paint on the road at F's local (lx, lz), sx across by sz along, in pieces of 1.5 m at most, each tilted to the road under it: one level plate
   *  over a crowned or sloping junction showed daylight under one end and sank at the other */
  const lay = (list: THREE.Matrix4[], F: THREE.Matrix4, lx: number, lz: number, sx: number, sz: number): void => {
    const e = F.elements, yaw = Math.atan2(e[8], e[10]), nx = Math.ceil(sx / 1.5 - 1e-6), nz = Math.ceil(sz / 1.5 - 1e-6), w = sx / nx, l = sz / nz;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const px = lx - sx / 2 + (i + 0.5) * w, pz = lz - sz / 2 + (k + 0.5) * l;
      list.push(layOnGround(ground, e[12] + e[0] * px + e[8] * pz, e[14] + e[2] * px + e[10] * pz, yaw, w, l, 0.035));
    }
  };
  let dropped = 0;
  // Crosswalks: only one per approach where the sim marks one (src/sim/signals.ts: signals and all-way stops on streets), only where people walk (paintOk: a
  // city or town street, off the race courses), and never over other paint. Junction nodes a short way apart, a divided avenue's two carriageways or a
  // skewed leg used to stack two or three zebras on one patch of road and lay them across the next junction's stop line: each crosswalk's rectangle is
  // tested against the stop lines of every other junction and the crosswalks already laid (signals first), and an overlapping one is left off.
  const boxes = new Map<number, { cx: number; cz: number; ux: number; uz: number; ha: number; hb: number; j: number; zebra: boolean }[]>();
  const BC = 24, bkey = (x: number, z: number): number => Math.floor(x / BC) * 100003 + Math.floor(z / BC);
  type Box = { cx: number; cz: number; ux: number; uz: number; ha: number; hb: number; j: number; zebra: boolean };
  const addBox = (b: Box): void => { const k = bkey(b.cx, b.cz); (boxes.get(k) ?? (boxes.set(k, []), boxes.get(k)!)).push(b); };
  /** two oriented rectangles (centre, unit axis u along, half lengths ha along u and hb across) overlap, by separating axes */
  const overlap = (p: Box, q: Box, m: number): boolean => {
    const ax = [[p.ux, p.uz], [-p.uz, p.ux], [q.ux, q.uz], [-q.uz, q.ux]];
    const dx = q.cx - p.cx, dz = q.cz - p.cz;
    for (const [x, z] of ax) {
      const rp = Math.abs(p.ux * x + p.uz * z) * p.ha + Math.abs(-p.uz * x + p.ux * z) * p.hb;
      const rq = Math.abs(q.ux * x + q.uz * z) * q.ha + Math.abs(-q.uz * x + q.ux * z) * q.hb;
      if (Math.abs(dx * x + dz * z) > rp + rq + m) return false;
    }
    return true;
  };
  const clash = (b: Box): boolean => {
    const cx = Math.floor(b.cx / BC), cz = Math.floor(b.cz / BC);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const o of boxes.get((cx + i) * 100003 + cz + k) ?? []) {
      if (!o.zebra && o.j === b.j) continue;                                   // its own junction's stop lines sit behind it by design
      if (overlap(o, b, 0.3)) return true;
    }
    return false;
  };
  const zebraStats = { wanted: 0, laid: 0, notWalked: 0, overlap: 0, link: 0 };
  // Nothing is painted inside a junction box. A box is where roads cross: a point is inside one when it lies on the carriageway of a road that crosses the
  // approach (any edge but the approach's own road, not running alongside it). A stop line pulled forward by a short edge, or one on the short link between
  // two clustered junction nodes (a divided avenue's median), used to float in the middle of the crossing; those are left off, and so is anything on them.
  const nodeJ = new Map<number, number>();
  for (const j of sig.junctions) if (j.control !== 'none') for (const nd of j.nodes) nodeJ.set(nd, j.id);
  const inBox = (x: number, z: number, e: { id: number; twin: number }, dx: number, dz: number): boolean => {
    for (const o of g.edgesNear(x, z, 14)) {
      if (o.id === e.id || o.id === e.twin) continue;
      for (let k = 0; k + 1 < o.pts.length; k++) {
        const A = o.pts[k], B = o.pts[k + 1], ex = B[0] - A[0], ez = B[1] - A[1], L2 = ex * ex + ez * ez;
        if (L2 < 1e-6) continue;
        const L = Math.sqrt(L2);
        if (Math.abs((ex * dx + ez * dz) / L) > 0.8) continue;                    // alongside: the approach's own road or its other carriageway
        const t = Math.max(0, Math.min(1, ((x - A[0]) * ex + (z - A[1]) * ez) / L2));
        if (Math.hypot(x - A[0] - ex * t, z - A[1] - ez * t) < o.half - 0.2) return true;
      }
    }
    return false;
  };
  const lineOk = new Set<string>();
  const boxStats = { lines: 0, linesInBox: 0, linesOnLink: 0, zebraInBox: 0 };
  sig.junctions.forEach((j) => {
    if (j.control === 'none') return;
    j.approaches.forEach((a, ai) => {
      if (!(a.stopSign || j.control === 'signal')) return;
      if (a.cls === 'dirt') return; // unpaved farm/dirt tracks carry no painted white stop line
      boxStats.lines++;
      const e = g.edges[a.edge], sm = sampleAt(e.pts, e.cum, a.stopS), one = e.twin < 0;
      const from = nodeJ.get(e.a);
      if (from !== undefined && from !== j.id && e.len < 32) { boxStats.linesOnLink++; return; }
      const lo = one ? -a.half : 0, hi = a.half;
      for (const o of [lo + 0.3, (lo + hi) / 2, hi - 0.3]) {
        if (inBox(sm.x - sm.dz * o - sm.dx * 0.25, sm.z + sm.dx * o - sm.dz * 0.25, e, sm.dx, sm.dz)) { boxStats.linesInBox++; return; }
      }
      lineOk.add(j.id + ':' + ai);
    });
  });
  // the stop lines first (every junction's), so a crosswalk is tested against all of them
  sig.junctions.forEach((j) => {
    if (j.control === 'none') return;
    for (const [ai, a] of j.approaches.entries()) {
      if (!lineOk.has(j.id + ':' + ai)) continue;
      const e = g.edges[a.edge], sm = sampleAt(e.pts, e.cum, a.stopS), one = e.twin < 0;
      const lo = one ? -a.half : 0, hi = a.half, mid = (lo + hi) / 2;
      addBox({ cx: sm.x - sm.dz * mid - sm.dx * 0.25, cz: sm.z + sm.dx * mid - sm.dz * 0.25, ux: sm.dx, uz: sm.dz, ha: 0.25, hb: (hi - lo) / 2, j: j.id, zebra: false });
    }
  });
  // signals before all-way stops: the busier junction keeps its crosswalks where two compete
  const order = sig.junctions.filter((j) => j.control !== 'none').sort((p, q) => (p.control === 'signal' ? 0 : 1) - (q.control === 'signal' ? 0 : 1));
  const zebraOk = new Set<string>();
  // a short link from another controlled junction (the cross street through a divided avenue's median, two signals a few metres apart) gets no crosswalk:
  // people cross at the outer legs, not in the middle of the box
  for (const j of order) j.approaches.forEach((a, ai) => {
    if (!a.crosswalk) return;
    zebraStats.wanted++;
    const e = g.edges[a.edge], sm = sampleAt(e.pts, e.cum, a.stopS);
    const from = nodeJ.get(e.a);
    if (from !== undefined && from !== j.id && e.len < 32) { zebraStats.link++; return; }
    const cx = sm.x + sm.dx * 2.4, cz = sm.z + sm.dz * 2.4, rx = -sm.dz, rz = sm.dx;
    if (paintOk && !(paintOk(cx, cz) && paintOk(cx + rx * a.half, cz + rz * a.half) && paintOk(cx - rx * a.half, cz - rz * a.half))) { zebraStats.notWalked++; return; }
    // the whole rectangle clear of any crossing carriageway (its four corners and centre)
    for (const [ox, oa] of [[0, 0], [a.half - 0.3, 1.4], [a.half - 0.3, -1.4], [-a.half + 0.3, 1.4], [-a.half + 0.3, -1.4]]) {
      if (inBox(cx + rx * ox + sm.dx * oa, cz + rz * ox + sm.dz * oa, e, sm.dx, sm.dz)) { boxStats.zebraInBox++; return; }
    }
    const b: Box = { cx, cz, ux: sm.dx, uz: sm.dz, ha: 1.5, hb: a.half, j: j.id, zebra: true };
    if (clash(b)) { zebraStats.overlap++; return; }
    addBox(b); zebraOk.add(j.id + ':' + ai); zebraStats.laid++;
  });
  sig.junctions.forEach((j) => {
    if (j.control === 'none') return;
    j.approaches.forEach((a, ai) => {
      const e = g.edges[a.edge];
      const sm = sampleAt(e.pts, e.cum, a.stopS);
      const dx = sm.dx, dz = sm.dz, rx = -dz, rz = dx;                   // driver's heading and right
      const F = at(sm.x, sm.z, dx, dz);
      const half = a.half;
      // stop line, 45 cm, just behind the line: the approach's own lanes (centre line to curb), or the whole carriageway of a one-way road
      if (lineOk.has(j.id + ':' + ai)) {
        if (e.twin < 0) lay(lists.line, F, 0, 0.25, Math.max(1, 2 * half - 0.8), 0.45);
        else lay(lists.line, F, half / 2, 0.25, Math.max(1, half - 0.4), 0.45);
      }
      // continental crosswalk in front of the line: 50 cm bars along the road, 3 m long, every 1.1 m across the whole width, centred on the road
      if (zebraOk.has(j.id + ':' + ai)) {
        const bars = Math.max(1, Math.floor((2 * half - 0.6) / 1.1) + 1), x0 = -((bars - 1) * 1.1) / 2;
        for (let k = 0; k < bars; k++) lay(lists.zebra, F, x0 + k * 1.1, -2.4, 0.5, 3.0);
      }
      if (j.control === 'signal') {
        // far side: the pole beyond the junction on the right of the departing lanes, the mast arm reaching back over the approach
        // just past the far curb of the whole junction box: the furthest of its nodes along the approach, plus the widest crossing road's half width
        let crossHalf = 0;
        for (const b of j.approaches) if (b !== a && Math.abs(a.dx * b.dx + a.dz * b.dz) < 0.75) crossHalf = Math.max(crossHalf, b.half);
        if (!crossHalf) crossHalf = Math.max(3, a.setback - (a.crosswalk ? 4.6 : 1.4));
        let reachC = 0; for (const n of j.nodes) reachC = Math.max(reachC, (g.nodes[n].x - sm.x) * dx + (g.nodes[n].z - sm.z) * dz);
        const far = Math.max(reachC, a.setback) + crossHalf + 2.0;
        const px = sm.x + dx * far, pz = sm.z + dz * far;
        const P = at(px, pz, dx, dz);
        const oxc = clearOffset(px, pz, rx, rz, half + 1.7);
        if (oxc === null) { dropped++; return; }                            // nowhere off the road for it: the junction still works, no mast is drawn
        const ox = oxc;
        put(lists.pole, P, ox, 3.6, 0, 1, 1, 1);
        const lanes = Math.max(1, a.lanes), reach = Math.max(3.5, ox - 1.2);
        put(lists.arm, P, ox - reach / 2, 6.55, 0, reach, 1, 1);
        const heads: number[] = [];
        for (let k = 0; k < lanes; k++) heads.push(Math.min(ox - 1.0, 1.7 + 3.3 * k));
        heads.push(ox);                                                   // the pole head
        heads.forEach((hx, hi) => {
          const hy = hi < lanes ? 5.85 : 3.3;
          put(lists.head, P, hx, hy, hi < lanes ? 0 : 0.35, 1, 1, 1);
          for (let k = 0; k < 3; k++) { put(lists.lamp, P, hx, hy + 0.33 - k * 0.33, (hi < lanes ? 0 : 0.35) + 0.152, 1, 1, 1); lampRef.push({ j: j.id, a: ai, k }); }
        });
        poles.push(px + rx * ox, pz + rz * ox);
      } else if (a.stopSign) {
        // near right corner, a metre before the line
        const oxc = clearOffset(sm.x - dx * 1.0, sm.z - dz * 1.0, rx, rz, half + 1.1);
        if (oxc === null) { dropped++; return; }
        const ox = oxc;
        put(lists.post, F, ox, 1.25, 1.0, 1, 1, 1);
        put(lists.sign, F, ox, 2.2, 1.05, 1, 1, 1);
        if (j.control === 'allStop') put(lists.plaque, F, ox, 1.72, 1.05, 1, 1, 1);
        poles.push(sm.x + rx * ox, sm.z + rz * ox);
      }
    });
  });

  const paint = (color: number, factor: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor });
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.45, metalness: 0.75 });
  // flat-topped octagon: rotating the disc turns its UVs with it, which tilted STOP 22.5 degrees, so the UVs are laid again from the turned outline
  const octo = new THREE.CircleGeometry(0.38, 8).rotateZ(Math.PI / 8);
  { const p = octo.attributes.position, uv = octo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.76 + 0.5, p.getY(i) / 0.76 + 0.5); uv.needsUpdate = true; }
  const sets: [string, THREE.BufferGeometry, THREE.Material, boolean][] = [
    ['line', flat, paint(0xeeeeea, -4), false],
    ['zebra', flat, paint(0xeeeeea, -4), false],
    ['pole', new THREE.CylinderGeometry(0.13, 0.17, 7.2, 6), steel, false],
    ['arm', new THREE.CylinderGeometry(0.09, 0.11, 1, 6).rotateZ(Math.PI / 2), steel, false],
    // housing and black back plate in one box (a visor-less head), front face at local z +0.14
    ['head', new THREE.BoxGeometry(0.42, 1.08, 0.28), new THREE.MeshStandardMaterial({ color: 0x1c1d18, roughness: 0.7 }), false],
    ['lamp', new THREE.CircleGeometry(0.125, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), false],
    ['post', new THREE.BoxGeometry(0.06, 2.5, 0.06), steel, false],
    ['sign', octo, new THREE.MeshStandardMaterial({ map: stopTexture(), roughness: 0.5, side: THREE.DoubleSide }), false],
    ['plaque', new THREE.PlaneGeometry(0.46, 0.17), new THREE.MeshStandardMaterial({ map: plaqueTexture(), roughness: 0.5, side: THREE.DoubleSide }), false],
  ];
  let lamps: THREE.InstancedMesh | null = null;
  const staticCells: { m: THREE.InstancedMesh; cx: number; cz: number; r: number; reach: number }[] = [];
  const signalPos: number[] = [];
  for (let i = 0; i < sig.junctions.length; i++) {
    const j = sig.junctions[i];
    if (j.control === 'signal') signalPos.push(j.x, j.z);
  }
  const CELL = 1800;
  for (const [name, geo, mat, shadow] of sets) {
    const list = lists[name]; if (!list.length) continue;
    if (name === 'lamp') {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = false; im.receiveShadow = false; im.name = 'junction-lamp';
      im.computeBoundingSphere();
      group.add(im);
      lamps = im;
      continue;
    }
    // Split region-wide intersection hardware into 1800 m cells so distant town/downtown junctions are culled cleanly without multiplying draw calls!
    const isMicro = name === 'line' || name === 'zebra' || name === 'post' || name === 'sign' || name === 'plaque';
    const buckets = new Map<string, THREE.Matrix4[]>();
    for (let i = 0; i < list.length; i++) {
      const e = list[i].elements;
      const key = `${Math.floor(e[12] / CELL)},${Math.floor(e[14] / CELL)}`;
      let b = buckets.get(key);
      if (!b) { b = []; buckets.set(key, b); }
      b.push(list[i]);
    }
    for (const sub of buckets.values()) {
      const im = new THREE.InstancedMesh(geo, mat, sub.length);
      sub.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = shadow; im.receiveShadow = true; im.name = 'junction-' + name;
      if (name === 'line' || name === 'zebra') asGroundPaint(im);
      im.computeBoundingSphere();
      const bs = im.boundingSphere!;
      group.add(im);
      staticCells.push({ m: im, cx: bs.center.x, cz: bs.center.z, r: bs.radius, reach: isMicro ? 140 : 320 });
    }
  }
  // lamp colours: only touched when an approach's lamp changes (4 Hz check — signals change every few seconds!)
  const shown = new Int8Array(lampRef.length).fill(-1), col = new THREE.Color();
  const LAMPS: Lamp[] = ['R', 'Y', 'G'];
  let lastLampMs = -1e9;
  const update = (cam?: THREE.Vector3): void => {
    if (cam) {
      for (let i = 0; i < staticCells.length; i++) {
        const c = staticCells[i];
        const dx = c.cx - cam.x, dz = c.cz - cam.z, reach = c.reach + c.r;
        c.m.visible = dx * dx + dz * dz <= reach * reach;
      }
      if (lamps) {
        let nearSig = false;
        for (let i = 0; i < signalPos.length; i += 2) {
          const dx = signalPos[i] - cam.x, dz = signalPos[i + 1] - cam.z;
          if (dx * dx + dz * dz < 460 * 460) { nearSig = true; break; }
        }
        lamps.visible = nearSig;
      }
    } else {
      for (let i = 0; i < staticCells.length; i++) staticCells[i].m.visible = true;
      if (lamps) lamps.visible = true;
    }
    if (!lamps || !lamps.visible) return;
    const now = performance.now();
    if (now - lastLampMs < 250) return;
    lastLampMs = now;
    let dirty = false;
    for (let i = 0; i < lampRef.length; i++) {
      const r = lampRef[i], j = sig.junctions[r.j], lit = sig.lamp(j, j.approaches[r.a]) === LAMPS[r.k] ? 1 : 0;
      if (shown[i] === lit) continue;
      shown[i] = lit; dirty = true;
      lamps.setColorAt(i, col.setHex(lit ? LIT[LAMPS[r.k]] : DARK[r.k]));
    }
    if (dirty && lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };
  update();
  // poles and posts, for keeping trees and props off them
  const C = 20, grid = new Map<number, number[]>();
  for (let i = 0; i < poles.length; i += 2) { const k = Math.floor(poles[i] / C) * 100003 + Math.floor(poles[i + 1] / C); (grid.get(k) ?? (grid.set(k, []), grid.get(k)!)).push(poles[i], poles[i + 1]); }
  const near = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = grid.get((cx + i) * 100003 + cz + k); if (a) for (let n = 0; n < a.length; n += 2) if ((a[n] - x) ** 2 + (a[n + 1] - z) ** 2 < r * r) return true; }
    return false;
  };
  console.log('intersections', sig.stats(), 'poles dropped (no clear spot)', dropped, Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.length])), 'crosswalks', JSON.stringify(zebraStats), 'junction box', JSON.stringify(boxStats));
  return { group, update, near };
}
