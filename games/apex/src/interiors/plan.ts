// Floor plans for the buildings you can walk into, generated from the building's footprint, height and use, seeded by its address so the same building
// always has the same inside. Pure geometry (no three.js) so it can be tested.
//
// Local frame: the footprint runs x in [-w/2, w/2] and z in [-d/2, d/2]; the front door is on the +z wall. The caller turns the plan to face the street.
//
// Houses use a hall that runs front to back, with the rooms either side of it, so every room opens off the hall and the front door opens into it:
// the layout of most real houses here (centre-hall colonials, side-hall bungalows). Two storeys get stairs at the back of the hall on both floors.
// Shops and gas stations are one big sales floor with a band of back rooms (restrooms, storage, office) along the rear wall.

export type RoomKind = 'hall' | 'living' | 'kitchen' | 'dining' | 'bedroom' | 'bath' | 'wc' | 'laundry' | 'study' | 'closet' | 'shop' | 'restroom' | 'storage' | 'office';
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface Room extends Rect { id: number; kind: RoomKind; name: string }
export interface Opening { t0: number; t1: number; kind: 'door' | 'window' | 'front' }
export interface Wall { a: [number, number]; b: [number, number]; exterior: boolean; openings: Opening[]; rooms: number[] }
export interface Prop { kind: string; x: number; z: number; w: number; d: number; h: number; rot: number; room: number; color?: number }
export interface Floor { level: number; rooms: Room[]; walls: Wall[]; props: Prop[]; stairs: Rect | null }
export interface Plan { use: 'house' | 'store'; w: number; d: number; floorH: number; floors: Floor[]; front: Rect }

export interface PlanInput { kind: 'house' | 'store'; w: number; d: number; floors: number; seed: string; sub?: 'gas' | 'grocery' | 'shop' }

const WALL_T = 0.12, DOOR_W = 0.9, FRONT_W = 1.0;

/** a tiny seeded generator for one plan */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

const area = (r: Rect): number => (r.x1 - r.x0) * (r.z1 - r.z0);
export const inside = (r: Rect, x: number, z: number, pad = 0): boolean => x >= r.x0 + pad && x <= r.x1 - pad && z >= r.z0 + pad && z <= r.z1 - pad;

/** split [a, b] by fractions (rounded to 10 cm) */
function cuts(a: number, b: number, fr: number[]): number[] {
  const tot = fr.reduce((s, f) => s + f, 0), out = [a];
  let acc = a;
  for (let i = 0; i < fr.length - 1; i++) { acc += (b - a) * fr[i] / tot; out.push(Math.round(acc * 10) / 10); }
  out.push(b);
  return out;
}

const NAMES: Record<RoomKind, string> = {
  hall: 'Hall', living: 'Living room', kitchen: 'Kitchen', dining: 'Dining room', bedroom: 'Bedroom', bath: 'Bathroom', wc: 'Powder room', laundry: 'Laundry', study: 'Study', closet: 'Closet',
  shop: 'Sales floor', restroom: 'Restroom', storage: 'Stock room', office: 'Office',
};

