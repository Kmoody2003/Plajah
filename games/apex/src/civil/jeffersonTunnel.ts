// The Lodge (M-10) under the race circuit's hill to I-375: twin bores along Jefferson Avenue's right of way, as the real freeway runs from Hart Plaza to Beaubien. The ends
// that meet a bore are marked in region/trench.json (`port`, tools/plan_jefferson_tunnel.py). The hill, the park and the streets stay on top: the bores are `deep` in
// tunnelKit.ts, so nothing on the surface knows about them, and what stands on the ground here depends on the height it is at (roadY).
import * as THREE from 'three';
import { mergeStaticScenery } from '../carBatch';
import { buildTunnelKit, tunnelLightRows, tunnelLiningMaterial, tunnelRenderCfg, tunnelRoadVariants, type TunnelRing } from '../tunnelKit';
import { tunnelLining } from '../tunnelLining';
import type { TrenchLine, TrenchSolid } from '../trench';

/** the bore: inside half width, wall height, arch rise; the road's half width between its drains; ring spacing; how far it dips below its portals */
export const BORE = { wall: 8.0, wallH: 4.2, rise: 1.7, road: 6.6, lift: 0.05, step: 5, dip: 1.6 };
const CROWN = BORE.wallH + BORE.rise, FACE = 0.5, DEEP = 0.8;      // the headwall's face stands this far out from the first ring; its thickness
export interface Bore { id: string; name: string; /** in the direction of its traffic */ rings: TunnelRing[]; /** the road's rows: x, y, z, normal x, z, from the trench's lane end to the other one's */ rows: number[][] }
/** a headwall: the middle of its face line, the way into the hill, the bores' offsets across it, the bed's height, how far back the cut is open behind it */
export interface Portal { x: number; z: number; tx: number; tz: number; u: number[]; y: number[]; half: number; /** the headwall past the bore, each side */ wing: number; cap: number }
export interface JeffersonTunnel { bores: Bore[]; portals: Portal[] }

