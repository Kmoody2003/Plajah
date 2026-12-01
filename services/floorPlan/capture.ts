/**
 * Venue capture: turn photos, a walkthrough video or an existing floor-plan image into to-scale rooms.
 *
 * Three paths, from most to least precise, and the planner sees which one produced each room:
 *   1. TRACE a top-down diagram/PDF page: click two points of a known length (scale) then the corners.
 *   2. RECTIFY a photo: click four floor points of a known rectangle (a 3×3 dance-floor panel, a 4×8 stage deck,
 *      a 2×2 ft tile, a rug) — a planar homography (geometry.ts) maps every other floor click to true feet.
 *   3. AI VISION: photos or keyframes from a walkthrough video go to a vision model (Gemini on the server, or a
 *      local vision model), which returns room shape, doors, columns, ceiling height and scale clues as JSON.
 *      Every number is clamped, the room is squared up, and confidence + clues are shown so planners can verify
 *      with one tape measurement (and re-scale everything from it with `rescaleRoom`).
 * Rooms captured separately are joined with `stitchRooms` (geometry.ts) through a shared doorway.
 */
import { normalisePolygon, polygonArea, rectifyFloorPoints, scaleFromReference, squareUp } from './geometry';
import type { FeatureKind, FloorFinish, Opening, OpeningKind, Pt, Room } from './model';
import { uid } from './model';

// ── Path 1 & 2: manual trace ─────────────────────────────────────────────────────────────────────────────────

export interface TraceInput {
  mode: 'TOP_DOWN' | 'PERSPECTIVE';
  /** TOP_DOWN: two image points + the real distance between them. */
  scaleRef?: { a: Pt; b: Pt; ft: number };
  /** PERSPECTIVE: four image points around a known floor rectangle, in order, + its size. */
  rectRef?: { pts: Pt[]; widthFt: number; depthFt: number };
  /** Room corners clicked on the image, in order around the room. */
  corners: Pt[];
  /** Door clicks: two image points per opening (its two jambs). */
  doors?: { a: Pt; b: Pt; kind: OpeningKind; mainEntry?: boolean }[];
  columns?: Pt[];
  name?: string;
  ceilingFt?: number;
}

export function roomFromTrace(t: TraceInput): Room {
  if (t.corners.length < 3) throw new Error('Click at least three corners of the room.');
  const toFt = (pts: Pt[]): Pt[] => {
    if (t.mode === 'TOP_DOWN') {
      if (!t.scaleRef) throw new Error('Mark a known length first (e.g. a doorway is usually 3 ft; a double door 6 ft).');
      const k = scaleFromReference(t.scaleRef.a, t.scaleRef.b, t.scaleRef.ft);
      return pts.map(p => ({ x: p.x * k, y: p.y * k }));
    }
    if (!t.rectRef) throw new Error('Mark the four corners of something rectangular on the floor with a known size.');
    return rectifyFloorPoints(t.rectRef.pts, t.rectRef.widthFt, t.rectRef.depthFt, pts);
  };
  const rawCorners = toFt(t.corners);
  // Normalise using the corners' bbox so doors/columns stay aligned with the room.
  const minX = Math.min(...rawCorners.map(p => p.x)), minY = Math.min(...rawCorners.map(p => p.y));
  const shift = (p: Pt) => ({ x: p.x - minX, y: p.y - minY });
  const polygon = normalisePolygon(squareUp(rawCorners.map(shift)));
  const id = uid('room');
  const openings: Opening[] = [];
  for (const d of t.doors || []) {
    const [a, b] = toFt([d.a, d.b]).map(shift);
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const { wall, offset } = nearestWall(polygon, c);
    openings.push({ id: uid('op'), kind: d.kind, wall, offset, width: Math.max(2.5, Math.min(20, Math.hypot(b.x - a.x, b.y - a.y))), mainEntry: d.mainEntry });
  }
  if (!openings.some(o => o.mainEntry) && openings.length) openings[0].mainEntry = true;
  const features = (t.columns?.length ? toFt(t.columns).map(shift) : []).map(p => ({ id: uid('col'), kind: 'COLUMN' as FeatureKind, x: p.x, y: p.y, w: 2, d: 2 }));
  return { id, name: t.name || 'Traced room', polygon, ceilingFt: t.ceilingFt || 12, floor: 'HARDWOOD', openings, features, source: { kind: 'PHOTO_TRACE', confidence: t.mode === 'TOP_DOWN' ? 0.95 : 0.85, note: t.mode === 'TOP_DOWN' ? 'Scaled from a known length' : 'Rectified from a known floor rectangle' } };
}

export function nearestWall(poly: Pt[], p: Pt): { wall: number; offset: number; dist: number } {
  let best = { wall: 0, offset: 0, dist: Infinity };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < best.dist) best = { wall: i, offset: t * Math.sqrt(l2), dist: d };
  }
  return best;
}

