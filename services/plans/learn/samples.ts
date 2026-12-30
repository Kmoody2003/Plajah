// Small sheets drawn by us, so anyone can learn with no file of their own: a cabin, the same cabin with mistakes put in on purpose,
// a machined bracket, a blinking light circuit and a grading plan. Positions are points of an 11 x 17 inch sheet.
import type { Discipline, PlanSheet, ScaleNote, Stroke, ViewKind, Word } from '../types';
import { COMPONENTS } from '../../elec/components';

const W = 1224, H = 792;
/** A pen that keeps lines and words in sheet positions. */
class Pen {
  strokes: Stroke[] = []; words: Word[] = []; scales: ScaleNote[] = [];
  line(x1: number, y1: number, x2: number, y2: number, w = 0.5) { this.strokes.push([x1, y1, x2, y2, w]); }
  path(p: Array<[number, number]>, w = 0.5, closed = false) { for (let i = 1; i < p.length; i++) this.line(...p[i - 1], ...p[i], w); if (closed) this.line(...p[p.length - 1], ...p[0], w); }
  rect(x: number, y: number, w: number, h: number, t = 0.5) { this.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], t, true); }
  arc(cx: number, cy: number, r: number, a: number, b: number, w = 0.5) { const n = Math.max(6, Math.ceil(Math.abs(b - a) / 12)); this.path(Array.from({ length: n + 1 }, (_, i) => { const t = (a + (b - a) * i / n) * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as [number, number]; }), w); }
  circle(cx: number, cy: number, r: number, w = 0.5) { this.arc(cx, cy, r, 0, 360, w); }
  dash(x1: number, y1: number, x2: number, y2: number, pattern: number[] = [6, 4], w = 0.4) { const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L; for (let d = 0, i = 0; d < L; i++) { const n = Math.min(pattern[i % pattern.length], L - d); if (i % 2 === 0) this.line(x1 + ux * d, y1 + uy * d, x1 + ux * (d + n), y1 + uy * (d + n), w); d += pattern[i % pattern.length]; } }
  /** Words with their left end at x and middle at y; `mid` centers them. Turned words read upward. */
  text(t: string, x: number, y: number, s = 8, mid = false, up = false) { const per = s * 0.58, len = t.length * per; let u = mid ? -len / 2 : 0; for (const w of t.split(' ')) { const n = w.length * per; if (w) this.words.push(up ? { t: w, x: x - s / 2, y: y - u - n, w: s, h: n, turn: 270 } : { t: w, x: x + u, y: y - s / 2, w: n, h: s }); u += n + per; } }
  /** A size along the sheet, with its line, end slashes and thin lines out from the object. */
  across(x1: number, x2: number, y: number, t: string, from?: number, arrow = false) { this.line(x1, y, x2, y, 0.3); for (const x of [x1, x2]) { if (from != null) this.line(x, from, x, y + (y > from ? 4 : -4), 0.25); if (arrow) { const d = x === x1 ? 6 : -6; this.path([[x + d, y - 2], [x, y], [x + d, y + 2]], 0.4); } else this.line(x - 3, y + 3, x + 3, y - 3, 0.8); } this.text(t, (x1 + x2) / 2, y - 7, 8, true); }
  down(y1: number, y2: number, x: number, t: string, from?: number, arrow = false) { this.line(x, y1, x, y2, 0.3); for (const y of [y1, y2]) { if (from != null) this.line(from, y, x + (x > from ? 4 : -4), y, 0.25); if (arrow) { const d = y === y1 ? 6 : -6; this.path([[x - 2, y + d], [x, y], [x + 2, y + d]], 0.4); } else this.line(x - 3, y + 3, x + 3, y - 3, 0.8); } this.text(t, x - 7, (y1 + y2) / 2, 8, true, true); }
  title(name: string, scale: string, ratio: number, x: number, y: number) { this.text(name, x, y, 10); this.line(x, y + 8, x + name.length * 6.2 + 20, y + 8, 1); if (scale) { this.text(`SCALE: ${scale}`, x, y + 17, 7); if (ratio) this.scales.push({ label: scale, ratio, at: [x + 7 * 7 * 0.58, y + 13, scale.length * 7 * 0.58, 7] }); } }
  bubble(t: string, x: number, y: number, r = 10) { this.circle(x, y, r); this.text(t, x, y, 9, true); }
  frame(project: string, title: string[], number: string, extra: string[]) { this.rect(18, 18, W - 36, H - 36, 1.4); this.line(1050, 18, 1050, H - 18, 1); let y = 480; this.text(project, 1062, y, 8); for (const t of title) this.text(t, 1062, y += 24, 11); y += 30; for (const t of extra) { this.text(t, 1062, y, 7); y += 16; } this.line(1050, 690, W - 18, 690, 0.8); this.text(number, 1068, 732, 30); }
}
const sheet = (p: Pen, id: string, title: string, number: string, discipline: Discipline, views: ViewKind[], project: string): PlanSheet => ({ id, file: 'Plajah practice sheet', page: 1, kind: 'drawing', paper: [W, H], number, title, discipline, views, scales: p.scales, revision: 'A', date: '2026-12-30', project, words: p.words, strokes: p.strokes, how: 'file', text: linesOfText(p.words) });
function linesOfText(ws: Word[]): string { let out = '', last: Word | undefined; for (const w of ws) { out += last ? (Math.abs(w.y - last.y) < 1 && w.x > last.x ? ' ' : '\n') : ''; out += w.t; last = w; } return out; }

