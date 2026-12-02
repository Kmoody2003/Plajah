/**
 * Consistency and accuracy through the whole pipeline.
 *
 * The plan (FloorPlan) is the single source of truth. Everything else — the checker, materials list, crew sheet,
 * DXF, Tela document, seating, renders — is DERIVED from it, never edited separately. Three guards keep it that way:
 *
 *   1. normalizePlan(): every plan that ENTERS the system (model ops, AI vision, DXF/CAD import, a restored review
 *      version, localStorage, a chat-shared Tela snapshot) is validated and repaired the same way: finite numbers,
 *      unique ids, known fixtures, items in real rooms, simple (non-self-intersecting) room polygons, door offsets
 *      on their walls, lengths rounded to 1/16". Problems it can't repair are reported, not hidden.
 *   2. planFingerprintOf(): a stable hash of everything that affects what gets set up. Review versions, exports and
 *      renders carry it, so "is this render / PDF / rental order from the plan the client approved?" has a yes/no
 *      answer.
 *   3. reconcile(): re-derives each artifact from the plan and checks they agree with each other (chairs ordered =
 *      seats set + spares, one cloth per dressed table + spares, crew-sheet table numbers = plan table numbers,
 *      Tela objects = plan items, every drawn chair = a seat). Runs in tests and in the Check panel.
 */
import { fixture, hasFixture } from './fixtures';
import { polygonArea, wallSegment, dist } from './geometry';
import { seatsAt } from './layout';
import { buildBom } from './materials';
import { chairPositions, planToSvg, planToTelaDoc } from './export';
import { roundFt, GEOM_EPS } from './units';
import type { FloorPlan, PlacedItem, Pt, Room } from './model';

export interface IntegrityReport { plan: FloorPlan; repairs: string[]; errors: string[] }

const fin = (n: unknown, d = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : d);

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > GEOM_EPS && d2 < -GEOM_EPS) || (d1 < -GEOM_EPS && d2 > GEOM_EPS)) && ((d3 > GEOM_EPS && d4 < -GEOM_EPS) || (d3 < -GEOM_EPS && d4 > GEOM_EPS));
}