/** One tape measurement fixes AI or trace scale: scale every coordinate so wall `wall` measures `actualFt`. */
export function rescaleRoom(room: Room, wall: number, actualFt: number): Room {
  const a = room.polygon[wall], b = room.polygon[(wall + 1) % room.polygon.length];
  const k = actualFt / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
  return {
    ...room,
    polygon: room.polygon.map(p => ({ x: p.x * k, y: p.y * k })),
    openings: room.openings.map(o => ({ ...o, offset: o.offset * k })),
    features: room.features.map(f => ({ ...f, x: f.x * k, y: f.y * k, w: f.w * k, d: f.d * k })),
    source: { ...(room.source || { kind: 'MANUAL' }), note: `${room.source?.note || ''} · rescaled to a ${actualFt} ft tape measurement`.trim(), confidence: Math.max(room.source?.confidence ?? 0.5, 0.9) },
  };
}

// ── Path 3: AI vision ────────────────────────────────────────────────────────────────────────────────────────

export const VISION_SYSTEM = [
  'You are a venue surveyor for an event planner. From the photos (or video keyframes) of ONE venue, reconstruct each room\'s floor plan in FEET.',
  'Use scale clues: standard door 3 ft wide × 6.67-7 ft tall, double doors 6 ft, banquet chairs ~1.5 ft wide, 60" round tables 5 ft, ceiling tiles 2×2 ft, carpet/floor tiles, outlets ~1.25 ft off the floor, people ~5.6 ft.',
  'Return ONLY JSON: {"rooms":[{"name":string,"shape":"RECT"|"POLYGON","widthFt":number,"depthFt":number,"polygonFt"?:[[x,y],...],"ceilingFt":number,"floor":"HARDWOOD"|"CARPET"|"CONCRETE"|"TILE"|"MARBLE"|"GRASS"|"TENT_FLOOR",',
  '"openings":[{"kind":"DOOR"|"DOUBLE_DOOR"|"EXIT"|"SERVICE_DOOR"|"WINDOW"|"OPENING","wall":"N"|"E"|"S"|"W","offsetFt":number,"widthFt":number,"mainEntry"?:boolean}],',
  '"features":[{"kind":"COLUMN"|"OUTLET"|"RIGGING_POINT"|"FIREPLACE"|"BUILT_IN_BAR"|"STAIRS"|"OBSTRUCTION","xFt":number,"yFt":number,"wFt":number,"dFt":number}],',
  '"existingFurniture":[{"type":string,"count":number}],"style":string,"palette":[string],"lighting":string,"scaleClues":[string],"confidence":number}],"notes":string}',
  'Walls: N is the wall farthest from the camera in the first image, then clockwise E, S, W. offsetFt runs along the wall from its left end as seen from inside the room (N: from the west corner).',
  'If several photos show the same room, merge them. Prefer RECT with widthFt (along N wall) and depthFt. Be honest in confidence (0-1) and list the clues you used.',
].join('\n');

export interface VisionRoomRaw { [k: string]: unknown }
export interface VisionResult { rooms: Room[]; notes: string; style?: string; palette?: string[]; lighting?: string; existing: { type: string; count: number }[]; clues: string[] }

const num = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
const FLOORS: FloorFinish[] = ['HARDWOOD', 'CARPET', 'CONCRETE', 'TILE', 'MARBLE', 'GRASS', 'TENT_FLOOR'];
const OPEN_KINDS: OpeningKind[] = ['DOOR', 'DOUBLE_DOOR', 'EXIT', 'SERVICE_DOOR', 'WINDOW', 'OPENING'];
const FEAT_KINDS: FeatureKind[] = ['COLUMN', 'OUTLET', 'RIGGING_POINT', 'FIREPLACE', 'BUILT_IN_BAR', 'STAIRS', 'OBSTRUCTION'];

/** Rect polygon walls: 0 = N (0,0)→(w,0), 1 = E, 2 = S (w,d)→(0,d), 3 = W. Offsets measured from the wall's start vertex. */
const WALL_INDEX: Record<string, number> = { N: 0, E: 1, S: 2, W: 3 };