/** A one-room cabin with a bath, 20 by 14 feet, at a quarter inch to the foot. With mistakes, two numbers are wrong on purpose. */
export function cabin(mistakes = false): PlanSheet {
  const p = new Pen(), f = 18, x = 150, y = 130, w = 20 * f, d = 14 * f, t = 9, wall = (x1: number, y1: number, x2: number, y2: number) => { p.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), 1.6); };
  // Plan: walls in pieces, with the openings left between them. The front door and most windows are on the south side.
  wall(x, y, x + 9 * f, y + t); wall(x + 12 * f, y, x + w, y + t); wall(x, y, x + t, y + d); wall(x + w - t, y, x + w, y + 9 * f); wall(x + w - t, y + 11 * f, x + w, y + d);
  wall(x, y + d - t, x + 2 * f, y + d); wall(x + 5 * f, y + d - t, x + 7 * f, y + d); wall(x + 10 * f, y + d - t, x + 13 * f, y + d); wall(x + 16 * f, y + d - t, x + w, y + d);
  for (const [a, b, yy] of [[9, 12, y], [2, 5, y + d - t], [13, 16, y + d - t]]) for (const o of [0, t / 2, t]) p.line(x + a * f, yy + o, x + b * f, yy + o, 0.5); for (const o of [0, t / 2, t]) p.line(x + w - t + o, y + 9 * f, x + w - t + o, y + 11 * f, 0.5);
  const bx = x + 13 * f; wall(bx, y + t, bx + 6, y + 3 * f); wall(bx, y + 5.5 * f, bx + 6, y + 6.5 * f); wall(bx, y + 6.5 * f, x + w - t, y + 6.5 * f + 6);
  p.line(bx, y + 3 * f, bx - 2.5 * f, y + 3 * f, 0.6); p.arc(bx, y + 3 * f, 2.5 * f, 90, 180, 0.3); p.line(x + 7 * f, y + d - t, x + 7 * f, y + d - t - 3 * f, 0.6); p.arc(x + 7 * f, y + d - t, 3 * f, -90, 0, 0.3);
  p.circle(x + 18 * f, y + 2.4 * f, 8); p.rect(x + 18 * f - 8, y + t + 2, 16, 8); p.rect(x + 14.2 * f, y + t + 2, 32, 20); p.circle(x + 14.2 * f + 16, y + t + 12, 6); p.rect(x + t, y + t, 7 * f, 2 * f); p.rect(x + 3.2 * f, y + t + 7, 34, 20);
  p.text('LIVING ROOM', x + 5.5 * f, y + 7.3 * f, 9, true); p.text('BATH', x + 16.4 * f, y + 4.9 * f, 9, true); p.text('KITCHEN', x + 5 * f, y + 3.4 * f, 9, true); p.text('WC', x + 18 * f, y + 3.4 * f, 6, true); p.text('LAV', x + 15.1 * f, y + 2.6 * f, 6, true);
  p.text('D1', x + 8.6 * f, y + d - 2 * f, 8, true); p.text('D2', x + 11.4 * f, y + 4.4 * f, 8, true); for (const wx of [3.5, 14.5]) p.text('W1', x + wx * f, y + d - t - 9, 8, true); p.text('W1', x + 10.5 * f, y + t + 9, 8, true); p.text('W2', x + w - t - 12, y + 10 * f, 8, true);
  p.text('2X8 JOISTS @ 16" O.C.', x + 10 * f, y + 9.4 * f, 8, true); p.line(x + 10.8 * f, y + 8.5 * f, x + 10.8 * f, y + 8.9 * f, 0.4);
  // Rows of sizes along the bottom and the left.
  const row = [2, 3, 2, 3, 3, 3, 4]; let at = 0; row.forEach((n, i) => { const wrong = mistakes && i === 6; p.across(x + at * f, x + (at + n) * f, y + d + 34, wrong ? `3'-6"` : `${n}'-0"`, y + d + 6); at += n; }); p.across(x, x + w, y + d + 60, `20'-0"`, y + d + 38); p.down(y, y + d, x - 44, `14'-0"`, x - 6);
  for (const [n, gx] of [['1', x + t / 2], ['2', x + w - t / 2]] as const) { p.line(gx, y - 6, gx, y - 72, 0.3); p.bubble(n, gx, y - 82); } for (const [n, gy] of [['A', y + t / 2], ['B', y + d - t / 2]] as const) { p.line(x - 6, gy, x - 68, gy, 0.3); p.bubble(n, x - 78, gy); }
  p.dash(x + 6 * f, y - 26, x + 6 * f, y + d + 11, [14, 4, 4, 4], 0.9); for (const yy of [y - 26, y + d + 11]) p.path([[x + 6 * f, yy], [x + 6 * f + 10, yy]], 0.9); p.text('A', x + 6 * f + 18, y - 26, 10, true); p.text('A', x + 6 * f + 18, y + d + 11, 10, true);
  p.title('FLOOR PLAN', `1/4" = 1'-0"`, 48, x, y + d + 88); const nx = x + w + 46, ny = y + 20; p.text('N', nx, ny, 12, true); p.line(nx, ny + 12, nx, ny + 50, 0.8); p.path([[nx - 5, ny + 22], [nx, ny + 10], [nx + 5, ny + 22]], 0.8);
  // Section A-A, looking west: footings, floor, walls and roof.
  const sx = 655, g = 330, sw = (mistakes ? 13 : 14) * f, top = g - 8 * f, mid = sx + sw / 2; p.line(sx - 40, g + 0.75 * f, sx + sw + 60, g + 0.75 * f, 1); p.rect(sx, g, sw, 6, 1.6);
  for (const a of [sx, sx + sw - 12]) { p.rect(a, g + 6, 12, 3 * f, 1.6); p.rect(a - 6, g + 6 + 3 * f, 24, 0.7 * f, 1.6); } p.rect(sx, top, t, 8 * f, 1.6); p.rect(sx + sw - t, top, t, 8 * f, 1.6); p.rect(sx, top - 6, sw, 6, 1.2);
  p.path([[sx - 18, top + 4], [mid, top - 6 - (sw / 2) / 2], [sx + sw + 18, top + 4]], 1.6); p.path([[sx - 18, top - 5], [mid, top - 16 - (sw / 2) / 2], [sx + sw + 18, top - 5]], 1);
  p.text('6:12', mid + 88, top - 52, 8); p.text('R-38 AT ROOF', mid, top + 16, 7, true); p.text('R-21 IN WALLS', mid, top + 34, 7, true); p.text(`4" CONC SLAB ON GRADE`, mid, g + 22, 7, true); p.text('PT SILL PLATE', mid, g - 10, 7, true);
  p.across(sx, sx + sw, g + 102, mistakes ? `13'-0"` : `14'-0"`, g + 76); p.down(top, g, sx - 40, `8'-0"`, sx - 6); for (const [yy, s] of [[g, `F.F. EL 100'-0"`], [top - 6, `T.O. PLATE EL 108'-0"`], [g + 6 + 3.7 * f, `B.O. FTG EL 96'-0"`]] as const) { p.line(sx + sw + 24, yy, sx + sw + 44, yy, 0.4); p.text(s, sx + sw + 48, yy - 6, 7); }
  p.title('SECTION A-A', `1/4" = 1'-0"`, 48, sx, g + 126);
  // South elevation.
  const ex = 150, ey = 700, et = ey - 8 * f; p.line(ex - 30, ey, ex + w + 30, ey, 1); p.rect(ex, et, w, 8 * f, 1); p.rect(ex - 18, et - 52, w + 36, 52, 1); for (const a of [2, 13]) { p.rect(ex + a * f, et + 1.2 * f, 3 * f, 3.6 * f, 0.6); p.line(ex + (a + 1.5) * f, et + 1.2 * f, ex + (a + 1.5) * f, et + 4.8 * f, 0.4); } p.rect(ex + 7 * f, et + 1.2 * f, 3 * f, 6.8 * f, 0.6); p.circle(ex + 9.6 * f, et + 5 * f, 2);
  p.title('SOUTH ELEVATION', `1/4" = 1'-0"`, 48, ex, 724);
  let ny2 = 500; p.text('GENERAL NOTES', 640, ny2, 9); for (const n of ['1. VERIFY ALL DIMENSIONS IN FIELD BEFORE CUTTING.', '2. FOOTINGS TO BEAR BELOW THE LOCAL FROST DEPTH.', '3. PROVIDE GFCI RECEPT. AT KITCHEN AND BATH.', '4. DOOR D1 IS 3\'-0" X 6\'-8", INSULATED, U.N.O.', '5. SLOPE GRADE AWAY FROM BUILDING 5% MIN.', '6. SEE DETAIL 3/A-501 FOR SILL AT DOOR.']) p.text(n, 640, ny2 += 18, 7.5);
  p.text('ABBREVIATIONS', 640, 634, 9); [['F.F.', 'FINISHED FLOOR'], ['T.O.', 'TOP OF'], ['PT', 'PRESSURE TREATED'], ['U.N.O.', 'UNLESS NOTED OTHERWISE']].forEach(([a, b], i) => { p.words.push({ t: `${a} = ${b}`, x: 640, y: 646 + i * 14, w: (a.length + b.length + 3) * 4.1, h: 7 }); });
  p.frame('LAKE CABIN', mistakes ? ['PLAN, SECTION', 'WITH MISTAKES'] : ['PLAN, SECTION', 'AND ELEVATION'], 'A-101', ['REV A', 'DATE 2026-12-30', 'DRAWN BY PLAJAH', 'PRACTICE ONLY']);
  return sheet(p, mistakes ? 'sample-cabin-mistakes' : 'sample-cabin', mistakes ? 'Cabin with mistakes' : 'Plan, section and elevation', 'A-101', 'architecture', ['plan', 'section', 'elevation'], 'Lake cabin');
}

