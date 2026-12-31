/**
 * CAD interchange — DXF in and out, so venues' and production companies' drawings feed the planner without
 * re-tracing, and the plan goes back to AutoCAD / Vectorworks Spotlight / Vivien without re-drawing.
 *
 * Export: ASCII DXF (AC1015 / R2000 header so $INSUNITS is honoured) in FEET, plan y flipped to DXF's y-up, AIA
 * CAD layer names (A-WALL, A-DOOR, A-COLS, I-FURN-TABL, I-FURN-SEAT, I-FURN-SVCE, I-FLOR-DNCE, A-ANNO-TEXT …) so the
 * file drops into a production office's standards. Entities are LINE/LWPOLYLINE/CIRCLE/TEXT only — every reader
 * supports them.
 *
 * Import: reads $INSUNITS (inches, feet, mm, cm, m; unitless assumed inches — the AutoCAD architectural default),
 * LWPOLYLINE, POLYLINE/VERTEX, LINE (chained into loops), CIRCLE (columns), ARC (door swings → openings). The room
 * is the largest closed outline; everything comes back through capture's room model + integrity normalisation.
 */
import { fixture } from './fixtures';
import { footprint, normalisePolygon, obbCorners, openingFrame, pointInPolygon, polygonArea, squareUp } from './geometry';
import { chairPositions } from './export';
import { nearestWall } from './capture';
import { FT_PER_M, roundFt } from './units';
import type { FloorPlan, Opening, Pt, Room } from './model';
import { uid } from './model';

// ── Export ───────────────────────────────────────────────────────────────────────────────────────────────────

const LAYER: Record<string, { name: string; color: number }> = {
  WALL: { name: 'A-WALL', color: 7 }, DOOR: { name: 'A-DOOR', color: 3 }, EXIT: { name: 'A-DOOR-EXIT', color: 3 }, SVCDOOR: { name: 'A-DOOR-SVCE', color: 3 }, WINDOW: { name: 'A-GLAZ', color: 5 },
  COLS: { name: 'A-COLS', color: 8 }, TABLE: { name: 'I-FURN-TABL', color: 30 }, SEAT: { name: 'I-FURN-SEAT', color: 40 }, SERVICE: { name: 'I-FURN-SVCE', color: 34 },
  STAGE: { name: 'I-FLOR-STGE', color: 1 }, DANCE: { name: 'I-FLOR-DNCE', color: 2 }, AV: { name: 'I-EQPM-AV', color: 6 }, DECOR: { name: 'I-FURN-DECR', color: 92 },
  TEXT: { name: 'A-ANNO-TEXT', color: 7 }, TAGS: { name: 'I-ANNO-TAGS', color: 30 },
};

const n4 = (v: number) => (Math.round(v * 10000) / 10000).toString();

