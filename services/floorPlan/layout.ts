/**
 * Auto-layout: event brief + room → a to-scale, rule-following floor plan.
 *
 * The room is read in an "entry frame": origin at the main entrance, +v pointing into the room (toward the focal
 * wall), +u along the entrance wall. Pros lay out from the focal point back toward the door:
 *   1. Focal zone on the far wall: stage / band / head or sweetheart table / ceremony arch / screens.
 *   2. Dance floor in front of the focal zone, DJ beside it facing the floor.
 *   3. Perimeter service: bars near (not in) the entrance and away from the dance floor, buffet lines on a side
 *      wall with a queue zone, cake/gift/registration/photo booth/lounge in corners.
 *   4. A 5 ft main aisle from the door to the focal zone and 4 ft door keep-outs.
 *   5. Seating fills what's left, closest to the focal point first (table 1 = best seat), on a staggered or square
 *      grid — whichever fits more — at the pitch pros use (60" rounds on ~11 ft centres).
 * Items the planner placed or locked by hand (origin USER/AGENT, or locked) are kept and laid around.
 */
import { fixture, type Fixture } from './fixtures';
import { CLEAR, RATIOS, danceFloorSize, stageSize, EVENT_GUIDES } from './knowledge';
import { footprint, insideRoom, openingFrame, outline, pointInPolygon, separation, distToWalls, type Footprint } from './geometry';
import type { EventBrief, FloorPlan, PlacedItem, Pt, Room } from './model';
import { uid } from './model';

/** Chair zone around a seated table (chair depth + push-back). */
export const CHAIR_ZONE = 2;
/**
 * Minimum gap between two items' use zones. With guests seated their chairs sit ~1.5 ft off the table edge, so
 * 2 ft between 2 ft chair zones leaves 36" between occupied chair backs — the ADA accessible route width — and
 * puts 60" rounds on the ~11 ft centres pros use.
 */
export const MIN_GAP = 2;

/** The ring each item claims around its footprint for its own use (chairs, queue, steps). */
export function keepPad(it: PlacedItem): number {
  const f = fixture(it.fixtureId);
  switch (f.category) {
    case 'TABLE': return f.id.startsWith('highboy') ? 1.5 : CHAIR_ZONE;
    case 'BAR': return 2.5;
    case 'SERVICE': return f.id === 'buffet_line' || f.id === 'station' ? 2.5 : 1.5;
    case 'STAGE': return 1;
    case 'DANCE': return 0.5;
    case 'CHAIR': return 0;
    case 'DECOR': return 0.25;
    case 'CEREMONY': return f.id === 'aisle_runner' ? 0 : 1;
    default: return 1;
  }
}

export interface EntryFrame { c: Pt; f: Pt; s: Pt; angle: number; uMin: number; uMax: number; vMax: number }

export function entryFrame(room: Room): EntryFrame {
  const entry = room.openings.find(o => o.mainEntry) || room.openings.find(o => o.kind === 'DOUBLE_DOOR' || o.kind === 'DOOR') || room.openings[0];
  let c: Pt, f: Pt;
  if (entry) { const fr = openingFrame(room, entry); c = fr.c; f = fr.inward; }
  else {
    // No doors: treat the longest wall's midpoint as the entrance.
    let best = 0, bi = 0;
    room.polygon.forEach((p, i) => { const q = room.polygon[(i + 1) % room.polygon.length]; const l = Math.hypot(q.x - p.x, q.y - p.y); if (l > best) { best = l; bi = i; } });
    const fr = openingFrame(room, { id: 'virtual', kind: 'OPENING', wall: bi, offset: best / 2, width: 6 }); c = fr.c; f = fr.inward;
  }
  const s = { x: -f.y, y: f.x };
  let uMin = Infinity, uMax = -Infinity, vMax = -Infinity;
  for (const p of room.polygon) {
    const dx = p.x - c.x, dy = p.y - c.y;
    const u = dx * s.x + dy * s.y, v = dx * f.x + dy * f.y;
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMax = Math.max(vMax, v);
  }
  return { c, f, s, angle: (Math.atan2(s.y, s.x) * 180) / Math.PI, uMin, uMax, vMax };
}

export const toWorld = (F: EntryFrame, u: number, v: number): Pt => ({ x: F.c.x + F.s.x * u + F.f.x * v, y: F.c.y + F.s.y * u + F.f.y * v });