const arch = (o: number): number => BORE.wallH + BORE.rise * Math.sqrt(Math.max(0, 1 - (o / BORE.wall) ** 2));
interface End { x: number; z: number; y: number; tx: number; tz: number; slope: number }
/** a line's portal end, looking into the hill */
function endOf(l: TrenchLine): End {
  const n = l.xz.length, last = l.port === 'end', i = last ? n - 1 : 0, j = last ? Math.max(0, n - 4) : Math.min(n - 1, 3), a = l.xz[i], b = l.xz[j], L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  return { x: a[0], z: a[1], y: l.y[i], tx: (a[0] - b[0]) / L, tz: (a[1] - b[1]) / L, slope: (l.y[i] - l.y[j]) / L };
}
export function planJeffersonTunnel(lines: TrenchLine[]): JeffersonTunnel | null {
  const side = (which: 'end' | 'start'): { ends: End[]; portal: Portal } | null => {
    const ends = lines.filter((l) => l.port === which).map(endOf); if (ends.length !== 2) return null;
    let tx = ends[0].tx + ends[1].tx, tz = ends[0].tz + ends[1].tz; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const nx = -tz, nz = tx, mx = (ends[0].x + ends[1].x) / 2, mz = (ends[0].z + ends[1].z) / 2;
    ends.sort((a, b) => (a.x - b.x) * nx + (a.z - b.z) * nz);
    const st = ends.map((e) => (e.x - mx) * tx + (e.z - mz) * tz), s = Math.min(...st) - 0.4, u = ends.map((e) => (e.x - mx) * nx + (e.z - mz) * nz);
    const wing = 1.3;                                                                      // no wider than the cut's own walls: the service drives run right along them
    return { ends, portal: { wing, x: mx + tx * s, z: mz + tz * s, tx, tz, u, y: ends.map((e) => e.y), half: Math.max(...u.map(Math.abs)) + BORE.wall + wing, cap: Math.max(...st) - s + 1.8 } };
  };
  const A = side('end'), B = side('start'); if (!A || !B) return null;
  const bores = [0, 1].map((k): Bore => {
    const a = A.ends[k], b = B.ends[1 - k], pa = A.portal, pb = B.portal;                       // (seen from the other end, left and right change places)
    const at = (p: Portal, i: number): number[] => [p.x - p.tz * p.u[i], p.z + p.tx * p.u[i]], P0 = at(pa, k), P1 = at(pb, 1 - k), D = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), T = D * 0.9;
    // an even curve from one heading to the other, then rings at an even spacing along it
    const curve = (t: number): number[] => { const t2 = t * t, t3 = t2 * t, h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2]; return [h[0] * P0[0] + h[1] * pa.tx * T + h[2] * P1[0] - h[3] * pb.tx * T, h[0] * P0[1] + h[1] * pa.tz * T + h[2] * P1[1] - h[3] * pb.tz * T]; };
    const fine = Array.from({ length: 1201 }, (_, i) => curve(i / 1200)), S = [0]; for (let i = 1; i < fine.length; i++) S.push(S[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
    const len = S[1200], n = Math.round(len / BORE.step), rings: TunnelRing[] = []; let q = 0;
    const ss = (v: number): number => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
    for (let i = 0; i <= n; i++) {
      const s = len * i / n; while (q < 1199 && S[q + 1] < s) q++;
      const f = (s - S[q]) / (S[q + 1] - S[q] || 1), x = fine[q][0] + (fine[q + 1][0] - fine[q][0]) * f, z = fine[q][1] + (fine[q + 1][1] - fine[q][1]) * f, d0 = fine[Math.max(0, q - 1)], d1 = fine[Math.min(1200, q + 2)];
      let tx = i === 0 ? pa.tx : i === n ? -pb.tx : d1[0] - d0[0], tz = i === 0 ? pa.tz : i === n ? -pb.tz : d1[1] - d0[1]; const L = Math.hypot(tx, tz); tx /= L; tz /= L;
      const run = (e: End, d: number): number => e.y + e.slope * d * Math.exp(-d / 12), w = ss(s / len);          // it leaves each portal at the grade it came in on, and dips in between
      rings.push({ x, z, y: run(a, s) * (1 - w) + run(b, len - s) * w - BORE.dip * Math.min(ss(s / 70), ss((len - s) / 110)), nx: -tz, nz: tx });
    }
    const lead = (e: End): number[] => [e.x, e.y, e.z], inside = (e: End, p: Portal): number => (e.x - p.x) * p.tx + (e.z - p.z) * p.tz;
    const da = inside(a, pa), db = inside(b, pb), rows = [[...lead(a), -a.tz, a.tx], ...rings.filter((r) => (r.x - pa.x) * pa.tx + (r.z - pa.z) * pa.tz > da + 0.3 && (r.x - pb.x) * pb.tx + (r.z - pb.z) * pb.tz > db + 0.3).map((r) => [r.x, r.y, r.z, r.nx, r.nz]), [...lead(b), b.tz, -b.tx]];
    // traffic keeps right: with the normal to the left of the way in, the bore on the right carries it away from the Lodge
    const west = k === 1, ordered = west ? rings : [...rings].reverse().map((r) => ({ ...r, nx: -r.nx, nz: -r.nz }));
    return { id: west ? 'jefferson-south' : 'jefferson-north', name: 'Jefferson Tunnel', rings: ordered, rows };
  });
  return { bores, portals: [A.portal, B.portal] };
}

let live: JeffersonTunnel | null = null;
export function setJeffersonTunnel(t: JeffersonTunnel | null): void { live = t; }
/** the road's height in a bore over (under) x,z, or null outside them */
export function tunnelRoadY(x: number, z: number, pad = 0, t: JeffersonTunnel | null = live): number | null {
  if (!t || x < 5150 || x > 5650 || z < 820 || z > 1580) return null;
  let bd = (BORE.wall + pad) ** 2, y: number | null = null;
  for (const b of t.bores) for (let i = 0; i + 1 < b.rings.length; i++) {
    const p = b.rings[i], q = b.rings[i + 1], ex = q.x - p.x, ez = q.z - p.z, L2 = ex * ex + ez * ez, f0 = ((x - p.x) * ex + (z - p.z) * ez) / L2, end = i === 0 || i + 2 === b.rings.length ? pad / Math.sqrt(L2) : 0;
    if (f0 < -end - 0.02 || f0 > 1 + end + 0.02) continue;
    const f = Math.max(0, Math.min(1, f0)), d = (x - p.x - ex * f) ** 2 + (z - p.z - ez * f) ** 2; if (d < bd) { bd = d; y = p.y + (q.y - p.y) * f; }
  }
  return y;
}
/** down in the tunnel, not on the hill over it: `y` is the height of whatever asks */
export const belowHill = (x: number, y: number, z: number, pad = 0): boolean => { const r = tunnelRoadY(x, z, pad); return r !== null && y < r + CROWN && y > r - 2; };