/** Model output → validated rooms. Never trusts the numbers: clamps, squares up, drops nonsense. */
export function sanitizeVision(json: unknown, source: 'AI_VISION' | 'VIDEO' = 'AI_VISION'): VisionResult {
  const j = (json && typeof json === 'object' ? json : {}) as any;
  const rooms: Room[] = [];
  const existing: VisionResult['existing'] = [], clues: string[] = [];
  let style: string | undefined, palette: string[] | undefined, lighting: string | undefined;
  for (const r of (Array.isArray(j.rooms) ? j.rooms : []).slice(0, 12)) {
    const w = num(r.widthFt, 8, 400, 40), d = num(r.depthFt, 8, 400, 30);
    let polygon: Pt[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
    let isRect = true;
    if (r.shape === 'POLYGON' && Array.isArray(r.polygonFt) && r.polygonFt.length >= 3 && r.polygonFt.length <= 40) {
      const pts = r.polygonFt.map((p: any) => ({ x: num(p?.[0], -400, 400, 0), y: num(p?.[1], -400, 400, 0) }));
      const sq = normalisePolygon(squareUp(pts));
      if (polygonArea(sq) > 50) { polygon = sq; isRect = false; }
    }
    const id = uid('room');
    const wallLen = (i: number) => { const a = polygon[i], b = polygon[(i + 1) % polygon.length]; return Math.hypot(b.x - a.x, b.y - a.y); };
    const openings: Opening[] = [];
    for (const o of (Array.isArray(r.openings) ? r.openings : []).slice(0, 30)) {
      const kind = OPEN_KINDS.includes(o?.kind) ? o.kind : 'DOOR';
      const wall = isRect ? (WALL_INDEX[String(o?.wall).toUpperCase()] ?? 2) : Math.min(polygon.length - 1, Math.max(0, Math.round(Number(o?.wall) || 0)));
      const L = wallLen(wall);
      const width = num(o?.widthFt, 2, Math.max(2, L - 1), kind === 'DOUBLE_DOOR' ? 6 : 3);
      // Our rect walls run clockwise (N W→E, E N→S, S E→W, W S→N), which is exactly "from the left end as
      // seen from inside the room" for every wall, so the model's offsets map straight through.
      const offset = Math.max(width / 2, Math.min(L - width / 2, num(o?.offsetFt, 0, L, L / 2)));
      openings.push({ id: uid('op'), kind, wall, offset, width, mainEntry: o?.mainEntry === true });
    }
    if (!openings.some(o => o.kind !== 'WINDOW')) openings.push({ id: uid('op'), kind: 'DOUBLE_DOOR', wall: 2, offset: wallLen(2) / 2, width: 6, mainEntry: true });
    if (!openings.some(o => o.mainEntry)) (openings.find(o => o.kind === 'DOUBLE_DOOR') || openings.find(o => o.kind !== 'WINDOW'))!.mainEntry = true;
    const features = (Array.isArray(r.features) ? r.features : []).slice(0, 60).map((f: any) => ({
      id: uid('ft'), kind: FEAT_KINDS.includes(f?.kind) ? f.kind : 'OBSTRUCTION',
      x: num(f?.xFt, 0, w, w / 2), y: num(f?.yFt, 0, d, d / 2), w: num(f?.wFt, 0.5, 30, 2), d: num(f?.dFt, 0.5, 30, 2),
    }));
    for (const e of Array.isArray(r.existingFurniture) ? r.existingFurniture.slice(0, 20) : []) if (e?.type) existing.push({ type: String(e.type).slice(0, 60), count: num(e.count, 0, 2000, 1) });
    for (const c of Array.isArray(r.scaleClues) ? r.scaleClues.slice(0, 10) : []) clues.push(String(c).slice(0, 160));
    style = style || (typeof r.style === 'string' ? r.style.slice(0, 120) : undefined);
    palette = palette || (Array.isArray(r.palette) ? r.palette.slice(0, 8).map((x: any) => String(x).slice(0, 30)) : undefined);
    lighting = lighting || (typeof r.lighting === 'string' ? r.lighting.slice(0, 160) : undefined);
    rooms.push({
      id, name: typeof r.name === 'string' ? r.name.slice(0, 80) : `Room ${rooms.length + 1}`, polygon,
      ceilingFt: num(r.ceilingFt, 7, 80, 12), floor: FLOORS.includes(r.floor) ? r.floor : 'HARDWOOD', openings, features,
      source: { kind: source, confidence: num(r.confidence, 0, 1, 0.5), note: 'Estimated by vision model — confirm one wall with a tape measure' },
    });
  }
  return { rooms, notes: typeof j.notes === 'string' ? j.notes.slice(0, 600) : '', style, palette, lighting, existing, clues };
}

// ── Video keyframes ──────────────────────────────────────────────────────────────────────────────────────────

/** Sharpness = variance of the Laplacian on luminance (blurry walkthrough frames score low). */
export function sharpness(data: Uint8ClampedArray, w: number, h: number): number {
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x, v = 4 * L[k] - L[k - 1] - L[k + 1] - L[k - w] - L[k + w];
    s += v; s2 += v * v; n++;
  }
  return n ? s2 / n - (s / n) ** 2 : 0;
}

/** Pick `n` frames spread over the walkthrough: split into n windows, take the sharpest of each. */
export function pickKeyframes(scores: { t: number; score: number }[], n: number): number[] {
  if (!scores.length) return [];
  const sorted = [...scores].sort((a, b) => a.t - b.t);
  const t0 = sorted[0].t, t1 = sorted[sorted.length - 1].t, span = (t1 - t0) / n || 1;
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const win = sorted.filter(s => s.t >= t0 + k * span && (k === n - 1 ? s.t <= t1 : s.t < t0 + (k + 1) * span));
    if (win.length) out.push(win.reduce((a, b) => (b.score > a.score ? b : a)).t);
  }
  return [...new Set(out)];
}
