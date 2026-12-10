import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Code-built models for the airport's populated layer, each one or two merged, vertex-coloured geometries made for InstancedMesh:
 *  - airliners (regional jet, narrow-body, wide-body, freighter): a lathed fuselage with the nose and the up-swept tail cone, swept tapered wings
 *    with dihedral and winglets, tailplane, fin, under-wing engines (rear engines and a T-tail on the regional), window and cockpit bands,
 *    gear. A `base` part (white, greys, glass) and a `livery` part (fin, engine cowls, cheat line) that takes the airline's instance colour;
 *  - ground vehicles: pushback tug, baggage tractor, baggage cart, belt loader, fuel truck, catering truck, follow-me car, shuttle bus;
 *  - a plain car (body takes the instance colour) and a person (shirt takes the instance colour).
 * Nose / front along +z, y up, origin on the ground under the centre.
 */
export type AirlinerKind = 'regional' | 'narrow' | 'wide' | 'cargo';
export interface AirlinerSpec { len: number; dia: number; span: number; sweep: number; root: number; tip: number; finH: number; tailSpan: number; engines: 'wing2' | 'rear2'; engR: number; gearH: number; windows: boolean; ttail: boolean }
export const AIRLINER: Record<AirlinerKind, AirlinerSpec> = {
  regional: { len: 36, dia: 2.7, span: 24.9, sweep: 0.46, root: 4.6, tip: 1.3, finH: 7.5, tailSpan: 8.5, engines: 'rear2', engR: 0.75, gearH: 1.1, windows: true, ttail: true },
  narrow: { len: 37.6, dia: 3.95, span: 35.8, sweep: 0.44, root: 6.6, tip: 1.6, finH: 6.4, tailSpan: 12.4, engines: 'wing2', engR: 1.05, gearH: 1.55, windows: true, ttail: false },
  wide: { len: 62.8, dia: 5.8, span: 60, sweep: 0.5, root: 11, tip: 2.4, finH: 9.5, tailSpan: 19.6, engines: 'wing2', engR: 1.75, gearH: 2.2, windows: true, ttail: false },
  cargo: { len: 62.8, dia: 5.8, span: 60, sweep: 0.5, root: 11, tip: 2.4, finH: 9.5, tailSpan: 19.6, engines: 'wing2', engR: 1.75, gearH: 2.2, windows: false, ttail: false },
};

const C = new THREE.Color();
function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g2 = g.index ? g.toNonIndexed() : g;
  const n = g2.attributes.position.count, a = new Float32Array(n * 3); C.setHex(hex);
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b; }
  g2.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g2.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g2.deleteAttribute(k);
  if (!g2.attributes.normal) g2.computeVertexNormals();
  return g2;
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s?: [number, number, number]): THREE.BufferGeometry => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(...(s ?? [1, 1, 1])));
  return g.applyMatrix4(m);
};
const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => { const g = mergeGeometries(parts, false)!; g.computeBoundingSphere(); return g; };

/** a swept, tapered surface: root chord at the root, `span` out along +x, leading edge swept back by `sweep` (rad), extruded `thick` */
function surface(span: number, root: number, tip: number, sweep: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), back = Math.tan(sweep) * span;
  // in the shape's plane: x = span, y = chord (forward +); rotated so y becomes +z
  s.moveTo(0, root / 2); s.lineTo(span, root / 2 - back); s.lineTo(span, root / 2 - back - tip); s.lineTo(0, -root / 2); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2); g.rotateX(Math.PI / 2);                     // the shape's y (forward) becomes +z, the extrusion becomes the thickness
  return g;
}

