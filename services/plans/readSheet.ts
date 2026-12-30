// What a sheet says about itself: its number, title, trade, scales, and the lengths, levels, tables, grids and
// pointers printed on it. Works only from words and where they sit, so a PDF and a scan are read the same way.
import { parseLength } from '../cad/underlay';
import type { Box, Discipline, PlanSheet, ScaleNote, SheetKind, ViewKind, Word } from './types';

/** Words that run together on one line, read along the way they are turned. */
export interface Phrase extends Word { /** middle along the line, and the line's own place across it */ u: number; v: number; long: number; words: Word[] }
const quarter = (w: Word) => ((Math.round((w.turn ?? 0) / 90) % 4) + 4) % 4;
const along = (w: Word) => { const q = quarter(w), cx = w.x + w.w / 2, cy = w.y + w.h / 2; return q === 0 ? { a: w.x, b: w.x + w.w, v: cy, h: w.h, u: cx } : q === 2 ? { a: -w.x - w.w, b: -w.x, v: -cy, h: w.h, u: -cx } : q === 1 ? { a: w.y, b: w.y + w.h, v: -cx, h: w.w, u: cy } : { a: -w.y - w.h, b: -w.y, v: cx, h: w.w, u: -cy }; };
export const boxOf = (l: Array<Pick<Word, 'x' | 'y' | 'w' | 'h'>>): Box => { const x = Math.min(...l.map(w => w.x)), y = Math.min(...l.map(w => w.y)); return [x, y, Math.max(...l.map(w => w.x + w.w)) - x, Math.max(...l.map(w => w.y + w.h)) - y]; };
export function phrases(words: Word[], gap = 0.75): Phrase[] {
  const out: Phrase[] = [], rows = new Map<number, Array<{ w: Word; k: ReturnType<typeof along> }>>(); for (const w of words) if (w.t.trim()) { const q = quarter(w); (rows.get(q) ?? rows.set(q, []).get(q)!).push({ w, k: along(w) }); }
  const shut = (l: Array<{ w: Word; k: ReturnType<typeof along> }>) => { const [x, y, w, h] = boxOf(l.map(i => i.w)), a = l[0].k.a, b = Math.max(...l.map(i => i.k.b)); out.push({ t: l.map(i => i.w.t.trim()).join(' '), x, y, w, h, turn: l[0].w.turn, u: (a + b) / 2, v: l[0].k.v, long: b - a, words: l.map(i => i.w) }); };
  for (const l of rows.values()) {
    l.sort((p, q) => p.k.v - q.k.v); const lines: Array<typeof l> = []; for (const i of l) { const last = lines[lines.length - 1]; let home: typeof l | undefined; for (let n = lines.length - 1; n >= 0 && n > lines.length - 6; n--) if (Math.abs(lines[n][0].k.v - i.k.v) < Math.min(lines[n][0].k.h, i.k.h) * 0.4) { home = lines[n]; break; } if (home ?? (last && Math.abs(last[0].k.v - i.k.v) < 0.5 ? last : undefined)) (home ?? last).push(i); else lines.push([i]); }
    for (const line of lines) { line.sort((p, q) => p.k.a - q.k.a); let run: typeof l = []; for (const i of line) { const p = run[run.length - 1]; if (p && (i.k.a - p.k.b > gap * Math.max(p.k.h, i.k.h) || Math.max(p.k.h, i.k.h) > 1.7 * Math.min(p.k.h, i.k.h))) { shut(run); run = []; } run.push(i); } if (run.length) shut(run); }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}
export const plainText = (words: Word[]) => { const rows: Phrase[][] = []; for (const p of phrases(words, 3).filter(x => !quarter(x))) { const r = rows[rows.length - 1]; if (r && Math.abs(r[0].v - p.v) < p.h * 0.5) r.push(p); else rows.push([p]); } return rows.map(r => r.sort((a, b) => a.x - b.x).map(p => p.t).join('  ')).join('\n'); };

const NUM = /^(?:[A-Z]{1,2}[-.]?\d{1,3}(?:\.\d{1,3})?[A-Z]?|\d{1,2}[A-Z]{1,2}[-.]?\d{1,3})$/;
/** A-101, A101 and A.101 are the same sheet. */
export const sameNumber = (s: string) => s.toUpperCase().replace(/^([A-Z]{1,2})[-. ]?(\d)/, '$1$2').replace(/\s/g, '');
const TRADE: Record<string, Discipline> = { G: 'general', T: 'general', CS: 'general', V: 'survey', SV: 'survey', C: 'civil', L: 'landscape', D: 'demolition', A: 'architecture', AD: 'demolition', I: 'interiors', ID: 'interiors', S: 'structure', F: 'fire', FP: 'fire', FA: 'fire', P: 'plumbing', M: 'mechanical', H: 'mechanical', E: 'electrical', TC: 'telecom' };
export const TRADE_NAME: Record<Discipline, string> = { general: 'General', survey: 'Survey', civil: 'Civil', landscape: 'Landscape', demolition: 'Demolition', architecture: 'Architecture', interiors: 'Interiors', structure: 'Structure', fire: 'Fire safety', plumbing: 'Plumbing', mechanical: 'Heating and air', electrical: 'Electrical', telecom: 'Data and phone', product: 'Product', electronics: 'Electronics', other: 'Other' };
export const tradeOf = (number: string): Discipline | undefined => TRADE[/^[A-Z]+/.exec(number.toUpperCase())?.[0] ?? ''];
const VIEWS: Array<[RegExp, ViewKind]> = [[/\b(SITE|PLOT|LOCATION) PLAN\b/, 'site plan'], [/\b(GRADING|DRAINAGE|UTILITY)( (AND|&) \w+)?( \w+)? PLAN\b/, 'grading plan'], [/\bROOF( FRAMING)? PLAN\b/, 'roof plan'], [/\b(REFLECTED )?CEILING PLAN\b|\bRCP\b/, 'ceiling plan'], [/\bFOUNDATION PLAN\b/, 'foundation plan'], [/\bFRAMING PLAN\b/, 'framing plan'], [/\b(FLOOR|LEVEL|BASEMENT|KEY|FURNITURE|POWER|LIGHTING|PLUMBING|MECHANICAL|DEMOLITION|\w+ FLOOR|LEVEL \w+) PLAN\b|^PLAN\b/, 'plan'], [/\bELEVATIONS?\b/, 'elevation'], [/\b(BUILDING |WALL |CROSS |LONGITUDINAL )?SECTIONS?\b(?! \d\d ?\d\d)/, 'section'], [/\bDETAILS?\b/, 'detail'], [/\bSCHEDULES?\b/, 'schedule'], [/\b(SCHEMATIC|WIRING DIAGRAM|RISER DIAGRAM|ONE[- ]LINE)\b/, 'schematic'], [/\b(GENERAL|STRUCTURAL) NOTES\b/, 'notes'], [/\b(COVER SHEET|TITLE SHEET|SHEET INDEX|DRAWING INDEX)\b/, 'cover']];

const F = String.raw`(?:\d+[\s-]+)?\d+\/\d+|\d*\.?\d+`, frac = (s: string) => { const m = /^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/.exec(s.trim()); return m ? +(m[1] ?? 0) + +m[2] / +m[3] : +s; };
const tidy = (t: string) => t.replace(/[′’‘]/g, "'").replace(/[″”“]|''/g, '"').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
export function scaleOf(text: string): { label: string; ratio: number } | null {
  const t = tidy(text).toUpperCase(); let m = new RegExp(`(${F})\\s*"\\s*=\\s*(\\d+)\\s*'(?:\\s*-?\\s*(${F})\\s*")?`).exec(t); if (m) { const paper = frac(m[1]), real = +m[2] * 12 + (m[3] ? frac(m[3]) : 0); return paper > 0 && real > 0 ? { label: m[0], ratio: real / paper } : null; }
  // A scan often loses the small half: 1/4" = is always so much to the foot.
  m = new RegExp(`SCALE\\s*:?\\s*(\\d+\\/\\d+)\\s*"\\s*=\\s*$`).exec(t); if (m && [1 / 32, 1 / 16, 3 / 32, 1 / 8, 3 / 16, 1 / 4, 3 / 8, 1 / 2, 3 / 4].includes(frac(m[1]))) return { label: `${m[1]}" = 1'-0"`, ratio: 12 / frac(m[1]) };
  m = /\b1\s*:\s*(\d{1,5})(?![\d.:])\b/.exec(t); if (m && /SCALE|^1\s*:|@\s*A\d/.test(t) && [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 2000, 2500, 5000].includes(+m[1])) return { label: `1:${m[1]}`, ratio: +m[1] }; return null;
}
const scalesIn = (ps: Phrase[]): ScaleNote[] => ps.flatMap(p => { const s = scaleOf(p.t); return s ? [{ ...s, at: [p.x, p.y, p.w, p.h] as Box }] : []; });

/** Everything the sheet says about itself. */
export function identify(words: Word[], paper: [number, number], o: { file: string; page: number; id: string; how: PlanSheet['how']; strokes?: PlanSheet['strokes']; kind?: SheetKind }): PlanSheet {
  const [W, H] = paper, ps = phrases(words), text = plainText(words), up = tidy(text).toUpperCase(), big = Math.max(W, H) > 1000 || (o.strokes?.length ?? 0) > 150, corner = (p: Box | Phrase) => { const x = Array.isArray(p) ? p[0] : p.x, y = Array.isArray(p) ? p[1] : p.y; return x > W * 0.7 || y > H * 0.8; };
  const nums = words.filter(w => NUM.test(w.t.trim().toUpperCase()) && corner(w as Phrase)).map(w => ({ w, s: (Math.min(w.h, w.w) / 10) * (1 + (w.x + w.w / 2) / W) * (1 + (w.y + w.h / 2) / H) * (tradeOf(w.t) ? 1.6 : 1) })).sort((a, b) => b.s - a.s), top = nums[0]?.w, number = top && (big || Math.min(top.h, top.w) > 12) ? top.t.trim().toUpperCase() : undefined;
  const heads = ps.map(p => ({ p, t: tidy(p.t).toUpperCase() })).filter(x => x.t.length < 70 && !/\bSEE\b|\bREFER\b|=/.test(x.t)).map(x => ({ ...x, v: VIEWS.find(([r]) => r.test(x.t))?.[1] })).filter(x => x.v), mid = [...ps].sort((a, b) => Math.min(a.w, a.h) - Math.min(b.w, b.h))[Math.floor(ps.length / 2)], usual = mid ? Math.min(mid.w, mid.h) : 8;
  const size = (p: Phrase) => Math.min(p.w, p.h), block = heads.filter(x => corner(x.p)).sort((a, b) => size(b.p) - size(a.p))[0], best = block ?? heads.filter(x => size(x.p) >= usual).sort((a, b) => size(b.p) - size(a.p))[0], views = [...new Set([...(best?.v ? [best.v] : []), ...heads.filter(x => size(x.p) > usual * 1.15 || corner(x.p)).map(x => x.v!)])];
  const spec = /\bSECTION\s+\d{2}\s?\d{2}\s?\d{2}\b|\bPART\s+[123]\s*[-.:]?\s*(GENERAL|PRODUCTS|EXECUTION)\b/.test(up), survey = /\b(BOUNDARY|TOPOGRAPHIC|ALTA|LAND TITLE|PLAT OF) SURVEY\b|\bBENCH ?MARK\b/.test(up), scales = scalesIn(ps);
  const kind: SheetKind = o.kind ?? (spec && !number ? 'spec' : survey && big ? 'survey' : big || number ? (views[0] === 'schedule' ? 'schedule' : views[0] === 'notes' ? 'notes' : 'drawing') : /\bGEOTECHNICAL|SOILS? REPORT|INSPECTION REPORT|CALCULATIONS\b/.test(up) || text.length > 1200 ? 'report' : 'notes');
  const word = (r: RegExp): boolean => r.test(up), discipline: Discipline = (number && tradeOf(number)) || (kind === 'survey' ? 'survey' : word(/\bRESISTOR|CAPACITOR|\bVCC\b|\bGND\b/) ? 'electronics' : word(/\bGRADING|EROSION CONTROL|CATCH BASIN\b/) ? 'civil' : word(/\bREBAR|FOOTING SCHEDULE|FRAMING PLAN\b/) ? 'structure' : word(/\b(SURFACE FINISH|DEBURR|UNLESS OTHERWISE SPECIFIED|ASME Y14)\b/) ? 'product' : word(/\bFLOOR PLAN|ELEVATION|DOOR SCHEDULE\b/) ? 'architecture' : 'other');
  const near = (r: RegExp) => ps.filter(p => corner(p)).map(p => r.exec(tidy(p.t).toUpperCase())?.[1]).find(Boolean), date = near(/\b((?:\d{1,2}[/.-]){2}\d{2,4}|\d{4}-\d{2}-\d{2}|(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]* \d{1,2},? \d{4})\b/), revision = near(/\bREV(?:ISION)?\.?:?\s*#?\s*([A-Z]|\d{1,2})\b(?![A-Z])/);
  return { id: o.id, file: o.file, page: o.page, kind, paper, ...(number ? { number } : {}), ...(best ? { title: tidy(best.p.t) } : {}), discipline, views, scales, ...(revision ? { revision } : {}), ...(date ? { date } : {}), words, ...(o.strokes ? { strokes: o.strokes } : {}), text, how: o.how };
}
export const nameOf = (s: Pick<PlanSheet, 'number' | 'title' | 'file' | 'page'>) => s.number ?? (s.title ? s.title : `${s.file}, page ${s.page}`);

// ── What is printed on it ──
export interface Dim { mm: number; p: Phrase }
const metric = (s: PlanSheet) => s.scales.length > 0 && s.scales.every(x => x.label.startsWith('1:')) && !/\d'\s*-?\s*\d*"?/.test(tidy(s.text));
const FEET = new RegExp(`^(?:\\d+\\s*'\\s*-?\\s*(?:(?:${F})\\s*")?|(?:${F})\\s*")$`);
export const lengthIn = (t: string, m = false): number | null => { const x = tidy(t).replace(/^[±~≈]\s*|\s*(TYP\.?|CLR\.?|MAX\.?|MIN\.?|\(TYP\.?\)|O\.?C\.?|±|V\.?I\.?F\.?)$/gi, '').trim(); return FEET.test(x) || (m && /^\d{3,5}$/.test(x)) || (m && /^\d+(\.\d+)?\s*(mm|m|cm)$/i.test(x)) ? parseLength(x, 'mm') : null; };
export const dimsOf = (s: PlanSheet, ps = phrases(s.words)): Dim[] => { const m = metric(s); return ps.flatMap(p => { const mm = lengthIn(p.t, m); return mm ? [{ mm, p }] : []; }); };

/** A row of lengths drawn one after another. `k` is points of paper for each real millimetre, measured from the row itself. */
export interface Chain { dims: Dim[]; k: number; from: number; to: number; sum: number; /** a length whose place on the paper does not fit its number */ odd: Array<{ dim: Dim; drawn: number }> }
export function chainsOf(dims: Dim[], /** points of paper for a millimetre, from the scale written on the sheet */ told?: (d: Dim) => number | undefined): Chain[] {
  const rows: Dim[][] = []; for (const d of [...dims].sort((a, b) => (a.p.turn ?? 0) - (b.p.turn ?? 0) || a.p.v - b.p.v)) { const r = rows[rows.length - 1]; if (r && (r[0].p.turn ?? 0) === (d.p.turn ?? 0) && Math.abs(r[0].p.v - d.p.v) < 3) r.push(d); else rows.push([d]); }
  return rows.flatMap(row => {
    if (row.length < 3) return []; row.sort((a, b) => a.p.u - b.p.u); const ks = row.slice(1).map((d, i) => (d.p.u - row[i].p.u) / ((d.mm + row[i].mm) / 2)), good = ks.map(k => ks.filter(q => Math.abs(q / k - 1) < 0.03).length), top = good.indexOf(Math.max(...good)); if (good[top] < 2) return [];
    const own = ks.filter(q => Math.abs(q / ks[top] - 1) < 0.03).reduce((a, b, _, l) => a + b / l.length, 0), said = told?.(row[0]), k = said && Math.abs(own / said - 1) < 0.04 ? said : own, slack = Math.max(25, 2.5 / k), fits = ks.map((q, i) => (k === said ? Math.abs(q / k - 1) * (row[i].mm + row[i + 1].mm) / 2 < slack : Math.abs(q / k - 1) < 0.045)), out: Chain[] = []; let run = [0]; const bad: number[] = [];
    // Two poor steps either side of one length point at that length, when the rest of the row is steady.
    for (let i = 1; i < row.length - 1; i++) if (!fits[i - 1] && !fits[i]) { const across = row[i + 1].p.u - row[i - 1].p.u - (row[i + 1].mm + row[i - 1].mm) / 2 * k, drawn = across / k, l = drawn - row[i].mm; if (drawn > 0 && Math.abs(l) > 25 && Math.abs((row[i].p.u - (row[i - 1].p.u + row[i - 1].mm * k / 2)) - across / 2) < Math.max(4, across * 0.06)) { bad.push(i); fits[i - 1] = fits[i] = true; } }
    const shut = () => { if (run.length > 1) { const l = run.map(i => row[i]), odd = run.filter(i => bad.includes(i)).map(i => ({ dim: row[i], drawn: (row[i + 1].p.u - row[i - 1].p.u) / k - (row[i + 1].mm + row[i - 1].mm) / 2 })), first = l[0], last = l[l.length - 1]; out.push({ dims: l, k, from: first.p.u - first.mm * k / 2, to: last.p.u + last.mm * k / 2, sum: l.reduce((a, d) => a + d.mm, 0), odd }); } };
    for (let i = 1; i < row.length; i++) { if (fits[i - 1]) run.push(i); else { shut(); run = [i]; } } shut(); return out;
  });
}

export interface LevelMark { name: string; /** mm */ z: number; words: string; box: Box }
const FLOOR: Array<[RegExp, string]> = [[/\b(1ST|FIRST|GROUND|MAIN) FL(OO)?R|\bLEVEL 0?1\b|\bL0?1\b/, 'first floor'], [/\b(2ND|SECOND|UPPER) FL(OO)?R|\bLEVEL 0?2\b|\bL0?2\b/, 'second floor'], [/\b(3RD|THIRD) FL(OO)?R|\bLEVEL 0?3\b/, 'third floor'], [/\bF\.?F\.?E\b|\bFIN(ISH(ED)?)?\.? FL(OO)?R\b|\bF\.F\.|\bFFL\b/, 'finished floor'], [/\bBASEMENT\b/, 'basement floor'], [/\b(T\.?O\.?|TOP OF) (FOOTING|FTG)/, 'top of footing'], [/\b(B\.?O\.?|BOTTOM OF) (FOOTING|FTG)/, 'bottom of footing'], [/\b(T\.?O\.?|TOP OF) (FOUNDATION|FDN|FND)/, 'top of foundation'], [/\b(T\.?O\.?|TOP OF) (SLAB|CONC)/, 'top of slab'], [/\b(T\.?O\.?|TOP OF) (PLATE|PL\b|WALL)|\bBEARING\b/, 'top of wall'], [/\b(T\.?O\.?|TOP OF) (PARAPET)/, 'top of parapet'], [/\b(T\.?O\.?|TOP OF) (RIDGE|ROOF)|\bRIDGE\b/, 'ridge'], [/\bEAVE\b/, 'eave']];
const HIGH = new RegExp(String.raw`(?:\bEL(?:EV(?:ATION)?)?\.?\s*[:=]?\s*)?([+-]?\s*\d+\s*'\s*-?\s*(?:(?:${F})\s*")?|(?:\bEL(?:EV(?:ATION)?)?\.?\s*[:=]?\s*|=\s*|:\s*)[+-]?\d+\.\d+)`);
export function levelsOf(s: PlanSheet, ps = phrases(s.words)): LevelMark[] {
  const high = (t: string): number | null => { const m = HIGH.exec(t); if (!m) return null; const x = m[1].replace(/^\D*?(?=[+-]?\s*\d)/, '').replace(/\s/g, m[1].includes("'") ? ' ' : '').trim(), neg = x.startsWith('-'), b = x.replace(/^[+-]\s*/, ''); if (b.includes("'")) { const v = /^0+\s*'\s*-?\s*(0+\s*")?$/.test(b) ? 0 : parseLength(b.replace(/^0+\s*'\s*-?\s*/, ''), 'mm'); return v == null ? null : neg ? -v : v; } return (neg ? -1 : 1) * +b * (metric(s) ? 1000 : 304.8); }, out: LevelMark[] = [];
  for (const p of ps) { const t = tidy(p.t).toUpperCase(); if (t.length > 60) continue; const n = FLOOR.find(([r]) => r.test(t))?.[1]; if (!n || /PLAN|SCHEDULE|SECTION|SEE /.test(t)) continue; let z = high(t), box: Box = [p.x, p.y, p.w, p.h], words = p.t; if (z == null) { const q = ps.find(q => q !== p && Math.abs(q.x - p.x) < Math.max(p.w, q.w) && q.y - p.y > -p.h * 2.4 && q.y - p.y < p.h * 2.4 && high(tidy(q.t).toUpperCase()) != null && !FLOOR.some(([r]) => r.test(tidy(q.t).toUpperCase()))); if (q) { z = high(tidy(q.t).toUpperCase()); box = boxOf([p, q]); words = `${p.t} ${q.t}`; } } if (z != null) out.push({ name: n, z, words, box }); }
  return out;
}

