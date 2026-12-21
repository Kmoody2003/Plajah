import * as THREE from 'three';
import { TRACED } from './traced';

// Code-built aircraft, modelled from Kenne's reference sheets (D:\plajah game assets deign from promtps\racer\Small and Light Aircraft):
//   the Skylark      - "Classic light aircraft, single-engine touring monoplane": high wing on struts, 10.9 m span, 7.4 m long, cream / red / navy
//   the Pelican      - "Skydiving jump plane, STOL utility turboprop": high wing, 4-blade turboprop, roll-up jump door, 15.9 m span, 12.7 m long
//   the Swift        - "Two-seater biwing prop plane": staggered biplane, radial engine, tandem open cockpits, 8.4 m span, 6.7 m long, crimson / ivory
//   the Heron        - "Light utility helicopter": 12.9 m long, 10.7 m four-blade rotor, hazard yellow / slate grey / safety orange
// Local frame: +z forward, +y up, x to the left, wheels or skids on y = 0. Each rig returns its group and an update for the moving parts (propeller,
// rotors, control surfaces). Liveries are vertex colours, so a whole fuselage with its stripes and windows is one mesh and one material.

type Paint = (p: THREE.Vector3, rel: number, side: number) => number;   // rel: height in the section (-1 belly .. 1 top); side: |x| / half width
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const mat = (color: number, rough = 0.45, metal = 0.1): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const painted = (rough = 0.38, metal = 0.12): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: rough, metalness: metal });
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
}
function mesh(pos: number[], col: number[], idx: number[], m: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o;
}
const tmpC = new THREE.Color();
const pushCol = (col: number[], hex: number): void => { tmpC.setHex(hex).convertSRGBToLinear(); col.push(tmpC.r, tmpC.g, tmpC.b); };

