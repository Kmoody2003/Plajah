// Reads what surveyors and civil engineers send: point files, LandXML, and heights drawn in a CAD file or printed on a sheet.
// A foot and a US survey foot, or northing and easting, look the same in a file and put a house in the wrong place. When the
// file does not say, nothing is guessed: the answer comes back as a question with the choices.
import { MM_PER_UNIT, type CadEntity2D, type CadModel } from '../../cad/model';
import type { PlanSheet, Site, SitePoint, Where } from '../types';
import type { V3 } from './ground';

export type LengthUnit = 'ft' | 'usft' | 'm'; export type Order = 'PNEZD' | 'PENZD' | 'NEZD' | 'ENZD';
/** Metres in one unit. The US survey foot is 1200/3937 m; the international foot is 0.3048 m. */
export const METRES: Record<LengthUnit, number> = { m: 1, ft: 0.3048, usft: 1200 / 3937 };
export const UNIT_NAME: Record<LengthUnit, string> = { m: 'Metres', ft: 'International feet', usft: 'US survey feet' };
export interface Ask { about: 'units' | 'order' | 'scale'; why: string; choices: Array<{ value: string; label: string }> }
export type Read<T> = { ok: true; data: T; /** how each choice was made */ why: string[]; warnings: string[] } | { ok: false; ask: Ask[]; error?: string };
const askUnits = (why: string): Ask => ({ about: 'units', why, choices: (['usft', 'ft', 'm'] as LengthUnit[]).map(v => ({ value: v, label: UNIT_NAME[v] })) });
/** Units named in words anywhere in a header or a note. Bare "feet" does not say which foot. */
export function unitsIn(s: string): LengthUnit | 'feet' | null {
  if (/us[\s_-]*survey[\s_-]*f(oo|ee)?t|\bus[\s_-]*f(oo|ee)?t\b|\bsft\b|\bftus\b|ussurveyf/i.test(s)) return 'usft'; if (/international[\s_-]*f(oo|ee)?t|\bint(ernationa)?l?\.?[\s_-]*f(oo|ee)?t|\bift\b/i.test(s)) return 'ft';
  if (/\bmet(re|er)s?\b|\((m)\)|_m\b/i.test(s)) return 'm'; if (/\bf(oo|ee)t\b|\(ft\)|_ft\b|\bft\b/i.test(s)) return 'feet'; return null;
}
const FEET = 'It says feet, but not which. A US survey foot and an international foot differ by 2 parts in a million: nothing across one plot, but more than a metre at state plane coordinates.';
export interface PointOpts { units?: LengthUnit; order?: Order; /** A place already known to be on this site, in metres, to tell northing from easting. */ near?: [number, number] }
/** Point files: number, northing, easting, height, description, in either order. */
export function readPoints(text: string, o: PointOpts = {}): Read<Site> {
  const rows: Array<{ id: string; a: number; b: number; z: number; code: string }> = [], notes: string[] = [], why: string[] = [], warnings: string[] = [], ask: Ask[] = []; let head: string[] | null = null, bad = 0, width = 0;
  const cut = (l: string) => (l.includes(',') ? l.split(',') : l.includes('\t') ? l.split('\t') : l.includes(';') ? l.split(';') : l.trim().split(/\s+/)).map(s => s.trim().replace(/^"|"$/g, '')), num = (s?: string) => (s !== undefined && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? Number(s) : NaN);
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  for (const l of lines) {
    if (/^\s*(#|\/\/|;|\*|!)/.test(l)) { notes.push(l); continue; } const c = cut(l), nums = c.map(num);
    if (!rows.length && !head && nums.filter(Number.isFinite).length < 3) { if (c.some(x => /north|east|^[nexyz]$|elev/i.test(x))) head = c; else notes.push(l); continue; }
    width ||= c.length; const named = head && { p: head.findIndex(x => /^(p(oin)?t|p|no|num|id|name|#)/i.test(x)), n: head.findIndex(x => /north|^n\b|^y\b/i.test(x)), e: head.findIndex(x => /east|^e\b(?!l)|^x\b/i.test(x)), z: head.findIndex(x => /elev|height|^z\b|^el\b/i.test(x)), d: head.findIndex(x => /desc|code|note|feature/i.test(x)) };
    if (named && named.n >= 0 && named.e >= 0 && named.z >= 0) { const z = nums[named.z]; if (![nums[named.n], nums[named.e], z].every(Number.isFinite)) { bad++; continue; } rows.push({ id: c[named.p] ?? '', a: nums[named.n], b: nums[named.e], z, code: named.d >= 0 ? c.slice(named.d).join(' ') : '' }); continue; }
    // With no header: a point number first if there are four numbers, or three numbers after a name.
    const id = o.order ? o.order.startsWith('P') : Number.isFinite(nums[1]) && Number.isFinite(nums[2]) && Number.isFinite(nums[3]), k = id ? 1 : 0; if (![nums[k], nums[k + 1], nums[k + 2]].every(Number.isFinite)) { bad++; continue; } rows.push({ id: id ? c[0] : '', a: nums[k], b: nums[k + 1], z: nums[k + 2], code: c.slice(k + 3).filter(Boolean).join(' ') });
  }
  if (!rows.length) return { ok: false, ask: [], error: 'No points were found. Each line needs a northing, an easting and a height.' };
  if (bad) warnings.push(`${bad} ${bad === 1 ? 'line was' : 'lines were'} skipped because a number was missing.`);
  const said = notes.join('\n') + '\n' + (head ?? []).join(' '); let first: 'n' | 'e' | null = null;
  if (head && head.some(x => /north|^n\b|^y\b/i.test(x)) && head.some(x => /east|^e\b(?!l)|^x\b/i.test(x)) && head.some(x => /elev|height|^z\b|^el\b/i.test(x))) { first = 'n'; why.push('The column names say which is northing and which is easting.'); }
  else if (o.order) { first = /^P?N/.test(o.order) ? 'n' : 'e'; why.push(`Read as ${o.order}, as chosen.`); }
  else if (/\bP?NEZD?\b/i.test(said)) { first = 'n'; why.push('The file says northing comes first.'); } else if (/\bP?ENZD?\b|\bXYZ\b/i.test(said)) { first = 'e'; why.push('The file says easting comes first.'); }
  const u = o.units ?? unitsIn(said); if (o.units) why.push(`${UNIT_NAME[o.units]}, as chosen.`); else if (u && u !== 'feet') why.push(`${UNIT_NAME[u]}, as the file says.`); else ask.push(askUnits(u ? FEET : 'The file does not say what its numbers are measured in.'));
  if (!first && o.near && u && u !== 'feet') { const k = METRES[u], mid = (f: (r: typeof rows[0]) => number) => rows.reduce((s, r) => s + f(r), 0) / rows.length * k, A = mid(r => r.a), B = mid(r => r.b), n = Math.hypot(B - o.near[0], A - o.near[1]), e = Math.hypot(A - o.near[0], B - o.near[1]); if (Math.min(n, e) * 20 < Math.max(n, e)) { first = n < e ? 'n' : 'e'; why.push(`${first === 'n' ? 'Northing' : 'Easting'} first, because only that lands on the site.`); } }
  if (!first) ask.push({ about: 'order', why: `The first line reads ${rows[0].a}, ${rows[0].b}. Nothing in the file says which is north. Choosing wrong turns the site over.`, choices: [{ value: rows[0].id ? 'PNEZD' : 'NEZD', label: 'Northing first (most US surveys)' }, { value: rows[0].id ? 'PENZD' : 'ENZD', label: 'Easting first' }] });
  if (ask.length || !u || u === 'feet') return { ok: false, ask };
  const k = METRES[u], points: SitePoint[] = rows.map(r => ({ x: (first === 'n' ? r.b : r.a) * k, y: (first === 'n' ? r.a : r.b) * k, z: r.z * k, ...(r.code ? { code: r.code } : {}) }));
  const zs = points.map(p => p.z).sort((a, b) => a - b), med = zs[zs.length >> 1], odd = points.filter(p => Math.abs(p.z - med) > 150); if (odd.length) warnings.push(`${odd.length} heights are more than 150 m from the rest. Check for a missing or zero height.`); void width;
  return { ok: true, data: { points, lines: linework(points), units: u }, why, warnings };
}
/** Points shot along a feature share a code and a number, such as EP1, EP1, EP1, or say B and E at the ends. Joined in the order taken. */
function linework(points: SitePoint[]): Site['lines'] {
  const runs = new Map<string, V3[]>(), out: Site['lines'] = []; for (const p of points) { const m = /^\s*((?:brk?|break|toe|top|tob|ep|eop|eoc|curb|cl|fl|swale|ditch|walk|sw|drive|dw|wall|edge)[a-z]*\s*\d+)(?:\s+(b|beg|begin|e|end|c|close))?\b/i.exec(p.code ?? ''); if (!m) continue; const k = m[1].toUpperCase().replace(/\s+/g, ''), end = m[2]?.toLowerCase(); if (end?.startsWith('b')) { if (runs.has(k)) out.push({ pts: runs.get(k)!, code: k }); runs.set(k, []); } if (!runs.has(k)) runs.set(k, []); const r = runs.get(k)!; r.push([p.x, p.y, p.z]); if (end?.startsWith('c')) r.push([...r[0]]); if (end && !end.startsWith('b')) { out.push({ pts: r, code: k }); runs.delete(k); } }
  for (const [code, pts] of runs) out.push({ pts, code }); return out.filter(l => l.pts.length > 1);
}

export interface LandXml { site: Site; surfaces: Array<{ name: string; points: V3[]; faces: Array<[number, number, number]>; lines: V3[][] }>; parcels: Array<{ name: string; pts: Array<[number, number]>; /** as stated, m² */ area?: number }> }
/** LandXML 1.x. Its points are always northing, easting, height, so only the unit can be in doubt. */
export function readLandXml(xml: string, o: { units?: LengthUnit } = {}): Read<LandXml> {
  const s = xml.replace(/<!--[\s\S]*?-->/g, ''), attr = (t: string, n: string) => new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)["']`, 'i').exec(t)?.[1], each = (src: string, tag: string) => [...src.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tag}\\s*>)`, 'gi'))].map(m => ({ at: m[1] ?? '', in: m[2] ?? '' }));
  if (!/<(?:\w+:)?LandXML\b/i.test(s)) return { ok: false, ask: [], error: 'This is not a LandXML file.' };
  const lin = attr(/<(?:\w+:)?(?:Metric|Imperial)\b[^>]*>/i.exec(s)?.[0] ?? '', 'linearUnit') ?? '', u: LengthUnit | null = o.units ?? (/ussurvey/i.test(lin) ? 'usft' : /^(foot|feet|internationalfoot)$/i.test(lin) ? 'ft' : /^met(er|re)s?$/i.test(lin) ? 'm' : null); if (!u) return { ok: false, ask: [askUnits(lin ? `The file is in "${lin}", which is not a unit it can be read in.` : 'The file leaves out its unit of length.')] };
  const k = METRES[u], nums = (t: string) => t.trim().split(/\s+/).map(Number), nez = (t: string): V3 => { const [n, e, z] = nums(t); return [e * k, n * k, (z ?? 0) * k]; }, warnings: string[] = [], surfaces: LandXml['surfaces'] = [], site: Site = { points: [], lines: [], units: u };
  for (const f of each(s, 'Surface')) {
    const id = new Map<string, number>(), points: V3[] = [], lines: V3[][] = []; for (const p of each(f.in, 'P')) { if (!p.in.trim()) continue; id.set(attr(p.at, 'id') ?? String(points.length + 1), points.length); points.push(nez(p.in)); }
    const faces = each(f.in, 'F').filter(q => attr(q.at, 'i') !== '1').map(q => q.in.trim().split(/\s+/).slice(0, 3).map(v => id.get(v) ?? -1) as [number, number, number]), good = faces.filter(q => q.every(v => v >= 0)); if (good.length < faces.length) warnings.push(`${faces.length - good.length} triangles point to missing points.`);
    for (const b of each(f.in, 'Breakline')) for (const l of each(b.in, 'PntList3D')) { const v = nums(l.in), pts: V3[] = []; for (let i = 0; i + 2 < v.length; i += 3) pts.push([v[i + 1] * k, v[i] * k, v[i + 2] * k]); if (pts.length > 1) lines.push(pts); }
    const name = attr(f.at, 'name') ?? `Surface ${surfaces.length + 1}`; surfaces.push({ name, points, faces: good, lines });
    const code = /prop|finish|design|\bfg\b/i.test(name) ? 'FG' : 'EG'; site.points.push(...points.map(p => ({ x: p[0], y: p[1], z: p[2], code }))); site.lines.push(...lines.map(pts => ({ pts, code: `${code} breakline` })));
  }
  for (const p of each(s, 'CgPoint')) if (p.in.trim() && nums(p.in).length > 2) { const v = nez(p.in); site.points.push({ x: v[0], y: v[1], z: v[2], code: attr(p.at, 'code') ?? attr(p.at, 'desc') ?? undefined }); }
  const parcels = each(s, 'Parcel').map((p, i) => {
    const pts: Array<[number, number]> = []; for (const m of p.in.matchAll(/<(?:\w+:)?(Line|Curve)\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?\1\s*>/gi)) { const g = (t: string) => { const q = each(m[3], t)[0]; return q?.in.trim() ? nez(q.in) : null; }, a = g('Start'), b = g('End'), c = g('Center'); if (!a || !b) continue; pts.push([a[0], a[1]]);
      if (/curve/i.test(m[1]) && c) { const r = Math.hypot(a[0] - c[0], a[1] - c[1]), t0 = Math.atan2(a[1] - c[1], a[0] - c[0]), t1 = Math.atan2(b[1] - c[1], b[0] - c[0]), cw = /^cw$/i.test(attr(m[2], 'rot') ?? ''), T = 2 * Math.PI, d = cw ? -(((t0 - t1) % T + T) % T) : ((t1 - t0) % T + T) % T, n = Math.max(2, Math.ceil(Math.abs(d) / 0.1)); for (let j = 1; j < n; j++) pts.push([c[0] + r * Math.cos(t0 + d * j / n), c[1] + r * Math.sin(t0 + d * j / n)]); } }
    const area = Number(attr(p.at, 'area')); return { name: attr(p.at, 'name') ?? `Parcel ${i + 1}`, pts, ...(area ? { area: area * k * k } : {}) };
  }).filter(p => p.pts.length > 2); if (parcels.length === 1) site.boundary = parcels[0].pts; else if (parcels.length > 1) warnings.push(`There are ${parcels.length} parcels. Choose which one is the site.`);
  if (!surfaces.length && !parcels.length && !site.points.length) return { ok: false, ask: [], error: 'The file holds no surfaces, points or parcels.' };
  return { ok: true, data: { site, surfaces, parcels }, why: [o.units ? `${UNIT_NAME[u]}, as chosen.` : `${UNIT_NAME[u]}, as the file says.`, 'LandXML always writes northing first.'], warnings };
}

const HEIGHT = /^[(+]*\s*(?:(fg|fs|eg|ex|tw|bw|tc|bc|fl|ffe?|ff|el|elev|inv|rim|spot|hp|lp|gb|tp)\b[.:=\s]*)?([-+]?\d{1,5}(?:\.\d{1,3})?)\s*[±)]*\s*(fg|fs|eg|ex|tw|bw|tc|bc|fl|ffe?|ff|inv|rim)?$/i;
/** Contours, spot heights, the lot and the house outline from a drawing's layers. */
export function siteFromCad(m: CadModel, o: { units?: LengthUnit; /** the unit the printed heights are in, when it is not the drawing's own */ heights?: LengthUnit } = {}): Read<Site> {
  const du = o.units ? METRES[o.units] : m.units === 'unitless' ? 0 : MM_PER_UNIT[m.units] / 1000; if (!du) return { ok: false, ask: [askUnits('The drawing does not say what one unit is.')] };
  const hu = o.heights ? METRES[o.heights] : o.units ? METRES[o.units] : m.units === 'mm' || m.units === 'cm' ? 1 : m.units === 'in' ? METRES.ft : du, why = [o.units ? `${UNIT_NAME[o.units]}, as chosen.` : `The drawing is in ${m.units}.`], warnings: string[] = [], site: Site = { points: [], lines: [], units: o.units ?? m.units }; if (hu !== du) why.push(`Printed heights are read in ${hu === 1 ? 'metres' : 'feet'}, as is usual on a drawing in ${m.units}.`); if (m.units === 'ft' && !o.units) warnings.push('Read in international feet. If the survey is in US survey feet at state plane coordinates, choose that instead.');
  const texts = m.entities.filter((e): e is Extract<CadEntity2D, { type: 'text' }> => e.type === 'text').map(e => ({ e, h: HEIGHT.exec(e.text.replace(/\\[A-Za-z][^;]*;|[{}]/g, '').trim()) })).filter(t => t.h), used = new Set<unknown>(); let flat = 0, labelled = 0;
  const ground = /topo|contour|\bcont|surv|spot|elev|grad|\bcivil|c-|v-|surf|tin|breakl|egl|ground/i, lot = /prop(erty)?[-_ ]?l|bound|parcel|lot(?!e)/i, house = /footprint|bldg|build(ing)?[-_ ]?(out|foot|line)|house/i, thing = /walk|drive|pav|swale|ditch|curb|kerb|patio|pipe|storm/i;
  for (const e of m.entities) {
    if (e.type === 'polyline' || e.type === 'line' || e.type === 'spline') {
      const p = e.type === 'line' ? [e.a, e.b] : e.points, closed = e.type !== 'line' && e.closed, pts = (closed ? [...p, p[0]] : p).map(v => [v[0] * du, v[1] * du, v[2] * du] as V3); if (pts.length < 2) continue; const xy = pts.map(v => [v[0], v[1]] as [number, number]);
      if (lot.test(e.layer)) { if (closed && (!site.boundary || xy.length > site.boundary.length)) site.boundary = xy.slice(0, -1); continue; } if (house.test(e.layer)) { if (closed) site.building = xy.slice(0, -1); continue; } if (thing.test(e.layer)) { site.lines.push({ pts, code: e.layer }); continue; } if (!ground.test(e.layer)) continue;
      const code = /prop|fin|design|-fg/i.test(e.layer) ? `FG ${e.layer}` : e.layer;
      if (pts.some(v => v[2] !== 0)) { site.lines.push({ pts, code }); continue; }
      // Drawn flat: a height printed on or beside this line tells how high it is.
      let best: typeof texts[0] | null = null, far = Infinity; for (const t of texts) { if (used.has(t.e) || (t.h![1] ?? t.h![3])) continue; const at = [t.e.at[0] * du, t.e.at[1] * du]; for (let i = 0; i + 1 < pts.length; i++) { const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = dx * dx + dy * dy, q = l ? Math.max(0, Math.min(1, ((at[0] - pts[i][0]) * dx + (at[1] - pts[i][1]) * dy) / l)) : 0, d = Math.hypot(at[0] - pts[i][0] - dx * q, at[1] - pts[i][1] - dy * q); if (d < far) { far = d; best = t; } } }
      if (best && far < 1.5 * best.e.height * du) { const z = Number(best.h![2]) * hu; used.add(best.e); labelled++; site.lines.push({ pts: pts.map(v => [v[0], v[1], z]), code }); } else flat++;
    }
  }
  for (const e of m.entities) { if (e.type !== 'point' && e.type !== 'insert' && e.type !== 'circle') continue; if (!ground.test(e.layer)) continue; const at = e.type === 'circle' ? e.c : e.at; if (e.type === 'point' && at[2] !== 0) { site.points.push({ x: at[0] * du, y: at[1] * du, z: at[2] * du, code: /prop|fin|design|-fg/i.test(e.layer) ? 'FG' : e.layer }); continue; }
    let best: typeof texts[0] | null = null, far = Infinity; for (const t of texts) { if (used.has(t.e)) continue; const d = Math.hypot(t.e.at[0] - at[0], t.e.at[1] - at[1]) / t.e.height; if (d < far) { far = d; best = t; } } if (!best || far > 5) continue; used.add(best.e); const code = (best.h![1] ?? best.h![3] ?? (/prop|fin|design|-fg/i.test(e.layer) ? 'FG' : 'EG')).toUpperCase(), z = Number(best.h![2]) * hu; site.points.push({ x: at[0] * du, y: at[1] * du, z, code }); if (/^FFE?$|^FF$/.test(code)) site.floor = { value: z, from: 'given' }; }
  if (labelled) why.push(`${labelled} contours were drawn flat and took their height from the number beside them.`); if (flat) warnings.push(`${flat} lines on survey layers have no height and none printed beside them. They were left out.`);
  const zs = [...site.points.map(p => p.z), ...site.lines.filter(l => l.pts.some(p => p[2])).map(l => l.pts[0][2])]; if (!zs.length && !site.boundary && !site.building) return { ok: false, ask: [], error: 'No heights were found. Look for layers named for contours, spot heights or topography.' };
  return { ok: true, data: site, why, warnings };
}

/** Spot heights printed on a sheet, placed by its scale. Measured from the sheet's bottom-left corner. */
export function siteFromSheet(p: PlanSheet, o: { units?: LengthUnit; ratio?: number } = {}): Read<Site> {
  const ask: Ask[] = [], why: string[] = [], warnings: string[] = [], sc = p.scales.filter(s => s.ratio > 0), ratios = [...new Set(sc.map(s => Math.round(s.ratio * 100) / 100))], ratio = o.ratio ?? (ratios.length === 1 ? ratios[0] : 0);
  if (!ratio) ask.push({ about: 'scale', why: ratios.length ? 'This sheet shows more than one scale. Choose the one for the site plan.' : 'No scale was found on this sheet, so distances are unknown.', choices: sc.map(s => ({ value: String(s.ratio), label: s.label })) }); else why.push(o.ratio ? `1 to ${ratio}, as chosen.` : `Scale ${sc[0].label}, as printed.`);
  const said = unitsIn(p.text) ?? (sc.some(s => /['′"″]|\bft\b|feet/i.test(s.label)) ? 'feet' : null), u: LengthUnit | null = o.units ?? (said === 'feet' ? 'ft' : said); if (!u) ask.push(askUnits('Nothing on the sheet says whether its heights are in feet or metres.')); else why.push(o.units ? `${UNIT_NAME[u]}, as chosen.` : said === 'feet' ? 'Heights in feet, as the sheet says. Which foot makes no difference across one sheet.' : `${UNIT_NAME[u]}, as the sheet says.`);
  if (ask.length || !u) return { ok: false, ask }; const mPt = ratio * 0.0254 / 72, got: Array<{ x: number; y: number; z: number; tag: string; from: Where }> = [];
  p.words.forEach((w, i) => { let t = w.t.trim(), tag = ''; if (/['"′″°%:/]/.test(t)) return; const h = HEIGHT.exec(t); if (!h) return; if (!/\.\d/.test(h[2]) && !h[1] && !h[3]) return; tag = (h[1] ?? h[3] ?? '').toUpperCase(); const prev = p.words[i - 1]; if (!tag && prev && Math.abs(prev.y - w.y) < w.h * 0.6 && w.x - prev.x - prev.w < w.h * 1.5 && w.x > prev.x && /^(fg|fs|eg|ex|tw|bw|tc|bc|ffe?|ff|el|elev|inv|rim|hp|lp)[.:=]?$/i.test(prev.t)) { tag = prev.t.replace(/[.:=]/g, '').toUpperCase(); t = `${prev.t} ${t}`; } got.push({ x: (w.x + w.w / 2) * mPt, y: (p.paper[1] - w.y - w.h / 2) * mPt, z: Number(h[2]) * METRES[u], tag, from: { sheet: p.id, box: [w.x, w.y, w.w, w.h], words: t } }); });
  // Lot lengths and areas are also bare numbers with decimals. Tagged heights show the true range; without any, the tightest half does.
  const sure = got.filter(g => g.tag).map(g => g.z), ref = (sure.length >= 2 ? sure : got.map(g => g.z)).sort((a, b) => a - b), mid = ref[ref.length >> 1], keep = got.filter(g => g.tag || Math.abs(g.z - mid) < (sure.length >= 2 ? Math.max(6, 1.5 * (ref[ref.length - 1] - ref[0])) : 10)), left = got.length - keep.length;
  if (left) warnings.push(`${left} numbers were left out because they are far from the other heights. They may be lengths.`); if (!sure.length && keep.length) warnings.push('No height on this sheet is labelled as one. These are numbers that look like heights, so check a few.'); if (keep.length) warnings.push(`Each height is placed at the middle of its number, which can be ${(12 * mPt).toFixed(1)} m or more from the mark it belongs to.`);
  const site: Site = { points: keep.filter(g => !/^(FFE?|FF|INV|RIM)$/.test(g.tag)).map(g => ({ x: g.x, y: g.y, z: g.z, ...(g.tag ? { code: g.tag } : {}), from: g.from })), lines: [], units: u }, ff = keep.find(g => /^FFE?$|^FF$/.test(g.tag)); if (ff) site.floor = { value: ff.z, from: ff.from };
  return site.points.length || site.floor ? { ok: true, data: site, why, warnings } : { ok: false, ask: [], error: 'No heights were found among the words on this sheet.' };
}
