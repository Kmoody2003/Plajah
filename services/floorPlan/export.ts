/**
 * Outputs: a to-scale crew sheet (SVG → print/PDF) and a native Tela document.
 *
 * Crew sheet answers the #2 complaint about diagram tools (printouts the setup crew can't read): it auto-fits
 * the room to the page, numbers every table in large type, dimensions the room, draws a scale bar and north-up
 * entrance marker, lists counts in a legend and keeps life-safety items (exits, door zones) visible.
 *
 * Tela: frame 1 is an editable TelaVector artboard of the true plan, frame 2 a TelaBase materials table, frame 3 a
 * TelaWriter setup brief with the rule check — so the plan travels through Tela, chat and Content HQ unchanged.
 */
import { fixture } from './fixtures';
import { linenFor } from './fabrics';
import { footprint, obbCorners, openingFrame, venueBox } from './geometry';
import { seatsAt } from './layout';
import { buildBom } from './materials';
import { checkPlan } from './validate';
import { formatLength, type UnitSystem } from './units';
import type { FloorPlan, PlacedItem, Room } from './model';
import type { TelaBlock, TelaDoc, TelaField, TelaRow, TelaVectorObject } from '../../types';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

export interface SvgOpts { width?: number; showZones?: boolean; showLegend?: boolean; showDims?: boolean; title?: string; highlight?: string[]; theme?: 'print' | 'dark' }

/** Item fill on the sheet: linen colour for dressed tables, fixture tint otherwise. */
export function itemFill(plan: FloorPlan, it: PlacedItem): string {
  const f = fixture(it.fixtureId);
  if (f.category === 'TABLE') {
    const spec = linenFor(f, it.linen?.drop ?? plan.brief.linenDrop, it.linen?.fabric ?? plan.brief.linenFabric);
    return spec.kind === 'NONE' ? f.color : it.linen?.color ?? plan.brief.linenColor;
  }
  return f.color;
}

export function chairPositions(it: PlacedItem): { x: number; y: number; rot: number }[] {
  const f = fixture(it.fixtureId);
  const n = seatsAt(it);
  if (f.category !== 'TABLE' || n <= 0 || f.id.startsWith('highboy')) return [];
  const out: { x: number; y: number; rot: number }[] = [];
  if (f.shape === 'ROUND') {
    const r = f.w / 2 + 0.75;
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 - Math.PI / 2; out.push({ x: it.x + Math.cos(a) * r, y: it.y + Math.sin(a) * r, rot: (a * 180) / Math.PI + 90 }); }
    return out;
  }
  // Rectangles: long sides first; one-sided for head tables / U / sweetheart (seats ≤ length capacity of one side).
  const w = it.w ?? f.w, d = it.d ?? f.d, rad = (it.rot * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const perSide = Math.max(1, Math.floor(w / 2));
  const oneSided = it.fixtureId === 'sweetheart' || it.label === 'Head table' || (n <= perSide && (it.fixtureId === 'banquet_8' || it.fixtureId === 'king_8') && n <= 4);
  const sides = oneSided ? [-1] : [-1, 1];
  let left = n;
  for (const s of sides) {
    const m = Math.min(perSide, Math.ceil(left / (sides.length === 2 && s === -1 ? 2 : 1)));
    for (let k = 0; k < m && left > 0; k++, left--) {
      const lx = -w / 2 + (w / m) * (k + 0.5), ly = s * (d / 2 + 0.75);
      out.push({ x: it.x + lx * cs - ly * sn, y: it.y + lx * sn + ly * cs, rot: it.rot + (s < 0 ? 0 : 180) });
    }
  }
  // Ends for long tables with leftover seats.
  for (const s of [-1, 1]) if (left-- > 0) { const lx = s * (w / 2 + 0.75); out.push({ x: it.x + lx * cs, y: it.y + lx * sn, rot: it.rot + s * 90 }); }
  return out;
}

export function roomPath(room: Room) { return room.polygon.map((p, i) => `${i ? 'L' : 'M'}${f1(p.x)} ${f1(p.y)}`).join(' ') + ' Z'; }