/** Door keep-out zones + fixed features as obstacles. */
export function roomObstacles(room: Room): Footprint[] {
  const obs: Footprint[] = [];
  for (const o of room.openings) {
    if (o.kind === 'WINDOW') continue;
    const fr = openingFrame(room, o);
    obs.push({ shape: 'OBB', c: { x: fr.c.x + fr.inward.x * (CLEAR.DOOR_ZONE / 2), y: fr.c.y + fr.inward.y * (CLEAR.DOOR_ZONE / 2) }, r: 0, hw: o.width / 2 + 1, hd: CLEAR.DOOR_ZONE / 2, rot: (Math.atan2(fr.along.y, fr.along.x) * 180) / Math.PI });
  }
  for (const ft of room.features) obs.push({ shape: 'OBB', c: { x: ft.x, y: ft.y }, r: Math.hypot(ft.w, ft.d) / 2, hw: ft.w / 2 + 0.5, hd: ft.d / 2 + 0.5, rot: 0 });
  return obs;
}

interface Ctx { room: Room; F: EntryFrame; placed: PlacedItem[]; obstacles: Footprint[]; brief: EventBrief; notes: string[] }

function fits(ctx: Ctx, it: PlacedItem, wallMargin = 0.5): boolean {
  const pad = keepPad(it);
  const fp = footprint(it, pad);
  if (!insideRoom(footprint(it, 0), ctx.room, 0.25)) return false;
  // Use zone may touch a wall only for wall-hugging items (bars/buffets keep their queue on the open side).
  const fpWall = footprint(it, Math.min(pad, wallMargin));
  if (!outline(fpWall).every(p => pointInPolygon(p, ctx.room.polygon))) return false;
  // Chairs and queues must stay out of aisles and door zones too, not just the furniture itself.
  for (const o of ctx.obstacles) if (separation(footprint(it, Math.max(0.25, pad)), o) < 0) return false;
  for (const other of ctx.placed) {
    const fo = fixture(other.fixtureId);
    if (fo.category === 'CHAIR' && fixture(it.fixtureId).category === 'CHAIR') continue;
    const gap = fo.category === 'DANCE' || fixture(it.fixtureId).category === 'DANCE' ? 1 : MIN_GAP;
    if (separation(fp, footprint(other, keepPad(other))) < gap - 1e-6) return false;
  }
  return true;
}

function mk(ctx: Ctx, fixtureId: string, u: number, v: number, localRot = 0, extra: Partial<PlacedItem> = {}): PlacedItem {
  const p = toWorld(ctx.F, u, v);
  return { id: uid('it'), fixtureId, roomId: ctx.room.id, x: p.x, y: p.y, rot: ((ctx.F.angle + localRot) % 360 + 360) % 360, origin: 'AUTO', ...extra };
}

/** Try a list of (u, v) candidates; place the first that fits. */
function placeFirst(ctx: Ctx, fixtureId: string, cands: [number, number][], localRot = 0, extra: Partial<PlacedItem> = {}): PlacedItem | null {
  for (const [u, v] of cands) {
    const it = mk(ctx, fixtureId, u, v, localRot, extra);
    if (fits(ctx, it)) { ctx.placed.push(it); return it; }
  }
  ctx.notes.push(`Couldn't fit ${extra.label || fixture(fixtureId).name} with its clearances — place it by hand or free up space.`);
  return null;
}

/** Candidate spiral around (u0, v0). */
function around(u0: number, v0: number, step = 1, max = 30): [number, number][] {
  const out: [number, number][] = [[u0, v0]];
  for (let r = step; r <= max; r += step) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; out.push([u0 + Math.cos(a) * r, v0 + Math.sin(a) * r]); }
  return out;
}

export function tablesNeeded(guests: number, seatsPerTable: number) { return Math.ceil(guests / Math.max(1, seatsPerTable)); }

export interface LayoutResult { plan: FloorPlan; seated: number; capacityShortfall: number; notes: string[] }