/** walls from the rooms: the outer box, and every edge two rooms share; openings come later */
function wallsFor(rooms: Room[], w: number, d: number): Wall[] {
  const walls: Wall[] = [];
  const hw = w / 2, hd = d / 2;
  const outer: [[number, number], [number, number]][] = [[[-hw, hd], [hw, hd]], [[hw, hd], [hw, -hd]], [[hw, -hd], [-hw, -hd]], [[-hw, -hd], [-hw, hd]]];
  for (const [a, b] of outer) walls.push({ a, b, exterior: true, openings: [], rooms: rooms.filter((r) => touches(r, a, b)).map((r) => r.id) });
  const eps = 0.02;
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const A = rooms[i], B = rooms[j];
    // vertical shared edge (constant x)
    for (const x of [A.x0, A.x1]) if (Math.abs(x - B.x0) < eps || Math.abs(x - B.x1) < eps) {
      const z0 = Math.max(A.z0, B.z0), z1 = Math.min(A.z1, B.z1);
      if (z1 - z0 > 0.3 && Math.abs(x) < hw - eps) walls.push({ a: [x, z0], b: [x, z1], exterior: false, openings: [], rooms: [A.id, B.id] });
    }
    for (const z of [A.z0, A.z1]) if (Math.abs(z - B.z0) < eps || Math.abs(z - B.z1) < eps) {
      const x0 = Math.max(A.x0, B.x0), x1 = Math.min(A.x1, B.x1);
      if (x1 - x0 > 0.3 && Math.abs(z) < hd - eps) walls.push({ a: [x0, z], b: [x1, z], exterior: false, openings: [], rooms: [A.id, B.id] });
    }
  }
  return walls;
}
function touches(r: Rect, a: [number, number], b: [number, number]): boolean {
  const eps = 0.02;
  if (Math.abs(a[0] - b[0]) < eps) return (Math.abs(r.x0 - a[0]) < eps || Math.abs(r.x1 - a[0]) < eps);
  return (Math.abs(r.z0 - a[1]) < eps || Math.abs(r.z1 - a[1]) < eps);
}
const wallLen = (w: Wall): number => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
/** a door in the middle of the stretch a wall shares with room r (exterior walls: the stretch along r) */
function doorOn(wall: Wall, width: number, kind: Opening['kind'], at = 0.5, r?: Rect): void {
  const L = wallLen(wall);
  let lo = 0, hi = L;
  if (r) {                                                                             // the part of the wall that borders the room
    const horiz = Math.abs(wall.a[1] - wall.b[1]) < 0.02, s = horiz ? Math.sign(wall.b[0] - wall.a[0]) : Math.sign(wall.b[1] - wall.a[1]);
    const p0 = horiz ? wall.a[0] : wall.a[1], r0 = horiz ? r.x0 : r.z0, r1 = horiz ? r.x1 : r.z1;
    const t0 = (r0 - p0) * s, t1 = (r1 - p0) * s;
    lo = Math.max(0, Math.min(t0, t1)); hi = Math.min(L, Math.max(t0, t1));
  }
  const span = hi - lo;
  if (span < width + 0.3) return;
  const c = lo + 0.15 + width / 2 + (span - width - 0.3) * at;
  wall.openings.push({ t0: c - width / 2, t1: c + width / 2, kind });
}

