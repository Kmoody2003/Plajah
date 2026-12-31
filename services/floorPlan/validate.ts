/**
 * Plan checker: life safety, accessibility, service flow and pro rules of thumb, live on every edit.
 *
 * Life-safety checks use the model-code defaults in knowledge.ts (NFPA 101 / IBC occupant loads, exit counts,
 * 0.2"/occupant egress width, ~1/3-diagonal exit separation for sprinklered buildings, 250 ft travel distance).
 * They flag problems; they do not certify compliance — the venue's posted occupancy and the local fire marshal
 * decide. The accessible-route check is a real path search: a 36" wide route (ADA 403.5.1) from the main entrance
 * to every table, around chairs, staging and furniture, on a 6" grid.
 */
import { fixture } from './fixtures';
import { CLEAR, EGRESS_IN_PER_OCCUPANT, RATIOS, danceFloorSize, occupantLoadFactor, requiredExits } from './knowledge';
import { bbox, dist, footprint, insideRoom, openingFrame, pointInPolygon, polygonArea, separation } from './geometry';
import { CHAIR_ZONE, MIN_GAP, keepPad, roomObstacles, seatsAt } from './layout';
import type { FloorPlan, PlacedItem, Pt, Room } from './model';

export type Severity = 'ERROR' | 'WARN' | 'INFO' | 'PASS';
export interface Issue {
  id: string;
  severity: Severity;
  category: 'LIFE_SAFETY' | 'ACCESSIBILITY' | 'FLOW' | 'CAPACITY' | 'SERVICE' | 'DESIGN';
  title: string;
  detail: string;
  itemIds?: string[];
  /** Where to look on the plan (ft). */
  at?: Pt;
  basis?: string;
}

export interface CheckReport {
  issues: Issue[];
  score: number;
  stats: {
    roomSqFt: number; occupantLoad: number; guests: number; seats: number; tables: number;
    exitsRequired: number; exitsAvailable: number; egressWidthIn: number; egressWidthNeededIn: number;
    accessibleTables: number; maxTravelFt: number; sqFtPerGuest: number;
  };
}

const isExit = (k: string) => k === 'EXIT' || k === 'DOOR' || k === 'DOUBLE_DOOR' || k === 'OPENING';

// ── Grid path search ───────────────────────────────────────────────────────────────────────────────────────────

interface Grid { x0: number; y0: number; res: number; nx: number; ny: number; clear: Float32Array }

/** Clearance field: for each free cell, the distance (ft) to the nearest wall or occupied cell. */
function clearanceGrid(room: Room, items: PlacedItem[], res = 0.5): Grid {
  const b = bbox(room.polygon);
  const nx = Math.ceil(b.w / res) + 1, ny = Math.ceil(b.h / res) + 1;
  const blocked = new Uint8Array(nx * ny);
  const fps = items.map(it => {
    const f = fixture(it.fixtureId);
    // Seated tables: chairs occupy ~1.5 ft past the edge once people sit. Floors (dance/aisle runner) are walkable.
    const pad = f.category === 'TABLE' && seatsAt(it) > 0 ? CHAIR_ZONE - 0.5 : 0;
    return f.category === 'DANCE' || f.id === 'aisle_runner' || f.id === 'uplight' ? null : footprint(it, pad);
  }).filter(Boolean) as ReturnType<typeof footprint>[];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = { x: b.minX + i * res, y: b.minY + j * res };
    let blk = !pointInPolygon(p, room.polygon);
    if (!blk) for (const fp of fps) {
      if (Math.abs(fp.c.x - p.x) > fp.r + 1 || Math.abs(fp.c.y - p.y) > fp.r + 1) continue;
      if (separation({ shape: 'CIRCLE', c: p, r: 0, hw: 0, hd: 0, rot: 0 }, fp) < 0) { blk = true; break; }
    }
    for (const ft of room.features) if (Math.abs(p.x - ft.x) <= ft.w / 2 && Math.abs(p.y - ft.y) <= ft.d / 2) blk = true;
    blocked[j * nx + i] = blk ? 1 : 0;
  }
  // Two-pass chamfer distance transform (3-4 weights) → ft.
  const INF = 1e9, d = new Float32Array(nx * ny);
  for (let k = 0; k < d.length; k++) d[k] = blocked[k] ? 0 : INF;
  const pass = (fwd: boolean) => {
    for (let jj = 0; jj < ny; jj++) for (let ii = 0; ii < nx; ii++) {
      const j = fwd ? jj : ny - 1 - jj, i = fwd ? ii : nx - 1 - ii, k = j * nx + i;
      if (!d[k]) continue;
      const s = fwd ? -1 : 1;
      const nb: [number, number, number][] = [[i + s, j, 3], [i, j + s, 3], [i + s, j + s, 4], [i - s, j + s, 4]];
      for (const [a, c, w] of nb) if (a >= 0 && c >= 0 && a < nx && c < ny) d[k] = Math.min(d[k], d[c * nx + a] + w);
    }
  };
  pass(true); pass(false);
  for (let k = 0; k < d.length; k++) d[k] = (d[k] / 3) * res;
  return { x0: b.minX, y0: b.minY, res, nx, ny, clear: d };
}