/** An L-shaped bracket in three views, twice real size, third-angle. */
export function bracket(): PlanSheet {
  const p = new Pen(), k = 72 / 25.4 * 2, x = 120, y = 400, w = 80 * k, h = 50 * k, th = 8 * k, d = 40 * k, topY = y - 70 - d, rx = x + w + 90, c = [14, 5, 4, 5];
  // Front: 80 wide, 50 tall. The base is 8 thick. A bored hole sits in the upright part.
  p.rect(x, y, w, h, 1.2); p.line(x, y + h - th, x + w, y + h - th, 1.2); const cx = x + 40 * k, cy = y + 20 * k; p.circle(cx, cy, 10 * k, 1.2); p.dash(cx - 14 * k, cy, cx + 14 * k, cy, c, 0.3); p.dash(cx, cy - 14 * k, cx, cy + 14 * k, c, 0.3);
  for (const hx of [14, 66]) for (const o of [-3.3, 3.3]) p.dash(x + (hx + o) * k, y + h - th, x + (hx + o) * k, y + h, [5, 3], 0.5);
  // Top: 80 wide, 40 deep, the upright at the back.
  p.rect(x, topY, w, d, 1.2); p.line(x, topY + th, x + w, topY + th, 1.2); for (const hx of [14, 66]) { p.circle(x + hx * k, topY + 26 * k, 3.3 * k, 1.2); p.dash(x + (hx - 6) * k, topY + 26 * k, x + (hx + 6) * k, topY + 26 * k, c, 0.3); p.dash(x + hx * k, topY + 20 * k, x + hx * k, topY + 32 * k, c, 0.3); } for (const o of [-10, 10]) p.dash(cx + o * k, topY, cx + o * k, topY + th, [5, 3], 0.5);
  // Right side: an L, with the hidden bore.
  p.path([[rx + d, y], [rx + d, y + h], [rx, y + h], [rx, y + h - th], [rx + d - th - 4 * k, y + h - th]], 1.2); p.arc(rx + d - th - 4 * k, y + h - th - 4 * k, 4 * k, 90, 0, 1.2); p.path([[rx + d - th, y + h - th - 4 * k], [rx + d - th, y], [rx + d, y]], 1.2); for (const o of [-10, 10]) p.dash(rx + d - th, cy + o * k, rx + d, cy + o * k, [5, 3], 0.5);
  p.across(x, x + w, y + h + 42, '80', y + h + 4, true); p.down(y, y + h, x - 46, '50', x - 4, true); p.down(topY, topY + d, x - 46, '40', x - 4, true); p.across(x + 14 * k, x + 66 * k, topY - 22, '52', topY + 20, true); p.across(rx + d - th, rx + d, y - 22, '8', y - 4, true); p.down(y + h - th, y + h, rx - 20, '8', rx - 4, true); p.across(x, x + 14 * k, topY - 22, '14', topY - 4, true); p.across(x + 66 * k, x + w, topY - 22, '14', topY - 4, true); p.across(x, x + w, topY - 48, '80', topY - 26, true);
  const frame = (fx: number, fy: number, cells: string[]) => { let a = fx; for (const q of cells) { const cw = Math.max(16, q.length * 5.4 + 8); p.rect(a, fy - 8, cw, 16); p.text(q, a + cw / 2, fy, 9, true); a += cw; } };
  p.text('Ø20 H7', cx + 64, cy - 66, 9); p.path([[cx + 60, cy - 62], [cx + 7.2 * k, cy - 7.2 * k]], 0.4); frame(cx + 64, cy - 48, ['⌖', 'Ø0.1', 'A', 'B']); p.text('Ra 1.6', cx + 64, cy - 28, 8);
  p.text('2X Ø6.6 THRU', x + 25 * k, topY + 32 * k, 9); p.path([[x + 24 * k, topY + 32 * k], [x + 16.5 * k, topY + 28 * k]], 0.4); frame(x + 25 * k, topY + 32 * k + 18, ['⌖', 'Ø0.2', 'A', 'B']);
  frame(rx + 20, y - 58, ['⊥', '0.05', 'A']); p.path([[rx + 81.6, y - 58], [rx + d, y - 58], [rx + d, y - 6]], 0.4); p.text('R4', rx + d - th - 52, y + h - th - 40, 9); p.path([[rx + d - th - 38, y + h - th - 34], [rx + d - th - 2.8 * k, y + h - th - 1.2 * k]], 0.4);
  for (const [t, bx, by] of [['A', rx + d / 2, y + h + 30], ['B', rx + d + 34, y + h / 2]] as const) { p.rect(bx - 8, by - 8, 16, 16, 0.7); p.text(t, bx, by, 10, true); } p.line(rx + d / 2, y + h, rx + d / 2, y + h + 22, 0.4); p.line(rx + d, y + h / 2, rx + d + 26, y + h / 2, 0.4);
  p.title('BRACKET', '2:1', 0.5, x, y + h + 66); p.text('NOTES', 690, 90, 9); ['1. MATERIAL: ALUMINUM 6061-T6.', '2. ALL SIZES ARE IN MM.', '3. BREAK SHARP EDGES 0.3 MAX.', '4. THIRD-ANGLE PROJECTION.'].forEach((n, i) => p.text(n, 690, 110 + i * 18, 7.5)); p.text('GENERAL TOLERANCE ±0.2 UNLESS NOTED', 690, 196, 7.5);
  p.frame('PRACTICE PARTS', ['BEARING BRACKET'], 'P-100', ['REV A', 'DATE 2026-12-30', 'UNITS MM', 'PRACTICE ONLY']); return sheet(p, 'sample-bracket', 'Bearing bracket', 'P-100', 'product', ['part'], 'Practice parts');
}