// ---------------- houses ----------------
function housePlan(inp: PlanInput): Plan {
  const R = rng(inp.seed), { w, d } = inp, hw = w / 2, hd = d / 2;
  const two = inp.floors >= 2;
  // the hall: a central strip in wider houses (a little off centre), along one side in narrow ones
  const hallW = w >= 9 ? 1.9 : 1.6;
  const narrow = w < 7.5;
  const hx0 = narrow ? (R() < 0.5 ? -hw : hw - hallW) : Math.round((-hallW / 2 + (R() - 0.5) * w * 0.18) * 10) / 10, hx1 = hx0 + hallW;
  const front: Rect = { x0: hx0, z0: hd - 0.4, x1: hx1, z1: hd };
  const floors: Floor[] = [];
  const stairs: Rect | null = two ? { x0: hx0 + 0.05, z0: -hd + 0.4, x1: hx0 + 1.05, z1: -hd + 3.5 } : null;
  for (let lv = 0; lv < (two ? 2 : 1); lv++) {
    const rooms: Room[] = [];
    const add = (kind: RoomKind, x0: number, z0: number, x1: number, z1: number): void => { if (x1 - x0 > 0.6 && z1 - z0 > 0.6) rooms.push({ id: rooms.length, kind, name: NAMES[kind], x0, z0, x1, z1 }); };
    add('hall', hx0, -hd, hx1, hd);
    const sides: [number, number][] = [];
    if (hx0 - -hw > 0.8) sides.push([-hw, hx0]);
    if (hw - hx1 > 0.8) sides.push([hx1, hw]);
    // front to back is +z to -z: the first room in a list is at the front
    const big = sides.length ? sides.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a)) : null;
    for (const s of sides) {
      const isBig = s === big, sw = s[1] - s[0];
      let list: [RoomKind, number][];
      if (lv === 0 && two) list = isBig ? [['living', 0.58], ['kitchen', 0.42]] : sw < 2.6 ? [['closet', 0.25], ['wc', 0.25], ['laundry', 0.5]] : [['dining', 0.5], ['wc', 0.2], ['study', 0.3]];
      else if (lv === 0) list = isBig ? [['living', 0.55], ['kitchen', 0.45]] : sw < 2.6 ? [['bath', 0.5], ['closet', 0.5]] : [['bedroom', 0.42], ['bath', 0.22], ['bedroom', 0.36]];
      else list = isBig ? [['bedroom', 0.56], ['bath', 0.44]] : sw < 2.6 ? [['closet', 0.4], ['bath', 0.6]] : d > 11 ? [['bedroom', 0.5], ['bedroom', 0.5]] : [['bedroom', 1]];
      if (sides.length === 1 && lv === 0) list = two ? [['living', 0.45], ['dining', 0.2], ['kitchen', 0.35]] : [['living', 0.35], ['kitchen', 0.25], ['bedroom', 0.25], ['bath', 0.15]];
      if (sides.length === 1 && lv === 1) list = [['bedroom', 0.4], ['bath', 0.2], ['bedroom', 0.4]];
      const zs = cuts(hd, -hd, list.map((l) => l[1]));
      list.forEach(([k], i) => add(k, s[0], zs[i + 1], s[1], zs[i]));
    }
    const walls = wallsFor(rooms, w, d);
    const hall = rooms[0];
    // every room opens onto the hall; the front door is the hall's front wall
    for (const r of rooms) {
      if (r === hall) continue;
      const wl = walls.find((x) => !x.exterior && x.rooms.includes(r.id) && x.rooms.includes(hall.id));
      if (wl) doorOn(wl, DOOR_W, 'door', 0.5, r);
      else {                                                                             // not on the hall (a room behind another): a door to its neighbour
        const nb = walls.find((x) => !x.exterior && x.rooms.includes(r.id));
        if (nb) doorOn(nb, DOOR_W, 'door', 0.5);
      }
    }
    if (lv === 0) { const fw = walls.find((x) => x.exterior && Math.abs(x.a[1] - hd) < 0.02)!; fw.openings.push(frontOpening(fw, hx0, hx1)); }
    // windows on the outside walls of the rooms (not halls, closets or bathrooms on the street side)
    for (const wl of walls.filter((x) => x.exterior)) {
      for (const id of wl.rooms) {
        const r = rooms[id]; if (r.kind === 'hall' || r.kind === 'closet') continue;
        doorOn(wl, r.kind === 'bath' || r.kind === 'wc' ? 0.6 : 1.3, 'window', 0.5, r);
      }
    }
    for (const wl of walls) wl.openings = dropOverlaps(wl.openings);
    floors.push({ level: lv, rooms, walls, props: [], stairs });
  }
  return { use: 'house', w, d, floorH: 2.9, floors, front };
}
function frontOpening(wall: Wall, x0: number, x1: number): Opening {
  const c = (x0 + x1) / 2, t = (c - wall.a[0]) * Math.sign(wall.b[0] - wall.a[0]);
  return { t0: t - FRONT_W / 2, t1: t + FRONT_W / 2, kind: 'front' };
}
/** keep openings apart: the first one wins */
function dropOverlaps(o: Opening[]): Opening[] {
  const out: Opening[] = [];
  for (const a of o.sort((p, q) => (p.kind === 'window' ? 1 : 0) - (q.kind === 'window' ? 1 : 0))) if (!out.some((b) => a.t0 < b.t1 + 0.25 && b.t0 < a.t1 + 0.25)) out.push(a);
  return out.sort((p, q) => p.t0 - q.t0);
}