export function planToDxf(plan: FloorPlan): string {
  const out: string[] = [];
  const g = (code: number, v: string | number) => { out.push(String(code), typeof v === 'number' ? n4(v) : v); };
  const Y = (y: number) => -y; // plan y grows down; DXF y grows up
  const poly = (layer: string, pts: Pt[], closed = true) => {
    g(0, 'LWPOLYLINE'); g(8, layer); g(100, 'AcDbEntity'); g(100, 'AcDbPolyline'); g(90, pts.length); g(70, closed ? 1 : 0);
    for (const p of pts) { g(10, p.x); g(20, Y(p.y)); }
  };
  const line = (layer: string, a: Pt, b: Pt) => { g(0, 'LINE'); g(8, layer); g(10, a.x); g(20, Y(a.y)); g(30, 0); g(11, b.x); g(21, Y(b.y)); g(31, 0); };
  const circle = (layer: string, c: Pt, r: number) => { g(0, 'CIRCLE'); g(8, layer); g(10, c.x); g(20, Y(c.y)); g(30, 0); g(40, r); };
  const text = (layer: string, c: Pt, h: number, s: string) => { g(0, 'TEXT'); g(8, layer); g(10, c.x); g(20, Y(c.y)); g(30, 0); g(40, h); g(1, s.replace(/[\r\n]+/g, ' ').slice(0, 250)); g(72, 1); g(11, c.x); g(21, Y(c.y)); g(31, 0); g(73, 2); };

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1015');
  g(9, '$INSUNITS'); g(70, 2);          // 2 = feet
  g(9, '$MEASUREMENT'); g(70, 0);       // imperial
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, Object.keys(LAYER).length);
  for (const l of Object.values(LAYER)) { g(0, 'LAYER'); g(2, l.name); g(70, 0); g(62, l.color); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');

  for (const room of plan.rooms) {
    poly(LAYER.WALL.name, room.polygon);
    text(LAYER.TEXT.name, { x: room.polygon.reduce((s, p) => s + p.x, 0) / room.polygon.length, y: Math.min(...room.polygon.map(p => p.y)) - 2 }, 1, room.name);
    for (const o of room.openings) {
      const f = openingFrame(room, o);
      const a = { x: f.c.x - f.along.x * o.width / 2, y: f.c.y - f.along.y * o.width / 2 }, b = { x: f.c.x + f.along.x * o.width / 2, y: f.c.y + f.along.y * o.width / 2 };
      const layer = o.kind === 'WINDOW' ? LAYER.WINDOW.name : o.kind === 'EXIT' ? LAYER.EXIT.name : o.kind === 'SERVICE_DOOR' ? LAYER.SVCDOOR.name : LAYER.DOOR.name;
      line(layer, a, b);
      if (o.kind !== 'WINDOW' && o.kind !== 'OPENING') {
        // Door leaf drawn open 90° into the room, plus its swing arc as an ARC entity (re-importable as a door).
        const leaf = { x: a.x + f.inward.x * o.width, y: a.y + f.inward.y * o.width };
        line(layer, a, leaf);
        const start = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI, end = (Math.atan2(-(leaf.y - a.y), leaf.x - a.x) * 180) / Math.PI;
        const [s0, s1] = ((end - start + 360) % 360) <= 180 ? [start, end] : [end, start];
        g(0, 'ARC'); g(8, layer); g(10, a.x); g(20, Y(a.y)); g(30, 0); g(40, o.width); g(50, (s0 + 360) % 360); g(51, (s1 + 360) % 360);
      }
      if (o.kind === 'EXIT' || o.mainEntry) text(LAYER.TEXT.name, { x: f.c.x - f.inward.x * 2, y: f.c.y - f.inward.y * 2 }, 0.8, o.mainEntry ? 'ENTRANCE' : 'EXIT');
    }
    for (const ft of room.features) {
      if (ft.kind === 'COLUMN') circle(LAYER.COLS.name, { x: ft.x, y: ft.y }, Math.max(ft.w, ft.d) / 2);
      else poly(LAYER.COLS.name, [{ x: ft.x - ft.w / 2, y: ft.y - ft.d / 2 }, { x: ft.x + ft.w / 2, y: ft.y - ft.d / 2 }, { x: ft.x + ft.w / 2, y: ft.y + ft.d / 2 }, { x: ft.x - ft.w / 2, y: ft.y + ft.d / 2 }]);
    }
  }
  for (const it of plan.items) {
    const f = fixture(it.fixtureId);
    const layer = f.category === 'TABLE' ? LAYER.TABLE.name : f.category === 'CHAIR' ? LAYER.SEAT.name : f.category === 'STAGE' ? LAYER.STAGE.name : f.category === 'DANCE' ? LAYER.DANCE.name : f.category === 'AV' ? LAYER.AV.name : f.category === 'BAR' || f.category === 'SERVICE' ? LAYER.SERVICE.name : LAYER.DECOR.name;
    const fp = footprint(it, 0);
    if (fp.shape === 'CIRCLE') circle(layer, fp.c, fp.r); else poly(layer, obbCorners(fp));
    for (const c of chairPositions(it)) {
      const r = (c.rot * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
      poly(LAYER.SEAT.name, [[-0.65, -0.6], [0.65, -0.6], [0.65, 0.6], [-0.65, 0.6]].map(([x, y]) => ({ x: c.x + x * cs - y * sn, y: c.y + x * sn + y * cs })));
    }
    const tag = it.tableNumber ? String(it.tableNumber) : it.label || (f.category === 'CHAIR' || f.id === 'uplight' ? '' : f.name);
    if (tag) text(it.tableNumber ? LAYER.TAGS.name : LAYER.TEXT.name, { x: it.x, y: it.y }, it.tableNumber ? 1.2 : 0.6, tag);
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\n') + '\n';
}

// ── Import ───────────────────────────────────────────────────────────────────────────────────────────────────

/** $INSUNITS → feet per drawing unit. 0 (unitless) is treated as inches, AutoCAD's architectural default. */
const UNIT_FT: Record<number, number> = { 0: 1 / 12, 1: 1 / 12, 2: 1, 3: 5280, 4: FT_PER_M / 1000, 5: FT_PER_M / 100, 6: FT_PER_M, 10: 3 };

interface Ent { type: string; layer: string; g: [number, string][] }

function parseDxf(text: string): { ents: Ent[]; insunits: number | null } {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) { const c = Number(lines[i].trim()); if (Number.isFinite(c)) pairs.push([c, lines[i + 1].trim()]); }
  let insunits: number | null = null, section = '';
  const ents: Ent[] = []; let cur: Ent | null = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') { section = pairs[i + 1]?.[1] || ''; continue; }
    if (c === 9 && v === '$INSUNITS') { const nx = pairs[i + 1]; if (nx?.[0] === 70) insunits = Number(nx[1]); continue; }
    if (section !== 'ENTITIES' && section !== 'BLOCKS') continue;
    if (c === 0) { if (cur) ents.push(cur); cur = v === 'ENDSEC' || v === 'EOF' ? null : { type: v, layer: '', g: [] }; continue; }
    if (!cur) continue;
    if (c === 8) cur.layer = v;
    cur.g.push([c, v]);
  }
  if (cur) ents.push(cur);
  return { ents, insunits };
}

