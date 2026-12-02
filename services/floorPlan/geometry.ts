/**
 * Plan geometry: polygons, oriented footprints, collisions, openings, photo rectification (homography) and
 * room stitching. All in feet. Pure functions, no DOM.
 */
import type { FloorPlan, Opening, PlacedItem, Pt, Room } from './model';
import { fixture } from './fixtures';
import { homographyFromQuads } from '../tela/raster/transform';

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function polygonArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}

export function bbox(poly: Pt[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance from p to the room's walls (∞ outside is not special-cased; pair with pointInPolygon). */
export function distToWalls(p: Pt, poly: Pt[]): number {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) m = Math.min(m, distToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return m;
}

export function wallSegment(room: Room, wall: number): [Pt, Pt] {
  const n = room.polygon.length;
  return [room.polygon[((wall % n) + n) % n], room.polygon[(((wall + 1) % n) + n) % n]];
}

/** Opening centre, the inward unit normal and the along-wall unit direction. */
export function openingFrame(room: Room, o: Opening): { c: Pt; inward: Pt; along: Pt } {
  const [a, b] = wallSegment(room, o.wall);
  const len = dist(a, b) || 1;
  const along = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const c = { x: a.x + along.x * o.offset, y: a.y + along.y * o.offset };
  // Pick whichever normal points into the room.
  let inward = { x: -along.y, y: along.x };
  if (!pointInPolygon({ x: c.x + inward.x * 0.5, y: c.y + inward.y * 0.5 }, room.polygon)) inward = { x: along.y, y: -along.x };
  return { c, inward, along };
}

// ── Item footprints ─────────────────────────────────────────────────────────────────────────────────────────

export interface Footprint { shape: 'CIRCLE' | 'OBB'; c: Pt; r: number; hw: number; hd: number; rot: number }

export function itemSize(it: PlacedItem): { w: number; d: number } {
  const f = fixture(it.fixtureId);
  return { w: it.w ?? f.w, d: it.d ?? f.d };
}

/** The footprint, optionally grown by `pad` ft on every side (pad = fixture clearance gives the "use zone"). */
export function footprint(it: PlacedItem, pad = 0): Footprint {
  const f = fixture(it.fixtureId);
  const { w, d } = itemSize(it);
  if (f.shape === 'ROUND') return { shape: 'CIRCLE', c: { x: it.x, y: it.y }, r: w / 2 + pad, hw: w / 2 + pad, hd: d / 2 + pad, rot: 0 };
  return { shape: 'OBB', c: { x: it.x, y: it.y }, r: Math.hypot(w, d) / 2 + pad, hw: w / 2 + pad, hd: d / 2 + pad, rot: it.rot };
}

export function obbCorners(fp: Footprint): Pt[] {
  const r = (fp.rot * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const x = sx * fp.hw, y = sy * fp.hd;
    return { x: fp.c.x + x * cs - y * sn, y: fp.c.y + x * sn + y * cs };
  });
}

/** Points sampled on the footprint outline (for containment tests against non-convex rooms). */
export function outline(fp: Footprint, n = 16): Pt[] {
  if (fp.shape === 'CIRCLE') return Array.from({ length: n }, (_, i) => ({ x: fp.c.x + fp.r * Math.cos((i / n) * 2 * Math.PI), y: fp.c.y + fp.r * Math.sin((i / n) * 2 * Math.PI) }));
  const cs = obbCorners(fp), out: Pt[] = [];
  for (let i = 0; i < 4; i++) { const a = cs[i], b = cs[(i + 1) % 4]; for (let k = 0; k < 3; k++) out.push({ x: a.x + ((b.x - a.x) * k) / 3, y: a.y + ((b.y - a.y) * k) / 3 }); }
  return out;
}

function project(pts: Pt[], ax: Pt) { let mn = Infinity, mx = -Infinity; for (const p of pts) { const v = p.x * ax.x + p.y * ax.y; mn = Math.min(mn, v); mx = Math.max(mx, v); } return [mn, mx]; }

function obbAxes(fp: Footprint): Pt[] { const r = (fp.rot * Math.PI) / 180; return [{ x: Math.cos(r), y: Math.sin(r) }, { x: -Math.sin(r), y: Math.cos(r) }]; }

/** Signed separation: > 0 means a gap of that many ft, ≤ 0 means overlap. Exact for circle/circle & OBB/OBB (SAT). */
export function separation(a: Footprint, b: Footprint): number {
  if (a.shape === 'CIRCLE' && b.shape === 'CIRCLE') return dist(a.c, b.c) - a.r - b.r;
  if (a.shape === 'OBB' && b.shape === 'OBB') {
    const ca = obbCorners(a), cb = obbCorners(b);
    let best = -Infinity;
    for (const ax of [...obbAxes(a), ...obbAxes(b)]) {
      const [a0, a1] = project(ca, ax), [b0, b1] = project(cb, ax);
      best = Math.max(best, Math.max(b0 - a1, a0 - b1));
    }
    return best;
  }
  const circle = a.shape === 'CIRCLE' ? a : b, box = a.shape === 'CIRCLE' ? b : a;
  // Circle centre into the box's frame, clamp, measure.
  const r = (-box.rot * Math.PI) / 180, dx = circle.c.x - box.c.x, dy = circle.c.y - box.c.y;
  const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
  const qx = Math.max(-box.hw, Math.min(box.hw, lx)), qy = Math.max(-box.hd, Math.min(box.hd, ly));
  const inside = Math.abs(lx) <= box.hw && Math.abs(ly) <= box.hd;
  const d = Math.hypot(lx - qx, ly - qy);
  return (inside ? -Math.min(box.hw - Math.abs(lx), box.hd - Math.abs(ly)) : d) - circle.r;
}

export function insideRoom(fp: Footprint, room: Room, margin = 0): boolean {
  return outline(fp).every(p => pointInPolygon(p, room.polygon) && distToWalls(p, room.polygon) >= margin - 1e-6);
}

export const roomOf = (plan: FloorPlan, id: string) => plan.rooms.find(r => r.id === id);

// ── Photo rectification ─────────────────────────────────────────────────────────────────────────────────────
//
// A planner marks four floor points in a photo that form a known rectangle (a dance-floor panel, a rug, the
// corners of a 4×8 stage deck, floor tiles…). The 3×3 homography from image → floor (ft) then maps every other
// point they click on the floor (room corners, door jambs, columns) to true plan coordinates. This is the same
// planar-perspective model magicplan-style apps use, with no ML in the loop, so it works offline.

/**
 * Solve H (row-major, h33 = 1) with H·src_i ∝ dst_i for four correspondences. The solve is Tela's single
 * implementation (services/tela/raster/transform.ts homographyFromQuads, also used by the Tela perspective tools);
 * this wrapper adds the degeneracy check planners need — three clicks on one line give a meaningless result.
 */
export function homography(src: Pt[], dst: Pt[]): number[] {
  if (src.length !== 4 || dst.length !== 4) throw new Error('Homography needs exactly four point pairs.');
  for (const quad of [src, dst]) {
    const scale = Math.max(1, ...quad.map(p => Math.abs(p.x) + Math.abs(p.y)));
    for (let i = 0; i < 4; i++) {
      const [a, b, c] = [quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]];
      if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-9 * scale * scale) {
        throw new Error('These four points are collinear — pick the corners of a rectangle on the floor.');
      }
    }
  }
  return homographyFromQuads(src.map(p => [p.x, p.y]), dst.map(p => [p.x, p.y]));
}

