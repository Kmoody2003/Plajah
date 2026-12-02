import * as THREE from 'three';
import { WALL_T, type Floor, type Plan, type Prop, type RoomKind } from './plan';

// Meshes for a floor plan: floors by room (wood, tile, vinyl, concrete), walls with their door and window openings (no ceilings: the camera looks in
// from above, as in a dollhouse), stairs, and simple furniture built from boxes. One group per storey so the floor above can be hidden.

export interface WallMesh { mesh: THREE.Mesh; level: number; cx: number; cz: number; y0: number; h: number }
export interface InteriorMesh { group: THREE.Group; levels: THREE.Group[]; walls: WallMesh[] }

const FLOOR_COL: Partial<Record<RoomKind, number>> = { kitchen: 0xd9d4c7, bath: 0xe6eef0, wc: 0xe6eef0, laundry: 0xcfd4d6, restroom: 0xd8dde0, shop: 0xd6d2c8, storage: 0x8f9090, office: 0x6d6a66, closet: 0x9a7650 };
const mats = new Map<string, THREE.Material>();
function mat(color: number, opts: { rough?: number; metal?: number; emissive?: number; ei?: number; transparent?: number } = {}): THREE.Material {
  const k = `${color}|${opts.rough ?? 0.7}|${opts.metal ?? 0}|${opts.emissive ?? 0}|${opts.ei ?? 0}|${opts.transparent ?? 1}`;
  let m = mats.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.7, metalness: opts.metal ?? 0, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 0, transparent: (opts.transparent ?? 1) < 1, opacity: opts.transparent ?? 1 });
    mats.set(k, m);
  }
  return m;
}
const box = (g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d)), m); b.position.set(x, y + h / 2, z); g.add(b); return b;
};

export function buildInterior(plan: Plan): InteriorMesh {
  const group = new THREE.Group(); group.name = 'interior';
  const levels: THREE.Group[] = [], walls: WallMesh[] = [];
  const wallH = plan.floorH - 0.2;
  for (const f of plan.floors) {
    const lg = new THREE.Group(); lg.position.y = f.level * plan.floorH; group.add(lg); levels.push(lg);
    // floors (the stair hole left open on the floor above)
    for (const r of f.rooms) {
      const col = FLOOR_COL[r.kind] ?? (plan.use === 'house' ? 0xa0784c : 0xbdb8ae);
      const pieces: [number, number, number, number][] = [[r.x0, r.z0, r.x1, r.z1]];
      if (f.level > 0 && f.stairs && r.kind === 'hall') {
        const s = f.stairs; pieces.length = 0;
        pieces.push([r.x0, r.z0, r.x1, s.z0], [r.x0, s.z1, r.x1, r.z1], [s.x1, s.z0, r.x1, s.z1]);
        if (s.x0 > r.x0) pieces.push([r.x0, s.z0, s.x0, s.z1]);
      }
      for (const [x0, z0, x1, z1] of pieces) if (x1 - x0 > 0.01 && z1 - z0 > 0.01) box(lg, x1 - x0, 0.06, z1 - z0, (x0 + x1) / 2, -0.06, (z0 + z1) / 2, mat(col, { rough: r.kind === 'kitchen' || r.kind === 'bath' ? 0.35 : 0.6 }));
    }
    // walls: solid runs between the openings, a lintel over each door, sill and head round each window, glass in the windows
    for (const wl of f.walls) {
      const L = Math.hypot(wl.b[0] - wl.a[0], wl.b[1] - wl.a[1]), ux = (wl.b[0] - wl.a[0]) / L, uz = (wl.b[1] - wl.a[1]) / L, ang = Math.atan2(-uz, ux);
      const wm = mat(wl.exterior ? 0xe9e2d4 : 0xf1ece2, { rough: 0.9 });
      const piece = (t0: number, t1: number, y0: number, y1: number, m = wm): void => {
        if (t1 - t0 < 0.01 || y1 - y0 < 0.01) return;
        const c = (t0 + t1) / 2, cx = wl.a[0] + ux * c, cz = wl.a[1] + uz * c;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(t1 - t0, y1 - y0, WALL_T), m);
        mesh.position.set(cx, y0 + (y1 - y0) / 2, cz); mesh.rotation.y = ang; lg.add(mesh);
        if (m === wm) walls.push({ mesh, level: f.level, cx, cz, y0, h: y1 - y0 });
      };
      let t = 0;
      for (const o of [...wl.openings].sort((a, b) => a.t0 - b.t0)) {
        piece(t, o.t0, 0, wallH);
        if (o.kind === 'window') { piece(o.t0, o.t1, 0, 0.9); piece(o.t0, o.t1, 2.1, wallH); piece(o.t0, o.t1, 0.9, 2.1, mat(0xbfe0ff, { rough: 0.05, emissive: 0x9cc8ff, ei: 0.35, transparent: 0.45 })); }
        else piece(o.t0, o.t1, 2.1, wallH);
        t = o.t1;
      }
      piece(t, L, 0, wallH);
    }
    for (const p of f.props) buildProp(lg, p, plan);
  }
  // the void round the house: a dark floor so nothing shows through past the walls
  const v = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), mat(0x0d0b10, { rough: 1 })); v.rotation.x = -Math.PI / 2; v.position.y = -0.1; group.add(v);
  return { group, levels, walls };
}