/** the frieze over the tiles: a run of Pewabic-green glaze with gold stepped fans, as the old Detroit lobbies have it (2 m x 0.6 m) */
function frieze(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 308; const g = c.getContext('2d')!; if (!g) return null;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { const v = ((x * 37 + y * 91) % 17) - 8; g.fillStyle = `rgb(${28 + v},${92 + v * 2},${80 + v})`; g.fillRect(x * 64 + 1, y * 77 + 1, 62, 75); }
  for (let k = 0; k < 4; k++) {
    const X = k * 256 + 128, Y = 268;
    for (let r = -4; r <= 4; r++) { const a = r * 0.3, l = 214 - Math.abs(r) * 24; g.strokeStyle = r & 1 ? '#b98a3a' : '#e0bd72'; g.lineWidth = 11; g.beginPath(); g.moveTo(X + Math.sin(a) * 52, Y - Math.cos(a) * 52); g.lineTo(X + Math.sin(a) * l, Y - Math.cos(a) * l); g.stroke(); }
    g.fillStyle = '#8e2f22'; g.beginPath(); g.arc(X, Y, 40, Math.PI, 0); g.fill(); g.strokeStyle = '#e0bd72'; g.lineWidth = 7; g.stroke();
  }
  g.fillStyle = '#c39a4c'; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 286, 1024, 22); g.fillStyle = '#17443c'; g.fillRect(0, 18, 1024, 6);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export interface TunnelBuild { group: THREE.Group; surfaces: THREE.Mesh[]; solids: TrenchSolid[] }
