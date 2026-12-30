// What stands in a race team's garage bay: sets of tyres in their warmers, roller cabinets and a tool wall, the timing screens, wheel guns on their hoses, jacks and stands
// round the car's place, gas bottles, and the wheels laid out on the apron for a stop. Everything of every bay on a circuit is joined into three shapes (matt, metal, lit
// screens) with the colours in the points, so a full pit lane costs three draws.
//
// Bay space: x across (-6..6), y up from the floor, z from the lane (-7) to the back wall (7). The car's place (|x| < 1.5, -5 < z < 1.5) is kept clear.
import * as THREE from 'three/webgpu';

const W = 12, D = 14, FLOOR = 0.055;
const NM = new THREE.Matrix3(), V = new THREE.Vector3();
class Coloured {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.Color): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv'), nm = NM.getNormalMatrix(m), v = V, base = this.pos.length / 3, ix = g.index;
    if (ix) for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.col.push(c.r, c.g, c.b); this.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    g.dispose();
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = (n: string, a: number[], k: number): void => { g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); };
    f('position', this.pos, 3); f('normal', this.nor, 3); f('color', this.col, 3); f('uv', this.uv, 2); g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
}

/** a slick's cross-section, turned round its axle (which lies along y): sidewalls that bulge, rounded shoulders, a flat tread */
const TYRE = [[0.235, -0.13], [0.27, -0.148], [0.315, -0.15], [0.338, -0.128], [0.345, -0.09], [0.345, 0.09], [0.338, 0.128], [0.315, 0.15], [0.27, 0.148], [0.235, 0.13]].map(([r, y]) => new THREE.Vector2(r, y));
const TYRE_FAR = [0, 2, 4, 5, 7, 9].map((i) => TYRE[i]);
const C = (h: number): THREE.Color => new THREE.Color(h);
const RUBBER = C(0x17181b), STEEL = C(0xb4b9c0), DARK = C(0x1d2026), WHITE = C(0xe6e7e8), YELLOW = C(0xe8b41c), RED = C(0xb5281e), GREEN = C(0x2f7a4a), CHARCOAL = C(0x33373f), ORANGE = C(0xe2611a);

