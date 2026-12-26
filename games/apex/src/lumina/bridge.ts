// The Lumina Bay Bridge: a curving double-deck suspension bridge across the mouth of Lumina Bay (after Kenne's reference photo of a lit
// double-deck sea bridge: white portal towers, lit hanger curtains in pink, purple and blue, lime light bands along both decks, amber lamps).
//
// Upper deck southbound, lower deck northbound (three one-way lanes each). On the suspended spans and approaches the decks are
// stacked 9 m apart inside a lit truss; at each end they move apart sideways (splay) and then the upper deck runs down to the landing bench, so both
// decks reach the land side by side at 30 m, where Bayfront Drive / Corniche Lumen (22 m wide) carry on.
import * as THREE from 'three';
import { Buckets, catmullXZ, ledMaterial, smooth01, type V3 } from './geo';
import { BRIDGE } from './plan';
import type { RailSeg } from '../scenicRoads';

export interface LuminaBridge {
  group: THREE.Group;
  /** the two deck surfaces (the car drives on them) */
  decks: THREE.Mesh[];
  /** solid parapets for railPenetration (both decks) */
  rails: RailSeg[];
  /** the centre line (for corridors / the minimap) */
  path: { x: number; z: number }[];
  lanes: { upper: V3[]; lower: V3[] };
  /** over either deck's carriageway (the surface lookup: the decks are asphalt, whatever lies below) */
  onDeck(x: number, z: number): boolean;
  update(t: number, night: number): void;
}

const STEP = 4;
/** which side of the centre line (the left normal of someone driving south) the southbound deck lands on: the right (-1), as traffic keeps right on both
 *  shores. On the left, every car would have to cross the oncoming side twice */
const SOUTHBOUND = -1;
const plaques: THREE.MeshBasicMaterial[] = [];