export function autoLayout(plan: FloorPlan, roomId = plan.primaryRoomId): LayoutResult {
  const room = plan.rooms.find(r => r.id === roomId) || plan.rooms[0];
  if (!room) throw new Error('Add a room first.');
  const brief = plan.brief;
  const keep = plan.items.filter(i => i.roomId === room.id && (i.locked || i.origin === 'USER' || i.origin === 'AGENT'));
  const others = plan.items.filter(i => i.roomId !== room.id);
  const F = entryFrame(room);
  const ctx: Ctx = { room, F, placed: [...keep], obstacles: roomObstacles(room), brief, notes: [] };
  const uMid = (F.uMin + F.uMax) / 2, width = F.uMax - F.uMin;
  const has = (fid: string) => ctx.placed.some(i => i.fixtureId === fid);
  const ft = brief.features;
  let focalFront = F.vMax; // v of the front edge (toward the door) of the focal zone

  // 1 ─ Focal zone
  if (ft.stage && !has('stage_deck')) {
    const st = stageSize(brief.guestCount, !!ft.band);
    const w = Math.min(st.w, width - 8);
    const it = placeFirst(ctx, 'stage_deck', [[uMid, F.vMax - 1.5 - st.d / 2], [uMid, F.vMax - 3 - st.d / 2]], 0, { w, d: st.d, label: `Stage ${w}×${st.d} ft, ${st.h * 12}" high` });
    if (it) focalFront = Math.min(focalFront, F.vMax - 1.5 - st.d - 1);
  }
  if (ft.band && !has('band_area') && !ft.stage) {
    const it = placeFirst(ctx, 'band_area', [[uMid, F.vMax - 7.5]]);
    if (it) focalFront = Math.min(focalFront, F.vMax - 15);
  }
  if (ft.ceremonyArch && !has('arch')) { placeFirst(ctx, 'arch', [[uMid, F.vMax - 3]]); focalFront = Math.min(focalFront, F.vMax - 8); }
  if (ft.headTable === 'SWEETHEART' && !has('sweetheart')) {
    const it = placeFirst(ctx, 'sweetheart', around(uMid, Math.min(focalFront, F.vMax) - 4.5, 1, 12), 0, { seats: 2, label: 'Sweetheart table', chairFixtureId: brief.chairFixtureId });
    if (it) focalFront = Math.min(focalFront, F.vMax - 8);
  } else if ((ft.headTable === 'HEAD_TABLE' || ft.headTable === 'KING') && !has('king_8') && !has('banquet_8')) {
    // Head table: a run of 8' tables facing the room, seats on one side only.
    const n = Math.max(2, Math.min(4, Math.floor((width - 16) / 8)));
    const fid = ft.headTable === 'KING' ? 'king_8' : 'banquet_8';
    const d = fixture(fid).d;
    for (let k = 0; k < n; k++) placeFirst(ctx, fid, [[uMid + (k - (n - 1) / 2) * 8, Math.min(focalFront, F.vMax) - 2.5 - d / 2]], 0, { seats: 4, label: k === 0 ? 'Head table' : undefined, chairFixtureId: brief.chairFixtureId });
    focalFront = Math.min(focalFront, F.vMax - 8);
  }
  for (let sIdx = 0; sIdx < (ft.screens || 0); sIdx++) {
    const side = sIdx % 2 === 0 ? -1 : 1;
    placeFirst(ctx, 'screen', around(uMid + side * Math.min(width / 3, 20), F.vMax - 2, 1, 10));
  }
  if (ft.podium && !has('podium')) placeFirst(ctx, 'podium', around(uMid + Math.min(10, width / 4), focalFront - 2, 1, 8));

  // 2 ─ Dance floor and DJ
  const seated = ['BANQUET', 'BANQUET_LONG', 'CABARET', 'RECEPTION'].includes(brief.style);
  if (ft.danceFloor && !has('dance_floor')) {
    const df = danceFloorSize(brief.guestCount, brief.type);
    const side = Math.min(df.side, Math.floor((width - 10) / 3) * 3);
    const v = focalFront - 1 - side / 2;
    const it = placeFirst(ctx, 'dance_floor', [[uMid, v], [uMid, v - 2], [uMid, v - 4]], 0, { w: side, d: side, label: `Dance floor ${side}×${side} ft (${side * side} sq ft)` });
    if (it) { focalFront = v - side / 2 - 1; if (side < df.side) ctx.notes.push(`Dance floor trimmed to ${side}×${side} ft to fit the room (rule of thumb wanted ${df.side}×${df.side}).`); }
    else ctx.notes.push('No room for a dance floor in front of the focal wall.');
  }
  if ((ft.dj || (ft.danceFloor && !ft.band)) && !has('dj_booth')) {
    const df = ctx.placed.find(i => i.fixtureId === 'dance_floor');
    const target: [number, number] = df ? [uMid + (df.w ?? 18) / 2 + 5, focalFront + 1 + (df.d ?? 18) / 2] : [uMid + width / 4, F.vMax - 3];
    placeFirst(ctx, 'dj_booth', around(target[0], target[1], 1, 14), 270);
  }

  // 3 ─ Perimeter service
  const bars = ft.bars ?? (brief.service === 'NONE' && brief.style !== 'COCKTAIL' ? 0 : Math.max(1, Math.round(brief.guestCount / RATIOS.guestsPerBar)));
  const existingBars = ctx.placed.filter(i => fixture(i.fixtureId).category === 'BAR').length;
  for (let b = existingBars; b < bars; b++) {
    const side = b % 2 === 0 ? 1 : -1;
    const u = side > 0 ? F.uMax - 2.5 : F.uMin + 2.5;
    const vs = [0.3, 0.45, 0.6, 0.2, 0.75].map(t => t * F.vMax);
    placeFirst(ctx, 'bar_8', vs.flatMap(v => [[u, v], [u - side * 1, v]] as [number, number][]), side > 0 ? 90 : 270, { label: `Bar ${b + 1}` });
  }
  const buffets = ft.buffetLines ?? (brief.service === 'BUFFET' ? Math.ceil(brief.guestCount / RATIOS.guestsPerBuffetLine) : brief.service === 'STATIONS' ? 0 : 0);
  for (let b = 0; b < buffets; b++) {
    const side = b % 2 === 0 ? -1 : 1;
    // Double-sided: guests queue on both sides, so it stands off the wall by its queue zone.
    const u = side < 0 ? F.uMin + 7 : F.uMax - 7;
    placeFirst(ctx, 'buffet_line', [0.55, 0.45, 0.65, 0.35, 0.75].map(t => [u, t * F.vMax] as [number, number]), 90, { label: `Buffet ${b + 1} (double-sided)` });
  }
  if (brief.service === 'STATIONS') {
    const n = Math.ceil(brief.guestCount / RATIOS.guestsPerStation);
    for (let k = 0; k < n; k++) {
      const side = k % 2 === 0 ? -1 : 1;
      const u = side < 0 ? F.uMin + 2.5 : F.uMax - 2.5;
      placeFirst(ctx, 'station', [0.35, 0.5, 0.65, 0.8, 0.2].map(t => [u, t * F.vMax] as [number, number]), 90, { label: `Station ${k + 1}` });
    }
  }
  if (ft.cakeTable && !has('cake_table')) {
    const df = ctx.placed.find(i => i.fixtureId === 'dance_floor');
    const t: [number, number] = df ? [uMid - (df.w ?? 18) / 2 - 5, focalFront + 2] : [F.uMin + 5, F.vMax - 6];
    placeFirst(ctx, 'cake_table', around(t[0], t[1], 1, 16));
  }
  if (ft.registration && !has('registration')) placeFirst(ctx, 'registration', around(uMid - 10, 6, 1, 14), 0, { label: 'Registration / escort cards' });
  if (ft.giftTable && !has('gift_table')) placeFirst(ctx, 'gift_table', [[F.uMin + 2, 6], [F.uMin + 2, 9], ...around(uMid + 10, 6, 1, 12)], 90, { label: 'Gifts & cards' });
  if (ft.photoBooth && !has('photo_booth')) placeFirst(ctx, 'photo_booth', [[F.uMax - 6, 7], [F.uMin + 6, 7], [F.uMax - 6, F.vMax - 6], [F.uMin + 6, F.vMax - 6]]);
  if (ft.lounge && !has('sofa')) {
    const corner: [number, number] = [F.uMin + 6, F.vMax * 0.25];
    const sofa = placeFirst(ctx, 'sofa', around(corner[0], corner[1], 1, 12), 90, { label: 'Lounge' });
    if (sofa) {
      placeFirst(ctx, 'coffee_table', around(corner[0] + 3.5, corner[1], 1, 6), 90);
      placeFirst(ctx, 'armchair', around(corner[0] + 3.5, corner[1] - 4.5, 1, 6));
      placeFirst(ctx, 'armchair', around(corner[0] + 3.5, corner[1] + 4.5, 1, 6));
    }
  }

  // 4 ─ Main aisle: keep a corridor clear from the entrance to the focal zone for seated styles.
  if (seated || brief.style === 'CEREMONY' || brief.style === 'THEATER') {
    const aisleW = brief.style === 'CEREMONY' ? CLEAR.CEREMONY_AISLE : CLEAR.MAIN_AISLE;
    const len = Math.max(4, focalFront);
    const c = toWorld(F, 0, len / 2);
    ctx.obstacles.push({ shape: 'OBB', c, r: 0, hw: aisleW / 2, hd: len / 2, rot: F.angle });
  }

  // 5 ─ Seating
  let seatedCount = keep.reduce((n, i) => n + (i.seats ?? (fixture(i.fixtureId).category === 'TABLE' ? fixture(i.fixtureId).seats ?? 0 : 0)), 0)
    + ctx.placed.filter(i => i.origin === 'AUTO' && fixture(i.fixtureId).category === 'TABLE').reduce((n, i) => n + (i.seats ?? 0), 0);
  const need = Math.max(0, brief.guestCount - seatedCount);
  const before = ctx.placed.length;
  switch (brief.style) {
    case 'BANQUET': case 'RECEPTION': case 'CABARET': seatedCount += seatRounds(ctx, need, focalFront); break;
    case 'BANQUET_LONG': seatedCount += seatLong(ctx, need, focalFront); break;
    case 'THEATER': case 'CEREMONY': seatedCount += seatRows(ctx, need, focalFront); break;
    case 'CLASSROOM': seatedCount += seatClassroom(ctx, need, focalFront); break;
    case 'COCKTAIL': seatedCount += seatCocktail(ctx, focalFront); break;
    case 'BOARDROOM': case 'CONFERENCE_U': case 'HOLLOW_SQUARE': seatedCount += seatConference(ctx, need, focalFront); break;
  }
  numberTables(ctx.placed.slice(before), F);

  // Uplights along the walls (decor layer) for receptions and galas.
  if (['WEDDING', 'GALA', 'QUINCEANERA', 'MITZVAH', 'FUNDRAISER', 'HOLIDAY_PARTY'].includes(brief.type) && !has('uplight')) placeUplights(ctx);

  const shortfall = brief.style === 'COCKTAIL' ? 0 : Math.max(0, brief.guestCount - seatedCount);
  if (shortfall > 0) ctx.notes.push(`Room seats ${seatedCount} of ${brief.guestCount} in this style. Try ${brief.style === 'BANQUET' || brief.style === 'RECEPTION' ? 'king/farm tables (BANQUET_LONG), 10 at a 60" round, ' : ''}a smaller dance floor, or a larger room.`);
  const guide = EVENT_GUIDES[brief.type];
  if (guide) ctx.notes.push(...guide.layoutTips.slice(0, 2));
  return { plan: { ...plan, items: [...others, ...ctx.placed], updatedAt: Date.now() }, seated: seatedCount, capacityShortfall: shortfall, notes: ctx.notes };
}