/** a fuselage lofted through superellipse sections [z, half width, half height, centre height, squareness (2 = ellipse, 4 = boxy)] */
function fuselage(st0: [number, number, number, number, number?][], paint: Paint, m: THREE.Material, seg = 56): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], p = V(0, 0, 0);
  const se = (c: number, n: number): number => Math.sign(c) * Math.abs(c) ** (2 / n);   // a superellipse coordinate
  // resample the stations every ~8 cm along a Catmull-Rom spline: a smooth body, and the livery (vertex colours) sharp along its length
  const st: [number, number, number, number, number][] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < st0.length - 1; i++) {
    const A = st0[Math.max(0, i - 1)], B = st0[i], C = st0[i + 1], D = st0[Math.min(st0.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.abs(B[0] - C[0]) / 0.08));
    for (let k = 0; k < n; k++) {
      const t = k / n, row = [0, 1, 2, 3].map((j) => (j === 0 ? B[0] + (C[0] - B[0]) * t : Math.max(j === 3 ? -1e9 : 0.005, cr(A[j] as number, B[j] as number, C[j] as number, D[j] as number, t)))) as number[];
      st.push([row[0], row[1], row[2], row[3], (B[4] ?? 2.4) + ((C[4] ?? 2.4) - (B[4] ?? 2.4)) * t]);
    }
  }
  const L = st0[st0.length - 1]; st.push([L[0], L[1], L[2], L[3], L[4] ?? 2.4]);
  const z0 = st[0][0], z1 = st[st.length - 1][0], uv: number[] = [];
  st.forEach(([z, w, h, yc, n], i) => {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2, cx = se(Math.cos(a), n), sy = se(Math.sin(a), n);
      p.set(cx * w, yc + sy * h, z); pos.push(p.x, p.y, p.z); pushCol(col, paint(p, sy, Math.abs(cx))); uv.push((z - z0) / (z1 - z0), k / seg);
    }
    if (i > 0) for (let k = 0; k < seg; k++) { const a = (i - 1) * (seg + 1) + k, b = a + 1, c = i * (seg + 1) + k, d = c + 1; idx.push(a, b, c, b, d, c); }
  });
  // close the nose and tail with a fan to the section centres
  for (const [i, flip] of [[0, true], [st.length - 1, false]] as [number, boolean][]) {
    const [z, , , yc] = st[i], c = pos.length / 3; pos.push(0, yc, z); p.set(0, yc, z); pushCol(col, paint(p, 0, 0)); uv.push(i ? 1 : 0, 0.5);
    for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k; if (flip) idx.push(c, a + 1, a); else idx.push(c, a, a + 1); }
  }
  const o = mesh(pos, col, idx, m);
  o.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // the livery as a texture (crisp stripes and window edges): the paint evaluated per texel at the body point under it
  if (typeof document !== 'undefined') {
    const TW = 512, TH = 256, cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
    const g = cv.getContext('2d')!, img = g.createImageData(TW, TH), d = img.data, c3 = new THREE.Color();
    const cosY = new Float32Array(TH), sinY = new Float32Array(TH);
    for (let y = 0; y < TH; y++) {
      const a = ((y + 0.5) / TH) * Math.PI * 2;
      cosY[y] = Math.cos(a); sinY[y] = Math.sin(a);
    }
    // Paint callbacks return only a handful of distinct hex colors per livery: cache sRGB->linear RGB bytes so setHex isn't called millions of times
    const rgbCache = new Map<number, number>();
    let si = 0;
    for (let x = 0; x < TW; x++) {
      const z = z0 + ((x + 0.5) / TW) * (z1 - z0);
      while (si < st.length - 2 && (z1 < z0 ? st[si + 1][0] > z : st[si + 1][0] < z)) si++;
      const A = st[si], B = st[si + 1], t = Math.max(0, Math.min(1, (z - A[0]) / ((B[0] - A[0]) || 1)));
      const w = A[1] + (B[1] - A[1]) * t, h = A[2] + (B[2] - A[2]) * t, yc = A[3] + (B[3] - A[3]) * t, n = A[4] + (B[4] - A[4]) * t;
      const exp = 2 / n;
      for (let y = 0; y < TH; y++) {
        const c0 = cosY[y], s0 = sinY[y];
        const cx = (c0 < 0 ? -1 : 1) * Math.pow(c0 < 0 ? -c0 : c0, exp);
        const sy = (s0 < 0 ? -1 : 1) * Math.pow(s0 < 0 ? -s0 : s0, exp);
        p.set(cx * w, yc + sy * h, z);
        const hex = paint(p, sy, cx < 0 ? -cx : cx);
        let packed = rgbCache.get(hex);
        if (packed === undefined) {
          c3.setHex(hex);
          packed = ((c3.r * 255) & 255) | (((c3.g * 255) & 255) << 8) | (((c3.b * 255) & 255) << 16);
          rgbCache.set(hex, packed);
        }
        const q = (y * TW + x) * 4;
        d[q] = packed & 255; d[q + 1] = (packed >> 8) & 255; d[q + 2] = (packed >> 16) & 255; d[q + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.flipY = false;
    const tm = (m as THREE.MeshStandardMaterial).clone(); tm.vertexColors = false; tm.map = tex; o.material = tm;
  }
  return o;
}

/** a lifting surface (wing, tailplane, fin) lofted through airfoil sections; each section is a leading-edge point and a chord running aft (-z), the
 *  thickness along `up` (a wing: +y; a fin: x) */
function surface(secs0: { le: THREE.Vector3; chord: number }[], up: THREE.Vector3, thick: number, paint: (p: THREE.Vector3, u: number, span: number) => number, m: THREE.Material): THREE.Mesh {
  const secs: { le: THREE.Vector3; chord: number }[] = [];                              // sections every ~15 cm along the span, so the paint stays crisp
  for (let i = 0; i < secs0.length - 1; i++) {
    const A = secs0[i], B = secs0[i + 1], n = Math.max(1, Math.ceil(A.le.distanceTo(B.le) / 0.15));
    for (let k = 0; k < n; k++) secs.push({ le: A.le.clone().lerp(B.le, k / n), chord: A.chord + (B.chord - A.chord) * (k / n) });
  }
  secs.push(secs0[secs0.length - 1]);
  const N = 16, ts: number[] = [];
  for (let i = 0; i <= N; i++) ts.push(0.5 - 0.5 * Math.cos((i / N) * Math.PI));        // cosine spacing: more points at the nose
  const yt = (t: number): number => 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
  const ring: [number, number][] = [...ts.map((t) => [t, 1] as [number, number]), ...ts.slice(1, -1).reverse().map((t) => [t, -1] as [number, number])];
  const pos: number[] = [], col: number[] = [], idx: number[] = [], p = V(0, 0, 0), R = ring.length;
  secs.forEach((s, si) => {
    for (const [t, sg] of ring) {
      p.copy(s.le).add(V(0, 0, -t * s.chord)).addScaledVector(up, sg * yt(t) * s.chord);
      pos.push(p.x, p.y, p.z); pushCol(col, paint(p, t, si / Math.max(1, secs.length - 1)));
    }
    if (si > 0) for (let k = 0; k < R; k++) { const a = (si - 1) * R + k, b = (si - 1) * R + (k + 1) % R, c = si * R + k, d = si * R + (k + 1) % R; idx.push(a, c, b, b, c, d); }
  });
  for (const [si, flip] of [[0, false], [secs.length - 1, true]] as [number, boolean][]) {
    const c = pos.length / 3, s = secs[si]; p.copy(s.le).add(V(0, 0, -0.4 * s.chord)); pos.push(p.x, p.y, p.z); pushCol(col, paint(p, 0.4, si ? 1 : 0));
    for (let k = 0; k < R; k++) { const a = si * R + k, b = si * R + (k + 1) % R; if (flip) idx.push(c, a, b); else idx.push(c, b, a); }
  }
  const o = mesh(pos, col, idx, m);
  (o.material as THREE.Material).side = THREE.DoubleSide;                                // the two winding senses (left and right halves) both show
  return o;
}
const mirrorX = (secs: { le: THREE.Vector3; chord: number }[]): { le: THREE.Vector3; chord: number }[] => secs.map((s) => ({ le: V(-s.le.x, s.le.y, s.le.z), chord: s.chord }));

/** a round rod from a to b */
function rod(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, flat = 1): THREE.Mesh {
  const d = b.clone().sub(a), L = d.length();
  const o = add(parent, new THREE.CylinderGeometry(r, r, L, 8), m);
  o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); if (flat !== 1) o.scale.set(flat, 1, 1);
  return o;
}
/** a wheel: tyre and hub, axle along x */
function wheel(parent: THREE.Object3D, x: number, y: number, z: number, r: number, w: number, hubColor = 0xb8bcc2): void {
  add(parent, new THREE.CylinderGeometry(r, r, w, 18), mat(0x141414, 0.92), x, y, z, 0, 0, Math.PI / 2);
  add(parent, new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 14), mat(hubColor, 0.35, 0.7), x, y, z, 0, 0, Math.PI / 2);
}
/** a wheel spat (fairing) */
function spat(parent: THREE.Object3D, x: number, y: number, z: number, r: number, len: number, body: number, stripe?: number): void {
  add(parent, new THREE.SphereGeometry(1, 18, 12), mat(body, 0.32, 0.15), x, y + r * 0.12, z).scale.set(r * 0.62, r * 1.08, len / 2);
  if (stripe !== undefined) add(parent, new THREE.SphereGeometry(1, 18, 8), mat(stripe, 0.35, 0.1), x, y + r * 0.12, z).scale.set(r * 0.64, r * 0.16, len / 2 * 0.96);
}
/** a propeller: `n` tapered, twisted blades about +z, and a spinner */
function propeller(n: number, radius: number, chord: number, blade: number, spinnerR: number, spinner: number): { group: THREE.Group; disc: THREE.Mesh } {
  const group = new THREE.Group(), bm = mat(blade, 0.55, 0.3);
  for (let k = 0; k < n; k++) {
    const g = new THREE.BoxGeometry(chord, radius - spinnerR * 0.6, 0.04, 1, 6, 1), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { const u = (a.getY(i) / (radius - spinnerR * 0.6)) + 0.5; a.setX(i, a.getX(i) * (1.05 - 0.55 * u * u)); a.setZ(i, a.getZ(i) + a.getX(i) * (0.5 - 0.35 * u)); }
    g.translate(0, (radius - spinnerR * 0.6) / 2 + spinnerR * 0.6, 0); g.computeVertexNormals();
    add(group, g, bm, 0, 0, 0, 0, 0, (k / n) * Math.PI * 2);
  }
  add(group, new THREE.SphereGeometry(spinnerR, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(spinner, 0.22, 0.85), 0, 0, 0, Math.PI / 2, 0, 0).scale.set(1, 1.7, 1);
  const disc = add(group, new THREE.CircleGeometry(radius, 32), new THREE.MeshBasicMaterial({ color: 0x202020, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), 0, 0, -0.03);
  disc.castShadow = false;
  return { group, disc };
}
/** a painted text panel (registration, titles) on a flank; `side` +1 = left flank (+x), -1 = right */
function decal(parent: THREE.Object3D, text: string, w: number, h: number, x: number, y: number, z: number, side: 1 | -1, color: string, font = 'bold 84px Arial', italic = false): void {
  if (typeof document === 'undefined') return;
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = (italic ? 'italic ' : '') + font.replace(/\d+px/, `${Math.round(c.height * 0.78)}px`);
  const lines = text.split('\n');
  if (lines.length > 1) g.font = (italic ? 'italic ' : '') + font.replace(/\d+px/, `${Math.round(c.height * 0.42)}px`);
  lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height * (lines.length > 1 ? 0.28 + i * 0.46 : 0.52), c.width * 0.96));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const o = add(parent, new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), x, y, z, 0, side * Math.PI / 2, 0);
  o.castShadow = false; o.renderOrder = 2;
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));