// ---------------- shops and gas stations ----------------
function storePlan(inp: PlanInput): Plan {
  const { w, d } = inp, hw = w / 2, hd = d / 2;
  const backD = Math.min(4, Math.max(2.6, d * 0.25));
  const rooms: Room[] = [];
  const add = (kind: RoomKind, x0: number, z0: number, x1: number, z1: number): void => { rooms.push({ id: rooms.length, kind, name: NAMES[kind], x0, z0, x1, z1 }); };
  add('shop', -hw, -hd + backD, hw, hd);
  const back: [RoomKind, number][] = w > 14 ? [['restroom', 0.18], ['restroom', 0.18], ['storage', 0.42], ['office', 0.22]] : [['restroom', 0.3], ['storage', 0.7]];
  const xs = cuts(-hw, hw, back.map((b) => b[1]));
  back.forEach(([k], i) => add(k, xs[i], -hd, xs[i + 1], -hd + backD));
  const walls = wallsFor(rooms, w, d);
  const shop = rooms[0];
  for (const r of rooms.slice(1)) { const wl = walls.find((x) => !x.exterior && x.rooms.includes(r.id) && x.rooms.includes(shop.id)); if (wl) doorOn(wl, DOOR_W, 'door', r.kind === 'storage' ? 0.85 : 0.5, r); }
  const fw = walls.find((x) => x.exterior && Math.abs(x.a[1] - hd) < 0.02)!;
  const fx = w * 0.18;                                                                  // the door a little off centre; glass either side
  fw.openings.push(frontOpening(fw, fx - 0.9, fx + 0.9));
  fw.openings[0].t0 -= 0.4; fw.openings[0].t1 += 0.4;                                   // double doors
  for (const t of [0.12, 0.3, 0.75, 0.9]) { const c = wallLen(fw) * t; fw.openings.push({ t0: c - 1.2, t1: c + 1.2, kind: 'window' }); }
  fw.openings = dropOverlaps(fw.openings);
  return { use: 'store', w, d, floorH: 3.4, floors: [{ level: 0, rooms, walls, props: [], stairs: null }], front: { x0: fx - 1.3, z0: hd - 0.4, x1: fx + 1.3, z1: hd } };
}

export function makePlan(inp: PlanInput): Plan {
  const p = inp.kind === 'house' ? housePlan(inp) : storePlan(inp);
  furnish(p, inp);
  return p;
}

// ---------------- furniture ----------------
/** the clear floor in front of every door, kept free of furniture */
function doorZones(f: Floor): Rect[] {
  const out: Rect[] = [];
  for (const wl of f.walls) for (const o of wl.openings) {
    if (o.kind === 'window') continue;
    const horiz = Math.abs(wl.a[1] - wl.b[1]) < 0.02, s = horiz ? Math.sign(wl.b[0] - wl.a[0]) : Math.sign(wl.b[1] - wl.a[1]);
    if (horiz) { const xa = wl.a[0] + o.t0 * s, xb = wl.a[0] + o.t1 * s; out.push({ x0: Math.min(xa, xb) - 0.15, x1: Math.max(xa, xb) + 0.15, z0: wl.a[1] - 1.1, z1: wl.a[1] + 1.1 }); }
    else { const za = wl.a[1] + o.t0 * s, zb = wl.a[1] + o.t1 * s; out.push({ z0: Math.min(za, zb) - 0.15, z1: Math.max(za, zb) + 0.15, x0: wl.a[0] - 1.1, x1: wl.a[0] + 1.1 }); }
  }
  if (f.stairs) out.push({ x0: f.stairs.x0 - 0.1, z0: f.stairs.z0 - 0.1, x1: f.stairs.x1 + 0.1, z1: f.stairs.z1 + 1.0 });
  return out;
}
const overlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const propRect = (p: Prop): Rect => {
  const s = Math.abs(Math.sin(p.rot)) > 0.5, w = s ? p.d : p.w, d = s ? p.w : p.d;
  return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - d / 2, z1: p.z + d / 2 };
};