// ── Seating strategies ────────────────────────────────────────────────────────────────────────────────────────

function gridCandidates(F: EntryFrame, pitchU: number, pitchV: number, stagger: boolean, vStart: number, vEnd: number, anchor = 0): [number, number][] {
  const out: [number, number][] = [];
  let row = 0;
  for (let v = vEnd; v >= vStart; v -= pitchV, row++) {
    const off = anchor + (stagger && row % 2 ? pitchU / 2 : 0);
    for (let u = (F.uMin + F.uMax) / 2 + off; u <= F.uMax; u += pitchU) out.push([u, v]);
    for (let u = (F.uMin + F.uMax) / 2 + off - pitchU; u >= F.uMin; u -= pitchU) out.push([u, v]);
  }
  return out;
}

function fillPattern(ctx: Ctx, fid: string, n: number, cands: [number, number][], seats: number, localRot = 0): PlacedItem[] {
  const got: PlacedItem[] = [];
  // Closest to the focal zone first (high v), then nearest the centre line.
  const mid = (ctx.F.uMin + ctx.F.uMax) / 2;
  const sorted = [...cands].sort((a, b) => (b[1] - a[1]) || Math.abs(a[0] - mid) - Math.abs(b[0] - mid));
  for (const [u, v] of sorted) {
    if (got.length >= n) break;
    const it = mk(ctx, fid, u, v, localRot, { seats, chairFixtureId: ctx.brief.chairFixtureId });
    if (fits(ctx, it)) { ctx.placed.push(it); got.push(it); }
  }
  return got;
}

