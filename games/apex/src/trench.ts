// The depressed downtown freeways (tools/plan_trench.py → region/trench.json): the carriageways and ramps on their bed below the street grid, board-formed concrete retaining
// walls up to the street, Jersey barriers along the medians, and an overpass for every surface street that crosses the trench. The terrain is cut away over the trench by the
// street mask's alpha (the terrain shader discards there), so the trench is real geometry seen through a hole in the ground.
import * as THREE from 'three';
import { loadTexTwin } from './texTwin';

/** es (plan_trench.py, the regional freeway): the top of the cut each side, + normal then - normal (normal = (-dz, dx)); past half + 2 it is a grass
 * embankment (1 up : 2 across) from the toe behind the barrier, else a retaining wall */
export interface TrenchLine { c: string; half: number; xz: number[][]; y: number[]; depth: number[]; es?: number[][]; regional?: boolean }
export interface TrenchOpts {
  lines: TrenchLine[];
  ground: (x: number, z: number) => number;          // the drawn terrain at grade
  hole: (x: number, z: number) => boolean;           // inside the cut in the ground
  crossings: { half: number; p: number[][] }[];      // surface streets (centre lines, half width) that may cross the trench
  roadMaterial?: THREE.Material;
}
/** a solid the car can't pass (worldPhysicsProps addSolidBox): the barriers at the freeway's edges and in its median, the overpasses' piers */
export interface TrenchSolid { x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }
export interface Trench { group: THREE.Group; surfaces: THREE.Mesh[]; overpasses: number; piers: number; solids: TrenchSolid[] }