export function airlinerGeometry(kind: AirlinerKind): { base: THREE.BufferGeometry; livery: THREE.BufferGeometry; spec: AirlinerSpec } {
  const S = AIRLINER[kind], R = S.dia / 2, L = S.len, yc = S.gearH + R;         // fuselage centre line height
  const WHITE = kind === 'cargo' ? 0xe9eaec : 0xf3f4f6, GREY = 0x9aa1a8, DARK = 0x262c33, GLASS = 0x1d2a36, BELLY = 0xc9ccd0;
  const base: THREE.BufferGeometry[] = [], liv: THREE.BufferGeometry[] = [];
  // fuselage: lathe profile from the tail (z = -L/2) to the nose (+L/2)
  const prof: THREE.Vector2[] = [];
  const noseL = S.dia * 1.7, tailL = S.dia * 2.6;
  for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(Math.max(0.05, R * Math.sin(t * Math.PI / 2) ** 0.8 * (0.25 + 0.75 * t)), -L / 2 + t * tailL)); }
  for (let i = 1; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(R * Math.sqrt(1 - t * t * 0.995), L / 2 - noseL + t * noseL)); }
  const fus = new THREE.LatheGeometry(prof, 20); fus.rotateX(Math.PI / 2);   // the lathe's axis (y, tail to nose) becomes +z
  base.push(at(paint(fus, WHITE), 0, yc, 0));
  // the tail cone sweeps up: a raised wedge on top of the rear fuselage reads as the up-swept tail
  base.push(at(paint(new THREE.BoxGeometry(S.dia * 0.5, R * 0.5, tailL * 0.8), WHITE), 0, yc + R * 0.55, -L / 2 + tailL * 0.45));
  base.push(at(paint(new THREE.BoxGeometry(S.dia * 0.96, R * 0.35, L * 0.55), BELLY), 0, yc - R * 0.8, 0));   // belly fairing
  if (S.windows) for (const sd of [-1, 1]) base.push(at(paint(new THREE.BoxGeometry(0.06, 0.32, L * 0.68), GLASS), sd * R * 0.985, yc + R * 0.28, -L * 0.02));
  for (const sd of [-1, 1]) base.push(at(paint(new THREE.BoxGeometry(0.06, 0.42, 1.5), GLASS), sd * R * 0.62, yc + R * 0.42, L / 2 - noseL * 0.42, 0, sd * 0.5, 0));
  // cheat line / livery band
  for (const sd of [-1, 1]) liv.push(at(paint(new THREE.BoxGeometry(0.05, 0.35, L * 0.72), 0xffffff), sd * R * 0.99, yc - R * 0.08, -L * 0.02));
  // wings (low, at ~45 % from the nose), with dihedral, and winglets
  const wingZ = kind === 'regional' ? -L * 0.06 : L * 0.04, wy = yc - R * 0.62;
  for (const sd of [-1, 1]) {
    const w = surface(S.span / 2 - R * 0.6, S.root, S.tip, S.sweep, Math.max(0.25, S.root * 0.06));
    if (sd < 0) w.scale(-1, 1, 1);
    base.push(at(paint(w, GREY + 0x303030), sd * R * 0.6, wy, wingZ + S.root * 0.5, 0, 0, sd * 0.09));
    const tipZ = wingZ + S.root * 0.5 - Math.tan(S.sweep) * (S.span / 2 - R * 0.6) - S.tip * 0.5, tipY = wy + Math.sin(0.09) * (S.span / 2);
    if (kind !== 'regional') liv.push(at(paint(new THREE.BoxGeometry(0.2, S.dia * 0.55, S.tip * 0.9), 0xffffff), sd * S.span / 2, tipY + S.dia * 0.27, tipZ, -0.35, 0, 0));
    // engines
    if (S.engines === 'wing2') {
      const ex = sd * S.span * 0.17, ez = wingZ + S.root * 0.5 - Math.tan(S.sweep) * S.span * 0.17 + S.engR * 2.2;
      const nac = new THREE.CylinderGeometry(S.engR, S.engR * 0.88, S.engR * 3.6, 16, 1, false); nac.rotateX(Math.PI / 2);
      liv.push(at(paint(nac, 0xffffff), ex, wy - S.engR * 0.85, ez));
      const fan = new THREE.CircleGeometry(S.engR * 0.9, 16);
      base.push(at(paint(fan, DARK), ex, wy - S.engR * 0.85, ez + S.engR * 1.81));
      base.push(at(paint(new THREE.BoxGeometry(0.3, S.engR * 0.9, S.engR * 2.2), GREY), ex, wy - S.engR * 0.1, ez - S.engR * 0.5));   // pylon
    }
  }
  if (S.engines === 'rear2') for (const sd of [-1, 1]) {
    const nac = new THREE.CylinderGeometry(S.engR, S.engR * 0.85, S.engR * 4.2, 14); nac.rotateX(Math.PI / 2);
    liv.push(at(paint(nac, 0xffffff), sd * (R + S.engR * 1.1), yc + R * 0.35, -L * 0.3));
    base.push(at(paint(new THREE.BoxGeometry(S.engR * 1.2, 0.3, S.engR * 2), GREY), sd * (R + S.engR * 0.3), yc + R * 0.35, -L * 0.3));
    base.push(at(paint(new THREE.CircleGeometry(S.engR * 0.85, 14), DARK), sd * (R + S.engR * 1.1), yc + R * 0.35, -L * 0.3 + S.engR * 2.11));
  }
  // tail: fin (livery) and tailplane
  const finRoot = S.finH * 0.95, finTip = S.finH * 0.42;
  const fin = surface(S.finH, finRoot, finTip, 0.68, 0.35); fin.rotateZ(Math.PI / 2);       // span up +y
  liv.push(at(paint(fin, 0xffffff), 0, yc + R * 0.7, -L / 2 + finRoot * 0.75 + 0.6));
  const tpY = S.ttail ? yc + R * 0.7 + S.finH * 0.95 : yc + R * 0.2, tpZ = S.ttail ? -L / 2 + finRoot * 0.55 - Math.tan(0.68) * S.finH : -L / 2 + S.tailSpan * 0.32;
  for (const sd of [-1, 1]) { const tp = surface(S.tailSpan / 2, S.tailSpan * 0.34, S.tailSpan * 0.14, 0.55, 0.22); if (sd < 0) tp.scale(-1, 1, 1); base.push(at(paint(tp, WHITE), sd * (S.ttail ? 0.2 : R * 0.4), tpY, tpZ, 0, 0, sd * 0.06)); }
  // gear: nose and mains with wheels
  const gearMat = 0x50565c, tyre = 0x1b1d20, wr = S.gearH * 0.32;
  const leg = (x: number, z: number, n: number): void => {
    base.push(at(paint(new THREE.CylinderGeometry(0.14 * (S.dia / 4), 0.14 * (S.dia / 4), S.gearH + R * 0.3, 6), gearMat), x, (S.gearH + R * 0.3) / 2, z));
    for (let k = 0; k < n; k++) for (const sd of [-1, 1]) { const w = new THREE.CylinderGeometry(wr, wr, wr * 0.7, 10); w.rotateZ(Math.PI / 2); base.push(at(paint(w, tyre), x + sd * wr * 0.6, wr, z + (k - (n - 1) / 2) * wr * 2.2)); }
  };
  leg(0, L / 2 - noseL - 1.2, 1);
  for (const sd of [-1, 1]) leg(sd * S.span * 0.1, wingZ - S.root * 0.1, kind === 'wide' || kind === 'cargo' ? 2 : 1);
  return { base: merge(base), livery: merge(liv), spec: S };
}