export interface AircraftRig {
  group: THREE.Group;
  update: (dt: number, throttle: number, controls?: { pitch: number; roll: number; yaw: number }, onGround?: boolean) => void;
}
export type PlaneKind = 'skylark' | 'swift' | 'pelican';

// ---------- the traced airframe: fuselage, wing, tailplane and fin from the sheets' outlines (src/air/traced.ts, tools/trace_aircraft.py) ----------
type Sec = { le: THREE.Vector3; chord: number };
/** a profile sampled along z (the samples run nose to tail, z falling) */
function along(pts: number[][], col: number): (z: number) => number {
  const zs = pts.map((p) => p[0]), vs = pts.map((p) => p[col]);
  return (z) => {
    if (z >= zs[0]) return vs[0];
    if (z <= zs[zs.length - 1]) return vs[vs.length - 1];
    let lo = 0, hi = zs.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (zs[m] >= z) lo = m; else hi = m; }
    const t = (zs[lo] - z) / ((zs[lo] - zs[hi]) || 1); return vs[lo] + (vs[hi] - vs[lo]) * t;
  };
}
const avg = (v: number[], k: number): number[] => v.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - k); j <= Math.min(v.length - 1, i + k); j++) { s += v[j]; n++; } return s / n; });
interface AirframeCfg {
  id: string;
  maxHalfWidth: number;                       // the cabin's real half width (the traced width profile is scaled to it)
  squareness: (z: number) => number;          // 2 = round sections, 4 = boxy
  bridge?: [number, number][];                // z ranges of the roof bridged straight (where a wing or rotor head merges into the side view)
  bridgeBot?: [number, number][];             // the same under the belly (gear, steps)
  level?: number;                             // radians to rotate the side profile nose-down (a sheet drawn sitting on its tailwheel)
  wingY?: (x: number) => number; wingThick?: number; maxChord?: number; aileronFrom?: number;
  wingOnRoof?: boolean;                       // a high wing: seated on the roof line at its root (wingY then adds only the dihedral)
  stabLift?: number; finThick?: number; skipNose?: number;
}
interface Airframe { body: THREE.Mesh; wing: THREE.Mesh[]; stab: THREE.Mesh[]; fin: THREE.Mesh | null; ail: THREE.Group[]; elev: THREE.Group; rud: THREE.Group; top: (z: number) => number; bot: (z: number) => number; hw: (z: number) => number; wingSecs: Sec[]; noseZ: number; tailZ: number }
function airframe(c: AirframeCfg, bodyPaint: Paint, wingPaint: (p: THREE.Vector3) => number, tailPaint: (p: THREE.Vector3) => number, PM: THREE.Material): Airframe {
  const T = TRACED[c.id];
  const skip = c.skipNose ?? 0, noseZ = T.noseZ - skip;
  const side = T.side.filter((s) => s[0] <= noseZ);
  const lv = c.level ?? 0, z0 = side[0][0];
  const zsA = side.map((s) => s[0]), topA = avg(side.map((s) => s[1] + (z0 - s[0]) * Math.tan(lv)), 4), botA = avg(side.map((s) => s[2] + (z0 - s[0]) * Math.tan(lv)), 4);
  const topRaw = along(zsA.map((z, i) => [z, topA[i]]), 1), botRaw = along(zsA.map((z, i) => [z, botA[i]]), 1);
  const bridged = (raw: (z: number) => number, spans?: [number, number][]) => (z: number): number => {
    for (const [f, b] of spans ?? []) if (z < f && z > b) { const t = (f - z) / (f - b); return raw(f) + (raw(b) - raw(f)) * t; }
    return raw(z);
  };
  const top = bridged(topRaw, c.bridge), bot = bridged(botRaw, c.bridgeBot);
  const hwMax = Math.max(...T.halfWidth.map((h) => h[1])), hwRaw = along(T.halfWidth, 1);
  const hw = (z: number): number => Math.max(0.02, Math.min((top(z) - bot(z)) * 0.68, (hwRaw(z) / hwMax) * c.maxHalfWidth));
  const tailZ = zsA[zsA.length - 1];
  const st: [number, number, number, number, number][] = [];
  for (let z = noseZ; z > tailZ; z -= 0.12) { const t = top(z), b = bot(z); st.push([z, hw(z), Math.max(0.02, (t - b) / 2), (t + b) / 2, c.squareness(z)]); }
  st.push([tailZ, 0.02, 0.02, (top(tailZ) + bot(tailZ)) / 2, 2]);
  const body = fuselage(st, bodyPaint, PM);
  // the wing, from its traced planform, at the wing's height; the outer part's trailing quarter is the aileron
  const wingSecs: Sec[] = [], ailSecs: Sec[] = [];
  let wing: THREE.Mesh[] = []; const ail: THREE.Group[] = [];
  if (T.wing && T.wing.length && c.wingY) {
    const w = [...T.wing].sort((a, b) => a[0] - b[0]), semi = w[w.length - 1][0], aFrom = (c.aileronFrom ?? 0.5) * semi;
    const mc = c.maxChord ?? 9;
    const rows = [[0.25, w[0][1], Math.min(mc, w[0][2])], ...w.map((r) => [r[0], r[1], Math.min(mc, r[2])])];
    const roof = c.wingOnRoof ? top(w[0][1] - Math.min(mc, w[0][2]) * 0.45) - 0.03 : 0, wy = (x: number): number => roof + c.wingY!(x);
    for (const [x, le, ch] of rows) {
      const inAil = x >= aFrom && x <= semi * 0.94;
      wingSecs.push({ le: V(x, wy(x), le), chord: inAil ? ch * 0.76 : ch });
      if (inAil) ailSecs.push({ le: V(x, wy(x), le - ch * 0.76), chord: ch * 0.24 });
    }
    wing = [surface(wingSecs, V(0, 1, 0), c.wingThick ?? 0.13, wingPaint, PM), surface(mirrorX(wingSecs), V(0, 1, 0), c.wingThick ?? 0.13, wingPaint, PM)];
    if (ailSecs.length > 1) for (const sx of [1, -1]) {
      const mid = ailSecs[Math.floor(ailSecs.length / 2)], g = new THREE.Group(); g.position.set(sx * mid.le.x, mid.le.y, mid.le.z);
      g.add(surface(ailSecs.map((s) => ({ le: V(sx * s.le.x - g.position.x, s.le.y - g.position.y, s.le.z - g.position.z), chord: s.chord })), V(0, 1, 0), (c.wingThick ?? 0.13) * 0.8, wingPaint, PM));
      ail.push(g);
    }
  }
  if (ail.length < 2) for (let k = ail.length; k < 2; k++) ail.push(new THREE.Group());
  // the tailplane at the tail cone's height; the rear 30% is the elevator
  const stab: THREE.Mesh[] = []; const elev = new THREE.Group();
  if (T.stab && T.stab.length) {
    const s = [...T.stab].sort((a, b) => a[0] - b[0]), rootLe = s[0][1], y = (top(rootLe - s[0][2] * 0.4) + bot(rootLe - s[0][2] * 0.4)) / 2 + (c.stabLift ?? 0);
    const rows = [[0.1, s[0][1], s[0][2]], ...s];
    const main = rows.map(([x, le, ch]) => ({ le: V(x, y, le), chord: ch * 0.7 })), hingeZ = rows.reduce((a, r) => a + r[1] - r[2] * 0.7, 0) / rows.length;
    elev.position.set(0, y, hingeZ);
    const el = rows.map(([x, le, ch]) => ({ le: V(x, 0, le - ch * 0.7 - hingeZ), chord: ch * 0.3 }));
    stab.push(surface(main, V(0, 1, 0), 0.1, tailPaint, PM), surface(mirrorX(main), V(0, 1, 0), 0.1, tailPaint, PM));
    elev.add(surface(el, V(0, 1, 0), 0.08, tailPaint, PM), surface(mirrorX(el), V(0, 1, 0), 0.08, tailPaint, PM));
  }
  // the fin, from the traced outline above the tail cone; the rear 30% is the rudder
  let fin: THREE.Mesh | null = null; const rud = new THREE.Group();
  if (T.fin.length > 3) {
    const F = T.fin.map((f) => [f[0], f[1] + (z0 - f[0]) * Math.tan(lv), f[2] + (z0 - f[0]) * Math.tan(lv)]);
    const yMin = Math.min(...F.map((f) => f[1])), yMax = Math.max(...F.map((f) => f[2]));
    const secs: Sec[] = [];
    for (let k = 0; k <= 7; k++) {
      const y = yMin - 0.12 + (yMax - yMin + 0.12) * Math.min(0.97, k / 7) + 0.0, zz = F.filter((f) => f[2] >= y && f[1] - 0.15 <= y).map((f) => f[0]);
      if (zz.length < 2) continue;
      secs.push({ le: V(0, y, Math.max(...zz)), chord: Math.max(0.08, Math.max(...zz) - Math.min(...zz)) });
    }
    if (secs.length > 1) {
      const hingeZ = secs.reduce((a, s) => a + s.le.z - s.chord * 0.7, 0) / secs.length;
      rud.position.set(0, secs[0].le.y, hingeZ);
      fin = surface(secs.map((s) => ({ le: s.le, chord: s.chord * 0.7 })), V(1, 0, 0), c.finThick ?? 0.1, tailPaint, PM);
      rud.add(surface(secs.map((s) => ({ le: V(0, s.le.y - rud.position.y, s.le.z - s.chord * 0.7 - hingeZ), chord: s.chord * 0.3 })), V(1, 0, 0), (c.finThick ?? 0.1) * 0.8, tailPaint, PM));
    }
  }
  return { body, wing, stab, fin, ail, elev, rud, top, bot, hw, wingSecs, noseZ, tailZ };
}
function mount(g: THREE.Object3D, a: Airframe): void {
  g.add(a.body, ...a.wing, ...a.stab, a.elev, a.rud, ...a.ail); if (a.fin) g.add(a.fin);
}