/** furniture against the walls of a room: try each wall in turn and slide along it to the first clear spot */
function place(f: Floor, r: Room, blocked: Rect[], kind: string, w: number, d: number, h: number, opt: { center?: boolean; color?: number; pref?: number } = {}): Prop | null {
  const m = WALL_T / 2 + 0.03;
  const cand: Prop[] = [];
  if (opt.center) cand.push({ kind, x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w, d, h, rot: 0, room: r.id, color: opt.color });
  else {
    // against each of the four walls; the long side of the piece along the wall, its back to the wall
    const walls: [number, number, number, number, number][] = [               // x0, z0, x1, z1 of the strip, rotation
      [r.x0 + m, r.z0 + m, r.x1 - m, r.z0 + m + d, 0], [r.x0 + m, r.z1 - m - d, r.x1 - m, r.z1 - m, Math.PI],
      [r.x0 + m, r.z0 + m, r.x0 + m + d, r.z1 - m, Math.PI / 2], [r.x1 - m - d, r.z0 + m, r.x1 - m, r.z1 - m, -Math.PI / 2],
    ];
    const order = [0, 1, 2, 3].map((i) => (i + (opt.pref ?? 0)) % 4);
    for (const i of order) {
      const [x0, z0, x1, z1, rot] = walls[i], along = i < 2;
      const len = along ? x1 - x0 : z1 - z0;
      if (len < w) continue;
      for (let k = 0; k <= 8; k++) {
        const t = (k % 2 ? -1 : 1) * Math.ceil(k / 2) / 8, c = 0.5 + t * 0.5;          // from the middle outward
        const pos = (along ? x0 : z0) + w / 2 + (len - w) * c;
        cand.push(along ? { kind, x: pos, z: (z0 + z1) / 2, w, d, h, rot, room: r.id, color: opt.color } : { kind, x: (x0 + x1) / 2, z: pos, w, d, h, rot, room: r.id, color: opt.color });
      }
    }
  }
  for (const p of cand) {
    const pr = propRect(p);
    if (!inside(r, pr.x0, pr.z0, 0.04) || !inside(r, pr.x1, pr.z1, 0.04)) continue;
    if (blocked.some((b) => overlap(b, pr)) || f.props.some((q) => overlap(propRect(q), pr))) continue;
    f.props.push(p); return p;
  }
  return null;
}