const TEX = '/games/apex/tex/';
function weatheredConcrete(color: number): THREE.MeshStandardMaterial {
  const tl = new THREE.TextureLoader();
  const t = (f: string, srgb: boolean): THREE.Texture => {
    const x = loadTexTwin(tl, TEX + f);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    x.anisotropy = 4;
    return x;
  };
  return new THREE.MeshStandardMaterial({
    color,
    map: t('bld/tex-shared-16-concrete-weathered_base.jpg', true),
    normalMap: t('bld/tex-shared-16-concrete-weathered_nrm.jpg', false),
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: t('bld/tex-shared-16-concrete-weathered_rgh.jpg', false),
    roughness: 0.92,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
}
function weatheredGirderSteel(): THREE.MeshStandardMaterial {
  const tl = new THREE.TextureLoader();
  const t = (f: string, srgb: boolean): THREE.Texture => {
    const x = loadTexTwin(tl, TEX + f);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    x.anisotropy = 4;
    return x;
  };
  return new THREE.MeshStandardMaterial({
    color: 0x4c5256,
    map: t('bld/tex-shared-14-steel-panel_base.jpg', true),
    normalMap: t('bld/tex-shared-14-steel-panel_nrm.jpg', false),
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: t('bld/tex-shared-14-steel-panel_rgh.jpg', false),
    roughness: 0.64,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
}

export function buildTrench(o: TrenchOpts): Trench {
  const group = new THREE.Group(); group.name = 'freeway-trench';
  const surfaces: THREE.Mesh[] = [];
  const asphalt = o.roadMaterial ?? new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.85 });
  const wallMat = weatheredConcrete(0xb2aea4), barrierMat = weatheredConcrete(0xc8c3b8), girderMat = weatheredGirderSteel();
  const deck = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  const wall = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  const barrierLst = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  const floor = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };                  // the trench floor: medians and verges at bed level, so no gap shows through the cut
  const bank = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };                   // grass embankments (the regional freeway's sides where there is room)
  const jersey = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };                 // New Jersey barriers at the shoulders and in the median
  const solids: TrenchSolid[] = [];
  const quad = (b: typeof wall, a0: number[], a1: number[], b0: number[], b1: number[], u0: number, u1: number, vh: number): void => {
    const i = b.pos.length / 3;
    b.pos.push(...a0, ...a1, ...b0, ...b1); b.uv.push(u0, 0, u1, 0, u0, vh, u1, vh);
    b.idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  };
  for (const l of o.lines) {
    const n = l.xz.length; if (n < 2) continue;
    const w = l.half + 0.8;                                     // carriageway + shoulders
    let dist = 0, base = deck.pos.length / 3;
    const nrm = (i: number): [number, number] => { const a = l.xz[Math.max(0, i - 1)], b = l.xz[Math.min(n - 1, i + 1)]; const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
    for (let i = 0; i < n; i++) {
      const [nx, nz] = nrm(i), p = l.xz[i], y = l.y[i] + 0.05;
      if (i > 0) dist += Math.hypot(p[0] - l.xz[i - 1][0], p[1] - l.xz[i - 1][1]);
      deck.pos.push(p[0] + nx * w, y, p[1] + nz * w, p[0] - nx * w, y, p[1] - nz * w); deck.uv.push(0, dist / 8, 1, dist / 8);
    }
    for (let i = 0; i < n - 1; i++) { const q = base + i * 2; deck.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    {
      const fw = l.half + 3.2, fb = floor.pos.length / 3; let fd = 0;
      for (let i = 0; i < n; i++) {
        const [nx, nz] = nrm(i), p = l.xz[i], y = l.y[i] - 0.06;
        if (i > 0) fd += Math.hypot(p[0] - l.xz[i - 1][0], p[1] - l.xz[i - 1][1]);
        floor.pos.push(p[0] + nx * fw, y, p[1] + nz * fw, p[0] - nx * fw, y, p[1] - nz * fw); floor.uv.push(0, fd / 4, fw / 2, fd / 4);
      }
      for (let i = 0; i < n - 1; i++) { const q = fb + i * 2; floor.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    }
    // walls (or median barriers) along both edges wherever the bed is well below the street; an embankment side gets its grass slope instead
    for (const side of [1, -1]) {
      const si = side === 1 ? 0 : 1;
      for (let i = 0; i < n - 1; i++) {
        if (Math.min(l.depth[i], l.depth[i + 1]) < 1.0) continue;
        if (l.es && (l.es[i][si] > l.half + 2 || l.es[i + 1][si] > l.half + 2)) {
          // the embankment: from its toe behind the barrier (half + 1.5, at the bed) up to the top of the cut, where it meets the ground
          const [n0x, n0z] = nrm(i), [n1x, n1z] = nrm(i + 1), p0 = l.xz[i], p1 = l.xz[i + 1], toe = l.half + 1.5;
          const t0 = [p0[0] + n0x * toe * side, p0[1] + n0z * toe * side], t1 = [p1[0] + n1x * toe * side, p1[1] + n1z * toe * side];
          const e0 = Math.max(toe + 0.5, l.es[i][si]), e1 = Math.max(toe + 0.5, l.es[i + 1][si]);
          const u0 = [p0[0] + n0x * e0 * side, p0[1] + n0z * e0 * side], u1 = [p1[0] + n1x * e1 * side, p1[1] + n1z * e1 * side];
          const len = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]);
          quad(bank, [t0[0], l.y[i] - 0.05, t0[1]], [t1[0], l.y[i + 1] - 0.05, t1[1]], [u0[0], o.ground(u0[0], u0[1]) + 0.05, u0[1]], [u1[0], o.ground(u1[0], u1[1]) + 0.05, u1[1]], 0, len / 6, (e0 - toe) / 6);
          continue;
        }
        const [n0x, n0z] = nrm(i), [n1x, n1z] = nrm(i + 1), p0 = l.xz[i], p1 = l.xz[i + 1];
        // a median (the next carriageway's cut on the far side) or a retaining wall up to the street: probe 4 m past the shoulder. The cut is rasterised
        // into the street mask at 1.5 m a pixel and lands up to a pixel off centre, so a probe 2.6 m out read the cut's own edge as a median on one side and
        // left a knee-high barrier where the wall belongs (a gap down to the bed under the street)
        const e = l.half + 1.0, out = l.half + 4.0;
        const e0 = [p0[0] + n0x * e * side, p0[1] + n0z * e * side], e1 = [p1[0] + n1x * e * side, p1[1] + n1z * e * side];
        const median = o.hole(p0[0] + n0x * out * side, p0[1] + n0z * out * side) && o.hole(p1[0] + n1x * out * side, p1[1] + n1z * out * side);
        const y0 = l.y[i], y1 = l.y[i + 1];
        const t0 = median ? y0 + 0.95 : o.ground(e0[0], e0[1]) + 0.9, t1 = median ? y1 + 0.95 : o.ground(e1[0], e1[1]) + 0.9;   // coping a little above the street
        const len = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
        quad(median ? barrierLst : wall, [e0[0], y0, e0[1]], [e1[0], y1, e1[1]], [e0[0], t0, e0[1]], [e1[0], t1, e1[1]], 0, len / 4, (Math.max(t0, t1) - Math.min(y0, y1)) / 4);
      }
    }
  }
  // the barriers along the regional freeway: a New Jersey barrier at each shoulder (between the carriageway and the wall or the embankment's toe) and
  // down the median between the two directions, each solid to the car
  for (const l of o.lines) {
    if (!l.es) continue;
    const n = l.xz.length;
    const nrm = (i: number): [number, number] => { const a = l.xz[Math.max(0, i - 1)], b = l.xz[Math.min(n - 1, i + 1)]; const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
    for (const off of [l.half + 1.1, 0, -(l.half + 1.1)]) {
      let run: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
      const flush = (): void => { if (run.length > 1) jerseyRun(jersey, solids, run); run = []; };
      for (let i = 0; i < n; i++) {
        if (l.depth[i] <= 0.6) { flush(); continue; }
        const [nx, nz] = nrm(i);
        run.push({ x: l.xz[i][0] + nx * off, z: l.xz[i][1] + nz * off, y: l.y[i] + 0.05, nx, nz });
      }
      flush();
    }
  }
  const mesh = (b: { pos: number[]; uv: number[]; idx: number[] }, m: THREE.Material, name: string): THREE.Mesh | null => {
    if (!b.idx.length) return null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setIndex(b.idx); g.computeVertexNormals();
    const me = new THREE.Mesh(g, m); me.name = name; me.receiveShadow = true; group.add(me); return me;
  };
  const deckMesh = mesh(deck, asphalt, 'trench-bed'); if (deckMesh) surfaces.push(deckMesh);
  const wm = mesh(wall, wallMat, 'trench-walls'); if (wm) wm.castShadow = true;
  mesh(barrierLst, barrierMat, 'trench-medians');
  mesh(floor, weatheredConcrete(0x88847d), 'trench-floor');
  const bm = mesh(bank, new THREE.MeshStandardMaterial({ color: 0x56643a, roughness: 1, side: THREE.DoubleSide }), 'trench-embankments'); if (bm) bm.receiveShadow = true;
  const jm = mesh(jersey, weatheredConcrete(0xc6c1b7), 'trench-barriers'); if (jm) jm.castShadow = true;

  // overpasses: every surface street over the cut, a deck at street level with weathered steel girder fascia + concrete parapets
  const ov = { pos: [] as number[], uv: [] as number[], idx: [] as number[] }, side = { pos: [] as number[], uv: [] as number[], idx: [] as number[] }, steelSide = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  let overpasses = 0, piers = 0;
  for (const s of o.crossings) {
    const pts: number[][] = [];
    for (let i = 0; i < s.p.length - 1; i++) { const a = s.p[i], b = s.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 2)); for (let j = 0; j < k; j++) pts.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    pts.push(s.p[s.p.length - 1]);
    let i = 0;
    while (i < pts.length) {
      if (!o.hole(pts[i][0], pts[i][1])) { i++; continue; }
      const a = Math.max(0, i - 2); while (i < pts.length && o.hole(pts[i][0], pts[i][1])) i++;
      const b = Math.min(pts.length - 1, i + 1);
      if (b - a < 3) continue;
      overpasses++;
      const ya = o.ground(pts[a][0], pts[a][1]) + 0.12, yb = o.ground(pts[b][0], pts[b][1]) + 0.12;
      const w = s.half + 1.6;                                  // carriageway + sidewalks
      let dist = 0; const base = ov.pos.length / 3;
      const prev: number[][] = [];
      for (let k = a; k <= b; k++) {
        const t = (k - a) / (b - a), y = ya + (yb - ya) * t;
        const q0 = pts[Math.max(a, k - 1)], q1 = pts[Math.min(b, k + 1)];
        const dx = q1[0] - q0[0], dz = q1[1] - q0[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        if (k > a) dist += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        ov.pos.push(pts[k][0] + nx * w, y, pts[k][1] + nz * w, pts[k][0] - nx * w, y, pts[k][1] - nz * w); ov.uv.push(0, dist / 8, 1, dist / 8);
        prev.push([pts[k][0] + nx * w, pts[k][1] + nz * w, pts[k][0] - nx * w, pts[k][1] - nz * w, y]);
      }
      for (let k = 0; k < b - a; k++) { const q = base + k * 2; ov.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      // weathered steel plate-girder fascia (-1.45..0.0) + concrete safety parapet (0.0..1.05) on both edges
      for (let k = 0; k < prev.length - 1; k++) {
        const A = prev[k], B = prev[k + 1], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
        for (const [ox, oz, bx, bz] of [[A[0], A[1], B[0], B[1]], [A[2], A[3], B[2], B[3]]]) {
          quad(steelSide, [ox, A[4] - 1.45, oz], [bx, B[4] - 1.45, bz], [ox, A[4] + 0.02, oz], [bx, B[4] + 0.02, bz], 0, len / 4, 0.36);
          quad(side, [ox, A[4] + 0.02, oz], [bx, B[4] + 0.02, bz], [ox, A[4] + 1.05, oz], [bx, B[4] + 1.05, bz], 0, len / 4, 0.28);
        }
      }
      // soffit (the underside you see from the freeway)
      for (let k = 0; k < prev.length - 1; k++) { const A = prev[k], B = prev[k + 1]; quad(side, [A[0], A[4] - 1.4, A[1]], [B[0], B[4] - 1.4, B[1]], [A[2], A[4] - 1.4, A[3]], [B[2], B[4] - 1.4, B[3]], 0, 1, 1); }
      // pier bents, as Detroit's 1950s girder overpasses stand: one in the median, and one at each embankment's toe (a wall side carries the girders on
      // the wall); each a cap beam under the girders on three columns down to the bed
      for (const l of o.lines) {
        if (!l.es) continue;
        const lines: { off: number; si: number }[] = [{ off: 0, si: -1 }, { off: l.half + 2.4, si: 0 }, { off: -(l.half + 2.4), si: 1 }];
        const ln = l.xz.length;
        const lnrm = (i: number): [number, number] => { const p = l.xz[Math.max(0, i - 1)], q = l.xz[Math.min(ln - 1, i + 1)]; const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
        for (const { off, si } of lines) {
          for (let i = 0; i < ln - 1; i++) {
            if (Math.min(l.depth[i], l.depth[i + 1]) < 5) continue;
            if (si >= 0 && !(l.es[i][si] > l.half + 2)) continue;                 // a wall side: no pier
            const [n0x, n0z] = lnrm(i), [n1x, n1z] = lnrm(i + 1);
            const c0 = [l.xz[i][0] + n0x * off, l.xz[i][1] + n0z * off], c1 = [l.xz[i + 1][0] + n1x * off, l.xz[i + 1][1] + n1z * off];
            if (Math.max(Math.abs(c0[0] - pts[a][0]), Math.abs(c0[1] - pts[a][1])) > 200) continue;
            for (let k = a; k < b; k++) {
              const h = segHit(pts[k], pts[k + 1], c0, c1);
              if (!h) continue;
              const px = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * h.t, pz = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * h.t;
              const yd = ya + (yb - ya) * ((k - a + h.t) / (b - a)), yBed = l.y[i] + (l.y[i + 1] - l.y[i]) * h.u;
              const dx = pts[k + 1][0] - pts[k][0], dz = pts[k + 1][1] - pts[k][1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;   // along the deck
              const capTop = yd - 1.4, capBot = capTop - 1.0;
              if (capBot - yBed < 2) continue;
              box(side, px, pz, ux, uz, 0.6, w, capBot, capTop);                         // cap beam across the deck's width
              for (const cw of [-w * 0.62, 0, w * 0.62]) {
                const cx = px - uz * cw, cz = pz + ux * cw;
                box(side, cx, cz, ux, uz, 0.45, 0.45, yBed - 0.3, capBot);
                solids.push({ x: cx, z: cz, hw: 0.5, hd: 0.5, rot: Math.atan2(ux, uz), y0: yBed - 0.5, y1: capBot });
              }
              piers++;
            }
          }
        }
      }
    }
  }
  const ovMesh = mesh(ov, asphalt, 'overpass-decks'); if (ovMesh) { surfaces.push(ovMesh); ovMesh.castShadow = true; }
  const sm = mesh(side, wallMat, 'overpass-structure'); if (sm) sm.castShadow = true;
  const gsm = mesh(steelSide, girderMat, 'overpass-steel-girders'); if (gsm) gsm.castShadow = true;
  return { group, surfaces, overpasses, piers, solids };
}

/** where segment ab crosses segment cd: t along ab, u along cd */
function segHit(a: number[], b: number[], c: number[], d: number[]): { t: number; u: number } | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}
type Buf = { pos: number[]; uv: number[]; idx: number[] };
function face(b: Buf, p: number[][]): void {
  const i = b.pos.length / 3;
  for (const q of p) b.pos.push(q[0], q[1], q[2]);
  b.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  b.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
}
/** a box centred on (x, z): `hl` half length along (ux, uz), `hw` half width across it, from y0 up to y1 (each face its own vertices, so it shades flat) */
function box(b: Buf, x: number, z: number, ux: number, uz: number, hl: number, hw: number, y0: number, y1: number): void {
  const vx = -uz, vz = ux;
  const c = (sl: number, sw: number, y: number): number[] => [x + ux * hl * sl + vx * hw * sw, y, z + uz * hl * sl + vz * hw * sw];
  const P = [c(-1, -1, y0), c(1, -1, y0), c(1, 1, y0), c(-1, 1, y0), c(-1, -1, y1), c(1, -1, y1), c(1, 1, y1), c(-1, 1, y1)];
  face(b, [P[0], P[1], P[5], P[4]]); face(b, [P[1], P[2], P[6], P[5]]); face(b, [P[2], P[3], P[7], P[6]]);
  face(b, [P[3], P[0], P[4], P[7]]); face(b, [P[4], P[5], P[6], P[7]]);
}
/** the New Jersey barrier's profile (81 cm tall, 61 cm at the foot, 15 cm at the top: 8 cm upright, the 55 degree lower face, the near-upright upper face) */
const NJ: [number, number][] = [[-0.305, 0], [-0.305, 0.076], [-0.127, 0.33], [-0.076, 0.81], [0.076, 0.81], [0.127, 0.33], [0.305, 0.076], [0.305, 0]];
/** a barrier swept along a run of points (each with its across-direction), and a solid box per segment for the car */
function jerseyRun(b: Buf, solids: TrenchSolid[], run: { x: number; z: number; y: number; nx: number; nz: number }[]): void {
  let dist = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const p = run[i], q = run[i + 1], L = Math.hypot(q.x - p.x, q.z - p.z);
    if (L < 0.01) continue;
    for (let k = 0; k < NJ.length - 1; k++) {
      const [a0, h0] = NJ[k], [a1, h1] = NJ[k + 1];
      const v = (r: typeof p, a: number, h: number): number[] => [r.x + r.nx * a, r.y + h, r.z + r.nz * a];
      const j = b.pos.length / 3;
      for (const vv of [v(p, a0, h0), v(q, a0, h0), v(p, a1, h1), v(q, a1, h1)]) b.pos.push(vv[0], vv[1], vv[2]);
      b.uv.push(dist / 4, h0, (dist + L) / 4, h0, dist / 4, h1, (dist + L) / 4, h1);
      b.idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
    dist += L;
    solids.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, hw: 0.32, hd: L / 2 + 0.05, rot: Math.atan2(q.x - p.x, q.z - p.z), y0: Math.min(p.y, q.y) - 0.5, y1: Math.max(p.y, q.y) + 0.85 });
  }
}