// ---------- the sheet-built models (games/apex/aircraft: the car shell pipeline on the sheet elevations, public/games/apex/aircraft/<id>.glb) ----------
// Each aircraft is built in code first (above: it shows at once, and stays if the model fails to load); when its model arrives it replaces the
// code-built airframe. The spinning parts stay code-built (the model's own were cut out): `keep` are left showing, `place` moves them onto the
// model's measured spots (the propeller axis, the rotor hub).
interface SheetInfo { prop?: { axisX: number; axisY: number; z: number }; rotor?: { y: number; hubY: number }; span: number; height: number }
const sheetCache = new Map<string, Promise<{ scene: THREE.Group; info: SheetInfo } | null>>();
function loadSheetModel(id: string): Promise<{ scene: THREE.Group; info: SheetInfo } | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  let p = sheetCache.get(id);
  if (!p) {
    p = (async () => {
      try {
        const [{ GLTFLoader }, info] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), fetch(`/games/apex/aircraft/${id}.json`).then((r) => (r.ok ? r.json() : null))]);
        if (!info) return null;
        const gl = await new GLTFLoader().loadAsync(`/games/apex/aircraft/${id}.glb`);
        gl.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; const mm = m.material as THREE.MeshStandardMaterial; mm.roughness = 0.42; mm.metalness = 0.1; } });
        return { scene: gl.scene, info: info as SheetInfo };
      } catch (err) { console.warn('aircraft model', id, 'failed', err); return null; }
    })();
    sheetCache.set(id, p);
  }
  return p;
}
function useSheetModel(id: string, holder: THREE.Object3D, keep: THREE.Object3D[], place?: (info: SheetInfo, model: THREE.Object3D) => void): void {
  void loadSheetModel(id).then((r) => {
    if (!r) return;
    const model = r.scene.clone(true); model.name = 'sheet-model:' + id;
    for (const c of [...holder.children]) if (!keep.includes(c)) c.visible = false;
    holder.add(model); place?.(r.info, model);
  });
}

/** control surfaces and the propeller, shared by the planes */
function planeRig(g: THREE.Group, prop: { group: THREE.Group; disc: THREE.Mesh }, ail: THREE.Group[], elev: THREE.Group, rud: THREE.Group, rpmIdle = 8, rpmMax = 160): AircraftRig {
  let spin = 0;
  return {
    group: g,
    update: (dt, throttle, c) => {
      spin += dt * (rpmIdle + throttle * rpmMax); prop.group.rotation.z = spin;
      (prop.disc.material as THREE.MeshBasicMaterial).opacity = Math.min(0.32, throttle * 0.45);
      if (c) { ail[0].rotation.x = c.roll * 0.32; ail[1].rotation.x = -c.roll * 0.32; elev.rotation.x = -c.pitch * 0.38; rud.rotation.y = c.yaw * 0.4; }
    },
  };
}

