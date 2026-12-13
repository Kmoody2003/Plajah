// Ships and boats built in code: a lofted hull (stations from stern to bow, a flat-bottomed Japanese section with
// flaring sides, sheer rising to a tall raked bow and a broad transom) and the fittings of each kind on it.
//
//   wakō   a raiders' sekibune: dark tarred hull, a deck walled with tateita shield boards, a deckhouse (yagura)
//          aft, a straw-mat sail on a single mast, sweeps out of the oar ports, Hachiman banners at the stern.
//   kobune a fishing boat: bare cedar, a low gunwale, a mast with its sail furled, nets, baskets, a fire basket
//          (isaribi) at the bow for night fishing, a mat shelter aft.
//
// A Ship floats on core/ocean.ts (core/buoyancy.ts Floater), sails a course, leaves a wake (core/wake.ts), and is
// boardable: its deck and bulwarks are a moving collider (core/collision.ts Mover), so Haru, his companions and the
// crew walk and fight on it while it heaves. It burns (char on the hull, the sail eaten by fire, flames over the
// deck) and goes down (lists, settles, breaks up into floating debris).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, positionLocal, uv, vec3, float, sin, time, mix, smoothstep, step, mx_noise_float, color } from 'three/tsl';
import { Floater } from './core/buoyancy';
import { Mover } from './core/collision';
import type { Ocean } from './core/ocean';
import type { Wake } from './core/wake';
import { uvMaterial, sheetMaterial } from './core/materials';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface HullSpec {
  len: number; beam: number;
  /** Keel to sheer amidships. */
  depth: number;
  /** Keel below the waterline. */
  draft: number;
  /** How far the sheer rises at the bow and at the stern (above amidships). */
  sheerBow: number; sheerStern: number;
  /** Stern half-width as a fraction of the beam (0 pointed … 0.85 a wide transom). */
  transom: number;
  /** The stem's forward rake at the sheer (m). */
  rake: number;
  /** How far the keel rises toward the bow (m). */
  rocker: number;
  stations?: number;
}

const GIRTH: [number, number][] = [[0, 0], [0.5, 0], [0.78, 0.05], [0.93, 0.22], [0.99, 0.55], [1.02, 1]];
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The hull's shape at station u (0 stern … 1 bow): half-width, keel and sheer heights (y up from the waterline). */
export function hullStation(h: HullSpec, u: number) {
  const hw = u > 0.5 ? (h.beam / 2) * (1 - Math.pow((u - 0.5) / 0.5, 2.1)) : (h.beam / 2) * (h.transom + (1 - h.transom) * (1 - Math.pow((0.5 - u) / 0.5, 2.6)));
  const keel = -h.draft + h.rocker * Math.pow(ss(0.62, 1, u), 1.4) + 0.12 * h.draft * ss(0.18, 0, u);
  const sheer = h.depth - h.draft + h.sheerBow * Math.pow(ss(0.5, 1, u), 1.5) + h.sheerStern * Math.pow(ss(0.42, 0, u), 1.6);
  const z = -h.len / 2 + u * h.len;
  return { hw: Math.max(0.02, hw), keel, sheer, z };
}