/** Every 1 ft point in the room (greedy packing over it hugs obstacles at exactly the pro pitch). */
function fineLattice(F: EntryFrame, vStart: number, vEnd: number, step = 1): [number, number][] {
  const out: [number, number][] = [];
  for (let v = vEnd; v >= vStart; v -= step) for (let u = F.uMin; u <= F.uMax; u += step) out.push([u, v]);
  return out;
}

/** Run each pattern on a scratch copy (stagger grid, square grid, fine lattice); keep whichever seats more. */
type Pattern = 'SQUARE' | 'SQUARE_OFF' | 'STAGGER' | 'STAGGER_OFF' | 'FINE';
/** Orderly patterns first (crews set tidy rows faster); the fine lattice only when the room is tight. */
function bestOf(ctx: Ctx, want: number, run: (c: Ctx, mode: Pattern) => PlacedItem[]): PlacedItem[] {
  const base = ctx.placed.slice();
  let win: PlacedItem[] = [];
  for (const mode of ['SQUARE', 'SQUARE_OFF', 'STAGGER', 'STAGGER_OFF', 'FINE'] as const) {
    const got = run({ ...ctx, placed: base.slice() }, mode);
    if (got.length > win.length) win = got;
    if (win.length >= want) break;
  }
  ctx.placed.push(...win);
  return win;
}