export function applyHomography(H: number[], p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** Image pixels → plan feet using a reference rectangle of known size (corners in order around the rectangle). */
export function rectifyFloorPoints(refImg: Pt[], refWidthFt: number, refDepthFt: number, imgPts: Pt[]): Pt[] {
  const H = homography(refImg, [{ x: 0, y: 0 }, { x: refWidthFt, y: 0 }, { x: refWidthFt, y: refDepthFt }, { x: 0, y: refDepthFt }]);
  return imgPts.map(p => applyHomography(H, p));
}

/** One known length in a top-down image/scan (e.g. a floor-plan PDF): scale px → ft. */
export function scaleFromReference(a: Pt, b: Pt, knownFt: number): number {
  const px = dist(a, b); if (!px) throw new Error('The two reference points are the same.');
  return knownFt / px;
}

/** Re-base a traced polygon so its bbox starts at (0,0) and snap to the nearest 0.25 ft. */
export function normalisePolygon(poly: Pt[], snap = 0.25): Pt[] {
  const b = bbox(poly);
  return poly.map(p => ({ x: Math.round((p.x - b.minX) / snap) * snap, y: Math.round((p.y - b.minY) / snap) * snap }));
}

/** Snap near-right angles to right angles (photo traces drift a degree or two). Keeps the first edge's heading. */
export function squareUp(poly: Pt[], toleranceDeg = 8): Pt[] {
  if (poly.length < 3) return poly;
  const out: Pt[] = [poly[0]];
  const h0 = Math.atan2(poly[1].y - poly[0].y, poly[1].x - poly[0].x);
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i], prev = out[i - 1];
    const len = dist(a, b), ang = Math.atan2(b.y - a.y, b.x - a.x);
    const rel = ang - h0, q = Math.round(rel / (Math.PI / 2)) * (Math.PI / 2);
    const use = Math.abs(rel - q) <= (toleranceDeg * Math.PI) / 180 ? h0 + q : ang;
    out.push({ x: prev.x + Math.cos(use) * len, y: prev.y + Math.sin(use) * len });
  }
  return out;
}