// ---------- ground vehicles ----------
export type GroundKind = 'tug' | 'bagtug' | 'cart' | 'belt' | 'fuel' | 'catering' | 'followme' | 'bus' | 'stairs';
const box = (w: number, h: number, d: number, col: number, x = 0, y = 0, z = 0, rx = 0): THREE.BufferGeometry => at(paint(new THREE.BoxGeometry(w, h, d), col), x, y + h / 2, z, rx);
function wheels(out: THREE.BufferGeometry[], w: number, l: number, r: number): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const g = new THREE.CylinderGeometry(r, r, r * 0.8, 10); g.rotateZ(Math.PI / 2); out.push(at(paint(g, 0x1a1c1f), sx * w / 2, r, sz * l * 0.36)); }
}
export function groundGeometry(kind: GroundKind): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const YEL = 0xf2c230, WHITE = 0xeceeef, GLASS = 0x22303a, GREY = 0x60666c, ORANGE = 0xff7a1a;
  switch (kind) {
    case 'tug': p.push(box(2.9, 1.2, 6.2, YEL, 0, 0.35), box(1.4, 0.9, 1.4, GLASS, 0.5, 1.55, -1.6)); wheels(p, 2.7, 6, 0.55); break;
    case 'bagtug': p.push(box(1.5, 0.9, 2.6, 0xdedede, 0, 0.3), box(1.4, 0.9, 1.0, GLASS, 0, 1.2, -0.5)); wheels(p, 1.4, 2.6, 0.35); break;
    case 'cart': p.push(box(1.5, 0.15, 2.8, GREY, 0, 0.4), box(1.5, 1.2, 2.8, 0x3a6ea5, 0, 0.55), box(1.0, 0.9, 1.6, 0x7a5a3a, 0, 0.6)); wheels(p, 1.4, 2.8, 0.25); break;
    case 'belt': p.push(box(2, 1.1, 5, WHITE, 0, 0.3), box(0.9, 0.25, 8, 0x2b2f33, 0, 2.4, 0.5, -0.32)); wheels(p, 1.9, 5, 0.4); break;
    case 'fuel': p.push(box(2.5, 2.0, 2.4, WHITE, 0, 0.5, 3.2), box(2.5, 2.4, 6.5, 0xd8d8d0, 0, 0.6, -1.4), box(2.4, 0.9, 2.2, GLASS, 0, 1.6, 3.3)); wheels(p, 2.4, 9, 0.55); break;
    case 'catering': p.push(box(2.4, 1.6, 2.2, WHITE, 0, 0.5, 3), box(2.5, 2.8, 5.6, 0xe7e7ea, 0, 2.6, -1.0), box(1.6, 1.8, 0.8, GREY, 0, 0.5, -1)); wheels(p, 2.3, 8, 0.5); break;
    case 'followme': p.push(box(1.9, 1.0, 4.4, YEL, 0, 0.35), box(1.7, 0.6, 2.2, GLASS, 0, 1.35, -0.3), box(1.2, 0.35, 0.8, ORANGE, 0, 1.95, -0.3)); wheels(p, 1.8, 4.4, 0.36); break;
    case 'bus': p.push(box(2.55, 2.6, 12, 0xf4f4f4, 0, 0.45), box(2.6, 0.9, 11.2, GLASS, 0, 1.75), box(2.58, 0.4, 12.02, 0x2f6fb5, 0, 0.75)); wheels(p, 2.4, 12, 0.5); break;
    case 'stairs': p.push(box(2.2, 0.9, 4, WHITE, 0, 0.3), box(1.3, 0.2, 5.5, GREY, 0, 2.2, -1.0, 0.55)); wheels(p, 2.1, 4, 0.35); break;
  }
  return merge(p);
}