function deckTexture(yellowAt: 0 | 1): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2b2e'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 2600; i++) { const v = 30 + Math.random() * 30; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 256, Math.random() * 512, 2, 2); }
  // solid edge lines: yellow on the driver's left, white on the right (one-way decks)
  for (const e of [0, 1]) { g.fillStyle = e === yellowAt ? 'rgba(232,181,28,0.95)' : 'rgba(236,238,240,0.92)'; g.fillRect(e ? 241 : 10, 0, 5, 512); }
  g.fillStyle = 'rgba(236,238,240,0.92)';
  for (const x of [87, 166]) for (let y = 0; y < 512; y += 128) g.fillRect(x, y, 4, 64);               // two dashed lane lines (three lanes)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function plaqueTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d1a2c'; g.fillRect(0, 0, 1024, 128);
  g.font = 'bold 78px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#9fd8ff'; g.shadowBlur = 18; g.fillStyle = '#e8f6ff'; g.fillText(text, 512, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** the hanger curtain's colour along the bridge: pink at the towers through violet to blue at mid-span (the reference photo) */
function hangerColor(u: number): THREE.Color {
  const pink = new THREE.Color(1.0, 0.35, 0.75), violet = new THREE.Color(0.62, 0.35, 1.0), blue = new THREE.Color(0.25, 0.55, 1.0);
  const k = Math.abs(u * 2 - 1);                // 0 at mid-span, 1 at a tower
  return k > 0.5 ? violet.clone().lerp(pink, (k - 0.5) * 2) : blue.clone().lerp(violet, k * 2);
}

/** the bridge's centre line frames and deck profile (pure: no meshes), shared by the build and the race courses that cross it */
function deckFrames(xz: [number, number][]) {
  const B = BRIDGE, n = xz.length, L = (n - 1) * STEP;
  // frames: tangent (tx, tz) and the left normal (nx, nz)
  const tx: number[] = [], tz: number[] = [], nx: number[] = [], nz: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = xz[Math.max(0, i - 1)], b = xz[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    tx.push(dx / l); tz.push(dz / l); nx.push(dz / l); nz.push(-dx / l);
  }
  // the profile: stacked lower deck 33 m at the splay rising to 37 m at mid-bridge; ramps at the ends
  const W = B.deckW, half = W / 2, END = B.ramp + B.splay;
  const yStack = (s: number): number => 33 + 4 * Math.sin(Math.PI * Math.max(0, Math.min(1, s / L)));
  const prof = (s: number): { lat: number; yU: number; yL: number } => {
    const e = Math.min(s, L - s), sb = s < L / 2 ? B.ramp : L - B.ramp;
    if (e >= END) return { lat: 0, yL: yStack(s), yU: yStack(s) + B.gap };
    if (e >= B.ramp) { const lat = half * (1 - smooth01((e - B.ramp) / B.splay)); return { lat, yL: yStack(s), yU: yStack(s) + B.gap }; }
    const k = smooth01(e / B.ramp), y0 = yStack(sb);
    return { lat: half, yL: B.landY + (y0 - B.landY) * k, yU: B.landY + (y0 + B.gap - B.landY) * k };
  };
  const P = xz.map((_, i) => prof(i * STEP));
  const at = (i: number, lat: number, y: number): V3 => [xz[i][0] + nx[i] * lat, y, xz[i][1] + nz[i] * lat];
  return { tx, tz, nx, nz, W, half, END, P, at };
}

/** the streets at the bridge's two ends come up to its decks: level with them where they touch, easing off over 45 m (they stopped 0.3 m short, a lip a car hit at speed).
 *  Changes y; call it before the streets are graded or laid. `lift` is how far a street's surface stands above its design height. */
export function meetBridgeDecks(roads: { xz: number[][]; y: number[]; patch?: boolean }[], lift = 0.18): void {
  const D = bridgeDeckLanes(), ends = [D.upper[0], D.upper[D.upper.length - 1], D.lower[0], D.lower[D.lower.length - 1]];
  for (const n of [0, 1]) {
    const E = [ends[n], ends.slice(2).reduce((a, b) => (Math.hypot(a[0] - ends[n][0], a[2] - ends[n][2]) < Math.hypot(b[0] - ends[n][0], b[2] - ends[n][2]) ? a : b))];
    const away = (q: number[]): number => Math.min(...E.map((e) => Math.hypot(q[0] - e[0], q[1] - e[2])));
    let base = 0, bd = 1e9; for (const r of roads) if (!r.patch) r.xz.forEach((q, i) => { const d = away(q); if (d < bd) { bd = d; base = r.y[i]; } });
    const want = E[0][1] - lift, up = want - base; if (bd > 12 || Math.abs(up) > 1.5) continue;
    for (const r of roads) r.xz.forEach((q, i) => {
      const d = away(q); if (d > 45 || Math.abs(r.y[i] - base) > 4) return; const t = Math.max(0, d - 6) / 39, w = 1 - t * t * (3 - 2 * t);
      r.y[i] = r.patch || d < 6 ? r.y[i] + (want - r.y[i]) * w : r.y[i] + up * w;
    });
  }
}

/** each deck's driving centre line with its design height (upper = southbound, lower = northbound), north landing to south landing; no meshes */
export function bridgeDeckLanes(): { upper: V3[]; lower: V3[]; half: number } {
  const xz = catmullXZ(BRIDGE.cp, STEP), { P, at, half } = deckFrames(xz);
  return { upper: xz.map((_, i) => at(i, SOUTHBOUND * P[i].lat, P[i].yU)), lower: xz.map((_, i) => at(i, -SOUTHBOUND * P[i].lat, P[i].yL)), half };
}

export function buildLuminaBridge(o: { ground: (x: number, z: number) => number }): LuminaBridge {
  const B = BRIDGE, group = new THREE.Group(); group.name = 'lumina-bay-bridge';
  const xz = catmullXZ(B.cp, STEP), n = xz.length, L = (n - 1) * STEP;
  // the path's arc length at a control point
  const sAt = (p: [number, number]): number => { let bi = 0, bd = 1e18; xz.forEach((q, i) => { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi * STEP; };
  const sA1 = sAt(B.cp[B.a1]), sT1 = sAt(B.cp[B.t1]), sT2 = sAt(B.cp[B.t2]), sA2 = sAt(B.cp[B.a2]);
  const { tx, tz, nx, nz, W, half, P, at } = deckFrames(xz);
  const bk = new Buckets();
  const WHITE = 0xe9ecef, CONC = 0xd2d5d9;

  // ---- decks: the drive surfaces (their own meshes), girder fascias and soffits, parapets, LED bands ----
  const decks: THREE.Mesh[] = [];
  // u = 0 is the edge on the left of someone driving south: the southbound deck's left, the northbound deck's right
  const asphaltOf = { upper: new THREE.MeshStandardMaterial({ map: deckTexture(0), roughness: 0.82 }), lower: new THREE.MeshStandardMaterial({ map: deckTexture(1), roughness: 0.82 }) };
  const rails: RailSeg[] = [];
  const deckDefs = [{ id: 'upper' as const, side: SOUTHBOUND, y: (i: number) => P[i].yU }, { id: 'lower' as const, side: -SOUTHBOUND, y: (i: number) => P[i].yL }];
  for (const D of deckDefs) {
    const off = (i: number): number => D.side * P[i].lat;
    const L0: V3[] = [], R0: V3[] = [];
    for (let i = 0; i < n; i++) { L0.push(at(i, off(i) + half, D.y(i))); R0.push(at(i, off(i) - half, D.y(i))); }
    // the road surface
    {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let i = 0; i < n; i++) { pos.push(...L0[i], ...R0[i]); uv.push(0, i * STEP / 22, 1, i * STEP / 22); }
      for (let i = 0; i < n - 1; i++) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }     // wound so the surface faces up
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, asphaltOf[D.id]); m.name = B.name + ' ' + D.id + ' deck'; m.receiveShadow = true; group.add(m); decks.push(m);
    }
    // girder: outer fascias (1.4 m deep) and the soffit
    const drop = (A: V3[], d: number): V3[] => A.map((p) => [p[0], p[1] - d, p[2]] as V3);
    bk.strip('steel', drop(L0, 1.4), drop(L0, 0.05)); bk.strip('steel', drop(R0, 0.05), drop(R0, 1.4)); bk.strip('steel', drop(R0, 1.4), drop(L0, 1.4));
    // parapets: both edges, except the inner edges where the two decks run side by side at about the same height near the landings
    for (const [E, s] of [[L0, 1], [R0, -1]] as [V3[], number][]) {
      const inner = s !== D.side;                // the edge facing the other deck
      let run: number[] = [];
      const flush = (): void => {
        if (run.length > 1) {
          const lo = run.map((i) => [E[i][0] + nx[i] * s * 0.1, E[i][1], E[i][2] + nz[i] * s * 0.1] as V3), hi = lo.map((p) => [p[0], p[1] + 1.15, p[2]] as V3);
          bk.strip('parapet', lo, hi, 4);
          bk.strip('parapet', hi, hi.map((p, k) => [p[0] - nx[run[k]] * s * 0.35, p[1], p[2] - nz[run[k]] * s * 0.35] as V3), 4);
          // the light band along the outer face (lime on both decks, as in the photo)
          bk.strip('ledLime', run.map((i) => [E[i][0] + nx[i] * s * 0.16, E[i][1] - 0.3, E[i][2] + nz[i] * s * 0.16] as V3), run.map((i) => [E[i][0] + nx[i] * s * 0.16, E[i][1] - 1.15, E[i][2] + nz[i] * s * 0.16] as V3), 4, run.map(() => 0xb8ff3a));
          for (let k = 0; k + 1 < run.length; k++) {
            const a = run[k], b = run[k + 1];
            rails.push({ ax: E[a][0], az: E[a][2], bx: E[b][0], bz: E[b][2], y: (E[a][1] + E[b][1]) / 2, ox: nx[a] * s, oz: nz[a] * s });
          }
        }
        run = [];
      };
      for (let i = 0; i < n; i++) {
        const e = Math.min(i * STEP, L - i * STEP);
        const open = inner && (e < 30 || (P[i].lat < 0.3));      // stacked: no inner edge exists (both edges are outer); near the bench: side by side
        if (open) flush(); else run.push(i);
      }
      flush();
    }
  }

  // ---- stacked truss (where the decks are within 0.75 m of one above the other): posts and diagonals on both sides, a warm light on the top chord ----
  for (let i = 0; i < n - 3; i += 3) {
    if (P[i].lat > 0.75 || P[i + 3].lat > 0.75) continue;
    for (const s of [1, -1]) {
      const a0 = at(i, s * (half + 0.2), P[i].yL - 0.2), a1 = at(i, s * (half + 0.2), P[i].yU - 1.4);
      const b0 = at(i + 3, s * (half + 0.2), P[i + 3].yL - 0.2), b1 = at(i + 3, s * (half + 0.2), P[i + 3].yU - 1.4);
      bk.beam('steel', a0, a1, 0.45);
      bk.beam('steel', (i / 3) % 2 ? a0 : a1, (i / 3) % 2 ? b1 : b0, 0.32);
      bk.beam('ledWarm', [a1[0], a1[1] - 0.3, a1[2]], [b1[0], b1[1] - 0.3, b1[2]], 0.18, 0.18, 0xffc070);
    }
    // ceiling lights over the lower deck
    if ((i / 3) % 2 === 0) bk.box('ledWarm', at(i, 0, P[i].yU - 1.55), 6, 0.12, 0.6, Math.atan2(tx[i], tz[i]), 0xfff1d6);
  }

  // ---- piers: every 48 m outside the suspended spans (portals where stacked, a column per deck where splayed) ----
  for (let s = 24; s < L - 20; s += 48) {
    if (s > sA1 - 10 && s < sA2 + 10) continue;
    const i = Math.round(s / STEP), p = P[i], yaw = Math.atan2(tx[i], tz[i]);
    const base = (lat: number): number => { const c = at(i, lat, 0); return Math.min(o.ground(c[0], c[2]), 0) - 3; };
    if (p.lat < 0.75) {
      for (const s2 of [1, -1]) { const c = at(i, s2 * 3.6, 0), b = base(s2 * 3.6), top = p.yL - 1.4; bk.box('concrete', [c[0], (b + top) / 2, c[2]], 2.4, top - b, 2.4, yaw); }
      bk.box('concrete', at(i, 0, p.yL - 2.6), W + 1.6, 2.4, 2.6, yaw);
      const c = at(i, 0, 0); if (o.ground(c[0], c[2]) < 0.5) bk.box('concrete', [c[0], 0.2, c[2]], 12, 2.4, 6, yaw);      // pile cap at the water line
    } else {
      for (const D of [{ side: SOUTHBOUND, y: p.yU }, { side: -SOUTHBOUND, y: p.yL }]) {
        const lat = D.side * p.lat, top = D.y - 1.4, c = at(i, lat, 0), b = base(lat);
        if (top - b < 1.5) continue;
        bk.box('concrete', [c[0], (b + top) / 2, c[2]], 2.6, top - b, 2.6, yaw);
        bk.box('concrete', at(i, lat, top - 1.0), W - 1, 2.0, 2.4, yaw);
      }
    }
  }

  // ---- towers: white portal frames, legs either side of the stacked decks ----
  const CX = B.cableX, TOP = B.towerTop;
  for (const sT of [sT1, sT2]) {
    const i = Math.round(sT / STEP), p = P[i], yaw = Math.atan2(tx[i], tz[i]);
    const foot = Math.min(o.ground(xz[i][0], xz[i][1]), 0) - 6;
    for (const s of [1, -1]) {
      // legs taper in three lifts
      const lifts = [[foot, 45, 5.2, 7.0], [45, 95, 4.4, 6.0], [95, TOP + 4, 3.6, 5.0]];
      for (const [y0, y1, w, d] of lifts) bk.box('steel', at(i, s * CX, (y0 + y1) / 2), w, y1 - y0, d, yaw);
      // the legs' inner faces carry vertical light strips (violet), the outer faces blue
      bk.box('ledTower', at(i, s * (CX - 2.25), (p.yU + TOP) / 2 + 2), 0.3, TOP - p.yU - 4, 1.2, yaw, 0xb070ff);
      bk.box('ledTower', at(i, s * (CX + 2.25), (p.yU + TOP) / 2 + 2), 0.3, TOP - p.yU - 4, 1.2, yaw, 0x4fa0ff);
      bk.box('concrete', at(i, s * CX, 0.5), 12, 5, 14, yaw);                  // caisson cap at the water line
    }
    // crossbeams: under the lower deck, mid-height, and the top (with the name)
    bk.box('steel', at(i, 0, p.yL - 4.0), CX * 2, 4.5, 4.5, yaw);
    bk.box('steel', at(i, 0, 82), CX * 2, 4.0, 4.0, yaw);
    bk.box('steel', at(i, 0, TOP - 6), CX * 2 + 4, 9.0, 5.0, yaw);
    bk.box('ledTower', at(i, 0, TOP - 10.8), CX * 2 + 4.2, 0.35, 5.2, yaw, 0xff7ad0);
    // the name plaques (both faces), a separate mesh with its own texture
    const pm = new THREE.MeshBasicMaterial({ map: plaqueTexture('LUMINA BAY BRIDGE'), fog: true }); pm.color.setScalar(0.6);
    for (const f of [1, -1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(CX * 2 - 1, 3.2), pm);
      const c = at(i, 0, TOP - 6); pl.position.set(c[0] + tx[i] * f * 2.56, c[1], c[2] + tz[i] * f * 2.56);
      pl.rotation.y = Math.atan2(tx[i] * f, tz[i] * f); pl.name = 'lumina-bridge-plaque'; group.add(pl);
      plaques.push(pm);
    }
  }

  // ---- main cables and hangers (main span parabola, side spans down to the anchorages) ----
  const iT1 = Math.round(sT1 / STEP), iT2 = Math.round(sT2 / STEP), iA1 = Math.round(sA1 / STEP), iA2 = Math.round(sA2 / STEP);
  const cableY = (i: number): number => {
    const yu = P[i].yU;
    if (i >= iT1 && i <= iT2) { const u = (i - iT1) / (iT2 - iT1), low = P[Math.round((iT1 + iT2) / 2)].yU + 3.5; return low + (TOP - 1 - low) * (2 * u - 1) ** 2; }
    const [ia, it] = i < iT1 ? [iA1, iT1] : [iA2, iT2];
    const u = (i - ia) / (it - ia), yA = yu + 1.5;                               // straight-ish backstay with a little sag
    return yA + (TOP - 1 - yA) * u - 9 * Math.sin(Math.PI * u);
  };
  for (const s of [1, -1]) {
    let prev: V3 | null = null;
    for (let i = iA1; i <= iA2; i++) {
      const c = at(i, s * CX, cableY(i));
      if (prev) bk.beam('steel', prev, c, 0.85);
      if (i % 2 === 0) bk.box('ledDots', [c[0], c[1] + 0.55, c[2]], 0.55, 0.55, 0.55, 0, 0xeef6ff);   // the lights strung along the cables
      prev = c;
      // hangers every 12 m (skip the tower stations) down to the deck's cable fairing, with an LED tube beside each
      if (i % 3 === 0 && Math.abs(i - iT1) > 2 && Math.abs(i - iT2) > 2 && i > iA1 + 2 && i < iA2 - 2) {
        const yd = P[i].yU, top = cableY(i);
        bk.beam('steel', at(i, s * CX, yd), at(i, s * CX, top), 0.22);
        const u = i >= iT1 && i <= iT2 ? (i - iT1) / (iT2 - iT1) : i < iT1 ? 1 : 0;
        const col = hangerColor(u < 1 && u > 0 ? u : 0.98).getHex();
        bk.beam('ledHanger', at(i, s * (CX - 0.22), yd + 0.6), at(i, s * (CX - 0.22), top - 0.6), 0.2, 0.2, col);
      }
    }
    // the cable fairing (a narrow ledge from the deck edge out to the cable plane) along the suspended spans
    const fa: V3[] = [], fb: V3[] = [];
    for (let i = iA1; i <= iA2; i++) { fa.push(at(i, s * half, P[i].yU - 0.2)); fb.push(at(i, s * (CX + 0.6), P[i].yU - 0.2)); }
    bk.strip('steel', s > 0 ? fa : fb, s > 0 ? fb : fa, 10);
  }
  // anchorages: big blocks at the ends of the suspended spans
  for (const i of [iA1, iA2]) {
    const yaw = Math.atan2(tx[i], tz[i]), base = Math.min(o.ground(xz[i][0], xz[i][1]), 0) - 4, top = P[i].yL - 1.4;
    bk.box('concrete', at(i, 0, (base + top) / 2), CX * 2 + 6, top - base, 26, yaw);
    for (const s of [1, -1]) bk.box('concrete', at(i, s * CX, P[i].yU + 0.5), 4, 4, 6, yaw);
  }

  // ---- lamps: upper deck, both edges every 40 m: pole, arm, amber head ----
  for (let i = 0; i < n; i += 10) {
    for (const s of [1, -1]) {
      const lat = SOUTHBOUND * P[i].lat + s * (half - 0.3), y = P[i].yU, base = at(i, lat, y), topP = at(i, lat, y + 11), arm = at(i, lat - s * 2.2, y + 11.2);
      bk.beam('steel', base, topP, 0.22); bk.beam('steel', topP, arm, 0.16);
      bk.box('ledAmber', [arm[0], arm[1] - 0.25, arm[2]], 0.9, 0.3, 0.5, Math.atan2(tx[i], tz[i]), 0xffa040);
    }
  }

  const mats = {
    steel: new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
    concrete: new THREE.MeshStandardMaterial({ color: CONC, roughness: 0.88 }),
    parapet: new THREE.MeshStandardMaterial({ color: 0xc8ccd1, roughness: 0.7, side: THREE.DoubleSide }),
    ledLime: ledMaterial(), ledWarm: ledMaterial(), ledHanger: ledMaterial(), ledDots: ledMaterial(), ledTower: ledMaterial(), ledAmber: ledMaterial(),
  };
  bk.build(group, mats, { steel: true, concrete: true, parapet: true });
  for (const d of decks) group.add(d);

  const path = xz.map((q) => ({ x: q[0], z: q[1] }));
  // each deck's centre line with its design height (drive checks, AI routes)
  const lanes = { upper: xz.map((_, i) => at(i, SOUTHBOUND * P[i].lat, P[i].yU)), lower: xz.map((_, i) => at(i, -SOUTHBOUND * P[i].lat, P[i].yL)) };
  // a 16 m hash of the centreline samples for onDeck
  const CELL = 16, hash = new Map<number, number[]>(), hk = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);
  xz.forEach((q, i) => { const k = hk(Math.floor(q[0] / CELL), Math.floor(q[1] / CELL)); (hash.get(k) ?? hash.set(k, []).get(k)!).push(i); });
  const onDeck = (x: number, z: number): boolean => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of hash.get(hk(cx + a, cz + b)) ?? []) {
      const dx = x - xz[i][0], dz = z - xz[i][1];
      if (Math.abs(dx * tx[i] + dz * tz[i]) <= STEP * 0.6 && Math.abs(dx * nx[i] + dz * nz[i]) <= P[i].lat + half + 0.5) return true;
    }
    return false;
  };
  return {
    group, decks, rails, path, lanes, onDeck,
    update(t: number, night: number): void {
      // daytime: the LEDs are dull fittings; from dusk they come up (HDR, so the bloom catches them) and the hanger curtain breathes and shifts
      const k = Math.max(0, Math.min(1, (night - 0.2) / 0.55));
      const on = 0.1 + k * 3.4, day = 1 - k;
      mats.ledLime.color.setScalar(0.1 + k * 3.2);
      mats.ledAmber.color.setScalar(0.12 + k * 2.6);
      mats.ledWarm.color.setScalar(0.1 + k * 1.3);
      mats.ledDots.color.setScalar(0.1 + k * (1.8 + 0.5 * Math.sin(t * 2.1)));
      const hue = 0.5 + 0.5 * Math.sin(t * 0.35);
      const onH = 0.1 + k * 1.7;                                                  // the hangers carry their colour in the vertices: kept under white so pink/violet/blue survive the bloom
      mats.ledHanger.color.setRGB(onH * (0.85 + 0.3 * hue) + day * 0.45, onH * (0.75 - 0.15 * hue) + day * 0.5, onH * (1.05 - 0.2 * hue) + day * 0.5);   // by day a pale coated tube beside the hanger
      mats.ledTower.color.setScalar(on * (0.9 + 0.15 * Math.sin(t * 0.8)));
      for (const p of plaques) p.color.setScalar(0.35 + k * 1.4);
    },
  };
}