/** A 555 timer that blinks a light about once a second, from 5 volts. Symbols come from the platform's own parts. */
export function blinker(): PlanSheet {
  const p = new Pen(), G = 15; const part = (kind: string, x: number, y: number, turn: 0 | 90, name = '', value = '', lx = 0, ly = 0) => {
    const c = COMPONENTS.find(q => q.kind === kind)!, T = ([a, b]: [number, number]): [number, number] => (turn ? [x - b * G, y + a * G] : [x + a * G, y + b * G]);
    for (const s of c.symbol) { if (s.kind === 'line') p.line(...T(s.a), ...T(s.b), 0.9); else if (s.kind === 'poly') p.path(s.pts.map(T), 0.9, s.closed); else if (s.kind === 'circle') p.circle(...T(s.c), s.r * G, 0.9); else if (s.kind === 'arc') p.arc(...T(s.c), s.r * G, s.start + turn, s.end + turn, 0.9); else if (kind === 'ne555' && s.text !== '555') p.text(s.text, T(s.at)[0], T(s.at)[1] - 3, 7, true); }
    if (name) p.text(name, x + lx, y + ly - 6, 9); if (value) p.text(value, x + lx, y + ly + 6, 8); return (pin: string) => T(c.pins.find(q => q.name === pin)!.at);
  }, wire = (...pts: Array<[number, number]>) => p.path(pts, 0.7), dot = (x: number, y: number) => { for (const r of [0.8, 1.6, 2.4]) p.circle(x, y, r, 1); }, gnd = (x: number, y: number) => { part('ground', x, y + G, 0); p.text('GND', x + 16, y + G + 4, 7); };
  const top = 160, u = part('ne555', 560, 360, 0, 'U1', 'NE555', -62, -62), left = 400; wire([200, top], [870, top]); p.path([[196, top + 5], [200, top - 6], [204, top + 5]], 0.8); p.text('+5V', 190, top - 16, 10);
  const r1 = part('resistor', left, 220, 90, 'R1', '10k', 14, 0), r2 = part('resistor', left, 300, 90, 'R2', '68k', 14, 0), c1 = part('electrolytic', left, 470, 90, 'C1', '10uF', 20, 0); wire([left, top], r1('1')); dot(left, top); wire(r1('2'), r2('1')); wire(r2('2'), c1('+')); const y2 = u('TRIG')[1], y6 = u('THR')[1]; wire(u('TRIG'), [left, y2]); dot(left, y2); wire(u('THR'), [left, y6]); dot(left, y6);
  const dis = u('DIS'); wire([left, 260], [470, 260], [470, 236], [660, 236], [660, dis[1]], dis); dot(left, 260); wire(c1('-'), [left, 530]); gnd(left, 530); wire(u('GND'), [560, 530]); gnd(560, 530); wire(u('VCC'), [575, top]); dot(575, top); wire(u('RESET'), [545, 190], [545, top]); dot(545, top);
  const c3 = part('capacitor', 470, 470, 90, 'C3', '10nF', 18, 0); wire(u('CTRL'), [470, u('CTRL')[1]], c3('1')); wire(c3('2'), [470, 530]); gnd(470, 530);
  const out = u('OUT'), r3 = part('resistor', 740, out[1], 0, 'R3', '330R', -14, -22), led = part('led', 820, 420, 90, 'D1', 'RED LED', 26, 0); wire(out, r3('1')); wire(r3('2'), [820, out[1]], led('A')); wire(led('K'), [820, 530]); gnd(820, 530); p.text('OUT', 664, out[1] - 9, 8);
  const c2 = part('capacitor', 700, 220, 90, 'C2', '100nF', 20, 0); wire([700, top], c2('1')); dot(700, top); wire(c2('2'), [700, 262]); gnd(700, 262); const j = part('usb5v', 200, 420, 0, 'J1', '', 28, 0); wire(j('VBUS'), [200, top]); wire(j('GND'), [200, 530]); gnd(200, 530);
  p.text('NOTES', 160, 620, 9); ['1. C2 IS A DECOUPLING CAPACITOR. PLACE IT RIGHT BESIDE U1.', '2. BLINK RATE IS ABOUT 1.44 / ((R1 + 2 X R2) X C1).', '3. R3 LIMITS THE CURRENT THROUGH D1.'].forEach((n, i) => p.text(n, 160, 640 + i * 18, 7.5)); p.text('BLINKING LIGHT', 160, 80, 13);
  p.frame('PRACTICE CIRCUITS', ['BLINKING LIGHT'], 'E1', ['REV A', 'DATE 2026-12-30', 'PRACTICE ONLY']); return sheet(p, 'sample-blinker', 'Blinking light', 'E1', 'electronics', ['schematic'], 'Practice circuits');
}