function buildProp(g: THREE.Group, p: Prop, plan: Plan): void {
  const o = new THREE.Group(); o.position.set(p.x, 0, p.z); o.rotation.y = p.rot; g.add(o);
  const c = p.color ?? 0x888888, W = p.w, D = p.d, H = p.h;
  const white = mat(0xf2f2f0, { rough: 0.3 }), dark = mat(0x1d1d22, { rough: 0.4 }), steel = mat(0xb8bcc2, { rough: 0.3, metal: 0.7 }), cm = mat(c);
  const legs = (top: number, inset = 0.06): void => { for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(o, 0.05, top, 0.05, sx * (W / 2 - inset), 0, sz * (D / 2 - inset), cm); };
  switch (p.kind) {
    case 'sofa': case 'armchair': box(o, W, 0.42, D, 0, 0, 0, cm); box(o, W, 0.45, 0.22, 0, 0.42, -D / 2 + 0.11, cm); box(o, 0.18, 0.25, D, -W / 2 + 0.09, 0.42, 0, cm); box(o, 0.18, 0.25, D, W / 2 - 0.09, 0.42, 0, cm); break;
    case 'tv': box(o, W, 0.5, D, 0, 0, 0, mat(0x3a3028)); box(o, W * 0.9, 0.62, 0.05, 0, 0.55, -D / 2 + 0.1, dark); break;
    case 'bookcase': case 'wardrobe': case 'shelf': case 'sideboard': box(o, W, H, D, 0, 0, 0, cm); if (p.kind === 'bookcase') for (let k = 1; k < 5; k++) box(o, W * 0.9, 0.22, 0.04, 0, k * H / 5 - 0.18, D / 2 - 0.02, mat([0x8a3b3b, 0x2f5a7a, 0xc9a24a, 0x3f6b45][k % 4])); break;
    case 'rug': box(o, W, 0.015, D, 0, 0, 0, cm); break;
    case 'table': {
      box(o, W, 0.05, D, 0, H - 0.05, 0, cm); legs(H - 0.05);
      const chair = (x: number, z: number, r: number): void => { const ch = new THREE.Group(); ch.position.set(x, 0, z); ch.rotation.y = r; o.add(ch); box(ch, 0.42, 0.45, 0.42, 0, 0, 0, cm); box(ch, 0.42, 0.45, 0.05, 0, 0.45, -0.19, cm); };
      chair(0, D / 2 + 0.3, Math.PI); chair(0, -D / 2 - 0.3, 0); if (W > 1.3) { chair(-W / 2 - 0.3, 0, Math.PI / 2); chair(W / 2 + 0.3, 0, -Math.PI / 2); }
      break;
    }
    case 'counter': box(o, W, H - 0.04, D, 0, 0, 0, plan.use === 'store' ? cm : mat(0x5a4a3a)); box(o, W + 0.02, 0.04, D + 0.02, 0, H - 0.04, 0, plan.use === 'store' ? mat(0x9aa0a8, { rough: 0.3 }) : mat(c, { rough: 0.25 })); if (plan.use === 'house') box(o, 0.5, 0.02, 0.35, W * 0.2, H, 0, steel); break;
    case 'fridge': box(o, W, H, D, 0, 0, 0, white); box(o, 0.03, 0.5, 0.03, W / 2 - 0.1, 1.0, D / 2 + 0.02, steel); break;
    case 'stove': box(o, W, H, D, 0, 0, 0, white); box(o, W, 0.02, D, 0, H, 0, dark); break;
    case 'bed': box(o, W, 0.3, D, 0, 0, 0, mat(0x5c3a21)); box(o, W - 0.06, 0.18, D - 0.1, 0, 0.3, 0.02, white); box(o, W - 0.04, 0.06, D * 0.62, 0, 0.48, D * 0.18, cm); box(o, W * 0.8, 0.12, 0.35, 0, 0.48, -D / 2 + 0.25, white); box(o, W, 0.9, 0.06, 0, 0, -D / 2 + 0.03, mat(0x5c3a21)); break;
    case 'nightstand': box(o, W, H, D, 0, 0, 0, cm); box(o, 0.14, 0.3, 0.14, 0, H, 0, mat(0xf4e6c0, { emissive: 0xffe0a0, ei: 0.4 })); break;
    case 'desk': box(o, W, 0.04, D, 0, H - 0.04, 0, cm); legs(H - 0.04); box(o, 0.5, 0.32, 0.03, 0, H, -D / 2 + 0.1, dark); break;
    case 'tub': box(o, W, H, D, 0, 0, 0, white); box(o, W - 0.14, 0.02, D - 0.14, 0, H - 0.01, 0, mat(0xbfdfe8, { rough: 0.1 })); break;
    case 'toilet': box(o, 0.38, 0.4, 0.45, 0, 0, 0.1, white); box(o, 0.42, 0.35, 0.18, 0, 0.4, -D / 2 + 0.09, white); break;
    case 'basin': box(o, W, H, D, 0, 0, 0, white); box(o, W * 0.6, 0.5, 0.02, 0, H + 0.3, -D / 2 + 0.01, mat(0xcfe6f0, { rough: 0.05, metal: 0.9 })); break;
    case 'washer': box(o, W, H, D, 0, 0, 0, white); break;
    case 'coatrack': box(o, 0.05, H, 0.05, 0, 0, 0, cm); break;
    case 'stairs': {
      const n = 15, rise = plan.floorH / n, run = D / n;
      for (let k = 0; k < n; k++) box(o, W, rise * (k + 1), run, 0, 0, D / 2 - run * (k + 0.5), cm);   // climbing from the front of the hall to the back
      break;
    }
    case 'register': box(o, W, 0.25, D, 0, 1.0, 0, dark); box(o, 0.3, 0.2, 0.03, 0, 1.25, 0, mat(0x2a6aff, { emissive: 0x2a6aff, ei: 0.6 })); break;
    case 'cooler': box(o, W, H, D, 0, 0, 0, mat(0xd8dde2)); box(o, W - 0.1, H - 0.3, 0.03, 0, 0.15, D / 2 - 0.01, mat(0xd8f0ff, { rough: 0.05, emissive: 0xe8f6ff, ei: 0.55, transparent: 0.7 }));
      for (let k = 0; k < 4; k++) box(o, W - 0.2, 0.25, D * 0.5, 0, 0.3 + k * 0.45, 0, mat([0xd7262e, 0x2a5aa8, 0xf2c200, 0x3aa35b][(k + Math.round(p.x)) & 3])); break;
    case 'shelf_store': break;
    case 'coffee': box(o, W, H, D, 0, 0, 0, mat(0x4a3324)); box(o, 0.3, 0.45, 0.3, -W / 4, H, 0, dark); box(o, 0.3, 0.45, 0.3, W / 4, H, 0, dark); break;
    case 'atm': box(o, W, H, D, 0, 0, 0, mat(0x2b4a7a)); box(o, 0.35, 0.25, 0.03, 0, 1.15, D / 2, mat(0x7fd1ff, { emissive: 0x7fd1ff, ei: 0.6 })); break;
    case 'icebox': box(o, W, H, D, 0, 0, 0, white); box(o, W * 0.8, 0.2, 0.02, 0, 0.6, D / 2 + 0.01, mat(0x2a8fff)); break;
    case 'rack': box(o, W, H, D, 0, 0, 0, mat(0x5a6a7a, { metal: 0.5 })); for (let k = 0; k < 3; k++) box(o, W * 0.85, 0.35, D * 0.8, 0, 0.2 + k * 0.7, 0, mat(0xb08a5a)); break;
    case 'safe': box(o, W, H, D, 0, 0, 0, mat(0x3a3d42, { metal: 0.6 })); break;
    default: box(o, W, H, D, 0, 0, 0, cm);
  }
  if (p.kind === 'shelf' && plan.use === 'store') {
    // goods on the shelves: coloured rows down both faces of the aisle unit
    const cols = [0xd7262e, 0x2a5aa8, 0xf2c200, 0x3aa35b, 0xff7a1a, 0x8e44ad, 0xf4f4f4];
    for (let k = 0; k < 3; k++) for (const sx of [-1, 1]) box(o, 0.08, 0.28, D * 0.94, sx * (W / 2 + 0.02), 0.25 + k * 0.5, 0, mat(cols[(k * 3 + (sx > 0 ? 1 : 0) + Math.round(p.x * 7)) % cols.length], { rough: 0.5 }));
  }
}