const val = (e: Ent, code: number) => { const p = e.g.find(x => x[0] === code); return p ? Number(p[1]) : NaN; };
const vals = (e: Ent, code: number) => e.g.filter(x => x[0] === code).map(x => Number(x[1]));

export interface DxfImport { room: Room; unitsNote: string; stats: { outlines: number; columns: number; doors: number; lines: number } }

/** DXF text → one to-scale room (largest closed outline), with columns and door swings. */
export function dxfToRoom(text: string, opts: { name?: string; assumeUnits?: number } = {}): DxfImport {
  const { ents, insunits } = parseDxf(text);
  const units = opts.assumeUnits ?? insunits ?? 0;
  const k = UNIT_FT[units] ?? 1 / 12;
  const P = (x: number, y: number): Pt => ({ x: x * k, y: -y * k });
  const loops: Pt[][] = [];
  // LWPOLYLINE
  for (const e of ents.filter(e => e.type === 'LWPOLYLINE')) {
    const xs = vals(e, 10), ys = vals(e, 20);
    if (xs.length >= 3 && ((val(e, 70) & 1) === 1 || (Math.hypot(xs[0] - xs[xs.length - 1], ys[0] - ys[ys.length - 1]) < 1e-6))) loops.push(xs.map((x, i) => P(x, ys[i])));
  }
  // POLYLINE + VERTEX … SEQEND
  for (let i = 0; i < ents.length; i++) {
    if (ents[i].type !== 'POLYLINE') continue;
    const closed = (val(ents[i], 70) & 1) === 1; const pts: Pt[] = [];
    for (let j = i + 1; j < ents.length && ents[j].type === 'VERTEX'; j++) pts.push(P(val(ents[j], 10), val(ents[j], 20)));
    if (closed && pts.length >= 3) loops.push(pts);
  }
  // LINEs chained into closed loops (end points matched within 1/8").
  const segs = ents.filter(e => e.type === 'LINE').map(e => [P(val(e, 10), val(e, 20)), P(val(e, 11), val(e, 21))] as [Pt, Pt]);
  const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 1 / 96;
  const used = new Set<number>();
  for (let s = 0; s < segs.length; s++) {
    if (used.has(s)) continue;
    const chain: Pt[] = [segs[s][0], segs[s][1]]; used.add(s);
    for (let guard = 0; guard < segs.length; guard++) {
      const tail = chain[chain.length - 1];
      const nxt = segs.findIndex((sg, i) => !used.has(i) && (near(sg[0], tail) || near(sg[1], tail)));
      if (nxt < 0) break;
      used.add(nxt); chain.push(near(segs[nxt][0], tail) ? segs[nxt][1] : segs[nxt][0]);
      if (near(chain[chain.length - 1], chain[0])) { chain.pop(); if (chain.length >= 3) loops.push(chain); break; }
    }
  }
  const wallish = (l: Pt[]) => polygonArea(l);
  const outline = loops.sort((a, b) => wallish(b) - wallish(a))[0];
  if (!outline || polygonArea(outline) < 16) throw new Error('No closed room outline found. Export the venue plan with walls as closed polylines (or tell us the units if it looks tiny).');
  const minX = Math.min(...outline.map(p => p.x)), minY = Math.min(...outline.map(p => p.y));
  const sh = (p: Pt) => ({ x: p.x - minX, y: p.y - minY });
  const polygon = normalisePolygon(squareUp(outline.map(sh), 2), 1 / 48);
  const FURN = /furn|tabl|seat|chair|eqpm|anno|text|dim/i, STRUCT = /col|struct|pier|post/i;
  const features = ents.filter(e => e.type === 'CIRCLE' && !FURN.test(e.layer)).map(e => ({ c: sh(P(val(e, 10), val(e, 20))), r: val(e, 40) * k, layer: e.layer }))
    .filter(c => STRUCT.test(c.layer) || c.r <= 1.5)
    .filter(c => c.r > 0.25 && c.r < 3 && pointInPolygon(c.c, polygon))
    .map(c => ({ id: uid('col'), kind: 'COLUMN' as const, x: roundFt(c.c.x), y: roundFt(c.c.y), w: roundFt(c.r * 2), d: roundFt(c.r * 2) }));
  // Door swings: ARC whose centre (hinge) sits on a wall; radius = door width.
  const openings: Opening[] = [];
  for (const e of ents.filter(e => e.type === 'ARC' && !FURN.test(e.layer))) {
    const c = sh(P(val(e, 10), val(e, 20))), r = val(e, 40) * k;
    if (!(r >= 2 && r <= 8)) continue;
    const w = nearestWall(polygon, c);
    if (w.dist > 1) continue;
    const L = Math.hypot(polygon[(w.wall + 1) % polygon.length].x - polygon[w.wall].x, polygon[(w.wall + 1) % polygon.length].y - polygon[w.wall].y);
    // The leaf runs from the hinge along the wall by its width; pick the side that stays on the wall.
    const offset = w.offset + r / 2 <= L ? w.offset + r / 2 : w.offset - r / 2;
    if (openings.some(o => o.wall === w.wall && Math.abs(o.offset - offset) < r)) continue;
    const isExit = /exit|egress/i.test(e.layer), isSvc = /svce|service|kitchen/i.test(e.layer);
    openings.push({ id: uid('op'), kind: isExit ? 'EXIT' : isSvc ? 'SERVICE_DOOR' : r >= 5 ? 'DOUBLE_DOOR' : 'DOOR', wall: w.wall, offset: roundFt(offset), width: roundFt(r) });
  }
  if (openings.length) { const main = openings.find(o => o.kind === 'DOUBLE_DOOR') || openings[0]; main.mainEntry = true; }
  const unitsNote = `${insunits == null ? 'No units in file — read as inches' : `Drawing units: ${({ 0: 'unitless (read as inches)', 1: 'inches', 2: 'feet', 4: 'millimetres', 5: 'centimetres', 6: 'metres' } as Record<number, string>)[units] ?? `code ${units}`}`}`;
  const room: Room = {
    id: uid('room'), name: opts.name || 'Imported venue', polygon, ceilingFt: 12, floor: 'HARDWOOD', openings, features,
    source: { kind: 'MANUAL', confidence: 0.97, note: `Imported from CAD (DXF). ${unitsNote}.` },
  };
  return { room, unitsNote, stats: { outlines: loops.length, columns: features.length, doors: openings.length, lines: segs.length } };
}