const WOOD = [0x8b5a2b, 0x6b4423, 0xa0703c, 0x5c3a21], FABRIC = [0x4a5d7a, 0x7a4a4a, 0x55705a, 0x8a7a5a, 0x3d3d48, 0x9a8a7a];
function furnish(p: Plan, inp: PlanInput): void {
  const R = rng(inp.seed + '|furn'), pick = <T>(a: T[]): T => a[Math.floor(R() * a.length)];
  const sofa = pick(FABRIC), wood = pick(WOOD);
  for (const f of p.floors) {
    const blocked = doorZones(f);
    if (f.stairs) f.props.push({ kind: 'stairs', x: (f.stairs.x0 + f.stairs.x1) / 2, z: (f.stairs.z0 + f.stairs.z1) / 2, w: f.stairs.x1 - f.stairs.x0, d: f.stairs.z1 - f.stairs.z0, h: p.floorH, rot: 0, room: 0, color: wood });
    for (const r of f.rooms) {
      const A = area(r);
      switch (r.kind) {
        case 'living':
          place(f, r, blocked, 'sofa', 2.1, 0.9, 0.85, { color: sofa });
          place(f, r, blocked, 'tv', 1.4, 0.45, 1.1, { pref: 1 });
          if (A > 14) place(f, r, blocked, 'armchair', 0.9, 0.9, 0.85, { color: sofa, pref: 2 });
          place(f, r, blocked, 'bookcase', 1.0, 0.35, 1.9, { color: wood, pref: 3 });
          place(f, r, blocked, 'rug', Math.min(2.4, (r.x1 - r.x0) * 0.5), Math.min(1.7, (r.z1 - r.z0) * 0.4), 0.02, { center: true, color: pick(FABRIC) });
          break;
        case 'kitchen':
          place(f, r, blocked, 'counter', Math.min(3.2, (r.x1 - r.x0) - 1.2), 0.65, 0.92, { color: 0xe8e4dc });
          place(f, r, blocked, 'fridge', 0.8, 0.75, 1.8, { pref: 2 });
          place(f, r, blocked, 'stove', 0.76, 0.65, 0.92, { pref: 1 });
          if (A > 11) place(f, r, blocked, 'table', 1.2, 0.8, 0.75, { center: true, color: wood });
          break;
        case 'dining': place(f, r, blocked, 'table', Math.min(1.8, (r.x1 - r.x0) - 1.6), Math.min(1.0, (r.z1 - r.z0) - 1.6), 0.75, { center: true, color: wood }); place(f, r, blocked, 'sideboard', 1.4, 0.45, 0.85, { color: wood }); break;
        case 'bedroom':
          place(f, r, blocked, 'bed', A > 11 ? 1.6 : 1.0, 2.05, 0.55, { color: pick(FABRIC), pref: R() < 0.5 ? 0 : 2 });
          place(f, r, blocked, 'wardrobe', 1.2, 0.6, 2.0, { color: wood, pref: 1 });
          place(f, r, blocked, 'nightstand', 0.45, 0.4, 0.55, { color: wood });
          if (A > 10) place(f, r, blocked, 'desk', 1.1, 0.55, 0.75, { color: wood, pref: 3 });
          break;
        case 'bath': place(f, r, blocked, 'tub', 1.6, 0.75, 0.6); place(f, r, blocked, 'toilet', 0.45, 0.7, 0.75, { pref: 1 }); place(f, r, blocked, 'basin', 0.6, 0.45, 0.85, { pref: 2 }); break;
        case 'wc': case 'restroom': place(f, r, blocked, 'toilet', 0.45, 0.7, 0.75); place(f, r, blocked, 'basin', 0.55, 0.42, 0.85, { pref: 1 }); break;
        case 'laundry': place(f, r, blocked, 'washer', 0.65, 0.65, 0.9); place(f, r, blocked, 'washer', 0.65, 0.65, 0.9); break;
        case 'study': place(f, r, blocked, 'desk', 1.3, 0.6, 0.75, { color: wood }); place(f, r, blocked, 'bookcase', 1.0, 0.35, 1.9, { color: wood, pref: 2 }); break;
        case 'closet': place(f, r, blocked, 'shelf', Math.min(1.2, (r.x1 - r.x0) - 0.3), 0.4, 1.8, { color: wood }); break;
        case 'hall': if (!f.stairs) place(f, r, blocked, 'coatrack', 0.4, 0.4, 1.7, { color: wood }); break;
        case 'storage': for (let k = 0; k < 4; k++) place(f, r, blocked, 'rack', 1.8, 0.6, 2.2, { pref: k }); break;
        case 'office': place(f, r, blocked, 'desk', 1.3, 0.65, 0.75); place(f, r, blocked, 'safe', 0.6, 0.6, 1.0, { pref: 1 }); break;
        case 'shop': furnishShop(p, f, r, blocked, inp.sub ?? 'gas'); break;
      }
    }
  }
}