/** the Skylark: the classic single-engine touring monoplane (sheet: "Asset sheet: classic light aircraft") */
function makeSkylark(): AircraftRig {
  const g = new THREE.Group(); g.name = 'plane-skylark';
  const CREAM = 0xf5f2eb, RED = 0x991c1c, NAVY = 0x1a2e40, GLASS = 0x5f7d94, FRAME = 0xd8d4cc;
  const PM = painted();
  const stripeC = (z: number): number => 0.02 + Math.max(0, 2.2 - z) * 0.035;
  const A = airframe({ id: 'skylark', maxHalfWidth: 0.56, squareness: (z) => (z > 2.3 ? 2.5 : z > -1.2 ? 3.3 : 2.6), bridge: [[1.7, -0.4]], bridgeBot: [[0.5, -0.6]], skipNose: 0.28,
    wingOnRoof: true, wingY: (x) => x * 0.03, wingThick: 0.13, maxChord: 1.75, aileronFrom: 0.52 }, (p, rel, side) => {
    const z = p.z, c = stripeC(z);
    if (z > 1.05 && z < 2.05 && rel > 0.42) return z > 1.95 ? FRAME : GLASS;
    if (side > 0.72 && rel > 0.3 && rel < 0.86 && z > -0.95 && z < 1.05) return Math.abs(z - 0.1) < 0.05 || Math.abs(z - 1.0) < 0.04 ? FRAME : GLASS;
    if (z < -0.95 && z > -1.55 && rel > 0.55) return GLASS;
    if (z > 2.45 && rel > -0.15) return RED;
    if (Math.abs(rel - c) < 0.085) return RED;
    if (rel < c - 0.11 && rel > c - 0.18) return NAVY;
    return CREAM;
  }, (p) => (Math.abs(p.x) > 5.05 ? RED : CREAM), (p) => (p.z > -2.95 - (p.y - 1.8) * 0.9 && p.y < 2.5 && p.y > 1.85 ? RED : CREAM), PM);
  mount(g, A);
  const strut = mat(CREAM, 0.4, 0.15), w1 = A.wingSecs[Math.min(A.wingSecs.length - 1, 5)];
  for (const sx of [1, -1]) rod(g, V(sx * (A.hw(0.3) - 0.04), A.bot(0.3) + 0.16, 0.3), V(sx * w1.le.x * 0.95, w1.le.y - 0.02, w1.le.z - w1.chord * 0.35), 0.045, strut, 0.5);
  rod(g, V(0, A.top(-0.2), -0.2), V(0, A.top(-0.2) + 0.45, -0.55), 0.012, mat(0x222222)); rod(g, V(0, A.top(0.4), 0.4), V(0, A.top(0.4) + 0.38, 0.2), 0.012, mat(0x222222));
  const pz = A.noseZ + 0.04, py = (A.top(A.noseZ - 0.1) + A.bot(A.noseZ - 0.1)) / 2;
  const prop = propeller(2, 0.96, 0.15, 0x6b5a46, 0.2, 0xd6d9de); prop.group.position.set(0, py, pz); g.add(prop.group);
  const leg = mat(CREAM, 0.4, 0.2), gb = A.bot(-0.05);
  for (const sx of [1, -1]) { rod(g, V(sx * 0.4, gb + 0.05, -0.05), V(sx * 1.22, 0.33, -0.05), 0.05, leg, 0.45); wheel(g, sx * 1.25, 0.3, -0.05, 0.3, 0.14); spat(g, sx * 1.25, 0.3, -0.05, 0.3, 0.74, CREAM, RED); }
  rod(g, V(0, A.bot(2.4) + 0.05, 2.4), V(0, 0.32, 2.5), 0.04, mat(0xb0b4ba, 0.3, 0.8)); wheel(g, 0, 0.26, 2.52, 0.26, 0.12); spat(g, 0, 0.26, 2.52, 0.27, 0.64, CREAM, RED);
  add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8), mat(0x9a9da2, 0.3, 0.8), -0.22, A.bot(2.05) + 0.02, 2.05, Math.PI / 2 - 0.4, 0, 0);
  for (const sd of [1, -1] as const) decal(g, 'KS-172', 1.1, 0.22, sd * (A.hw(-2.35) + 0.01), (A.top(-2.35) + A.bot(-2.35)) / 2, -2.35, sd, '#1a2e40');
  useSheetModel('skylark', g, [prop.group], (i) => { if (i.prop) prop.group.position.set(i.prop.axisX, i.prop.axisY, i.prop.z + 0.12); });
  return planeRig(g, prop, A.ail, A.elev, A.rud);
}