/** The outside of the hull (both sides, the transom), uv in metres (u along, v round the girth). */
export function hullGeometry(h: HullSpec) {
  const S = h.stations ?? 26, G = GIRTH.length;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  const rowLen = G * 2;
  for (let i = 0; i <= S; i++) {
    const u = i / S, st = hullStation(h, u);
    const raked = ss(0.82, 1, u) * h.rake;
    const row: [number, number, number][] = [];
    for (let k = G - 1; k >= 0; k--) { const [gx, gy] = GIRTH[k]; row.push([gx * st.hw, st.keel + gy * (st.sheer - st.keel), st.z + gy * gy * raked]); }
    for (let k = 0; k < G; k++) { const [gx, gy] = GIRTH[k]; row.push([-gx * st.hw, st.keel + gy * (st.sheer - st.keel), st.z + gy * gy * raked]); }
    // the girth position (v) in metres, measured round from the port sheer
    let v = 0;
    row.forEach((p, k) => { if (k) v += Math.hypot(p[0] - row[k - 1][0], p[1] - row[k - 1][1]); pos.push(...p); uvs.push(st.z * 0.5, v * 0.5); });
  }
  for (let i = 0; i < S; i++) for (let k = 0; k < rowLen - 1; k++) {
    const a = i * rowLen + k, b = a + rowLen;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // the transom: a fan across the stern
  const base = pos.length / 3, st0 = hullStation(h, 0);
  pos.push(0, (st0.keel + st0.sheer) / 2, st0.z); uvs.push(0, 0);
  for (let k = 0; k < rowLen; k++) { pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); uvs.push(pos[k * 3] * 0.5, pos[k * 3 + 1] * 0.5); }
  for (let k = 0; k < rowLen - 1; k++) idx.push(base, base + 1 + k + 1, base + 1 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A deck laid inside the hull at `below` under the sheer, from station u0 to u1 (uv in metres along the planks). */
export function deckGeometry(h: HullSpec, below: number, u0 = 0.02, u1 = 0.93, inset = 0.94) {
  const S = 22, pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i <= S; i++) {
    const u = u0 + (u1 - u0) * (i / S), st = hullStation(h, u), y = st.sheer - below;
    // the hull's width at the deck's height
    const gy = (y - st.keel) / Math.max(0.01, st.sheer - st.keel);
    const w = st.hw * Math.min(1, 0.93 + 0.07 * gy) * inset;
    pos.push(w, y, st.z, -w, y, st.z); uvs.push(w * 0.5, st.z * 0.5, -w * 0.5, st.z * 0.5);
  }
  for (let i = 0; i < S; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ── Shared materials and textures ─────────────────────────────────────────────────────────────────────
let _shared: ReturnType<typeof makeShared> | null = null;
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function makeShared() {
  // Hachiman Daibosatsu: the war god's name the wakō flew on their banners
  const banner = canvasTex(64, 384, (g) => {
    g.fillStyle = '#e8e0cc'; g.fillRect(0, 0, 64, 384);
    g.fillStyle = '#141010'; g.fillRect(0, 0, 64, 26);
    g.font = 'bold 50px serif'; g.textAlign = 'center';
    ['八', '幡', '大', '菩', '薩'].forEach((ch, i) => g.fillText(ch, 32, 82 + i * 62));
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(80,60,40,${Math.random() * 0.08})`; g.fillRect(Math.random() * 64, Math.random() * 384, 2, 2); }
  });
  const blackFlag = canvasTex(128, 96, (g) => {
    g.fillStyle = '#121010'; g.fillRect(0, 0, 128, 96);
    g.strokeStyle = '#cfc6b0'; g.lineWidth = 5; g.beginPath(); g.arc(64, 48, 26, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(42, 48); g.lineTo(86, 48); g.moveTo(64, 26); g.lineTo(64, 70); g.stroke();
  });
  // straw matting for the sail: woven bands with darker seams, weathered
  const mat = canvasTex(128, 128, (g) => {
    g.fillStyle = '#9d8a62'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 4) { g.fillStyle = y % 8 ? 'rgba(60,46,26,0.25)' : 'rgba(190,170,120,0.25)'; g.fillRect(0, y, 128, 2); }
    for (let x = 0; x < 128; x += 32) { g.fillStyle = 'rgba(40,30,18,0.5)'; g.fillRect(x, 0, 2, 128); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(40,30,20,${Math.random() * 0.25})`; g.fillRect(Math.random() * 128, Math.random() * 128, 3, 1); }
  });
  mat.wrapS = mat.wrapT = THREE.RepeatWrapping;
  const lantern = new THREE.MeshStandardNodeMaterial({ color: 0xd8c39a, roughness: 0.8, emissive: new THREE.Color(0xff9a48), emissiveIntensity: 2.2 });
  const rope = new THREE.MeshStandardNodeMaterial({ color: 0x8a7552, roughness: 1 });
  const iron = new THREE.MeshStandardNodeMaterial({ color: 0x2a2624, roughness: 0.55, metalness: 0.6 });
  const straw = new THREE.MeshStandardNodeMaterial({ color: 0xb59a5e, roughness: 1 });
  const net = new THREE.MeshStandardNodeMaterial({ color: 0x4d4636, roughness: 1 });
  const ember = new THREE.MeshStandardNodeMaterial({ color: 0x3a2a20, roughness: 0.9, emissive: new THREE.Color(0xff6a20), emissiveIntensity: 3 });
  const bannerMat = new THREE.MeshStandardNodeMaterial({ map: banner, roughness: 0.95, side: THREE.DoubleSide });
  const flagMat = new THREE.MeshStandardNodeMaterial({ map: blackFlag, roughness: 0.95, side: THREE.DoubleSide });
  for (const m of [bannerMat, flagMat]) {
    // a banner on its pole streams in the wind from its hoist (uv.x 0) to its fly (uv.x 1)
    const p: N = positionLocal, fly: N = uv().x, wave: N = sin(time.mul(6).add(fly.mul(5)).add(p.y.mul(1.3))).mul(fly).mul(0.18);
    m.positionNode = p.add(vec3(0, 0, wave));
  }
  return { mat, lantern, rope, iron, straw, net, ember, bannerMat, flagMat };
}

export type ShipKind = 'wako' | 'kobune';
export type ShipState = 'sail' | 'heave' | 'moored' | 'burning' | 'sinking' | 'sunk';

export const HULLS: Record<ShipKind, HullSpec> = {
  wako: { len: 21, beam: 5.4, depth: 2.9, draft: 1.05, sheerBow: 1.5, sheerStern: 1.0, transom: 0.62, rake: 2.2, rocker: 0.9 },
  kobune: { len: 8.6, beam: 2.1, depth: 1.05, draft: 0.38, sheerBow: 0.55, sheerStern: 0.25, transom: 0.55, rake: 0.9, rocker: 0.3 },
};
/** How far below the sheer the deck lies (the bulwark's height above it comes from the shields or rails). */
const DECK_BELOW: Record<ShipKind, number> = { wako: 0.35, kobune: 0.32 };

export interface FireLike { group: THREE.Object3D; size: number }
export interface ShipOpts {
  kind: ShipKind; at: THREE.Vector3; yaw: number; ocean: Ocean; wake?: Wake;
  name?: string;
  /** A gangplank over the side (`side` +1 port / -1 starboard, at local z, reaching `len` out and falling `drop`). */
  gangplank?: { side: 1 | -1; z: number; len: number; drop: number };
}

/** A ship on the sea: floats, sails, can be boarded, burns and sinks. */
export class Ship {
  readonly group = new THREE.Group();
  readonly hull: HullSpec;
  readonly kind: ShipKind;
  readonly floater: Floater;
  readonly mover: Mover;
  readonly pos: THREE.Vector3;
  /** This frame's motion of the hull (world matrix now × the last frame's inverse): carry() moves what stands on her. */
  private readonly delta = new THREE.Matrix4();
  private readonly prevM = new THREE.Matrix4();
  private placed = false;
  yaw: number;
  speed = 0; targetSpeed = 0;
  state: ShipState = 'sail';
  /** Where the ship is making for (it steers to it and slows on arrival), or null. */
  course: THREE.Vector3 | null = null;
  /** 0…1 how far the fire has taken her; seconds since she caught. */
  burn = 0; burnT = 0; sinkT = 0;
  /** Local points where fires burn once she's alight, and the fires lit there. */
  readonly fireSpots: THREE.Vector3[] = [];
  fires: FireLike[] = [];
  /** Where the crew stand on deck (local), where to set the fire (the mast's foot, local). */
  readonly crewSpots: THREE.Vector3[] = [];
  readonly mastFoot = new THREE.Vector3();
  name: string;
  private charU = uniform(0);
  private sailBurnU = uniform(0);
  private sailReefU = uniform(0);
  private sail: THREE.Object3D | null = null;
  private oars: THREE.Object3D[] = [];
  private oarT = Math.random() * 6;
  private sweeping = 0;
  private deckBelow: number;
  private _v = new THREE.Vector3();
  private ocean: Ocean; private wake?: Wake;
  private gap: { side: number; z: number } | null = null;

  constructor(o: ShipOpts) {
    this.kind = o.kind; this.hull = HULLS[o.kind]; this.ocean = o.ocean; this.wake = o.wake;
    this.pos = o.at.clone(); this.yaw = o.yaw; this.name = o.name ?? (o.kind === 'wako' ? 'Wakō ship' : 'Fishing boat');
    this.deckBelow = DECK_BELOW[o.kind];
    const big = o.kind === 'wako';
    this.floater = new Floater(this.hull.len, this.hull.beam, big ? 2.2 : 7, big ? 1.8 : 3.2);
    const S = (_shared ??= makeShared());
    const charU = this.charU;
    // per-ship materials (each chars on its own)
    const charred = (m: THREE.MeshStandardNodeMaterial) => {
      const base: N = m.colorNode ?? color(m.color);
      const n: N = mx_noise_float(positionLocal.mul(1.7)).mul(0.5).add(0.5);
      const c: N = smoothstep(n.sub(0.35), n.add(0.05), charU);
      m.colorNode = mix(base, base.mul(0.08), c);
      // glowing cracks just behind the char front
      m.emissiveNode = vec3(1.0, 0.32, 0.06).mul(smoothstep(0.08, 0.0, c.sub(0.55).abs()).mul(charU.mul(6)).mul(sin(time.mul(3).add(n.mul(20))).mul(0.3).add(0.7)));
      return m;
    };
    // the wakō junks' tarred, salt-crusted planking: the game's own sheet (core/materials.ts sheetMaterial)
    const hullMat = charred(big ? sheetMaterial('hull_planks', [0.45, 0.6], { tint: 0xb0a49a }) : uvMaterial('japanese_cedar_planks', [0.9, 0.9], { tint: 0x9a8670 }));
    hullMat.side = THREE.DoubleSide;
    const deckMat = charred(uvMaterial('japanese_cedar_planks', [0.8, 0.8], { tint: big ? 0x7a6a58 : 0x9a8a72 }));
    const darkMat = charred(uvMaterial('black_painted_planks', [1, 1], { tint: 0x6a6460 }));
    const woodMat = charred(uvMaterial('japanese_cedar_planks', [1, 1], { tint: 0x8a7a64 }));

    // ── geometry, merged per material; the walk collider gathered alongside ──
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const walk: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, r: { rx?: number; ry?: number; rz?: number } = {}, solid = false) => {
      const c = (g.index ? g.toNonIndexed() : g.clone());
      c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r.rx ?? 0, r.ry ?? 0, r.rz ?? 0)), new THREE.Vector3(1, 1, 1)));
      for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k);
      if (!c.attributes.uv) c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
      (parts.get(m) ?? parts.set(m, []).get(m)!).push(c);
      if (solid) walk.push(c.clone());
    };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const H = this.hull;
    add(hullGeometry(H), hullMat);
    const deck = deckGeometry(H, this.deckBelow, big ? 0.03 : 0.06, big ? 0.9 : 0.86);
    add(deck, deckMat, 0, 0, 0, {}, true);
    const deckY = (u: number) => hullStation(H, u).sheer - this.deckBelow;
    const uOf = (z: number) => (z + H.len / 2) / H.len;
    // a wale (heavy strake) along each side under the sheer, and the gunwale cap
    for (let i = 0; i < 18; i++) {
      const u0 = 0.03 + i * 0.05, u1 = u0 + 0.05, a = hullStation(H, u0), b = hullStation(H, u1);
      for (const sd of [-1, 1]) {
        const ax = sd * a.hw, bx = sd * b.hw, len = Math.hypot(bx - ax, b.z - a.z, b.sheer - a.sheer);
        const yaw = Math.atan2(bx - ax, b.z - a.z), pitch = Math.atan2(b.sheer - a.sheer, Math.hypot(bx - ax, b.z - a.z));
        add(box(0.16, 0.14, len + 0.04), darkMat, (ax + bx) / 2, (a.sheer + b.sheer) / 2 + 0.02, (a.z + b.z) / 2, { ry: yaw, rx: -pitch });
        add(box(0.12, 0.18, len + 0.04), darkMat, (ax + bx) / 2 * 1.01, (a.sheer + b.sheer) / 2 - 0.55 * (big ? 1 : 0.5), (a.z + b.z) / 2, { ry: yaw, rx: -pitch });
      }
    }
    // the bulwark the feet can't cross (invisible walls along the deck's edge, and across the stern)
    const railH = big ? 1.25 : 0.75;
    const gp = o.gangplank;
    this.gap = gp ? { side: gp.side, z: gp.z } : null;
    for (let i = 0; i < 16; i++) {
      const u0 = (big ? 0.03 : 0.06) + i * ((big ? 0.87 : 0.8) / 16), u1 = u0 + (big ? 0.87 : 0.8) / 16, a = hullStation(H, u0), b = hullStation(H, u1);
      for (const sd of [-1, 1]) {
        if (gp && sd === gp.side && Math.abs((a.z + b.z) / 2 - gp.z) < 1.1) continue;   // the gangway's opening
        const ax = sd * a.hw * 0.93, bx = sd * b.hw * 0.93, len = Math.hypot(bx - ax, b.z - a.z);
        walk.push(box(0.12, railH + 0.6, len + 0.1).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2, (deckY(u0) + deckY(u1)) / 2 + railH / 2 - 0.1, (a.z + b.z) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(bx - ax, b.z - a.z), 0)), new THREE.Vector3(1, 1, 1))));
      }
    }
    { const u0 = big ? 0.03 : 0.06, st = hullStation(H, u0); walk.push(box(st.hw * 2, railH + 0.6, 0.12).translate(0, deckY(u0) + railH / 2 - 0.1, st.z)); }
    { const u1 = big ? 0.9 : 0.86, st = hullStation(H, u1); walk.push(box(st.hw * 2.1, railH + 0.6, 0.12).translate(0, deckY(u1) + railH / 2 - 0.1, st.z)); }

    if (gp) {
      // the plank: from the deck's edge out over the side, falling to the pier
      const u = uOf(gp.z), st = hullStation(H, u), y0 = deckY(u), x0 = gp.side * st.hw * 0.8, x1 = gp.side * (st.hw + gp.len);
      const len = Math.abs(x1 - x0), ang = Math.atan2(-gp.drop, len);
      const plank = box(len, 0.1, 1.0);
      add(plank, woodMat, (x0 + x1) / 2, y0 - gp.drop / 2 + 0.02, gp.z, { rz: gp.side > 0 ? ang : -ang }, true);
      for (const sz of [-0.48, 0.48]) add(new THREE.CylinderGeometry(0.03, 0.03, len, 4).rotateZ(Math.PI / 2), S.rope, (x0 + x1) / 2, y0 - gp.drop / 2 + 0.75, gp.z + sz, { rz: gp.side > 0 ? ang : -ang });
    }
    if (big) this.fitWako(add, box, deckY, uOf, S, darkMat, woodMat, walk);
    else this.fitKobune(add, box, deckY, uOf, S, darkMat, woodMat);

    for (const [m, list] of parts) {
      const g = mergeGeometries(list, false); if (!g) continue;
      const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    const wg = mergeGeometries(walk.map((g) => { const c = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k); return c; }), false)!;
    this.mover = new Mover(wg, this.group);
    this.place(0);
  }

  // ── The wakō ship's fittings ─────────────────────────────────────────────────────────────────────────
  private fitWako(add: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number, r?: { rx?: number; ry?: number; rz?: number }, solid?: boolean) => void,
    box: (w: number, h: number, d: number) => THREE.BufferGeometry, deckY: (u: number) => number, uOf: (z: number) => number,
    S: ReturnType<typeof makeShared>, darkMat: THREE.Material, woodMat: THREE.Material, walk: THREE.BufferGeometry[]) {
    const H = this.hull;
    // tateita: shield boards standing along both sides, a slit between each (the archers' loopholes)
    for (let z = -H.len / 2 + 1.2; z < H.len / 2 - 3.2; z += 1.06) {
      const u = uOf(z), st = hullStation(H, u), y = deckY(u);
      for (const sd of [-1, 1]) { if (this.gap && sd === this.gap.side && Math.abs(z - this.gap.z) < 1.1) continue; add(box(0.07, 1.25, 0.98), darkMat, sd * st.hw * 0.97, y + 0.62, z, { rz: -sd * 0.06 }); }
    }
    // the deckhouse (yagura) aft: posts, plank walls, a gabled board roof
    const yz = -H.len / 2 + 4.6, yu = uOf(yz), yy = deckY(yu), yw = hullStation(H, yu).hw * 1.45, yd = 5.2;
    add(box(yw, 2.2, 0.1), woodMat, 0, yy + 1.1, yz + yd / 2, {}, true);
    for (const sd of [-1, 1]) add(box(0.1, 2.2, yd), woodMat, sd * yw / 2, yy + 1.1, yz, {}, true);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(box(0.2, 2.5, 0.2), darkMat, px * yw / 2, yy + 1.25, yz + pz * yd / 2);
    {
      const s = new THREE.Shape(); s.moveTo(-yw / 2 - 0.5, 0); s.lineTo(0, 1.1); s.lineTo(yw / 2 + 0.5, 0); s.lineTo(-yw / 2 - 0.5, 0);
      const roof = new THREE.ExtrudeGeometry(s, { depth: yd + 1, bevelEnabled: false }).translate(0, 0, -(yd + 1) / 2);
      add(roof, darkMat, 0, yy + 2.25, yz);
    }
    // the doorway (forward wall in two leaves either side of the opening)
    for (const sd of [-1, 1]) add(box(yw / 2 - 0.7, 2.2, 0.1), woodMat, sd * (yw / 4 + 0.35), yy + 1.1, yz - yd / 2, {}, true);
    // the mast, its yard and the sail of straw matting with bamboo battens
    const mz = 1.2, mu = uOf(mz), my = deckY(mu);
    this.mastFoot.set(0, my, mz - 0.9);
    add(new THREE.CylinderGeometry(0.17, 0.26, 13, 10), darkMat, 0, my + 6.5, mz);
    walk.push(box(0.6, 3, 0.6).translate(0, my + 1.5, mz));
    add(new THREE.CylinderGeometry(0.09, 0.09, 8.4, 8), darkMat, 0, my + 12.2, mz + 0.3, { rz: Math.PI / 2 });
    for (const sd of [-1, 1]) add(new THREE.CylinderGeometry(0.025, 0.025, 13, 4), S.rope, sd * 2.3, my + 6.4, mz - 1.6, { rz: sd * 0.17, rx: 0.12 });
    {
      const sail = new THREE.Group();
      const sm = new THREE.MeshStandardNodeMaterial({ map: S.mat.clone(), roughness: 1, side: THREE.DoubleSide, alphaTest: 0.5, transparent: false });
      (sm.map as THREE.Texture).repeat.set(2, 2); (sm.map as THREE.Texture).needsUpdate = true;
      const reef = this.sailReefU, burn = this.sailBurnU;
      const p: N = positionLocal, u: N = uv();
      // bellies forward under the wind; reefed (hauled up to the yard) when she heaves to
      const belly: N = sin(u.x.mul(Math.PI)).mul(sin(u.y.mul(Math.PI)));
      const drop: N = float(1).sub(u.y);   // 0 at the yard … 1 at the foot
      sm.positionNode = vec3(p.x, p.y.add(drop.mul(reef).mul(6.2)), p.z.add(belly.mul(float(0.9).sub(reef.mul(0.7)))).add(sin(time.mul(2.3).add(p.y)).mul(0.04)));
      const n: N = mx_noise_float(p.mul(0.9)).mul(0.5).add(0.5);
      sm.opacityNode = step(burn.mul(1.1), n.add(drop.mul(0.15)));
      sm.emissiveNode = vec3(1.0, 0.4, 0.08).mul(smoothstep(0.1, 0.0, n.add(drop.mul(0.15)).sub(burn.mul(1.1))).mul(step(0.01, burn)).mul(5));
      const sg = new THREE.PlaneGeometry(7.4, 7.6, 12, 12);
      const mesh = new THREE.Mesh(sg, sm); mesh.castShadow = true;
      sail.add(mesh);
      for (let k = 0; k < 7; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 7.6, 5).rotateZ(Math.PI / 2), S.rope); b.position.set(0, 3.8 - k * 1.27, 0.05); b.userData.batten = k; sail.add(b); }
      sail.position.set(0, my + 8.2, mz + 0.45);
      this.group.add(sail); this.sail = sail;
    }
    // sweeps out of the oar ports, six a side (they pull while she's under way)
    for (let i = 0; i < 6; i++) {
      const z = -3.2 + i * 1.6 + 1, u = uOf(z), st = hullStation(H, u);
      for (const sd of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sd * st.hw * 0.98, deckY(u) + 0.35, z);
        const oar = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 0.1).translate(sd * 2.4, 0, 0), darkMat as THREE.MeshStandardNodeMaterial);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.28).translate(sd * 4.6, 0, 0), darkMat as THREE.MeshStandardNodeMaterial);
        oar.castShadow = blade.castShadow = true;
        pivot.add(oar, blade); pivot.userData.side = sd; pivot.userData.i = i;
        this.group.add(pivot); this.oars.push(pivot);
      }
    }
    // the stern: a great rudder, lanterns, the Hachiman banners and a black flag
    { const st = hullStation(H, 0.02); add(box(0.22, 3.2, 1.6), darkMat, 0, st.keel + 1.4, st.z - 0.7, { rx: 0.25 }); }
    const sz = -H.len / 2 + 1.4, su = uOf(sz), sy = deckY(su);
    for (const sd of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.05, 0.05, 6.5, 5), darkMat, sd * 1.6, sy + 3.2, sz);
      add(new THREE.PlaneGeometry(0.9, 5.2, 4, 10).translate(0.45, 0, 0), S.bannerMat, sd * 1.6, sy + 3.5, sz, { ry: Math.PI / 2 });
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 10), S.lantern, sd * 1.4, sy + 3.2, sz + 1.5);
    }
    add(new THREE.PlaneGeometry(2.1, 1.5, 6, 4).translate(1.05, 0, 0), S.flagMat, 0, deckY(uOf(1.2)) + 12.8, 1.2, { ry: Math.PI / 2 });
    // the bow: a wooden anchor, coils of rope, a fire basket
    { const bz = H.len / 2 - 3.6, bu = uOf(bz), by = deckY(bu);
      add(new THREE.TorusGeometry(0.42, 0.09, 6, 14), S.rope, 0.7, by + 0.1, bz, { rx: Math.PI / 2 });
      add(new THREE.TorusGeometry(0.35, 0.08, 6, 14), S.rope, -0.8, by + 0.09, bz - 0.4, { rx: Math.PI / 2 });
      add(box(0.25, 0.25, 2.6), darkMat, 0, by + 0.2, bz - 1.6, { ry: 0.3 });
      add(new THREE.CylinderGeometry(0.32, 0.2, 0.4, 8), S.iron, 0, by + 1.4, bz + 0.6);
      add(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), S.iron, 0, by + 0.7, bz + 0.6);
    }
    // cargo lashed along the rails: rice bales, barrels, a strongbox of plunder
    for (const [x, z, k] of [[1.6, -0.8, 0], [1.7, 0.2, 0], [-1.6, -0.4, 1], [-1.65, 0.5, 1], [1.5, 4.4, 2], [-1.5, 4.0, 0], [1.2, -2.6, 1]] as const) {
      const y = deckY(uOf(z));
      if (k === 0) add(new THREE.CylinderGeometry(0.3, 0.34, 0.8, 9).rotateZ(Math.PI / 2), S.straw, x, y + 0.32, z);
      else if (k === 1) add(new THREE.CylinderGeometry(0.3, 0.27, 0.72, 10), darkMat, x, y + 0.36, z);
      else add(box(0.8, 0.5, 0.55), woodMat, x, y + 0.25, z);
    }
    // where the crew stand (local), and where the fire is set and spreads
    for (const [x, z] of [[0, 5.2], [1.3, 3], [-1.3, 2.6], [0.9, -1.8], [-1.1, -2.2], [0, 7.2], [1.1, -0.2], [-0.4, 0.6]]) this.crewSpots.push(new THREE.Vector3(x, deckY(uOf(z)), z));
    for (const [x, z] of [[0, 0.1], [1.2, -2.2], [-1.2, 2.8], [0, 5.8], [0.6, -4.5], [-0.7, 7.8]]) this.fireSpots.push(new THREE.Vector3(x, deckY(uOf(z)), z));
  }

  // ── The fishing boat's fittings ──────────────────────────────────────────────────────────────────────
  private fitKobune(add: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number, r?: { rx?: number; ry?: number; rz?: number }, solid?: boolean) => void,
    box: (w: number, h: number, d: number) => THREE.BufferGeometry, deckY: (u: number) => number, uOf: (z: number) => number,
    S: ReturnType<typeof makeShared>, darkMat: THREE.Material, woodMat: THREE.Material) {
    const H = this.hull;
    // thwarts across the hull
    for (const z of [-1.8, 0.4, 2.2]) { const u = uOf(z); add(box(hullStation(H, u).hw * 1.8, 0.08, 0.3), woodMat, 0, deckY(u) + 0.34, z); }
    // the mast with its sail furled along the yard
    const mz = 0.8, my = deckY(uOf(mz));
    this.mastFoot.set(0, my, mz - 0.6);
    add(new THREE.CylinderGeometry(0.07, 0.1, 5, 8), darkMat, 0, my + 2.5, mz);
    add(new THREE.CylinderGeometry(0.16, 0.16, 2.8, 8), S.straw, 0, my + 4.6, mz + 0.1, { rz: Math.PI / 2 });
    // the mat shelter aft (tomaya): a half barrel of matting on bamboo hoops
    { const z = -2.6, y = deckY(uOf(z)), w = hullStation(H, uOf(z)).hw * 0.85;
      add(new THREE.CylinderGeometry(w, w, 1.6, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), S.straw, 0, y + 0.55, z); }
    // nets heaped amidships, fish baskets, the fire basket at the bow
    add(new THREE.SphereGeometry(0.55, 9, 6).scale(1.2, 0.45, 1), S.net, 0.25, deckY(uOf(1.6)) + 0.12, 1.6);
    for (const [x, z] of [[-0.5, -0.6], [0.55, -1.1]]) add(new THREE.CylinderGeometry(0.24, 0.18, 0.36, 9), S.straw, x, deckY(uOf(z)) + 0.18, z);
    { const z = H.len / 2 - 1.6, y = deckY(uOf(z));
      add(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 4), S.iron, 0, y + 0.75, z);
      add(new THREE.CylinderGeometry(0.26, 0.14, 0.34, 8, 1, true), S.iron, 0, y + 1.6, z);
      add(new THREE.SphereGeometry(0.17, 6, 4), S.ember, 0, y + 1.6, z); }
    for (const [x, z] of [[0.3, 0.9], [-0.35, -0.2], [0.2, -1.4]]) this.crewSpots.push(new THREE.Vector3(x, deckY(uOf(z)), z));
    for (const [x, z] of [[0, 0.2], [0, -2.4], [0, 2.4]]) this.fireSpots.push(new THREE.Vector3(x, deckY(uOf(z)), z));
  }

  // ── World-space queries ──────────────────────────────────────────────────────────────────────────────
  /** A local point on the ship, in the world now. */
  world(local: THREE.Vector3, out = new THREE.Vector3()) { return out.copy(local).applyMatrix4(this.group.matrixWorld); }
  /** The deck's height under world (x, z), or -Infinity off the deck (heightAt registries). */
  deckAt(x: number, z: number) {
    if (this.state === 'sunk') return -Infinity;
    const dx = x - this.pos.x, dz = z - this.pos.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const u = (lz + this.hull.len / 2) / this.hull.len;
    if (u < 0.03 || u > 0.92) return -Infinity;
    const st = hullStation(this.hull, u);
    if (Math.abs(lx) > st.hw * 0.9) return -Infinity;
    return this._v.set(lx, st.sheer - this.deckBelow, lz).applyMatrix4(this.group.matrixWorld).y;
  }
  /** Circles round the hull (rafts and boats steer clear of them). */
  circles() {
    const out: { x: number; z: number; r: number }[] = [];
    if (this.state === 'sunk') return out;
    const n = Math.max(2, Math.round(this.hull.len / this.hull.beam)), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    for (let i = 0; i < n; i++) { const lz = -this.hull.len / 2 + (i + 0.5) * (this.hull.len / n); out.push({ x: this.pos.x + lz * s, z: this.pos.z + lz * c, r: this.hull.beam * 0.55 }); }
    return out;
  }
  /** The deck point inside the rail nearest a world position (where a boarder comes over the side). */
  railPoint(from: THREE.Vector3, out = new THREE.Vector3()) {
    const dx = from.x - this.pos.x, dz = from.z - this.pos.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const lx = dx * c - dz * s, lz = THREE.MathUtils.clamp(dx * s + dz * c, -this.hull.len * 0.3, this.hull.len * 0.3);
    const u = (lz + this.hull.len / 2) / this.hull.len, st = hullStation(this.hull, u);
    return this.world(this._v.set(Math.sign(lx || 1) * st.hw * 0.62, st.sheer - this.deckBelow + 0.05, lz), out);
  }
  /** Distance from a world point to the hull's side (0 touching). */
  sideDistance(p: THREE.Vector3) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const u = THREE.MathUtils.clamp((lz + this.hull.len / 2) / this.hull.len, 0, 1), st = hullStation(this.hull, u);
    const along = Math.max(0, Math.abs(lz) - this.hull.len / 2);
    return Math.hypot(Math.max(0, Math.abs(lx) - st.hw), along);
  }

  // ── Fire and the sea ─────────────────────────────────────────────────────────────────────────────────
  /** Set her alight: `light` makes one fire (a chapter1 fire); fires spread to every spot over ~20 s. */
  ignite(light: () => FireLike) {
    if (this.state === 'burning' || this.state === 'sinking' || this.state === 'sunk') return;
    this.state = 'burning'; this.burnT = 0; this.targetSpeed = 0;
    this.fireLight = light;
  }
  private fireLight: (() => FireLike) | null = null;

  private place(dt: number) {
    const moored = this.state === 'moored';
    this.floater.update(dt, this.ocean, this.pos.x, this.pos.z, this.yaw, this.speed);
    if (moored) { this.floater.pitch *= 0.4; this.floater.roll *= 0.4; }
    this.floater.apply(this.group, this.pos.x, this.pos.z, this.yaw, 0);
    this.group.updateMatrixWorld(true);
    this.mover.sync();
    if (this.placed) this.delta.copy(this.group.matrixWorld).multiply(this.prevM.invert());
    else this.delta.identity();
    this.prevM.copy(this.group.matrixWorld); this.placed = true;
  }
  /**
   * Whoever stands on her deck rides with her: moves `p` (and turns `yaw`, if given) by this frame's motion of
   * the hull when p is on the deck. Returns the turn in radians (0 when p isn't aboard).
   */
  carry(p: THREE.Vector3, slack = 0.9): number | null {
    if (this.state === 'sunk') return null;
    const deck = this.deckAt(p.x, p.z);
    if (!Number.isFinite(deck) || Math.abs(p.y - deck) > slack) return null;
    p.applyMatrix4(this.delta);
    const e = this.delta.elements;   // the turn about y: the rotated x axis's heading
    return Math.atan2(-e[2], e[0]);
  }

  update(dt: number) {
    if (this.state === 'sunk') return;
    // sailing: steer for the course, ease the speed
    if (this.course && (this.state === 'sail')) {
      const dx = this.course.x - this.pos.x, dz = this.course.z - this.pos.z, d = Math.hypot(dx, dz);
      const ty = Math.atan2(dx, dz), dy = Math.atan2(Math.sin(ty - this.yaw), Math.cos(ty - this.yaw));
      this.yaw += THREE.MathUtils.clamp(dy, -0.08 * dt, 0.08 * dt) * Math.min(1, this.speed / 0.6 + 0.2);
      if (d < 6) { this.course = null; this.targetSpeed = 0; }
    }
    if (this.state !== 'sail') this.targetSpeed = 0;
    this.speed += (this.targetSpeed - this.speed) * Math.min(1, dt * (this.targetSpeed > this.speed ? 0.15 : 0.35));
    this.pos.x += Math.sin(this.yaw) * this.speed * dt; this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    // the sail: full under way, hauled up when she stops; the sweeps pull with her speed
    this.sailReefU.value += ((this.state === 'sail' && this.targetSpeed > 0.1 ? 0 : 0.85) - (this.sailReefU.value as number)) * Math.min(1, dt * 0.6);
    this.sweeping += ((this.state === 'sail' && this.speed > 0.2 ? 1 : 0) - this.sweeping) * Math.min(1, dt);
    this.oarT += dt * 1.9;
    for (const o of this.oars) {
      const sd = o.userData.side as number, ph = this.oarT + (o.userData.i as number) * 0.05;
      o.rotation.set(0, sd * (0.15 + Math.sin(ph) * 0.42 * this.sweeping), sd * (-0.32 + Math.cos(ph) * 0.14 * this.sweeping), 'YXZ');
    }
    // fire: the char creeps over her, the fires spread, the sail burns away; then she goes down
    if (this.state === 'burning' || this.state === 'sinking') {
      this.burnT += dt;
      this.burn = Math.min(1, this.burnT / 34);
      this.charU.value = this.burn;
      this.sailBurnU.value = THREE.MathUtils.clamp((this.burnT - 3) / 14, 0, 1);
      const want = Math.min(this.fireSpots.length, 1 + Math.floor(this.burnT / 3.2));
      while (this.fires.length < want && this.fireLight) this.fires.push(this.fireLight());
      if (this.state === 'burning' && this.burnT > 30) { this.state = 'sinking'; this.sinkT = 0; }
    }
    if (this.state === 'sinking') {
      this.sinkT += dt;
      const k = Math.min(1, this.sinkT / 26);
      this.floater.settle = k * k * (this.hull.depth + 3.5);
      this.floater.list = k * 0.35 * (this.kind === 'wako' ? 1 : -1);
      if (k >= 1) { this.state = 'sunk'; this.group.visible = false; this.mover.enabled = false; for (const f of this.fires) f.group.visible = false; }
    }
    this.place(dt);
    // the fires ride the deck (chapter1 fires sit in world space; they follow their spot)
    this.fires.forEach((f, i) => { const sp = this.fireSpots[i % this.fireSpots.length]; this.world(sp, f.group.position); f.group.visible = this.state !== 'sunk'; });
    if (this.wake && this.speed > 0.2) this.wake.trail(this, this.pos.x, this.pos.z, this.yaw, this.speed, this.hull.len, this.hull.beam, dt);
  }
}