export function buildJeffersonTunnel(t: JeffersonTunnel, o: { ground: (x: number, z: number) => number; laneMaterial?: THREE.Material; stone: THREE.Material }): TunnelBuild {
  const group = new THREE.Group(); group.name = 'jefferson-tunnel'; group.userData.neverSitsOut = true;      // a wall that sits out shows the ground from below
  const surfaces: THREE.Mesh[] = [], solids: TrenchSolid[] = [], band = frieze();
  for (const b of t.bores) {
    const R = b.rings, n = R.length;
    // the shell
    const prof: [number, number][] = [[-BORE.wall, -0.3], [-BORE.wall, BORE.wallH]]; for (let k = 1; k < 16; k++) { const c = -BORE.wall * Math.cos(Math.PI * k / 16); prof.push([c, arch(c)]); } prof.push([BORE.wall, BORE.wallH], [BORE.wall, -0.3]);
    const pos: number[] = [], idx: number[] = [], m = prof.length;
    for (const r of R) for (const [s, h] of prof) pos.push(r.x + r.nx * s, r.y + h, r.z + r.nz * s);
    for (let i = 0; i + 1 < n; i++) for (let k = 0; k + 1 < m; k++) { const a = i * m + k, c = a + m; idx.push(a, c, a + 1, a + 1, c, c + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const shell = new THREE.Mesh(g, tunnelLining(g, m, 1, 0xb9b5aa)); shell.name = `tunnel:${b.id}`; group.add(shell);
    group.add(buildTunnelKit({ id: b.id, name: b.name, rings: R, roadHalf: BORE.road, wallHalf: BORE.wall, wallH: BORE.wallH, rise: BORE.rise, lift: BORE.lift, plateOut: FACE + 0.05, plateY: CROWN + 0.72, footHalf: BORE.wall, lamp: 'led', deep: true }).group);
    // the frieze along both walls, lit by the same lamps
    const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z));
    const L = tunnelLightRows({ rings: R }, s, s[n - 1]), fp: number[] = [], fu: number[] = [], fc: number[] = [], ft: number[] = [], fi: number[] = [];
    for (const sd of [-1, 1]) for (let i = 0; i < n; i++) {
      for (const [h, v] of [[3.2, 0], [3.8, 1]]) { const w = BORE.wall - 0.04, k = tunnelRenderCfg.node ? 1 : L.lamp[i] * 0.2 + L.day[i] * 0.9; fp.push(R[i].x + R[i].nx * sd * w, R[i].y + h, R[i].z + R[i].nz * sd * w); fu.push(s[i] / 2 * -sd, v); fc.push(k, k, k); ft.push(L.lamp[i], L.day[i]); }
      if (i) { const q = fp.length / 3; fi.push(q - 4, q - 2, q - 3, q - 3, q - 2, q - 1); }
    }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3)); fg.setAttribute('tl', new THREE.Float32BufferAttribute(ft, 2)); fg.setIndex(fi);
    const fr = new THREE.Mesh(fg, tunnelLiningMaterial(band, 0.2, 1.1)); fr.name = `tunnel-frieze:${b.id}`; group.add(fr);
    // the road: the freeway's own concrete lanes, carried on from the trench
    const rows = b.rows, rp: number[] = [], rg: number[] = [], rd: number[] = [], rc: number[] = [], ru: number[] = [], ri: number[] = [], across: [number, number][] = [[-7.9, -0.04], [-BORE.road, 0], [-2.2, 0], [2.2, 0], [BORE.road, 0], [7.9, -0.04]], S = [0], C = across.length;
    rows.forEach((r, i) => {
      if (i) S.push(S[i - 1] + Math.hypot(r[0] - rows[i - 1][0], r[2] - rows[i - 1][2]));
      for (const [c, h] of across) { rp.push(r[0] + r[3] * c, r[1] + BORE.lift + h, r[2] + r[4] * c); rg.push(S[i], c, 0); rd.push(r[4], -r[3]); rc.push(0.2, 0.2, 0.19); ru.push(0.5 + c / 16, S[i]); }
      if (i) for (let k = 0; k + 1 < C; k++) { const q = (i - 1) * C + k; ri.push(q, q + 1, q + C, q + 1, q + C + 1, q + C); }
    });
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); G.setAttribute('aG', new THREE.Float32BufferAttribute(rg, 3)); G.setAttribute('aDir', new THREE.Float32BufferAttribute(rd, 2)); G.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); G.setIndex(ri); G.computeVertexNormals();
    const road = new THREE.Mesh(G, o.laneMaterial ?? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); road.name = `tunnel-road:${b.id}`;
    if (o.laneMaterial) tunnelRoadVariants(road, [{ first: 0, count: ri.length, s0: 0, s1: S[S.length - 1] }], 1, 0.9);
    group.add(road); surfaces.push(road);
    // its paint, out of the sun: the same edges and dashes as the trench
    const pp: number[] = [], pc: number[] = [], pi: number[] = [], len = S[S.length - 1];
    const at = (d: number, off: number): number[] => { let i = 0; while (i < S.length - 2 && S[i + 1] < d) i++; const f = (d - S[i]) / (S[i + 1] - S[i] || 1), a = rows[i], c = rows[i + 1], mix = (k: number): number => a[k] + (c[k] - a[k]) * f; return [mix(0) + mix(3) * off, mix(1) + BORE.lift + 0.015, mix(2) + mix(4) * off]; };
    const line = (d0: number, d1: number, off: number, w: number, col: number[]): void => { for (let d = d0; d < d1 - 0.01; d += BORE.step) { const e = Math.min(d1, d + BORE.step), j = pp.length / 3; pp.push(...at(d, off - w / 2), ...at(e, off - w / 2), ...at(e, off + w / 2), ...at(d, off + w / 2)); for (let k = 0; k < 4; k++) pc.push(...col); pi.push(j, j + 1, j + 2, j, j + 2, j + 3); } };
    const inner = b.id.endsWith('south') ? -1 : 1, white = [0.3, 0.3, 0.28], yellow = [0.34, 0.21, 0.03];
    line(0, len, inner * 5.63, 0.15, yellow); line(0, len, -inner * 5.63, 0.15, white); for (let d = 6; d < len - 4; d += 12) for (const off of [1.83, -1.83]) line(d, d + 3, off, 0.12, white);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3)); pg.setIndex(pi);
    const pm = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); pm.name = `tunnel-paint:${b.id}`; group.add(pm);
    // the kerbs hold the car
    for (let i = 0; i + 1 < n; i++) for (const sd of [-1, 1]) { const a = R[i], c = R[i + 1], w = 7.5 * sd, ax = a.x + a.nx * w, az = a.z + a.nz * w, cx = c.x + c.nx * w, cz = c.z + c.nz * w; solids.push({ x: (ax + cx) / 2, z: (az + cz) / 2, hw: 0.35, hd: Math.hypot(cx - ax, cz - az) / 2 + 0.1, rot: Math.atan2(cx - ax, cz - az), y0: Math.min(a.y, c.y) - 0.5, y1: Math.max(a.y, c.y) + CROWN - 0.5 }); }
  }
  const gold = new THREE.MeshStandardMaterial({ color: 0xb58a3e, metalness: 0.85, roughness: 0.38 }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.75, 1.05) });
  for (const p of t.portals) {
    const nx = -p.tz, nz = p.tx, y0 = Math.min(...p.y), W = p.half, top = (u: number): number => { let g = -Infinity; for (const d of [0.8, p.cap]) g = Math.max(g, o.ground(p.x + nx * u + p.tx * d, p.z + nz * u + p.tz * d)); return Math.max(g + 0.12, Math.max(...p.y) + CROWN + 0.7) - y0; };
    // local axes: across, up, out toward the driver
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(nx, 0, nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-p.tx, 0, -p.tz)).setPosition(p.x, y0, p.z); const flip = basis.determinant() < 0;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string): void => { g.applyMatrix4(basis); if (flip && g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const k = a[i]; a[i] = a[i + 1]; a[i + 1] = k; } } else if (flip) { for (const at of Object.values(g.attributes) as THREE.BufferAttribute[]) for (let i = 0; i < at.count; i += 3) for (let c = 0; c < at.itemSize; c++) { const k = at.getComponent(i, c); at.setComponent(i, c, at.getComponent(i + 1, c)); at.setComponent(i + 1, c, k); } } g.computeVertexNormals(); const me = new THREE.Mesh(g, m); me.name = name; me.castShadow = true; me.receiveShadow = true; group.add(me); };
    const N = 12, us = Array.from({ length: N + 1 }, (_, i) => -W + 2 * W * i / N), tops = us.map((u) => top(u)), hi = Math.max(...tops), sh = new THREE.Shape(); sh.moveTo(-W, -1.2); us.forEach((u, i) => sh.lineTo(u, tops[i] + 1.05)); sh.lineTo(W, -1.2); sh.closePath();
    const ring = (u: number, y: number, r: number): [number, number][] => { const q: [number, number][] = [[u - BORE.wall - r, -1.0], [u - BORE.wall - r, y + BORE.wallH]]; for (let k = 1; k < 24; k++) { const a = Math.PI * k / 24; q.push([u - (BORE.wall + r) * Math.cos(a), y + BORE.wallH + (BORE.rise + r) * Math.sin(a)]); } q.push([u + BORE.wall + r, y + BORE.wallH], [u + BORE.wall + r, -1.0]); return q; };
    const path = (q: [number, number][], P: THREE.Path): THREE.Path => { q.forEach(([a, b], i) => (i ? P.lineTo(a, b) : P.moveTo(a, b))); P.closePath(); return P; };
    p.u.forEach((u, k) => sh.holes.push(path(ring(u, p.y[k] - y0, 0.02), new THREE.Path())));
    const face = new THREE.ExtrudeGeometry(sh, { depth: DEEP, bevelEnabled: false }); face.translate(0, 0, FACE - DEEP); scaleUv(face, 4); add(face, o.stone, 'tunnel-headwall');
    // two raised steps round each arch
    p.u.forEach((u, k) => { for (const [r, d] of [[0.62, 0.1], [0.34, 0.2]] as const) { const s = path(ring(u, p.y[k] - y0, r), new THREE.Shape()) as THREE.Shape; s.holes.push(path(ring(u, p.y[k] - y0, 0.02), new THREE.Path())); const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, FACE); scaleUv(g, 4); add(g, o.stone, 'tunnel-arch-ring'); } });
    const box = (u: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material, name = 'tunnel-portal-trim'): void => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(u, y, z); add(g, m, name); };
    // the piers: one between the bores and one outside each, stepped up past the parapet, fluted, with a lantern and a gilt fan
    const mid = (p.u[0] + p.u[1]) / 2, room = Math.abs(p.u[1] - p.u[0]) - BORE.wall * 2;
    const pier = (u: number, w: number, tall: number): void => {
      const h = top(u) + 1.05 + tall; box(u, h / 2 - 0.5, FACE + 0.14, w, h + 1, 0.3, o.stone); box(u, h + 0.25, FACE + 0.02, w * 0.72, 0.5, 0.5, o.stone); box(u, h + 0.6, FACE - 0.02, w * 0.42, 0.3, 0.44, o.stone);
      for (const f of [-0.3, -0.1, 0.1, 0.3]) box(u + f * w, h * 0.42 + 0.6, FACE + 0.33, w * 0.09, h * 0.62, 0.09, o.stone);
      box(u, h * 0.8, FACE + 0.42, w * 0.34, 0.95, 0.24, glow, 'tunnel-lantern'); for (const e of [-0.56, 0.56]) box(u, h * 0.8 + e, FACE + 0.42, w * 0.46, 0.14, 0.34, gold);
      for (let r = -3; r <= 3; r++) { const g = new THREE.BoxGeometry(0.06, 0.62 - Math.abs(r) * 0.06, 0.06).toNonIndexed(); g.translate(0, 0.52, 0); g.rotateZ(-r * 0.34); g.translate(u, h - 0.72, FACE + 0.32); add(g, gold, 'tunnel-portal-fan'); }
    };
    pier(mid, Math.max(1.0, Math.min(2.4, room - 0.5)), 0.9); for (const [q, sd] of [[0, -1], [1, 1]] as const) pier(p.u[q] + sd * (BORE.wall + p.wing * 0.56), Math.min(1.5, p.wing * 0.8), 0.4);
    for (const y of [0.16, 0.42]) for (let i = 0; i < N; i++) { const a = us[i], c = us[i + 1], g = new THREE.BoxGeometry(c - a + 0.02, 0.12, 0.14 + y * 0.2).toNonIndexed(), P = g.attributes.position; for (let v = 0; v < P.count; v++) { const f = (P.getX(v) + (c - a) / 2) / (c - a); P.setXYZ(v, P.getX(v) + (a + c) / 2, P.getY(v) + tops[i] + (tops[i + 1] - tops[i]) * f + y + 0.3, P.getZ(v) + FACE + 0.06); } add(g, y > 0.3 ? gold : o.stone, 'tunnel-coping'); }
    // the slab over the mouth, back to where the ground is whole again
    { const q: number[] = [], qi: number[] = [], qu: number[] = []; us.forEach((u, i) => { for (const d of [0.1, p.cap]) { q.push(u, tops[i] + 0.02, -d); qu.push(u / 4, d / 4); } if (i) { const k = i * 2; qi.push(k - 2, k, k - 1, k - 1, k, k + 1); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(qu, 2)); g.setIndex(qi); add(g, o.stone, 'tunnel-cap'); surfaces.push(group.children[group.children.length - 1] as THREE.Mesh); }
    const solid = (a: number, c: number, lo: number, up: number): void => { const u = (a + c) / 2, d = DEEP / 2 - FACE; solids.push({ x: p.x + nx * u + p.tx * d, z: p.z + nz * u + p.tz * d, hw: DEEP / 2, hd: Math.abs(c - a) / 2, rot: Math.atan2(nx, nz), y0: y0 + lo, y1: y0 + up }); };
    solid(-W, -W + (W + Math.min(...p.u) - BORE.wall), -1, hi + 1); solid(Math.min(...p.u) + BORE.wall, Math.max(...p.u) - BORE.wall, -1, hi + 1); solid(Math.max(...p.u) + BORE.wall, W, -1, hi + 1); solid(-W, W, Math.min(...tops) - 0.3, hi + 1.05);
  }
  mergeStaticScenery(group, 120, new Set<THREE.Object3D>(surfaces));        // the trims, copings, fans and lanterns of a mouth: 75 draws before, one a material now
  return { group, surfaces, solids };
}
/** ExtrudeGeometry's uv is in metres: to a picture of `m` metres */
function scaleUv(g: THREE.BufferGeometry, m: number): void { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / m, u.getY(i) / m); }