/** the Pelican: the STOL turboprop jump plane (sheet: "Light aircraft: skydiving jump plane, dropzone configuration") */
function makePelican(): AircraftRig {
  const g = new THREE.Group(); g.name = 'plane-pelican';
  const WHITE = 0xf3f3f1, NAVY = 0x24407a, ORANGE = 0xe8632a, YELLOW = 0xf2b632, GLASS = 0x5a7890, DOOR = 0x3a4048;
  const PM = painted();
  const band = (z: number): number => -0.2 + Math.max(0, 3.0 - z) * 0.03;
  const win = (z: number): boolean => [1.25, 0.45, -0.35].some((c) => Math.abs(z - c) < 0.24);
  const A = airframe({ id: 'pelican', maxHalfWidth: 0.85, squareness: (z) => (z > 3.6 ? 2.6 : z > -3.4 ? 3.8 : 2.8), bridge: [[3.5, -1.2]], bridgeBot: [[0.4, -3.1], [4.9, 4.1]], skipNose: 0.4,
    wingOnRoof: true, wingY: (x) => x * 0.02, wingThick: 0.15, maxChord: 2.2, aileronFrom: 0.55, finThick: 0.11 }, (p, rel, side) => {
    const z = p.z, b = band(z);
    if (z > 2.75 && z < 3.6 && rel > 0.4) return GLASS;
    if (side > 0.7 && rel > 0.18 && rel < 0.62 && z > 1.95 && z < 2.9) return GLASS;
    if (side > 0.7 && rel > 0.22 && rel < 0.55 && win(z)) return GLASS;
    if (p.x < 0 && side > 0.7 && rel > -0.62 && rel < 0.62 && z > -2.75 && z < -1.35) return Math.abs(z + 1.35) < 0.06 || Math.abs(z + 2.75) < 0.06 ? 0x9aa0a6 : DOOR;
    if (p.x > 0 && side > 0.7 && rel > 0.22 && rel < 0.55 && Math.abs(z + 2.0) < 0.24) return GLASS;
    if (z > 5.5) return ORANGE;
    if (rel < -0.48) return NAVY;
    if (rel < b && rel > b - 0.2) return NAVY;
    if (rel >= b && rel < b + 0.16) return ORANGE;
    if (rel >= b + 0.16 && rel < b + 0.23) return YELLOW;
    return WHITE;
  }, (p) => (Math.abs(p.x) > 7.4 ? ORANGE : WHITE), (p) => { const d = p.z + (p.y - 2.5) * 0.85; return Math.abs(p.x) > 2.7 ? ORANGE : p.y > 2.7 ? (d > -4.6 ? ORANGE : d > -4.95 ? YELLOW : WHITE) : WHITE; }, PM);
  mount(g, A);
  const strutM = mat(0xd0d3d6, 0.4, 0.3), w1 = A.wingSecs[Math.min(A.wingSecs.length - 1, 6)];
  for (const sx of [1, -1]) rod(g, V(sx * (A.hw(0.55) - 0.05), A.bot(0.55) + 0.2, 0.55), V(sx * w1.le.x * 0.95, w1.le.y - 0.02, w1.le.z - w1.chord * 0.4), 0.07, strutM, 0.45);
  const pz = A.noseZ + 0.05, py = (A.top(A.noseZ - 0.15) + A.bot(A.noseZ - 0.15)) / 2;
  const prop = propeller(4, 1.3, 0.2, 0x2a2c30, 0.27, 0xd8dbe0); prop.group.position.set(0, py, pz); g.add(prop.group);
  rod(g, V(-(A.hw(4.6) - 0.05), py - 0.15, 4.75), V(-(A.hw(4.6) + 0.17), py - 0.3, 4.3), 0.11, mat(0x8a7d6c, 0.5, 0.6));
  const leg = mat(0xcfd2d5, 0.35, 0.5);
  for (const sx of [1, -1]) { rod(g, V(sx * 0.7, A.bot(-0.2) + 0.1, -0.2), V(sx * 1.9, 0.44, -0.2), 0.07, leg, 0.5); wheel(g, sx * 1.95, 0.42, -0.2, 0.42, 0.2); }
  rod(g, V(0, A.bot(4.4) + 0.05, 4.4), V(0, 0.38, 4.55), 0.06, leg); wheel(g, 0, 0.34, 4.58, 0.34, 0.16);
  const dx = -(A.hw(-2.05) + 0.02), by = A.bot(-2.05);
  add(g, new THREE.BoxGeometry(0.42, 0.04, 0.7), mat(0x9ca1a6, 0.35, 0.7), dx - 0.2, by - 0.1, -2.05);
  rod(g, V(dx, by + 0.05, -1.75), V(dx - 0.2, by - 0.1, -1.75), 0.02, leg); rod(g, V(dx, by + 0.05, -2.35), V(dx - 0.2, by - 0.1, -2.35), 0.02, leg);
  rod(g, V(dx, A.top(-2.05) - 0.25, -1.3), V(dx, A.top(-2.05) - 0.25, -2.8), 0.025, leg);
  add(g, new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff2a1a, emissiveIntensity: 1.2 }), dx, A.top(-1.18) - 0.38, -1.18);
  add(g, new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0x2aff4a, emissive: 0x2aff4a, emissiveIntensity: 1.2 }), dx, A.top(-1.02) - 0.38, -1.02);
  for (const sd of [1, -1] as const) {
    const zt = sd > 0 ? -3.55 : -3.6; decal(g, 'SKYDIVING\nDROP ZONE', 1.9, 0.62, sd * (A.hw(zt) + 0.01), (A.top(zt) + A.bot(zt)) / 2, zt, sd, '#1c2a4a');
    decal(g, 'PZ-N22A', 1.1, 0.2, sd * (A.hw(-5.05) + 0.01), (A.top(-5.05) + A.bot(-5.05)) / 2 + 0.05, -5.05, sd, '#1c2a4a');
  }
  useSheetModel('pelican', g, [prop.group], (i) => { if (i.prop) prop.group.position.set(i.prop.axisX, i.prop.axisY, i.prop.z + 0.2); });
  return planeRig(g, prop, A.ail, A.elev, A.rud, 6, 120);
}