function patternCands(F: EntryFrame, mode: Pattern, pitch: number, vStart: number, vEnd: number) {
  if (mode === 'FINE') return fineLattice(F, vStart, vEnd);
  const stagger = mode.startsWith('STAGGER'), off = mode.endsWith('_OFF') ? pitch / 2 : 0;
  return gridCandidates(F, pitch, stagger ? pitch * 0.87 : pitch, stagger, vStart, vEnd, off);
}

function seatRounds(ctx: Ctx, need: number, focalFront: number): number {
  if (need <= 0) return 0;
  const fid = ctx.brief.tableFixtureId && fixture(ctx.brief.tableFixtureId).shape === 'ROUND' ? ctx.brief.tableFixtureId : 'round_60';
  const f = fixture(fid);
  const pitch = f.w + 2 * CHAIR_ZONE + MIN_GAP;
  // Cabaret: seat only ~2/3 so nobody's back is to the stage.
  const seats = ctx.brief.style === 'CABARET' ? Math.max(2, Math.round((f.seats ?? 8) * 0.66)) : f.seats ?? 8;
  const n = tablesNeeded(need, seats);
  // Tables may sit beside the dance floor / focal zone too: those are already placed and act as obstacles.
  const vEnd = ctx.F.vMax - f.w / 2 - CHAIR_ZONE - 0.5;
  void focalFront;
  let got = bestOf(ctx, n, (c, mode) => fillPattern(c, fid, n, patternCands(c.F, mode, pitch, 3, vEnd), seats));
  let seated = got.length * seats;
  // Not enough? Push to the table's max seats before giving up (what pros do when the room is tight).
  if (seated < need && f.maxSeats && f.maxSeats > seats && ctx.brief.style !== 'CABARET') {
    for (const t of got) t.seats = f.maxSeats;
    seated = got.length * f.maxSeats;
    const more = tablesNeeded(Math.max(0, need - seated), f.maxSeats);
    if (more > 0) { const extra = fillPattern(ctx, fid, more, gridCandidates(ctx.F, pitch * 0.92, pitch * 0.8, true, 3, vEnd), f.maxSeats); got = [...got, ...extra]; seated += extra.length * f.maxSeats; }
    ctx.notes.push(`Tight room: tables set at ${f.maxSeats} instead of ${seats}.`);
  }
  // Trim the last table to the real head count.
  if (seated > need && got.length) { const last = got[got.length - 1]; last.seats = Math.max(1, (last.seats ?? seats) - (seated - need)); seated = need; }
  return seated;
}

function seatLong(ctx: Ctx, need: number, focalFront: number): number {
  if (need <= 0) return 0;
  const fid = ctx.brief.tableFixtureId && ['king_8', 'farm_8', 'banquet_8'].includes(ctx.brief.tableFixtureId) ? ctx.brief.tableFixtureId : 'king_8';
  const f = fixture(fid);
  // Rows run toward the focal wall (local rot 90 → length along v), tables abut end to end.
  const pitchU = f.d + 2 * CHAIR_ZONE + 2; // 5-6 ft between table edges
  const seatsPer = f.id === 'banquet_8' ? 8 : 8;
  let seated = 0; const got: PlacedItem[] = [];
  const mid = (ctx.F.uMin + ctx.F.uMax) / 2;
  // Row centrelines either side of the main aisle: mid ± (aisle/2 + pitch/2), then outward.
  const us: number[] = [];
  for (let k = 0; CLEAR.MAIN_AISLE / 2 + pitchU / 2 + k * pitchU <= (ctx.F.uMax - ctx.F.uMin) / 2; k++) {
    const off = CLEAR.MAIN_AISLE / 2 + f.d / 2 + CHAIR_ZONE + k * pitchU;
    us.push(mid - off, mid + off);
  }
  for (const u of us) {
    for (let v = focalFront - f.w / 2 - CHAIR_ZONE - 1; v > 3 + f.w / 2 && seated < need; v -= f.w) {
      const it = mk(ctx, fid, u, v, 90, { seats: seatsPer, chairFixtureId: ctx.brief.chairFixtureId });
      // Abutting tables in a run: test against everything except same-run neighbours.
      const prev = ctx.placed;
      ctx.placed = prev.filter(p => !(p.fixtureId === fid && Math.abs(((p.x - it.x) * ctx.F.s.x + (p.y - it.y) * ctx.F.s.y)) < 0.1));
      const ok = fits(ctx, it);
      ctx.placed = prev;
      if (ok) { ctx.placed.push(it); got.push(it); seated += seatsPer; }
    }
  }
  if (seated > need && got.length) { const last = got[got.length - 1]; last.seats = Math.max(1, seatsPer - (seated - need)); seated = need; }
  return seated;
}