/** a plain car: body white (the instance colour tints it), glass and tyres dark */
export function carGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [box(1.8, 0.75, 4.5, 0xffffff, 0, 0.3), box(1.6, 0.6, 2.3, 0xffffff, 0, 1.05, -0.2), box(1.62, 0.45, 2.1, 0x20262c, 0, 1.1, -0.2)];
  wheels(p, 1.7, 4.4, 0.33);
  return merge(p);
}

/** a person 1.75 m tall: shirt white (the instance colour), trousers, skin, hair */
export function personGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  for (const sd of [-1, 1]) p.push(at(paint(new THREE.CylinderGeometry(0.09, 0.08, 0.85, 6), 0x2a2f3a), sd * 0.11, 0.43, 0));
  p.push(at(paint(new THREE.CylinderGeometry(0.2, 0.17, 0.62, 8), 0xffffff), 0, 1.15, 0, 0, 0, 0, [1, 1, 0.65]));
  p.push(at(paint(new THREE.SphereGeometry(0.115, 8, 6), 0xc99a78), 0, 1.6, 0));
  p.push(at(paint(new THREE.SphereGeometry(0.12, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0x2b2019), 0, 1.63, -0.01));
  return merge(p);
}
/** a rolling suitcase, for the travellers */
export function bagGeometry(): THREE.BufferGeometry { return merge([box(0.38, 0.55, 0.24, 0x30343c, 0, 0.06), box(0.03, 0.4, 0.03, 0x888888, 0, 0.6)]); }