/** A small house lot at one inch to twenty feet: old and new ground, a swale and a catch basin. */
export function grading(): PlanSheet {
  const p = new Pen(), f = 3.6, x = 160, y = 110, w = 160 * f, d = 120 * f, P = [16, 4, 4, 4, 4, 4]; for (const [a, b, c, e] of [[x, y, x + w, y], [x + w, y, x + w, y + d], [x + w, y + d, x, y + d], [x, y + d, x, y]]) p.dash(a, b, c, e, P, 1.3);
  p.text(`N 89°30'00" E 160.00'`, x + w / 2, y - 14, 8, true); p.text(`N 00°30'00" W 120.00'`, x - 14, y + d / 2, 8, true, true); const hx = x + 52 * f, hy = y + 38 * f, hw = 50 * f, hd = 34 * f; p.rect(hx, hy, hw, hd, 1.8); p.text('PROPOSED HOUSE', hx + hw / 2, hy + hd / 2 - 8, 9, true); p.text('FF 101.50', hx + hw / 2, hy + hd / 2 + 8, 9, true);
  // Old ground falls evenly to the south. New lines bend round the house and join the old ones where the digging stops.
  const old = (n: number, yy: number) => { const pts: Array<[number, number]> = []; for (let i = 0; i <= 32; i++) pts.push([x + w * i / 32, yy + Math.sin(i / 5) * 5]); for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c, e] = pts[i]; if (a > hx - 8 && c < hx + hw + 8 && b > hy - 8 && b < hy + hd + 8) continue; p.dash(a, b, c, e, [6, 4], 0.35); } p.text(String(n), x + 18, yy - 7, 7, true); };
  old(101, y + 14 * f); old(100, y + 38 * f); old(99, y + 62 * f); old(98, y + 88 * f); old(97, y + 110 * f);
  const bend = (n: number, out: number, start: number) => { const l = hx - out, r = hx + hw + out, b = hy + hd + out, q = 26; p.path([[x + 34, start - 4 * f + 2], [x + 64, start], [l - q, start]], 1); p.arc(l - q, start + q, q, -90, 0, 1); p.path([[l, start + q], [l, b - q]], 1); p.arc(l + q, b - q, q, 180, 90, 1); p.path([[l + q, b], [r - q, b]], 1); p.arc(r - q, b - q, q, 90, 0, 1); p.path([[r, b - q], [r, start + q]], 1); p.arc(r + q, start + q, q, 180, 270, 1); p.path([[r + q, start], [x + w - 64, start], [x + w - 34, start - 4 * f - 1]], 1); p.text(String(n), hx + hw / 2 - 90, b + 8, 8, true); };
  bend(100, 34, y + 42 * f); bend(99, 74, y + 66 * f);
  const spot = (t: string, sx: number, sy: number, right = true) => { p.line(sx - 3, sy, sx + 3, sy, 0.8); p.line(sx, sy - 3, sx, sy + 3, 0.8); p.text(t, right ? sx + 7 : sx - 7 - t.length * 4.1, sy - 6, 7); }; spot('FG 101.00', hx - 3, hy - 3, false); spot('FG 101.00', hx + hw + 3, hy - 3); spot('FG 100.80', hx - 3, hy + hd + 3, false); spot('FG 100.80', hx + hw + 3, hy + hd + 3); spot('HP 100.40', hx + hw / 2, y + 26 * f);
  const arrow = (ax: number, ay: number, bx: number, by: number, t: string) => { p.line(ax, ay, bx, by, 0.8); const a = Math.atan2(by - ay, bx - ax); p.path([[bx - 8 * Math.cos(a - 0.4), by - 8 * Math.sin(a - 0.4)], [bx, by], [bx - 8 * Math.cos(a + 0.4), by - 8 * Math.sin(a + 0.4)]], 0.8); p.text(t, (ax + bx) / 2 + (Math.abs(by - ay) > 20 ? 8 : 0), (ay + by) / 2 - 9, 8, Math.abs(by - ay) <= 20); };
  arrow(hx + hw / 2 + 60, y + 27 * f, hx + hw + 60, y + 30 * f, '2.0%'); arrow(hx + hw / 2 - 60, y + 27 * f, hx - 60, y + 30 * f, '2.0%'); p.text('SWALE', hx + hw / 2, y + 26 * f - 20, 8, true); arrow(x + w - 80, y + 60 * f, x + w - 80, y + 96 * f, '3.0%');
  const cx = x + w - 80, cy = y + 104 * f; p.rect(cx - 8, cy - 8, 16, 16, 1); p.line(cx - 8, cy - 8, cx + 8, cy + 8); p.line(cx + 8, cy - 8, cx - 8, cy + 8); p.text('CB', cx - 26, cy, 9, true); p.text('RIM 96.40', cx + 14, cy - 5, 7); p.text('INV 93.20', cx + 14, cy + 6, 7); p.dash(cx, cy + 8, cx, y + d + 40, [20, 5], 0.8); p.text('12" RCP SD', cx + 8, y + d + 22, 7);
  p.line(x - 40, y + d + 44, x + w + 40, y + d + 44, 1); p.text('MAPLE STREET', x + w / 2, y + d + 58, 11, true); p.path([[x + 20, y + d + 44], [x + 20, y + 74 * f], [hx, y + 74 * f - 20]], 0.8); p.path([[x + 62, y + d + 44], [x + 62, y + 80 * f], [hx, y + 80 * f - 12]], 0.8); p.text('DRIVE', x + 41, y + 100 * f, 8, true, true);
  p.title('GRADING PLAN', `1" = 20'`, 240, x, y + d + 84); const nx = 900, ny = 140; p.text('N', nx, ny, 14, true); p.line(nx, ny + 14, nx, ny + 60, 1); p.path([[nx - 6, ny + 26], [nx, ny + 12], [nx + 6, ny + 26]], 1);
  p.text('LEGEND', 1062, 60, 9); p.dash(1062, 82, 1112, 82, [6, 4], 0.4); p.text('EXISTING CONTOUR', 1118, 82, 6); p.line(1062, 100, 1112, 100, 1); p.text('PROPOSED CONTOUR', 1118, 100, 6); p.dash(1062, 118, 1112, 118, P, 1.3); p.text('PROPERTY LINE', 1118, 118, 6);
  p.text('NOTES', 800, 612, 9); ['1. SLOPE GROUND AWAY FROM HOUSE,', '    5% MIN. FOR THE FIRST 10 FEET.', '2. HAVE UTILITIES MARKED BEFORE DIGGING.'].forEach((n, i) => p.text(n, 800, 632 + i * 16, 7)); p.frame('MAPLE STREET HOUSE', ['GRADING PLAN'], 'C-101', ['REV A', 'DATE 2026-12-30', 'HEIGHTS IN FEET', 'PRACTICE ONLY']);
  return sheet(p, 'sample-grading', 'Grading plan', 'C-101', 'civil', ['grading plan'], 'Maple Street house');
}

export interface Sample { id: string; name: string; about: string; make: () => PlanSheet }
export const SAMPLES: Sample[] = [
  { id: 'sample-cabin', name: 'A one-room cabin', about: 'A floor plan, a cut and a front view on one sheet. Start here.', make: () => cabin() },
  { id: 'sample-grading', name: 'The ground around a house', about: 'Heights, slopes and where the rain goes.', make: grading },
  { id: 'sample-bracket', name: 'A machined bracket', about: 'One part from three sides, with limits on its sizes.', make: bracket },
  { id: 'sample-blinker', name: 'A blinking light', about: 'A small circuit with a timer chip.', make: blinker },
  { id: 'sample-cabin-mistakes', name: 'The cabin, with mistakes', about: 'Two numbers are wrong on purpose. Find them.', make: () => cabin(true) },
];