/** the garage's screens: timing on one, the car's traces on the next, the weather radar on the third */
function screensTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 768; c.height = 144; const g = c.getContext('2d')!; let seed = 7; const r = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  g.fillStyle = '#05080d'; g.fillRect(0, 0, 768, 144); g.font = '700 13px Outfit, sans-serif'; g.textBaseline = 'middle';
  for (let i = 0; i < 8; i++) { const y = 14 + i * 16.5; g.fillStyle = i === 0 ? '#a855f7' : i % 3 === 1 ? '#34d399' : '#facc15'; g.fillRect(8, y - 6, 4, 12); g.fillStyle = '#e8edf4'; g.fillText(`${i + 1}   ${String(2 + Math.floor(r() * 96)).padStart(2, '0')}`, 20, y); g.fillText(i ? `+${(i * 0.31 + r() * 0.3).toFixed(3)}` : `1:${(22 + r() * 9).toFixed(3)}`, 92, y); g.fillStyle = '#7f8b99'; g.fillText(`${(27 + r() * 3).toFixed(1)}  ${(31 + r() * 3).toFixed(1)}`, 170, y); }
  [['#38bdf8', 34], ['#f97316', 76], ['#4ade80', 116]].forEach(([k, y0]) => { g.strokeStyle = k as string; g.lineWidth = 2; g.beginPath(); let v = 0; for (let x = 266; x < 506; x += 4) { v = v * 0.86 + (r() - 0.5) * 13; g.lineTo(x, (y0 as number) + v); } g.stroke(); g.strokeStyle = '#1c2632'; g.lineWidth = 1; g.strokeRect(262, (y0 as number) - 19, 246, 38); });
  for (let i = 1; i < 5; i++) { g.strokeStyle = '#1f4d3a'; g.beginPath(); g.arc(640, 72, i * 16, 0, 7); g.stroke(); } for (let i = 0; i < 26; i++) { const a = r() * 1.6 + 2.6, d = 22 + r() * 40; g.fillStyle = `rgba(${40 + r() * 60},${150 + r() * 90},90,.5)`; g.beginPath(); g.arc(640 + Math.cos(a) * d, 72 + Math.sin(a) * d, 4 + r() * 8, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class PitGear {
  private matt = new Coloured(); private metal = new Coloured(); private lit = new Coloured();
  /** dress one bay. `place` turns a spot in the bay (x, y, z, turn about the upright) into the world; `team` is the team's colour */
  bay(place: (x: number, y: number, z: number, turn?: number) => THREE.Matrix4, team: number, seed: number, full = true): void {
    const N = full ? 26 : 12;                                               // the player's bay is filmed from close by; the others are seen from the lane, through a half-shut door
    const T = C(team), soft = T.clone().lerp(C(0x808080), 0.18), k = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    const put = (to: Coloured, g: THREE.BufferGeometry, c: THREE.Color, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => to.add(g, place(0, 0, 0).multiply(k.compose(new THREE.Vector3(x, y + FLOOR, z), q.setFromEuler(e.set(rx, ry, rz)), one)), c);
    const box = (to: Coloured, w: number, h: number, d: number, c: THREE.Color, x: number, y: number, z: number, ry = 0): void => put(to, new THREE.BoxGeometry(w, h, d), c, x, y, z, 0, ry);
    const rod = (to: Coloured, r: number, len: number, c: THREE.Color, x: number, y: number, z: number, rx = 0, rz = 0, seg = 12): void => put(to, new THREE.CylinderGeometry(r, r, len, seg), c, x, y, z, rx, 0, rz);
    let s = seed * 7919 + 13; const rnd = (): number => ((s = (s * 48271) % 2147483647) & 0xffff) / 0xffff;
    /** a wheel; its axle upright (lying flat), or along x (standing) */
    const wheel = (x: number, y: number, z: number, standing = false, warm = false): void => {
      const rz = standing ? Math.PI / 2 : 0;
      put(this.matt, new THREE.LatheGeometry(full ? TYRE : TYRE_FAR, N), RUBBER, x, y, z, 0, 0, rz);
      if (warm) put(this.matt, new THREE.CylinderGeometry(0.358, 0.358, 0.27, N, 1, true), soft, x, y, z, 0, 0, rz);
      put(this.metal, new THREE.CylinderGeometry(0.238, 0.238, 0.2, N, 1, true), CHARCOAL, x, y, z, 0, 0, rz);
      put(this.metal, new THREE.CylinderGeometry(0.236, 0.2, 0.03, N), CHARCOAL, x, y, z, 0, 0, rz);
      if (full) for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, c = Math.cos(a) * 0.115, d = Math.sin(a) * 0.115, o = 0.062; if (standing) put(this.metal, new THREE.BoxGeometry(0.022, 0.2, 0.05), STEEL, x - o, y + c, z + d, a); else put(this.metal, new THREE.BoxGeometry(0.2, 0.022, 0.05), STEEL, x + c, y + o, z + d, 0, -a); }
      if (full) put(this.metal, new THREE.CylinderGeometry(0.036, 0.036, 0.05, 10), YELLOW, standing ? x - 0.08 : x, standing ? y : y + 0.08, z, 0, 0, rz);
    };
    // the car's place: a dark mat, corner marks and a centre line in the team's colour
    box(this.matt, 2.9, 0.012, 6.0, CHARCOAL, 0, 0.004, -1.7); box(this.matt, 0.06, 0.014, 6.2, T, 0, 0.006, -1.7);
    for (const x of [-1.35, 1.35]) for (const z of [-4.5, 1.1]) { box(this.matt, 0.5, 0.014, 0.07, WHITE, x, 0.007, z); box(this.matt, 0.07, 0.014, 0.5, WHITE, x * 1.17, 0.007, z + (z < 0 ? 0.2 : -0.2)); }
    // the walls: white panels to head height with a band of the team's colour
    for (const x of [-W / 2 + 0.34, W / 2 - 0.34]) { box(this.matt, 0.05, 2.5, D - 0.8, WHITE, x, 1.25, 0); box(this.matt, 0.06, 0.34, D - 0.8, T, x, 2.68, 0); box(this.matt, 0.06, 0.14, D - 0.8, DARK, x, 0.07, 0); }
    // the back wall: roller cabinets under a worktop, tools on their board, and three screens
    const zb = D / 2 - 0.65; box(this.matt, W - 1.4, 2.6, 0.08, CHARCOAL, 0, 1.7, D / 2 - 0.34);
    for (let i = 0; i < 6; i++) {
      const x = -3.75 + i * 1.5; box(this.metal, 1.42, 0.84, 0.6, i % 3 === 1 ? DARK : T, x, 0.52, zb);
      for (let j = 0; j < 4; j++) { box(this.metal, 1.3, 0.012, 0.01, DARK, x, 0.24 + j * 0.19, zb - 0.303); box(this.metal, 0.5, 0.022, 0.03, STEEL, x, 0.36 + j * 0.185, zb - 0.315); }
      for (const o of [-0.55, 0.55]) rod(this.matt, 0.05, 0.06, RUBBER, x + o, 0.05, zb - 0.15, 0, Math.PI / 2, 10);
    }
    box(this.metal, 9.1, 0.045, 0.68, STEEL, 0, 0.965, zb);
    for (let i = 0; i < 26; i++) { const x = -4.3 + i * 0.13 + (i > 12 ? 5.4 : 0), h = 0.16 + rnd() * 0.24; box(this.metal, 0.024 + rnd() * 0.02, h, 0.02, i % 4 ? STEEL : i % 8 ? RED : YELLOW, x, 2.05 - h / 2, D / 2 - 0.4); }
    box(this.matt, 3.5, 0.72, 0.07, DARK, 0, 1.95, D / 2 - 0.42);
    { const g = new THREE.PlaneGeometry(3.38, 0.63); this.lit.add(g, place(0, 1.95 + FLOOR, D / 2 - 0.47, Math.PI), WHITE); }
    for (let i = 0; i < 5; i++) box(this.matt, 0.22 + rnd() * 0.25, 0.12 + rnd() * 0.16, 0.24, [RED, DARK, YELLOW, GREEN, CHARCOAL][i], -3.9 + i * 1.95 + rnd() * 0.3, 1.07, zb + 0.05, rnd() * 0.6);
    // left: the race's tyres, three sets of four in their warmers on a rack
    for (let i = 0; i < 3; i++) { const z = 4.6 - i * 1.0; for (let j = 0; j < 4; j++) wheel(-5.05, 0.27 + j * 0.31, z, false, i > 0 || j < 3); box(this.metal, 0.82, 0.05, 0.82, DARK, -5.05, 0.07, z); }
    // ... and a rail of wets standing on it
    for (let i = 0; i < 4; i++) wheel(-5.1, 0.5, 1.55 - i * 0.78, true); for (const x of [-5.3, -4.9]) rod(this.metal, 0.025, 3.3, STEEL, x, 0.14, 0.38, Math.PI / 2);
    // right: a bench with a laptop, gas bottles on their trolley, fuel churns and a bin
    box(this.metal, 0.75, 0.05, 2.4, STEEL, 5.1, 0.92, 3.6); for (const z of [2.5, 4.7]) for (const x of [4.8, 5.4]) box(this.metal, 0.05, 0.9, 0.05, DARK, x, 0.45, z);
    box(this.matt, 0.26, 0.018, 0.36, DARK, 5.0, 0.955, 3.9); put(this.matt, new THREE.BoxGeometry(0.014, 0.24, 0.36), DARK, 5.17, 1.07, 3.9, 0, 0, -0.3); box(this.matt, 0.3, 0.2, 0.42, RED, 5.12, 1.045, 3.0);
    for (let i = 0; i < 3; i++) { const z = 1.55 - i * 0.29; rod(this.metal, 0.115, 1.3, i ? DARK : GREEN, 5.2, 0.74, z, 0, 0, 16); put(this.metal, new THREE.SphereGeometry(0.115, 14, 7, 0, 7, 0, Math.PI / 2), i ? DARK : GREEN, 5.2, 1.39, z); rod(this.metal, 0.03, 0.12, STEEL, 5.2, 1.54, z); }
    box(this.metal, 0.4, 0.06, 1.0, YELLOW, 5.2, 0.07, 1.26); rod(this.metal, 0.02, 1.0, YELLOW, 5.42, 0.55, 0.78); rod(this.metal, 0.02, 1.0, YELLOW, 5.42, 0.55, 1.74);
    for (let i = 0; i < 2; i++) { rod(this.matt, 0.17, 0.72, i ? WHITE : RED, 5.1, 0.38, 0.1 - i * 0.5, 0, 0, 18); rod(this.metal, 0.05, 0.16, STEEL, 5.1, 0.82, 0.1 - i * 0.5); }
    rod(this.matt, 0.1, 0.5, RED, 5.35, 0.95, -2.2, 0, 0, 14); rod(this.metal, 0.03, 0.1, DARK, 5.35, 1.25, -2.2);                                      // the fire extinguisher on the wall
    // over the car: a beam with two wheel guns on coiled hoses, and light strips
    box(this.metal, W - 1.2, 0.16, 0.16, DARK, 0, 4.55, -2.0); for (const x of [-2.3, 2.3]) { rod(this.metal, 0.16, 0.12, T, x, 4.36, -2.0, 0, Math.PI / 2, 18); if (full) for (let i = 0; i < 9; i++) put(this.matt, new THREE.TorusGeometry(0.075, 0.013, 5, 12), ORANGE, x, 3.0 - i * 0.1, -2.0, Math.PI / 2); rod(this.matt, 0.012, 1.3, ORANGE, x, 3.65, -2.0, 0, 0, 6);
      rod(this.metal, 0.055, 0.24, STEEL, x, 1.98, -2.08, Math.PI / 2); box(this.matt, 0.05, 0.2, 0.06, DARK, x, 1.88, -1.98); }
    // round the car: four axle stands, a low jack at the nose, a creeper board
    for (const x of [-2.0, 2.0]) for (const z of [-3.6, 0.4]) { for (let i = 0; i < 3; i++) { const a = i * 2.094; put(this.metal, new THREE.CylinderGeometry(0.014, 0.018, 0.34, 6), RED, x + Math.cos(a) * 0.07, 0.17, z + Math.sin(a) * 0.07, Math.sin(a) * 0.35, 0, -Math.cos(a) * -0.35); } rod(this.metal, 0.025, 0.2, STEEL, x, 0.4, z); }
    box(this.metal, 0.42, 0.11, 0.95, T, 2.65, 0.12, 1.9, 0.3); rod(this.metal, 0.018, 1.3, STEEL, 2.9, 0.62, 2.75, -0.7); for (const o of [-0.2, 0.2]) rod(this.matt, 0.065, 0.05, RUBBER, 2.65 + o, 0.07, 1.6, 0, Math.PI / 2, 12);
    box(this.matt, 0.5, 0.05, 1.15, DARK, -2.75, 0.1, 1.8, -0.35); box(this.matt, 0.42, 0.06, 0.26, RED, -2.6, 0.15, 2.2, -0.35);
    // on the apron: the next set laid out where the car will stop, two cones and the stop board leaning by the door
    for (const [x, z] of [[-3.4, -6.4], [-2.55, -6.4], [2.55, -6.4], [3.4, -6.4]] as const) wheel(x, 0.155, z);
    for (const x of [-5.3, 5.3]) { put(this.matt, new THREE.ConeGeometry(0.13, 0.5, 16, 1, true), ORANGE, x, 0.29, -7.3); put(this.matt, new THREE.CylinderGeometry(0.078, 0.095, 0.09, 16, 1, true), WHITE, x, 0.33, -7.3); box(this.matt, 0.34, 0.035, 0.34, ORANGE, x, 0.02, -7.3); }
    rod(this.metal, 0.018, 1.9, STEEL, 4.55, 0.95, -5.9, 0.16); put(this.matt, new THREE.CylinderGeometry(0.24, 0.24, 0.02, 26), T, 4.55, 1.95, -5.74, Math.PI / 2 + 0.16); put(this.matt, new THREE.CylinderGeometry(0.17, 0.17, 0.026, 26), WHITE, 4.55, 1.95, -5.74, Math.PI / 2 + 0.16);
  }
  build(): { group: THREE.Group; dispose(): void } {
    const group = new THREE.Group(), tex = screensTexture(); group.name = 'pit-gear';
    const mats = [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.55 }), new THREE.MeshBasicMaterial({ map: tex })];
    [this.matt, this.metal, this.lit].forEach((c, i) => { if (!c.pos.length) return; const m = new THREE.Mesh(c.build(), mats[i]); m.receiveShadow = i < 2; m.castShadow = false; group.add(m); });      // (the bay is roofed: nothing in it throws a sun shadow worth drawing)
    return { group, dispose: () => { for (const o of group.children) (o as THREE.Mesh).geometry.dispose(); for (const m of mats) m.dispose(); tex.dispose(); } };
  }
}