export function planToSvg(plan: FloorPlan, o: SvgOpts = {}): string {
  const dark = o.theme === 'dark';
  const ink = dark ? '#e8e6f0' : '#111', paper = dark ? '#0d0d14' : '#fff', wallFill = dark ? '#16161f' : '#fafafa';
  const box = venueBox(plan);
  const pad = 6, legendW = o.showLegend === false ? 0 : 34;
  const vbW = box.w + pad * 2 + legendW, vbH = box.h + pad * 2 + 8;
  const W = o.width ?? 1400, H = Math.round((W * vbH) / vbW);
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${f1(box.minX - pad)} ${f1(box.minY - pad - 6)} ${f1(vbW)} ${f1(vbH)}" font-family="Inter, Helvetica, Arial, sans-serif">`);
  parts.push(`<rect x="${f1(box.minX - pad)}" y="${f1(box.minY - pad - 6)}" width="${f1(vbW)}" height="${f1(vbH)}" fill="${paper}"/>`);
  parts.push(`<text x="${f1(box.minX)}" y="${f1(box.minY - pad + 0.5)}" font-size="2.4" font-weight="800" fill="${ink}">${esc(o.title || plan.brief.title)}</text>`);
  parts.push(`<text x="${f1(box.minX)}" y="${f1(box.minY - pad + 3.4)}" font-size="1.3" fill="${ink}" opacity=".7">${esc(`${plan.brief.guestCount} guests · ${plan.brief.style.toLowerCase().replace('_', ' ')} · ${plan.rooms.map(r => r.name).join(' + ')}`)}</text>`);
  for (const room of plan.rooms) {
    parts.push(`<path d="${roomPath(room)}" fill="${wallFill}" stroke="${ink}" stroke-width="0.6" stroke-linejoin="round"/>`);
    for (const op of room.openings) {
      const fr = openingFrame(room, op);
      const a = { x: fr.c.x - fr.along.x * op.width / 2, y: fr.c.y - fr.along.y * op.width / 2 }, b = { x: fr.c.x + fr.along.x * op.width / 2, y: fr.c.y + fr.along.y * op.width / 2 };
      const col = op.kind === 'EXIT' ? '#16a34a' : op.kind === 'WINDOW' ? '#60a5fa' : op.kind === 'SERVICE_DOOR' ? '#f59e0b' : '#16a34a';
      parts.push(`<line x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}" stroke="${paper}" stroke-width="0.8"/><line x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}" stroke="${col}" stroke-width="0.5" stroke-dasharray="${op.kind === 'WINDOW' ? '0.6 0.4' : 'none'}"/>`);
      if (op.kind !== 'WINDOW') {
        const t = { x: fr.c.x - fr.inward.x * 2.2, y: fr.c.y - fr.inward.y * 2.2 };
        parts.push(`<text x="${f1(t.x)}" y="${f1(t.y + 0.4)}" font-size="1.1" font-weight="700" text-anchor="middle" fill="${col}">${op.mainEntry ? 'ENTRANCE' : op.kind === 'EXIT' ? 'EXIT' : op.kind === 'SERVICE_DOOR' ? 'SERVICE' : 'DOOR'}</text>`);
        if (o.showZones !== false) parts.push(`<rect x="${f1(-op.width / 2 - 1)}" y="0" width="${f1(op.width + 2)}" height="4" transform="translate(${f1(fr.c.x)} ${f1(fr.c.y)}) rotate(${f1((Math.atan2(fr.inward.y, fr.inward.x) * 180) / Math.PI - 90)})" fill="#16a34a" opacity=".08"/>`);
      }
    }
    for (const ft of room.features) parts.push(`<rect x="${f1(ft.x - ft.w / 2)}" y="${f1(ft.y - ft.d / 2)}" width="${f1(ft.w)}" height="${f1(ft.d)}" fill="${ink}" opacity=".7"/>`);
    if (o.showDims !== false) {
      for (let i = 0; i < room.polygon.length; i++) {
        const a = room.polygon[i], b = room.polygon[(i + 1) % room.polygon.length];
        const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 6) continue;
        const fr = openingFrame(room, { id: 'd', kind: 'OPENING', wall: i, offset: len / 2, width: 0 });
        const t = { x: fr.c.x - fr.inward.x * 1.4, y: fr.c.y - fr.inward.y * 1.4 };
        const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        const up = ang > 90 || ang < -90 ? ang + 180 : ang;
        parts.push(`<text transform="translate(${f1(t.x)} ${f1(t.y)}) rotate(${f1(up)})" font-size="1.2" text-anchor="middle" fill="${ink}" opacity=".75">${feetInches(len)}</text>`);
      }
    }
  }
  const hi = new Set(o.highlight || []);
  const order = [...plan.items].sort((a, b) => (fixture(a.fixtureId).category === 'DANCE' ? -1 : 0) - (fixture(b.fixtureId).category === 'DANCE' ? -1 : 0));
  for (const it of order) {
    const f = fixture(it.fixtureId);
    const fill = itemFill(plan, it);
    const stroke = hi.has(it.id) ? '#ef4444' : ink;
    const sw = hi.has(it.id) ? 0.35 : 0.12;
    for (const c of chairPositions(it)) parts.push(`<rect x="-0.65" y="-0.6" width="1.3" height="1.2" rx="0.25" transform="translate(${f1(c.x)} ${f1(c.y)}) rotate(${f1(c.rot)})" fill="${fixture(it.chairFixtureId || plan.brief.chairFixtureId || 'chair_folding').color}" stroke="${ink}" stroke-width="0.08"/>`);
    const fp = footprint(it, 0);
    if (fp.shape === 'CIRCLE') parts.push(`<circle cx="${f1(it.x)}" cy="${f1(it.y)}" r="${f1(fp.r)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`);
    else {
      const pts = obbCorners(fp).map(p => `${f1(p.x)},${f1(p.y)}`).join(' ');
      const pattern = f.category === 'DANCE' ? ` stroke-dasharray="0.5 0.3"` : '';
      parts.push(`<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${pattern} opacity="${f.category === 'DANCE' ? 0.85 : 1}"/>`);
    }
    const txt = it.tableNumber ? String(it.tableNumber) : it.label && f.category !== 'TABLE' ? it.label.split(' ')[0] : f.category === 'DANCE' || f.category === 'STAGE' || f.category === 'BAR' || f.category === 'SERVICE' || f.id === 'sweetheart' ? (it.label || f.name).split(/[(,]/)[0] : '';
    if (txt) {
      const big = !!it.tableNumber;
      const size = big ? Math.min(2.2, (fp.r || 2) * 0.9) : Math.max(0.45, Math.min(1.3, (Math.max(fp.hw, fp.hd) * 2 * 1.7) / Math.max(4, txt.length)));
      const dark2 = isDark(fill);
      parts.push(`<text x="${f1(it.x)}" y="${f1(it.y + size * 0.35)}" font-size="${f1(size)}" font-weight="${big ? 800 : 600}" text-anchor="middle" fill="${dark2 ? '#fff' : '#111'}">${esc(txt)}</text>`);
    }
  }
  // Scale bar + legend.
  const sx = box.minX, sy = box.maxY + pad - 1.5;
  parts.push(`<g fill="${ink}" stroke="${ink}"><rect x="${f1(sx)}" y="${f1(sy)}" width="10" height="0.5" fill="${ink}" stroke="none"/><rect x="${f1(sx + 10)}" y="${f1(sy)}" width="10" height="0.5" fill="none" stroke-width="0.1"/><text x="${f1(sx)}" y="${f1(sy - 0.4)}" font-size="1" stroke="none">0</text><text x="${f1(sx + 10)}" y="${f1(sy - 0.4)}" font-size="1" stroke="none" text-anchor="middle">10 ft</text><text x="${f1(sx + 20)}" y="${f1(sy - 0.4)}" font-size="1" stroke="none" text-anchor="middle">20 ft</text></g>`);
  if (legendW) {
    const lx = box.maxX + pad, counts = new Map<string, number>();
    for (const it of plan.items) counts.set(it.fixtureId, (counts.get(it.fixtureId) || 0) + 1);
    const seats = plan.items.reduce((n, i) => n + seatsAt(i), 0);
    let y = box.minY;
    parts.push(`<text x="${f1(lx)}" y="${f1(y)}" font-size="1.6" font-weight="800" fill="${ink}">Setup counts</text>`); y += 2.4;
    for (const [fid, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) { parts.push(`<rect x="${f1(lx)}" y="${f1(y - 0.9)}" width="1.1" height="1.1" fill="${fixture(fid).color}" stroke="${ink}" stroke-width="0.06"/><text x="${f1(lx + 1.6)}" y="${f1(y)}" font-size="1.05" fill="${ink}">${n} × ${esc(fixture(fid).name)}</text>`); y += 1.6; }
    y += 0.8; parts.push(`<text x="${f1(lx)}" y="${f1(y)}" font-size="1.15" font-weight="700" fill="${ink}">${seats} seats · ${plan.brief.guestCount} guests</text>`); y += 1.8;
    const check = checkPlan(plan);
    parts.push(`<text x="${f1(lx)}" y="${f1(y)}" font-size="1.05" fill="${ink}">Occupant load ~${check.stats.occupantLoad} · exits ${check.stats.exitsAvailable}/${check.stats.exitsRequired}</text>`); y += 1.5;
    const errs = check.issues.filter(i => i.severity === 'ERROR');
    parts.push(`<text x="${f1(lx)}" y="${f1(y)}" font-size="1.05" font-weight="700" fill="${errs.length ? '#dc2626' : '#16a34a'}">${errs.length ? `${errs.length} safety/fit issue(s) — see checker` : 'Rule check passed'}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

function isDark(hex: string) { const m = hex.match(/^#?([0-9a-f]{6})$/i); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 120; }
/** Lengths on sheets and in the editor go through the shared formatter (units.ts) so every surface agrees. */
export function feetInches(ft: number, system: UnitSystem = 'IMPERIAL') { return formatLength(ft, system); }

/** Printable HTML (one page per sheet): crew diagram, materials list, setup notes. Opens the print dialog. */
export function printableHtml(plan: FloorPlan): string {
  const bom = buildBom(plan), check = checkPlan(plan);
  const rows = bom.lines.filter(l => l.category !== 'FEES').map(l => `<tr><td>${esc(l.category)}</td><td>${esc(l.name)}</td><td class="n">${l.qty}</td><td>${esc(l.unit)}</td><td>${esc(l.note || '')}</td></tr>`).join('');
  const issues = check.issues.filter(i => i.severity !== 'PASS').map(i => `<li><b>${i.severity}</b> ${esc(i.title)} — ${esc(i.detail)}</li>`).join('') || '<li>No open issues.</li>';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(plan.brief.title)} — setup packet</title><style>
@page{size:letter landscape;margin:.4in}body{font:11px Inter,Helvetica,Arial,sans-serif;color:#111;margin:0}.sheet{page-break-after:always}svg{width:100%;height:auto;max-height:7.2in}
h1{font-size:18px;margin:0 0 6px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:3px 6px;text-align:left}.n{text-align:right}</style></head><body>
<div class="sheet">${planToSvg(plan, { width: 1600 })}</div>
<div class="sheet"><h1>Materials & setup list — ${esc(plan.brief.title)}</h1><table><tr><th>Category</th><th>Item</th><th class="n">Qty</th><th>Unit</th><th>Notes</th></tr>${rows}</table></div>
<div class="sheet"><h1>Rule check & notes</h1><ul>${issues}</ul><p>Life-safety checks use model-code defaults (NFPA 101 / IBC / ADA 2010). The venue's posted occupancy and the local fire marshal govern.</p></div>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

// ── Tela ─────────────────────────────────────────────────────────────────────────────────────────────────────

const tuid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

export function planToTelaDoc(plan: FloorPlan, ownerId: string): TelaDoc {
  const box = venueBox(plan);
  const S = Math.min(720 / Math.max(1, box.w), 480 / Math.max(1, box.h)); // px per ft
  const ox = 40 - box.minX * S, oy = 60 - box.minY * S;
  const X = (x: number) => ox + x * S, Y = (y: number) => oy + y * S;
  const base = { stroke: '#111111', strokeWidth: 1, rotation: 0, opacity: 1 };
  const objects: TelaVectorObject[] = [
    { id: tuid('t'), kind: 'TEXT', x: 40, y: 14, w: 720, h: 30, fill: '#111111', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1, text: `${plan.brief.title} — ${plan.brief.guestCount} guests`, fontSize: 20, fontWeight: 800 },
  ];
  for (const room of plan.rooms) {
    const pts = room.polygon.flatMap(p => [X(p.x), Y(p.y)]); pts.push(pts[0], pts[1]);
    objects.push({ id: tuid('room'), kind: 'PATH', x: X(box.minX), y: Y(box.minY), w: box.w * S, h: box.h * S, points: pts, fill: '#fafafa', ...base, strokeWidth: 3 });
  }
  for (const it of plan.items) {
    const f = fixture(it.fixtureId), fp = footprint(it, 0);
    const fill = itemFill(plan, it);
    if (fp.shape === 'CIRCLE') objects.push({ id: tuid('it'), kind: 'ELLIPSE', x: X(it.x - fp.r), y: Y(it.y - fp.r), w: fp.r * 2 * S, h: fp.r * 2 * S, fill, ...base });
    else objects.push({ id: tuid('it'), kind: 'RECT', x: X(it.x - fp.hw), y: Y(it.y - fp.hd), w: fp.hw * 2 * S, h: fp.hd * 2 * S, fill, ...base, rotation: it.rot });
    const txt = it.tableNumber ? String(it.tableNumber) : it.label || (f.category === 'TABLE' ? '' : f.name);
    if (txt && (it.tableNumber || f.category !== 'CHAIR' && f.id !== 'uplight')) objects.push({ id: tuid('lbl'), kind: 'TEXT', x: X(it.x) - 40, y: Y(it.y) - 7, w: 80, h: 14, fill: '#111111', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1, text: txt.slice(0, 24), fontSize: it.tableNumber ? 12 : 8, fontWeight: 700, textAlign: 'center' });
  }
  const vecId = tuid('vec_floorplan'), baseId = tuid('base_bom'), wId = tuid('writer_brief');
  const bom = buildBom(plan), check = checkPlan(plan);
  const fields: TelaField[] = [
    { id: 'f_cat', name: 'Category', type: 'TEXT' }, { id: 'f_item', name: 'Item', type: 'TEXT' }, { id: 'f_qty', name: 'Qty', type: 'TEXT' },
    { id: 'f_est', name: 'Est. total', type: 'TEXT' }, { id: 'f_note', name: 'Notes', type: 'TEXT' }, { id: 'f_ok', name: 'Confirmed', type: 'CHECKBOX' },
  ];
  const rows: TelaRow[] = bom.lines.map(l => ({ id: tuid('r'), values: { f_cat: l.category, f_item: l.name, f_qty: `${l.qty} ${l.unit}`, f_est: `$${Math.round(l.total3[bom.tierIndex]).toLocaleString()}`, f_note: l.note || '', f_ok: '' } }));
  rows.push({ id: tuid('r'), values: { f_cat: 'TOTAL', f_item: 'Estimate incl. tax & 10% contingency', f_qty: '', f_est: `$${Math.round(bom.total).toLocaleString()}`, f_note: `${bom.region.label}, prices as of ${bom.asOf}`, f_ok: '' } });
  const blocks: TelaBlock[] = [
    { id: tuid('b'), kind: 'h1', text: esc(`${plan.brief.title} — setup brief`) },
    { id: tuid('b'), kind: 'p', text: esc(`${plan.brief.guestCount} guests · ${plan.brief.style} · ${plan.brief.service} service · ${plan.rooms.map(r => r.name).join(' + ')}. Theme: ${plan.brief.theme}.`) },
    { id: tuid('b'), kind: 'h2', text: 'Rule check' },
    ...check.issues.map(i => ({ id: tuid('b'), kind: 'li' as const, text: esc(`${i.severity === 'PASS' ? '✓' : i.severity} ${i.title} — ${i.detail}`) })),
    { id: tuid('b'), kind: 'p', text: esc('Life-safety checks use model-code defaults (NFPA 101 / IBC / ADA 2010); the venue\'s posted occupancy and local fire marshal govern.') },
  ];
  const now = Date.now();
  return {
    id: `tela_floorplan_${plan.id}`.replace(/[^a-z0-9_-]/gi, '_'),
    ownerId, title: `${plan.brief.title} · Floor Plan`, createdAt: plan.createdAt, updatedAt: now, bindings: [],
    frames: [
      { id: tuid('frame'), kind: 'BOARD', preset: 'FREE', x: 0, y: 0, w: 820, h: 600, deviceIds: [vecId], label: 'Floor plan (to scale)' },
      { id: tuid('frame'), kind: 'BOARD', preset: 'FREE', x: 880, y: 0, w: 900, h: 600, deviceIds: [baseId], label: 'Materials & budget' },
      { id: tuid('frame'), kind: 'PAPER', preset: 'LETTER', orientation: 'PORTRAIT', x: 1840, y: 0, w: 816, h: 1056, deviceIds: [wId], label: 'Setup brief & rule check' },
    ],
    devices: {
      [vecId]: { id: vecId, type: 'VECTOR', name: 'Floor plan', width: 800, height: 580, objects },
      [baseId]: { id: baseId, type: 'BASE', name: 'Materials', fields, rows },
      [wId]: { id: wId, type: 'WRITER', blocks },
    },
  } as TelaDoc;
}