function furnishShop(p: Plan, f: Floor, r: Room, blocked: Rect[], sub: 'gas' | 'grocery' | 'shop'): void {
  const front = p.front;
  // the counter beside the door, the till on it, the cigarette and lottery wall behind
  const cx = Math.max(r.x0 + 1.6, Math.min(r.x1 - 1.6, front.x0 - 1.8));
  f.props.push({ kind: 'counter', x: cx, z: r.z1 - 2.4, w: 2.6, d: 0.7, h: 1.0, rot: 0, room: r.id, color: 0x3a3f4a });
  f.props.push({ kind: 'register', x: cx, z: r.z1 - 2.4, w: 0.45, d: 0.4, h: 1.3, rot: 0, room: r.id });
  // coolers along the back wall of the sales floor (gaps left at the back-room doors by the blocked zones)
  for (let k = 0; k < 12; k++) if (!place(f, r, blocked, 'cooler', 1.6, 0.8, 2.1, { pref: 0 })) break;
  // aisles of shelving running front to back in the middle
  const ax0 = r.x0 + 2.0, ax1 = r.x1 - 2.0, zA = r.z0 + 1.7, zB = r.z1 - 3.1;          // clear of the coolers behind and the counter in front
  if (zB - zA > 1.5) for (let x = ax0 + 0.5; x < ax1 - 0.4; x += 2.4) {
    const pr: Prop = { kind: 'shelf', x, z: (zA + zB) / 2, w: 0.9, d: zB - zA, h: 1.6, rot: 0, room: r.id, color: sub === 'grocery' ? 0xd8d8d8 : 0xb8bcc4 };
    const rect = propRect(pr);
    if (!blocked.some((b) => overlap(b, rect)) && !f.props.some((q) => overlap(propRect(q), rect))) f.props.push(pr);
  }
  if (sub === 'gas') { place(f, r, blocked, 'coffee', 1.6, 0.6, 1.0, { pref: 2 }); place(f, r, blocked, 'atm', 0.7, 0.6, 1.6, { pref: 3 }); place(f, r, blocked, 'icebox', 1.4, 0.8, 1.0, { pref: 1 }); }
}

/** solid wall pieces (openings cut out) for collision, as segments with their thickness */
export function solidSegments(f: Floor): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const wl of f.walls) {
    const L = wallLen(wl), ux = (wl.b[0] - wl.a[0]) / L, uz = (wl.b[1] - wl.a[1]) / L;
    let t = 0;
    for (const o of [...wl.openings.filter((x) => x.kind !== 'window')].sort((a, b) => a.t0 - b.t0)) {
      if (o.t0 > t) out.push([wl.a[0] + ux * t, wl.a[1] + uz * t, wl.a[0] + ux * o.t0, wl.a[1] + uz * o.t0]);
      t = Math.max(t, o.t1);
    }
    if (t < L) out.push([wl.a[0] + ux * t, wl.a[1] + uz * t, wl.b[0], wl.b[1]]);
  }
  return out;
}

/** push a point (radius r) out of the walls and the bigger furniture: the depth and the direction into the obstacle (for the walker) */
export function collide(f: Floor, x: number, z: number, r = 0.3): { d: number; ux: number; uz: number } {
  let best = { d: 0, ux: 0, uz: 0 };
  for (const [ax, az, bx, bz] of solidSegments(f)) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const px = ax + dx * t, pz = az + dz * t, ox = px - x, oz = pz - z, dist = Math.hypot(ox, oz), pen = r + WALL_T / 2 - dist;
    if (pen > best.d) best = { d: pen, ux: dist > 1e-6 ? ox / dist : 0, uz: dist > 1e-6 ? oz / dist : 1 };
  }
  for (const p of f.props) {
    if (p.h < 0.3 || p.kind === 'rug' || p.kind === 'stairs') continue;
    const q = propRect(p), cx = Math.max(q.x0, Math.min(q.x1, x)), cz = Math.max(q.z0, Math.min(q.z1, z)), ox = cx - x, oz = cz - z, dist = Math.hypot(ox, oz), pen = r - dist;
    if (pen > best.d && dist > 1e-6) best = { d: pen, ux: ox / dist, uz: oz / dist };
  }
  return best;
}
export { WALL_T };
