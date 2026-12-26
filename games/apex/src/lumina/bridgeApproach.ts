// The Lumina Bay Bridge's two approaches (2026-12-25), laid out as a dual carriageway is: right-hand traffic keeps its own side from the city to the deck and
// off it again, so nobody has to cross the other direction.
//   · a concrete median from the landing to the first ordinary junction, three lanes each side of it, a crash cushion and a KEEP RIGHT sign on its nose
//   · the last exit before the bridge is a loop (Halcyon Point Road / Corniche Lookout) that comes back to the road past the median's end: the way round for
//     anyone who does not want the bridge, or who has just come off it
//   · signs over the lanes before the exit, lane arrows, and DO NOT ENTER at the mouth of each deck's outgoing side
import * as THREE from 'three';
import { Buckets, ledMaterial, type V3 } from './geo';
import { BRIDGE } from './plan';
import type { RailSeg, ScenicRoad } from '../scenicRoads';

type Frame = { x: number; y: number; z: number; tx: number; tz: number };
/** the road from the landing outward, sampled by distance */
function walker(r: ScenicRoad): { at(s: number): Frame; len: number } {
  const a = r.xz[0], d0 = Math.min(...[BRIDGE.cp[0], BRIDGE.cp[BRIDGE.cp.length - 1]].map((p) => Math.hypot(p[0] - a[0], p[1] - a[1]))), b = r.xz[r.xz.length - 1], d1 = Math.min(...[BRIDGE.cp[0], BRIDGE.cp[BRIDGE.cp.length - 1]].map((p) => Math.hypot(p[0] - b[0], p[1] - b[1])));
  const P = d0 <= d1 ? r.xz : r.xz.slice().reverse(), Y = d0 <= d1 ? r.y : r.y.slice().reverse(), s = [0];
  for (let i = 1; i < P.length; i++) s.push(s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const pos = (q: number): [number, number, number] => { let i = 0; while (i < s.length - 2 && s[i + 1] < q) i++; const t = Math.max(0, Math.min(1, (q - s[i]) / (s[i + 1] - s[i] || 1))); return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, Y[i] + (Y[i + 1] - Y[i]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; };
  return { len: s[s.length - 1], at: (q) => { const p = pos(q), a2 = pos(q - 3), b2 = pos(q + 3), l = Math.hypot(b2[0] - a2[0], b2[2] - a2[2]) || 1; return { x: p[0], y: p[1], z: p[2], tx: (b2[0] - a2[0]) / l, tz: (b2[2] - a2[2]) / l }; } };
}
interface Panel { text: string[]; arrow?: 'up' | 'exit' | 'none'; hue?: string }
function signTexture(p: Panel, w: number, h: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const g = c.getContext('2d')!, H = c.height;
  g.fillStyle = p.hue ?? '#0b5a3c'; g.fillRect(0, 0, 1024, H); g.strokeStyle = '#eef4ee'; g.lineWidth = 12; g.beginPath(); g.roundRect(14, 14, 996, H - 28, 34); g.stroke();
  const n = p.text.length, area = p.arrow === 'up' ? H * 0.68 : H - 40, size = Math.min(area / n * 0.72, 150); g.fillStyle = '#f4f8f4'; g.textAlign = 'center'; g.textBaseline = 'middle';
  p.text.forEach((t, i) => { let f = size; g.font = `600 ${f}px "Arial Narrow", Arial, sans-serif`; const m = g.measureText(t).width, max = p.arrow === 'exit' ? 760 : 940; if (m > max) f *= max / m; g.font = `600 ${f}px "Arial Narrow", Arial, sans-serif`; g.fillText(t, p.arrow === 'exit' ? 420 : 512, 26 + area * (i + 0.5) / n); });
  const arrow = (x: number, y: number, s: number, a: number): void => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.62, -s * 0.2); g.lineTo(s * 0.2, -s * 0.2); g.lineTo(s * 0.2, s); g.lineTo(-s * 0.2, s); g.lineTo(-s * 0.2, -s * 0.2); g.lineTo(-s * 0.62, -s * 0.2); g.fill(); g.restore(); };
  if (p.arrow === 'up') for (const x of [190, 512, 834]) arrow(x, H - 26 - H * 0.12, H * 0.11, 0); if (p.arrow === 'exit') arrow(900, H / 2, H * 0.3, Math.PI / 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** a painted arrow, pointing along +z, 4 m long */
function arrowGeo(): THREE.BufferGeometry { const s = new THREE.Shape(); s.moveTo(0, 2.2); s.lineTo(0.55, 0.7); s.lineTo(0.14, 0.7); s.lineTo(0.14, -2.2); s.lineTo(-0.14, -2.2); s.lineTo(-0.14, 0.7); s.lineTo(-0.55, 0.7); const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2); g.scale(1, -1, 1); return g; }

export interface BridgeApproach { group: THREE.Group; rails: RailSeg[]; lamps: { x: number; y: number; z: number; r: number; g: number; b: number; range: number }[]; solids: { x: number; z: number; hw: number; hd: number; rot: number }[]; update(night: number): void }

export function buildBridgeApproaches(roads: ScenicRoad[]): BridgeApproach {
  const group = new THREE.Group(); group.name = 'lumina-bridge-approaches';
  const bk = new Buckets(), rails: RailSeg[] = [], lamps: BridgeApproach['lamps'] = [], solids: BridgeApproach['solids'] = [], faces: THREE.MeshStandardMaterial[] = [];
  const panel = (p: Panel, w: number, h: number, x: number, y: number, z: number, yaw: number): void => { const t = signTexture(p, w, h), m = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0, roughness: 0.5 }); faces.push(m); const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.y = yaw; q.name = 'lumina-sign'; group.add(q); bk.box('steel', [x - Math.sin(yaw) * 0.09, y, z - Math.cos(yaw) * 0.09], w + 0.1, h + 0.1, 0.1, yaw, 0x8d949b); };
  const UP = 0.19;                                                                     // paint: just over the street ribbon (0.18)
  for (const E of [{ road: 'Bayfront Drive', len: BRIDGE.medianN, exit: 'HALCYON POINT', on: ['LUMINA CENTRE', 'BAYFRONT'], half: 11 }, { road: 'Corniche Lumen', len: BRIDGE.medianS, exit: 'CORNICHE LOOKOUT', on: ['PORT LUMEN', 'LUMINA CENTRE'], half: 11 }]) {
    const r = roads.find((q) => q.name === E.road); if (!r) continue; const W = walker(r);
    /** `lat` to the right of someone driving away from the bridge */
    const at = (s: number, lat: number, up: number): V3 => { const f = W.at(s); return [f.x - f.tz * lat, f.y + up, f.z + f.tx * lat]; };
    const line = (a: number, b: number, l0: (s: number) => number, w: number, hex: number, dash?: [number, number], step = 4): void => { for (let s = a; s < b;) { const e = dash ? Math.min(b, s + dash[0]) : b, A: V3[] = [], B: V3[] = []; for (let q = s; q < e; q += step) { A.push(at(q, l0(q) + w / 2, UP)); B.push(at(q, l0(q) - w / 2, UP)); } A.push(at(e, l0(e) + w / 2, UP)); B.push(at(e, l0(e) - w / 2, UP)); bk.strip('paint', A, B, 10, A.map(() => hex)); s = dash ? e + dash[1] : b; } };
    // the median: a kerbed base 0.9 m wide with a concrete safety barrier on it
    const S: number[] = []; for (let s = 0; s <= E.len; s += 4) S.push(s);
    const prof: [number, number][] = [[0.45, 0.1], [0.45, 0.3], [0.3, 0.32], [0.17, 0.62], [0.12, 1.02]];
    for (const e of [1, -1]) for (let k = 0; k + 1 < prof.length; k++) { const lo = S.map((s) => at(s, e * prof[k][0], prof[k][1])), hi = S.map((s) => at(s, e * prof[k + 1][0], prof[k + 1][1])); bk.strip('concrete', e > 0 ? lo : hi, e > 0 ? hi : lo, 4); }
    bk.strip('concrete', S.map((s) => at(s, 0.12, 1.02)), S.map((s) => at(s, -0.12, 1.02)), 4);
    for (let k = 0; k + 1 < S.length; k++) for (const e of [1, -1]) { const a = at(S[k], e * 0.45, 0.18), b = at(S[k + 1], e * 0.45, 0.18), f = W.at(S[k]); rails.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], y: (a[1] + b[1]) / 2, ox: f.tz * e, oz: -f.tx * e }); }
    // its nose: a crash cushion striped yellow and black, a hatched wedge before it, KEEP RIGHT over it
    const n = W.at(E.len), yawOut = Math.atan2(n.tx, n.tz);
    for (let k = 0; k < 5; k++) { const p = at(E.len + 0.6 + k * 0.95, 0, 0.62); bk.box('concrete', p, 0.95 - k * 0.07, 0.95, 0.9, yawOut, k % 2 ? 0x1b1c1e : 0xf0b400); }
    { const p = at(E.len + 2.6, 0, 0); solids.push({ x: p[0], z: p[2], hw: 0.5, hd: 2.4, rot: yawOut }); bk.beam('steel', at(E.len + 0.2, 0, 0.9), at(E.len + 0.2, 0, 3.6), 0.09); const q = at(E.len + 0.35, 0, 3.0); panel({ text: ['KEEP', 'RIGHT'], hue: '#1f2329' }, 0.9, 1.1, q[0], q[1], q[2], yawOut); }
    for (let k = 0; k < 7; k++) { const s = E.len + 7 + k * 4, w = 0.9 * (1 - k / 7.5), a = at(s, w, UP), b = at(s + 1.6, -w, UP), c = at(s + 2.4, -w, UP), d = at(s + 0.8, w, UP); bk.strip('paint', [a, d], [b, c], 10, [0xe8b51c, 0xe8b51c]); }
    line(E.len + 6, E.len + 36, (s) => 0.95 * (1 - (s - E.len - 6) / 30) + 0.12, 0.12, 0xe8b51c); line(E.len + 6, E.len + 36, (s) => -0.95 * (1 - (s - E.len - 6) / 30) - 0.12, 0.12, 0xe8b51c);
    // lanes: a yellow line beside the median, two dashed lines, an arrow in each lane; past the nose the outer lane ends in a merge
    for (const e of [1, -1]) {
      line(0, E.len, () => e * 0.68, 0.12, 0xe8b51c); for (const l of [4.05, 7.5]) line(2, E.len - 6, () => e * l, 0.12, 0xf0f0ee, [3, 9]); line(0, E.len - 4, () => e * (E.half - 0.35), 0.12, 0xf0f0ee, [E.len, 1]);
      for (const s0 of [46, E.len - 60]) for (const l of [2.35, 5.75, 9.2]) { const f = W.at(s0), p = at(s0, e * l, UP + 0.004), g = arrowGeo(); g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(f.tx * e, f.tz * e)).setPosition(p[0], p[1], p[2])); bk.add('paint', g, 0xf0f0ee); }
    }
    // twin-armed lamps down the median
    for (let s = 14; s < E.len - 6; s += 34) { const b = at(s, 0, 1), t = at(s, 0, 10.4); bk.beam('steel', b, t, 0.17); for (const e of [1, -1]) { const h = at(s, e * 2.6, 10.8); bk.beam('steel', t, h, 0.11); bk.box('lamp', [h[0], h[1] - 0.1, h[2]], 0.62, 0.1, 0.34, yawOut, 0xffe2b8); lamps.push({ x: h[0], y: h[1] - 0.3, z: h[2], r: 1, g: 0.84, b: 0.62, range: 28 }); } }
    // gantries. Towards the bridge, before the exit: which lanes go on, where the last exit is. Coming off it: where the road goes, how to turn round
    const gantry = (s: number, side: 1 | -1, ps: Panel[], toBridge: boolean): void => {
      const f = W.at(s), yaw = Math.atan2(f.tx, f.tz) + (toBridge ? 0 : Math.PI), out = at(s, side * (E.half + 1.3), 0), wide = E.half - 0.6;
      bk.box('concrete', [out[0], out[1] + 0.4, out[2]], 0.9, 1.1, 0.9, yaw); bk.beam('steel', [out[0], out[1], out[2]], [out[0], out[1] + 8.2, out[2]], 0.38, 0.38); const inn = at(s, side * 0.9, 8.0), o2 = at(s, side * (E.half + 1.3), 8.0), i2: V3 = [inn[0], inn[1] - 1.5, inn[2]], o3: V3 = [o2[0], o2[1] - 1.5, o2[2]];
      bk.beam('steel', o2, inn, 0.24); bk.beam('steel', o3, i2, 0.24); for (let k = 0; k < 6; k++) { const a = k / 6, b = (k + 1) / 6, L = (t: number, y: number): V3 => [o2[0] + (inn[0] - o2[0]) * t, o2[1] + (inn[1] - o2[1]) * t - y, o2[2] + (inn[2] - o2[2]) * t]; bk.beam('steel', L(a, k % 2 ? 0 : 1.5), L(b, k % 2 ? 1.5 : 0), 0.1); }
      solids.push({ x: out[0], z: out[2], hw: 0.45, hd: 0.45, rot: yaw });
      const w = wide / ps.length - 0.3; ps.forEach((p, k) => { const c = at(s, side * (0.9 + (k + 0.5) * wide / ps.length), 7.3); panel(p, w, 2.5, c[0] + Math.sin(yaw) * 0.3, c[1], c[2] + Math.cos(yaw) * 0.3, yaw); });
    };
    gantry(E.len + 46, -1, [{ text: ['LUMINA BAY BRIDGE'], arrow: 'up' }, { text: [E.exit, 'LAST EXIT'], arrow: 'exit' }], true);
    gantry(E.len - 78, 1, [{ text: E.on, arrow: 'up' }, { text: ['U-TURN', E.exit], hue: '#0b3f7a' }], false);
    // DO NOT ENTER both sides of the deck that only comes out
    for (const l of [0.9, E.half + 0.7]) { const p = at(9, l, 2.4), f = W.at(9), yaw = Math.atan2(f.tx, f.tz); if (l > 1) bk.beam('steel', at(9, l, 0), at(9, l, 3), 0.08); else bk.beam('steel', at(9, 0, 1), at(9, 0, 2.6), 0.08); panel({ text: ['DO NOT', 'ENTER'], hue: '#b3141c' }, 0.95, 0.95, p[0] - (l < 1 ? 0 : 0), p[1], p[2], yaw); }
  }
  const lamp = ledMaterial(), mats = { steel: new THREE.MeshStandardMaterial({ color: 0xaab0b6, vertexColors: true, roughness: 0.42, metalness: 0.6 }), concrete: new THREE.MeshStandardMaterial({ color: 0xc9c6be, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -6 }), lamp };
  bk.build(group, mats, { steel: true, concrete: true });
  return { group, rails, lamps, solids, update: (night) => { const k = Math.max(0, Math.min(1, (night - 0.15) / 0.5)); lamp.color.setScalar(0.15 + k * 3); for (const m of faces) m.emissiveIntensity = 0.02 + k * 0.42; } };
}