const cellOf = (g: Grid, p: Pt) => [Math.round((p.x - g.x0) / g.res), Math.round((p.y - g.y0) / g.res)] as const;

/** BFS distance (ft) from `starts` over cells whose clearance ≥ radius. */
function reach(g: Grid, starts: Pt[], radius: number): Float32Array {
  const out = new Float32Array(g.nx * g.ny).fill(Infinity);
  const q: number[] = [];
  for (const s of starts) {
    // Start a little inside the door, at the nearest passable cell.
    const [ci, cj] = cellOf(g, s);
    let best = -1, bd = Infinity;
    for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) {
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
      const k = j * g.nx + i; if (g.clear[k] >= radius && di * di + dj * dj < bd) { bd = di * di + dj * dj; best = k; }
    }
    if (best >= 0 && out[best] === Infinity) { out[best] = 0; q.push(best); }
  }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % g.nx, j = (k - i) / g.nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
      const n = b * g.nx + a; if (out[n] !== Infinity || g.clear[n] < radius) continue;
      out[n] = out[k] + g.res; q.push(n);
    }
  }
  return out;
}

/** Best reached distance among cells within `ring` ft of an item's footprint edge. */
function reachedNear(g: Grid, field: Float32Array, it: PlacedItem, ring: number): number {
  const fp = footprint(it, 0);
  const R = fp.r + ring + g.res;
  const [ci, cj] = cellOf(g, fp.c);
  const span = Math.ceil(R / g.res);
  let best = Infinity;
  for (let dj = -span; dj <= span; dj++) for (let di = -span; di <= span; di++) {
    const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
    const v = field[j * g.nx + i]; if (v === Infinity) continue;
    const p = { x: g.x0 + i * g.res, y: g.y0 + j * g.res };
    const sep = separation({ shape: 'CIRCLE', c: p, r: 0, hw: 0, hd: 0, rot: 0 }, fp);
    if (sep <= ring) best = Math.min(best, v);
  }
  return best;
}

// ── The checker ──────────────────────────────────────────────────────────────────────────────────────────────