// ── Room stitching ──────────────────────────────────────────────────────────────────────────────────────────
//
// Each captured room has its own local coordinates. To stitch, the planner picks the same doorway in both rooms;
// room B is rotated so its doorway's inward normal points opposite room A's, then translated so the door centres
// coincide (plus the wall thickness). The openings are linked so the egress check walks through.

export function transformRoom(room: Room, rotDeg: number, dx: number, dy: number): Room {
  const r = (rotDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const tp = (p: Pt) => ({ x: p.x * c - p.y * s + dx, y: p.x * s + p.y * c + dy });
  return {
    ...room,
    polygon: room.polygon.map(tp),
    features: room.features.map(f => { const q = tp({ x: f.x, y: f.y }); return { ...f, x: q.x, y: q.y }; }),
  };
}

export function stitchRooms(a: Room, doorA: string, b: Room, doorB: string, wallThicknessFt = 0.5): { a: Room; b: Room } {
  const oa = a.openings.find(o => o.id === doorA), ob = b.openings.find(o => o.id === doorB);
  if (!oa || !ob) throw new Error('Pick a doorway in each room to stitch them together.');
  const fa = openingFrame(a, oa), fb = openingFrame(b, ob);
  // Rotate B so its inward normal = −(A's inward normal).
  const want = Math.atan2(-fa.inward.y, -fa.inward.x), have = Math.atan2(fb.inward.y, fb.inward.x);
  const rot = ((want - have) * 180) / Math.PI;
  const rotated = transformRoom(b, rot, 0, 0);
  const fb2 = openingFrame(rotated, ob);
  const target = { x: fa.c.x - fa.inward.x * wallThicknessFt, y: fa.c.y - fa.inward.y * wallThicknessFt };
  const moved = transformRoom(rotated, 0, target.x - fb2.c.x, target.y - fb2.c.y);
  const link = (r: Room, oid: string, roomId: string, openingId: string): Room =>
    ({ ...r, openings: r.openings.map(o => (o.id === oid ? { ...o, linksTo: { roomId, openingId } } : o)) });
  return { a: link(a, doorA, b.id, doorB), b: link(moved, doorB, a.id, doorA) };
}

/** Bounding box of the whole venue (all rooms). */
export function venueBox(plan: FloorPlan) { return bbox(plan.rooms.flatMap(r => r.polygon)); }
