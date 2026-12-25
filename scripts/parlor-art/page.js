import * as THREE from 'three';
import { Tracer, buildScene, toCanvas, TEX } from './tracer.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as M from './models.js';
import { rooms } from './rooms.js';

const lin = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const brass = { color: [.83, .56, .22], rough: .22, metal: 1 };
const MAT = {
  w: { color: lin('#e3bd83'), color2: lin('#c18d4c'), rough: .16, coat: 1.1, tex: TEX.wood, scale: 1.7 },
  b: { color: lin('#3a1f17'), color2: lin('#120908'), rough: .14, coat: 1.7, tex: TEX.wood, scale: 1.7 },
  R: { color: lin('#8f0f18'), color2: lin('#d25a48'), rough: .13, coat: 1.4, tex: TEX.marble, scale: 2.6 },
  B: { color: lin('#0b0c10'), color2: lin('#6d675a'), rough: .12, coat: 1.6, tex: TEX.marble, scale: 2.1 },
};
const plane = y => new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2).translate(0, y, 0);
const deg = Math.PI / 180;
const dir = (elev, az = 0, d = 20) => [Math.sin(az * deg) * Math.cos(elev * deg) * d, Math.sin(elev * deg) * d, Math.cos(az * deg) * Math.cos(elev * deg) * d];
let T; const tracer = () => (T ??= new Tracer());

/** Sprite with alpha and its own soft shadow. `at` = world point at the image centre. */
async function sprite(parts, { w, h, halfW, elev, at, spp, exposure = 1, floor = 0, shadow = .92, env = 1 }) {
  const cam = { w, h, halfW, spp, ortho: true, at, pos: dir(elev).map((v, i) => v + at[i]), env, catcherY: floor - .0005, bounces: 6 };
  const ground = { geo: plane(floor - .001), mat: { color: [.5, .5, .5], coat: 0 } };
  const sc = buildScene([...parts, ground]), bare = buildScene([ground]);
  const A = await tracer().render(sc, { ...cam, mode: 0 }), S = await tracer().render(sc, { ...cam, mode: 1 }), F = await tracer().render(bare, { ...cam, mode: 1, spp: 64 });
  let f = 0; for (let i = 0; i < w * h; i++) f += F[i * 4]; f /= w * h;
  // Shadows are soft, so a small blur (over the floor only) clears the last of the grain.
  const bl = (src, dx) => { const o = new Float32Array(src.length), R = 5; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0, b = 0; for (let k = -R; k <= R; k++) { const X = dx ? x + k : x, Y = dx ? y : y + k; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const g = Math.exp(-k * k / 9), j = (Y * w + X) * 4; a += src[j] * g; b += src[j + 3] * g; } const j = (y * w + x) * 4; o[j] = a; o[j + 3] = b; } return o; };
  const S2 = bl(bl(S, true), false);
  return toCanvas(w, h, i => { const cov = A[i * 4 + 3], free = S2[i * 4 + 3], sh = free > .004 ? Math.max(0, 1 - S2[i * 4] / free / f) : 0; const x = i % w, y = (i / w) | 0, edge = Math.min(1, Math.min(x, w - 1 - x, y, h - 1 - y) / (w * .06)); const sa = (1 - cov) * Math.min(1, Math.max(0, sh - .03) * 1.03) * shadow * edge, al = cov + sa; return al > .002 ? [A[i * 4] / al, A[i * 4 + 1] / al, A[i * 4 + 2] / al, al] : [0, 0, 0, 0]; }, exposure);
}
const mats = (o, m) => [...o.body.map(geo => ({ geo, mat: m })), ...o.trim.map(geo => ({ geo, mat: brass }))];