export function checkPlan(plan: FloorPlan, roomId = plan.primaryRoomId): CheckReport {
  const room = plan.rooms.find(r => r.id === roomId) || plan.rooms[0];
  const issues: Issue[] = [];
  const add = (i: Omit<Issue, 'id'>) => issues.push({ id: `${i.category}_${issues.length}`, ...i });
  const items = plan.items.filter(i => i.roomId === room.id);
  const b = plan.brief;
  const area = polygonArea(room.polygon);
  const tables = items.filter(i => fixture(i.fixtureId).category === 'TABLE' && seatsAt(i) > 0);
  const seats = items.reduce((n, i) => n + seatsAt(i), 0);

  // Occupant load: gross floor less fixed/large furniture footprints (net), ÷ factor for the style.
  const furnitureSqFt = items.reduce((n, i) => { const f = fixture(i.fixtureId); return f.category === 'STAGE' || f.category === 'BAR' || f.category === 'SERVICE' ? n + (i.w ?? f.w) * (i.d ?? f.d) : n; }, 0);
  const factor = occupantLoadFactor(b.style);
  const occupantLoad = Math.floor((area - furnitureSqFt) / factor);
  const people = Math.max(b.guestCount, seats);
  const staff = Math.ceil(b.guestCount / (RATIOS.guestsPerServer[b.service] || 40));
  if (room.postedOccupancy && people + staff > room.postedOccupancy) {
    add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: 'Over the posted occupancy', detail: `${people} guests + ~${staff} staff exceeds the posted ${room.postedOccupancy}.`, basis: 'Posted certificate of occupancy' });
  } else if (people > occupantLoad) {
    add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: 'Guest count exceeds occupant load', detail: `${people} people vs ~${occupantLoad} allowed at ${factor} net sq ft/person for this layout style. Confirm with the venue's posted occupancy.`, basis: 'NFPA 101 Table 7.3.1.2 / IBC 1004.5' });
  } else add({ severity: 'PASS', category: 'LIFE_SAFETY', title: 'Occupant load', detail: `${people} of ~${occupantLoad} (${factor} sq ft/person).`, basis: 'NFPA 101 / IBC' });

  // Exits.
  const exits = room.openings.filter(o => isExit(o.kind));
  const need = requiredExits(people + staff);
  if (exits.length < need) add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: 'Not enough exits', detail: `${people + staff} occupants need ${need} exits; the room shows ${exits.length}. Mark every usable exit door on the plan.`, basis: 'NFPA 101 7.4.1.2 / IBC 1006.3' });
  else add({ severity: 'PASS', category: 'LIFE_SAFETY', title: 'Exit count', detail: `${exits.length} exits for ${need} required.` });
  const widthIn = exits.reduce((n, o) => n + o.width * 12, 0);
  const widthNeed = Math.ceil((people + staff) * EGRESS_IN_PER_OCCUPANT);
  if (widthIn < widthNeed) add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: 'Egress width too narrow', detail: `Exits total ${Math.round(widthIn)}" clear; ${people + staff} occupants need ${widthNeed}".`, basis: 'IBC 1005.3.2 (0.2"/occupant)' });
  if (exits.length >= 2) {
    const bb = bbox(room.polygon), diag = Math.hypot(bb.w, bb.h);
    const cs = exits.map(o => openingFrame(room, o).c);
    let far = 0; for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) far = Math.max(far, dist(cs[i], cs[j]));
    if (far < diag / 3) add({ severity: 'WARN', category: 'LIFE_SAFETY', title: 'Exits are close together', detail: `Farthest exits are ${far.toFixed(0)} ft apart; code wants ≥ ${(diag / 3).toFixed(0)} ft (⅓ of the diagonal, sprinklered) or ½ unsprinklered.`, basis: 'IBC 1007.1.1' });
  }

  // Door zones and collisions.
  const doorZones = roomObstacles({ ...room, features: [] });
  for (const it of items) {
    const f = fixture(it.fixtureId);
    if (f.category === 'DANCE' || f.id === 'uplight' || f.id === 'aisle_runner') continue;
    const fp = footprint(it, f.category === 'CHAIR' ? 0 : Math.min(keepPad(it), 1.5));
    const hit = doorZones.find(z => separation(fp, z) < 0);
    if (hit) add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: `${it.label || f.name} blocks a door`, detail: `Keep ${CLEAR.DOOR_ZONE} ft clear in front of every door and exit.`, itemIds: [it.id], at: { x: it.x, y: it.y }, basis: 'NFPA 101 7.1.10 (means of egress kept clear)' });
    if (!insideRoom(footprint(it, 0), room, 0)) add({ severity: 'ERROR', category: 'FLOW', title: `${it.label || f.name} is outside the walls`, detail: 'Move it inside the room.', itemIds: [it.id], at: { x: it.x, y: it.y } });
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], c = items[j], fa = fixture(a.fixtureId), fc = fixture(c.fixtureId);
    if (fa.category === 'CHAIR' && fc.category === 'CHAIR') continue;
    if (fa.id === 'uplight' || fc.id === 'uplight' || fa.id === 'aisle_runner' || fc.id === 'aisle_runner') continue;
    const s0 = separation(footprint(a, 0), footprint(c, 0));
    if (s0 < -0.05) { add({ severity: 'ERROR', category: 'FLOW', title: 'Overlapping items', detail: `${a.label || fa.name} and ${c.label || fc.name} overlap.`, itemIds: [a.id, c.id], at: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 } }); continue; }
    if (fa.category === 'TABLE' && fc.category === 'TABLE' && seatsAt(a) > 0 && seatsAt(c) > 0) {
      const gap = separation(footprint(a, CHAIR_ZONE), footprint(c, CHAIR_ZONE));
      if (gap < MIN_GAP - 0.5) add({ severity: 'WARN', category: 'SERVICE', title: 'Tables too tight for service', detail: `${gap < 0 ? 'Chairs collide' : `Only ${(gap * 12).toFixed(0)}" between chair backs`} at tables ${a.tableNumber ?? ''} and ${c.tableNumber ?? ''}; servers need ~18-24".`, itemIds: [a.id, c.id], at: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 } });
    }
  }

  // Accessible route + travel distance (path search).
  const grid = clearanceGrid(room, items);
  const entry = room.openings.find(o => o.mainEntry) || exits[0];
  let accessible = 0, maxTravel = 0;
  if (entry) {
    const fe = openingFrame(room, entry);
    // 36" route = 18" clearance radius; less 0.1 ft for the 6" grid's quantisation so an exact 36" aisle passes.
    const field = reach(grid, [{ x: fe.c.x + fe.inward.x * 1.5, y: fe.c.y + fe.inward.y * 1.5 }], CLEAR.ADA_ROUTE / 2 - 0.1);
    const blockedTables: PlacedItem[] = [];
    for (const t of tables) { if (reachedNear(grid, field, t, CHAIR_ZONE + 0.5) < Infinity) accessible++; else blockedTables.push(t); }
    if (tables.length && accessible === 0) add({ severity: 'ERROR', category: 'ACCESSIBILITY', title: 'No accessible route to any table', detail: 'There is no continuous 36" path from the entrance to the seating.', basis: 'ADA 2010 §403.5.1, §902' });
    else if (blockedTables.length) add({ severity: 'WARN', category: 'ACCESSIBILITY', title: `${blockedTables.length} table(s) have no 36" route`, detail: `Tables ${blockedTables.map(t => t.tableNumber ?? '·').join(', ')} can't be reached by wheelchair. At least 5% of seating (and dispersed) must be accessible.`, itemIds: blockedTables.map(t => t.id), basis: 'ADA 2010 §226.1, §403.5.1' });
    else if (tables.length) add({ severity: 'PASS', category: 'ACCESSIBILITY', title: 'Accessible route', detail: `All ${tables.length} tables reachable on a 36" route from the entrance.` });

    // Travel distance from every seat to the nearest exit (people squeeze: 18" route).
    const exitField = reach(grid, exits.map(o => { const f = openingFrame(room, o); return { x: f.c.x + f.inward.x, y: f.c.y + f.inward.y }; }), 0.75);
    for (const t of tables) { const d = reachedNear(grid, exitField, t, CHAIR_ZONE + 0.5); if (d < Infinity) maxTravel = Math.max(maxTravel, d); }
    if (maxTravel > 250) add({ severity: 'ERROR', category: 'LIFE_SAFETY', title: 'Exit travel distance too long', detail: `Farthest seat walks ~${maxTravel.toFixed(0)} ft to an exit (limit 250 ft sprinklered / 200 ft not).`, basis: 'NFPA 101 12.2.6 / IBC 1017.2' });
  }

  // Server path for plated / family style: kitchen door → every table, 24" route.
  const svc = room.openings.find(o => o.kind === 'SERVICE_DOOR');
  if (svc && (b.service === 'PLATED' || b.service === 'FAMILY_STYLE')) {
    const fs = openingFrame(room, svc);
    const field = reach(grid, [{ x: fs.c.x + fs.inward.x * 1.5, y: fs.c.y + fs.inward.y * 1.5 }], 1);
    const cut = tables.filter(t => reachedNear(grid, field, t, CHAIR_ZONE + 0.5) === Infinity);
    if (cut.length) add({ severity: 'WARN', category: 'SERVICE', title: 'Servers can\'t reach every table', detail: `No 24" path from the service door to tables ${cut.map(t => t.tableNumber ?? '·').join(', ')}.`, itemIds: cut.map(t => t.id) });
  }

  // Capacity & ratios.
  if (b.style !== 'COCKTAIL' && seats < b.guestCount) add({ severity: 'ERROR', category: 'CAPACITY', title: 'Not enough seats', detail: `${seats} seats for ${b.guestCount} guests.` });
  else if (b.style !== 'COCKTAIL' && seats > b.guestCount * 1.1 + 8) add({ severity: 'INFO', category: 'CAPACITY', title: 'Extra seats', detail: `${seats - b.guestCount} more seats than guests — empty seats read as low turnout. Remove a table or two.` });
  const sqftPer = (area - furnitureSqFt) / Math.max(1, b.guestCount);
  const df = items.find(i => i.fixtureId === 'dance_floor');
  if (b.features.danceFloor) {
    const want = danceFloorSize(b.guestCount, b.type);
    const have = df ? (df.w ?? 18) * (df.d ?? 18) : 0;
    if (!df) add({ severity: 'WARN', category: 'DESIGN', title: 'No dance floor placed', detail: `This event wants ~${want.sqft} sq ft.` });
    else if (have < want.sqft * 0.75) add({ severity: 'WARN', category: 'DESIGN', title: 'Dance floor is small', detail: `${have} sq ft; ~${want.sqft} sq ft fits ${Math.round((RATIOS.dancingShare[b.type] ?? 0.3) * 100)}% of guests dancing at 4.5 sq ft each.`, itemIds: [df.id] });
  }
  const bars = items.filter(i => fixture(i.fixtureId).category === 'BAR').length;
  const wantBars = Math.max(1, Math.round(b.guestCount / RATIOS.guestsPerBar));
  if (b.service !== 'NONE' && bars < wantBars) add({ severity: 'WARN', category: 'SERVICE', title: 'Bar lines will be long', detail: `${bars} bar(s) for ${b.guestCount} guests; pros plan 1 per ~${RATIOS.guestsPerBar} (and ${Math.ceil(b.guestCount / RATIOS.guestsPerBartender)} bartenders).` });
  const buffets = items.filter(i => i.fixtureId === 'buffet_line').length;
  if (b.service === 'BUFFET' && buffets * RATIOS.guestsPerBuffetLine < b.guestCount) add({ severity: 'WARN', category: 'SERVICE', title: 'Buffet will bottleneck', detail: `${buffets} double-sided line(s) serve ~${buffets * RATIOS.guestsPerBuffetLine}; ${b.guestCount} guests need ${Math.ceil(b.guestCount / RATIOS.guestsPerBuffetLine)}. Or release tables in waves.` });
  if (df) for (const bar of items.filter(i => fixture(i.fixtureId).category === 'BAR')) {
    if (separation(footprint(bar, keepPad(bar)), footprint(df, 0)) < 3) add({ severity: 'WARN', category: 'FLOW', title: 'Bar queue spills onto the dance floor', detail: 'Move the bar away from the dance floor so the line doesn\'t block dancers.', itemIds: [bar.id, df.id] });
  }
  const dj = items.find(i => i.fixtureId === 'dj_booth');
  if (dj && df && separation(footprint(dj, 0), footprint(df, 0)) > 12) add({ severity: 'INFO', category: 'DESIGN', title: 'DJ is far from the dance floor', detail: 'DJs read the floor — keep the booth within ~10 ft, facing it.', itemIds: [dj.id] });
  const stage = items.find(i => fixture(i.fixtureId).category === 'STAGE');
  if (stage) {
    const near = tables.filter(t => separation(footprint(t, CHAIR_ZONE), footprint(stage, 0)) < CLEAR.STAGE_TO_FIRST_TABLE - CHAIR_ZONE);
    if (near.length) add({ severity: 'INFO', category: 'DESIGN', title: 'Tables close to the stage', detail: `Tables ${near.map(t => t.tableNumber ?? '·').join(', ')} are within ${CLEAR.STAGE_TO_FIRST_TABLE} ft — speaker splash and neck strain.`, itemIds: near.map(t => t.id) });
  }
  if (sqftPer < 8 && b.style !== 'THEATER' && b.style !== 'CEREMONY' && b.style !== 'COCKTAIL') add({ severity: 'WARN', category: 'CAPACITY', title: 'Room is crowded', detail: `${sqftPer.toFixed(1)} sq ft per guest; this style is comfortable at 10-14.` });

  const sev = { ERROR: 12, WARN: 4, INFO: 1, PASS: 0 } as const;
  const score = Math.max(0, 100 - issues.reduce((n, i) => n + sev[i.severity], 0));
  issues.sort((a, c) => ['ERROR', 'WARN', 'INFO', 'PASS'].indexOf(a.severity) - ['ERROR', 'WARN', 'INFO', 'PASS'].indexOf(c.severity));
  return {
    issues, score,
    stats: {
      roomSqFt: Math.round(area), occupantLoad, guests: b.guestCount, seats, tables: tables.length,
      exitsRequired: need, exitsAvailable: exits.length, egressWidthIn: Math.round(widthIn), egressWidthNeededIn: widthNeed,
      accessibleTables: accessible, maxTravelFt: Math.round(maxTravel), sqFtPerGuest: Math.round(sqftPer * 10) / 10,
    },
  };
}