/** the Swift: the two-seat aerobatic biplane (sheet: "Light aircraft: two-seater biwing prop plane") */
function makeSwift(): AircraftRig {
  const g = new THREE.Group(); g.name = 'plane-swift';
  const RED = 0x9a1f24, IVORY = 0xefe6d2, ALU = 0xc9ccd0, DARK = 0x1e1c1b, LEATHER = 0x6b4126;
  const PM = painted(0.34, 0.1);
  const body = new THREE.Group(); g.add(body);
  const flash = (z: number): [number, number] => { const t = Math.max(0, Math.min(1, (2.4 - z) / 5.2)); return [0.1 - t * 0.12, 0.2 * (1 - t) + 0.05]; };
  const A = airframe({ id: 'swift', maxHalfWidth: 0.58, squareness: (z) => (z > 2.2 ? 2.0 : 2.6), level: 0.1, skipNose: 0.3, bridge: [[2.4, -0.1]], bridgeBot: [[2.2, -0.2]],
    wingY: (x) => 2.38 + x * 0.015, wingThick: 0.12, maxChord: 1.55, aileronFrom: 0.5 }, (p, rel, side) => {
    const z = p.z;
    if (z > 2.85) return IVORY;
    if (rel > 0.8 && ((z > 0.2 && z < 0.85) || (z > -0.75 && z < -0.1))) return LEATHER;
    const [c, hw] = flash(z);
    if (side > 0.5 && Math.abs(rel - c) < hw && z < 2.3) return IVORY;
    return RED;
  }, (p) => (Math.abs(p.x) > 3.95 ? RED : IVORY), (p) => (p.y > 1.9 && p.z > -2.4 - (p.y - 1.7) * 0.4 ? RED : IVORY), PM);
  mount(body, A);
  // the lower wing: the upper's planform a little shorter, set back (the stagger) and down at the fuselage's belly
  const lo = A.wingSecs.filter((s) => s.le.x < 3.85).map((s) => ({ le: V(s.le.x * 0.94, A.bot(s.le.z - 0.6) + 0.12 + s.le.x * 0.03, s.le.z - 0.6), chord: s.chord * 0.92 }));
  const wp = (p: THREE.Vector3): number => (Math.abs(p.x) > 3.55 ? RED : IVORY);
  body.add(surface(lo, V(0, 1, 0), 0.12, wp, PM), surface(mirrorX(lo), V(0, 1, 0), 0.12, wp, PM));
  const cz = (A.top(A.noseZ - 0.1) + A.bot(A.noseZ - 0.1)) / 2;
  add(body, new THREE.CircleGeometry(0.42, 24), mat(DARK, 0.6, 0.5), 0, cz, A.noseZ - 0.02);
  for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; add(body, new THREE.CylinderGeometry(0.06, 0.07, 0.2, 8), mat(0x6a6d72, 0.45, 0.7), Math.cos(a) * 0.3, cz + Math.sin(a) * 0.3, A.noseZ - 0.05, Math.PI / 2, 0, 0); }
  const glassM = new THREE.MeshStandardMaterial({ color: 0xbfd6e6, transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2 });
  for (const z of [0.95, -0.05]) add(body, new THREE.BoxGeometry(0.42, 0.22, 0.02), glassM, 0, A.top(z) + 0.1, z, -0.5, 0, 0);
  const strutM = mat(RED, 0.36, 0.12), wire = mat(0x3a3a3a, 0.4, 0.8), up = A.wingSecs;
  const upAt = (x: number): Sec => up.reduce((b, s) => (Math.abs(s.le.x - x) < Math.abs(b.le.x - x) ? s : b), up[0]);
  const loAt = (x: number): Sec => lo.reduce((b, s) => (Math.abs(s.le.x - x) < Math.abs(b.le.x - x) ? s : b), lo[0]);
  for (const sx of [1, -1]) {
    const u0 = upAt(0.55), u3 = upAt(3.2), l3 = loAt(3.05);
    rod(body, V(sx * 0.3, A.top(u0.le.z - 0.15), u0.le.z - 0.15), V(sx * 0.55, u0.le.y, u0.le.z - 0.15), 0.03, strutM);
    rod(body, V(sx * 0.3, A.top(u0.le.z - u0.chord * 0.7), u0.le.z - u0.chord * 0.7), V(sx * 0.55, u0.le.y, u0.le.z - u0.chord * 0.7), 0.03, strutM);
    rod(body, V(sx * l3.le.x, l3.le.y + 0.05, l3.le.z - 0.15), V(sx * u3.le.x, u3.le.y, u3.le.z - 0.15), 0.035, strutM, 0.5);
    rod(body, V(sx * l3.le.x, l3.le.y + 0.05, l3.le.z - l3.chord * 0.75), V(sx * u3.le.x, u3.le.y, u3.le.z - u3.chord * 0.75), 0.035, strutM, 0.5);
    rod(body, V(sx * l3.le.x, l3.le.y + 0.05, l3.le.z - 0.15), V(sx * u3.le.x, u3.le.y, u3.le.z - u3.chord * 0.75), 0.03, strutM, 0.5);
    rod(body, V(sx * 0.4, loAt(0.4).le.y + 0.05, loAt(0.4).le.z - 0.3), V(sx * u3.le.x, u3.le.y, u3.le.z - 0.5), 0.006, wire);
    rod(body, V(sx * 0.5, u0.le.y, u0.le.z - 0.5), V(sx * l3.le.x, l3.le.y + 0.05, l3.le.z - 0.4), 0.006, wire);
  }
  const prop = propeller(2, 0.95, 0.16, 0x8f8f92, 0.18, ALU); prop.group.position.set(0, cz, A.noseZ + 0.03); body.add(prop.group);
  // gear: the mains ahead of the lower wing, the tailwheel under the rudder post
  const mz = A.noseZ - 2.05, gy = A.bot(mz);
  for (const sx of [1, -1]) { rod(g, V(sx * 0.3, gy + 0.05, mz - 0.1), V(sx * 0.92, 0.3, mz), 0.045, strutM, 0.5); rod(g, V(sx * 0.3, gy + 0.05, mz - 0.75), V(sx * 0.9, 0.32, mz - 0.03), 0.035, strutM, 0.5); wheel(g, sx * 0.95, 0.3, mz, 0.3, 0.13); spat(g, sx * 0.95, 0.3, mz, 0.34, 0.8, RED, IVORY); }
  const tz = A.tailZ + 0.25, tb = A.bot(tz);
  rod(body, V(0, tb + 0.03, tz + 0.1), V(0, tb - 0.38, tz), 0.025, mat(0x333333)); wheel(body, 0, tb - 0.47, tz, 0.09, 0.05, 0x333333);
  for (const sd of [1, -1] as const) decal(body, 'AS-300', 1.05, 0.26, sd * (A.hw(-1.25) + 0.01), (A.top(-1.25) + A.bot(-1.25)) / 2, -1.25, sd, '#9a1f24', 'bold 84px Georgia');
  // re-home the body on the main axle so it pitches about it; resting on the tailwheel: the angle that puts its tyre on the ground
  const py = 0.3, tyreY = tb - 0.47 - 0.09, dz = mz - tz;
  const sitPitch = Math.max(0, Math.atan2(tyreY - 0.0 - 0.0 - (py - 0.3) * 0, dz) - 0.0);
  body.position.set(0, py, mz); body.children.forEach((c) => { c.position.y -= py; c.position.z -= mz; });
  // the sheet draws it sitting on its tailwheel, so the model already has its ground pose: on the ground it stays as drawn, and in the air it
  // pitches nose-down about the main axle (the body's origin) by the sitting angle, to fly level
  let sheet = false;
  useSheetModel('swift', body, [prop.group], (i, m) => { m.position.set(0, -py, -mz); sheet = true; if (i.prop) prop.group.position.set(i.prop.axisX, i.prop.axisY - py, i.prop.z + 0.1 - mz); });
  let spin = 0, sitK = 1;
  return {
    group: g,
    update: (dt, throttle, c, onGround) => {
      spin += dt * (8 + throttle * 170); prop.group.rotation.z = spin;
      (prop.disc.material as THREE.MeshBasicMaterial).opacity = Math.min(0.32, throttle * 0.45);
      if (c) { A.ail[0].rotation.x = c.roll * 0.32; A.ail[1].rotation.x = -c.roll * 0.32; A.elev.rotation.x = -c.pitch * 0.4; A.rud.rotation.y = c.yaw * 0.4; }
      sitK = lerp(sitK, onGround === false ? 0 : 1, dt * 1.6);
      body.rotation.x = sheet ? 0.1 * (1 - sitK) : -sitPitch * sitK;
    },
  };
}