export const jobs = {
  /** Sprite covers 1.7 squares wide; the square's centre sits 23.5% up from the bottom edge. */
  async chess({ key, px = 150, spp = 300, elev = 40 }) {
    const [c, t] = key, p = M.chessPiece(t), W = 1.7, w = Math.round(W * px), h = Math.round(1.9 * px);
    const parts = mats(p, MAT[c]); const ry = t === 'n' ? 206 : t === 'b' ? 200 : t === 'k' ? 0 : 0;
    for (const q of parts) q.geo = q.geo.clone().rotateY(ry * deg);
    const up = 1.9 / 2 - 1.9 * .235; // world distance along the screen's up axis from base to image centre
    return sprite(parts, { w, h, halfW: W / 2, elev, spp, at: [0, up * Math.cos(elev * deg), -up * Math.sin(elev * deg)], exposure: c === 'w' ? .62 : 1.1 });
  },
  async checker({ key, px = 150, spp = 300, elev = 52 }) {
    const col = key[0], p = M.checker(key[1] === 'k'), W = 1.4, w = Math.round(W * px), h = Math.round(1.4 * px), parts = mats(p, MAT[col]);
    return sprite(parts, { w, h, halfW: W / 2, elev, spp, at: [0, .08, 0], exposure: col === 'R' ? .95 : 1.05 });
  },
  /** Board seen by the same camera as its pieces. Playing area is exactly 8 squares; the frame adds `rim` each side. */
  async board({ kind, w = 1240, spp = 260, elev = 55 }) {
    const rim = .62, side = 8 + rim * 2, stone = kind === 'checkers';
    const W = side + .5, k = Math.sin(elev * deg), h = Math.round(w * (side * k + .85) / W);
    const top = M.slab(8, 8, .1, .01, .004).translate(4, -.1, 4);
    const frameMat = stone ? { color: lin('#2b1a12'), color2: lin('#0e0705'), rough: .12, coat: 1.6, tex: TEX.wood, scale: .8 } : { color: lin('#5a2f18'), color2: lin('#241008'), rough: .13, coat: 1.5, tex: TEX.wood, scale: .8 };
    const sq = stone ? { color: lin('#e4d6b8'), color2: lin('#123528'), rough: .1, coat: 1.2, tex: TEX.stone } : { color: lin('#e2bb82'), color2: lin('#8a4f2a'), rough: .16, coat: 1.1, tex: TEX.chess };
    const parts = [{ geo: top, mat: sq }];
    // Four mitred frame rails with a rounded moulding.
    const s = new THREE.Shape(); s.moveTo(0, -.42); s.lineTo(rim, -.42); s.lineTo(rim, -.10); s.quadraticCurveTo(rim, .055, rim - .16, .055); s.lineTo(.17, .055); s.quadraticCurveTo(.10, .055, .10, .02); s.lineTo(.0, .012); s.closePath();
    for (let i = 0; i < 4; i++) {
      const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 16 }), p = g.attributes.position; // extrude along z, then mitre
      for (let v = 0; v < p.count; v++) { const o = p.getX(v), z = p.getZ(v); p.setXYZ(v, (z * 2 - 1) * (4 + o), p.getY(v), 4 + o); }
      
      parts.push({ geo: crease(flip(g.index ? g.toNonIndexed() : g)).rotateY(i * Math.PI / 2).translate(4, 0, 4), mat: frameMat });
    }
    // Brass inlay line around the squares and one in the frame.
    for (const [o, t, y] of [[.055, .045, .018], [.40, .022, .057]]) for (let i = 0; i < 4; i++) parts.push({ geo: new THREE.BoxGeometry(8 + o * 2 + t, .02, t).translate(0, y, 4 + o).rotateY(i * Math.PI / 2).translate(4, 0, 4), mat: brass });
    const at = [4, -.15, 4]; const c = await sprite(parts, { w, h, halfW: W / 2, elev, spp, at, floor: -.42, env: 3, exposure: stone ? .62 : .6 });
    // Where the 8×8 area lands in the image, as fractions.
    const ppu = w / W, cx = w / 2, cy = h / 2 - (.15) * Math.cos(elev * deg) * ppu;
    c.meta = { left: (cx - 4 * ppu) / w, top: (cy - 4 * k * ppu) / h, width: 8 * ppu / w, height: 8 * k * ppu / h, ratio: w / h };
    return c;
  },
  /** One domino face up, seen from straight above; cut into halves by the driver. */
  async domino({ a, b, px = 132, spp = 220, flat = false }) {
    const d = M.domino(a, b), iv = { color: lin('#f1e4c8'), rough: .2, coat: 1.1, tex: TEX.ivory }, ink = { color: lin('#17110d'), rough: .3, coat: 1 };
    let parts = [...d.body.map(geo => ({ geo, mat: iv })), ...d.bowls.map(geo => ({ geo, mat: ink })), { geo: d.bar, mat: { color: lin('#5b4630'), rough: .5 } }, { geo: d.spinner, mat: brass }];
    if (flat) parts = parts.map(p => ({ ...p, geo: p.geo.clone().rotateY(Math.PI / 2) }));
    const w = Math.round((flat ? 2 : 1) * px), h = Math.round((flat ? 1 : 2) * px), sc = buildScene([...parts, { geo: plane(-.001), mat: { color: [.01, .01, .01], coat: 0 } }]);
    const A = await tracer().render(sc, { w, h, halfW: flat ? 1 : .5, spp, ortho: true, at: [0, 0, 0], pos: [0, 20, .02], env: 1, mode: 0, catcherY: 0 });
    return toCanvas(w, h, i => { const c = A[i * 4 + 3]; return c > .003 ? [A[i * 4] / c, A[i * 4 + 1] / c, A[i * 4 + 2] / c, c] : [0, 0, 0, 0]; }, .62);
  },
  /** Flat-lit timber for table rails; tinted per venue in CSS. */
  async timber({ w = 1000, h = 700, spp = 24 }) {
    const sc = buildScene([{ geo: plane(0), mat: { color: lin('#8d5a36'), color2: lin('#3f2012'), rough: .3, coat: .0, tex: TEX.wood, scale: .55 } }]);
    const A = await tracer().render(sc, { w, h, halfW: 4, spp, ortho: true, at: [0, 0, 0], pos: [0, 20, .02], env: 3 });
    return toCanvas(w, h, i => [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], 1], .55);
  },
  async room({ kind, w = 1600, h = 1000, spp = 500 }) {
    const r = rooms[kind]({ brass, lin, TEX, M, THREE }); const sc = buildScene(r.parts);
    const A = await tracer().render(sc, { w, h, spp, bounces: 6, env: 2, mode: 2, ...r.cam, lights: r.lights });
    return toCanvas(w, h, i => [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], 1], r.exposure ?? 1);
  },
};
function crease(g) { return toCreasedNormals(g, .5); }
function flip(g) { const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)); p.setXYZ(i + 1, x, y, z); } g.computeVertexNormals(); return g; }
window.runJob = async (name, o) => { const c = await jobs[name](o); return { png: c.toDataURL('image/png'), meta: c.meta ?? null }; };
window.ready = true;