export function selfIntersects(poly: Pt[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // adjacent through the closing edge
    if (segmentsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
  }
  return false;
}

function normalizeRoom(r: Room, repairs: string[], errors: string[]): Room | null {
  const polygon = (Array.isArray(r.polygon) ? r.polygon : []).map(p => ({ x: roundFt(fin(p?.x)), y: roundFt(fin(p?.y)) }))
    .filter((p, i, a) => i === 0 || dist(p, a[i - 1]) > GEOM_EPS);
  if (polygon.length > 2 && dist(polygon[0], polygon[polygon.length - 1]) < GEOM_EPS) polygon.pop();
  if (polygon.length < 3 || polygonArea(polygon) < 16) { errors.push(`Room "${r.name}" has no usable outline and was dropped.`); return null; }
  if (selfIntersects(polygon)) errors.push(`Room "${r.name}" outline crosses itself — re-trace it; areas and capacity are unreliable until then.`);
  const room: Room = { ...r, polygon, ceilingFt: Math.max(7, Math.min(120, fin(r.ceilingFt, 12))), openings: [], features: [] };
  for (const o of r.openings || []) {
    if (!Number.isInteger(o.wall) || o.wall < 0 || o.wall >= polygon.length) { repairs.push(`Dropped an opening on a wall that doesn't exist in "${r.name}".`); continue; }
    const [a, b] = wallSegment(room, o.wall), L = dist(a, b);
    const width = Math.max(1, Math.min(L, fin(o.width, 3)));
    const offset = Math.max(width / 2, Math.min(L - width / 2, fin(o.offset, L / 2)));
    if (Math.abs(offset - fin(o.offset, -1)) > 0.01) repairs.push(`Moved a ${o.kind.toLowerCase()} in "${r.name}" back onto its wall.`);
    room.openings.push({ ...o, width: roundFt(width), offset: roundFt(offset) });
  }
  room.features = (r.features || []).filter(f => Number.isFinite(f.x) && Number.isFinite(f.y)).map(f => ({ ...f, x: roundFt(f.x), y: roundFt(f.y), w: Math.max(0.25, fin(f.w, 2)), d: Math.max(0.25, fin(f.d, 2)) }));
  return room;
}

/** Validate + repair any plan entering the system. Idempotent: normalizePlan(normalizePlan(p).plan) changes nothing. */
export function normalizePlan(raw: FloorPlan): IntegrityReport {
  const repairs: string[] = [], errors: string[] = [];
  const seenRoom = new Set<string>();
  const rooms: Room[] = [];
  for (const r of raw.rooms || []) {
    const room = normalizeRoom(r, repairs, errors); if (!room) continue;
    if (seenRoom.has(room.id)) { room.id = `${room.id}_${rooms.length}`; repairs.push('Renamed a duplicate room id.'); }
    seenRoom.add(room.id); rooms.push(room);
  }
  if (!rooms.length) errors.push('The plan has no rooms.');
  const primaryRoomId = rooms.some(r => r.id === raw.primaryRoomId) ? raw.primaryRoomId : rooms[0]?.id || raw.primaryRoomId;
  if (primaryRoomId !== raw.primaryRoomId) repairs.push('Primary room reset to the first room.');
  const seenItem = new Set<string>();
  const items: PlacedItem[] = [];
  for (const it of raw.items || []) {
    if (!hasFixture(it.fixtureId)) { repairs.push(`Removed an unknown item type "${String(it.fixtureId).slice(0, 40)}".`); continue; }
    if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) { repairs.push(`Removed a ${fixture(it.fixtureId).name} with no position.`); continue; }
    const f = fixture(it.fixtureId);
    let id = String(it.id || ''); if (!id || seenItem.has(id)) { id = `${id || 'it'}_${items.length}`; repairs.push('Re-keyed a duplicate item id.'); }
    seenItem.add(id);
    const roomId = rooms.some(r => r.id === it.roomId) ? it.roomId : primaryRoomId;
    const seats = f.category === 'TABLE' && it.seats != null ? Math.max(0, Math.min(f.maxSeats ?? 24, Math.round(fin(it.seats)))) : it.seats;
    if (seats !== it.seats) repairs.push(`Table ${it.tableNumber ?? ''} seats limited to what a ${f.name} holds.`);
    items.push({ ...it, id, roomId, x: roundFt(it.x), y: roundFt(it.y), rot: ((fin(it.rot) % 360) + 360) % 360, seats, w: it.w != null ? Math.max(1, roundFt(fin(it.w, f.w))) : undefined, d: it.d != null ? Math.max(1, roundFt(fin(it.d, f.d))) : undefined });
  }
  // Table numbers must be unique — escort cards and the caterer's sheet key on them.
  const nums = new Map<number, number>();
  for (const it of items) if (it.tableNumber != null) nums.set(it.tableNumber, (nums.get(it.tableNumber) || 0) + 1);
  if ([...nums.values()].some(n => n > 1)) {
    let next = Math.max(0, ...nums.keys()) + 1; const used = new Set<number>();
    for (const it of items) if (it.tableNumber != null) { if (used.has(it.tableNumber)) it.tableNumber = next++; used.add(it.tableNumber); }
    repairs.push('Renumbered duplicate table numbers.');
  }
  const b = raw.brief;
  const brief = { ...b, guestCount: Math.max(1, Math.min(5000, Math.round(fin(b?.guestCount, 100)))), budgetUsd: Math.max(0, fin(b?.budgetUsd)) };
  if (b?.tableFixtureId && !hasFixture(b.tableFixtureId)) { brief.tableFixtureId = 'round_60'; repairs.push('Unknown table type reset to 60" rounds.'); }
  if (b?.chairFixtureId && !hasFixture(b.chairFixtureId)) { brief.chairFixtureId = 'chair_folding'; repairs.push('Unknown chair type reset to folding chairs.'); }
  return { plan: { ...raw, version: 1, rooms, items, primaryRoomId, brief }, repairs, errors };
}