function seatRows(ctx: Ctx, need: number, focalFront: number): number {
  if (need <= 0) return 0;
  const chair = ctx.brief.chairFixtureId && fixture(ctx.brief.chairFixtureId).category === 'CHAIR' ? ctx.brief.chairFixtureId : 'chair_folding';
  const seatPitch = 1.75; // 21" centres
  const aisle = ctx.brief.style === 'CEREMONY' ? CLEAR.CEREMONY_AISLE : CLEAR.MAIN_AISLE;
  let seated = 0, row = 0;
  for (let v = focalFront - 3; v > 4 && seated < need; v -= CLEAR.ROW_SPACING, row++) {
    // 14 seats max between aisles (7 per side of a block from one aisle); side aisles 4 ft.
    for (const side of [1, -1]) {
      let inBlock = 0;
      for (let u = aisle / 2 + seatPitch / 2; seated < need; u += seatPitch) {
        if (inBlock === 14) { u += CLEAR.SERVICE_AISLE; inBlock = 0; }
        const it = mk(ctx, chair, side * u, v, 0);
        if (!insideRoom(footprint(it, 0), ctx.room, CLEAR.SERVICE_AISLE)) break;
        if (fits(ctx, it, 0)) { ctx.placed.push(it); seated++; inBlock++; }
      }
    }
  }
  if (ctx.brief.style === 'CEREMONY' && !ctx.placed.some(i => i.fixtureId === 'aisle_runner')) {
    const len = Math.max(10, focalFront - 4);
    const it = mk(ctx, 'aisle_runner', 0, 2 + len / 2, 0, { d: len, label: 'Aisle runner' });
    ctx.placed.push(it);
  }
  return seated;
}

function seatClassroom(ctx: Ctx, need: number, focalFront: number): number {
  if (need <= 0) return 0;
  const f = fixture('classroom_8');
  let seated = 0;
  for (let v = focalFront - 6; v > 4 && seated < need; v -= f.d + 3.5) {
    for (const side of [1, -1]) {
      for (let u = CLEAR.MAIN_AISLE / 2 + f.w / 2; seated < need; u += f.w + 0.01) {
        const it = mk(ctx, 'classroom_8', side * u, v, 0, { seats: 4, chairFixtureId: ctx.brief.chairFixtureId || 'chair_padded' });
        if (!insideRoom(footprint(it, 1), ctx.room, CLEAR.SERVICE_AISLE - 1)) break;
        const prev = ctx.placed;
        ctx.placed = prev.filter(p => !(p.fixtureId === 'classroom_8' && Math.abs(((p.x - it.x) * ctx.F.f.x + (p.y - it.y) * ctx.F.f.y)) < 0.1));
        const ok = fits(ctx, it, 0);
        ctx.placed = prev;
        if (ok) { ctx.placed.push(it); seated += 4; }
      }
    }
  }
  return Math.min(seated, need);
}

function seatCocktail(ctx: Ctx, focalFront: number): number {
  const g = ctx.brief.guestCount;
  const highboys = Math.ceil(g / RATIOS.guestsPerHighboy);
  const lowSeats = Math.ceil(g * RATIOS.cocktailSeatedShare);
  const lowboys = Math.ceil(lowSeats / 4);
  bestOf(ctx, highboys, (c, mode) => fillPattern(c, 'highboy_30', highboys, patternCands(c.F, mode, 9, 6, c.F.vMax - 3), 0));
  const lows = fillPattern(ctx, 'lowboy_30', lowboys, gridCandidates(ctx.F, 7, 7, true, 4, focalFront - 2).reverse(), 4);
  return lows.length * 4;
}