/** the Heron: the light utility helicopter (sheet: "Light utility helicopter, multi-role utility variant", civil utility livery) */
export function makeHeliRig(sheet=true): AircraftRig {
  const g = new THREE.Group(); g.name = 'heli';
  const YEL = 0xe8b820, SLATE = 0x5d6670, ORANGE = 0xe8652a, GLASS = 0x56748a, SKID = 0x30343a;
  const PM = painted(0.32, 0.15);
  const A = airframe({ id: 'heron', maxHalfWidth: 0.96, squareness: (z) => (z > -2.4 ? 2.6 : 2.1), finThick: 0.12, bridge: [[0.7, -0.5]], bridgeBot: [[1.2, -1.0]] }, (p, rel, side) => {
    const z = p.z;
    if (z > 1.55 && rel > -0.05 && rel < 0.6) return Math.abs(p.x) < 0.05 || z < 1.75 ? YEL : GLASS;
    if (z > 2.0 && rel < -0.4 && rel > -0.85 && side < 0.55 && side > 0.12) return GLASS;
    if (side > 0.7 && rel > 0.0 && rel < 0.5 && ((z > 0.35 && z < 1.3) || (z > -0.8 && z < 0.15))) return GLASS;
    if (rel > 0.55 && z < 1.2 && z > -2.6) return SLATE;                                 // the engine and gearbox fairing
    if (Math.abs(rel + 0.18) < 0.06) return ORANGE;
    return YEL;
  }, () => YEL, (p) => (p.y > 2.3 || p.y < 1.75 ? SLATE : YEL), PM);
  mount(g, A);
  for (const s of A.stab) void s;
  const SL = mat(SLATE, 0.4, 0.2);
  const mastZ = 0.1, mastY = A.top(mastZ);
  add(g, new THREE.CylinderGeometry(0.08, 0.11, 0.42, 10), mat(0x34373c, 0.4, 0.6), 0, mastY + 0.12, mastZ);
  add(g, new THREE.CylinderGeometry(0.17, 0.2, 0.5, 12), mat(0x5a4a3a, 0.55, 0.6), 0, A.top(-2.3) - 0.12, -2.45, Math.PI / 2, 0, 0);
  const tz = A.tailZ + 0.45, ty = A.top(tz) + 0.55;
  const tail = new THREE.Group(); tail.position.set(0.2, ty, tz); g.add(tail);
  for (const r of [0, Math.PI / 2]) add(tail, new THREE.BoxGeometry(0.03, 1.7, 0.13), mat(0x2a2d32, 0.5, 0.4), 0, 0, 0, r, 0, 0);
  add(tail, new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10), SL, 0, 0, 0, 0, 0, Math.PI / 2);
  const SK = mat(SKID, 0.45, 0.6);
  for (const sx of [1, -1]) {
    rod(g, V(sx * 1.08, 0.06, -1.35), V(sx * 1.08, 0.06, 1.55), 0.05, SK); rod(g, V(sx * 1.08, 0.06, 1.55), V(sx * 1.08, 0.24, 1.9), 0.05, SK);
    for (const z of [0.95, -0.75]) rod(g, V(sx * 1.08, 0.06, z), V(sx * 0.62, A.bot(z) + 0.08, z), 0.045, SK);
  }
  for (const z of [0.95, -0.75]) rod(g, V(0.62, A.bot(z) + 0.08, z), V(-0.62, A.bot(z) + 0.08, z), 0.045, SK);
  const basket = new THREE.Group(); basket.position.set(-1.45, 0.42, -0.1); g.add(basket);
  add(basket, new THREE.BoxGeometry(0.62, 0.4, 1.6, 3, 2, 8), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.7, wireframe: true }));
  const hz = 0.65, hy = A.top(hz) - 0.25;
  add(g, new THREE.CylinderGeometry(0.1, 0.1, 0.32, 10), mat(0x50555c, 0.4, 0.6), -(A.hw(hz) + 0.08), hy, hz, 0, 0, Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12), mat(0x2b2e33, 0.4, 0.5), 0, A.bot(2.15) - 0.05, 2.15, Math.PI / 2, 0, 0);
  for (const sd of [1, -1] as const) decal(g, 'UTILITY', 1.4, 0.3, sd * (A.hw(-3.0) + 0.01), (A.top(-3.0) + A.bot(-3.0)) / 2, -3.0, sd, '#3a3f45', 'bold 84px Arial');
  const main = new THREE.Group(); main.position.set(0, mastY + 0.36, mastZ); g.add(main);
  add(main, new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), mat(0x7c828a, 0.35, 0.7));
  for (let k = 0; k < 4; k++) {
    const b = new THREE.Group(); b.rotation.y = (k * Math.PI) / 2; main.add(b);
    add(b, new THREE.BoxGeometry(0.3, 0.07, 5.0), mat(0x2b2e33, 0.5, 0.4), 0, 0.02, 2.75);
    add(b, new THREE.BoxGeometry(0.305, 0.075, 0.35), mat(YEL, 0.4, 0.1), 0, 0.02, 5.1);
  }
  const mdisc = add(main, new THREE.CircleGeometry(5.35, 40), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), 0, 0.03, 0, -Math.PI / 2, 0, 0);
  mdisc.castShadow = false;
  g.userData.rotor = main;
  if(sheet) useSheetModel('heron', g, [main], (i) => { if (i.rotor) main.position.y = i.rotor.y + 0.06; });   // the model's own tail rotor stays (static)
  let spin = 0, rpm = 0;
  return {
    group: g,
    update: (dt, throttle) => {
      rpm += ((throttle > 0.01 ? 1 : 0) - rpm) * Math.min(1, dt * 0.4);
      spin += dt * rpm * 38; main.rotation.y = spin; tail.rotation.x = spin * 4;
      (mdisc.material as THREE.MeshBasicMaterial).opacity = rpm * 0.26;
    },
  };
}

export function makePlaneRig(kind: PlaneKind): AircraftRig {
  return kind === 'swift' ? makeSwift() : kind === 'pelican' ? makePelican() : makeSkylark();
}

/** the skydiver: arms out in freefall; the canopy opens above them */
export function makeSkydiverRig(suit = 0xff6a00, canopyColor = 0x2a5aa8): { group: THREE.Group; canopy: THREE.Group; update: (open: number) => void } {
  const g = new THREE.Group(); g.name = 'skydiver';
  const S = mat(suit, 0.7), dark = mat(0x1b1d22, 0.7);
  const body = new THREE.Group(); g.add(body);
  add(body, new THREE.CapsuleGeometry(0.18, 0.55, 4, 10), S, 0, 0, 0, Math.PI / 2, 0, 0);
  add(body, new THREE.SphereGeometry(0.13, 12, 10), dark, 0, 0.05, 0.5);
  for (const sx of [-1, 1]) { add(body, new THREE.CapsuleGeometry(0.05, 0.55, 4, 8), S, sx * 0.42, 0.02, 0.28, 0, 0, Math.PI / 2); add(body, new THREE.CapsuleGeometry(0.07, 0.7, 4, 8), S, sx * 0.16, 0.0, -0.62, Math.PI / 2, 0, sx * 0.15); }
  add(body, new THREE.BoxGeometry(0.32, 0.14, 0.4), dark, 0, 0.18, -0.05);
  const canopy = new THREE.Group(); canopy.position.y = 5; g.add(canopy);
  const cells = 7, w = 8.5;
  for (let k = 0; k < cells; k++) { const x = -w / 2 + (k + 0.5) * (w / cells), arch = 0.6 * (1 - (2 * k / (cells - 1) - 1) ** 2); add(canopy, new THREE.BoxGeometry(w / cells - 0.05, 0.35, 2.8), mat(k % 2 ? canopyColor : 0xf2f2f2, 0.6), x, arch, 0); }
  for (const sx of [-1, 1]) for (const z of [-1.1, 1.1]) add(canopy, new THREE.CylinderGeometry(0.008, 0.008, 5.2, 4), dark, sx * 2.0, -2.6, z * 0.5, z * 0.08, 0, sx * 0.38);
  canopy.visible = false;
  return { group: g, canopy, update: (open) => {
    canopy.visible = open > 0; canopy.scale.setScalar(Math.max(0.05, open));
    body.rotation.x = open > 0 ? -Math.PI / 2 * Math.min(1, open * 1.3) : 0;           // flat and stable in freefall, upright under the canopy
  } };
}