/** Where a sheet sends the reader: "3/A-501", a detail bubble with the number over the sheet, or "see A-501". */
export interface Pointer { detail?: string; sheet: string; box: Box; words: string }
export function pointersOf(s: PlanSheet, known?: Set<string>): Pointer[] {
  const out: Pointer[] = [], own = s.number && sameNumber(s.number), is = (t: string) => NUM.test(t) && !!tradeOf(t) && (/[-.]/.test(t) || /^[A-Z]{1,2}\d{3}/.test(t) || !!known?.has(sameNumber(t)));
  for (const w of s.words) { const t = tidy(w.t).toUpperCase().replace(/^[("]+|[).,;:"]+$/g, ''), m = /^([A-Z]?\d{1,2}[A-Z]?|[A-Z])\/([A-Z]{1,2}[-.]?\d{1,3}(?:\.\d{1,3})?[A-Z]?)$/.exec(t); if (m && tradeOf(m[2])) { out.push({ detail: m[1], sheet: m[2], box: [w.x, w.y, w.w, w.h], words: w.t }); continue; }
    if (!is(t) || sameNumber(t) === own) continue; const above = s.words.find(q => q !== w && /^([A-Z]?\d{1,2}|[A-Z])$/.test(q.t.trim()) && Math.abs(q.x + q.w / 2 - w.x - w.w / 2) < Math.max(5, w.w * 0.3) && w.y - q.y > q.h * 0.6 && w.y - q.y < w.h * 2.8), left = s.words.filter(q => Math.abs(q.y - w.y) < w.h * 0.5 && q.x < w.x && w.x - q.x - q.w < w.h * 6).map(q => q.t.toUpperCase()).join(' ');
    if (above) out.push({ detail: above.t.trim(), sheet: t, box: boxOf([above, w]), words: `${above.t}/${w.t}` }); else if (/\b(SEE|REFER|PER|SHEET|SHT|DWG|ON)\b[\s\w.]*$/.test(left)) out.push({ sheet: t, box: [w.x, w.y, w.w, w.h], words: `${left} ${w.t}`.slice(-60) }); }
  return out;
}
/** Sheets a cover page says are in the set. */
export function indexOf(s: PlanSheet): Array<{ number: string; title: string; box: Box }> {
  if (!/\b(SHEET|DRAWING) (INDEX|LIST)\b|\bINDEX OF (SHEETS|DRAWINGS)\b|\bLIST OF DRAWINGS\b/.test(s.text.toUpperCase())) return [];
  const ps = phrases(s.words, 1.2), out: Array<{ number: string; title: string; box: Box }> = []; for (const p of ps) { const t = tidy(p.t), m = /^([A-Z]{1,2}[-.]?\d{1,3}(?:\.\d{1,3})?[A-Z]?)\b\s*[-:.]?\s*(.*)$/i.exec(t); if (!m || !tradeOf(m[1])) continue; let title = m[2]; if (!title) { const q = ps.filter(q => q !== p && Math.abs(q.v - p.v) < p.h * 0.5 && q.x > p.x && q.x - p.x < 220).sort((a, b) => a.x - b.x)[0]; title = q ? tidy(q.t) : ''; } if (/[A-Za-z]{3}/.test(title)) out.push({ number: m[1].toUpperCase(), title, box: [p.x, p.y, p.w, p.h] }); }
  return out.length >= 2 ? out : [];
}

/** A printed table: its heading, columns and rows, each cell with its place. */
export interface PrintedTable { title: string; cols: string[]; rows: Array<{ cells: string[]; box: Box }>; box: Box }
export function tablesOf(s: PlanSheet): PrintedTable[] {
  const ps = phrases(s.words, 0.9).filter(p => !quarter(p)), out: PrintedTable[] = [];
  for (const h of ps.filter(p => /\bSCHEDULE\b/i.test(p.t) && p.t.length < 50 && !/SEE|REFER/i.test(p.t))) {
    const below = ps.filter(p => p.y > h.y + h.h * 0.6 && p.y < h.y + 900), key = below.filter(p => /^(MARK|NO\.?|TAG|TYPE|SYM(BOL)?|ID|DOOR( NO\.?)?|WINDOW|ROOM( NO\.?)?|#)$/i.test(p.t.trim()) && Math.abs(p.x - h.x) < 420).sort((a, b) => a.y - b.y || a.x - b.x)[0]; if (!key || key.y - h.y > 90) continue;
    const head = below.filter(p => Math.abs(p.v - key.v) < key.h * 0.8 && p.x >= key.x - 2).sort((a, b) => a.x - b.x), cols: Phrase[] = []; for (const p of head) { const last = cols[cols.length - 1]; if (last && p.x - last.x - last.w > 260) break; cols.push(p); } if (cols.length < 2) continue;
    const end = cols[cols.length - 1], right = end.x + end.w + 160, rows: Array<{ cells: string[]; box: Box }> = []; let y = key.v, step = 0;
    for (;;) { const next = below.filter(p => p.v > y + key.h * 0.5 && Math.abs(p.x + p.w / 2 - key.x - key.w / 2) < Math.max(26, key.w * 0.9)).sort((a, b) => a.v - b.v)[0]; if (!next || (step && next.v - y > step * 2.6) || next.v - y > 80 || /SCHEDULE/i.test(next.t)) break; if (!step) step = Math.max(next.v - y, next.h * 1.4); y = next.v; const line = below.filter(p => Math.abs(p.v - y) < next.h * 0.6 && p.x > key.x - 30 && p.x < right), cells = cols.map(() => ''); for (const p of line) { let c = 0, d = Infinity; cols.forEach((k, i) => { const g = Math.min(Math.abs(p.x - k.x), Math.abs(p.x + p.w / 2 - k.x - k.w / 2)); if (g < d) { d = g; c = i; } }); cells[c] = cells[c] ? `${cells[c]} ${tidy(p.t)}` : tidy(p.t); } rows.push({ cells, box: boxOf(line) }); }
    if (rows.length) out.push({ title: tidy(h.t), cols: cols.map(c => tidy(c.t).toUpperCase()), rows, box: boxOf([h, ...cols, ...rows.map(r => ({ x: r.box[0], y: r.box[1], w: r.box[2], h: r.box[3] }))]) });
  }
  return out;
}

/** Grid lines: single letters or numbers in a level row or upright column, in order. `at` is in points along the row. */
export interface GridRow { way: 'across' | 'up'; marks: Array<{ name: string; at: number; box: Box }> }
export function gridsOf(s: PlanSheet): GridRow[] {
  const one = s.words.filter(w => /^([A-HJ-NP-Z]|\d{1,2})(\.\d)?$/.test(w.t.trim()) && w.h > 5), out: GridRow[] = [], order = (n: string) => (/\d/.test(n[0]) ? +n : n.charCodeAt(0) + (n[1] ? +n.slice(1) : 0));
  for (const way of ['across', 'up'] as const) { const at = (w: Word) => (way === 'across' ? w.x + w.w / 2 : w.y + w.h / 2), off = (w: Word) => (way === 'across' ? w.y + w.h / 2 : w.x + w.w / 2), seen = new Set<Word>(); for (const w of one) { if (seen.has(w)) continue; const letters = /[A-Z]/.test(w.t), row = one.filter(q => !seen.has(q) && /[A-Z]/.test(q.t) === letters && Math.abs(off(q) - off(w)) < 2.5 && Math.abs(q.h - w.h) < 2).sort((a, b) => at(a) - at(b)); if (row.length < 3) continue; const n = row.map(q => order(q.t.trim())), rise = n.every((v, i) => !i || v > n[i - 1]), fall = n.every((v, i) => !i || v < n[i - 1]); if (!(rise || fall) || Math.abs(n[n.length - 1] - n[0]) > row.length * 1.7) continue; const l = at(row[row.length - 1]) - at(row[0]); if (l < (way === 'across' ? s.paper[0] : s.paper[1]) * 0.12) continue; row.forEach(q => seen.add(q)); out.push({ way, marks: row.map(q => ({ name: q.t.trim(), at: at(q), box: [q.x, q.y, q.w, q.h] })) }); } }
  return out;
}
/** The scale that covers a place on the sheet: the only one, or the nearest below it. */
export function scaleAt(s: PlanSheet, x: number, y: number): ScaleNote | undefined { const r = new Set(s.scales.map(n => n.ratio)); if (r.size <= 1) return s.scales[0]; const c = s.scales.filter(n => n.at[1] > y).sort((a, b) => Math.hypot(a.at[0] - x, (a.at[1] - y) * 0.6) - Math.hypot(b.at[0] - x, (b.at[1] - y) * 0.6)); return c[0]; }

/** mm as people write it on this project. */
export function sizeText(mm: number, imperial: boolean): string { if (!imperial) return mm >= 1000 ? `${+(mm / 1000).toFixed(3)} m` : `${Math.round(mm)} mm`; const neg = mm < 0, n = Math.round(Math.abs(mm) / 25.4 * 8), ft = Math.floor(n / 96), e = n - ft * 96, i = Math.floor(e / 8), f = e % 8, g = f % 4 === 0 ? 4 : f % 2 === 0 ? 2 : 1; return `${neg ? '-' : ''}${ft}'-${i}${f ? ` ${f / g}/${8 / g}` : ''}"`; }
export const isImperial = (l: PlanSheet[]) => { let i = 0, m = 0; for (const s of l) for (const n of s.scales) n.label.startsWith('1:') ? m++ : i++; return i >= m; };