/** Stable short hash of what gets set up (geometry, items, brief) — ignores timestamps, files and thread ids. */
export function planFingerprintOf(plan: FloorPlan): string {
  const canon = JSON.stringify({
    rooms: plan.rooms.map(r => ({ p: r.polygon.map(q => [roundFt(q.x), roundFt(q.y)]), o: r.openings.map(o => [o.kind, o.wall, roundFt(o.offset), roundFt(o.width)]), f: r.features.map(f => [f.kind, roundFt(f.x), roundFt(f.y), f.w, f.d]), c: r.ceilingFt })),
    items: [...plan.items].sort((a, b) => (a.id < b.id ? -1 : 1)).map(i => [i.fixtureId, roundFt(i.x), roundFt(i.y), Math.round(i.rot), i.seats ?? null, i.w ?? null, i.d ?? null, i.tableNumber ?? null, i.chairFixtureId ?? null, i.linen ?? null, i.label ?? null]),
    brief: { ...plan.brief, title: undefined, notes: undefined },
  });
  // cyrb53 — fast, well-distributed 53-bit hash (not cryptographic; this is change detection).
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < canon.length; i++) { const ch = canon.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, '0').slice(-10);
}

export interface Mismatch { artifact: string; expected: number; found: number; detail: string }

/** Re-derive every artifact and check they agree with the plan and each other. Empty array = all in sync. */
export function reconcile(plan: FloorPlan): Mismatch[] {
  const out: Mismatch[] = [];
  const bom = buildBom(plan);
  const seatTables = plan.items.filter(i => fixture(i.fixtureId).category === 'TABLE' && !i.fixtureId.startsWith('highboy'));
  const seats = seatTables.reduce((n, i) => n + seatsAt(i), 0) + plan.items.filter(i => fixture(i.fixtureId).category === 'CHAIR').length;
  // Chairs ordered (minus the spares line) = seats on the plan.
  const chairsOrdered = bom.lines.filter(l => l.key.startsWith('chair_')).reduce((n, l) => n + l.qty - Number((l.note || '').match(/\+ (\d+) spares/)?.[1] || 0), 0);
  if (chairsOrdered !== seats) out.push({ artifact: 'Materials list', expected: seats, found: chairsOrdered, detail: 'chairs ordered vs seats set' });
  // Chairs drawn on the crew sheet / 3D = seats at tables.
  const drawn = seatTables.filter(i => fixture(i.fixtureId).category === 'TABLE').reduce((n, i) => n + chairPositions(i).length, 0);
  const tableSeats = seatTables.reduce((n, i) => n + (i.fixtureId.startsWith('highboy') ? 0 : seatsAt(i)), 0);
  if (drawn !== tableSeats) out.push({ artifact: 'Crew sheet / 3D', expected: tableSeats, found: drawn, detail: 'chairs drawn vs seats at tables' });
  // One cloth per dressed table, + one spare per size.
  const clothLines = bom.lines.filter(l => l.key.startsWith('linen_') && l.name.startsWith('Tablecloth'));
  const clothsForTables = clothLines.reduce((n, l) => n + (l.itemIds?.filter(id => seatTables.some(t => t.id === id)).length || 0), 0);
  const dressed = seatTables.filter(t => !['farm_8'].includes(t.fixtureId) && fixture(t.fixtureId).top).length;
  if (clothsForTables !== dressed) out.push({ artifact: 'Materials list', expected: dressed, found: clothsForTables, detail: 'tablecloths vs dressed tables' });
  // Table numbers on the crew sheet.
  const numbered = plan.items.filter(i => i.tableNumber != null).length;
  const svg = planToSvg(plan, { showLegend: false, showDims: false, showZones: false });
  const svgNums = (svg.match(/font-weight="800" text-anchor="middle"/g) || []).length;
  if (svgNums !== numbered) out.push({ artifact: 'Crew sheet', expected: numbered, found: svgNums, detail: 'table numbers printed vs numbered tables' });
  const tableNumberLine = bom.lines.find(l => l.key === 'table_numbers')?.qty ?? 0;
  if (tableNumberLine !== numbered) out.push({ artifact: 'Materials list', expected: numbered, found: tableNumberLine, detail: 'table-number stands vs numbered tables' });
  // Tela vector: one shape per item.
  const tela = planToTelaDoc(plan, 'reconcile');
  const vec = Object.values(tela.devices).find((d: any) => d.type === 'VECTOR') as any;
  const shapes = (vec?.objects || []).filter((o: any) => o.kind === 'ELLIPSE' || o.kind === 'RECT').length;
  if (shapes !== plan.items.length) out.push({ artifact: 'Tela document', expected: plan.items.length, found: shapes, detail: 'shapes vs plan items' });
  return out;
}