function seatConference(ctx: Ctx, need: number, focalFront: number): number {
  const f = fixture('banquet_8');
  const style = ctx.brief.style;
  // Seats per 8' table: one side only for U / hollow square (inside open), both sides for boardroom.
  const per = style === 'BOARDROOM' ? 8 : 4;
  const tables = Math.max(2, Math.ceil(need / per));
  const mid = (ctx.F.uMin + ctx.F.uMax) / 2;
  let seated = 0;
  const place = (u: number, v: number, rot: number) => {
    const it = mk(ctx, 'banquet_8', u, v, rot, { seats: per, chairFixtureId: ctx.brief.chairFixtureId || 'chair_padded' });
    ctx.placed.push(it); seated += per;
  };
  if (style === 'BOARDROOM') {
    const len = Math.ceil(tables / 2);
    for (let k = 0; k < len; k++) for (const side of [-1, 1]) place(mid + (k - (len - 1) / 2) * f.w, focalFront / 2 + side * f.d / 2, 0);
  } else {
    // Base along u (closest to the door) + two legs toward the focal wall. Hollow square closes the top.
    const sides = style === 'HOLLOW_SQUARE' ? 4 : 3;
    const perSide = Math.max(1, Math.ceil(tables / sides));
    const span = perSide * f.w;
    const top = focalFront - 4, bottom = top - span;
    for (let k = 0; k < perSide; k++) {
      place(mid - span / 2 + f.w / 2 + k * f.w, bottom, 0);
      place(mid - span / 2 - f.d / 2, bottom + f.d / 2 + f.w / 2 + k * f.w, 90);
      place(mid + span / 2 + f.d / 2, bottom + f.d / 2 + f.w / 2 + k * f.w, 90);
      if (sides === 4) place(mid - span / 2 + f.w / 2 + k * f.w, top + f.d, 0);
    }
  }
  return Math.min(seated, need);
}

/** Table numbers: 1 closest to the focal point, increasing outward (what escort cards and the caterer expect). */
export function numberTables(items: PlacedItem[], F: EntryFrame) {
  const tables = items.filter(i => { const f = fixture(i.fixtureId); return f.category === 'TABLE' && (i.seats ?? 0) > 2 && !i.label; });
  const v = (i: PlacedItem) => (i.x - F.c.x) * F.f.x + (i.y - F.c.y) * F.f.y;
  const u = (i: PlacedItem) => (i.x - F.c.x) * F.s.x + (i.y - F.c.y) * F.s.y;
  tables.sort((a, b) => (v(b) - v(a)) || (u(a) - u(b)));
  tables.forEach((t, k) => { t.tableNumber = k + 1; });
}

function placeUplights(ctx: Ctx) {
  const poly = ctx.room.polygon;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.floor(len / 8));
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    let nx = -uy, ny = ux;
    const mid = { x: (a.x + b.x) / 2 + nx * 0.8, y: (a.y + b.y) / 2 + ny * 0.8 };
    if (!pointInPolygon(mid, poly)) { nx = -nx; ny = -ny; }
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) * (len / n);
      const p = { x: a.x + ux * t + nx * 0.8, y: a.y + uy * t + ny * 0.8 };
      const it: PlacedItem = { id: uid('it'), fixtureId: 'uplight', roomId: ctx.room.id, x: p.x, y: p.y, rot: 0, origin: 'AUTO' };
      // Skip lights in front of doors.
      if (ctx.obstacles.some(o => separation(footprint(it, 0), o) < 0)) continue;
      if (distToWalls(p, poly) < 0.3) continue;
      ctx.placed.push(it);
    }
  }
}

/** Seats at a table (what the plan says, else the fixture default). */
export function seatsAt(it: PlacedItem): number {
  const f: Fixture = fixture(it.fixtureId);
  if (f.category === 'CHAIR') return 1;
  if (f.category !== 'TABLE') return 0;
  return it.seats ?? f.seats ?? 0;
}

/**
 * Nearest spot to `target` where `item` fits with its clearances (spiral search, 0.5 ft steps out to 40 ft).
 * Used by drag-drop snapping and by agent moves, so "move the cake table to the back left" never lands on the
 * photo booth. Returns null when nothing fits.
 */
export function nearestFree(plan: FloorPlan, item: PlacedItem, target: Pt, roomId = item.roomId || plan.primaryRoomId): Pt | null {
  const room = plan.rooms.find(r => r.id === roomId) || plan.rooms[0];
  const ctx: Ctx = { room, F: entryFrame(room), placed: plan.items.filter(i => i.id !== item.id && i.roomId === room.id), obstacles: roomObstacles(room), brief: plan.brief, notes: [] };
  const test = (x: number, y: number) => fits(ctx, { ...item, x, y });
  if (test(target.x, target.y)) return target;
  for (let r = 0.5; r <= 40; r += 0.5) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.75));
    for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI; const x = target.x + Math.cos(a) * r, y = target.y + Math.sin(a) * r; if (test(x, y)) return { x, y }; }
  }
  return null;
}
